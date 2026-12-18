import { rootFolderId, type Workspace, type SpatialFolder, type ReferenceItem, type CapabilityPayloadRecord, type AssetRecord } from '../types/relic';
import { S_WS, S_FOLDER, S_REF, S_CAP, S_ASSET, DEFAULT_WORKSPACE_ID, reqRes, txDone, indexedReference, type BackupImportSummary, iterateBlobLines, decodeNdjsonAssetRecord, computeBackupLinesDigest, type NdjsonBackupRecord } from './storage';
import { computeBlobSha256 } from './sha256';

export async function validateBackup(file: Blob) {
  const workspaces = new Map<string, Workspace>(), folders = new Map<string, SpatialFolder>();
  const refs = new Map<string, ReferenceItem>(), assets = new Map<string, AssetRecord>();
  const payloads = new Map<string, CapabilityPayloadRecord>();
  const invalid = new Error('Invalid or incomplete backup. Export a fresh NDJSON backup from Relic.');
  const collect = <T extends {id:string}>(map: Map<string,T>, value:T) => {
    if (!value || typeof value.id !== 'string' || !value.id || map.has(value.id)) throw invalid;
    map.set(value.id, value);
  };
  let header = false;
  let manifestRequired = false;
  let manifest: Extract<NdjsonBackupRecord, { type: 'manifest' }> | null = null;
  const contentLines: string[] = [];
  for await (const line of iterateBlobLines(file)) {
    if (manifest) throw invalid; // No records permitted after trailing manifest
    let row: NdjsonBackupRecord;
    try { row = JSON.parse(line) as NdjsonBackupRecord; } catch { throw invalid; }
    if (!header) {
      if (row.type !== 'header' || row.schemaVersion !== 2) throw invalid;
      header = true;
      manifestRequired = Boolean(row.manifestRequired);
      contentLines.push(line);
      continue;
    }
    if (row.type === 'manifest') {
      if (row.schemaVersion !== 2 || typeof row.contentDigest !== 'string') throw invalid;
      manifest = row;
      continue;
    }
    contentLines.push(line);
    switch (row.type) {
      case 'workspace':
        if (row.workspace.isDemo || !row.workspace.camera || typeof row.workspace.name !== 'string') throw invalid;
        collect(workspaces, row.workspace);
        break;
      case 'folder': collect(folders, row.folder); break;
      case 'reference': collect(refs, row.reference); break;
      case 'capability-payload': collect(payloads, row.record); break;
      case 'asset': {
        const asset = decodeNdjsonAssetRecord(row);
        if (asset.blob.size !== row.byteSize || await computeBlobSha256(asset.blob) !== row.contentHash) throw invalid;
        collect(assets, asset);
        break;
      }
      default: throw invalid;
    }
  }
  if (!header || !workspaces.size) throw invalid;
  if (manifestRequired && !manifest) throw invalid;
  if (manifest) {
    if (
      manifest.workspaceCount !== workspaces.size
      || manifest.folderCount !== folders.size
      || manifest.referenceCount !== refs.size
      || manifest.capabilityPayloadCount !== payloads.size
      || manifest.assetCount !== assets.size
    ) throw invalid;
    const expectedDigest = await computeBackupLinesDigest(contentLines);
    if (manifest.contentDigest !== expectedDigest) throw invalid;
  }
  const validFolder = (id:string, ws:string) => id === rootFolderId(ws) || folders.get(id)?.workspaceId === ws;
  const visited = new Set<string>();
  for (const folder of folders.values()) {
    if (!workspaces.has(folder.workspaceId) || !folder.camera || !folder.workingState || typeof folder.name !== 'string') throw invalid;
    const path = new Set<string>();
    let node: SpatialFolder | undefined = folder;
    while (node && !visited.has(node.id)) {
      if (path.has(node.id)) throw invalid;
      path.add(node.id);
      const parent: string | null = node.parentFolderId;
      if (parent === null) {
        if (node.id !== rootFolderId(node.workspaceId)) throw invalid;
        break;
      }
      if (!validFolder(parent, node.workspaceId)) throw invalid;
      node = folders.get(parent);
    }
    for (const id of path) visited.add(id);
  }
  for (const ref of refs.values()) {
    if (!workspaces.has(ref.workspaceId) || !validFolder(ref.folderId ?? rootFolderId(ref.workspaceId), ref.workspaceId)
        || !ref.provenance || (ref.assetId && ref.provenance.contentHash && ref.provenance.contentHash !== assets.get(ref.assetId)?.contentHash)
        || (ref.kind === 'folder' && (!ref.folderPortal || folders.get(ref.folderPortal.targetFolderId)?.workspaceId !== ref.workspaceId))
        || typeof ref.title !== 'string' || !Array.isArray(ref.tags)
        || ![ref.x,ref.y,ref.width,ref.height].every(Number.isFinite)
        || [ref.assetId,ref.thumbAssetId,ref.posterAssetId].some(id => id && !assets.has(id))) throw invalid;
  }
  // Workspace-scoped capability payloads (e.g. Taste Memory) use itemId === '__workspace__'
  for (const p of payloads.values()) {
    const validItem = p.itemId === '__workspace__'
      ? workspaces.has(p.workspaceId)
      : refs.get(p.itemId)?.workspaceId === p.workspaceId;
    if (!validItem) throw invalid;
  }
  return { workspaces, folders, refs, assets, payloads, verifiedManifest: Boolean(manifest) };
}

/** Validated, single-transaction browser import: corrupt or truncated backups leave existing data untouched. */
export async function restoreBrowserLibrary(db: IDBDatabase, file: Blob): Promise<BackupImportSummary> {
  const { workspaces, folders, refs, assets, payloads } = await validateBackup(file);
  for (const [id, ref] of refs) refs.set(id, indexedReference(ref));
  const tx = db.transaction([S_WS, S_FOLDER, S_REF, S_CAP, S_ASSET], 'readwrite');
  const done = txDone(tx);
  try {
    for (const [store, rows] of [[S_WS, workspaces], [S_FOLDER, folders], [S_REF, refs], [S_CAP, payloads], [S_ASSET, assets]] as const) {
      for (const value of rows.values()) tx.objectStore(store).put(value);
    }
  } catch (error) {
    try { tx.abort(); } catch { /* transaction already aborted */ }
    await done.catch(() => {});
    throw error;
  }
  await done;
  return { workspaceCount: workspaces.size, itemCount: refs.size, assetCount: assets.size, format: 'ndjson-v2' };
}

// A desktop migration is all-or-nothing. Refuse collisions inside the same
// transaction that writes the records, even if another window saved meanwhile.
export async function restoreEmptyLibrary(db: IDBDatabase, file: Blob): Promise<BackupImportSummary> {
  const {workspaces,folders,refs,assets,payloads} = await validateBackup(file);
  for (const [id,ref] of refs) refs.set(id,indexedReference(ref));
  const tx = db.transaction([S_WS,S_FOLDER,S_REF,S_CAP,S_ASSET], 'readwrite', {durability:'strict'});
  const done = txDone(tx);
  try {
    const [count, existing, currentFolders, assetCount, payloadCount] = await Promise.all([
      reqRes(tx.objectStore(S_REF).count()), reqRes<Workspace[]>(tx.objectStore(S_WS).getAll()),
      reqRes<SpatialFolder[]>(tx.objectStore(S_FOLDER).getAll()), reqRes(tx.objectStore(S_ASSET).count()),
      reqRes(tx.objectStore(S_CAP).count()),
    ]);
    if (count || assetCount || payloadCount || existing.some(w => w.id !== DEFAULT_WORKSPACE_ID || w.name !== 'Library')
        || currentFolders.some(f => f.id !== rootFolderId(DEFAULT_WORKSPACE_ID))) {
      throw Error('Restore requires an empty desktop library. Your existing items are unchanged.');
    }
    for (const [store, rows] of [[S_WS,workspaces],[S_FOLDER,folders],[S_REF,refs],[S_CAP,payloads],[S_ASSET,assets]] as const) {
      for (const value of rows.values()) tx.objectStore(store).put(value);
    }
  } catch (error) {
    try { tx.abort(); } catch { /* transaction already aborted */ }
    await done.catch(() => {});
    throw error;
  }
  await done;
  return { workspaceCount:workspaces.size, itemCount:refs.size, assetCount:assets.size, format:'ndjson-v2' };
}
