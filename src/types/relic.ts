export type ReferenceKind =
  | 'image'
  | 'video'
  | 'website'
  | 'article'
  | 'typography'
  | 'note'
  | 'folder';

export type ArchiveStatus =
  | 'archived-local'
  | 'canonical-link'
  | 'demo-fixture';

export type CapabilityPayloadType =
  | 'creative-intelligence'
  | 'design-system'
  | 'video-index'
  | 'content-draft'
  | 'web-snapshot'
  | 'research-doc'
  | 'code-graph'
  | 'decision-matrix'
  | 'ledger'
  | 'widget';

export interface Provenance {
  sourceUrl?: string;
  domain?: string;
  author?: string;
  platform?: string;
  capturedAt: number;
  archiveStatus: ArchiveStatus;
  originalFilename?: string;
  mimeType?: string;
  byteSize?: number;
  contentHash?: string;
}

export interface TypographyMeta {
  family: string;
  foundry?: string;
  specimenGlyph: string;
  specimenLine: string;
  weights: string;
  classification: string;
  styleVariant: 'sans' | 'serif' | 'mono';
  backgroundHex?: string;
  inkHex?: string;
}

export interface ArticleMeta {
  publication: string;
  excerpt: string;
  readingMinutes?: number;
  publishedYear?: string;
}

export interface VideoMeta {
  durationSec: number;
  fps?: number;
  syntheticPreset?: 'bauhaus-light' | 'kinetic-grid';
  currentPreviewSec?: number;
}

export interface FolderPortalMeta {
  targetFolderId: string;
  itemCount?: number;
  summary?: string;
}

export interface SpatialFolderWorkingState {
  selectedIds: string[];
  inspectedId: string | null;
  pinnedObjectIds?: string[];
  agentContextSummary?: string;
  lastVisitedAt: number;
}

export interface SpatialFolder {
  id: string;
  workspaceId: string;
  parentFolderId: string | null;
  name: string;
  description?: string;
  camera: CameraState;
  workingState: SpatialFolderWorkingState;
  revision: number;
  createdAt: number;
  updatedAt: number;
}

export const rootFolderId = (workspaceId: string): string => `root:${workspaceId}`;

export interface ReferenceItem {
  id: string;
  workspaceId: string;
  /** Spatial folder containing this item; defaults to rootFolderId(workspaceId). */
  folderId?: string;
  kind: ReferenceKind;
  title: string;
  subtitle?: string;
  note: string;
  tags: string[];
  x: number;
  y: number;
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
  zIndex: number;
  assetId?: string;
  /** Local image poster asset ID for video/document cards so CanvasEngine never decodes non-image blobs. */
  posterAssetId?: string;
  /** Optional <=512px thumbnail mipmap asset ID for fast overview rendering. */
  thumbAssetId?: string;
  /** Optional parent spatial frame/group ID. */
  parentFrameId?: string;
  /** Static bundled asset URL for Demo Studio fixtures (never mutates user storage). */
  fixtureSrc?: string;
  /** Extracted video frame provenance link */
  sourceVideoId?: string;
  sourceTimestampSec?: number;
  /** Optional pointer to a normalized capability payload stored outside the spatial item record. */
  capabilityType?: CapabilityPayloadType;
  payloadId?: string;
  provenance: Provenance;
  typography?: TypographyMeta;
  article?: ArticleMeta;
  video?: VideoMeta;
  folderPortal?: FolderPortalMeta;
  revision?: number;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

export interface CapabilityPayloadRecord<TPayload = unknown> {
  id: string;
  itemId: string;
  workspaceId: string;
  capabilityType: CapabilityPayloadType;
  schemaVersion: number;
  data: TPayload;
  createdAt: number;
  updatedAt: number;
}

export interface AssetRecord {
  id: string;
  blob: Blob;
  mimeType: string;
  byteSize: number;
  contentHash: string;
  width: number;
  height: number;
  createdAt: number;
}

export interface CameraState {
  x: number;
  y: number;
  z: number;
}

export interface Workspace {
  id: string;
  name: string;
  isDemo?: boolean;
  camera: CameraState;
  /** Strictly increasing revision counter incremented atomically on every committed patch (INV-002). */
  revision?: number;
  createdAt: number;
  updatedAt: number;
}

export interface SnapGuide {
  axis: 'x' | 'y';
  pos: number;
  from: number;
  to: number;
}

export interface ToastNotice {
  id: string;
  message: string;
  tone: 'neutral' | 'error';
  actionLabel?: string;
  onAction?: () => void;
  persist?: boolean;
}

export interface WorldRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
