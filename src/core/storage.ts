import type { AssetRecord, CameraState, ReferenceItem, Workspace } from '../types/relic';
import { DEFAULT_CAMERA } from './camera';

/**
 * Storage boundary designed so the web preview uses IndexedDB + Blobs,
 * while a future Tauri desktop build swaps in SQLite + local filesystem behind this exact interface.
 */
export interface RelicStorageAdapter {
  init(): Promise<void>;
  listWorkspaces(): Promise<Workspace[]>;
  saveWorkspace(workspace: Workspace): Promise<void>;
  deleteWorkspace(workspaceId: string): Promise<void>;
  getActiveWorkspaceId(): Promise<string | null>;
  setActiveWorkspaceId(workspaceId: string): Promise<void>;
  listReferences(workspaceId: string): Promise<ReferenceItem[]>;
  saveReference(item: ReferenceItem): Promise<void>;
  saveReferencesBatch(items: readonly ReferenceItem[]): Promise<void>;
  deleteReferences(ids: readonly string[]): Promise<void>;
  replaceWorkspaceReferences(workspaceId: string, items: readonly ReferenceItem[]): Promise<void>;
  saveAsset(asset: AssetRecord): Promise<void>;
  getAsset(assetId: string): Promise<AssetRecord | null>;
  exportLibrarySnapshot(): Promise<LibraryExportPayload>;
  importLibrarySnapshot(payload: LibraryExportPayload): Promise<{ workspaceCount: number; itemCount: number }>;
}

export interface SerializedAsset {
  id: string;
  mimeType: string;
  byteSize: number;
  contentHash: string;
  width: number;
  height: number;
  createdAt: number;
  dataUrl: string;
}

export interface LibraryExportPayload {
  schemaVersion: 1;
  exportedAt: number;
  workspaces: Workspace[];
  references: ReferenceItem[];
  assets: SerializedAsset[];
}

const DB_NAME = 'relic-library-v1';
const DB_VERSION = 1;
const STORE_WORKSPACES = 'workspaces';
const STORE_REFERENCES = 'references';
const STORE_ASSETS = 'assets';
const STORE_META = 'meta';

export const DEFAULT_WORKSPACE_ID = 'library-default';

function openRelicDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Local browser storage (IndexedDB) is unavailable in this environment.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_WORKSPACES)) {
        db.createObjectStore(STORE_WORKSPACES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_REFERENCES)) {
        const refStore = db.createObjectStore(STORE_REFERENCES, { keyPath: 'id' });
        refStore.createIndex('byWorkspace', 'workspaceId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_ASSETS)) {
        db.createObjectStore(STORE_ASSETS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error('Could not open local Relic library database.'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Storage commit failed.'));
    tx.onabort = () => reject(tx.error || new Error('Storage transaction was interrupted.'));
  });
}

function reqResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Storage read failed.'));
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not encode local asset for export.'));
    reader.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

class IndexedDbRelicStorage implements RelicStorageAdapter {
  private db: IDBDatabase | null = null;

  private async getDb(): Promise<IDBDatabase> {
    if (!this.db) {
      this.db = await openRelicDb();
    }
    return this.db;
  }

  async init(): Promise<void> {
    const db = await this.getDb();
    const existing = await this.listWorkspaces();
    if (existing.length === 0) {
      const now = Date.now();
      const defaultWorkspace: Workspace = {
        id: DEFAULT_WORKSPACE_ID,
        name: 'Library',
        camera: { ...DEFAULT_CAMERA },
        createdAt: now,
        updatedAt: now,
      };
      const tx = db.transaction(STORE_WORKSPACES, 'readwrite');
      tx.objectStore(STORE_WORKSPACES).put(defaultWorkspace);
      await txDone(tx);
    }
  }

  async listWorkspaces(): Promise<Workspace[]> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_WORKSPACES, 'readonly');
    const all = await reqResult<Workspace[]>(tx.objectStore(STORE_WORKSPACES).getAll());
    return all.sort((a, b) => a.createdAt - b.createdAt);
  }

  async saveWorkspace(workspace: Workspace): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_WORKSPACES, 'readwrite');
    tx.objectStore(STORE_WORKSPACES).put(workspace);
    await txDone(tx);
  }

  async deleteWorkspace(workspaceId: string): Promise<void> {
    const db = await this.getDb();
    const refs = await this.listReferences(workspaceId);
    const tx = db.transaction([STORE_WORKSPACES, STORE_REFERENCES], 'readwrite');
    tx.objectStore(STORE_WORKSPACES).delete(workspaceId);
    const refStore = tx.objectStore(STORE_REFERENCES);
    for (const ref of refs) {
      refStore.delete(ref.id);
    }
    await txDone(tx);
  }

  async getActiveWorkspaceId(): Promise<string | null> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_META, 'readonly');
    const row = await reqResult<{ key: string; value: string } | undefined>(
      tx.objectStore(STORE_META).get('activeWorkspaceId'),
    );
    return row?.value ?? null;
  }

  async setActiveWorkspaceId(workspaceId: string): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put({ key: 'activeWorkspaceId', value: workspaceId });
    await txDone(tx);
  }

  async listReferences(workspaceId: string): Promise<ReferenceItem[]> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_REFERENCES, 'readonly');
    const idx = tx.objectStore(STORE_REFERENCES).index('byWorkspace');
    const items = await reqResult<ReferenceItem[]>(idx.getAll(workspaceId));
    return items.sort((a, b) => a.zIndex - b.zIndex);
  }

  async saveReference(item: ReferenceItem): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_REFERENCES, 'readwrite');
    tx.objectStore(STORE_REFERENCES).put(item);
    await txDone(tx);
  }

  async saveReferencesBatch(items: readonly ReferenceItem[]): Promise<void> {
    if (items.length === 0) return;
    const db = await this.getDb();
    const tx = db.transaction(STORE_REFERENCES, 'readwrite');
    const store = tx.objectStore(STORE_REFERENCES);
    for (const item of items) {
      store.put(item);
    }
    await txDone(tx);
  }

  async deleteReferences(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    const db = await this.getDb();
    const tx = db.transaction(STORE_REFERENCES, 'readwrite');
    const store = tx.objectStore(STORE_REFERENCES);
    for (const id of ids) {
      store.delete(id);
    }
    await txDone(tx);
  }

  async replaceWorkspaceReferences(
    workspaceId: string,
    items: readonly ReferenceItem[],
  ): Promise<void> {
    const existing = await this.listReferences(workspaceId);
    const db = await this.getDb();
    const tx = db.transaction(STORE_REFERENCES, 'readwrite');
    const store = tx.objectStore(STORE_REFERENCES);
    const keepIds = new Set(items.map((it) => it.id));
    for (const old of existing) {
      if (!keepIds.has(old.id)) {
        store.delete(old.id);
      }
    }
    for (const item of items) {
      store.put(item);
    }
    await txDone(tx);
  }

  async saveAsset(asset: AssetRecord): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_ASSETS, 'readwrite');
    tx.objectStore(STORE_ASSETS).put(asset);
    await txDone(tx);
  }

  async getAsset(assetId: string): Promise<AssetRecord | null> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_ASSETS, 'readonly');
    const found = await reqResult<AssetRecord | undefined>(
      tx.objectStore(STORE_ASSETS).get(assetId),
    );
    return found ?? null;
  }

  async exportLibrarySnapshot(): Promise<LibraryExportPayload> {
    const db = await this.getDb();
    const tx = db.transaction([STORE_WORKSPACES, STORE_REFERENCES, STORE_ASSETS], 'readonly');
    const workspaces = await reqResult<Workspace[]>(tx.objectStore(STORE_WORKSPACES).getAll());
    const references = await reqResult<ReferenceItem[]>(tx.objectStore(STORE_REFERENCES).getAll());
    const rawAssets = await reqResult<AssetRecord[]>(tx.objectStore(STORE_ASSETS).getAll());

    const assets: SerializedAsset[] = [];
    for (const asset of rawAssets) {
      const dataUrl = await blobToDataUrl(asset.blob);
      assets.push({
        id: asset.id,
        mimeType: asset.mimeType,
        byteSize: asset.byteSize,
        contentHash: asset.contentHash,
        width: asset.width,
        height: asset.height,
        createdAt: asset.createdAt,
        dataUrl,
      });
    }

    return {
      schemaVersion: 1,
      exportedAt: Date.now(),
      workspaces,
      references,
      assets,
    };
  }

  async importLibrarySnapshot(
    payload: LibraryExportPayload,
  ): Promise<{ workspaceCount: number; itemCount: number }> {
    if (!payload || payload.schemaVersion !== 1 || !Array.isArray(payload.workspaces) || !Array.isArray(payload.references)) {
      throw new Error('This file is not a valid Relic library backup.');
    }
    const db = await this.getDb();

    // Decode blobs before opening IDB transaction so transaction never auto-commits during async fetch
    const decodedAssets: AssetRecord[] = [];
    for (const sa of payload.assets || []) {
      const blob = await dataUrlToBlob(sa.dataUrl);
      decodedAssets.push({
        id: sa.id,
        blob,
        mimeType: sa.mimeType,
        byteSize: sa.byteSize,
        contentHash: sa.contentHash,
        width: sa.width,
        height: sa.height,
        createdAt: sa.createdAt,
      });
    }

    const tx = db.transaction([STORE_WORKSPACES, STORE_REFERENCES, STORE_ASSETS], 'readwrite');
    const wsStore = tx.objectStore(STORE_WORKSPACES);
    const refStore = tx.objectStore(STORE_REFERENCES);
    const assetStore = tx.objectStore(STORE_ASSETS);

    for (const ws of payload.workspaces) {
      if (!ws.isDemo) wsStore.put(ws);
    }
    for (const ref of payload.references) {
      refStore.put(ref);
    }
    for (const asset of decodedAssets) {
      assetStore.put(asset);
    }

    await txDone(tx);
    return {
      workspaceCount: payload.workspaces.filter((w) => !w.isDemo).length,
      itemCount: payload.references.length,
    };
  }
}

export const relicStorage: RelicStorageAdapter = new IndexedDbRelicStorage();

export function createCameraSaveDebouncer(
  saveFn: (workspaceId: string, camera: CameraState) => void,
  delayMs = 260,
): (workspaceId: string, camera: CameraState) => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return (workspaceId: string, camera: CameraState) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      saveFn(workspaceId, { ...camera });
    }, delayMs);
  };
}
