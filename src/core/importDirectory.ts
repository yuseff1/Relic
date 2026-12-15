import type { AssetRecord, ReferenceItem, SpatialFolder, Workspace } from '../types/relic';
import { computeFitCamera, DEFAULT_CAMERA, findOpenPlacement } from './camera';
import { computeBlobSha256 } from './sha256';
import { fitDisplayDimensions, measureImageFile, measureVideoFile } from './mediaFile';
import { S_ASSET, S_FOLDER, S_REF, S_WS, reqRes, txDone } from './storage';

export type DirectoryEntry = { path: string; file?: File };

export async function* readDirectory(dir: FileSystemDirectoryHandle, signal: AbortSignal,
  path = dir.name): AsyncGenerator<DirectoryEntry> {
  signal.throwIfAborted();
  yield { path };
  const entries = dir as FileSystemDirectoryHandle & {
    values(): AsyncIterable<FileSystemFileHandle | FileSystemDirectoryHandle>;
  };
  for await (const child of entries.values()) {
    signal.throwIfAborted();
    const relative = path + '/' + child.name;
    if (child.kind === 'directory') yield* readDirectory(child, signal, relative);
    else yield { path: relative, file: await child.getFile() };
  }
}

type ImportOptions = {
  workspaceId: string; parentId: string; anchor: { x: number; y: number };
  viewport: { width: number; height: number };
  signal: AbortSignal; progress?: (files: number) => void;
};

export async function importDirectory(db: IDBDatabase,
  entries: Iterable<DirectoryEntry> | AsyncIterable<DirectoryEntry>, options: ImportOptions) {
  const { workspaceId, parentId, signal, viewport, anchor } = options;
  const now = Date.now();
  const nodes = new Map<string, { folder: SpatialFolder; portal: ReferenceItem; items: ReferenceItem[] }>();
  const assets = new Map<string, AssetRecord>();
  const references: ReferenceItem[] = [];
  let files = 0;
  let root = '';

  function reference(folderId: string, title: string, kind: ReferenceItem['kind']): ReferenceItem {
    const item: ReferenceItem = {
      id: crypto.randomUUID(), workspaceId, folderId, title, kind, note: '', tags: [],
      x: 0, y: 0, width: 280, height: 188, naturalWidth: 280, naturalHeight: 188,
      zIndex: references.length + 1, createdAt: now, updatedAt: now,
      provenance: { capturedAt: now, archiveStatus: 'archived-local' },
    };
    references.push(item);
    return item;
  }

  async function archive(blob: Blob, width: number, height: number) {
    const contentHash = await computeBlobSha256(blob);
    signal.throwIfAborted();
    const existing = assets.get(contentHash);
    if (existing) return existing;
    const asset = { id: crypto.randomUUID(), blob, contentHash, mimeType: blob.type || 'application/octet-stream',
      byteSize: blob.size, width, height, createdAt: now };
    assets.set(contentHash, asset);
    return asset;
  }

  for await (const { path, file } of entries) {
    signal.throwIfAborted();
    const parts = path.split('/');
    root ||= parts[0];
    if (parts[0] !== root || parts.some(p => !p || p === '.' || p === '..') ||
        (file && (parts.length < 2 || parts.pop() !== file.name))) throw Error('Invalid folder path.');
    let key = '';
    for (const name of parts) {
      const parent = nodes.get(key);
      key = key ? key + '/' + name : name;
      if (nodes.has(key)) continue;
      const parentFolderId = parent?.folder.id ?? parentId;
      const folder: SpatialFolder = {
        id: crypto.randomUUID(), name, workspaceId, parentFolderId, camera: { ...DEFAULT_CAMERA },
        workingState: { selectedIds: [], inspectedId: null, lastVisitedAt: now },
        createdAt: now, updatedAt: now, revision: 0,
      };
      const portal = reference(parentFolderId, name, 'folder');
      portal.folderPortal = { targetFolderId: folder.id };
      parent?.items.push(portal);
      nodes.set(key, { folder, portal, items: [] });
    }
    if (!file) continue;
    const node = nodes.get(key)!;
    const kind = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : 'note';
    const item = reference(node.folder.id, file.name, kind);
    node.items.push(item);
    if (kind === 'note') {
      item.tags = ['file'];
      item.note = file.type.startsWith('text/') || /\.(md|txt)$/i.test(file.name)
        ? await file.slice(0, 4096).text() : 'Open to download the original file.';
    } else {
      const meta = kind === 'video' ? await measureVideoFile(file) : await measureImageFile(file);
      item.naturalWidth = meta.width;
      item.naturalHeight = meta.height;
      Object.assign(item, fitDisplayDimensions(meta.width, meta.height, 320));
      if ('durationSec' in meta && typeof meta.durationSec === 'number') {
        item.video = { durationSec: meta.durationSec, fps: 24, currentPreviewSec: 0 };
        if ('posterBlob' in meta && meta.posterBlob instanceof Blob)
          item.posterAssetId = (await archive(meta.posterBlob, meta.width, meta.height)).id;
      }
    }
    const asset = await archive(file.slice(0, file.size, file.type), item.naturalWidth, item.naturalHeight);
    item.assetId = asset.id;
    Object.assign(item.provenance, { originalFilename: file.name, mimeType: asset.mimeType,
      byteSize: file.size, contentHash: asset.contentHash });
    files++;
    options.progress?.(files);
  }
  signal.throwIfAborted();
  const top = nodes.get(root);
  if (!top) throw Error('No directory selected.');
  for (const { items, folder, portal } of nodes.values()) {
    portal.folderPortal!.itemCount = items.length;
    const columns = Math.max(1, Math.ceil(Math.sqrt(items.length * 1.4)));
    items.forEach((item, i) => {
      item.x = (i % columns) * 352 - item.width / 2;
      item.y = Math.floor(i / columns) * 352 - item.height / 2;
    });
    folder.camera = computeFitCamera(items, viewport.width, viewport.height);
  }

  // Decode and hash before opening a single transaction. A quota failure or
  // cancellation rolls back the portal, descendants and original bytes together.
  const tx = db.transaction([S_WS, S_FOLDER, S_REF, S_ASSET], 'readwrite', { durability: 'strict' });
  const done = txDone(tx);
  const abort = () => { try { tx.abort(); } catch { /* already settled */ } };
  signal.addEventListener('abort', abort);
  try {
    const refs = tx.objectStore(S_REF);
    const [ws, parent, siblings] = await Promise.all([
      reqRes<Workspace | undefined>(tx.objectStore(S_WS).get(workspaceId)),
      reqRes<SpatialFolder | undefined>(tx.objectStore(S_FOLDER).get(parentId)),
      reqRes<ReferenceItem[]>(refs.index('byFolder').getAll([workspaceId, parentId])),
    ]);
    if (!ws || parent?.workspaceId !== workspaceId) throw Error('The destination folder no longer exists.');
    Object.assign(top.portal, findOpenPlacement(siblings, 280, 188, anchor.x, anchor.y));
    top.portal.zIndex = siblings.reduce((max, r) => Math.max(max, r.zIndex), 0) + 1;
    for (const { folder } of nodes.values()) tx.objectStore(S_FOLDER).add(folder);
    for (const item of references) refs.add(item);
    for (const asset of assets.values()) tx.objectStore(S_ASSET).add(asset);
    tx.objectStore(S_WS).put({ ...ws, revision: (ws.revision ?? 0) + 1, updatedAt: Date.now() });
    await done;
  } catch (error) {
    abort();
    await done.catch(() => {});
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
  }
  return { folder: top.folder, files };
}
