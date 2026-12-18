import { rootFolderId } from '../types/relic';
import type { AssetRecord, CameraState, CapabilityPayloadRecord, ReferenceItem, SpatialFolder, Workspace } from '../types/relic';
import { DEFAULT_CAMERA } from './camera';
import { computeBlobSha256 } from './sha256';
import type { BackupImportSummary, VaultPort, WorkspacePatchCommit, WorkspacePatchResult } from './vault';

export type { BackupImportSummary, VaultPort, WorkspacePatchCommit, WorkspacePatchResult };

export interface SerializedAsset {
  id: string; mimeType: string; byteSize: number; contentHash: string;
  width: number; height: number; createdAt: number; dataUrl: string;
}

export interface LibraryExportPayload {
  schemaVersion: 1; exportedAt: number; workspaces: Workspace[];
  references: ReferenceItem[]; assets: SerializedAsset[];
}

export type NdjsonBackupRecord =
  | { type: 'header'; schemaVersion: 2; exportedAt: number; manifestRequired?: boolean }
  | { type: 'workspace'; workspace: Workspace }
  | { type: 'folder'; folder: SpatialFolder }
  | { type: 'reference'; reference: ReferenceItem }
  | { type: 'asset'; id: string; mimeType: string; byteSize: number; contentHash: string; width: number; height: number; createdAt: number; base64: string }
  | { type: 'capability-payload'; record: CapabilityPayloadRecord }
  | { type: 'manifest'; schemaVersion: 2; workspaceCount: number; folderCount: number; referenceCount: number; capabilityPayloadCount: number; assetCount: number; contentDigest: string };

export class RevisionConflictError extends Error {
  readonly workspaceId: string;
  readonly expectedRevision: number;
  readonly actualRevision: number;
  constructor(workspaceId: string, expectedRevision: number, actualRevision: number) {
    super(`Workspace "${workspaceId}" was updated concurrently (expected revision ${expectedRevision}, found ${actualRevision}).`);
    this.name = 'RevisionConflictError';
    this.workspaceId = workspaceId;
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}

export interface RelicStorageAdapter extends VaultPort {
  listFolderReferences?(workspaceId: string, folderId: string): Promise<ReferenceItem[]>;
  getReference?(id: string): Promise<ReferenceItem | null>;
  saveReference(item: ReferenceItem): Promise<void>;
  saveReferencesBatch(items: readonly ReferenceItem[]): Promise<void>;
  deleteReferences(ids: readonly string[]): Promise<void>;
  replaceWorkspaceReferences(workspaceId: string, items: readonly ReferenceItem[]): Promise<void>;
  exportLibrarySnapshot(): Promise<LibraryExportPayload>;
  importLibrarySnapshot(payload: LibraryExportPayload): Promise<{ workspaceCount: number; itemCount: number }>;
}

const DB_NAME = 'relic-library-v1';
const DB_VERSION = 4;
export const S_WS = 'workspaces';
export const S_FOLDER = 'folders';
export const S_REF = 'references';
export const S_ASSET = 'assets';
const S_META = 'meta';
export const S_CAP = 'capability_payloads';
export const DEFAULT_WORKSPACE_ID = 'library-default';

export function indexedReference(item: ReferenceItem): ReferenceItem {
  return item.folderId == null ? { ...item, folderId: rootFolderId(item.workspaceId) } : item;
}

export function openRelicDb(name = DB_NAME): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('Local browser storage (IndexedDB) is unavailable in this environment.')); return; }
    const req = indexedDB.open(name, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      if (!db.objectStoreNames.contains(S_WS)) db.createObjectStore(S_WS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(S_FOLDER)) db.createObjectStore(S_FOLDER, { keyPath: 'id' }).createIndex('byWorkspace', 'workspaceId', { unique: false });
      if (!db.objectStoreNames.contains(S_REF)) db.createObjectStore(S_REF, { keyPath: 'id' }).createIndex('byWorkspace', 'workspaceId', { unique: false });
      const refs = req.transaction!.objectStore(S_REF);
      refs.createIndex('byFolder', ['workspaceId', 'folderId']);
      // Backfill legacy rows in the same atomic upgrade transaction as the index.
      if (event.oldVersion > 0) {
        const scan = refs.openCursor();
        scan.onsuccess = () => {
          const cursor = scan.result;
          if (!cursor) return;
          if (cursor.value.folderId == null) cursor.update(indexedReference(cursor.value));
          cursor.continue();
        };
      }
      if (!db.objectStoreNames.contains(S_ASSET)) db.createObjectStore(S_ASSET, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(S_META)) db.createObjectStore(S_META, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(S_CAP)) {
        const cap = db.createObjectStore(S_CAP, { keyPath: 'id' });
        cap.createIndex('byItem', 'itemId', { unique: false });
        cap.createIndex('byWorkspace', 'workspaceId', { unique: false });
      }
    };
    req.onblocked = () => reject(new Error('Another Relic tab is holding the local database open. Close older tabs and reload.'));
    req.onsuccess = () => { const db = req.result; db.onversionchange = () => db.close(); resolve(db); };
    req.onerror = () => reject(req.error || new Error('Could not open local Relic library database.'));
  });
}

export const txDone = (tx: IDBTransaction): Promise<void> => new Promise((res, rej) => {
  tx.oncomplete = () => res();
  tx.onerror = () => rej(tx.error || new Error('Storage commit failed.'));
  tx.onabort = () => rej(tx.error || new Error('Storage transaction was interrupted.'));
});

export const reqRes = <T>(req: IDBRequest<T>): Promise<T> => new Promise((res, rej) => {
  req.onsuccess = () => res(req.result);
  req.onerror = () => rej(req.error || new Error('Storage read failed.'));
});

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + 0x8000)));
  return btoa(bin);
}

function base64ToUint8(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(base64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const blobToBase64 = async (blob: Blob): Promise<string> => uint8ToBase64(new Uint8Array(await blob.arrayBuffer()));

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const comma = dataUrl.indexOf(',');
  if (comma !== -1 && dataUrl.startsWith('data:')) {
    const mime = dataUrl.slice(5, comma).split(';')[0] || 'application/octet-stream';
    return new Blob([base64ToUint8(dataUrl.slice(comma + 1)) as BlobPart], { type: mime });
  }
  return (await fetch(dataUrl)).blob();
}

const assetLine = async (a: AssetRecord): Promise<string> =>
  `${JSON.stringify({ type: 'asset', id: a.id, mimeType: a.mimeType, byteSize: a.byteSize, contentHash: a.contentHash, width: a.width, height: a.height, createdAt: a.createdAt, base64: await blobToBase64(a.blob) } satisfies NdjsonBackupRecord)}\n`;

/** Deterministic SHA-256 digest over all NDJSON lines preceding the manifest footer. */
export async function computeBackupLinesDigest(lines: readonly string[]): Promise<string> {
  const normalized = lines.map((l) => (l.endsWith('\n') ? l : `${l}\n`));
  return computeBlobSha256(new Blob(normalized, { type: 'text/plain' }));
}

/** Pure NDJSON v2 backup part builder (INV-008) with optional trailing integrity manifest. */
export async function buildNdjsonBackupParts(
  workspaces: readonly Workspace[],
  references: readonly ReferenceItem[],
  assets: readonly AssetRecord[],
  capabilityPayloads: readonly CapabilityPayloadRecord[] = [],
  exportedAt = Date.now(),
  folders: readonly SpatialFolder[] = [],
  options?: { includeManifest?: boolean },
): Promise<string[]> {
  const includeManifest = Boolean(options?.includeManifest);
  const header: NdjsonBackupRecord = includeManifest
    ? { type: 'header', schemaVersion: 2, exportedAt, manifestRequired: true }
    : { type: 'header', schemaVersion: 2, exportedAt };
  const parts: string[] = [`${JSON.stringify(header)}\n`];
  const liveWorkspaces = workspaces.filter((w) => !w.isDemo);
  const liveWsIds = new Set(liveWorkspaces.map((w) => w.id));
  const liveFolders = folders.filter((f) => liveWsIds.has(f.workspaceId));
  for (const ws of liveWorkspaces) parts.push(`${JSON.stringify({ type: 'workspace', workspace: ws } satisfies NdjsonBackupRecord)}\n`);
  for (const folder of liveFolders) parts.push(`${JSON.stringify({ type: 'folder', folder } satisfies NdjsonBackupRecord)}\n`);
  for (const ref of references) parts.push(`${JSON.stringify({ type: 'reference', reference: ref } satisfies NdjsonBackupRecord)}\n`);
  for (const record of capabilityPayloads) parts.push(`${JSON.stringify({ type: 'capability-payload', record } satisfies NdjsonBackupRecord)}\n`);
  for (const asset of assets) parts.push(await assetLine(asset));
  if (includeManifest) {
    const contentDigest = await computeBackupLinesDigest(parts);
    const manifest: NdjsonBackupRecord = {
      type: 'manifest',
      schemaVersion: 2,
      workspaceCount: liveWorkspaces.length,
      folderCount: liveFolders.length,
      referenceCount: references.length,
      capabilityPayloadCount: capabilityPayloads.length,
      assetCount: assets.length,
      contentDigest,
    };
    parts.push(`${JSON.stringify(manifest)}\n`);
  }
  return parts;
}

export function decodeNdjsonAssetRecord(r: Extract<NdjsonBackupRecord, { type: 'asset' }>): AssetRecord {
  const mime = r.mimeType || 'application/octet-stream';
  const blob = new Blob([base64ToUint8(r.base64) as BlobPart], { type: mime });
  return { id: r.id, blob, mimeType: mime, byteSize: r.byteSize || blob.size, contentHash: r.contentHash, width: r.width, height: r.height, createdAt: r.createdAt };
}

/** Streams a Blob line-by-line using ReadableStream + TextDecoder (INV-008). */
export async function* iterateBlobLines(blob: Blob): AsyncGenerator<string> {
  if (typeof blob.stream === 'function') {
    const reader = blob.stream().getReader();
    const decoder = new TextDecoder();
    let carry = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        carry += decoder.decode(value, { stream: true });
        for (let nl = carry.indexOf('\n'); nl !== -1; nl = carry.indexOf('\n')) {
          const line = carry.slice(0, nl).trim();
          carry = carry.slice(nl + 1);
          if (line) yield line;
        }
      }
      carry += decoder.decode();
      if (carry.trim()) yield carry.trim();
      return;
    } finally { reader.releaseLock(); }
  }
  for (const raw of (await blob.text()).split(/\r?\n/)) { const line = raw.trim(); if (line) yield line; }
}

class IndexedDbRelicStorage implements RelicStorageAdapter {
  private db: IDBDatabase | null = null;
  private readonly queues = new Map<string, Promise<unknown>>();

  private enqueue<T>(wsId: string, task: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(wsId) ?? Promise.resolve();
    const run = prev.then(task, task);
    const tail = run.then(() => undefined, () => undefined);
    this.queues.set(wsId, tail);
    void tail.finally(() => { if (this.queues.get(wsId) === tail) this.queues.delete(wsId); });
    return run;
  }

  private async getDb(): Promise<IDBDatabase> { return (this.db ??= await openRelicDb()); }

  async init(): Promise<void> {
    const db = await this.getDb();
    if ((await this.listWorkspaces()).length > 0) return;
    const now = Date.now();
    const tx = db.transaction(S_WS, 'readwrite');
    tx.objectStore(S_WS).put({ id: DEFAULT_WORKSPACE_ID, name: 'Library', camera: { ...DEFAULT_CAMERA }, revision: 0, createdAt: now, updatedAt: now } satisfies Workspace);
    await txDone(tx);
  }

  async listWorkspaces(): Promise<Workspace[]> {
    const db = await this.getDb();
    const all = await reqRes<Workspace[]>(db.transaction(S_WS, 'readonly').objectStore(S_WS).getAll());
    return all.map((ws) => ({ ...ws, revision: ws.revision ?? 0 })).sort((a, b) => a.createdAt - b.createdAt);
  }

  async saveWorkspace(workspace: Workspace): Promise<void> {
    return this.enqueue(workspace.id, async () => {
      const tx = (await this.getDb()).transaction(S_WS, 'readwrite');
      const store = tx.objectStore(S_WS);
      const existing = await reqRes<Workspace | undefined>(store.get(workspace.id));
      store.put({ ...workspace, revision: Math.max(existing?.revision ?? 0, workspace.revision ?? 0) });
      await txDone(tx);
    });
  }

  async deleteWorkspace(workspaceId: string): Promise<void> {
    return this.enqueue(workspaceId, async () => {
      const db = await this.getDb();
      const [refs, folders] = await Promise.all([this.listReferences(workspaceId), this.listFolders(workspaceId)]);
      const tx = db.transaction([S_WS, S_FOLDER, S_REF, S_CAP, S_META], 'readwrite');
      tx.objectStore(S_WS).delete(workspaceId);
      tx.objectStore(S_META).delete(`activeFolderId:${workspaceId}`);
      const folderStore = tx.objectStore(S_FOLDER);
      for (const f of folders) folderStore.delete(f.id);
      const refStore = tx.objectStore(S_REF);
      const capStore = tx.objectStore(S_CAP);
      for (const ref of refs) { refStore.delete(ref.id); if (ref.payloadId) capStore.delete(ref.payloadId); }
      await txDone(tx);
    });
  }

  async getActiveWorkspaceId(): Promise<string | null> {
    const row = await reqRes<{ key: string; value: string } | undefined>((await this.getDb()).transaction(S_META, 'readonly').objectStore(S_META).get('activeWorkspaceId'));
    return row?.value ?? null;
  }

  async setActiveWorkspaceId(workspaceId: string): Promise<void> {
    const tx = (await this.getDb()).transaction(S_META, 'readwrite');
    tx.objectStore(S_META).put({ key: 'activeWorkspaceId', value: workspaceId });
    await txDone(tx);
  }

  async listFolders(workspaceId: string): Promise<SpatialFolder[]> {
    const items = await reqRes<SpatialFolder[]>((await this.getDb()).transaction(S_FOLDER, 'readonly').objectStore(S_FOLDER).index('byWorkspace').getAll(workspaceId));
    return items.sort((a, b) => (a.parentFolderId === null ? -1 : b.parentFolderId === null ? 1 : a.createdAt - b.createdAt));
  }

  async saveFolder(folder: SpatialFolder): Promise<void> {
    const tx = (await this.getDb()).transaction(S_FOLDER, 'readwrite');
    tx.objectStore(S_FOLDER).put(folder);
    await txDone(tx);
  }

  async deleteFolder(folderId: string): Promise<void> {
    const tx = (await this.getDb()).transaction(S_FOLDER, 'readwrite');
    tx.objectStore(S_FOLDER).delete(folderId);
    await txDone(tx);
  }

  async getActiveFolderId(workspaceId: string): Promise<string | null> {
    const row = await reqRes<{ key: string; value: string } | undefined>((await this.getDb()).transaction(S_META, 'readonly').objectStore(S_META).get(`activeFolderId:${workspaceId}`));
    return row?.value ?? null;
  }

  async setActiveFolderId(workspaceId: string, folderId: string): Promise<void> {
    const tx = (await this.getDb()).transaction(S_META, 'readwrite');
    tx.objectStore(S_META).put({ key: `activeFolderId:${workspaceId}`, value: folderId });
    await txDone(tx);
  }

  async getReference(id: string): Promise<ReferenceItem | null> {
    const store = (await this.getDb()).transaction(S_REF).objectStore(S_REF);
    return (await reqRes<ReferenceItem | undefined>(store.get(id))) ?? null;
  }

  async listFolderReferences(workspaceId: string, folderId: string): Promise<ReferenceItem[]> {
    const store = (await this.getDb()).transaction(S_REF).objectStore(S_REF);
    const rows = await reqRes<ReferenceItem[]>(store.index('byFolder').getAll([workspaceId, folderId]));
    return rows.sort((a, b) => a.zIndex - b.zIndex);
  }

  async listReferences(workspaceId: string): Promise<ReferenceItem[]> {
    const items = await reqRes<ReferenceItem[]>((await this.getDb()).transaction(S_REF, 'readonly').objectStore(S_REF).index('byWorkspace').getAll(workspaceId));
    return items.sort((a, b) => a.zIndex - b.zIndex);
  }

  async commitWorkspacePatch(patch: WorkspacePatchCommit): Promise<WorkspacePatchResult> {
    return this.enqueue(patch.workspaceId, async () => {
      const tx = (await this.getDb()).transaction([S_WS, S_REF], 'readwrite');
      const wsStore = tx.objectStore(S_WS);
      const refStore = tx.objectStore(S_REF);
      const wsRecord = await reqRes<Workspace | undefined>(wsStore.get(patch.workspaceId));
      const curRev = wsRecord?.revision ?? 0;
      if (patch.expectedRevision !== undefined && patch.expectedRevision !== curRev) {
        try { tx.abort(); } catch { /* ignore */ }
        throw new RevisionConflictError(patch.workspaceId, patch.expectedRevision, curRev);
      }
      let writtenCount = 1;
      for (const id of patch.deleteIds) { refStore.delete(id); writtenCount += 1; }
      for (const item of patch.upsert) { if (item.workspaceId === patch.workspaceId) { refStore.put(indexedReference(item)); writtenCount += 1; } }
      const nextRevision = curRev + 1;
      const now = Date.now();
      wsStore.put(wsRecord ? { ...wsRecord, revision: nextRevision, updatedAt: now } : { id: patch.workspaceId, name: 'Library', camera: { ...DEFAULT_CAMERA }, revision: nextRevision, createdAt: now, updatedAt: now });
      await txDone(tx);
      return { revision: nextRevision, writtenCount };
    });
  }

  async saveReference(item: ReferenceItem): Promise<void> { await this.commitWorkspacePatch({ workspaceId: item.workspaceId, upsert: [item], deleteIds: [] }); }

  async saveReferencesBatch(items: readonly ReferenceItem[]): Promise<void> {
    const byWs = new Map<string, ReferenceItem[]>();
    for (const item of items) { const list = byWs.get(item.workspaceId) ?? []; list.push(item); byWs.set(item.workspaceId, list); }
    for (const [workspaceId, list] of byWs) await this.commitWorkspacePatch({ workspaceId, upsert: list, deleteIds: [] });
  }

  async deleteReferences(ids: readonly string[]): Promise<void> {
    if (!ids.length) return;
    const tx = (await this.getDb()).transaction(S_REF, 'readwrite');
    const store = tx.objectStore(S_REF);
    for (const id of ids) store.delete(id);
    await txDone(tx);
  }

  async replaceWorkspaceReferences(workspaceId: string, items: readonly ReferenceItem[]): Promise<void> {
    return this.enqueue(workspaceId, async () => {
      const existing = await this.listReferences(workspaceId);
      const tx = (await this.getDb()).transaction([S_WS, S_REF], 'readwrite');
      const wsStore = tx.objectStore(S_WS);
      const refStore = tx.objectStore(S_REF);
      const keep = new Set(items.map((it) => it.id));
      for (const old of existing) if (!keep.has(old.id)) refStore.delete(old.id);
      for (const item of items) refStore.put(indexedReference(item));
      const ws = await reqRes<Workspace | undefined>(wsStore.get(workspaceId));
      if (ws) wsStore.put({ ...ws, revision: (ws.revision ?? 0) + 1, updatedAt: Date.now() });
      await txDone(tx);
    });
  }

  async saveAsset(asset: AssetRecord): Promise<void> {
    const tx = (await this.getDb()).transaction(S_ASSET, 'readwrite');
    tx.objectStore(S_ASSET).put(asset);
    await txDone(tx);
  }

  async getAsset(assetId: string): Promise<AssetRecord | null> {
    return (await reqRes<AssetRecord | undefined>((await this.getDb()).transaction(S_ASSET, 'readonly').objectStore(S_ASSET).get(assetId))) ?? null;
  }

  async deleteAsset(assetId: string): Promise<void> {
    const tx = (await this.getDb()).transaction(S_ASSET, 'readwrite');
    tx.objectStore(S_ASSET).delete(assetId);
    await txDone(tx);
  }

  async garbageCollectAssets(protectedAssetIds?: ReadonlySet<string>): Promise<{ removedCount: number }> {
    const db = await this.getDb();
    const readTx = db.transaction([S_REF, S_ASSET], 'readonly');
    const [allRefs, assetKeys] = await Promise.all([
      reqRes<ReferenceItem[]>(readTx.objectStore(S_REF).getAll()),
      reqRes<IDBValidKey[]>(readTx.objectStore(S_ASSET).getAllKeys()),
    ]);
    const live = new Set<string>(protectedAssetIds ?? []);
    for (const r of allRefs) { if (r.assetId) live.add(r.assetId); if (r.posterAssetId) live.add(r.posterAssetId); if (r.thumbAssetId) live.add(r.thumbAssetId); }
    const stale = assetKeys.map(String).filter((k) => !live.has(k));
    if (!stale.length) return { removedCount: 0 };
    const tx = db.transaction(S_ASSET, 'readwrite');
    const store = tx.objectStore(S_ASSET);
    for (const key of stale) store.delete(key);
    await txDone(tx);
    return { removedCount: stale.length };
  }

  async getCapabilityPayload<TPayload = unknown>(payloadId: string): Promise<CapabilityPayloadRecord<TPayload> | null> {
    return (await reqRes<CapabilityPayloadRecord<TPayload> | undefined>((await this.getDb()).transaction(S_CAP, 'readonly').objectStore(S_CAP).get(payloadId))) ?? null;
  }

  async putCapabilityPayload<TPayload = unknown>(record: CapabilityPayloadRecord<TPayload>): Promise<void> {
    const tx = (await this.getDb()).transaction(S_CAP, 'readwrite');
    tx.objectStore(S_CAP).put(record);
    await txDone(tx);
  }

  async deleteCapabilityPayload(payloadId: string): Promise<void> {
    const tx = (await this.getDb()).transaction(S_CAP, 'readwrite');
    tx.objectStore(S_CAP).delete(payloadId);
    await txDone(tx);
  }

  async exportLibraryBlob(): Promise<{ blob: Blob; referenceCount: number; assetCount: number }> {
    const db = await this.getDb();
    const tx = db.transaction([S_WS, S_FOLDER, S_REF, S_CAP, S_ASSET], 'readonly');
    const [workspaces, folders, references, payloads, assetKeys] = await Promise.all([
      reqRes<Workspace[]>(tx.objectStore(S_WS).getAll()),
      reqRes<SpatialFolder[]>(tx.objectStore(S_FOLDER).getAll()),
      reqRes<ReferenceItem[]>(tx.objectStore(S_REF).getAll()),
      reqRes<CapabilityPayloadRecord[]>(tx.objectStore(S_CAP).getAll()),
      reqRes<IDBValidKey[]>(tx.objectStore(S_ASSET).getAllKeys()),
    ]);
    const liveWorkspaces = workspaces.filter((w) => !w.isDemo);
    const liveWsIds = new Set(liveWorkspaces.map((w) => w.id));
    const liveFolders = folders.filter((f) => liveWsIds.has(f.workspaceId));
    const parts: string[] = [
      `${JSON.stringify({ type: 'header', schemaVersion: 2, exportedAt: Date.now(), manifestRequired: true } satisfies NdjsonBackupRecord)}\n`,
    ];
    for (const ws of liveWorkspaces) parts.push(`${JSON.stringify({ type: 'workspace', workspace: ws } satisfies NdjsonBackupRecord)}\n`);
    for (const folder of liveFolders) parts.push(`${JSON.stringify({ type: 'folder', folder } satisfies NdjsonBackupRecord)}\n`);
    for (const ref of references) parts.push(`${JSON.stringify({ type: 'reference', reference: ref } satisfies NdjsonBackupRecord)}\n`);
    for (const record of payloads) parts.push(`${JSON.stringify({ type: 'capability-payload', record } satisfies NdjsonBackupRecord)}\n`);
    let assetCount = 0;
    for (const key of assetKeys) {
      const asset = await this.getAsset(String(key));
      if (asset) { parts.push(await assetLine(asset)); assetCount += 1; }
    }
    const contentDigest = await computeBackupLinesDigest(parts);
    parts.push(`${JSON.stringify({
      type: 'manifest',
      schemaVersion: 2,
      workspaceCount: liveWorkspaces.length,
      folderCount: liveFolders.length,
      referenceCount: references.length,
      capabilityPayloadCount: payloads.length,
      assetCount,
      contentDigest,
    } satisfies NdjsonBackupRecord)}\n`);
    return { blob: new Blob(parts, { type: 'application/x-ndjson' }), referenceCount: references.length, assetCount };
  }

  async importLibraryStream(file: Blob): Promise<BackupImportSummary> {
    const probe = (await file.slice(0, 256).text()).trimStart();
    if (!probe) throw new Error('This backup file is empty.');
    const firstLine = (probe.indexOf('\n') === -1 ? probe : probe.slice(0, probe.indexOf('\n'))).trim();
    let isV2 = false;
    try { const h = JSON.parse(firstLine) as { type?: string; schemaVersion?: number }; isV2 = h?.type === 'header' && h?.schemaVersion === 2; } catch { isV2 = false; }
    if (!isV2) {
      const payload = JSON.parse(await file.text()) as LibraryExportPayload;
      const s = await this.importLibrarySnapshot(payload);
      return { workspaceCount: s.workspaceCount, itemCount: s.itemCount, assetCount: payload.assets?.length ?? 0, format: 'json-v1' };
    }
    const { restoreBrowserLibrary } = await import('./validateBackup');
    return restoreBrowserLibrary(await this.getDb(), file);
  }

  async exportLibrarySnapshot(): Promise<LibraryExportPayload> {
    const tx = (await this.getDb()).transaction([S_WS, S_REF, S_ASSET], 'readonly');
    const [workspaces, references, rawAssets] = await Promise.all([
      reqRes<Workspace[]>(tx.objectStore(S_WS).getAll()),
      reqRes<ReferenceItem[]>(tx.objectStore(S_REF).getAll()),
      reqRes<AssetRecord[]>(tx.objectStore(S_ASSET).getAll()),
    ]);
    const assets: SerializedAsset[] = [];
    for (const a of rawAssets) {
      assets.push({ id: a.id, mimeType: a.mimeType, byteSize: a.byteSize, contentHash: a.contentHash, width: a.width, height: a.height, createdAt: a.createdAt, dataUrl: `data:${a.mimeType || 'application/octet-stream'};base64,${await blobToBase64(a.blob)}` });
    }
    return { schemaVersion: 1, exportedAt: Date.now(), workspaces: workspaces.filter((w) => !w.isDemo), references, assets };
  }

  async importLibrarySnapshot(payload: LibraryExportPayload): Promise<{ workspaceCount: number; itemCount: number }> {
    if (!payload || payload.schemaVersion !== 1 || !Array.isArray(payload.workspaces) || !Array.isArray(payload.references)) {
      throw new Error('This file is not a valid Relic library backup.');
    }
    const decoded: AssetRecord[] = [];
    for (const sa of payload.assets || []) decoded.push({ ...sa, blob: await dataUrlToBlob(sa.dataUrl) });
    const tx = (await this.getDb()).transaction([S_WS, S_REF, S_ASSET], 'readwrite');
    for (const ws of payload.workspaces) if (!ws.isDemo) tx.objectStore(S_WS).put(ws);
    for (const ref of payload.references) tx.objectStore(S_REF).put(indexedReference(ref));
    for (const a of decoded) tx.objectStore(S_ASSET).put(a);
    await txDone(tx);
    return { workspaceCount: payload.workspaces.filter((w) => !w.isDemo).length, itemCount: payload.references.length };
  }
}

export const relicStorage: RelicStorageAdapter = new IndexedDbRelicStorage();

export function createCameraSaveDebouncer(saveFn: (workspaceId: string, camera: CameraState) => void, delayMs = 260) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return (workspaceId: string, camera: CameraState) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; saveFn(workspaceId, { ...camera }); }, delayMs);
  };
}
