export type ReferenceKind =
  | 'image'
  | 'video'
  | 'website'
  | 'article'
  | 'typography'
  | 'note';

export type ArchiveStatus =
  | 'archived-local'
  | 'canonical-link'
  | 'demo-fixture';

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

export interface ReferenceItem {
  id: string;
  workspaceId: string;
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
  /** Static bundled asset URL for Demo Studio fixtures (never mutates user storage). */
  fixtureSrc?: string;
  /** Extracted video frame provenance link */
  sourceVideoId?: string;
  sourceTimestampSec?: number;
  provenance: Provenance;
  typography?: TypographyMeta;
  article?: ArticleMeta;
  video?: VideoMeta;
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
