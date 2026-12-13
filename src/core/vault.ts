import type {
  AssetRecord,
  CapabilityPayloadRecord,
  CapabilityPayloadType,
  ReferenceItem,
  ReferenceKind,
  SpatialFolder,
  Workspace,
} from '../types/relic';
import { referenceItemToSpatialObject, spatialObjectToReferenceItem } from '../runtime/types';

export interface VaultItem {
  id: string;
  workspaceId: string;
  kind: ReferenceKind;
  schemaVersion: number;
  revision: number;
  x: number;
  y: number;
  w: number;
  h: number;
  naturalWidth: number;
  naturalHeight: number;
  zIndex: number;
  parentFrameId?: string;
  title: string;
  subtitle?: string;
  note: string;
  tags: string[];
  canonicalUrl?: string;
  canonicalDomain?: string;
  sourceProvenance: 'manual' | 'paste' | 'file' | 'clipper' | 'generated';
  primaryAssetSha256?: string;
  primaryAssetId?: string;
  posterAssetId?: string;
  thumbAssetId?: string;
  capabilityType?: CapabilityPayloadType;
  payloadId?: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

export interface WorkspacePatchCommit {
  workspaceId: string;
  expectedRevision?: number;
  upsert: readonly ReferenceItem[];
  deleteIds: readonly string[];
}

export interface WorkspacePatchResult {
  revision: number;
  writtenCount: number;
}

export interface BackupImportSummary {
  workspaceCount: number;
  itemCount: number;
  assetCount: number;
  format: 'ndjson-v2' | 'json-v1';
}

export interface StorageBackendReport {
  activeBackend: 'indexeddb-patch';
  indexedDbAvailable: boolean;
  opfsAvailable: boolean;
  syncAccessHandleLikely: boolean;
  crossOriginIsolated: boolean;
  sharedArrayBufferAvailable: boolean;
  sqliteOpfsReady: boolean;
  reason: string;
}

export interface VaultPort {
  init(): Promise<void>;
  listWorkspaces(): Promise<Workspace[]>;
  saveWorkspace(workspace: Workspace): Promise<void>;
  deleteWorkspace(workspaceId: string): Promise<void>;
  getActiveWorkspaceId(): Promise<string | null>;
  setActiveWorkspaceId(workspaceId: string): Promise<void>;
  listReferences(workspaceId: string): Promise<ReferenceItem[]>;
  listFolders?(workspaceId: string): Promise<SpatialFolder[]>;
  saveFolder?(folder: SpatialFolder): Promise<void>;
  deleteFolder?(folderId: string): Promise<void>;
  getActiveFolderId?(workspaceId: string): Promise<string | null>;
  setActiveFolderId?(workspaceId: string, folderId: string): Promise<void>;
  commitWorkspacePatch(patch: WorkspacePatchCommit): Promise<WorkspacePatchResult>;
  saveAsset(asset: AssetRecord): Promise<void>;
  getAsset(assetId: string): Promise<AssetRecord | null>;
  deleteAsset(assetId: string): Promise<void>;
  garbageCollectAssets(protectedAssetIds?: ReadonlySet<string>): Promise<{ removedCount: number }>;
  getCapabilityPayload<TPayload = unknown>(payloadId: string): Promise<CapabilityPayloadRecord<TPayload> | null>;
  putCapabilityPayload<TPayload = unknown>(record: CapabilityPayloadRecord<TPayload>): Promise<void>;
  deleteCapabilityPayload(payloadId: string): Promise<void>;
  exportLibraryBlob(): Promise<{ blob: Blob; referenceCount: number; assetCount: number }>;
  importLibraryStream(file: Blob): Promise<BackupImportSummary>;
}

/** Projects a ReferenceItem via the canonical SpatialObject schema (single source of truth). */
export function referenceToVaultItem(item: ReferenceItem): VaultItem {
  const so = referenceItemToSpatialObject(item);
  const sourceProvenance: VaultItem['sourceProvenance'] = item.fixtureSrc
    ? 'generated'
    : item.provenance.originalFilename
      ? 'file'
      : item.provenance.sourceUrl
        ? 'paste'
        : 'manual';
  return {
    id: so.id,
    workspaceId: so.workspaceId,
    kind: item.kind,
    schemaVersion: 2,
    revision: so.revision,
    x: so.bounds.x,
    y: so.bounds.y,
    w: so.bounds.width,
    h: so.bounds.height,
    naturalWidth: so.naturalWidth,
    naturalHeight: so.naturalHeight,
    zIndex: so.zIndex,
    parentFrameId: so.parentFrameId,
    title: so.title,
    subtitle: so.subtitle,
    note: so.note,
    tags: [...so.tags],
    canonicalUrl: so.provenance.sourceUrl,
    canonicalDomain: so.provenance.domain,
    sourceProvenance,
    primaryAssetSha256: so.provenance.contentHash,
    primaryAssetId: so.assetId,
    posterAssetId: so.posterAssetId,
    thumbAssetId: so.thumbAssetId,
    capabilityType: item.capabilityType,
    payloadId: item.payloadId,
    createdAt: so.createdAt,
    updatedAt: so.updatedAt,
    deletedAt: so.deletedAt,
  };
}

/** Reconstructs a ReferenceItem from a VaultItem projection through canonical SpatialObject. */
export function vaultItemToReference(item: VaultItem): ReferenceItem {
  const so = referenceItemToSpatialObject({
    id: item.id,
    workspaceId: item.workspaceId,
    kind: item.kind,
    title: item.title,
    subtitle: item.subtitle,
    note: item.note,
    tags: [...item.tags],
    x: item.x,
    y: item.y,
    width: item.w,
    height: item.h,
    naturalWidth: item.naturalWidth,
    naturalHeight: item.naturalHeight,
    zIndex: item.zIndex,
    parentFrameId: item.parentFrameId,
    assetId: item.primaryAssetId,
    posterAssetId: item.posterAssetId,
    thumbAssetId: item.thumbAssetId,
    capabilityType: item.capabilityType,
    payloadId: item.payloadId,
    revision: item.revision,
    provenance: {
      sourceUrl: item.canonicalUrl,
      domain: item.canonicalDomain,
      capturedAt: item.createdAt,
      archiveStatus: item.primaryAssetId ? 'archived-local' : 'canonical-link',
      contentHash: item.primaryAssetSha256,
    },
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    deletedAt: item.deletedAt,
  });
  return spatialObjectToReferenceItem(so);
}

export function detectStorageBackendCapabilities(): StorageBackendReport {
  const indexedDbAvailable = typeof indexedDB !== 'undefined';
  const opfsAvailable = typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function';
  const crossOriginIsolated = Boolean((globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated);
  const sharedArrayBufferAvailable = typeof SharedArrayBuffer !== 'undefined';
  const sqliteOpfsReady = opfsAvailable && crossOriginIsolated && sharedArrayBufferAvailable;
  return {
    activeBackend: 'indexeddb-patch',
    indexedDbAvailable,
    opfsAvailable,
    syncAccessHandleLikely: opfsAvailable && typeof Worker !== 'undefined',
    crossOriginIsolated,
    sharedArrayBufferAvailable,
    sqliteOpfsReady,
    reason: sqliteOpfsReady
      ? 'OPFS + SharedArrayBuffer available; VaultPort ready for SQLite WASM worker.'
      : 'Using IndexedDB Patch Store behind VaultPort (COOP/COEP not active in preview iframe).',
  };
}
