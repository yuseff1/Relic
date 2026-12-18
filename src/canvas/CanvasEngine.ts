import type { CameraState, CanvasConnection, ReferenceItem, SnapGuide, WorldRect } from '../types/relic';
import {
  DEFAULT_CAMERA,
  computeFitCamera,
  screenToWorld,
  stepCamera,
  worldToScreen,
  zoomAtPoint,
} from '../core/camera';
import { SpatialIndex, computeSnapGuides } from '../core/spatialIndex';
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

export interface CanvasContextMenuTarget {
  clientX: number;
  clientY: number;
  worldPos: { x: number; y: number };
  kind: 'canvas' | 'item' | 'selection' | 'connection';
  itemId?: string;
  connectionId?: string;
}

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
  onFrameTransform?: (
    cam: CameraState,
    vw: number,
    vh: number,
    dragPositions: ReadonlyMap<string, { x: number; y: number }>,
    mode: 'idle' | 'pan' | 'drag' | 'marquee',
  ) => void;
  onConnectItems?: (sourceId: string, targetId: string) => void;
  onSelectConnection?: (connectionId: string | null) => void;
  onEditConnectionLabel?: (connectionId: string, screenPos: { x: number; y: number }) => void;
  onContextMenu?: (target: CanvasContextMenuTarget) => void;
}

const MAX_CONCURRENT_DECODES = 8;

export type CanvasTheme = 'light' | 'dark';

const makePalette = (d: boolean) => {
  const w = (a: number) => (d ? `rgba(255,255,255,${a})` : `rgba(23,23,23,${a})`);
  return {
    bg: d ? '#101010' : '#FCFCFC',
    placeholder: d ? '#171717' : '#F4F4F3',
    surfaceArticle: d ? '#181818' : '#FFFFFF',
    surfaceType: d ? '#181818' : '#FFFFFF',
    surfaceNote: d ? '#1A1A1A' : '#FFFFFF',
    surfaceWeb: d ? '#181818' : '#FFFFFF',
    surfaceWebBar: d ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.022)',
    surfaceFooter: d ? '#171717' : '#FAFAFA',
    surfaceFooterBorder: d ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.065)',
    textPrimary: d ? '#F2F2F2' : '#171717',
    textSecondary: d ? '#A8A8A8' : '#5C5C5C',
    textMuted: d ? '#8C8C8C' : '#737373',
    accent: d ? '#F2F2F2' : '#171717',
    imageOutline: d ? 'rgba(255,255,255,0.11)' : 'rgba(0,0,0,0.08)',
    topSheen: d ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.85)',
    hoverOutline: w(0.32),
    selectionUnderlay: d ? 'rgba(16,16,16,0.94)' : 'rgba(255,255,255,0.96)',
    shadowColor: d ? 'rgba(0,0,0,0.56)' : 'rgba(0,0,0,0.11)',
    relationLit: w(0.47),
    relationRest: w(0.11),
    provenanceThread: w(0.33),
    snapGuide: w(0.58),
    marqueeFill: w(0.07),
    detailBracket: w(0.70),
    folderSelectedBg: d ? '#494949' : '#171717',
    folderSelectedText: d ? '#F2F2F2' : '#FFFFFF',
    captionBg: d ? 'rgba(18,18,18,0.92)' : 'rgba(23,23,23,0.92)',
    captionText: d ? '#F2F2F2' : '#FFFFFF',
  };
};

const DARK_PALETTE = makePalette(true);
const LIGHT_PALETTE = makePalette(false);

export class CanvasEngine {
  private theme: CanvasTheme = 'light';
  private get palette() {
    return this.theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
  }
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly callbacks: CanvasEngineCallbacks;
  private readonly spatial = new SpatialIndex();

  private items: ReferenceItem[] = [];
  private connections: CanvasConnection[] = [];
  private mcpRenderMod: typeof import('./mcpCanvasRender') | null = null;
  private mcpRenderLoading = false;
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
  private forceBackdropNotify = false;

  // Asset resolution & byte-budgeted mipmap cache (INV-011)
  private assetUrlCache = new Map<string, string>();
  private bitmapCache = new ThumbnailLruCache(DEFAULT_BITMAP_BUDGET_BYTES);
  private visibleMediaKeys = new Set<string>();
  private decodeQueue: Array<{ key: string; url: string; wantsFull: boolean }> = [];
  private decodingInFlight = new Set<string>();
  private activeDecodeCount = 0;
  private resolveAssetBlob?: (assetId: string) => Promise<Blob | null>;
  private pendingAssetFetches = new Set<string>();

  // Pointer & gesture state
  private hoverId: string | null = null;
  private hoverPort: { itemId: string; side: 'left' | 'right' | 'top' | 'bottom' } | null = null;
  private hoverConnectionId: string | null = null;
  private selectedConnectionId: string | null = null;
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
    hitConnectionId: string | null;
    shiftKey: boolean;
    ctrlKey: boolean;
    preMarqueeSelected: Set<string>;
    button: number;
    time: number;
  } | null = null;

  private mode: 'idle' | 'pan' | 'drag' | 'marquee' | 'connect' = 'idle';
  private connectDraft: {
    sourceId: string;
    sourceSide: 'left' | 'right' | 'top' | 'bottom' | null;
    cursorWorld: { x: number; y: number };
    targetId: string | null;
    clickMode?: boolean;
  } | null = null;
  private dragStartPositions = new Map<string, { x: number; y: number }>();
  private dragCurrentPositions = new Map<string, { x: number; y: number }>();
  private snapGuides: SnapGuide[] = [];
  private marqueeRect: { x0: number; y0: number; x1: number; y1: number } | null = null;

  private lastClick: { id: string; time: number } | null = null;
  private resizeObserver: ResizeObserver;
  private reducedMotionQuery: MediaQueryList;
  private unsubscribeCadPosters: (() => void) | null = null;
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
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    this.markDirty();
  }

  destroy(): void {
    this.destroyed = true;
    this.unsubscribeCadPosters?.();
    this.unsubscribeCadPosters = null;
    registerGlassBackdropCanvas(null);
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.reducedMotionQuery.removeEventListener('change', this.handleMotionChange);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerUp);
    this.canvas.removeEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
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
    if (items.length > 0) this.ensureMcpRenderLoaded();
    this.emitSelectionBounds();
    this.markDirty();
  }

  setTheme(theme: CanvasTheme): void {
    if (this.theme === theme) return;
    this.theme = theme;
    this.forceBackdropNotify = true;
    this.markDirty();
  }

  setSelectedIds(ids: readonly string[]): void {
    this.selectedIds = new Set(ids);
    if (ids.length > 0 && this.selectedConnectionId) {
      this.selectedConnectionId = null;
    }
    this.emitSelectionBounds();
    this.markDirty();
  }

  setConnections(connections: readonly CanvasConnection[]): void {
    this.connections = [...connections];
    if (this.selectedConnectionId && !this.connections.some((c) => c.id === this.selectedConnectionId)) {
      this.selectedConnectionId = null;
    }
    this.markDirty();
  }

  setSelectedConnectionId(id: string | null): void {
    if (this.selectedConnectionId === id) return;
    this.selectedConnectionId = id;
    this.markDirty();
  }

  startConnectFrom(itemId: string): void {
    const it = this.itemById.get(itemId);
    if (!it) return;
    this.ensureMcpRenderLoaded();
    const pos = this.getEffectivePosition(it);
    this.connectDraft = {
      sourceId: itemId,
      sourceSide: null,
      cursorWorld: { x: pos.x + it.width + 60, y: pos.y + it.height / 2 },
      targetId: null,
      clickMode: true,
    };
    this.canvas.style.cursor = 'crosshair';
    this.markDirty();
  }

  cancelConnectMode(): boolean {
    if (!this.connectDraft && this.mode !== 'connect') return false;
    this.connectDraft = null;
    if (this.mode === 'connect') {
      this.mode = 'idle';
      this.pointerDown = null;
    }
    this.updateIdleCursor();
    this.markDirty();
    return true;
  }

  getConnectionMidpoint(connectionId: string): { x: number; y: number } | null {
    const mod = this.mcpRenderMod;
    const conn = this.connections.find((c) => c.id === connectionId);
    if (!mod || !conn) return null;
    const pt = mod.getConnectionMidpointScreen(
      conn,
      this.itemById,
      (it) => this.getEffectivePosition(it),
      this.cam,
      this.vw,
      this.vh,
    );
    if (!pt) return null;
    const r = this.canvas.getBoundingClientRect();
    return { x: Math.round(r.left + pt.x), y: Math.round(r.top + pt.y) };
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

  requestRedraw(): void {
    this.markDirty();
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
    if (e.key === 'Escape') {
      if (this.cancelConnectMode()) {
        e.preventDefault();
        return;
      }
      if (this.mode === 'drag') {
        e.preventDefault();
        this.cancelActiveDrag();
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'Space') {
      this.spacePressed = false;
      this.updateIdleCursor();
    }
  };

  private localCoords(e: MouseEvent | PointerEvent | WheelEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private findPortAt(wx: number, wy: number): { itemId: string; side: 'left' | 'right' | 'top' | 'bottom' } | null {
    const mod = this.mcpRenderMod;
    if (!mod || this.cam.z < 0.32 || this.callbacks.drawRelations) return null;
    const candidates: string[] = [];
    if (this.hoverPort) candidates.push(this.hoverPort.itemId);
    if (this.hoverId && !candidates.includes(this.hoverId)) candidates.push(this.hoverId);
    if (this.selectedIds.size === 1) {
      const only = this.selectedIds.values().next().value;
      if (only && !candidates.includes(only)) candidates.push(only);
    }
    const radius = 12 / this.cam.z;
    for (const id of candidates) {
      const it = this.itemById.get(id);
      if (!it) continue;
      const pos = this.getEffectivePosition(it);
      const hit = mod.hitTestItemPort(wx, wy, id, { x: pos.x, y: pos.y, width: it.width, height: it.height }, radius);
      if (hit) return { itemId: hit.itemId, side: hit.side };
    }
    return null;
  }

  private hitTestConnectionAt(wx: number, wy: number): CanvasConnection | null {
    const mod = this.mcpRenderMod;
    if (!mod || this.connections.length === 0) return null;
    return mod.hitTestConnection(
      wx,
      wy,
      this.connections,
      this.itemById,
      (it) => this.getEffectivePosition(it),
      9 / this.cam.z,
    );
  }

  private handleContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    if (!this.callbacks.onContextMenu) return;
    if (this.connectDraft?.clickMode) this.cancelConnectMode();
    if (this.hoverId !== null || this.hoverPort !== null) {
      this.hoverId = null;
      this.hoverPort = null;
      this.callbacks.onHoverChange?.(null);
      this.markDirty();
    }
    const [sx, sy] = this.localCoords(e);
    const [wx, wy] = screenToWorld(sx, sy, this.cam, this.vw, this.vh);
    const hitItem = this.spatial.queryPoint(wx, wy, 4 / this.cam.z);
    if (hitItem) {
      if (this.selectedIds.has(hitItem.id) && this.selectedIds.size >= 2) {
        this.callbacks.onContextMenu({
          clientX: e.clientX,
          clientY: e.clientY,
          worldPos: { x: Math.round(wx), y: Math.round(wy) },
          kind: 'selection',
          itemId: hitItem.id,
        });
        return;
      }
      if (!this.selectedIds.has(hitItem.id) || this.selectedIds.size !== 1) {
        this.selectedIds = new Set([hitItem.id]);
        this.callbacks.onSelect([hitItem.id]);
      }
      if (this.selectedConnectionId) {
        this.selectedConnectionId = null;
        this.callbacks.onSelectConnection?.(null);
      }
      this.emitSelectionBounds();
      this.markDirty();
      this.callbacks.onContextMenu({
        clientX: e.clientX,
        clientY: e.clientY,
        worldPos: { x: Math.round(wx), y: Math.round(wy) },
        kind: 'item',
        itemId: hitItem.id,
      });
      return;
    }

    const hitConn = this.hitTestConnectionAt(wx, wy);
    if (hitConn) {
      if (this.selectedIds.size > 0) {
        this.selectedIds.clear();
        this.callbacks.onSelect([]);
      }
      this.selectedConnectionId = hitConn.id;
      this.callbacks.onSelectConnection?.(hitConn.id);
      this.emitSelectionBounds();
      this.markDirty();
      this.callbacks.onContextMenu({
        clientX: e.clientX,
        clientY: e.clientY,
        worldPos: { x: Math.round(wx), y: Math.round(wy) },
        kind: 'connection',
        connectionId: hitConn.id,
      });
      return;
    }

    this.callbacks.onContextMenu({
      clientX: e.clientX,
      clientY: e.clientY,
      worldPos: { x: Math.round(wx), y: Math.round(wy) },
      kind: 'canvas',
    });
  };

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
    this.aim = null; // Immediately interrupt any camera animation on direct touch

    // Click-to-link completion (started from right-click menu or `L` key)
    if (this.connectDraft?.clickMode && e.button === 0) {
      const target = this.spatial.queryPoint(wx, wy, 8 / this.cam.z);
      const srcId = this.connectDraft.sourceId;
      this.connectDraft = null;
      if (target && target.id !== srcId) {
        this.callbacks.onConnectItems?.(srcId, target.id);
      }
      this.updateIdleCursor();
      this.markDirty();
      return;
    }

    // Drag-to-connect from an edge port
    const portHit = !this.spacePressed && e.button === 0 ? this.findPortAt(wx, wy) : null;
    if (portHit) {
      this.mode = 'connect';
      this.connectDraft = {
        sourceId: portHit.itemId,
        sourceSide: portHit.side,
        cursorWorld: { x: wx, y: wy },
        targetId: null,
      };
      this.pointerDown = {
        pointerId: e.pointerId,
        sx,
        sy,
        wx,
        wy,
        camStart: { ...this.cam },
        hitItem: null,
        hitConnectionId: null,
        shiftKey: e.shiftKey,
        ctrlKey: e.ctrlKey || e.metaKey,
        preMarqueeSelected: new Set(this.selectedIds),
        button: e.button,
        time: performance.now(),
      };
      this.canvas.style.cursor = 'crosshair';
      this.markDirty();
      return;
    }

    const hitItem = this.spacePressed || e.button === 1 ? null : this.spatial.queryPoint(wx, wy, 4 / this.cam.z);
    const hitConn = !hitItem && !this.spacePressed && e.button === 0 ? this.hitTestConnectionAt(wx, wy) : null;
    const toggleMod = e.shiftKey || e.ctrlKey || e.metaKey;

    this.pointerDown = {
      pointerId: e.pointerId,
      sx,
      sy,
      wx,
      wy,
      camStart: { ...this.cam },
      hitItem,
      hitConnectionId: hitConn?.id ?? null,
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey || e.metaKey,
      preMarqueeSelected: new Set(this.selectedIds),
      button: e.button,
      time: performance.now(),
    };

    // Immediate selection feedback on pointer-down (Apple Design §1: kill latency)
    if (hitItem && !this.spacePressed && e.button === 0) {
      if (this.selectedConnectionId) {
        this.selectedConnectionId = null;
        this.callbacks.onSelectConnection?.(null);
      }
      if (toggleMod) {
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
    } else if (hitConn && !this.spacePressed && e.button === 0) {
      if (this.selectedIds.size > 0) {
        this.selectedIds.clear();
        this.callbacks.onSelect([]);
      }
      this.selectedConnectionId = hitConn.id;
      this.callbacks.onSelectConnection?.(hitConn.id);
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
      if (this.mode === 'connect' && this.connectDraft) {
        const [wx, wy] = screenToWorld(sx, sy, this.cam, this.vw, this.vh);
        this.connectDraft.cursorWorld = { x: wx, y: wy };
        const target = this.spatial.queryPoint(wx, wy, 10 / this.cam.z);
        this.connectDraft.targetId = target && target.id !== this.connectDraft.sourceId ? target.id : null;
        this.markDirty();
        return;
      }

      const distPx = Math.hypot(sx - this.pointerDown.sx, sy - this.pointerDown.sy);

      if (this.mode === 'idle' && distPx > 4) {
        if (!this.callbacks.drawRelations && this.pointerDown.hitItem && !this.spacePressed && this.pointerDown.button === 0) {
          this.mode = 'drag';
          this.callbacks.onInteractionChange?.('drag');
          this.dragStartPositions.clear();
          this.dragCurrentPositions.clear();
          for (const id of this.selectedIds) {
            const it = this.itemById.get(id);
            if (!it) continue;
            this.dragStartPositions.set(id, { x: it.x, y: it.y });
            this.dragCurrentPositions.set(id, { x: it.x, y: it.y });
            if (it.frame) {
              for (const child of this.items) {
                if (child.id === it.id || child.frame || this.dragStartPositions.has(child.id)) continue;
                const cx = child.x + child.width / 2;
                const cy = child.y + child.height / 2;
                if (child.parentFrameId === it.id || (cx >= it.x && cx <= it.x + it.width && cy >= it.y && cy <= it.y + it.height)) {
                  this.dragStartPositions.set(child.id, { x: child.x, y: child.y });
                  this.dragCurrentPositions.set(child.id, { x: child.x, y: child.y });
                }
              }
            }
          }
          this.canvas.style.cursor = 'grabbing';
        } else if ((this.pointerDown.shiftKey || this.pointerDown.ctrlKey) && !this.spacePressed && this.pointerDown.button === 0) {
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
            const snap = computeSnapGuides(groupRect, new Set(this.dragStartPositions.keys()), visible, 8 / this.cam.z);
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
        const next = this.pointerDown.shiftKey ? new Set(this.pointerDown.preMarqueeSelected) : new Set<string>();
        for (const h of hits) next.add(h.id);
        this.selectedIds = next;
        this.callbacks.onSelect([...next]);
        this.markDirty();
        return;
      }
      return;
    }

    // Idle hover hit-test + click-to-link rubber band + port/line hover + video hover-scrub
    const [wx, wy] = screenToWorld(sx, sy, this.cam, this.vw, this.vh);
    if (this.connectDraft?.clickMode) {
      this.connectDraft.cursorWorld = { x: wx, y: wy };
      const target = this.spatial.queryPoint(wx, wy, 10 / this.cam.z);
      this.connectDraft.targetId = target && target.id !== this.connectDraft.sourceId ? target.id : null;
      this.canvas.style.cursor = 'crosshair';
      this.markDirty();
      return;
    }

    const nextPort = !this.spacePressed ? this.findPortAt(wx, wy) : null;
    const hit = nextPort ? this.itemById.get(nextPort.itemId) ?? null : this.spatial.queryPoint(wx, wy, 2 / this.cam.z);
    const nextHoverId = hit?.id ?? null;
    const nextHoverConn = !hit && !nextPort ? this.hitTestConnectionAt(wx, wy)?.id ?? null : null;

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

    const portChanged =
      nextPort?.itemId !== this.hoverPort?.itemId || nextPort?.side !== this.hoverPort?.side;
    if (
      nextHoverId !== this.hoverId ||
      portChanged ||
      nextHoverConn !== this.hoverConnectionId ||
      scrubChanged
    ) {
      this.hoverId = nextHoverId;
      this.hoverPort = nextPort;
      this.hoverConnectionId = nextHoverConn;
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

    if (endedMode === 'connect') {
      const draft = this.connectDraft;
      this.connectDraft = null;
      if (draft?.targetId && draft.targetId !== draft.sourceId) {
        this.callbacks.onConnectItems?.(draft.sourceId, draft.targetId);
      }
      this.updateIdleCursor();
      this.markDirty();
      return;
    }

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
    } else if (down.hitConnectionId) {
      const now = performance.now();
      const clickKey = `conn:${down.hitConnectionId}`;
      if (this.lastClick && this.lastClick.id === clickKey && now - this.lastClick.time < 340) {
        this.lastClick = null;
        const mid = this.getConnectionMidpoint(down.hitConnectionId);
        if (mid) this.callbacks.onEditConnectionLabel?.(down.hitConnectionId, mid);
      } else {
        this.lastClick = { id: clickKey, time: now };
      }
    } else if (!down.shiftKey && !down.ctrlKey) {
      // Clicked empty canvas -> deselect items and lines
      let changed = false;
      if (this.selectedIds.size > 0) {
        this.selectedIds.clear();
        this.callbacks.onSelect([]);
        changed = true;
      }
      if (this.selectedConnectionId) {
        this.selectedConnectionId = null;
        this.callbacks.onSelectConnection?.(null);
        changed = true;
      }
      if (changed) {
        this.emitSelectionBounds();
        this.markDirty();
      }
    }
  };

  private handlePointerLeave = () => {
    if (
      this.mode === 'idle' &&
      (this.hoverId !== null || this.hoverScrubSec !== null || this.hoverPort !== null || this.hoverConnectionId !== null)
    ) {
      this.hoverId = null;
      this.hoverPort = null;
      this.hoverConnectionId = null;
      this.hoverScrubSec = null;
      this.callbacks.onHoverChange?.(null);
      this.markDirty();
    }
  };

  private handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.aim = null;
    const [sx, sy] = this.localCoords(e);

    // Pinch-to-zoom / Ctrl+Wheel zooms; Shift+Wheel pans horizontally;
    // Standard mouse wheel zooms under cursor; two-finger trackpad scroll pans naturally.
    const isPinch = e.ctrlKey || e.metaKey;
    const looksLikeMouseWheel =
      !isPinch && !e.shiftKey && e.deltaX === 0 && Math.abs(e.deltaY) >= 40 && e.deltaMode === 0;

    if (e.shiftKey && !isPinch) {
      this.cam.x += (e.deltaY || e.deltaX) / this.cam.z;
    } else if (isPinch || looksLikeMouseWheel) {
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
    if (this.connectDraft || this.hoverPort) {
      this.canvas.style.cursor = 'crosshair';
    } else if (this.spacePressed) {
      this.canvas.style.cursor = 'grab';
    } else if (this.hoverId || this.hoverConnectionId) {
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
    // Synchronize Liquid Glass buttons 1:1 with every drawn canvas frame (native 60–240Hz VSync, 0-frame lag).
    if (this.forceBackdropNotify) {
      this.forceBackdropNotify = false;
      notifyGlassBackdropChanged();
      return;
    }
    notifyGlassBackdropChanged(occupied);
  }

  private draw(): void {
    const g = this.ctx;
    const pal = this.palette;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = pal.bg;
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
      g.strokeStyle = isLit ? pal.relationLit : pal.relationRest;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(cx, cy);
      g.stroke();
    }
    // 1b. Provenance threads between selected/hovered Creative Direction cards and their cited sources
    for (let i = 0; i < visible.length; i++) {
      const it = visible[i];
      const attrs = it.creativeDirection?.attributions;
      if (!attrs || attrs.length === 0) continue;
      if (!this.selectedIds.has(it.id) && this.hoverId !== it.id) continue;
      const cPos = this.getEffectivePosition(it);
      const [cx, cy] = worldToScreen(cPos.x, cPos.y + it.height * 0.5, this.cam, this.vw, this.vh);
      const seen = new Set<string>();
      for (const attr of attrs) {
        if (!attr.sourceReferenceId || seen.has(attr.sourceReferenceId)) continue;
        seen.add(attr.sourceReferenceId);
        const src = this.itemById.get(attr.sourceReferenceId);
        if (!src) continue;
        const pPos = this.getEffectivePosition(src);
        const [px, py] = worldToScreen(pPos.x + src.width, pPos.y + src.height * 0.5, this.cam, this.vw, this.vh);
        g.strokeStyle = pal.provenanceThread;
        g.setLineDash([4, 4]);
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(cx, cy);
        g.stroke();
      }
    }
    this.drawConnections();
    g.setLineDash([]);
    g.restore();

    // 2. Partition normal vs. actively dragged items so dragged items float smoothly above peers
    const normalItems: ReferenceItem[] = [];
    const liftedItems: ReferenceItem[] = [];

    for (let i = 0; i < visible.length; i++) {
      const it = visible[i];
      if (this.mode === 'drag' && !it.frame && this.dragStartPositions.has(it.id)) {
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
      this.ensureMcpRenderLoaded()?.renderDragOverlays(g, this.snapGuides, null, this.cam, this.vw, this.vh, pal);
    }

    for (let i = 0; i < liftedItems.length; i++) {
      this.drawReference(liftedItems[i], true);
    }

    // 3b. Connection ports & live draft curve (drag-to-connect or click-to-link)
    if (this.mcpRenderMod && !this.callbacks.drawRelations && (this.mode === 'idle' || this.mode === 'connect')) {
      this.mcpRenderMod.renderPortsOverlay({
        ctx: g,
        itemById: this.itemById,
        getPos: (it) => this.getEffectivePosition(it),
        cam: this.cam,
        vw: this.vw,
        vh: this.vh,
        dark: this.theme === 'dark',
        connectDraft: this.connectDraft,
        hoverPort: this.hoverPort,
        hoverId: this.hoverId,
        selectedIds: this.selectedIds,
      });
    }

    // 4. Multi-select marquee rectangle
    if (this.mode === 'marquee' && this.marqueeRect) {
      this.ensureMcpRenderLoaded()?.renderDragOverlays(g, [], this.marqueeRect, this.cam, this.vw, this.vh, pal);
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
    this.callbacks.onFrameTransform?.(
      this.cam,
      this.vw,
      this.vh,
      this.dragCurrentPositions,
      this.mode === 'connect' ? 'idle' : this.mode,
    );
  }

  private ensureMcpRenderLoaded(): typeof import('./mcpCanvasRender') | null {
    if (this.mcpRenderMod) return this.mcpRenderMod;
    if (!this.mcpRenderLoading) {
      this.mcpRenderLoading = true;
      void import('./mcpCanvasRender').then((mod) => {
        this.mcpRenderMod = mod;
        if (!this.destroyed) {
          this.unsubscribeCadPosters = mod.subscribeCadPosters(() => {
            if (!this.destroyed) this.markDirty();
          });
          this.markDirty();
        }
      });
    }
    return null;
  }

  private drawConnections(): void {
    if (this.connections.length === 0) return;
    const mod = this.ensureMcpRenderLoaded();
    if (!mod) return;
    mod.renderCanvasConnections({
      ctx: this.ctx,
      connections: this.connections,
      itemById: this.itemById,
      getEffectivePosition: (item) => this.getEffectivePosition(item),
      cam: this.cam,
      vw: this.vw,
      vh: this.vh,
      selectedIds: this.selectedIds,
      hoverId: this.hoverId,
      selectedConnectionId: this.selectedConnectionId,
      hoverConnectionId: this.hoverConnectionId,
      dark: this.theme === 'dark',
      bgColor: this.palette.bg,
    });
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

    if (item.frame) {
      let count = 0;
      for (const ch of this.items) {
        if (ch.id === item.id || ch.frame) continue;
        const cx = ch.x + ch.width / 2;
        const cy = ch.y + ch.height / 2;
        if (cx >= pos.x && cx <= pos.x + item.width && cy >= pos.y && cy <= pos.y + item.height) count++;
      }
      g.save();
      g.globalAlpha = alpha;
      this.ensureMcpRenderLoaded()?.renderSpatialFrame(
        g, item, sx, sy, sw, sh, this.cam.z, this.theme === 'dark', isSelected, isHovered, count, this.palette,
      );
      g.restore();
      return;
    }

    const isCardSurface = item.kind !== 'folder';
    const cardR = isCardSurface
      ? Math.min(Math.min(sw, sh) * 0.22, Math.max(4, Math.min(18, Math.round(16 * Math.min(1.12, Math.max(0.42, this.cam.z))))))
      : 0;

    // Soft ambient floating shadow matching Relic's floating glass cards & prompt bar
    if (isCardSurface && sw > 24 && sh > 20) {
      const restShadow = item.kind === 'image' || item.kind === 'video' ? 0.22 : 0.42;
      const shadowAlpha = isDragging ? 0.95 : isSelected ? 0.76 : isHovered ? 0.58 : restShadow;
      this.ensureMcpRenderLoaded()?.renderNineSliceShadow(
        g, sx, sy, sw, sh, shadowAlpha * alpha, this.palette.shadowColor,
      );
    }

    g.save();
    g.globalAlpha = alpha;

    // Clip non-folder cards cleanly to concentric rounded corners
    if (isCardSurface && cardR > 0.5) {
      g.save();
      g.beginPath();
      g.roundRect(sx, sy, sw, sh, cardR);
      g.clip();
    }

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

    if (isCardSurface && cardR > 0.5) {
      g.restore();
    }

    // Folders have their own permanent label and selection treatment.
    if (this.callbacks.drawRelations || item.kind === 'folder') {
      g.restore();
      return;
    }
    const pal = this.palette;
    g.strokeStyle = pal.imageOutline;
    g.lineWidth = 1;
    g.beginPath();
    g.roundRect(sx + 0.5, sy + 0.5, Math.max(0, sw - 1), Math.max(0, sh - 1), cardR);
    g.stroke();

    // Subtle specular top highlight matching Relic's floating glass cards
    if (sw > 44 && sh > 32 && item.kind !== 'image' && item.kind !== 'video') {
      g.strokeStyle = pal.topSheen;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(sx + cardR + 1, sy + 1.25);
      g.lineTo(sx + sw - cardR - 1, sy + 1.25);
      g.stroke();
    }

    // Selection or Hover outline following exact concentric card radius
    if (isSelected) {
      g.strokeStyle = pal.selectionUnderlay;
      g.lineWidth = 4;
      g.beginPath();
      g.roundRect(sx - 1.5, sy - 1.5, sw + 3, sh + 3, cardR + 1.5);
      g.stroke();

      g.strokeStyle = pal.accent;
      g.lineWidth = 1.5;
      g.beginPath();
      g.roundRect(sx - 1, sy - 1, sw + 2, sh + 2, cardR + 1);
      g.stroke();
    } else if (isHovered) {
      g.strokeStyle = pal.hoverOutline;
      g.lineWidth = 1;
      g.beginPath();
      g.roundRect(sx - 0.5, sy - 0.5, sw + 1, sh + 1, cardR + 0.5);
      g.stroke();
    }

    // Subtle marked detail-region brackets on selected/hovered references
    if ((isSelected || isHovered) && item.detailRegions && item.detailRegions.length > 0 && sw > 48) {
      g.save();
      g.strokeStyle = pal.detailBracket;
      g.lineWidth = 1;
      g.setLineDash([3, 3]);
      for (const reg of item.detailRegions) {
        g.strokeRect(
          sx + reg.x * sw,
          sy + reg.y * sh,
          Math.max(4, reg.w * sw),
          Math.max(4, reg.h * sh),
        );
      }
      g.restore();
    }

    // Quiet floating caption revealed on hover (never cluttering the canvas at rest)
    if (isHovered && !isDragging && sw > 58 && this.cam.z > 0.22) {
      this.ensureMcpRenderLoaded()?.renderHoverCaption(g, item, sx, sy + sh + 6, sw, this.palette);
    }

    g.restore();
  }

  private drawImageItem(item: ReferenceItem, x: number, y: number, w: number, h: number): void {
    const g = this.ctx;
    const pal = this.palette;
    const entry = this.resolveBitmap(item, w);
    const source = entry ? selectMipmapSource(entry, w) : null;

    if (source) {
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = w > 180 ? 'high' : 'medium';
      g.drawImage(source as CanvasImageSource, x, y, w, h);
    } else {
      const mod = this.ensureMcpRenderLoaded();
      if (mod) {
        mod.renderImagePlaceholder(g, item, x, y, w, h, this.cam.z, Boolean(entry?.failed), pal);
      } else {
        g.fillStyle = pal.placeholder;
        g.fillRect(x, y, w, h);
      }
    }
  }

  private drawWebsiteItem(item: ReferenceItem, x: number, y: number, w: number, h: number): void {
    const entry = this.resolveBitmap(item, w);
    const source = entry ? (selectMipmapSource(entry, w) as CanvasImageSource | null) : null;
    const mod = this.ensureMcpRenderLoaded();
    if (mod) {
      mod.renderWebsiteCard(this.ctx, item, x, y, w, h, this.cam.z, source, this.palette);
    } else {
      this.ctx.fillStyle = this.palette.surfaceWeb;
      this.ctx.fillRect(x, y, w, h);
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
    const previewSec =
      activePreview && this.hoverId === item.id && this.hoverScrubSec !== null
        ? this.hoverScrubSec
        : item.video?.currentPreviewSec ?? 1.8;
    const entry = item.video?.syntheticPreset ? null : this.resolveBitmap(item, w);
    const source = entry ? (selectMipmapSource(entry, w) as CanvasImageSource | null) : null;
    const mod = this.ensureMcpRenderLoaded();
    if (mod) {
      mod.renderVideoCard(
        this.ctx,
        item,
        x,
        y,
        w,
        h,
        this.cam.z,
        previewSec,
        activePreview,
        source,
        this.palette.placeholder,
        () => {
          if (!this.destroyed) this.markDirty();
        },
      );
    } else {
      this.ctx.fillStyle = this.palette.placeholder;
      this.ctx.fillRect(x, y, w, h);
    }
  }

  private drawTypographyItem(item: ReferenceItem, x: number, y: number, w: number, h: number): void {
    const mod = this.ensureMcpRenderLoaded();
    if (!mod) {
      this.ctx.fillStyle = this.palette.surfaceType;
      this.ctx.fillRect(x, y, w, h);
      return;
    }
    mod.renderTypographyCard(this.ctx, item, x, y, w, h, this.theme === 'dark', this.palette);
  }

  private drawArticleItem(item: ReferenceItem, x: number, y: number, w: number, h: number): void {
    const mod = this.ensureMcpRenderLoaded();
    if (!mod) {
      this.ctx.fillStyle = this.palette.surfaceArticle;
      this.ctx.fillRect(x, y, w, h);
      return;
    }
    mod.renderArticleCard(this.ctx, item, x, y, w, h, this.palette);
  }

  private drawNoteItem(item: ReferenceItem, x: number, y: number, w: number, h: number): void {
    const mod = this.ensureMcpRenderLoaded();
    if (!mod) {
      this.ctx.fillStyle = this.palette.surfaceNote;
      this.ctx.fillRect(x, y, w, h);
      return;
    }
    mod.renderNoteCard(this.ctx, item, x, y, w, h, this.cam.z, this.theme === 'dark', this.palette);
  }

  private folderArt?: HTMLImageElement;

  private drawFolderItem(item: ReferenceItem, x: number, y: number, w: number, h: number, selected: boolean): void {
    if (!this.folderArt) {
      const art = new Image();
      art.onload = () => { if (!this.destroyed) this.markDirty(); };
      art.src = '/assets/rare-folder.svg';
      this.folderArt = art;
    }
    const mod = this.ensureMcpRenderLoaded();
    if (mod) mod.renderFolderCard(this.ctx, item, x, y, w, h, selected, this.folderArt, this.palette);
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}
