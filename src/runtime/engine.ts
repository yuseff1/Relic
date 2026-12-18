import { DEFAULT_CAMERA } from '../core/camera';
import { RevisionConflictError } from '../core/storage';
import { PermissionBroker } from './permissions';
import {
  HumanFirstScheduler,
  ResourceGovernor,
  type ResourceBudgetConfig,
  type ResourceCategory,
  type ResourceLease,
} from './resourceGovernor';
import {
  collectSubtreeFolderIds,
  resolveFolderPath,
  type RuntimeSearchHit,
  type RuntimeSearchOptions,
  type RuntimeStoragePort,
} from './storagePort';
import {
  cloneSpatialFolder,
  cloneSpatialObject,
  makeRuntimeId,
  rootFolderId,
  validateSpatialBounds,
  type ActorIdentity,
  type AuditEntry,
  type BackgroundJobRecord,
  type CapabilityScope,
  type CommandSchemaDescriptor,
  type ExecutionLifecycleState,
  type RuntimeCommand,
  type RuntimeDescriptor,
  type RuntimeError,
  type RuntimeEvent,
  type RuntimeResult,
  type SpatialFolder,
  type SpatialObject,
  type SpatialRelationship,
  type VisualLifecycleState,
  type Workspace,
  type WorldRect,
} from './types';

interface HistoryDelta { upsert: SpatialObject[]; deleteIds: string[]; }
interface HistoryEntry { label: string; inverse: HistoryDelta; forward: HistoryDelta; timestamp: number; }
interface HistoryState { past: HistoryEntry[]; future: HistoryEntry[]; }

export interface RelicRuntimeOptions {
  storage: RuntimeStoragePort;
  permissions?: PermissionBroker;
  resources?: ResourceGovernor;
  scheduler?: HumanFirstScheduler;
  resourceBudgets?: Partial<ResourceBudgetConfig>;
  maxHistoryDepth?: number;
  maxQueuedJobs?: number;
  maxConcurrentJobs?: number;
  isolationMode?: 'browser-preview' | 'node-local-no-os-sandbox';
}

interface InternalJob {
  record: BackgroundJobRecord;
  controller: AbortController;
  run: (signal: AbortSignal) => Promise<void>;
  resolve: (record: BackgroundJobRecord) => void;
}

type SpecTuple = readonly [RuntimeCommand['type'], CapabilityScope, boolean, boolean, string, string[]];
const SPEC_ROWS: readonly SpecTuple[] = [
  ['workspace.create', 'workspace.write', false, true, 'Create a new persistent spatial workspace.', ['workspace']],
  ['workspace.updateCamera', 'workspace.write', false, false, 'Persist camera viewport coordinates.', ['workspaceId', 'camera']],
  ['workspace.delete', 'workspace.delete', false, true, 'Delete a workspace and cascade its objects.', ['workspaceId']],
  ['folder.create', 'workspace.write', false, true, 'Create an independent Spatial Folder canvas and optional parent portal.', ['workspaceId', 'name']],
  ['folder.rename', 'workspace.write', false, false, 'Rename a Spatial Folder and sync its portal title.', ['workspaceId', 'folderId', 'name']],
  ['folder.updateState', 'workspace.write', false, false, 'Persist a Spatial Folder camera and working state.', ['workspaceId', 'folderId']],
  ['folder.move', 'workspace.write', false, false, 'Reparent a Spatial Folder with strict cycle prevention.', ['workspaceId', 'folderId', 'newParentFolderId']],
  ['folder.delete', 'workspace.delete', false, false, 'Cascade-delete a non-root Spatial Folder, its descendants, and portals.', ['workspaceId', 'folderId']],
  ['folder.enter', 'workspace.read', false, false, 'Switch active Spatial Folder, restore state, and reclaim inactive leases.', ['workspaceId', 'folderId']],
  ['object.create', 'object.create', true, true, 'Create and persist a typed SpatialObject.', ['workspaceId', 'object']],
  ['object.move', 'object.move', true, true, 'Move one or more objects in an O(changed) patch.', ['workspaceId', 'moves']],
  ['object.update', 'object.update', true, true, 'Update object metadata, bounds, tags, or payload.', ['workspaceId', 'objectId', 'patch']],
  ['object.delete', 'object.delete', true, true, 'Delete objects and cascade connected relationships.', ['workspaceId', 'objectIds']],
  ['object.replaceAll', 'workspace.write', true, true, 'Diff and apply a folder or workspace snapshot via O(changed) writes.', ['workspaceId', 'objects']],
  ['object.setLifecycle', 'object.lifecycle', false, false, 'Transition visualState and executionState independently under resource budgets.', ['workspaceId', 'objectId']],
  ['relationship.create', 'relationship.write', true, true, 'Create a directed provenance edge between SpatialObjects.', ['workspaceId', 'relationship']],
  ['relationship.delete', 'relationship.write', true, true, 'Remove a typed relationship edge.', ['workspaceId', 'relationshipId']],
  ['history.undo', 'history.undo', true, false, 'Undo the most recent committed workspace mutation.', ['workspaceId']],
  ['history.redo', 'history.undo', true, false, 'Redo the most recently undone workspace mutation.', ['workspaceId']],
  ['permission.grant', 'permission.grant', false, false, 'Issue a workspace- or folder-scoped, revocable capability grant.', ['workspaceId', 'targetActorId', 'scopes']],
  ['resource.setBudgets', 'workspace.write', false, false, 'Update active resource budgets and enforce eviction.', ['workspaceId', 'budgets']],
  ['exec.shell', 'exec.shell', false, false, 'Privileged host shell execution (blocked until OS isolation).', ['workspaceId', 'command']],
];

const COMMAND_SPECS: ReadonlyArray<Omit<CommandSchemaDescriptor, 'authorized'>> = SPEC_ROWS.map(
  ([type, requiredScope, mutatesRevision, supportsIdempotency, description, requiredFields]) => ({
    type, requiredScope, mutatesRevision, supportsIdempotency, description, requiredFields,
  }),
);
const SPEC_BY_TYPE = new Map(COMMAND_SPECS.map((s) => [s.type, s]));

function objectsEqualShallow(a: SpatialObject, b: SpatialObject): boolean {
  if (a === b) return true;
  return (
    a.id === b.id && a.folderId === b.folderId && a.kind === b.kind && a.title === b.title && a.subtitle === b.subtitle &&
    a.note === b.note && a.bounds.x === b.bounds.x && a.bounds.y === b.bounds.y &&
    a.bounds.width === b.bounds.width && a.bounds.height === b.bounds.height && a.zIndex === b.zIndex &&
    a.visualState === b.visualState && a.executionState === b.executionState &&
    a.assetId === b.assetId && a.posterAssetId === b.posterAssetId && a.thumbAssetId === b.thumbAssetId &&
    a.updatedAt === b.updatedAt && a.tags.length === b.tags.length && a.tags.every((t, i) => t === b.tags[i]) &&
    JSON.stringify(a.payload) === JSON.stringify(b.payload)
  );
}

function resourceCategoryForLifecycle(
  kind: SpatialObject['kind'],
  visualState: VisualLifecycleState,
  executionState: ExecutionLifecycleState,
): ResourceCategory | null {
  if (kind === 'web-preview' && visualState === 'interactive') return 'browser-surface';
  if (kind === 'generated-app' && (visualState === 'interactive' || executionState === 'running')) return 'live-app';
  if (kind === 'agent-session' && executionState === 'running') return 'active-agent';
  if (kind === 'terminal' && (visualState === 'interactive' || executionState === 'running')) return 'live-terminal';
  if (kind === 'media' && (visualState === 'interactive' || executionState === 'running')) return 'playing-video';
  return null;
}

/** Single Authoritative Relic Foundation Runtime (Spatial Folders + Resource Budgets + Human-First Scheduler + FINV-001..018). */
export class RelicRuntime {
  readonly storage: RuntimeStoragePort;
  readonly permissions: PermissionBroker;
  readonly resources: ResourceGovernor;
  readonly scheduler: HumanFirstScheduler;
  private readonly maxHistoryDepth: number;
  private maxQueuedJobs: number;
  private maxConcurrentJobs: number;
  private readonly isolationMode: 'browser-preview' | 'node-local-no-os-sandbox';
  private readonly workspaceQueues = new Map<string, Promise<unknown>>();
  private readonly historyByWorkspace = new Map<string, HistoryState>();
  private readonly listeners = new Set<(event: RuntimeEvent) => void>();
  private readonly lifecycleByObject = new Map<string, { visualState: VisualLifecycleState; executionState: ExecutionLifecycleState }>();
  private readonly jobQueue: InternalJob[] = [];
  private readonly activeJobs = new Map<string, InternalJob>();
  private readonly jobHistory = new Map<string, BackgroundJobRecord>();
  private jobPumpTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: RelicRuntimeOptions) {
    this.storage = options.storage;
    this.permissions = options.permissions ?? new PermissionBroker({ osIsolationVerified: false });
    this.resources = options.resources ?? new ResourceGovernor({
      ...options.resourceBudgets,
      ...(options.maxConcurrentJobs !== undefined ? { maxConcurrentBackgroundJobs: options.maxConcurrentJobs } : {}),
      ...(options.maxQueuedJobs !== undefined ? { maxQueuedBackgroundJobs: options.maxQueuedJobs } : {}),
    });
    this.scheduler = options.scheduler ?? new HumanFirstScheduler();
    const budgets = this.resources.getBudgets();
    this.maxHistoryDepth = Math.max(10, options.maxHistoryDepth ?? 50);
    this.maxQueuedJobs = options.maxQueuedJobs !== undefined ? Math.max(1, options.maxQueuedJobs) : budgets.maxQueuedBackgroundJobs;
    this.maxConcurrentJobs = options.maxConcurrentJobs !== undefined ? Math.max(1, options.maxConcurrentJobs) : budgets.maxConcurrentBackgroundJobs;
    this.isolationMode = options.isolationMode ?? 'node-local-no-os-sandbox';
  }

  async init(): Promise<void> { await this.storage.init(); }

  subscribe(listener: (event: RuntimeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private emit(event: RuntimeEvent): void {
    for (const fn of this.listeners) { try { fn(event); } catch { /* isolate subscribers */ } }
  }

  private enqueueWorkspace<T>(workspaceId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.workspaceQueues.get(workspaceId) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.then(() => undefined, () => undefined);
    this.workspaceQueues.set(workspaceId, tail);
    void tail.finally(() => { if (this.workspaceQueues.get(workspaceId) === tail) this.workspaceQueues.delete(workspaceId); });
    return run;
  }

  private hist(wsId: string): HistoryState {
    let st = this.historyByWorkspace.get(wsId);
    if (!st) { st = { past: [], future: [] }; this.historyByWorkspace.set(wsId, st); }
    return st;
  }

  getHistorySummary(workspaceId: string) {
    const st = this.hist(workspaceId);
    return {
      canUndo: st.past.length > 0, canRedo: st.future.length > 0,
      undoCount: st.past.length, redoCount: st.future.length,
      lastUndoLabel: st.past[st.past.length - 1]?.label, lastRedoLabel: st.future[st.future.length - 1]?.label,
    };
  }

  getProtectedAssetIds(workspaceId?: string): Set<string> {
    const ids = new Set<string>();
    const list = workspaceId ? [this.historyByWorkspace.get(workspaceId)].filter(Boolean) as HistoryState[] : [...this.historyByWorkspace.values()];
    for (const st of list) {
      for (const e of [...st.past, ...st.future]) {
        for (const o of [...e.inverse.upsert, ...e.forward.upsert]) {
          if (o.assetId) ids.add(o.assetId);
          if (o.posterAssetId) ids.add(o.posterAssetId);
          if (o.thumbAssetId) ids.add(o.thumbAssetId);
        }
      }
    }
    return ids;
  }

  clearWorkspaceHistory(workspaceId: string): void { this.historyByWorkspace.delete(workspaceId); }

  async describe(actor: ActorIdentity, workspaceId?: string): Promise<RuntimeDescriptor> {
    const workspaces = await this.storage.listWorkspaces();
    const targetWs = workspaceId ?? workspaces[0]?.id ?? '*';
    return {
      runtimeVersion: '3.0.0-foundation',
      actor,
      isolationMode: this.isolationMode,
      privilegedOsExecutionAvailable: this.permissions.isOsIsolationVerified(),
      activeScopes: this.permissions.getActiveScopes(actor, targetWs),
      workspaces: workspaces.map((w) => ({ id: w.id, name: w.name, revision: w.revision ?? 0, isDemo: Boolean(w.isDemo) })),
      commands: COMMAND_SPECS.map((spec) => ({
        ...spec,
        authorized: this.permissions.authorize(
          { actor, workspaceId: targetWs, requiredScope: spec.requiredScope, commandId: 'describe-probe', commandType: spec.type },
          false,
        ).allowed,
      })),
      recoveryPolicy: PermissionBroker.defaultRecoveryPolicy(),
    };
  }

  private applyLive(obj: SpatialObject): SpatialObject {
    const live = this.lifecycleByObject.get(obj.id);
    return live ? { ...obj, visualState: live.visualState, executionState: live.executionState } : obj;
  }

  private async resolveAncestors(workspaceId: string, folderId?: string): Promise<string[] | undefined> {
    if (!folderId) return undefined;
    const folders = await this.storage.listFolders(workspaceId);
    const path = resolveFolderPath(folders, folderId);
    return path.length > 1 ? path.slice(0, -1).map((f) => f.id) : [];
  }

  private async authorizeRead(actor: ActorIdentity, workspaceId: string, commandType: string, folderId?: string): Promise<RuntimeResult<true>> {
    const commandId = makeRuntimeId('q');
    const ancestorFolderIds = await this.resolveAncestors(workspaceId, folderId);
    const check = this.permissions.authorize({ actor, workspaceId, folderId, ancestorFolderIds, requiredScope: 'workspace.read', commandId, commandType });
    if (!check.allowed) {
      const entry = this.permissions.recordAudit({
        workspaceId, actorId: actor.id, actorKind: actor.kind, commandId, commandType,
        decision: 'denied', reasonCode: check.error.code, tainted: false, details: { message: check.error.message, folderId },
      });
      void this.storage.appendAuditEntry(entry).catch(() => {});
      this.emit({ type: 'permission.denied', workspaceId, actorId: actor.id, commandType, reasonCode: check.error.code });
      return { ok: false, error: check.error };
    }
    return { ok: true, data: true };
  }

  async listFolders(actor: ActorIdentity, workspaceId: string): Promise<RuntimeResult<SpatialFolder[]>> {
    const auth = await this.authorizeRead(actor, workspaceId, 'query.folders');
    if (!auth.ok) return auth;
    return { ok: true, data: await this.storage.listFolders(workspaceId) };
  }

  async getFolderPath(actor: ActorIdentity, workspaceId: string, folderId: string): Promise<RuntimeResult<SpatialFolder[]>> {
    const auth = await this.authorizeRead(actor, workspaceId, 'query.folderPath', folderId);
    if (!auth.ok) return auth;
    const folders = await this.storage.listFolders(workspaceId);
    const path = resolveFolderPath(folders, folderId);
    if (!path.length) return this.fail('NOT_FOUND', `Folder "${folderId}" not found in workspace "${workspaceId}".`);
    return { ok: true, data: path };
  }

  async queryObjects(actor: ActorIdentity, workspaceId: string, options?: { folderId?: string }): Promise<RuntimeResult<{ objects: SpatialObject[]; revision: number }>> {
    const auth = await this.authorizeRead(actor, workspaceId, 'query.objects', options?.folderId);
    if (!auth.ok) return auth;
    const [ws, rows] = await Promise.all([this.storage.getWorkspace(workspaceId), this.storage.listObjects(workspaceId, options?.folderId)]);
    return { ok: true, data: { objects: rows.map((o) => this.applyLive(o)), revision: ws?.revision ?? 0 }, revision: ws?.revision ?? 0 };
  }

  async queryViewport(actor: ActorIdentity, workspaceId: string, rect: WorldRect, options?: { folderId?: string }): Promise<RuntimeResult<SpatialObject[]>> {
    const auth = await this.authorizeRead(actor, workspaceId, 'query.viewport', options?.folderId);
    if (!auth.ok) return auth;
    const rows = await this.storage.queryViewport(workspaceId, rect, options?.folderId);
    return { ok: true, data: rows.map((o) => this.applyLive(o)) };
  }

  async querySearch(actor: ActorIdentity, workspaceId: string, query: string, limit = 50, options?: RuntimeSearchOptions): Promise<RuntimeResult<RuntimeSearchHit[]>> {
    const auth = await this.authorizeRead(actor, workspaceId, 'query.search', options?.folderId);
    if (!auth.ok) return auth;
    return { ok: true, data: await this.storage.searchObjects(workspaceId, query, limit, options) };
  }

  async queryRelationships(actor: ActorIdentity, workspaceId: string, objectId?: string): Promise<RuntimeResult<SpatialRelationship[]>> {
    const auth = await this.authorizeRead(actor, workspaceId, 'query.relationships');
    if (!auth.ok) return auth;
    return { ok: true, data: await this.storage.listRelationships(workspaceId, objectId) };
  }

  private applyEvictions(workspaceId: string, evicted: readonly ResourceLease[]): void {
    if (!evicted.length) return;
    for (const lease of evicted) {
      const cur = this.lifecycleByObject.get(lease.objectId) ?? { visualState: 'visible' as VisualLifecycleState, executionState: 'idle' as ExecutionLifecycleState };
      const nextVisual: VisualLifecycleState =
        lease.category === 'browser-surface' || lease.category === 'live-app' || lease.category === 'playing-video' || lease.category === 'live-terminal'
          ? 'preview'
          : cur.visualState;
      const nextExec: ExecutionLifecycleState =
        lease.category === 'active-agent' || lease.category === 'live-app' || lease.category === 'live-terminal' || lease.category === 'playing-video'
          ? 'suspended'
          : cur.executionState;
      this.lifecycleByObject.set(lease.objectId, { visualState: nextVisual, executionState: nextExec });
      this.emit({ type: 'lifecycle.changed', workspaceId: lease.workspaceId, objectId: lease.objectId, visualState: nextVisual, executionState: nextExec });
    }
    this.emit({ type: 'resource.evicted', workspaceId, leases: [...evicted] });
  }

  private async resolveCommandFolderId(cmd: RuntimeCommand, workspaceId: string): Promise<string | undefined> {
    if ('folderId' in cmd && cmd.folderId) return cmd.folderId;
    if (cmd.type === 'folder.create') return cmd.parentFolderId ?? rootFolderId(workspaceId);
    if (cmd.type === 'object.create') return cmd.object.folderId ?? rootFolderId(workspaceId);
    if (cmd.type === 'object.update' || cmd.type === 'object.setLifecycle') {
      const existing = await this.storage.getObject(cmd.objectId);
      return existing?.folderId;
    }
    if (cmd.type === 'object.move' && cmd.moves.length === 1) {
      const existing = await this.storage.getObject(cmd.moves[0].id);
      return existing?.folderId;
    }
    if (cmd.type === 'object.delete' && cmd.objectIds.length === 1) {
      const existing = await this.storage.getObject(cmd.objectIds[0]);
      return existing?.folderId;
    }
    if (cmd.type === 'relationship.create') {
      const [src, dst] = await Promise.all([
        this.storage.getObject(cmd.relationship.sourceId),
        this.storage.getObject(cmd.relationship.targetId),
      ]);
      if (src?.folderId && dst?.folderId && src.folderId === dst.folderId) {
        return src.folderId;
      }
    }
    return undefined;
  }

  async dispatch<T = unknown>(cmd: RuntimeCommand): Promise<RuntimeResult<T>> {
    const workspaceId = cmd.type === 'workspace.create' ? cmd.workspace.id : cmd.workspaceId;
    return this.enqueueWorkspace(workspaceId, () => this.executeCommand<T>(cmd, workspaceId));
  }

  private async executeCommand<T>(cmd: RuntimeCommand, workspaceId: string): Promise<RuntimeResult<T>> {
    const commandId = cmd.commandId ?? makeRuntimeId('cmd');
    const tainted = Boolean(cmd.provenance?.tainted || cmd.provenance?.source === 'untrusted-content');
    const requiredScope = SPEC_BY_TYPE.get(cmd.type)?.requiredScope ?? 'workspace.write';
    const targetFolderId = await this.resolveCommandFolderId(cmd, workspaceId);
    const ancestorFolderIds = await this.resolveAncestors(workspaceId, targetFolderId);

    const auth = this.permissions.authorize({
      actor: cmd.actor, workspaceId, folderId: targetFolderId, ancestorFolderIds, requiredScope,
      objectKind: cmd.type === 'object.create' ? cmd.object.kind : undefined,
      provenance: cmd.provenance, commandId, commandType: cmd.type,
    });
    if (!auth.allowed) {
      const audit = this.permissions.recordAudit({
        workspaceId, actorId: cmd.actor.id, actorKind: cmd.actor.kind, commandId, commandType: cmd.type,
        decision: 'denied', reasonCode: auth.error.code, tainted, details: { message: auth.error.message, folderId: targetFolderId },
      });
      await this.storage.appendAuditEntry(audit).catch(() => {});
      this.emit({ type: 'permission.denied', workspaceId, actorId: cmd.actor.id, commandType: cmd.type, reasonCode: auth.error.code });
      return { ok: false, error: auth.error };
    }

    if (cmd.idempotencyKey) {
      const cached = await this.storage.getIdempotencyResult(workspaceId, cmd.idempotencyKey);
      if (cached !== null) {
        const parsed = JSON.parse(cached) as { data: T; revision?: number };
        return { ok: true, data: parsed.data, revision: parsed.revision, idempotentReplay: true };
      }
    }

    const audit = (decision: AuditEntry['decision'], details: Record<string, unknown>, reasonCode?: RuntimeError['code']) =>
      this.permissions.recordAudit({
        workspaceId, actorId: cmd.actor.id, actorKind: cmd.actor.kind, commandId, commandType: cmd.type,
        decision, reasonCode, tainted, details,
      });

    const idemp = (payload: unknown) =>
      cmd.idempotencyKey ? { key: cmd.idempotencyKey, commandType: cmd.type, resultJson: JSON.stringify({ data: payload }) } : undefined;

    try {
      switch (cmd.type) {
        case 'exec.shell': {
          const err: RuntimeError = {
            code: 'ISOLATION_UNAVAILABLE',
            message: 'Host shell execution is not implemented without verified native OS sandboxing.',
            recoveryHints: ['Execute native sandbox checks in docs/foundation/CODEX_HANDOFF.md first.'],
          };
          await this.storage.appendAuditEntry(audit('denied', { command: cmd.command }, err.code)).catch(() => {});
          return { ok: false, error: err };
        }

        case 'permission.grant': {
          const granted = this.permissions.grant({
            actorId: cmd.targetActorId, workspaceId: cmd.workspaceId, folderId: cmd.folderId, includeSubtree: cmd.includeSubtree,
            scopes: cmd.scopes, objectKinds: cmd.objectKinds, grantedBy: cmd.actor, expiresAt: cmd.expiresAt,
            maxUses: cmd.maxUses, provenance: cmd.provenance,
          });
          if (!granted.ok) {
            await this.storage.appendAuditEntry(audit('denied', { targetActorId: cmd.targetActorId }, granted.error.code)).catch(() => {});
            return { ok: false, error: granted.error };
          }
          await this.storage.appendAuditEntry(audit('allowed', { grantId: granted.grant.id, targetActorId: cmd.targetActorId, folderId: cmd.folderId, scopes: cmd.scopes })).catch(() => {});
          return { ok: true, data: granted.grant as unknown as T };
        }

        case 'resource.setBudgets': {
          const { budgets, evicted } = this.resources.updateBudgets(cmd.budgets);
          this.maxConcurrentJobs = budgets.maxConcurrentBackgroundJobs;
          this.maxQueuedJobs = budgets.maxQueuedBackgroundJobs;
          this.applyEvictions(cmd.workspaceId, evicted);
          await this.storage.appendAuditEntry(audit('allowed', { budgets, evictedCount: evicted.length })).catch(() => {});
          this.emit({ type: 'resource.budgetUpdated', budgets });
          return { ok: true, data: { budgets, evicted } as unknown as T };
        }

        case 'workspace.create': {
          await this.storage.saveWorkspace(cmd.workspace);
          await this.storage.appendAuditEntry(audit('allowed', { workspaceName: cmd.workspace.name })).catch(() => {});
          this.emit({ type: 'workspace.created', workspace: cmd.workspace, actorId: cmd.actor.id });
          return { ok: true, data: cmd.workspace as unknown as T, revision: cmd.workspace.revision ?? 0 };
        }

        case 'workspace.updateCamera': {
          const ws = await this.storage.getWorkspace(cmd.workspaceId);
          if (!ws) return this.fail('NOT_FOUND', `Workspace "${cmd.workspaceId}" does not exist.`);
          const updated: Workspace = { ...ws, camera: { ...cmd.camera }, updatedAt: Date.now() };
          await this.storage.saveWorkspace(updated);
          const root = await this.storage.getFolder(rootFolderId(cmd.workspaceId));
          if (root) await this.storage.saveFolder({ ...root, camera: { ...cmd.camera }, updatedAt: updated.updatedAt });
          return { ok: true, data: updated as unknown as T, revision: updated.revision };
        }

        case 'workspace.delete': {
          await this.storage.deleteWorkspace(cmd.workspaceId);
          this.historyByWorkspace.delete(cmd.workspaceId);
          await this.storage.appendAuditEntry(audit('allowed', { deletedWorkspaceId: cmd.workspaceId })).catch(() => {});
          this.emit({ type: 'workspace.deleted', workspaceId: cmd.workspaceId, actorId: cmd.actor.id });
          return { ok: true, data: { deleted: true } as unknown as T };
        }

        case 'folder.create': {
          const name = cmd.name.trim();
          if (!name) return this.fail('VALIDATION_ERROR', 'Folder name cannot be empty.');
          const ws = await this.storage.getWorkspace(cmd.workspaceId);
          if (!ws) return this.fail('NOT_FOUND', `Workspace "${cmd.workspaceId}" does not exist.`);
          const parentId = cmd.parentFolderId ?? rootFolderId(cmd.workspaceId);
          const folders = await this.storage.listFolders(cmd.workspaceId);
          if (!folders.some((f) => f.id === parentId)) {
            return this.fail('NOT_FOUND', `Parent folder "${parentId}" does not exist in workspace "${cmd.workspaceId}".`);
          }
          const now = Date.now();
          const folder: SpatialFolder = {
            id: cmd.folderId ?? makeRuntimeId('fld'),
            workspaceId: cmd.workspaceId,
            parentFolderId: parentId,
            name,
            description: cmd.description?.trim() || undefined,
            camera: cmd.camera ? { ...cmd.camera } : { ...DEFAULT_CAMERA },
            workingState: { selectedIds: [], inspectedId: null, lastVisitedAt: now },
            revision: 0,
            createdAt: now,
            updatedAt: now,
          };
          await this.storage.saveFolder(folder);

          let portalObject: SpatialObject | undefined;
          let revision = ws.revision ?? 0;
          if (cmd.createPortal !== false) {
            const bounds = cmd.portalBounds ?? { x: -160, y: -110, width: 320, height: 220 };
            const boundsErr = validateSpatialBounds(bounds);
            if (boundsErr) return this.fail('VALIDATION_ERROR', boundsErr);
            const parentObjs = await this.storage.listObjects(cmd.workspaceId, parentId);
            const maxZ = parentObjs.reduce((m, o) => Math.max(m, o.zIndex), 0);
            portalObject = {
              id: makeRuntimeId('portal'),
              workspaceId: cmd.workspaceId,
              folderId: parentId,
              kind: 'folder',
              title: folder.name,
              subtitle: 'Spatial Folder',
              note: folder.description ?? '',
              tags: ['folder'],
              bounds: { ...bounds },
              naturalWidth: bounds.width,
              naturalHeight: bounds.height,
              zIndex: maxZ + 1,
              visualState: 'visible',
              executionState: 'idle',
              provenance: { capturedAt: now, archiveStatus: 'archived-local', actorId: cmd.actor.id, actorKind: cmd.actor.kind, tainted },
              payload: { kind: 'folder', targetFolderId: folder.id, itemCount: 0, summary: folder.description },
              revision: 1,
              createdAt: now,
              updatedAt: now,
            };
            const payload = { folder, portalObject };
            const res = await this.storage.commitPatch({
              workspaceId: cmd.workspaceId,
              upsert: [portalObject],
              deleteIds: [],
              idempotency: idemp(payload),
              auditEntry: audit('allowed', { folderId: folder.id, parentFolderId: parentId, portalObjectId: portalObject.id }),
            });
            revision = res.revision;
          } else {
            await this.storage.appendAuditEntry(audit('allowed', { folderId: folder.id, parentFolderId: parentId })).catch(() => {});
          }
          this.emit({ type: 'folder.created', folder: cloneSpatialFolder(folder), portalObjectId: portalObject?.id, actorId: cmd.actor.id });
          return { ok: true, data: { folder, portalObject } as unknown as T, revision };
        }

        case 'folder.rename': {
          const name = cmd.name.trim();
          if (!name) return this.fail('VALIDATION_ERROR', 'Folder name cannot be empty.');
          const existing = await this.storage.getFolder(cmd.folderId);
          if (!existing || existing.workspaceId !== cmd.workspaceId) return this.fail('NOT_FOUND', `Folder "${cmd.folderId}" not found.`);
          const now = Date.now();
          const updated: SpatialFolder = {
            ...existing,
            name,
            description: cmd.description !== undefined ? cmd.description.trim() || undefined : existing.description,
            revision: existing.revision + 1,
            updatedAt: now,
          };
          await this.storage.saveFolder(updated);
          // Keep any folder portal cards pointing at this folder synchronized.
          const allObjs = await this.storage.listObjects(cmd.workspaceId);
          const portalsToSync = allObjs
            .filter((o) => o.payload.kind === 'folder' && o.payload.targetFolderId === cmd.folderId)
            .map((o) => cloneSpatialObject({
              ...o,
              title: name,
              note: updated.description ?? o.note,
              payload: { ...o.payload, kind: 'folder', targetFolderId: cmd.folderId, summary: updated.description },
              revision: o.revision + 1,
              updatedAt: now,
            }));
          if (portalsToSync.length) {
            await this.storage.commitPatch({ workspaceId: cmd.workspaceId, upsert: portalsToSync, deleteIds: [] });
          }
          await this.storage.appendAuditEntry(audit('allowed', { folderId: updated.id, name })).catch(() => {});
          this.emit({ type: 'folder.updated', folder: cloneSpatialFolder(updated), actorId: cmd.actor.id });
          return { ok: true, data: { folder: updated } as unknown as T };
        }

        case 'folder.updateState': {
          const existing = await this.storage.getFolder(cmd.folderId);
          if (!existing || existing.workspaceId !== cmd.workspaceId) return this.fail('NOT_FOUND', `Folder "${cmd.folderId}" not found.`);
          const now = Date.now();
          const updated: SpatialFolder = {
            ...existing,
            camera: cmd.camera ? { ...cmd.camera } : { ...existing.camera },
            workingState: cmd.workingState
              ? {
                  ...existing.workingState,
                  ...cmd.workingState,
                  selectedIds: cmd.workingState.selectedIds ? [...cmd.workingState.selectedIds] : [...existing.workingState.selectedIds],
                  pinnedObjectIds: cmd.workingState.pinnedObjectIds !== undefined ? [...cmd.workingState.pinnedObjectIds] : existing.workingState.pinnedObjectIds,
                }
              : { ...existing.workingState },
            updatedAt: now,
          };
          await this.storage.saveFolder(updated);
          if (updated.parentFolderId === null && cmd.camera) {
            const ws = await this.storage.getWorkspace(cmd.workspaceId);
            if (ws) await this.storage.saveWorkspace({ ...ws, camera: { ...cmd.camera }, updatedAt: now });
          }
          this.emit({ type: 'folder.updated', folder: cloneSpatialFolder(updated), actorId: cmd.actor.id });
          return { ok: true, data: { folder: updated } as unknown as T };
        }

        case 'folder.move': {
          const folder = await this.storage.getFolder(cmd.folderId);
          if (!folder || folder.workspaceId !== cmd.workspaceId) return this.fail('NOT_FOUND', `Folder "${cmd.folderId}" not found.`);
          if (folder.parentFolderId === null) return this.fail('VALIDATION_ERROR', 'The root workspace folder cannot be moved.');
          const folders = await this.storage.listFolders(cmd.workspaceId);
          if (!folders.some((f) => f.id === cmd.newParentFolderId)) {
            return this.fail('NOT_FOUND', `Target parent folder "${cmd.newParentFolderId}" not found.`);
          }
          const subtree = collectSubtreeFolderIds(folders, cmd.folderId);
          if (subtree.has(cmd.newParentFolderId)) {
            return this.fail('VALIDATION_ERROR', `Cannot move folder "${cmd.folderId}" into itself or its descendant "${cmd.newParentFolderId}".`);
          }
          const now = Date.now();
          const updated: SpatialFolder = { ...folder, parentFolderId: cmd.newParentFolderId, revision: folder.revision + 1, updatedAt: now };
          await this.storage.saveFolder(updated);
          // Relocate any portal cards referencing this folder into the new parent folder.
          const allObjs = await this.storage.listObjects(cmd.workspaceId);
          const movedPortals = allObjs
            .filter((o) => o.payload.kind === 'folder' && o.payload.targetFolderId === cmd.folderId)
            .map((o) => cloneSpatialObject({ ...o, folderId: cmd.newParentFolderId, revision: o.revision + 1, updatedAt: now }));
          if (movedPortals.length) {
            await this.storage.commitPatch({ workspaceId: cmd.workspaceId, upsert: movedPortals, deleteIds: [] });
          }
          await this.storage.appendAuditEntry(audit('allowed', { folderId: cmd.folderId, newParentFolderId: cmd.newParentFolderId })).catch(() => {});
          this.emit({ type: 'folder.updated', folder: cloneSpatialFolder(updated), actorId: cmd.actor.id });
          return { ok: true, data: { folder: updated } as unknown as T };
        }

        case 'folder.delete': {
          const folder = await this.storage.getFolder(cmd.folderId);
          if (!folder || folder.workspaceId !== cmd.workspaceId) return this.fail('NOT_FOUND', `Folder "${cmd.folderId}" not found.`);
          if (folder.parentFolderId === null) return this.fail('VALIDATION_ERROR', 'Cannot delete the root folder of a workspace.');
          const { deletedFolderIds, deletedObjectIds } = await this.storage.deleteFolder(cmd.workspaceId, cmd.folderId);
          for (const fid of deletedFolderIds) this.resources.releaseFolder(cmd.workspaceId, fid);
          for (const oid of deletedObjectIds) {
            this.lifecycleByObject.delete(oid);
            this.resources.release(oid);
          }
          await this.storage.appendAuditEntry(audit('allowed', { folderId: cmd.folderId, deletedFolderIds, deletedObjectIds })).catch(() => {});
          this.emit({ type: 'folder.deleted', workspaceId: cmd.workspaceId, deletedFolderIds, deletedObjectIds, actorId: cmd.actor.id });
          return { ok: true, data: { deletedFolderIds, deletedObjectIds } as unknown as T };
        }

        case 'folder.enter': {
          const target = await this.storage.getFolder(cmd.folderId);
          if (!target || target.workspaceId !== cmd.workspaceId) return this.fail('NOT_FOUND', `Folder "${cmd.folderId}" not found.`);
          if (cmd.saveLeavingState && cmd.saveLeavingState.folderId !== cmd.folderId) {
            const leaving = await this.storage.getFolder(cmd.saveLeavingState.folderId);
            if (leaving && leaving.workspaceId === cmd.workspaceId) {
              await this.storage.saveFolder({
                ...leaving,
                camera: cmd.saveLeavingState.camera ? { ...cmd.saveLeavingState.camera } : leaving.camera,
                workingState: cmd.saveLeavingState.workingState
                  ? {
                      ...leaving.workingState,
                      ...cmd.saveLeavingState.workingState,
                      selectedIds: cmd.saveLeavingState.workingState.selectedIds ? [...cmd.saveLeavingState.workingState.selectedIds] : leaving.workingState.selectedIds,
                    }
                  : leaving.workingState,
                updatedAt: Date.now(),
              });
            }
          }
          const now = Date.now();
          const visited: SpatialFolder = { ...target, workingState: { ...target.workingState, lastVisitedAt: now }, updatedAt: now };
          await this.storage.saveFolder(visited);
          await this.storage.setActiveFolderId(cmd.workspaceId, visited.id);
          const evictedLeases = this.resources.setActiveFolder(cmd.workspaceId, visited.id);
          this.applyEvictions(cmd.workspaceId, evictedLeases);
          const [folders, objects] = await Promise.all([
            this.storage.listFolders(cmd.workspaceId),
            this.storage.listObjects(cmd.workspaceId, visited.id),
          ]);
          const path = resolveFolderPath(folders, visited.id);
          const liveObjects = objects.map((o) => this.applyLive(o));
          this.emit({ type: 'folder.entered', workspaceId: cmd.workspaceId, folder: cloneSpatialFolder(visited), path, evictedLeases, actorId: cmd.actor.id });
          return { ok: true, data: { folder: visited, path, objects: liveObjects, evictedLeases } as unknown as T };
        }

        case 'object.create': {
          const err = validateSpatialBounds(cmd.object.bounds);
          if (err) return this.fail('VALIDATION_ERROR', err);
          if (cmd.object.workspaceId !== cmd.workspaceId) return this.fail('VALIDATION_ERROR', 'Object workspaceId does not match command workspaceId.');
          const before = await this.storage.getObject(cmd.object.id);
          const folderId = cmd.folderId ?? cmd.object.folderId ?? rootFolderId(cmd.workspaceId);
          const obj = cloneSpatialObject({
            ...cmd.object,
            folderId,
            provenance: { ...cmd.object.provenance, actorId: cmd.actor.id, actorKind: cmd.actor.kind, tainted },
          });
          const payload = { object: obj };
          const res = await this.storage.commitPatch({
            workspaceId: cmd.workspaceId, expectedRevision: cmd.expectedRevision,
            upsert: [obj], deleteIds: [], idempotency: idemp(payload),
            auditEntry: audit('allowed', { objectId: obj.id, folderId: obj.folderId, kind: obj.kind }),
          });
          this.lifecycleByObject.set(obj.id, { visualState: obj.visualState, executionState: obj.executionState });
          if (cmd.recordHistory !== false) {
            this.pushHistory(cmd.workspaceId, cmd.label ?? `Create ${obj.kind}`,
              before ? { upsert: [before], deleteIds: [] } : { upsert: [], deleteIds: [obj.id] }, { upsert: [obj], deleteIds: [] });
          }
          this.emit({ type: 'objects.committed', workspaceId: cmd.workspaceId, folderId: obj.folderId, revision: res.revision, upsertedIds: [obj.id], deletedIds: [], actorId: cmd.actor.id, commandType: cmd.type });
          return { ok: true, data: payload as unknown as T, revision: res.revision };
        }

        case 'object.move': {
          if (!cmd.moves.length) {
            const ws = await this.storage.getWorkspace(cmd.workspaceId);
            return { ok: true, data: { movedIds: [] } as unknown as T, revision: ws?.revision ?? 0 };
          }
          for (const mv of cmd.moves) {
            if (!Number.isFinite(mv.x) || !Number.isFinite(mv.y)) return this.fail('VALIDATION_ERROR', `Move coordinates for "${mv.id}" must be finite numbers.`);
          }
          const now = Date.now();
          const beforeMap = new Map<string, SpatialObject>();
          const afterMap = new Map<string, SpatialObject>();
          for (const mv of cmd.moves) {
            const cur = afterMap.get(mv.id) ?? await this.storage.getObject(mv.id);
            if (!cur || cur.workspaceId !== cmd.workspaceId) return this.fail('NOT_FOUND', `Object "${mv.id}" not found in workspace "${cmd.workspaceId}".`);
            if (!beforeMap.has(mv.id)) beforeMap.set(mv.id, cur);
            afterMap.set(mv.id, cloneSpatialObject({
              ...cur, bounds: { ...cur.bounds, x: mv.x, y: mv.y }, zIndex: mv.zIndex ?? cur.zIndex, revision: cur.revision + 1, updatedAt: now,
            }));
          }
          const upserts = [...afterMap.values()];
          const movedIds = upserts.map((o) => o.id);
          const payload = { movedIds };
          const res = await this.storage.commitPatch({
            workspaceId: cmd.workspaceId, expectedRevision: cmd.expectedRevision,
            upsert: upserts, deleteIds: [], idempotency: idemp(payload), auditEntry: audit('allowed', { movedIds }),
          });
          if (cmd.recordHistory !== false) {
            this.pushHistory(cmd.workspaceId, cmd.label ?? 'Move object', { upsert: [...beforeMap.values()], deleteIds: [] }, { upsert: upserts, deleteIds: [] });
          }
          this.emit({ type: 'objects.committed', workspaceId: cmd.workspaceId, folderId: cmd.folderId, revision: res.revision, upsertedIds: movedIds, deletedIds: [], actorId: cmd.actor.id, commandType: cmd.type });
          return { ok: true, data: payload as unknown as T, revision: res.revision };
        }

        case 'object.update': {
          if (cmd.patch.bounds) {
            const err = validateSpatialBounds(cmd.patch.bounds);
            if (err) return this.fail('VALIDATION_ERROR', err);
          }
          const existing = await this.storage.getObject(cmd.objectId);
          if (!existing || existing.workspaceId !== cmd.workspaceId) return this.fail('NOT_FOUND', `Object "${cmd.objectId}" not found.`);
          const updated = cloneSpatialObject({
            ...existing, ...cmd.patch,
            bounds: cmd.patch.bounds ? { ...cmd.patch.bounds } : { ...existing.bounds },
            tags: cmd.patch.tags ? [...cmd.patch.tags] : [...existing.tags],
            revision: existing.revision + 1, updatedAt: Date.now(),
          });
          const payload = { object: updated };
          const res = await this.storage.commitPatch({
            workspaceId: cmd.workspaceId, expectedRevision: cmd.expectedRevision,
            upsert: [updated], deleteIds: [], idempotency: idemp(payload), auditEntry: audit('allowed', { objectId: updated.id }),
          });
          if (cmd.recordHistory !== false) {
            this.pushHistory(cmd.workspaceId, cmd.label ?? 'Update object', { upsert: [existing], deleteIds: [] }, { upsert: [updated], deleteIds: [] });
          }
          this.emit({ type: 'objects.committed', workspaceId: cmd.workspaceId, folderId: updated.folderId, revision: res.revision, upsertedIds: [updated.id], deletedIds: [], actorId: cmd.actor.id, commandType: cmd.type });
          return { ok: true, data: payload as unknown as T, revision: res.revision };
        }

        case 'object.delete': {
          const deleted: SpatialObject[] = [];
          const seen = new Set<string>();
          for (const id of cmd.objectIds) {
            if (seen.has(id)) continue;
            seen.add(id);
            const found = await this.storage.getObject(id);
            if (found && found.workspaceId === cmd.workspaceId) deleted.push(found);
          }
          const deletedIds = deleted.map((o) => o.id);
          if (!deletedIds.length) {
            const ws = await this.storage.getWorkspace(cmd.workspaceId);
            return { ok: true, data: { deletedIds: [] } as unknown as T, revision: ws?.revision ?? 0 };
          }
          const payload = { deletedIds };
          const res = await this.storage.commitPatch({
            workspaceId: cmd.workspaceId, expectedRevision: cmd.expectedRevision,
            upsert: [], deleteIds: deletedIds, idempotency: idemp(payload), auditEntry: audit('allowed', { deletedIds }),
          });
          for (const id of deletedIds) {
            this.lifecycleByObject.delete(id);
            this.resources.release(id);
          }
          if (cmd.recordHistory !== false) {
            this.pushHistory(cmd.workspaceId, cmd.label ?? 'Delete objects', { upsert: deleted, deleteIds: [] }, { upsert: [], deleteIds: deletedIds });
          }
          this.emit({ type: 'objects.committed', workspaceId: cmd.workspaceId, folderId: cmd.folderId, revision: res.revision, upsertedIds: [], deletedIds, actorId: cmd.actor.id, commandType: cmd.type });
          return { ok: true, data: payload as unknown as T, revision: res.revision };
        }

        case 'object.replaceAll': {
          const normalized = cmd.objects.map((o) =>
            cmd.folderId ? cloneSpatialObject({ ...o, folderId: cmd.folderId }) : cloneSpatialObject(o),
          );
          for (const obj of normalized) {
            const err = validateSpatialBounds(obj.bounds);
            if (err) return this.fail('VALIDATION_ERROR', `Object "${obj.id}": ${err}`);
          }
          const before = await this.storage.listObjects(cmd.workspaceId, cmd.folderId);
          const beforeMap = new Map(before.map((o) => [o.id, o]));
          const nextMap = new Map(normalized.map((o) => [o.id, o]));
          const upsert = normalized.filter((o) => { const p = beforeMap.get(o.id); return !p || !objectsEqualShallow(p, o); });
          const deleteIds = before.filter((p) => !nextMap.has(p.id)).map((p) => p.id);
          if (!upsert.length && !deleteIds.length) {
            const ws = await this.storage.getWorkspace(cmd.workspaceId);
            return { ok: true, data: { upsertedCount: 0, deletedCount: 0 } as unknown as T, revision: ws?.revision ?? 0 };
          }
          const payload = { upsertedCount: upsert.length, deletedCount: deleteIds.length };
          const res = await this.storage.commitPatch({
            workspaceId: cmd.workspaceId, expectedRevision: cmd.expectedRevision,
            upsert, deleteIds, idempotency: idemp(payload), auditEntry: audit('allowed', { ...payload, folderId: cmd.folderId }),
          });
          for (const id of deleteIds) {
            this.lifecycleByObject.delete(id);
            this.resources.release(id);
          }
          if (cmd.recordHistory !== false) {
            const invUpsert: SpatialObject[] = [];
            const invDel: string[] = [];
            for (const o of upsert) { const p = beforeMap.get(o.id); if (p) invUpsert.push(p); else invDel.push(o.id); }
            for (const id of deleteIds) { const p = beforeMap.get(id); if (p) invUpsert.push(p); }
            this.pushHistory(cmd.workspaceId, cmd.label ?? 'Edit workspace', { upsert: invUpsert, deleteIds: invDel }, { upsert, deleteIds });
          }
          this.emit({ type: 'objects.committed', workspaceId: cmd.workspaceId, folderId: cmd.folderId, revision: res.revision, upsertedIds: upsert.map((o) => o.id), deletedIds: deleteIds, actorId: cmd.actor.id, commandType: cmd.type });
          return { ok: true, data: payload as unknown as T, revision: res.revision };
        }

        case 'object.setLifecycle': {
          const existing = await this.storage.getObject(cmd.objectId);
          if (!existing || existing.workspaceId !== cmd.workspaceId) return this.fail('NOT_FOUND', `Object "${cmd.objectId}" not found.`);
          const cur = this.lifecycleByObject.get(cmd.objectId) ?? { visualState: existing.visualState, executionState: existing.executionState };
          const nextVisual = cmd.visualState ?? cur.visualState;
          const nextExec = cmd.executionState ?? cur.executionState;

          const neededCat = resourceCategoryForLifecycle(existing.kind, nextVisual, nextExec);
          let evicted: ResourceLease[] = [];
          if (neededCat) {
            const acquired = this.resources.acquire({
              objectId: existing.id,
              workspaceId: existing.workspaceId,
              folderId: existing.folderId ?? rootFolderId(existing.workspaceId),
              category: neededCat,
              pinned: cmd.pinned,
            });
            if (!acquired.ok) {
              const err: RuntimeError = {
                code: 'RESOURCE_BUDGET_EXCEEDED',
                message: acquired.reason,
                recoveryHints: ['Unpin or suspend another live surface, or raise the budget via resource.setBudgets.'],
                details: { category: acquired.category, limit: acquired.limit, objectId: existing.id },
              };
              await this.storage.appendAuditEntry(audit('denied', err.details ?? {}, err.code)).catch(() => {});
              return { ok: false, error: err };
            }
            evicted = acquired.evicted;
          } else {
            this.resources.release(existing.id);
          }

          this.applyEvictions(cmd.workspaceId, evicted);
          this.lifecycleByObject.set(cmd.objectId, { visualState: nextVisual, executionState: nextExec });
          if (cmd.executionState !== undefined && cmd.executionState !== existing.executionState) {
            await this.storage.commitPatch({
              workspaceId: cmd.workspaceId,
              upsert: [{ ...existing, visualState: nextVisual, executionState: nextExec, updatedAt: Date.now() }],
              deleteIds: [],
            });
          }
          this.emit({ type: 'lifecycle.changed', workspaceId: cmd.workspaceId, objectId: cmd.objectId, visualState: nextVisual, executionState: nextExec });
          return { ok: true, data: { objectId: cmd.objectId, visualState: nextVisual, executionState: nextExec, evictedLeases: evicted } as unknown as T };
        }

        case 'relationship.create': {
          if (cmd.relationship.sourceId === cmd.relationship.targetId) return this.fail('VALIDATION_ERROR', 'Self-referential relationships are not allowed.');
          const [src, dst] = await Promise.all([this.storage.getObject(cmd.relationship.sourceId), this.storage.getObject(cmd.relationship.targetId)]);
          if (!src || src.workspaceId !== cmd.workspaceId || !dst || dst.workspaceId !== cmd.workspaceId) {
            return this.fail('NOT_FOUND', 'Relationship endpoints must exist in the target workspace.');
          }
          const rel: SpatialRelationship = {
            id: cmd.relationship.id ?? makeRuntimeId('rel'), workspaceId: cmd.workspaceId,
            sourceId: cmd.relationship.sourceId, targetId: cmd.relationship.targetId, kind: cmd.relationship.kind,
            actorId: cmd.actor.id, metadata: cmd.relationship.metadata ? { ...cmd.relationship.metadata } : undefined,
            createdAt: cmd.relationship.createdAt ?? Date.now(),
          };
          const payload = { relationship: rel };
          const res = await this.storage.commitPatch({
            workspaceId: cmd.workspaceId, expectedRevision: cmd.expectedRevision,
            upsert: [], deleteIds: [], upsertRelationships: [rel], idempotency: idemp(payload),
            auditEntry: audit('allowed', { relationshipId: rel.id, sourceId: rel.sourceId, targetId: rel.targetId, kind: rel.kind }),
          });
          this.emit({ type: 'relationship.created', workspaceId: cmd.workspaceId, relationship: rel });
          return { ok: true, data: payload as unknown as T, revision: res.revision };
        }

        case 'relationship.delete': {
          const payload = { deletedRelationshipId: cmd.relationshipId };
          const res = await this.storage.commitPatch({
            workspaceId: cmd.workspaceId, expectedRevision: cmd.expectedRevision,
            upsert: [], deleteIds: [], deleteRelationshipIds: [cmd.relationshipId], idempotency: idemp(payload),
            auditEntry: audit('allowed', { relationshipId: cmd.relationshipId }),
          });
          this.emit({ type: 'relationship.deleted', workspaceId: cmd.workspaceId, relationshipId: cmd.relationshipId });
          return { ok: true, data: payload as unknown as T, revision: res.revision };
        }

        case 'history.undo':
        case 'history.redo': {
          const isUndo = cmd.type === 'history.undo';
          const st = this.hist(cmd.workspaceId);
          const from = isUndo ? st.past : st.future;
          const to = isUndo ? st.future : st.past;
          if (!from.length) {
            const ws = await this.storage.getWorkspace(cmd.workspaceId);
            return { ok: true, data: { changed: false } as unknown as T, revision: ws?.revision ?? 0 };
          }
          const entry = from[from.length - 1];
          const delta = isUndo ? entry.inverse : entry.forward;
          const res = await this.storage.commitPatch({
            workspaceId: cmd.workspaceId, expectedRevision: cmd.expectedRevision,
            upsert: delta.upsert, deleteIds: delta.deleteIds,
            auditEntry: audit('allowed', isUndo ? { undoneLabel: entry.label } : { redoneLabel: entry.label }),
          });
          from.pop();
          to.push(entry);
          if (to.length > this.maxHistoryDepth) to.shift();
          const objects = await this.storage.listObjects(cmd.workspaceId, cmd.folderId);
          this.emit({ type: 'objects.committed', workspaceId: cmd.workspaceId, folderId: cmd.folderId, revision: res.revision, upsertedIds: delta.upsert.map((o) => o.id), deletedIds: delta.deleteIds, actorId: cmd.actor.id, commandType: cmd.type });
          return { ok: true, data: { changed: true, label: entry.label, objects } as unknown as T, revision: res.revision };
        }
      }
    } catch (err) {
      if (err instanceof RevisionConflictError) {
        const runtimeErr: RuntimeError = {
          code: 'REVISION_CONFLICT', message: err.message,
          recoveryHints: [`Workspace "${err.workspaceId}" is now at revision ${err.actualRevision}.`, 'Call queryObjects() to refresh state and retry with the latest expectedRevision.'],
          details: { workspaceId: err.workspaceId, expectedRevision: err.expectedRevision, actualRevision: err.actualRevision },
        };
        await this.storage.appendAuditEntry(audit('failed', runtimeErr.details ?? {}, 'REVISION_CONFLICT')).catch(() => {});
        return { ok: false, error: runtimeErr };
      }
      const message = err instanceof Error ? err.message : 'Storage commit failed.';
      await this.storage.appendAuditEntry(audit('failed', { message }, 'STORAGE_ERROR')).catch(() => {});
      return { ok: false, error: { code: 'STORAGE_ERROR', message, recoveryHints: ['Previous workspace state and undo history remain intact.'] } };
    }
  }

  private pushHistory(wsId: string, label: string, inverse: HistoryDelta, forward: HistoryDelta): void {
    const st = this.hist(wsId);
    st.past.push({
      label,
      inverse: { upsert: inverse.upsert.map(cloneSpatialObject), deleteIds: [...inverse.deleteIds] },
      forward: { upsert: forward.upsert.map(cloneSpatialObject), deleteIds: [...forward.deleteIds] },
      timestamp: Date.now(),
    });
    if (st.past.length > this.maxHistoryDepth) st.past.shift();
    st.future = [];
  }

  private fail<T>(code: 'VALIDATION_ERROR' | 'NOT_FOUND', message: string): RuntimeResult<T> {
    return { ok: false, error: { code, message, recoveryHints: ['Inspect state via runtime.describe() or queryObjects().'] } };
  }

  // ==================== BOUNDED, HUMAN-FIRST BACKGROUND JOB RUNNER (FINV-011) ====================

  enqueueBackgroundJob(params: {
    actor: ActorIdentity; workspaceId: string; folderId?: string; label: string; targetObjectId?: string;
    run: (signal: AbortSignal) => Promise<void>;
  }): RuntimeResult<{ job: BackgroundJobRecord; done: Promise<BackgroundJobRecord> }> {
    const auth = this.permissions.authorize({
      actor: params.actor, workspaceId: params.workspaceId, folderId: params.folderId, requiredScope: 'job.enqueue',
      commandId: makeRuntimeId('jobcmd'), commandType: 'job.enqueue',
    });
    if (!auth.allowed) return { ok: false, error: auth.error };
    if (this.jobQueue.length >= this.maxQueuedJobs) {
      return {
        ok: false,
        error: {
          code: 'QUEUE_FULL', message: `Background job queue reached hard limit (${this.maxQueuedJobs}).`,
          recoveryHints: ['Wait for active jobs to complete or cancel pending jobs.'],
          details: { maxQueuedJobs: this.maxQueuedJobs, activeCount: this.activeJobs.size },
        },
      };
    }
    const record: BackgroundJobRecord = {
      id: makeRuntimeId('job'), workspaceId: params.workspaceId, folderId: params.folderId, actorId: params.actor.id,
      targetObjectId: params.targetObjectId, label: params.label, status: 'queued', createdAt: Date.now(),
    };
    let resolveDone!: (rec: BackgroundJobRecord) => void;
    const done = new Promise<BackgroundJobRecord>((res) => { resolveDone = res; });
    this.jobHistory.set(record.id, record);
    this.jobQueue.push({ record, controller: new AbortController(), run: params.run, resolve: resolveDone });
    this.emit({ type: 'job.updated', job: { ...record } });
    this.pumpJobs();
    return { ok: true, data: { job: { ...record }, done } };
  }

  /** Call after human pan/zoom/drag settles to resume deferred background jobs immediately. */
  resumeDeferredJobs(): void { this.pumpJobs(); }

  private pumpJobs(): void {
    if (this.jobQueue.length > 0 && this.scheduler.isHumanInteracting()) {
      if (!this.jobPumpTimer) {
        this.jobPumpTimer = setTimeout(() => { this.jobPumpTimer = null; this.pumpJobs(); }, 60);
      }
      return;
    }
    while (this.activeJobs.size < this.maxConcurrentJobs && this.jobQueue.length > 0) {
      if (this.scheduler.isHumanInteracting()) break;
      const next = this.jobQueue.shift()!;
      if (next.controller.signal.aborted) {
        next.record.status = 'cancelled'; next.record.finishedAt = Date.now();
        this.emit({ type: 'job.updated', job: { ...next.record } }); next.resolve({ ...next.record }); continue;
      }
      next.record.status = 'running'; next.record.startedAt = Date.now();
      this.activeJobs.set(next.record.id, next);
      this.emit({ type: 'job.updated', job: { ...next.record } });
      void Promise.resolve()
        .then(() => (next.controller.signal.aborted ? undefined : next.run(next.controller.signal)))
        .then(() => { next.record.status = next.controller.signal.aborted ? 'cancelled' : 'completed'; }, (err) => {
          if (next.controller.signal.aborted) next.record.status = 'cancelled';
          else { next.record.status = 'failed'; next.record.error = err instanceof Error ? err.message : String(err); }
        })
        .finally(() => {
          next.record.finishedAt = Date.now();
          this.activeJobs.delete(next.record.id);
          this.emit({ type: 'job.updated', job: { ...next.record } });
          next.resolve({ ...next.record });
          this.pumpJobs();
        });
    }
  }

  cancelJob(jobId: string): boolean {
    const active = this.activeJobs.get(jobId);
    if (active) { active.controller.abort(); return true; }
    const idx = this.jobQueue.findIndex((j) => j.record.id === jobId);
    if (idx === -1) return false;
    const [q] = this.jobQueue.splice(idx, 1);
    q.controller.abort(); q.record.status = 'cancelled'; q.record.finishedAt = Date.now();
    this.emit({ type: 'job.updated', job: { ...q.record } }); q.resolve({ ...q.record });
    return true;
  }

  listJobs(workspaceId?: string): BackgroundJobRecord[] {
    return [...this.jobHistory.values()].filter((r) => !workspaceId || r.workspaceId === workspaceId).map((r) => ({ ...r }));
  }

  emergencyStop(actor: ActorIdentity, workspaceId: string | '*' = '*'): { cancelledJobIds: string[] } {
    this.permissions.triggerEmergencyStop(workspaceId);
    const cancelledJobIds: string[] = [];
    for (const [id, job] of this.activeJobs) {
      if (workspaceId === '*' || job.record.workspaceId === workspaceId) { job.controller.abort(); cancelledJobIds.push(id); }
    }
    for (let i = this.jobQueue.length - 1; i >= 0; i--) {
      const job = this.jobQueue[i];
      if (workspaceId === '*' || job.record.workspaceId === workspaceId) {
        this.jobQueue.splice(i, 1); job.controller.abort(); job.record.status = 'cancelled'; job.record.finishedAt = Date.now();
        this.emit({ type: 'job.updated', job: { ...job.record } }); job.resolve({ ...job.record });
        cancelledJobIds.push(job.record.id);
      }
    }
    const audit = this.permissions.recordAudit({
      workspaceId: workspaceId === '*' ? 'all' : workspaceId, actorId: actor.id, actorKind: actor.kind,
      commandId: makeRuntimeId('estop'), commandType: 'runtime.emergencyStop', decision: 'cancelled',
      reasonCode: 'EMERGENCY_STOPPED', tainted: false, details: { cancelledJobIds },
    });
    void this.storage.appendAuditEntry(audit).catch(() => {});
    this.emit({ type: 'emergency.stopped', workspaceId, actorId: actor.id, cancelledJobIds });
    return { cancelledJobIds };
  }
}
