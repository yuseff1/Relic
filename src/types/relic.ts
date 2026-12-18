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

export interface VideoShotMarker {
  timeSec: number;
  label: string;
  changeScore?: number;
  isCut?: boolean;
}

export interface VideoMeta {
  durationSec: number;
  fps?: number;
  syntheticPreset?: 'bauhaus-light' | 'kinetic-grid';
  currentPreviewSec?: number;
  shotMarkers?: VideoShotMarker[];
  avgShotSec?: number;
  pacingLabel?: 'contemplative' | 'measured' | 'kinetic';
}

export type SpatialFrameTint = 'neutral' | 'warm' | 'cool' | 'sand' | 'slate';

export interface SpatialFrameMeta {
  label: string;
  tint?: SpatialFrameTint;
  padding?: number;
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

export type DetailQuality =
  | 'typography'
  | 'framing'
  | 'restraint'
  | 'palette'
  | 'spacing'
  | 'texture'
  | 'composition';

export interface DetailRegion {
  id: string;
  label: string;
  quality: DetailQuality;
  note?: string;
  /** Normalized 0..1 coordinates clamped to [0, 1] (INV-014). */
  x: number;
  y: number;
  w: number;
  h: number;
  createdAt: number;
}

export interface DirectionAttribution {
  decision: string;
  quality: DetailQuality;
  sourceReferenceId: string;
  sourceTitle: string;
  regionId?: string;
  rationale: string;
}

export type DirectionFormat =
  | 'linkedin-portrait'
  | 'linkedin-square'
  | 'brand-card'
  | 'web-hero';

export interface CreativeDirectionSpec {
  version: 1;
  status: 'draft' | 'accepted' | 'rejected';
  format: DirectionFormat;
  angle: string;
  prompt: string;
  kicker: string;
  headline: string;
  subhead: string;
  caption: string;
  typography: {
    displayFamily: 'sans' | 'serif' | 'mono';
    bodyFamily: 'sans' | 'serif' | 'mono';
    scaleRatio: number;
    tracking: number;
    headlineWeight: 400 | 500 | 600 | 700;
  };
  layout: {
    gridPreset: 'asymmetric-swiss' | 'centered-monolith' | 'split-editorial';
    paddingRatio: number;
    alignment: 'left' | 'center';
    frameStyle: 'hairline' | 'inset' | 'full-bleed';
    showGridRules: boolean;
  };
  palette: {
    background: string;
    surface: string;
    ink: string;
    muted: string;
    accent: string;
  };
  restraintScore: number;
  providerId: string;
  modelId: string;
  attributions: DirectionAttribution[];
  appliedTasteRuleIds: string[];
  generatedAt: number;
}

export interface SketchStroke {
  points: Array<[number, number]>;
  width?: number;
  opacity?: number;
}

export interface SketchShape {
  kind: 'rect' | 'circle' | 'line' | 'arrow' | 'text';
  x: number;
  y: number;
  w?: number;
  h?: number;
  x2?: number;
  y2?: number;
  text?: string;
  dashed?: boolean;
  filled?: boolean;
}

export interface SketchMeta {
  viewWidth: number;
  viewHeight: number;
  gridStyle?: 'dot' | 'blueprint' | 'clean';
  strokes: SketchStroke[];
  shapes: SketchShape[];
}

export interface LiveArtifactRevision {
  id: string;
  version: number;
  label: string;
  html: string;
  viewportWidth?: number;
  author?: string;
  createdAt: number;
}

export interface LiveArtifactMeta {
  /** Self-contained HTML/CSS/JS rendered inside a strictly sandboxed opaque-origin iframe */
  html: string;
  /** Optional safe https/http URL for external preview display */
  url?: string;
  /** Semantic role label shown in window header (e.g., "Product window", "Landing page", "Prototype") */
  windowLabel?: string;
  /** Nominal inner viewport width for responsive scaling inside the canvas window */
  viewportWidth?: number;
  /** Nominal inner viewport height */
  viewportHeight?: number;
  /** Authoring agent identifier (e.g. "claude-code", "cursor", "grok-bot") */
  agentName?: string;
  /** Currently displayed revision number (1-indexed) */
  activeVersion?: number;
  /** Bounded revision stack (oldest -> newest) so humans can flip v1 / v2 / v3 live */
  revisions?: LiveArtifactRevision[];
}

export type CadMaterialKind =
  | 'sandstone'
  | 'basalt'
  | 'concrete'
  | 'limestone'
  | 'brass'
  | 'obsidian'
  | 'clay'
  | 'glass'
  | 'timber'
  | 'terracotta'
  | 'anodized';

export type CadLightingPreset = 'arrakis' | 'clay' | 'noir' | 'wireframe' | 'section';

export type CadNumberExpr = number | string;

export interface CadParamDef {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

export interface CadPartBase {
  id: string;
  label?: string;
  material: CadMaterialKind;
  /** Optional hex override for custom material tint */
  color?: string;
  /** Bottom-center anchor in meters: [x, baseY, z] */
  pos?: [CadNumberExpr, CadNumberExpr, CadNumberExpr];
  /** Optional Y-axis rotation in degrees */
  rotY?: CadNumberExpr;
  /** Optional architectural symmetry duplication across X, Z, or both axes */
  mirror?: 'x' | 'z' | 'xz';
}

export type CadPartOp =
  | (CadPartBase & {
      op: 'box';
      size: [CadNumberExpr, CadNumberExpr, CadNumberExpr];
    })
  | (CadPartBase & {
      op: 'frustum';
      bottom: [CadNumberExpr, CadNumberExpr];
      top?: [CadNumberExpr, CadNumberExpr];
      /** Sloped wall batter angle in degrees (inward from vertical) when top is omitted */
      batterDeg?: CadNumberExpr;
      height: CadNumberExpr;
    })
  | (CadPartBase & {
      op: 'cylinder';
      radiusBottom: CadNumberExpr;
      radiusTop?: CadNumberExpr;
      height: CadNumberExpr;
      segments?: number;
    })
  | (CadPartBase & {
      op: 'prism';
      sides: number;
      radiusBottom: CadNumberExpr;
      radiusTop?: CadNumberExpr;
      height: CadNumberExpr;
    })
  | (CadPartBase & {
      op: 'arch';
      width: CadNumberExpr;
      height: CadNumberExpr;
      depth: CadNumberExpr;
      openingWidth: CadNumberExpr;
      openingHeight: CadNumberExpr;
      batterDeg?: CadNumberExpr;
    })
  | (CadPartBase & {
      op: 'steps';
      width: CadNumberExpr;
      height: CadNumberExpr;
      depth: CadNumberExpr;
      count: CadNumberExpr;
      direction?: '+z' | '-z' | '+x' | '-x';
    })
  | (CadPartBase & {
      op: 'rib-array';
      axis: 'x' | 'z';
      count: CadNumberExpr;
      span: CadNumberExpr;
      size: [CadNumberExpr, CadNumberExpr, CadNumberExpr];
      batterDeg?: CadNumberExpr;
    })
  | (CadPartBase & {
      op: 'ring-array';
      count: CadNumberExpr;
      radius: CadNumberExpr;
      size: [CadNumberExpr, CadNumberExpr, CadNumberExpr];
    })
  | (CadPartBase & {
      op: 'extrude';
      /** 2D polygon vertices [x, z] in local meters */
      profile: Array<[CadNumberExpr, CadNumberExpr]>;
      height: CadNumberExpr;
      /** Optional uniform top cap scale (default 1.0) */
      topScale?: CadNumberExpr;
    })
  | (CadPartBase & {
      op: 'revolve';
      /** 2D lathe points [radius, localY] from bottom to top */
      profile: Array<[CadNumberExpr, CadNumberExpr]>;
      segments?: number;
    })
  | (CadPartBase & {
      op: 'cutout';
      /** Pierced architectural wall / frame with real physical openings */
      width: CadNumberExpr;
      height: CadNumberExpr;
      depth: CadNumberExpr;
      cols?: CadNumberExpr;
      rows?: CadNumberExpr;
      frame?: CadNumberExpr;
      sillHeight?: CadNumberExpr;
    })
  | (CadPartBase & {
      op: 'loft';
      /** Smooth watertight architectural loft across 2+ stacked sections */
      sections: Array<{
        y: CadNumberExpr;
        rx: CadNumberExpr;
        rz: CadNumberExpr;
        rotY?: CadNumberExpr;
      }>;
      segments?: number;
    })
  | (CadPartBase & {
      op: 'sweep';
      /** 3D structural rib / arch / pipe swept along waypoints [x, y, z] */
      path: Array<[CadNumberExpr, CadNumberExpr, CadNumberExpr]>;
      radius: CadNumberExpr;
      sides?: number;
    })
  | (CadPartBase & {
      op: 'dome';
      /** Vaulted architectural hemisphere / cupola with optional crown oculus */
      radius: CadNumberExpr;
      height?: CadNumberExpr;
      oculusRadius?: CadNumberExpr;
      segments?: number;
      rings?: number;
    });

export type CadPresetId =
  | 'arrakis-citadel'
  | 'cliff-house'
  | 'desert-observatory'
  | 'monolith-speaker';

export interface CadRevisionDiff {
  fromVersion: number;
  toVersion: number;
  addedPartIds: string[];
  modifiedPartIds: string[];
  removedPartIds: string[];
  paramDeltas: Array<{ id: string; label: string; before: number; after: number; unit?: string }>;
  summary: string;
}

export interface CadTelemetry {
  bounds: { width: number; height: number; depth: number };
  partCount: number;
  triangleCount: number;
  estimatedVolume: number;
  watertight: boolean;
  partIds: string[];
}

export interface CadArtifactRevision {
  id: string;
  version: number;
  label: string;
  params: CadParamDef[];
  parts: CadPartOp[];
  lightingPreset?: CadLightingPreset;
  author?: string;
  createdAt: number;
}

export interface CadArtifactMeta {
  /** Optional starter preset identifier */
  presetId?: CadPresetId;
  /** Semantic window badge label (e.g., "3D CAD", "Monolith Study") */
  windowLabel?: string;
  /** Architectural style or design intent summary */
  summary?: string;
  /** Parametric controls rendered as human-friendly sliders */
  params: CadParamDef[];
  /** Declarative solid-modeling operations compiled into watertight 3D meshes */
  parts: CadPartOp[];
  /** Active studio lighting & display mode */
  lightingPreset?: CadLightingPreset;
  /** Normalized section cut elevation (0.1..1.0) when lightingPreset === 'section' */
  sectionRatio?: number;
  /** Active section slice axis when lightingPreset === 'section' */
  sectionAxis?: 'y' | 'x' | 'z';
  /** Authoring agent identifier */
  agentName?: string;
  /** Active revision number (1-indexed) */
  activeVersion?: number;
  /** Bounded revision stack (v1 -> v2 -> v3) */
  revisions?: CadArtifactRevision[];
  /** Cached deterministic geometry telemetry */
  telemetry?: CadTelemetry;
}

export interface CanvasCommentSurface3D {
  partId: string;
  point: [number, number, number];
  normal: [number, number, number];
}

export interface CanvasComment {
  id: string;
  workspaceId: string;
  folderId?: string;
  itemId: string;
  /** Normalized x anchor inside the target item (0..1) */
  rx: number;
  /** Normalized y anchor inside the target item (0..1) */
  ry: number;
  /** Optional 3D raycast surface coordinate & semantic part ID when pinned on a 3D CAD window */
  surface3d?: CanvasCommentSurface3D;
  /** Sequential visible pin number (#1, #2, #3...) */
  number: number;
  body: string;
  author: string;
  status: 'open' | 'resolved';
  resolutionNote?: string;
  createdAt: number;
  resolvedAt?: number;
}

export interface CanvasConnection {
  id: string;
  workspaceId: string;
  folderId?: string;
  sourceId: string;
  targetId: string;
  label?: string;
  style?: 'solid' | 'dashed';
  arrow?: 'end' | 'both' | 'none';
  createdBy?: string;
  createdAt: number;
}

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
  /** User-marked detail regions/crops identifying which visual qualities matter on this reference. */
  detailRegions?: DetailRegion[];
  /** Structured editable Creative Direction spec (when capabilityType === 'content-draft'). */
  creativeDirection?: CreativeDirectionSpec;
  /** Vector sketch/wireframe strokes & primitives drawn by agents or users. */
  sketch?: SketchMeta;
  /** Sandboxed live interactive website / product window created by agents. */
  liveArtifact?: LiveArtifactMeta;
  /** Parametric 3D CAD studio window compiled into watertight interactive geometry. */
  cadArtifact?: CadArtifactMeta;
  /** Spatial frame / section zone grouping cards inside its bounds. */
  frame?: SpatialFrameMeta;
  /** Locally extracted dominant hex swatches (#RRGGBB) for visual taste & similarity matching. */
  paletteHexes?: string[];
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
