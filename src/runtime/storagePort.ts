import { DEFAULT_CAMERA } from '../core/camera';
import { RevisionConflictError } from '../core/storage';
import {
  cloneSpatialFolder, cloneSpatialObject, makeRootFolder, rootFolderId,
  type AssetRecord, type AuditEntry, type CapabilityPayloadRecord, type SearchScope,
  type SpatialFolder, type SpatialObject, type SpatialRelationship, type Workspace, type WorldRect,
} from './types';

export interface RuntimeObjectPatch {
  workspaceId: string; expectedRevision?: number;
  upsert: readonly SpatialObject[]; deleteIds: readonly string[];
  upsertRelationships?: readonly SpatialRelationship[]; deleteRelationshipIds?: readonly string[];
  idempotency?: { key: string; commandType: string; resultJson: string };
  auditEntry?: AuditEntry;
}

export interface RuntimePatchResult { revision: number; writtenCount: number; }
export interface RuntimeSearchOptions { folderId?: string; scope?: SearchScope; }
export interface RuntimeSearchHit { objectId: string; folderId: string; score: number; }
export interface StorageIntegrityReport { ok: boolean; backend: 'memory' | 'indexeddb' | 'sqlite-wal'; details: string; }

/** Collects `rootId` and every descendant folder ID in `folders` (cycle-safe). */
export function collectSubtreeFolderIds(folders: readonly SpatialFolder[], rootId: string): Set<string> {
  const byParent = new Map<string, string[]>();
  for (const f of folders) {
    if (f.parentFolderId) {
      const list = byParent.get(f.parentFolderId) ?? [];
      list.push(f.id);
      byParent.set(f.parentFolderId, list);
    }
  }
  const visited = new Set<string>([rootId]);
  const stack = [rootId];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const childId of byParent.get(cur) ?? []) {
      if (!visited.has(childId)) {
        visited.add(childId);
        stack.push(childId);
      }
    }
  }
  return visited;
}

/** Resolves ancestor chain from root folder down to `folderId` (cycle-safe). */
export function resolveFolderPath(folders: readonly SpatialFolder[], folderId: string): SpatialFolder[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const chain: SpatialFolder[] = [];
  const seen = new Set<string>();
  let cur: SpatialFolder | undefined = byId.get(folderId);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.push(cloneSpatialFolder(cur));
    cur = cur.parentFolderId ? byId.get(cur.parentFolderId) : undefined;
  }
  return chain.reverse();
}

export interface RuntimeStoragePort {
  readonly backendName: 'memory' | 'indexeddb' | 'sqlite-wal';
  init(): Promise<void>;
  close?(): Promise<void>;
  listWorkspaces(): Promise<Workspace[]>;
  getWorkspace(workspaceId: string): Promise<Workspace | null>;
  saveWorkspace(workspace: Workspace): Promise<void>;
  deleteWorkspace(workspaceId: string): Promise<void>;
  getActiveWorkspaceId(): Promise<string | null>;
  setActiveWorkspaceId(workspaceId: string): Promise<void>;
  listFolders(workspaceId: string): Promise<SpatialFolder[]>;
  getFolder(folderId: string): Promise<SpatialFolder | null>;
  saveFolder(folder: SpatialFolder): Promise<void>;
  deleteFolder(workspaceId: string, folderId: string): Promise<{ deletedFolderIds: string[]; deletedObjectIds: string[] }>;
  getActiveFolderId(workspaceId: string): Promise<string | null>;
  setActiveFolderId(workspaceId: string, folderId: string): Promise<void>;
  listObjects(workspaceId: string, folderId?: string): Promise<SpatialObject[]>;
  getObject(objectId: string): Promise<SpatialObject | null>;
  queryViewport(workspaceId: string, rect: WorldRect, folderId?: string): Promise<SpatialObject[]>;
  searchObjects(workspaceId: string, query: string, limit?: number, options?: RuntimeSearchOptions): Promise<RuntimeSearchHit[]>;
  commitPatch(patch: RuntimeObjectPatch): Promise<RuntimePatchResult>;
  listRelationships(workspaceId: string, objectId?: string): Promise<SpatialRelationship[]>;
  getIdempotencyResult(workspaceId: string, idempotencyKey: string): Promise<string | null>;
  saveAsset(asset: AssetRecord): Promise<void>;
  getAsset(assetId: string): Promise<AssetRecord | null>;
  deleteAsset(assetId: string): Promise<void>;
  garbageCollectAssets(protectedAssetIds?: ReadonlySet<string>): Promise<{ removedCount: number }>;
  getCapabilityPayload<TPayload = unknown>(payloadId: string): Promise<CapabilityPayloadRecord<TPayload> | null>;
  putCapabilityPayload<TPayload = unknown>(record: CapabilityPayloadRecord<TPayload>): Promise<void>;
  deleteCapabilityPayload(payloadId: string): Promise<void>;
  appendAuditEntry(entry: AuditEntry): Promise<void>;
  listAuditEntries(workspaceId?: string, limit?: number): Promise<AuditEntry[]>;
  checkIntegrity(): Promise<StorageIntegrityReport>;
}

/** Transactional in-memory RuntimeStoragePort with Spatial Folders and fault injection for deterministic/differential tests. */
export class MemoryRuntimeStorage implements RuntimeStoragePort {
  readonly backendName = 'memory' as const;
  private readonly workspaces = new Map<string, Workspace>();
  private readonly folders = new Map<string, SpatialFolder>();
  private readonly activeFolders = new Map<string, string>();
  private readonly objects = new Map<string, SpatialObject>();
  private readonly relationships = new Map<string, SpatialRelationship>();
  private readonly assets = new Map<string, AssetRecord>();
  private readonly payloads = new Map<string, CapabilityPayloadRecord>();
  private readonly idempotency = new Map<string, string>();
  private readonly audits: AuditEntry[] = [];
  private activeWorkspaceId: string | null = null;
  public failNextCommit: Error | null = null;
  public totalObjectRowsWritten = 0;

  private ensureRootFolder(ws: Workspace): void {
    const rid = rootFolderId(ws.id);
    if (!this.folders.has(rid)) this.folders.set(rid, makeRootFolder(ws));
  }

  async init(): Promise<void> {
    if (this.workspaces.size === 0) {
      const now = Date.now();
      const ws: Workspace = { id: 'library-default', name: 'Library', camera: { ...DEFAULT_CAMERA }, revision: 0, createdAt: now, updatedAt: now };
      this.workspaces.set(ws.id, ws);
      this.ensureRootFolder(ws);
    }
  }

  async listWorkspaces(): Promise<Workspace[]> {
    return [...this.workspaces.values()].map((w) => ({ ...w, camera: { ...w.camera }, revision: w.revision ?? 0 })).sort((a, b) => a.createdAt - b.createdAt);
  }
  async getWorkspace(id: string): Promise<Workspace | null> {
    const w = this.workspaces.get(id);
    return w ? { ...w, camera: { ...w.camera }, revision: w.revision ?? 0 } : null;
  }
  async saveWorkspace(ws: Workspace): Promise<void> {
    const prev = this.workspaces.get(ws.id);
    const saved: Workspace = { ...ws, camera: { ...ws.camera }, revision: Math.max(prev?.revision ?? 0, ws.revision ?? 0) };
    this.workspaces.set(ws.id, saved);
    this.ensureRootFolder(saved);
  }
  async deleteWorkspace(id: string): Promise<void> {
    this.workspaces.delete(id);
    this.activeFolders.delete(id);
    for (const [k, v] of this.folders) if (v.workspaceId === id) this.folders.delete(k);
    for (const [k, v] of this.objects) if (v.workspaceId === id) this.objects.delete(k);
    for (const [k, v] of this.relationships) if (v.workspaceId === id) this.relationships.delete(k);
    for (const [k, v] of this.payloads) if (v.workspaceId === id) this.payloads.delete(k);
  }
  async getActiveWorkspaceId() { return this.activeWorkspaceId; }
  async setActiveWorkspaceId(id: string) { this.activeWorkspaceId = id; }

  async listFolders(workspaceId: string): Promise<SpatialFolder[]> {
    const ws = this.workspaces.get(workspaceId);
    if (ws) this.ensureRootFolder(ws);
    return [...this.folders.values()]
      .filter((f) => f.workspaceId === workspaceId)
      .map(cloneSpatialFolder)
      .sort((a, b) => (a.parentFolderId === null ? -1 : b.parentFolderId === null ? 1 : a.createdAt - b.createdAt || a.id.localeCompare(b.id)));
  }

  async getFolder(folderId: string): Promise<SpatialFolder | null> {
    const f = this.folders.get(folderId);
    return f ? cloneSpatialFolder(f) : null;
  }

  async saveFolder(folder: SpatialFolder): Promise<void> {
    this.folders.set(folder.id, cloneSpatialFolder(folder));
  }

  async deleteFolder(workspaceId: string, folderId: string): Promise<{ deletedFolderIds: string[]; deletedObjectIds: string[] }> {
    const wsFolders = [...this.folders.values()].filter((f) => f.workspaceId === workspaceId);
    if (!wsFolders.some((f) => f.id === folderId)) return { deletedFolderIds: [], deletedObjectIds: [] };
    const subtree = collectSubtreeFolderIds(wsFolders, folderId);
    const deletedFolderIds = [...subtree];
    for (const fid of subtree) this.folders.delete(fid);

    const deletedObjectIds: string[] = [];
    for (const [oid, obj] of this.objects) {
      if (obj.workspaceId !== workspaceId) continue;
      const objFolderId = obj.folderId ?? rootFolderId(workspaceId);
      const isPortalToDeleted = obj.payload.kind === 'folder' && subtree.has(obj.payload.targetFolderId);
      if (subtree.has(objFolderId) || isPortalToDeleted) {
        this.objects.delete(oid);
        deletedObjectIds.push(oid);
        for (const [rid, rel] of this.relationships) if (rel.sourceId === oid || rel.targetId === oid) this.relationships.delete(rid);
      }
    }
    const active = this.activeFolders.get(workspaceId);
    if (active && subtree.has(active)) this.activeFolders.set(workspaceId, rootFolderId(workspaceId));
    return { deletedFolderIds, deletedObjectIds };
  }

  async getActiveFolderId(workspaceId: string): Promise<string | null> {
    return this.activeFolders.get(workspaceId) ?? null;
  }

  async setActiveFolderId(workspaceId: string, folderId: string): Promise<void> {
    this.activeFolders.set(workspaceId, folderId);
  }

  async listObjects(workspaceId: string, folderId?: string): Promise<SpatialObject[]> {
    const rootId = rootFolderId(workspaceId);
    return [...this.objects.values()]
      .filter((o) => o.workspaceId === workspaceId && o.deletedAt === undefined && (!folderId || (o.folderId ?? rootId) === folderId))
      .map(cloneSpatialObject)
      .sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id));
  }
  async getObject(id: string): Promise<SpatialObject | null> {
    const o = this.objects.get(id);
    return !o || o.deletedAt !== undefined ? null : cloneSpatialObject(o);
  }
  async queryViewport(workspaceId: string, r: WorldRect, folderId?: string): Promise<SpatialObject[]> {
    const maxX = r.x + r.width, maxY = r.y + r.height;
    const rootId = rootFolderId(workspaceId);
    return [...this.objects.values()]
      .filter(
        (o) =>
          o.workspaceId === workspaceId &&
          o.deletedAt === undefined &&
          (!folderId || (o.folderId ?? rootId) === folderId) &&
          o.bounds.x <= maxX && o.bounds.x + o.bounds.width >= r.x &&
          o.bounds.y <= maxY && o.bounds.y + o.bounds.height >= r.y,
      )
      .map(cloneSpatialObject)
      .sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id));
  }
  async searchObjects(workspaceId: string, query: string, limit = 50, options?: RuntimeSearchOptions): Promise<RuntimeSearchHit[]> {
    const tokens = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    const rootId = rootFolderId(workspaceId);
    const scope: SearchScope = options?.scope ?? (options?.folderId ? 'current' : 'workspace');
    let allowedFolders: Set<string> | null = null;
    if (scope === 'current' && options?.folderId) {
      allowedFolders = new Set([options.folderId]);
    } else if (scope === 'subtree' && options?.folderId) {
      allowedFolders = collectSubtreeFolderIds(await this.listFolders(workspaceId), options.folderId);
    }

    const hits: RuntimeSearchHit[] = [];
    for (const o of this.objects.values()) {
      if (o.workspaceId !== workspaceId || o.deletedAt !== undefined) continue;
      const objFolderId = o.folderId ?? rootId;
      if (allowedFolders && !allowedFolders.has(objFolderId)) continue;
      const t = o.title.toLowerCase(), n = o.note.toLowerCase(), tags = o.tags.join(' ').toLowerCase();
      const d = (o.provenance.domain ?? '').toLowerCase(), k = o.kind.toLowerCase();
      const hay = `${t} ${n} ${tags} ${d} ${k}`;
      if (!tokens.every((tok) => hay.includes(tok))) continue;
      let score = 0;
      for (const tok of tokens) {
        if (t.includes(tok)) score += 3;
        if (tags.includes(tok)) score += 2;
        if (n.includes(tok)) score += 1;
        if (d.includes(tok) || k.includes(tok)) score += 1;
      }
      hits.push({ objectId: o.id, folderId: objFolderId, score });
    }
    return hits.sort((a, b) => b.score - a.score || a.objectId.localeCompare(b.objectId)).slice(0, limit);
  }

  async commitPatch(patch: RuntimeObjectPatch): Promise<RuntimePatchResult> {
    if (this.failNextCommit) { const e = this.failNextCommit; this.failNextCommit = null; throw e; }
    const ws = this.workspaces.get(patch.workspaceId);
    const curRev = ws?.revision ?? 0;
    if (patch.expectedRevision !== undefined && patch.expectedRevision !== curRev) {
      throw new RevisionConflictError(patch.workspaceId, patch.expectedRevision, curRev);
    }
    const delSet = new Set(patch.deleteIds);
    const upSet = new Set(patch.upsert.map((o) => o.id));
    for (const rel of patch.upsertRelationships ?? []) {
      const okS = !delSet.has(rel.sourceId) && (upSet.has(rel.sourceId) || this.objects.has(rel.sourceId));
      const okT = !delSet.has(rel.targetId) && (upSet.has(rel.targetId) || this.objects.has(rel.targetId));
      if (!okS || !okT) throw new Error(`Relationship foreign key failed: "${rel.sourceId}" -> "${rel.targetId}".`);
    }

    let writtenCount = 1;
    for (const id of patch.deleteIds) {
      if (this.objects.delete(id)) { writtenCount += 1; this.totalObjectRowsWritten += 1; }
      for (const [rid, rel] of this.relationships) if (rel.sourceId === id || rel.targetId === id) this.relationships.delete(rid);
    }
    for (const obj of patch.upsert) {
      if (obj.workspaceId !== patch.workspaceId) continue;
      this.objects.set(obj.id, cloneSpatialObject(obj));
      writtenCount += 1; this.totalObjectRowsWritten += 1;
    }
    for (const rid of patch.deleteRelationshipIds ?? []) if (this.relationships.delete(rid)) writtenCount += 1;
    for (const rel of patch.upsertRelationships ?? []) {
      for (const [eid, e] of this.relationships) {
        if (eid !== rel.id && e.workspaceId === rel.workspaceId && e.sourceId === rel.sourceId && e.targetId === rel.targetId && e.kind === rel.kind) {
          this.relationships.delete(eid);
        }
      }
      this.relationships.set(rel.id, { ...rel, metadata: rel.metadata ? { ...rel.metadata } : undefined });
      writtenCount += 1;
    }

    const nextRev = curRev + 1, now = Date.now();
    const nextWs: Workspace = ws
      ? { ...ws, revision: nextRev, updatedAt: now }
      : { id: patch.workspaceId, name: 'Library', camera: { ...DEFAULT_CAMERA }, revision: nextRev, createdAt: now, updatedAt: now };
    this.workspaces.set(patch.workspaceId, nextWs);
    this.ensureRootFolder(nextWs);
    if (patch.idempotency) {
      const k = `${patch.workspaceId}:${patch.idempotency.key}`;
      this.idempotency.delete(k);
      this.idempotency.set(k, patch.idempotency.resultJson);
      if (this.idempotency.size > 2000) {
        const oldest = this.idempotency.keys().next().value;
        if (oldest !== undefined) this.idempotency.delete(oldest);
      }
    }
    if (patch.auditEntry) this.audits.push({ ...patch.auditEntry, details: { ...patch.auditEntry.details } });
    return { revision: nextRev, writtenCount };
  }

  async listRelationships(workspaceId: string, objectId?: string): Promise<SpatialRelationship[]> {
    return [...this.relationships.values()]
      .filter((r) => r.workspaceId === workspaceId && (!objectId || r.sourceId === objectId || r.targetId === objectId))
      .map((r) => ({ ...r, metadata: r.metadata ? { ...r.metadata } : undefined }))
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  }
  async getIdempotencyResult(wsId: string, key: string) { return this.idempotency.get(`${wsId}:${key}`) ?? null; }
  async saveAsset(a: AssetRecord) { this.assets.set(a.id, a); }
  async getAsset(id: string) { return this.assets.get(id) ?? null; }
  async deleteAsset(id: string) { this.assets.delete(id); }
  async garbageCollectAssets(protectedIds?: ReadonlySet<string>) {
    const live = new Set(protectedIds ?? []);
    for (const o of this.objects.values()) {
      if (o.assetId) live.add(o.assetId);
      if (o.posterAssetId) live.add(o.posterAssetId);
      if (o.thumbAssetId) live.add(o.thumbAssetId);
    }
    let removedCount = 0;
    for (const id of [...this.assets.keys()]) if (!live.has(id)) { this.assets.delete(id); removedCount += 1; }
    return { removedCount };
  }
  async getCapabilityPayload<T = unknown>(id: string) { return (this.payloads.get(id) as CapabilityPayloadRecord<T>) ?? null; }
  async putCapabilityPayload<T = unknown>(rec: CapabilityPayloadRecord<T>) { this.payloads.set(rec.id, rec); }
  async deleteCapabilityPayload(id: string) { this.payloads.delete(id); }
  async appendAuditEntry(e: AuditEntry) { this.audits.push({ ...e, details: { ...e.details } }); }
  async listAuditEntries(wsId?: string, limit = 100) {
    const f = wsId ? this.audits.filter((a) => a.workspaceId === wsId) : this.audits;
    return f.slice(-limit).map((a) => ({ ...a, details: { ...a.details } }));
  }
  async checkIntegrity(): Promise<StorageIntegrityReport> {
    return { ok: true, backend: 'memory', details: `workspaces=${this.workspaces.size}, folders=${this.folders.size}, objects=${this.objects.size}, relationships=${this.relationships.size}` };
  }
}
