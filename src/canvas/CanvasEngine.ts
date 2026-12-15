import type { CameraState, ReferenceItem, SnapGuide, WorldRect } from '../types/relic';
import {
  DEFAULT_CAMERA,
  computeFitCamera,
  screenToWorld,
  stepCamera,
  worldToScreen,
  zoomAtPoint,
} from '../core/camera';
import { SpatialIndex, computeSnapGuides } from '../core/spatialIndex';
import { renderSyntheticVideoFrame } from '../core/videoSynthesizer';
import { formatTimecode } from '../core/capture';
import {
  notifyGlassBackdropChanged,
  registerGlassBackdropCanvas,
} from '../components/liquid-glass/backdrop-bridge';
import { capabilityRegistry } from '../core/capabilities';
import {
  DEFAULT_BITMAP_BUDGET_BYTES,
  FULL_RES_THRESHOLD_PX,
  MIPMAP_MD_MAX_DIM,
  MIPMAP_SM_MAX_DIM,
  ThumbnailLruCache,
  isDecodableImageMime,
  selectMipmapSource,
  type DecodedBitmapEntry,
} from './ThumbnailCache';

export interface CanvasEngineCallbacks {
  drawRelations?: (g: CanvasRenderingContext2D, cam: CameraState, width: number, height: number) => void;
  onSelect: (ids: string[]) => void;
  onInspect: (id: string) => void;
  onOpenFolder?: (folderId: string) => void;
  onMoveCommit: (moves: Map<string, { x: number; y: number }>) => Promise<boolean>;
  onCameraChange: (cam: CameraState, settled: boolean) => void;
  onSelectionScreenRect: (rect: { x: number; y: number; width: number; height: number } | null) => void;
  onHoverChange?: (id: string | null) => void;
  onInteractionChange?: (kind: 'pan' | 'zoom' | 'drag' | null) => void;
}

const MAX_CONCURRENT_DECODES = 8;
const BACKDROP_THROTTLE_MS = 66; // ~15Hz while moving (UI-06)
const BACKDROP_SETTLE_MS = 110;

const PALETTE = {
  bg: '#101010',
  placeholder: '#151515',
  surfaceArticle: '#151515',
  surfaceType: '#171717',
  surfaceNote: '#191919',
  surfaceWeb: '#151515',
  textPrimary: '#F2F2F2',
  textSecondary: '#A8A8A8',
  textMuted: '#8C8C8C',
  accent: '#F2F2F2',
  imageOutline: 'rgba(255, 255, 255, 0.10)',
  hoverOutline: 'rgba(255, 255, 255, 0.38)',
  darkUnderlay: 'rgba(16, 16, 16, 0.94)',
  shadowColor: 'rgba(0, 0, 0, 0.58)',
};

export class CanvasEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly callbacks: CanvasEngineCallbacks;
  private readonly spatial = new SpatialIndex();

  private items: ReferenceItem[] = [];
  private itemById = new Map<string, ReferenceItem>();
  private selectedIds = new Set<string>();
  private matchedIds: Set<string> | null = null; // null = no active search filter
  private itemAlpha = new Map<string, number>();
  private activeAnimations = new Set<string>();

  private cam: CameraState = { ...DEFAULT_CAMERA };
  private aim: CameraState | null = null;
  private vw = 1;
  private vh = 1;
  private dpr = 1;
  private reducedMotion = false;

  private rafId = 0;
  private lastTime = 0;
  private lastReportedZoom = -1;
  private lastBackdropNotifyMs = 0;
  private backdropSettleTimer: number | null = null;
  private lastOccupiedRects: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];

  // Asset resolution & byte-budgeted mipmap cache (INV-011)
  private assetUrlCache = new Map<string, string>();
  private bitmapCache = new ThumbnailLruCache(DEFAULT_BITMAP_BUDGET_BYTES);
  private visibleMediaKeys = new Set<string>();
  private decodeQueue: Array<{ key: string; url: string; wantsFull: boolean }> = [];
  private decodingInFlight = new Set<string>();
  private activeDecodeCount = 0;
  private resolveAssetBlob?: (assetId: string) => Promise<Blob | null>;
  private pendingAssetFetches = new Set<string>();

  // Offscreen synthetic video preview canvases (reused per video id to avoid per-frame allocations)
  private syntheticPreviewCache = new Map<string, { canvas: HTMLCanvasElement; sec: number }>();

  // Pre-baked 9-slice soft shadow bitmap (zero per-frame shadowBlur)
  private shadowImg: HTMLCanvasElement | null = null;
  private readonly shadowBleed = 20;

  // Pointer & gesture state
  private hoverId: string | null = null;
  private hoverScrubSec: number | null = null;
  private spacePressed = false;
  private activePointers = new Map<number, [number, number]>();
  private pinchStart: { dist: number; z: number } | null = null;

  private pointerDown: {
    pointerId: number;
    sx: number;
    sy: number;
    wx: number;
    wy: number;
    camStart: CameraState;
    hitItem: ReferenceItem | null;
    shiftKey: boolean;
    button: number;
    time: number;
  } | null = null;

  private mode: 'idle' | 'pan' | 'drag' | 'marquee' = 'idle';
  private dragStartPositions = new Map<string, { x: number; y: number }>();
  private dragCurrentPositions = new Map<string, { x: number; y: number }>();
  private snapGuides: SnapGuide[] = [];
  private marqueeRect: { x0: number; y0: number; x1: number; y1: number } | null = null;

  private lastClick: { id: string; time: number } | null = null;
  private resizeObserver: ResizeObserver;
  private reducedMotionQuery: MediaQueryList;
  private destroyed = false;

  constructor(
    canvas: HTMLCanvasElement,
    callbacks: CanvasEngineCallbacks,
    resolveAssetBlob?: (assetId: string) => Promise<Blob | null>,
  ) {
    this.canvas = canvas;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) {
      throw new Error('2D canvas rendering context is unavailable.');
    }
    this.ctx = context;
    this.callbacks = callbacks;
    this.resolveAssetBlob = resolveAssetBlob;

    this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reducedMotion = this.reducedMotionQuery.matches;
    this.reducedMotionQuery.addEventListener('change', this.handleMotionChange);

    this.resizeObserver = new ResizeObserver(this.handleResize);
    this.resizeObserver.observe(canvas);
    this.handleResize();
    registerGlassBackdropCanvas(canvas);

    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('pointercancel', this.handlePointerUp);
    canvas.addEventListener('pointerleave', this.handlePointerLeave);
    canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    this.markDirty();
  }

  destroy(): void {
    this.destroyed = true;
    registerGlassBackdropCanvas(null);
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.backdropSettleTimer !== null) {
      window.clearTimeout(this.backdropSettleTimer);
      this.backdropSettleTimer = null;
    }
    this.resizeObserver.disconnect();
    this.reducedMotionQuery.removeEventListener('change', this.handleMotionChange);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerUp);
    this.canvas.removeEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);

    for (const url of this.assetUrlCache.values()) {
      URL.revokeObjectURL(url);
    }
    this.assetUrlCache.clear();
    this.bitmapCache.clear();
  }

  // Drops remain hit-testable at the release point while storage is pending.
  // Position identity distinguishes successive drags, even to identical coordinates.
  private pendingDrops = new Map<string, { x: number; y: number }>();

  private projectDrops(): void {
    for (const [id, position] of this.pendingDrops) {
      const item = this.itemById.get(id);
      if (!item) {
        this.pendingDrops.delete(id);
        continue;
      }
      const preview = { ...item, ...position };
      this.itemById.set(id, preview);
      this.spatial.upsert(preview);
    }
  }

  private async commitDrop(moves: Map<string, { x: number; y: number }>): Promise<void> {
    for (const [id, position] of moves) this.pendingDrops.set(id, position);
    this.projectDrops();
    let saved = false;
    try {
      saved = await this.callbacks.onMoveCommit(moves);
    } finally {
      for (const [id, position] of moves) {
        if (this.pendingDrops.get(id) === position) this.pendingDrops.delete(id);
      }
      // On success the projected coordinates stay in place until React publishes
      // the saved items. On failure restore committed items plus any newer drops.
      if (!saved && !this.destroyed) this.setItems(this.items);
    }
  }

  setItems(items: ReferenceItem[]): void {
    this.items = items;
    this.itemById.clear();
    for (let i = 0; i < items.length; i++) {
      const id = items[i].id;
      this.itemById.set(id, items[i]);
      if (!this.itemAlpha.has(id)) {
        const targetA = !this.matchedIds || this.matchedIds.has(id) ? 1 : 0.14;
        this.itemAlpha.set(id, targetA);
      }
    }
    if (this.itemAlpha.size > items.length) {
      for (const id of [...this.itemAlpha.keys()]) {
        if (!this.itemById.has(id)) {
          this.itemAlpha.delete(id);
          this.activeAnimations.delete(id);
        }
      }
    }
    // Incremental O(K log N) R-tree sync (INV-011)
    this.spatial.sync(items);
    this.projectDrops();
    this.emitSelectionBounds();
    this.markDirty();
  }

  setSelectedIds(ids: readonly string[]): void {
    this.selectedIds = new Set(ids);
    this.emitSelectionBounds();
    this.markDirty();
  }

  setSearchMatchIds(ids: Set<string> | null): void {
    this.matchedIds = ids;
    this.activeAnimations.clear();

    if (this.reducedMotion || this.items.length > 800) {
      // Instant update for reduced motion or huge boards; animate only visible items when large
      this.itemAlpha.clear();
      if (!this.reducedMotion && this.items.length > 800) {
        const visible = this.getVisibleItems(80);
        for (let i = 0; i < visible.length; i++) {
          const it = visible[i];
          const targetA = !ids || ids.has(it.id) ? 1 : 0.14;
          const prevA = targetA === 1 ? 0.14 : 1;
          this.itemAlpha.set(it.id, prevA);
          this.activeAnimations.add(it.id);
        }
      }
    } else {
      for (let i = 0; i < this.items.length; i++) {
        const id = this.items[i].id;
        const targetA = !ids || ids.has(id) ? 1 : 0.14;
        const currentA = this.itemAlpha.get(id) ?? 1;
        if (Math.abs(targetA - currentA) > 0.005) {
          this.activeAnimations.add(id);
        } else {
          this.itemAlpha.set(id, targetA);
        }
      }
    }

    this.markDirty();
  }

  setCamera(cam: CameraState, animate = false): void {
    if (animate && !this.reducedMotion) {
      this.aim = { ...cam };
    } else {
      this.aim = null;
      this.cam = { ...cam };
      this.callbacks.onCameraChange({ ...this.cam }, true);
    }
    this.emitSelectionBounds();
    this.markDirty();
  }

  getCamera(): CameraState {
    return { ...this.cam };
  }

  getViewportCenterWorld(): { x: number; y: number } {
    return { x: this.cam.x, y: this.cam.y };
  }

  screenPointToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    const [wx, wy] = screenToWorld(clientX - r.left, clientY - r.top, this.cam, this.vw, this.vh);
    return { x: wx, y: wy };
  }

  zoomBy(factor: number, animate = false): void {
    const target = zoomAtPoint(
      this.aim ?? this.cam,
      this.vw / 2,
      this.vh / 2,
      this.vw,
      this.vh,
      factor,
    );
    this.setCamera(target, animate);
  }

  fitItems(subset?: readonly ReferenceItem[], inspectorWidth = 0, animate = true): void {
    const targetList = subset && subset.length > 0 ? subset : this.items;
    const fit = computeFitCamera(targetList, this.vw, this.vh, inspectorWidth);
    this.setCamera(fit, animate);
  }

  cancelActiveDrag(): boolean {
    if (this.mode !== 'drag') return false;
    this.dragCurrentPositions.clear();
    this.dragStartPositions.clear();
    this.snapGuides = [];
    this.mode = 'idle';
    this.pointerDown = null;
    this.canvas.style.cursor = 'grab';
    this.emitSelectionBounds();
    this.markDirty();
    return true;
  }

  private handleMotionChange = (e: MediaQueryListEvent) => {
    this.reducedMotion = e.matches;
  };

  private handleResize = () => {
    const rect = this.canvas.getBoundingClientRect();
    const prevVw = this.vw;
    const prevVh = this.vh;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.vw = Math.max(1, rect.width);
    this.vh = Math.max(1, rect.height);
    this.canvas.width = Math.round(this.vw * this.dpr);
    this.canvas.height = Math.round(this.vh * this.dpr);

    // UI-07: If viewport shrank significantly (e.g. 200% zoom) and all items fell off-screen, re-fit cleanly
    const shrank = prevVw > 1 && prevVh > 1 && (this.vw < prevVw * 0.85 || this.vh < prevVh * 0.85);
    if (shrank && this.items.length > 0 && this.getVisibleItems(0).length === 0) {
      this.aim = null;
      this.cam = computeFitCamera(this.items, this.vw, this.vh, 0);
      this.callbacks.onCameraChange({ ...this.cam }, true);
    }

    this.emitSelectionBounds();
    this.markDirty();
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Space' && !isEditableTarget(e.target)) {
      this.spacePressed = true;
      if (this.mode === 'idle') this.canvas.style.cursor = 'grab';
    }
    if (e.key === 'Escape' && this.mode === 'drag') {
      e.preventDefault();
      this.cancelActiveDrag();
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'Space') {
      this.spacePressed = false;
      this.updateIdleCursor();
    }
  };

  private localCoords(e: PointerEvent | WheelEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private handlePointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    this.canvas.setPointerCapture(e.pointerId);
    const [sx, sy] = this.localCoords(e);
    this.activePointers.set(e.pointerId, [sx, sy]);

    if (this.activePointers.size === 2) {
      const [a, b] = [...this.activePointers.values()];
      this.pinchStart = {
        dist: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])),
        z: this.cam.z,
      };
      this.pointerDown = null;
      this.mode = 'idle';
      return;
    }

    const [wx, wy] = screenToWorld(sx, sy, this.cam, this.vw, this.vh);
    const hitItem = this.spacePressed || e.button === 1 ? null : this.spatial.queryPoint(wx, wy, 4 / this.cam.z);

    this.aim = null; // Immediately interrupt any camera animation on direct touch
    this.pointerDown = {
      pointerId: e.pointerId,
      sx,
      sy,
      wx,
      wy,
      camStart: { ...this.cam },
      hitItem,
      shiftKey: e.shiftKey,
      button: e.button,
      time: performance.now(),
    };

    // Immediate selection feedback on pointer-down (Apple Design §1: kill latency)
    if (hitItem && !this.spacePressed && e.button === 0) {
      if (e.shiftKey) {
        const next = new Set(this.selectedIds);
        if (next.has(hitItem.id)) next.delete(hitItem.id);
        else next.add(hitItem.id);
        this.selectedIds = next;
        this.callbacks.onSelect([...next]);
      } else if (!this.selectedIds.has(hitItem.id)) {
        this.selectedIds = new Set([hitItem.id]);
        this.callbacks.onSelect([hitItem.id]);
      }
      this.emitSelectionBounds();
      this.markDirty();
    }
  };

  private handlePointerMove = (e: PointerEvent) => {
    const [sx, sy] = this.localCoords(e);
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, [sx, sy]);
    }

    if (this.pinchStart && this.activePointers.size === 2) {
      const [a, b] = [...this.activePointers.values()];
      const dist = Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]));
      const targetZ = this.pinchStart.z * (dist / this.pinchStart.dist);
      const midX = (a[0] + b[0]) / 2;
      const midY = (a[1] + b[1]) / 2;
      this.cam = zoomAtPoint(this.cam, midX, midY, this.vw, this.vh, targetZ / this.cam.z);
      this.callbacks.onCameraChange({ ...this.cam }, false);
      this.emitSelectionBounds();
      this.markDirty();
      return;
    }

    if (this.pointerDown && this.pointerDown.pointerId === e.pointerId) {
      const distPx = Math.hypot(sx - this.pointerDown.sx, sy - this.pointerDown.sy);

      if (this.mode === 'idle' && distPx > 4) {
        if (!this.callbacks.drawRelations && this.pointerDown.hitItem && !this.spacePressed && this.pointerDown.button === 0) {
          this.mode = 'drag';
          this.callbacks.onInteractionChange?.('drag');
          this.dragStartPositions.clear();
          this.dragCurrentPositions.clear();
          for (const id of this.selectedIds) {
            const it = this.itemById.get(id);
            if (it) {
              this.dragStartPositions.set(id, { x: it.x, y: it.y });
              this.dragCurrentPositions.set(id, { x: it.x, y: it.y });
            }
          }
          this.canvas.style.cursor = 'grabbing';
        } else if (this.pointerDown.shiftKey && !this.spacePressed && this.pointerDown.button === 0) {
          this.mode = 'marquee';
          this.marqueeRect = { x0: this.pointerDown.sx, y0: this.pointerDown.sy, x1: sx, y1: sy };
          this.canvas.style.cursor = 'crosshair';
        } else {
          this.mode = 'pan';
          this.callbacks.onInteractionChange?.('pan');
          this.canvas.style.cursor = 'grabbing';
        }
      }

      if (this.mode === 'pan') {
        this.cam.x = this.pointerDown.camStart.x - (sx - this.pointerDown.sx) / this.cam.z;
        this.cam.y = this.pointerDown.camStart.y - (sy - this.pointerDown.sy) / this.cam.z;
        this.callbacks.onCameraChange({ ...this.cam }, false);
        this.emitSelectionBounds();
        this.markDirty();
        return;
      }

      if (this.mode === 'drag') {
        const [wx, wy] = screenToWorld(sx, sy, this.cam, this.vw, this.vh);
        let dx = wx - this.pointerDown.wx;
        let dy = wy - this.pointerDown.wy;

        // Compute group bounds for snap guides (disable snapping while holding Alt)
        if (!e.altKey) {
          const groupRect = this.getDragBounds(dx, dy);
          if (groupRect) {
            const visible = this.getVisibleItems(120);
            const snap = computeSnapGuides(groupRect, this.selectedIds, visible, 8 / this.cam.z);
            dx += snap.dx;
            dy += snap.dy;
            this.snapGuides = snap.guides;
          }
        } else {
          this.snapGuides = [];
        }

        for (const [id, start] of this.dragStartPositions) {
          this.dragCurrentPositions.set(id, {
            x: Math.round(start.x + dx),
            y: Math.round(start.y + dy),
          });
        }
        this.emitSelectionBounds();
        this.markDirty();
        return;
      }

      if (this.mode === 'marquee' && this.marqueeRect) {
        this.marqueeRect.x1 = sx;
        this.marqueeRect.y1 = sy;
        const [wx0, wy0] = screenToWorld(
          Math.min(this.marqueeRect.x0, this.marqueeRect.x1),
          Math.min(this.marqueeRect.y0, this.marqueeRect.y1),
          this.cam,
          this.vw,
          this.vh,
        );
        const [wx1, wy1] = screenToWorld(
          Math.max(this.marqueeRect.x0, this.marqueeRect.x1),
          Math.max(this.marqueeRect.y0, this.marqueeRect.y1),
          this.cam,
          this.vw,
          this.vh,
        );
        const hits = this.spatial.queryRect(wx0, wy0, wx1, wy1);
        this.selectedIds = new Set(hits.map((h) => h.id));
        this.callbacks.onSelect([...this.selectedIds]);
        this.markDirty();
        return;
      }
      return;
    }

    // Idle hover hit-test + video hover-scrub
    const [wx, wy] = screenToWorld(sx, sy, this.cam, this.vw, this.vh);
    const hit = this.spatial.queryPoint(wx, wy, 2 / this.cam.z);
    const nextHoverId = hit?.id ?? null;

    let scrubChanged = false;
    if (hit && hit.kind === 'video' && hit.video) {
      const ratio = Math.max(0, Math.min(1, (wx - hit.x) / Math.max(1, hit.width)));
      const nextSec = ratio * hit.video.durationSec;
      if (this.hoverScrubSec === null || Math.abs(this.hoverScrubSec - nextSec) > 0.04) {
        this.hoverScrubSec = nextSec;
        scrubChanged = true;
      }
    } else if (this.hoverScrubSec !== null) {
      this.hoverScrubSec = null;
      scrubChanged = true;
    }

    if (nextHoverId !== this.hoverId || scrubChanged) {
      this.hoverId = nextHoverId;
      this.callbacks.onHoverChange?.(nextHoverId);
      this.updateIdleCursor();
      this.markDirty();
    }
  };

  private handlePointerUp = (e: PointerEvent) => {
    this.activePointers.delete(e.pointerId);
    if (this.pinchStart) {
      if (this.activePointers.size < 2) {
        this.pinchStart = null;
        this.callbacks.onCameraChange({ ...this.cam }, true);
      }
      this.pointerDown = null;
      return;
    }

    if (!this.pointerDown || this.pointerDown.pointerId !== e.pointerId) return;

    const down = this.pointerDown;
    const endedMode = this.mode;
    this.pointerDown = null;
    this.mode = 'idle';
    this.snapGuides = [];
    this.marqueeRect = null;
    this.updateIdleCursor();

    if (endedMode === 'drag') {
      this.callbacks.onInteractionChange?.(null);
      const moves = new Map<string, { x: number; y: number }>();
      let changed = false;
      for (const [id, pos] of this.dragCurrentPositions) {
        const start = this.dragStartPositions.get(id);
        if (start && (start.x !== pos.x || start.y !== pos.y)) {
          changed = true;
        }
        moves.set(id, { ...pos });
      }
      this.dragCurrentPositions.clear();
      this.dragStartPositions.clear();
      if (changed) {
        void this.commitDrop(moves);
      }
      this.emitSelectionBounds();
      this.markDirty();
      return;
    }

    if (endedMode === 'pan') {
      this.callbacks.onInteractionChange?.(null);
      this.callbacks.onCameraChange({ ...this.cam }, true);
      this.emitSelectionBounds();
      this.markDirty();
      return;
    }

    if (endedMode === 'marquee') {
      this.emitSelectionBounds();
      this.markDirty();
      return;
    }

    if (this.callbacks.drawRelations && down.hitItem) {
      this.callbacks.onInspect(down.hitItem.id);
      return;
    }
    // Pure click (no drag)
    if (down.hitItem) {
      const now = performance.now();
      if (this.lastClick && this.lastClick.id === down.hitItem.id && now - this.lastClick.time < 340) {
        this.lastClick = null;
        if (down.hitItem.kind === 'folder' && down.hitItem.folderPortal?.targetFolderId && this.callbacks.onOpenFolder) {
          this.callbacks.onOpenFolder(down.hitItem.folderPortal.targetFolderId);
        } else {
          this.callbacks.onInspect(down.hitItem.id);
        }
      } else {
        this.lastClick = { id: down.hitItem.id, time: now };
      }
    } else if (!down.shiftKey) {
      // Clicked empty canvas -> deselect
      if (this.selectedIds.size > 0) {
        this.selectedIds.clear();
        this.callbacks.onSelect([]);
        this.emitSelectionBounds();
        this.markDirty();
      }
    }
  };

  private handlePointerLeave = () => {
    if (this.mode === 'idle' && (this.hoverId !== null || this.hoverScrubSec !== null)) {
      this.hoverId = null;
      this.hoverScrubSec = null;
      this.callbacks.onHoverChange?.(null);
      this.markDirty();
    }
  };

  private handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.aim = null;
    const [sx, sy] = this.localCoords(e);

    // Pinch-to-zoom on trackpads fires ctrlKey=true wheel events; mouse wheel with Ctrl/Meta also zooms.
    // Standard mouse wheel (vertical only, large discrete delta) zooms smoothly under cursor;
    // two-finger trackpad scroll pans naturally!
    const isPinch = e.ctrlKey || e.metaKey;
    const looksLikeMouseWheel = !isPinch && e.deltaX === 0 && Math.abs(e.deltaY) >= 40 && e.deltaMode === 0;

    if (isPinch || looksLikeMouseWheel) {
      const sensitivity = isPinch ? 0.01 : 0.0022;
      const factor = Math.exp(-e.deltaY * sensitivity);
      this.cam = zoomAtPoint(this.cam, sx, sy, this.vw, this.vh, factor);
    } else {
      this.cam.x += e.deltaX / this.cam.z;
      this.cam.y += e.deltaY / this.cam.z;
    }

    this.callbacks.onCameraChange({ ...this.cam }, false);
    this.emitSelectionBounds();
    this.markDirty();
  };

  private updateIdleCursor(): void {
    if (this.spacePressed) {
      this.canvas.style.cursor = 'grab';
    } else if (this.hoverId) {
      this.canvas.style.cursor = 'pointer';
    } else {
      this.canvas.style.cursor = 'grab';
    }
  }

  private getEffectivePosition(item: ReferenceItem): { x: number; y: number } {
    const live = this.dragCurrentPositions.get(item.id);
    return live ?? { x: item.x, y: item.y };
  }

  private getDragBounds(dx: number, dy: number): WorldRect | null {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [id, start] of this.dragStartPositions) {
      const it = this.itemById.get(id);
      if (!it) continue;
      const x = start.x + dx;
      const y = start.y + dy;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x + it.width > maxX) maxX = x + it.width;
      if (y + it.height > maxY) maxY = y + it.height;
    }
    if (!Number.isFinite(minX)) return null;
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  private emitSelectionBounds(): void {
    if (this.selectedIds.size === 0 || this.mode === 'drag' || this.mode === 'marquee') {
      this.callbacks.onSelectionScreenRect(null);
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const id of this.selectedIds) {
      const it = this.itemById.get(id);
      if (!it) continue;
      const pos = this.getEffectivePosition(it);
      if (pos.x < minX) minX = pos.x;
      if (pos.y < minY) minY = pos.y;
      if (pos.x + it.width > maxX) maxX = pos.x + it.width;
      if (pos.y + it.height > maxY) maxY = pos.y + it.height;
    }
    if (!Number.isFinite(minX)) {
      this.callbacks.onSelectionScreenRect(null);
      return;
    }
    const [sx0, sy0] = worldToScreen(minX, minY, this.cam, this.vw, this.vh);
    const [sx1, sy1] = worldToScreen(maxX, maxY, this.cam, this.vw, this.vh);
    this.callbacks.onSelectionScreenRect({
      x: sx0,
      y: sy0,
      width: sx1 - sx0,
      height: sy1 - sy0,
    });
  }

  private markDirty(): void {
    if (!this.rafId && !this.destroyed) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (now: number) => {
    this.rafId = 0;
    if (this.destroyed) return;
    const dt = this.lastTime ? Math.min(0.05, (now - this.lastTime) / 1000) : 0.016;
    this.lastTime = now;

    let busy = false;

    if (this.aim) {
      const moving = stepCamera(this.cam, this.aim, dt, this.reducedMotion);
      if (moving) {
        busy = true;
        this.callbacks.onCameraChange({ ...this.cam }, false);
      } else {
        this.aim = null;
        this.callbacks.onCameraChange({ ...this.cam }, true);
      }
      this.emitSelectionBounds();
    }

    // O(activeAnimations) search-filter crossfade (INV-011: zero O(N) loop when idle)
    if (this.activeAnimations.size > 0) {
      const fadeSpeed = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 14);
      for (const id of [...this.activeAnimations]) {
        if (!this.itemById.has(id)) {
          this.activeAnimations.delete(id);
          continue;
        }
        const targetA = !this.matchedIds || this.matchedIds.has(id) ? 1 : 0.14;
        const currentA = this.itemAlpha.get(id) ?? 1;
        if (Math.abs(targetA - currentA) > 0.005) {
          const nextA = currentA + (targetA - currentA) * fadeSpeed;
          this.itemAlpha.set(id, nextA);
          busy = true;
        } else {
          this.itemAlpha.set(id, targetA);
          this.activeAnimations.delete(id);
        }
      }
    }

    this.draw();

    const zoomPct = Math.round(this.cam.z * 100);
    if (zoomPct !== this.lastReportedZoom) {
      this.lastReportedZoom = zoomPct;
      this.callbacks.onCameraChange({ ...this.cam }, !busy);
    }

    if (busy) this.markDirty();
  };

  private getVisibleItems(screenMargin = 60): ReferenceItem[] {
    const [wx0, wy0] = screenToWorld(-screenMargin, -screenMargin, this.cam, this.vw, this.vh);
    const [wx1, wy1] = screenToWorld(
      this.vw + screenMargin,
      this.vh + screenMargin,
      this.cam,
      this.vw,
      this.vh,
    );
    return this.spatial.queryViewport(wx0, wy0, wx1, wy1);
  }

  private ensureShadowBitmap(): HTMLCanvasElement {
    if (this.shadowImg) return this.shadowImg;
    const sb = this.shadowBleed;
    const c = document.createElement('canvas');
    c.width = sb * 6;
    c.height = sb * 6;
    const s = c.getContext('2d');
    if (s) {
      s.shadowColor = PALETTE.shadowColor;
      s.shadowBlur = sb * 0.85;
      s.shadowOffsetX = sb * 6;
      s.fillStyle = '#000';
      s.fillRect(sb - sb * 6, sb, sb * 4, sb * 4);
    }
    this.shadowImg = c;
    return c;
  }

  private drawNineSliceShadow(x: number, y: number, w: number, h: number, alpha = 1): void {
    const g = this.ctx;
    const img = this.ensureShadowBitmap();
    const sb = this.shadowBleed;
    const rx = x - sb;
    const ry = y - sb + 8;
    const rw = w + sb * 2;
    const rh = h + sb * 2;
    const e = sb * 2;
    g.save();
    g.globalAlpha = alpha;
    if (rw < e * 2 || rh < e * 2) {
      g.drawImage(img, rx, ry, rw, rh);
    } else {
      const xs = [0, e, sb * 4, sb * 6];
      const dx = [rx, rx + e, rx + rw - e, rx + rw];
      const dy = [ry, ry + e, ry + rh - e, ry + rh];
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          g.drawImage(
            img,
            xs[i],
            xs[j],
            xs[i + 1] - xs[i],
            xs[j + 1] - xs[j],
            dx[i],
            dy[j],
            dx[i + 1] - dx[i],
            dy[j + 1] - dy[j],
          );
        }
      }
    }
    g.restore();
  }

  /**
   * INV-009: Video items NEVER pass their video `assetId` to image decoders; only `posterAssetId` or `thumbAssetId`.
   */
  private getPreviewAssetId(item: ReferenceItem): string | null {
    if (item.kind === 'video') {
      return item.posterAssetId ?? item.thumbAssetId ?? null;
    }
    return item.assetId ?? item.thumbAssetId ?? null;
  }

  private getMediaKey(item: ReferenceItem): string | null {
    if (item.fixtureSrc) return `fixture:${item.fixtureSrc}`;
    const previewAssetId = this.getPreviewAssetId(item);
    if (previewAssetId) return `asset:${previewAssetId}`;
    return null;
  }

  private resolveBitmap(item: ReferenceItem, screenWidthPx: number): DecodedBitmapEntry | null {
    const key = this.getMediaKey(item);
    if (!key) return null;

    const wantsFull = screenWidthPx > FULL_RES_THRESHOLD_PX;
    const cached = this.bitmapCache.get(key);
    if (cached) {
      // Lazy full-res upgrade only when zoomed past 480px screen width
      if (wantsFull && !cached.full && !cached.failed) {
        const url = item.fixtureSrc ?? (this.getPreviewAssetId(item) ? this.assetUrlCache.get(this.getPreviewAssetId(item)!) : undefined);
        if (url) {
          this.enqueueDecode(key, url, true);
        }
      }
      return cached;
    }

    if (item.fixtureSrc) {
      this.enqueueDecode(key, item.fixtureSrc, wantsFull);
      return null;
    }

    const previewAssetId = this.getPreviewAssetId(item);
    if (previewAssetId) {
      const existingUrl = this.assetUrlCache.get(previewAssetId);
      if (existingUrl) {
        this.enqueueDecode(key, existingUrl, wantsFull);
      } else if (this.resolveAssetBlob && !this.pendingAssetFetches.has(previewAssetId)) {
        const aid = previewAssetId;
        this.pendingAssetFetches.add(aid);
        this.resolveAssetBlob(aid)
          .then((blob) => {
            this.pendingAssetFetches.delete(aid);
            if (!blob || this.destroyed) return;
            // INV-009: Guard against passing non-image blobs (e.g. video/mp4) into <img>/createImageBitmap
            if (!isDecodableImageMime(blob.type)) return;
            const url = URL.createObjectURL(blob);
            this.assetUrlCache.set(aid, url);
            this.enqueueDecode(key, url, wantsFull);
          })
          .catch(() => {
            this.pendingAssetFetches.delete(aid);
          });
      }
    }

    return null;
  }

  private enqueueDecode(key: string, url: string, wantsFull: boolean): void {
    const existing = this.bitmapCache.get(key);
    if (existing && (!wantsFull || existing.full || existing.failed)) return;
    if (this.decodingInFlight.has(key)) return;
    this.decodingInFlight.add(key);
    this.decodeQueue.push({ key, url, wantsFull });
    this.pumpDecodeQueue();
  }

  private pumpDecodeQueue(): void {
    while (this.activeDecodeCount < MAX_CONCURRENT_DECODES && this.decodeQueue.length > 0) {
      const job = this.decodeQueue.shift()!;
      this.activeDecodeCount++;
      const img = new Image();
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.onload = async () => {
        if (this.destroyed) return;
        const nw = img.naturalWidth || 1;
        const nh = img.naturalHeight || 1;
        const prev = this.bitmapCache.get(job.key);

        let sm = prev?.sm;
        let md = prev?.md;
        let full = prev?.full;

        try {
          if (typeof createImageBitmap === 'function') {
            if (!sm && Math.max(nw, nh) > MIPMAP_SM_MAX_DIM) {
              const scale = MIPMAP_SM_MAX_DIM / Math.max(nw, nh);
              sm = await createImageBitmap(img, {
                resizeWidth: Math.max(1, Math.round(nw * scale)),
                resizeHeight: Math.max(1, Math.round(nh * scale)),
                resizeQuality: 'high',
              });
            }
            if (!md) {
              const maxDim = Math.max(nw, nh);
              if (maxDim > MIPMAP_MD_MAX_DIM) {
                const scale = MIPMAP_MD_MAX_DIM / maxDim;
                md = await createImageBitmap(img, {
                  resizeWidth: Math.max(1, Math.round(nw * scale)),
                  resizeHeight: Math.max(1, Math.round(nh * scale)),
                  resizeQuality: 'high',
                });
              } else {
                md = await createImageBitmap(img);
              }
            }
            // INV-011: Only decode full-resolution bitmap when zoomed past 480px screen width
            if (job.wantsFull && !full && Math.max(nw, nh) > MIPMAP_MD_MAX_DIM) {
              full = await createImageBitmap(img);
            }
          } else {
            full = img;
          }
        } catch {
          full = img;
        }

        if (!this.destroyed) {
          this.bitmapCache.set(
            job.key,
            {
              sm,
              md,
              full,
              naturalWidth: nw,
              naturalHeight: nh,
              lastUsed: performance.now(),
            },
            this.visibleMediaKeys,
          );
        }

        this.decodingInFlight.delete(job.key);
        this.activeDecodeCount--;
        this.pumpDecodeQueue();
        this.markDirty();
      };
      img.onerror = () => {
        if (!this.destroyed) {
          this.bitmapCache.set(
            job.key,
            {
              naturalWidth: 0,
              naturalHeight: 0,
              lastUsed: performance.now(),
              failed: true,
            },
            this.visibleMediaKeys,
          );
        }
        this.decodingInFlight.delete(job.key);
        this.activeDecodeCount--;
        this.pumpDecodeQueue();
        this.markDirty();
      };
      img.src = job.url;
    }
  }

  private scheduleGlassBackdropNotify(
    occupied: Array<{ x0: number; y0: number; x1: number; y1: number }>,
  ): void {
    this.lastOccupiedRects = occupied;
    const now = performance.now();
    const isMoving = this.mode !== 'idle' || this.aim !== null || this.activeAnimations.size > 0;

    if (!isMoving || now - this.lastBackdropNotifyMs >= BACKDROP_THROTTLE_MS) {
      this.lastBackdropNotifyMs = now;
      notifyGlassBackdropChanged(occupied);
    }

    // Trailing settle flush ensures final resting glass refraction is pixel-accurate (UI-06)
    if (this.backdropSettleTimer !== null) {
      window.clearTimeout(this.backdropSettleTimer);
    }
    this.backdropSettleTimer = window.setTimeout(() => {
      this.backdropSettleTimer = null;
      if (this.destroyed) return;
      this.lastBackdropNotifyMs = performance.now();
      notifyGlassBackdropChanged(this.lastOccupiedRects);
    }, BACKDROP_SETTLE_MS);
  }

  private draw(): void {
    const g = this.ctx;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = PALETTE.bg;
    g.fillRect(0, 0, this.vw, this.vh);

    const visible = this.getVisibleItems(80);
    this.visibleMediaKeys.clear();
    for (let i = 0; i < visible.length; i++) {
      const key = this.getMediaKey(visible[i]);
      if (key) this.visibleMediaKeys.add(key);
    }

    this.callbacks.drawRelations?.(g, this.cam, this.vw, this.vh);
    // 1. Subtle relationship threads between extracted video frames and their parent videos
    g.save();
    g.lineWidth = 1;
    for (let i = 0; i < visible.length; i++) {
      const it = visible[i];
      if (!it.sourceVideoId) continue;
      const parent = this.itemById.get(it.sourceVideoId);
      if (!parent) continue;
      const pPos = this.getEffectivePosition(parent);
      const cPos = this.getEffectivePosition(it);
      const [px, py] = worldToScreen(
        pPos.x + parent.width / 2,
        pPos.y + parent.height / 2,
        this.cam,
        this.vw,
        this.vh,
      );
      const [cx, cy] = worldToScreen(
        cPos.x + it.width / 2,
        cPos.y + it.height / 2,
        this.cam,
        this.vw,
        this.vh,
      );
      const isLit =
        this.selectedIds.has(it.id) ||
        this.selectedIds.has(parent.id) ||
        this.hoverId === it.id ||
        this.hoverId === parent.id;
      g.strokeStyle = isLit ? 'rgba(255, 255, 255, 0.48)' : 'rgba(255, 255, 255, 0.10)';
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(cx, cy);
      g.stroke();
    }
    g.restore();

    // 2. Partition normal vs. actively dragged items so dragged items float smoothly above peers
    const normalItems: ReferenceItem[] = [];
    const liftedItems: ReferenceItem[] = [];

    for (let i = 0; i < visible.length; i++) {
      const it = visible[i];
      if (this.mode === 'drag' && this.selectedIds.has(it.id)) {
        liftedItems.push(it);
      } else {
        normalItems.push(it);
      }
    }

    for (let i = 0; i < normalItems.length; i++) {
      this.drawReference(normalItems[i], false);
    }

    // 3. Magnetic alignment snap guides (visible while dragging)
    if (this.snapGuides.length > 0) {
      g.save();
      g.strokeStyle = 'rgba(255, 255, 255, 0.62)';
      g.lineWidth = 1;
      for (const guide of this.snapGuides) {
        g.beginPath();
        if (guide.axis === 'x') {
          const [sx, sy0] = worldToScreen(guide.pos, guide.from, this.cam, this.vw, this.vh);
          const [, sy1] = worldToScreen(guide.pos, guide.to, this.cam, this.vw, this.vh);
          g.moveTo(Math.round(sx) + 0.5, sy0);
          g.lineTo(Math.round(sx) + 0.5, sy1);
        } else {
          const [sx0, sy] = worldToScreen(guide.from, guide.pos, this.cam, this.vw, this.vh);
          const [sx1] = worldToScreen(guide.to, guide.pos, this.cam, this.vw, this.vh);
          g.moveTo(sx0, Math.round(sy) + 0.5);
          g.lineTo(sx1, Math.round(sy) + 0.5);
        }
        g.stroke();
      }
      g.restore();
    }

    for (let i = 0; i < liftedItems.length; i++) {
      this.drawReference(liftedItems[i], true);
    }

    // 4. Multi-select marquee rectangle
    if (this.mode === 'marquee' && this.marqueeRect) {
      const rx = Math.min(this.marqueeRect.x0, this.marqueeRect.x1);
      const ry = Math.min(this.marqueeRect.y0, this.marqueeRect.y1);
      const rw = Math.abs(this.marqueeRect.x1 - this.marqueeRect.x0);
      const rh = Math.abs(this.marqueeRect.y1 - this.marqueeRect.y0);
      g.save();
      g.fillStyle = 'rgba(255, 255, 255, 0.08)';
      g.fillRect(rx, ry, rw, rh);
      g.strokeStyle = PALETTE.accent;
      g.lineWidth = 1;
      g.strokeRect(rx + 0.5, ry + 0.5, rw, rh);
      g.restore();
    }

    // Wake only floating Liquid Glass controls overlapped by visible canvas items
    const occupied: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
    for (let i = 0; i < visible.length; i++) {
      const it = visible[i];
      const pos = this.getEffectivePosition(it);
      const [sx, sy] = worldToScreen(pos.x, pos.y, this.cam, this.vw, this.vh);
      const sw = it.width * this.cam.z;
      const sh = it.height * this.cam.z;
      occupied.push({
        x0: sx - 24,
        y0: sy - 24,
        x1: sx + sw + 24,
        y1: sy + sh + 24,
      });
    }
    if (this.mode === 'marquee' && this.marqueeRect) {
      occupied.push({
        x0: Math.min(this.marqueeRect.x0, this.marqueeRect.x1) - 8,
        y0: Math.min(this.marqueeRect.y0, this.marqueeRect.y1) - 8,
        x1: Math.max(this.marqueeRect.x0, this.marqueeRect.x1) + 8,
        y1: Math.max(this.marqueeRect.y0, this.marqueeRect.y1) + 8,
      });
    }
    this.scheduleGlassBackdropNotify(occupied);
  }

  private drawReference(item: ReferenceItem, isDragging: boolean): void {
    const g = this.ctx;
    const pos = this.getEffectivePosition(item);
    const [sx, sy] = worldToScreen(pos.x, pos.y, this.cam, this.vw, this.vh);
    const sw = item.width * this.cam.z;
    const sh = item.height * this.cam.z;

    if (sx > this.vw + 20 || sy > this.vh + 20 || sx + sw < -20 || sy + sh < -20) return;

    const defaultAlpha = !this.matchedIds || this.matchedIds.has(item.id) ? 1 : 0.14;
    const alpha = this.itemAlpha.get(item.id) ?? defaultAlpha;
    const isSelected = this.selectedIds.has(item.id);
    const isHovered = this.hoverId === item.id && this.mode === 'idle';

    // Soft 9-slice shadow only when lifted or hovered
    if (item.kind !== 'folder' && (isDragging || isHovered || isSelected)) {
      this.drawNineSliceShadow(sx, sy, sw, sh, (isDragging ? 0.95 : isSelected ? 0.72 : 0.5) * alpha);
    }

    g.save();
    g.globalAlpha = alpha;

    // Capability plugin tile renderer hook (Phase 00B CapabilityRegistry)
    const customRenderer = capabilityRegistry.getTileRenderer(item.capabilityType);
    const handledByCapability = customRenderer
      ? customRenderer(g, item, { x: sx, y: sy, w: sw, h: sh, zoom: this.cam.z })
      : false;
    if (!handledByCapability) {
      // Media-specific visual presentation (never generic identical boxes)
      switch (item.kind) {
        case 'image':
          this.drawImageItem(item, sx, sy, sw, sh);
          break;
        case 'website':
          this.drawWebsiteItem(item, sx, sy, sw, sh);
          break;
        case 'video':
          this.drawVideoItem(item, sx, sy, sw, sh, isHovered || isSelected);
          break;
        case 'typography':
          this.drawTypographyItem(item, sx, sy, sw, sh);
          break;
        case 'article':
          this.drawArticleItem(item, sx, sy, sw, sh);
          break;
        case 'note':
          this.drawNoteItem(item, sx, sy, sw, sh);
          break;
        case 'folder':
          this.drawFolderItem(item, sx, sy, sw, sh, isSelected);
          break;
      }
    }

    // Folders have their own permanent label and selection treatment.
    if (this.callbacks.drawRelations || item.kind === 'folder') {
      g.restore();
      return;
    }
    g.strokeStyle = PALETTE.imageOutline;
    g.lineWidth = 1;
    g.strokeRect(sx + 0.5, sy + 0.5, Math.max(0, sw - 1), Math.max(0, sh - 1));

    // Selection or Hover outline (with dark underlay on selection for guaranteed contrast over bright white posters)
    if (isSelected) {
      g.strokeStyle = PALETTE.darkUnderlay;
      g.lineWidth = 4;
      g.strokeRect(sx - 1.5, sy - 1.5, sw + 3, sh + 3);

      g.strokeStyle = PALETTE.accent;
      g.lineWidth = 1.5;
      g.strokeRect(sx - 1, sy - 1, sw + 2, sh + 2);
    } else if (isHovered) {
      g.strokeStyle = PALETTE.hoverOutline;
      g.lineWidth = 1;
      g.strokeRect(sx - 0.5, sy - 0.5, sw + 1, sh + 1);
    }

    // Quiet floating caption revealed on hover (never cluttering the canvas at rest)
    if (isHovered && !isDragging && sw > 58 && this.cam.z > 0.22) {
      this.drawHoverCaption(item, sx, sy + sh + 6, sw);
    }

    g.restore();
  }

  private drawImageItem(item: ReferenceItem, x: number, y: number, w: number, h: number): void {
    const g = this.ctx;
    const entry = this.resolveBitmap(item, w);
    const source = entry ? selectMipmapSource(entry, w) : null;

    if (source) {
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = w > 180 ? 'high' : 'medium';
      g.drawImage(source as CanvasImageSource, x, y, w, h);
    } else {
      // Quiet dark structural placeholder preserving aspect bounds while decoding or if unreachable
      g.fillStyle = PALETTE.placeholder;
      g.fillRect(x, y, w, h);
      if (w > 90 && h > 50) {
        g.fillStyle = PALETTE.textMuted;
        g.font = `400 ${clampFont(12 * this.cam.z, 10, 13)}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
        const label = entry?.failed
          ? 'Preview unavailable'
          : item.provenance.archiveStatus === 'canonical-link'
            ? item.provenance.domain || 'Saved link'
            : 'Loading…';
        g.fillText(truncateText(g, label, w - 24), x + 12, y + h / 2 + 4);
      }
    }
  }

  private drawWebsiteItem(item: ReferenceItem, x: number, y: number, w: number, h: number): void {
    const g = this.ctx;
    const entry = this.resolveBitmap(item, w);
    const source = entry ? selectMipmapSource(entry, w) : null;
    const hasFooter = h > 80 && this.cam.z >= 0.34;
    const footerH = hasFooter ? Math.min(28, Math.max(20, Math.round(24 * Math.min(1.1, this.cam.z)))) : 0;
    const mediaH = h - footerH;

    if (source) {
      const srcW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
      const srcH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      if (srcW > 0 && srcH > 0 && w > 0 && mediaH > 0) {
        const srcRatio = srcW / srcH;
        const dstRatio = w / mediaH;
        let sx = 0;
        let sy = 0;
        let sw = srcW;
        let sh = srcH;
        if (srcRatio > dstRatio) {
          sw = srcH * dstRatio;
          sx = (srcW - sw) / 2;
        } else if (srcRatio < dstRatio) {
          sh = srcW / dstRatio;
          sy = (srcH - sh) / 2;
        }
        g.drawImage(source as CanvasImageSource, sx, sy, sw, sh, x, y, w, mediaH);
      } else {
        g.drawImage(source as CanvasImageSource, x, y, w, mediaH);
      }
    } else {
      // Honest canonical link specimen when remote webpage cannot be fetched locally via CORS
      g.fillStyle = PALETTE.surfaceWeb;
      g.fillRect(x, y, w, mediaH);

      if (w > 70 && mediaH > 48) {
        const pad = Math.max(10, Math.min(22, w * 0.065));
        const scale = Math.min(1.25, Math.max(0.55, w / 340));

        // Top subtle structural bar
        g.fillStyle = 'rgba(255, 255, 255, 0.04)';
        g.fillRect(x, y, w, Math.max(18, 26 * scale));

        g.fillStyle = PALETTE.textMuted;
        g.font = `400 ${Math.max(9, Math.round(11 * scale))}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
        const hostLabel = item.provenance.domain || 'Web link';
        g.fillText(truncateText(g, hostLabel, w - pad * 2), x + pad, y + Math.max(13, 17 * scale));

        // Website title in crisp hierarchy
        g.fillStyle = PALETTE.textPrimary;
        const titlePx = Math.max(11, Math.round(17 * scale));
        g.font = `500 ${titlePx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
        drawWrappedLines(
          g,
          item.title,
          x + pad,
          y + Math.max(38, 52 * scale),
          w - pad * 2,
          titlePx * 1.3,
          3,
        );

        // Honest archive indicator ("Saved link")
        if (mediaH > 105) {
          g.fillStyle = PALETTE.textMuted;
          const metaPx = Math.max(9, Math.round(11 * scale));
          g.font = `400 ${metaPx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
          const status =
            item.provenance.archiveStatus === 'canonical-link' ? 'Saved link' : 'Web archive';
          g.fillText(status, x + pad, y + mediaH - pad * 0.7);
        }
      }
    }

    if (hasFooter) {
      g.fillStyle = '#151515';
      g.fillRect(x, y + mediaH, w, footerH);
      g.fillStyle = 'rgba(255, 255, 255, 0.08)';
      g.fillRect(x, y + mediaH, w, 1);

      const fontSize = Math.max(9.5, Math.min(12, Math.round(11 * this.cam.z)));
      g.font = `400 ${fontSize}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
      g.fillStyle = PALETTE.textSecondary;
      const domainText = item.provenance.domain || item.title;
      g.fillText(
        truncateText(g, domainText, w - 20),
        x + 10,
        y + mediaH + footerH / 2 + fontSize * 0.34,
      );
    }
  }

  private drawVideoItem(
    item: ReferenceItem,
    x: number,
    y: number,
    w: number,
    h: number,
    activePreview: boolean,
  ): void {
    const g = this.ctx;
    const duration = item.video?.durationSec ?? 8;
    const previewSec =
      activePreview && this.hoverId === item.id && this.hoverScrubSec !== null
        ? this.hoverScrubSec
        : item.video?.currentPreviewSec ?? 1.8;

    if (item.video?.syntheticPreset) {
      // Cache offscreen synthetic frame when scrub time hasn't changed
      let cached = this.syntheticPreviewCache.get(item.id);
      if (!cached) {
        const off = document.createElement('canvas');
        off.width = 480;
        off.height = 270;
        cached = { canvas: off, sec: -1 };
        this.syntheticPreviewCache.set(item.id, cached);
      }
      if (Math.abs(cached.sec - previewSec) > 0.03) {
        const octx = cached.canvas.getContext('2d');
        if (octx) {
          renderSyntheticVideoFrame(
            octx,
            previewSec,
            duration,
            cached.canvas.width,
            cached.canvas.height,
            item.video.syntheticPreset,
          );
          cached.sec = previewSec;
        }
      }
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(cached.canvas, x, y, w, h);
    } else {
      const entry = this.resolveBitmap(item, w);
      const source = entry ? selectMipmapSource(entry, w) : null;
      if (source) {
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = w > 180 ? 'high' : 'medium';
        g.drawImage(source as CanvasImageSource, x, y, w, h);
      } else {
        g.fillStyle = PALETTE.placeholder;
        g.fillRect(x, y, w, h);
        if (w > 90 && h > 54) {
          g.fillStyle = PALETTE.textMuted;
          g.font = `400 ${clampFont(12 * this.cam.z, 10, 13)}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
          const label = item.title || 'Saved video';
          g.fillText(truncateText(g, label, w - 24), x + 12, y + h / 2 + 4);
        }
      }
    }

    // Subtle timecode indicator & interactive hover scrub hairline (never heavy clutter at rest)
    if (w > 76 && h > 44) {
      const progress = Math.max(0, Math.min(1, previewSec / Math.max(0.1, duration)));

      // Timecode chip in bottom-right with dark scrim for guaranteed legibility
      const tc = formatTimecode(activePreview ? previewSec : duration);
      const fontSize = Math.max(10, Math.min(12, Math.round(11 * Math.max(0.85, this.cam.z))));
      g.font = `500 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      const tw = g.measureText(tc).width;
      const chipW = tw + 12;
      const chipH = fontSize + 8;
      const cx = x + w - chipW - 8;
      const cy = y + h - chipH - (activePreview ? 10 : 8);

      g.fillStyle = 'rgba(16, 16, 16, 0.84)';
      g.beginPath();
      g.roundRect(cx, cy, chipW, chipH, 4);
      g.fill();

      g.fillStyle = PALETTE.textPrimary;
      g.fillText(tc, cx + 6, cy + chipH - 5);

      // Hairline scrubber along bottom edge when hovered/selected
      if (activePreview) {
        g.fillStyle = 'rgba(255, 255, 255, 0.20)';
        g.fillRect(x, y + h - 3, w, 3);
        g.fillStyle = PALETTE.accent;
        g.fillRect(x, y + h - 3, w * progress, 3);
      }
    }
  }

  private drawTypographyItem(item: ReferenceItem, x: number, y: number, w: number, h: number): void {
    const g = this.ctx;
    const meta = item.typography;
    g.fillStyle = meta?.backgroundHex || PALETTE.surfaceType;
    g.fillRect(x, y, w, h);

    if (w < 46 || h < 34) return;

    const pad = Math.max(10, Math.min(22, w * 0.075));
    const scale = Math.min(1.4, Math.max(0.42, w / 280));
    const fontFamily =
      meta?.styleVariant === 'serif'
        ? '"Iowan Old Style", Georgia, serif'
        : meta?.styleVariant === 'mono'
          ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
          : '-apple-system, BlinkMacSystemFont, system-ui, sans-serif';

    // Giant optical glyph specimen
    const glyphPx = Math.max(18, Math.round(62 * scale));
    g.fillStyle = meta?.inkHex || PALETTE.textPrimary;
    g.font = `400 ${glyphPx}px ${fontFamily}`;
    g.fillText(meta?.specimenGlyph || 'Ag', x + pad, y + pad + glyphPx * 0.86);

    if (w > 110 && h > 84) {
      // Specimen sentence
      const linePx = Math.max(10, Math.round(13 * scale));
      g.fillStyle = PALETTE.textSecondary;
      g.font = `400 ${linePx}px ${fontFamily}`;
      g.fillText(
        truncateText(g, meta?.specimenLine || item.title, w - pad * 2),
        x + pad,
        y + h - pad - Math.round(20 * scale),
      );

      // Hairline rule + foundry/classification footer
      g.fillStyle = 'rgba(255, 255, 255, 0.08)';
      g.fillRect(x + pad, y + h - pad - Math.round(13 * scale), w - pad * 2, 1);

      const metaPx = Math.max(9, Math.round(10.5 * scale));
      g.fillStyle = PALETTE.textMuted;
      g.font = `400 ${metaPx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
      const footer = [meta?.family || item.title, meta?.weights].filter(Boolean).join(' · ');
      g.fillText(truncateText(g, footer, w - pad * 2), x + pad, y + h - pad + 2);
    }
  }

  private drawArticleItem(item: ReferenceItem, x: number, y: number, w: number, h: number): void {
    const g = this.ctx;
    g.fillStyle = PALETTE.surfaceArticle;
    g.fillRect(x, y, w, h);

    if (w < 64 || h < 44) return;

    const pad = Math.max(12, Math.min(26, w * 0.06));
    const scale = Math.min(1.25, Math.max(0.48, w / 420));

    // Publication kicker
    const kickerPx = Math.max(9, Math.round(11 * scale));
    g.fillStyle = PALETTE.textMuted;
    g.font = `500 ${kickerPx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    const kicker = item.article?.publication || item.provenance.domain || 'Editorial';
    g.fillText(truncateText(g, kicker, w - pad * 2), x + pad, y + pad + kickerPx);

    // Editorial serif headline
    const headPx = Math.max(12, Math.round(20 * scale));
    g.fillStyle = PALETTE.textPrimary;
    g.font = `500 ${headPx}px "Iowan Old Style", Georgia, serif`;
    const headEndY = drawWrappedLines(
      g,
      item.title,
      x + pad,
      y + pad + kickerPx + Math.round(24 * scale),
      w - pad * 2,
      headPx * 1.24,
      2,
    );

    // Excerpt body
    if (h > 105 && item.article?.excerpt) {
      const bodyPx = Math.max(10, Math.round(13 * scale));
      g.fillStyle = PALETTE.textSecondary;
      g.font = `400 ${bodyPx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
      drawWrappedLines(
        g,
        item.article.excerpt,
        x + pad,
        headEndY + Math.round(24 * scale),
        w - pad * 2,
        bodyPx * 1.48,
        3,
      );
    }

    // Quiet bottom attribution line
    if (h > 120) {
      const footPx = Math.max(9, Math.round(11 * scale));
      g.fillStyle = PALETTE.textMuted;
      g.font = `400 ${footPx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
      const parts = [
        item.provenance.author,
        item.article?.readingMinutes ? `${item.article.readingMinutes} min read` : null,
        item.provenance.domain,
      ].filter(Boolean);
      g.fillText(truncateText(g, parts.join(' · '), w - pad * 2), x + pad, y + h - pad + 2);
    }
  }

  private drawNoteItem(item: ReferenceItem, x: number, y: number, w: number, h: number): void {
    const g = this.ctx;
    g.fillStyle = PALETTE.surfaceNote;
    g.fillRect(x, y, w, h);

    if (w < 54 || h < 40) return;

    const pad = Math.max(12, Math.min(22, w * 0.075));
    const scale = Math.min(1.25, Math.max(0.5, w / 280));
    const titlePx = Math.max(11, Math.round(15 * scale));

    g.fillStyle = PALETTE.textPrimary;
    g.font = `500 ${titlePx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    const nextY = drawWrappedLines(
      g,
      item.title,
      x + pad,
      y + pad + titlePx,
      w - pad * 2,
      titlePx * 1.32,
      2,
    );

    if (item.note && h > 76) {
      const bodyPx = Math.max(10, Math.round(13 * scale));
      g.fillStyle = PALETTE.textSecondary;
      g.font = `400 ${bodyPx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
      drawWrappedLines(
        g,
        item.note,
        x + pad,
        nextY + bodyPx + Math.round(10 * scale),
        w - pad * 2,
        bodyPx * 1.5,
        5,
      );
    }
  }

  private folderArt?: HTMLImageElement;

  private drawFolderItem(item: ReferenceItem, x: number, y: number, w: number, h: number, selected: boolean): void {
    // All folders share the same static Rare UI artwork. Load only when one is visible.
    if (!this.folderArt) {
      const art = new Image();
      art.onload = () => { if (!this.destroyed) this.markDirty(); };
      art.src = '/assets/rare-folder.svg';
      this.folderArt = art;
    }
    const g = this.ctx;
    const font = Math.min(20, Math.max(11, Math.round(h * 0.08)));
    const caption = Math.min(h * 0.4, font + 14);
    const scale = Math.min(w / 348, (h - caption) / 276);
    const center = x + w / 2;
    if (this.folderArt.naturalWidth) {
      g.drawImage(this.folderArt, center - 174 * scale, y + (h - caption) / 2 - 138 * scale,
        348 * scale, 276 * scale);
    } else {
      g.fillStyle = PALETTE.textSecondary;
      g.fillRect(center - 100 * scale, y + 75 * scale, 200 * scale, 145 * scale);
    }
    g.font = `500 ${font}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    const count = item.folderPortal?.itemCount;
    const suffix = count && w >= 120 ? `  ·  ${count}` : '';
    const name = truncateText(g, item.title, Math.max(36, w - g.measureText(suffix).width - 12));
    const labelWidth = g.measureText(name + suffix).width;
    const left = center - labelWidth / 2;
    const baseline = y + h - caption + Math.max(font + 4, caption - 4);
    if (selected) {
      g.fillStyle = '#494949';
      g.beginPath();
      g.roundRect(left - 6, baseline - font - 2, labelWidth + 12, font + 7, 5);
      g.fill();
    }
    g.fillStyle = PALETTE.textPrimary;
    g.fillText(name, left, baseline);
    if (suffix) {
      g.fillStyle = PALETTE.textSecondary;
      g.fillText(suffix, left + g.measureText(name).width, baseline);
    }
  }

  private drawHoverCaption(item: ReferenceItem, x: number, y: number, maxWidth: number): void {
    const g = this.ctx;
    g.font = '500 12px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
    const label = truncateText(g, item.title, Math.max(160, maxWidth));
    const textW = g.measureText(label).width;
    const boxW = textW + 14;
    const boxH = 22;

    g.fillStyle = 'rgba(16, 16, 16, 0.92)';
    g.beginPath();
    g.roundRect(x, y, boxW, boxH, 5);
    g.fill();

    g.fillStyle = PALETTE.textPrimary;
    g.fillText(label, x + 7, y + 15);
  }
}

function clampFont(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 8) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + '…').width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? text.slice(0, lo) + '…' : '';
}

function drawWrappedLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number,
): number {
  const words = text.split(/\s+/).filter(Boolean);
  let line = '';
  let lineIndex = 0;
  let cursorY = y;

  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      if (lineIndex === maxLines - 1) {
        ctx.fillText(truncateText(ctx, `${line} ${words.slice(i).join(' ')}`, maxWidth), x, cursorY);
        return cursorY;
      }
      ctx.fillText(line, x, cursorY);
      line = words[i];
      lineIndex++;
      cursorY += lineHeight;
    } else {
      line = test;
    }
  }

  if (line) {
    ctx.fillText(truncateText(ctx, line, maxWidth), x, cursorY);
  }
  return cursorY;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}
