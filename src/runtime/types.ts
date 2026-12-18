import type {
  ArchiveStatus, ArticleMeta, AssetRecord, CadArtifactMeta, CameraState, CanvasComment, CanvasConnection, CapabilityPayloadRecord,
  CapabilityPayloadType, CreativeDirectionSpec, DetailQuality, DetailRegion,
  DirectionAttribution, DirectionFormat, FolderPortalMeta, LiveArtifactMeta, LiveArtifactRevision, Provenance, ReferenceItem,
  ReferenceKind, SketchMeta, SpatialFolder, SpatialFolderWorkingState, SpatialFrameMeta, TypographyMeta, VideoMeta,
  Workspace, WorldRect,
} from '../types/relic';
import { rootFolderId } from '../types/relic';
import type { ResourceBudgetConfig, ResourceCategory, ResourceLease } from './resourceGovernor';

export { rootFolderId };
export type {
  ArchiveStatus, ArticleMeta, AssetRecord, CadArtifactMeta, CameraState, CanvasComment, CanvasConnection, CapabilityPayloadRecord,
  CapabilityPayloadType, CreativeDirectionSpec, DetailQuality, DetailRegion,
  DirectionAttribution, DirectionFormat, FolderPortalMeta, LiveArtifactMeta, LiveArtifactRevision, Provenance, ReferenceItem,
  ReferenceKind, ResourceBudgetConfig, ResourceCategory, ResourceLease, SketchMeta, SpatialFolder,
  SpatialFolderWorkingState, SpatialFrameMeta, TypographyMeta, VideoMeta, Workspace, WorldRect,
};

export type SpatialObjectKind = 'reference' | 'media' | 'document' | 'web-preview' | 'terminal' | 'agent-session' | 'generated-app' | 'folder';
export type VisualLifecycleState = 'dormant' | 'preview' | 'visible' | 'interactive';
export type ExecutionLifecycleState = 'idle' | 'running' | 'suspended' | 'failed';
export type RelationshipKind = 'references' | 'derived-from' | 'inspired-by' | 'implements' | 'reviews' | 'contains' | 'depends-on';
export type ActorKind = 'human' | 'agent' | 'system';
export type SearchScope = 'current' | 'subtree' | 'workspace';

export interface SpatialBounds { x: number; y: number; width: number; height: number; }
export interface ObjectProvenance extends Provenance { actorId?: string; actorKind?: ActorKind; tainted?: boolean; }
export interface ActorIdentity { id: string; kind: ActorKind; label: string; }

export const HUMAN_UI_ACTOR: ActorIdentity = { id: 'human-local', kind: 'human', label: 'Local User' };
export const SYSTEM_ACTOR: ActorIdentity = { id: 'relic-system', kind: 'system', label: 'Relic Runtime' };

export type CapabilityScope =
  | 'workspace.read' | 'workspace.write' | 'workspace.delete'
  | 'object.create' | 'object.move' | 'object.update' | 'object.delete' | 'object.lifecycle'
  | 'relationship.write' | 'history.undo' | 'job.enqueue' | 'job.cancel'
  | 'permission.grant' | 'network.fetch' | 'exec.shell' | 'fs.host';

export type SpatialObjectPayload =
  | { kind: 'reference'; legacyKind: 'image' | 'typography'; typography?: TypographyMeta; sourceVideoId?: string; sourceTimestampSec?: number; paletteHexes?: string[]; detailRegions?: DetailRegion[]; capabilityType?: CapabilityPayloadType; payloadId?: string }
  | { kind: 'media'; legacyKind: 'video'; video?: VideoMeta; sourceVideoId?: string; sourceTimestampSec?: number; paletteHexes?: string[]; detailRegions?: DetailRegion[]; capabilityType?: CapabilityPayloadType; payloadId?: string }
  | { kind: 'document'; legacyKind: 'article' | 'note'; article?: ArticleMeta; bodyMarkdown?: string; detailRegions?: DetailRegion[]; creativeDirection?: CreativeDirectionSpec; sketch?: SketchMeta; frame?: SpatialFrameMeta; paletteHexes?: string[]; capabilityType?: CapabilityPayloadType; payloadId?: string }
  | { kind: 'web-preview'; legacyKind: 'website'; url: string; sandboxMode: 'snapshot-only' | 'opaque-iframe' | 'focused-webview'; liveArtifact?: LiveArtifactMeta; cadArtifact?: CadArtifactMeta; paletteHexes?: string[]; detailRegions?: DetailRegion[]; capabilityType?: CapabilityPayloadType; payloadId?: string }
  | { kind: 'terminal'; shellLabel: string; cwdScope?: string; lastExitCode?: number }
  | { kind: 'agent-session'; provider: 'claude-code' | 'codex' | 'opencode' | 'custom'; protocol: 'acp' | 'mcp' | 'stream-json' | 'headless'; sessionId: string; goal: string; lastSummary?: string }
  | { kind: 'generated-app'; entrySpec: string; sandboxOrigin: 'opaque'; grantedCapabilities: CapabilityScope[] }
  | { kind: 'folder'; targetFolderId: string; itemCount?: number; summary?: string };

export interface SpatialObject {
  id: string; workspaceId: string; folderId?: string; kind: SpatialObjectKind; title: string; subtitle?: string;
  note: string; tags: string[]; bounds: SpatialBounds; naturalWidth: number; naturalHeight: number;
  zIndex: number; parentFrameId?: string; visualState: VisualLifecycleState; executionState: ExecutionLifecycleState;
  assetId?: string; posterAssetId?: string; thumbAssetId?: string; fixtureSrc?: string;
  provenance: ObjectProvenance; payload: SpatialObjectPayload; revision: number;
  createdAt: number; updatedAt: number; deletedAt?: number;
}

export interface SpatialRelationship {
  id: string; workspaceId: string; sourceId: string; targetId: string;
  kind: RelationshipKind; actorId: string; metadata?: Record<string, unknown>; createdAt: number;
}

export interface PermissionGrant {
  id: string; actorId: string; workspaceId: string | '*'; folderId?: string | '*'; includeSubtree?: boolean;
  scopes: readonly CapabilityScope[]; objectKinds?: readonly SpatialObjectKind[]; grantedBy: string;
  createdAt: number; expiresAt?: number; maxUses?: number; usedCount: number; revokedAt?: number;
}

export interface CommandProvenance {
  source: 'ui' | 'headless' | 'agent' | 'import' | 'untrusted-content';
  tainted?: boolean; sourceObjectId?: string; reason?: string;
}

export type RuntimeErrorCode =
  | 'VALIDATION_ERROR' | 'NOT_FOUND' | 'PERMISSION_DENIED' | 'TAINTED_PRIVILEGE_ESCALATION'
  | 'ISOLATION_UNAVAILABLE' | 'REVISION_CONFLICT' | 'STORAGE_ERROR' | 'QUEUE_FULL'
  | 'CANCELLED' | 'EMERGENCY_STOPPED' | 'MIGRATION_FAILED' | 'RESOURCE_BUDGET_EXCEEDED';

export interface AuditEntry {
  id: string; workspaceId: string; actorId: string; actorKind: ActorKind; commandId: string;
  commandType: string; decision: 'allowed' | 'denied' | 'failed' | 'cancelled';
  reasonCode?: RuntimeErrorCode; tainted: boolean; details: Record<string, unknown>; createdAt: number;
}

export interface RuntimeError { code: RuntimeErrorCode; message: string; recoveryHints: string[]; details?: Record<string, unknown>; }
export type RuntimeResult<T> = { ok: true; data: T; revision?: number; idempotentReplay?: boolean } | { ok: false; error: RuntimeError };

export interface CommandMeta {
  commandId?: string; idempotencyKey?: string; expectedRevision?: number;
  actor: ActorIdentity; provenance?: CommandProvenance; recordHistory?: boolean; label?: string;
}

export type RuntimeCommand =
  | (CommandMeta & { type: 'workspace.create'; workspace: Workspace })
  | (CommandMeta & { type: 'workspace.updateCamera'; workspaceId: string; camera: CameraState })
  | (CommandMeta & { type: 'workspace.delete'; workspaceId: string })
  | (CommandMeta & { type: 'folder.create'; workspaceId: string; folderId?: string; parentFolderId?: string | null; name: string; description?: string; camera?: CameraState; createPortal?: boolean; portalBounds?: SpatialBounds })
  | (CommandMeta & { type: 'folder.rename'; workspaceId: string; folderId: string; name: string; description?: string })
  | (CommandMeta & { type: 'folder.updateState'; workspaceId: string; folderId: string; camera?: CameraState; workingState?: Partial<SpatialFolderWorkingState> })
  | (CommandMeta & { type: 'folder.move'; workspaceId: string; folderId: string; newParentFolderId: string })
  | (CommandMeta & { type: 'folder.delete'; workspaceId: string; folderId: string })
  | (CommandMeta & { type: 'folder.enter'; workspaceId: string; folderId: string; saveLeavingState?: { folderId: string; camera?: CameraState; workingState?: Partial<SpatialFolderWorkingState> } })
  | (CommandMeta & { type: 'object.create'; workspaceId: string; folderId?: string; object: SpatialObject })
  | (CommandMeta & { type: 'object.move'; workspaceId: string; folderId?: string; moves: Array<{ id: string; x: number; y: number; zIndex?: number }> })
  | (CommandMeta & { type: 'object.update'; workspaceId: string; folderId?: string; objectId: string; patch: Partial<Pick<SpatialObject, 'title' | 'subtitle' | 'note' | 'tags' | 'bounds' | 'zIndex' | 'parentFrameId' | 'folderId' | 'assetId' | 'posterAssetId' | 'thumbAssetId' | 'payload'>> })
  | (CommandMeta & { type: 'object.delete'; workspaceId: string; folderId?: string; objectIds: string[] })
  | (CommandMeta & { type: 'object.replaceAll'; workspaceId: string; folderId?: string; objects: SpatialObject[] })
  | (CommandMeta & { type: 'object.setLifecycle'; workspaceId: string; folderId?: string; objectId: string; visualState?: VisualLifecycleState; executionState?: ExecutionLifecycleState; pinned?: boolean })
  | (CommandMeta & { type: 'relationship.create'; workspaceId: string; relationship: Omit<SpatialRelationship, 'id' | 'createdAt' | 'actorId'> & { id?: string; createdAt?: number } })
  | (CommandMeta & { type: 'relationship.delete'; workspaceId: string; relationshipId: string })
  | (CommandMeta & { type: 'history.undo'; workspaceId: string; folderId?: string })
  | (CommandMeta & { type: 'history.redo'; workspaceId: string; folderId?: string })
  | (CommandMeta & { type: 'permission.grant'; workspaceId: string; targetActorId: string; folderId?: string | '*'; includeSubtree?: boolean; scopes: CapabilityScope[]; objectKinds?: SpatialObjectKind[]; expiresAt?: number; maxUses?: number })
  | (CommandMeta & { type: 'resource.setBudgets'; workspaceId: string; budgets: Partial<ResourceBudgetConfig> })
  | (CommandMeta & { type: 'exec.shell'; workspaceId: string; folderId?: string; command: string; args?: string[] });

export type BackgroundJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export interface BackgroundJobRecord {
  id: string; workspaceId: string; folderId?: string; actorId: string; targetObjectId?: string;
  label: string; status: BackgroundJobStatus; createdAt: number; startedAt?: number; finishedAt?: number; error?: string;
}

export type RuntimeEvent =
  | { type: 'workspace.created'; workspace: Workspace; actorId: string }
  | { type: 'workspace.deleted'; workspaceId: string; actorId: string }
  | { type: 'folder.created'; folder: SpatialFolder; portalObjectId?: string; actorId: string }
  | { type: 'folder.updated'; folder: SpatialFolder; actorId: string }
  | { type: 'folder.deleted'; workspaceId: string; deletedFolderIds: string[]; deletedObjectIds: string[]; actorId: string }
  | { type: 'folder.entered'; workspaceId: string; folder: SpatialFolder; path: SpatialFolder[]; evictedLeases: ResourceLease[]; actorId: string }
  | { type: 'objects.committed'; workspaceId: string; folderId?: string; revision: number; upsertedIds: string[]; deletedIds: string[]; actorId: string; commandType: string }
  | { type: 'lifecycle.changed'; workspaceId: string; objectId: string; visualState: VisualLifecycleState; executionState: ExecutionLifecycleState }
  | { type: 'relationship.created'; workspaceId: string; relationship: SpatialRelationship }
  | { type: 'relationship.deleted'; workspaceId: string; relationshipId: string }
  | { type: 'permission.denied'; workspaceId: string; actorId: string; commandType: string; reasonCode: RuntimeErrorCode }
  | { type: 'resource.evicted'; workspaceId: string; leases: ResourceLease[] }
  | { type: 'resource.budgetUpdated'; budgets: ResourceBudgetConfig }
  | { type: 'job.updated'; job: BackgroundJobRecord }
  | { type: 'emergency.stopped'; workspaceId: string | '*'; actorId: string; cancelledJobIds: string[] };

export interface CommandSchemaDescriptor {
  type: RuntimeCommand['type']; requiredScope: CapabilityScope; authorized: boolean;
  mutatesRevision: boolean; supportsIdempotency: boolean; description: string; requiredFields: string[];
}

export interface RuntimeDescriptor {
  runtimeVersion: '3.0.0-foundation'; actor: ActorIdentity;
  isolationMode: 'browser-preview' | 'node-local-no-os-sandbox'; privilegedOsExecutionAvailable: boolean;
  activeScopes: CapabilityScope[]; workspaces: Array<{ id: string; name: string; revision: number; isDemo: boolean }>;
  commands: CommandSchemaDescriptor[]; recoveryPolicy: Record<RuntimeErrorCode, string>;
}

export const makeRuntimeId = (prefix: string): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? `${prefix}-${crypto.randomUUID().slice(0, 12)}`
    : `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const makeRootFolder = (ws: Workspace): SpatialFolder => ({
  id: rootFolderId(ws.id),
  workspaceId: ws.id,
  parentFolderId: null,
  name: ws.name,
  camera: { ...ws.camera },
  workingState: { selectedIds: [], inspectedId: null, lastVisitedAt: ws.updatedAt },
  revision: ws.revision ?? 0,
  createdAt: ws.createdAt,
  updatedAt: ws.updatedAt,
});

export function referenceItemToSpatialObject(item: ReferenceItem, actorId = HUMAN_UI_ACTOR.id): SpatialObject {
  const detailRegions = item.detailRegions?.length ? item.detailRegions.map((r) => ({ ...r })) : undefined;
  const paletteHexes = item.paletteHexes?.length ? [...item.paletteHexes] : undefined;
  const cap = {
    capabilityType: item.capabilityType,
    payloadId: item.payloadId,
    ...(detailRegions ? { detailRegions } : {}),
    ...(paletteHexes ? { paletteHexes } : {}),
  };
  let kind: SpatialObjectKind;
  let payload: SpatialObjectPayload;
  if (item.kind === 'folder') {
    kind = 'folder';
    payload = { kind: 'folder', targetFolderId: item.folderPortal?.targetFolderId ?? item.id, itemCount: item.folderPortal?.itemCount, summary: item.folderPortal?.summary };
  } else if (item.kind === 'image' || item.kind === 'typography') {
    kind = 'reference';
    payload = {
      kind,
      legacyKind: item.kind,
      typography: item.typography ? { ...item.typography } : undefined,
      sourceVideoId: item.sourceVideoId,
      sourceTimestampSec: item.sourceTimestampSec,
      ...cap,
    };
  } else if (item.kind === 'video') {
    kind = 'media';
    payload = {
      kind,
      legacyKind: 'video',
      video: item.video ? JSON.parse(JSON.stringify(item.video)) as VideoMeta : undefined,
      sourceVideoId: item.sourceVideoId,
      sourceTimestampSec: item.sourceTimestampSec,
      ...cap,
    };
  } else if (item.kind === 'website') {
    kind = 'web-preview';
    payload = {
      kind,
      legacyKind: 'website',
      url: item.provenance.sourceUrl || item.liveArtifact?.url || '',
      sandboxMode: item.liveArtifact ? 'opaque-iframe' : 'snapshot-only',
      liveArtifact: item.liveArtifact ? JSON.parse(JSON.stringify(item.liveArtifact)) as LiveArtifactMeta : undefined,
      cadArtifact: item.cadArtifact ? JSON.parse(JSON.stringify(item.cadArtifact)) as CadArtifactMeta : undefined,
      ...cap,
    };
  } else {
    kind = 'document';
    payload = {
      kind,
      legacyKind: item.kind === 'article' ? 'article' : 'note',
      article: item.article ? { ...item.article } : undefined,
      creativeDirection: item.creativeDirection ? JSON.parse(JSON.stringify(item.creativeDirection)) as CreativeDirectionSpec : undefined,
      sketch: item.sketch ? JSON.parse(JSON.stringify(item.sketch)) as SketchMeta : undefined,
      frame: item.frame ? { ...item.frame } : undefined,
      ...cap,
    };
  }
  return {
    id: item.id, workspaceId: item.workspaceId, folderId: item.folderId ?? rootFolderId(item.workspaceId), kind, title: item.title, subtitle: item.subtitle, note: item.note,
    tags: [...item.tags], bounds: { x: item.x, y: item.y, width: Math.max(1, item.width), height: Math.max(1, item.height) },
    naturalWidth: item.naturalWidth, naturalHeight: item.naturalHeight, zIndex: item.zIndex, parentFrameId: item.parentFrameId,
    visualState: 'visible', executionState: 'idle', assetId: item.assetId, posterAssetId: item.posterAssetId,
    thumbAssetId: item.thumbAssetId, fixtureSrc: item.fixtureSrc,
    provenance: { ...item.provenance, actorId, actorKind: 'human' }, payload,
    revision: item.revision ?? 1, createdAt: item.createdAt, updatedAt: item.updatedAt, deletedAt: item.deletedAt,
  };
}

export function spatialObjectToReferenceItem(obj: SpatialObject): ReferenceItem {
  const p = obj.payload;
  const legacyKind: ReferenceKind =
    p.kind === 'folder' ? 'folder'
      : p.kind === 'reference' ? p.legacyKind
        : p.kind === 'media' ? 'video'
          : p.kind === 'document' ? p.legacyKind
            : p.kind === 'web-preview' ? 'website' : 'note';
  const { actorId: _a, actorKind: _k, tainted: _t, ...provenance } = obj.provenance;
  const detailRegions = 'detailRegions' in p && p.detailRegions?.length
    ? p.detailRegions.map((r) => ({ ...r }))
    : undefined;
  return {
    id: obj.id, workspaceId: obj.workspaceId, folderId: obj.folderId ?? rootFolderId(obj.workspaceId), kind: legacyKind, title: obj.title, subtitle: obj.subtitle, note: obj.note,
    tags: [...obj.tags], x: obj.bounds.x, y: obj.bounds.y, width: obj.bounds.width, height: obj.bounds.height,
    naturalWidth: obj.naturalWidth, naturalHeight: obj.naturalHeight, zIndex: obj.zIndex,
    assetId: obj.assetId, posterAssetId: obj.posterAssetId, thumbAssetId: obj.thumbAssetId,
    parentFrameId: obj.parentFrameId, fixtureSrc: obj.fixtureSrc,
    sourceVideoId: p.kind === 'media' || p.kind === 'reference' ? p.sourceVideoId : undefined,
    sourceTimestampSec: p.kind === 'media' || p.kind === 'reference' ? p.sourceTimestampSec : undefined,
    capabilityType: 'capabilityType' in p ? p.capabilityType : undefined,
    payloadId: 'payloadId' in p ? p.payloadId : undefined,
    detailRegions,
    paletteHexes: 'paletteHexes' in p && p.paletteHexes?.length ? [...p.paletteHexes] : undefined,
    creativeDirection: p.kind === 'document' && p.creativeDirection
      ? JSON.parse(JSON.stringify(p.creativeDirection)) as CreativeDirectionSpec
      : undefined,
    sketch: p.kind === 'document' && p.sketch
      ? JSON.parse(JSON.stringify(p.sketch)) as SketchMeta
      : undefined,
    frame: p.kind === 'document' && p.frame
      ? { ...p.frame }
      : undefined,
    liveArtifact: p.kind === 'web-preview' && p.liveArtifact
      ? JSON.parse(JSON.stringify(p.liveArtifact)) as LiveArtifactMeta
      : undefined,
    cadArtifact: p.kind === 'web-preview' && p.cadArtifact
      ? JSON.parse(JSON.stringify(p.cadArtifact)) as CadArtifactMeta
      : undefined,
    provenance,
    typography: p.kind === 'reference' && p.typography ? { ...p.typography } : undefined,
    article: p.kind === 'document' && p.article ? { ...p.article } : undefined,
    video: p.kind === 'media' && p.video ? JSON.parse(JSON.stringify(p.video)) as VideoMeta : undefined,
    folderPortal: p.kind === 'folder' ? { targetFolderId: p.targetFolderId, itemCount: p.itemCount, summary: p.summary } : undefined,
    revision: obj.revision, createdAt: obj.createdAt, updatedAt: obj.updatedAt, deletedAt: obj.deletedAt,
  };
}

export const cloneSpatialObject = (obj: SpatialObject): SpatialObject => ({
  ...obj, folderId: obj.folderId ?? rootFolderId(obj.workspaceId), tags: [...obj.tags], bounds: { ...obj.bounds }, provenance: { ...obj.provenance },
  payload: JSON.parse(JSON.stringify(obj.payload)) as SpatialObjectPayload,
});

export const cloneSpatialFolder = (f: SpatialFolder): SpatialFolder => ({
  ...f,
  camera: { ...f.camera },
  workingState: {
    ...f.workingState,
    selectedIds: [...f.workingState.selectedIds],
    pinnedObjectIds: f.workingState.pinnedObjectIds ? [...f.workingState.pinnedObjectIds] : undefined,
  },
});

export function validateSpatialBounds(b: SpatialBounds): string | null {
  if (!Number.isFinite(b.x) || !Number.isFinite(b.y) || !Number.isFinite(b.width) || !Number.isFinite(b.height)) {
    return 'Spatial bounds must contain finite numeric coordinates.';
  }
  return b.width <= 0 || b.height <= 0 ? 'Spatial bounds width and height must be positive.' : null;
}
