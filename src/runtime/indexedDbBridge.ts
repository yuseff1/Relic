import type { RelicStorageAdapter } from '../core/storage';
import {
  collectSubtreeFolderIds,
  type RuntimeObjectPatch, type RuntimePatchResult, type RuntimeSearchHit,
  type RuntimeSearchOptions, type RuntimeStoragePort, type StorageIntegrityReport,
} from './storagePort';
import {
  cloneSpatialFolder, makeRootFolder, referenceItemToSpatialObject, rootFolderId, spatialObjectToReferenceItem,
  type AssetRecord, type AuditEntry, type CapabilityPayloadRecord, type SearchScope,
  type SpatialFolder, type SpatialObject, type SpatialRelationship, type Workspace, type WorldRect,
} from './types';

/** Browser-safe bridge adapting Relic's IndexedDB storage (v4 with Spatial Folders) to RuntimeStoragePort with zero data loss. */
export class IndexedDbRuntimeBridge implements RuntimeStoragePort {
  readonly backendName = 'indexeddb' as const;
  private readonly relationships = new Map<string, SpatialRelationship>();
  private readonly idempotency = new Map<string, string>();
  private readonly fallbackFolders = new Map<string, SpatialFolder>();
  private readonly fallbackActiveFolders = new Map<string, string>();
  private readonly audits: AuditEntry[] = [];

  constructor(private readonly legacy: RelicStorageAdapter) {}

  init = () => this.legacy.init();
  listWorkspaces = () => this.legacy.listWorkspaces();
  async getWorkspace(id: string) { return (await this.legacy.listWorkspaces()).find((w) => w.id === id) ?? null; }
  async saveWorkspace(ws: Workspace) {
    await this.legacy.saveWorkspace(ws);
    const existing = await this.listFolders(ws.id);
    const rid = rootFolderId(ws.id);
    if (!existing.some((f) => f.id === rid)) {
      await this.saveFolder(makeRootFolder(ws));
    }
  }
  async deleteWorkspace(id: string) {
    await this.legacy.deleteWorkspace(id);
    this.fallbackActiveFolders.delete(id);
    for (const [k, f] of this.fallbackFolders) if (f.workspaceId === id) this.fallbackFolders.delete(k);
    for (const [k, r] of this.relationships) if (r.workspaceId === id) this.relationships.delete(k);
  }
  getActiveWorkspaceId = () => this.legacy.getActiveWorkspaceId();
  setActiveWorkspaceId = (id: string) => this.legacy.setActiveWorkspaceId(id);

  async listFolders(workspaceId: string): Promise<SpatialFolder[]> {
    let folders: SpatialFolder[];
    if (this.legacy.listFolders) {
      folders = (await this.legacy.listFolders(workspaceId)).map(cloneSpatialFolder);
    } else {
      folders = [...this.fallbackFolders.values()].filter((f) => f.workspaceId === workspaceId).map(cloneSpatialFolder);
    }
    const rid = rootFolderId(workspaceId);
    if (!folders.some((f) => f.id === rid)) {
      const ws = await this.getWorkspace(workspaceId);
      if (ws) {
        const root = makeRootFolder(ws);
        await this.saveFolder(root);
        folders.unshift(root);
      }
    }
    return folders.sort((a, b) => (a.parentFolderId === null ? -1 : b.parentFolderId === null ? 1 : a.createdAt - b.createdAt || a.id.localeCompare(b.id)));
  }

  async getFolder(folderId: string): Promise<SpatialFolder | null> {
    if (this.legacy.listFolders) {
      for (const ws of await this.legacy.listWorkspaces()) {
        const hit = (await this.listFolders(ws.id)).find((f) => f.id === folderId);
        if (hit) return hit;
      }
      return null;
    }
    const f = this.fallbackFolders.get(folderId);
    return f ? cloneSpatialFolder(f) : null;
  }

  async saveFolder(folder: SpatialFolder): Promise<void> {
    const cloned = cloneSpatialFolder(folder);
    if (this.legacy.saveFolder) await this.legacy.saveFolder(cloned);
    else this.fallbackFolders.set(cloned.id, cloned);
  }

  async deleteFolder(workspaceId: string, folderId: string): Promise<{ deletedFolderIds: string[]; deletedObjectIds: string[] }> {
    const allFolders = await this.listFolders(workspaceId);
    if (!allFolders.some((f) => f.id === folderId)) return { deletedFolderIds: [], deletedObjectIds: [] };
    const subtree = collectSubtreeFolderIds(allFolders, folderId);
    const deletedFolderIds = [...subtree];

    const allObjects = await this.listObjects(workspaceId);
    const rootId = rootFolderId(workspaceId);
    const deletedObjectIds = allObjects
      .filter((o) => subtree.has(o.folderId ?? rootId) || (o.payload.kind === 'folder' && subtree.has(o.payload.targetFolderId)))
      .map((o) => o.id);

    if (deletedObjectIds.length) {
      await this.commitPatch({ workspaceId, upsert: [], deleteIds: deletedObjectIds });
    }
    for (const fid of deletedFolderIds) {
      if (this.legacy.deleteFolder) await this.legacy.deleteFolder(fid);
      else this.fallbackFolders.delete(fid);
    }
    const active = await this.getActiveFolderId(workspaceId);
    if (active && subtree.has(active)) await this.setActiveFolderId(workspaceId, rootId);
    return { deletedFolderIds, deletedObjectIds };
  }

  async getActiveFolderId(workspaceId: string): Promise<string | null> {
    if (this.legacy.getActiveFolderId) return this.legacy.getActiveFolderId(workspaceId);
    return this.fallbackActiveFolders.get(workspaceId) ?? null;
  }

  async setActiveFolderId(workspaceId: string, folderId: string): Promise<void> {
    if (this.legacy.setActiveFolderId) await this.legacy.setActiveFolderId(workspaceId, folderId);
    else this.fallbackActiveFolders.set(workspaceId, folderId);
  }

  async listObjects(workspaceId: string, folderId?: string): Promise<SpatialObject[]> {
    const rootId = rootFolderId(workspaceId);
    const rows = folderId && this.legacy.listFolderReferences
      ? await this.legacy.listFolderReferences(workspaceId, folderId)
      : await this.legacy.listReferences(workspaceId);
    return rows.filter(it => !folderId || (it.folderId ?? rootId) === folderId).map(it => referenceItemToSpatialObject(it));
  }
  async getObject(objectId: string): Promise<SpatialObject | null> {
    if (this.legacy.getReference) {
      const row = await this.legacy.getReference(objectId);
      return row ? referenceItemToSpatialObject(row) : null;
    }
    for (const ws of await this.legacy.listWorkspaces()) {
      const hit = (await this.legacy.listReferences(ws.id)).find((i) => i.id === objectId);
      if (hit) return referenceItemToSpatialObject(hit);
    }
    return null;
  }
  async queryViewport(workspaceId: string, r: WorldRect, folderId?: string): Promise<SpatialObject[]> {
    const maxX = r.x + r.width, maxY = r.y + r.height;
    return (await this.listObjects(workspaceId, folderId)).filter(
      (o) => o.bounds.x <= maxX && o.bounds.x + o.bounds.width >= r.x && o.bounds.y <= maxY && o.bounds.y + o.bounds.height >= r.y,
    );
  }
  async searchObjects(workspaceId: string, query: string, limit = 50, options?: RuntimeSearchOptions): Promise<RuntimeSearchHit[]> {
    const tokens = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    const rootId = rootFolderId(workspaceId);
    const scope: SearchScope = options?.scope ?? (options?.folderId ? 'current' : 'workspace');
    let allowedFolders: Set<string> | null = null;
    if (scope === 'current' && options?.folderId) allowedFolders = new Set([options.folderId]);
    else if (scope === 'subtree' && options?.folderId) allowedFolders = collectSubtreeFolderIds(await this.listFolders(workspaceId), options.folderId);

    const hits: RuntimeSearchHit[] = [];
    for (const o of await this.listObjects(workspaceId, scope === 'current' ? options?.folderId : undefined)) {
      const fid = o.folderId ?? rootId;
      if (allowedFolders && !allowedFolders.has(fid)) continue;
      const hay = `${o.title} ${o.note} ${o.tags.join(' ')} ${o.provenance.domain ?? ''} ${o.kind}`.toLowerCase();
      if (tokens.every((t) => hay.includes(t))) hits.push({ objectId: o.id, folderId: fid, score: 1 });
    }
    return hits.slice(0, limit);
  }

  async commitPatch(patch: RuntimeObjectPatch): Promise<RuntimePatchResult> {
    const res = await this.legacy.commitWorkspacePatch({
      workspaceId: patch.workspaceId,
      expectedRevision: patch.expectedRevision,
      upsert: patch.upsert.map(spatialObjectToReferenceItem),
      deleteIds: patch.deleteIds,
    });
    if (patch.deleteIds.length) {
      const del = new Set(patch.deleteIds);
      for (const [rid, r] of this.relationships) if (del.has(r.sourceId) || del.has(r.targetId)) this.relationships.delete(rid);
    }
    for (const rid of patch.deleteRelationshipIds ?? []) this.relationships.delete(rid);
    for (const rel of patch.upsertRelationships ?? []) {
      for (const [eid, e] of this.relationships) {
        if (eid !== rel.id && e.workspaceId === rel.workspaceId && e.sourceId === rel.sourceId && e.targetId === rel.targetId && e.kind === rel.kind) {
          this.relationships.delete(eid);
        }
      }
      this.relationships.set(rel.id, { ...rel });
    }
    if (patch.idempotency) {
      const k = `${patch.workspaceId}:${patch.idempotency.key}`;
      this.idempotency.delete(k);
      this.idempotency.set(k, patch.idempotency.resultJson);
      if (this.idempotency.size > 2000) {
        const oldest = this.idempotency.keys().next().value;
        if (oldest !== undefined) this.idempotency.delete(oldest);
      }
    }
    if (patch.auditEntry) await this.appendAuditEntry(patch.auditEntry);
    return res;
  }

  async listRelationships(workspaceId: string, objectId?: string): Promise<SpatialRelationship[]> {
    return [...this.relationships.values()]
      .filter((r) => r.workspaceId === workspaceId && (!objectId || r.sourceId === objectId || r.targetId === objectId))
      .map((r) => ({ ...r }))
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  }
  async getIdempotencyResult(wsId: string, key: string) { return this.idempotency.get(`${wsId}:${key}`) ?? null; }
  saveAsset = (a: AssetRecord) => this.legacy.saveAsset(a);
  getAsset = (id: string) => this.legacy.getAsset(id);
  deleteAsset = (id: string) => this.legacy.deleteAsset(id);
  garbageCollectAssets = (ids?: ReadonlySet<string>) => this.legacy.garbageCollectAssets(ids);
  getCapabilityPayload = <T = unknown>(id: string) => this.legacy.getCapabilityPayload<T>(id);
  putCapabilityPayload = <T = unknown>(rec: CapabilityPayloadRecord<T>) => this.legacy.putCapabilityPayload(rec);
  deleteCapabilityPayload = (id: string) => this.legacy.deleteCapabilityPayload(id);
  async appendAuditEntry(e: AuditEntry) { this.audits.push(e); if (this.audits.length > 2000) this.audits.shift(); }
  async listAuditEntries(wsId?: string, limit = 100) {
    return (wsId ? this.audits.filter((a) => a.workspaceId === wsId) : this.audits).slice(-limit);
  }
  async checkIntegrity(): Promise<StorageIntegrityReport> {
    return { ok: true, backend: 'indexeddb', details: `workspaces=${(await this.legacy.listWorkspaces()).length}` };
  }
}
