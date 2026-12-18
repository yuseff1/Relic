import type { ReferenceItem, SpatialFrameTint } from '../types/relic';

export type AlignMode = 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom';
export type DistributeAxis = 'horizontal' | 'vertical';

export function isSpatialFrame(item: ReferenceItem): boolean {
  return Boolean(item.frame);
}

/**
 * Returns IDs of all non-frame items whose center sits inside `frame`'s bounds
 * (or that explicitly reference `parentFrameId === frame.id`).
 */
export function getFrameMemberIds(
  frame: ReferenceItem,
  allItems: readonly ReferenceItem[],
): string[] {
  const fx1 = frame.x;
  const fy1 = frame.y;
  const fx2 = frame.x + frame.width;
  const fy2 = frame.y + frame.height;
  const out: string[] = [];
  for (const it of allItems) {
    if (it.id === frame.id || isSpatialFrame(it)) continue;
    if (it.parentFrameId === frame.id) {
      out.push(it.id);
      continue;
    }
    const cx = it.x + it.width / 2;
    const cy = it.y + it.height / 2;
    if (cx >= fx1 && cx <= fx2 && cy >= fy1 && cy <= fy2) {
      out.push(it.id);
    }
  }
  return out;
}

/**
 * Computes a clean bounding box wrapping `targets` with generous frame padding
 * and a top header strip so the frame title never collides with cards.
 */
export function computeFrameBoundsForItems(
  targets: readonly ReferenceItem[],
  padding = 36,
  headerBand = 42,
): { x: number; y: number; width: number; height: number } {
  if (targets.length === 0) {
    return { x: -240, y: -160, width: 520, height: 360 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const it of targets) {
    minX = Math.min(minX, it.x);
    minY = Math.min(minY, it.y);
    maxX = Math.max(maxX, it.x + it.width);
    maxY = Math.max(maxY, it.y + it.height);
  }
  return {
    x: Math.round(minX - padding),
    y: Math.round(minY - padding - headerBand),
    width: Math.max(320, Math.round(maxX - minX + padding * 2)),
    height: Math.max(220, Math.round(maxY - minY + padding * 2 + headerBand)),
  };
}

export function buildSpatialFrameItem(params: {
  id: string;
  workspaceId: string;
  folderId?: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  tint?: SpatialFrameTint;
  minZIndex: number;
  now?: number;
}): ReferenceItem {
  const now = params.now ?? Date.now();
  const label = params.label.trim() || 'Untitled Frame';
  return {
    id: params.id,
    workspaceId: params.workspaceId,
    folderId: params.folderId,
    kind: 'note',
    title: label,
    note: '',
    tags: ['frame'],
    x: Math.round(params.x),
    y: Math.round(params.y),
    width: Math.max(280, Math.round(params.width)),
    height: Math.max(180, Math.round(params.height)),
    naturalWidth: Math.max(280, Math.round(params.width)),
    naturalHeight: Math.max(180, Math.round(params.height)),
    // Always place frames behind regular content cards
    zIndex: Math.min(-10, params.minZIndex - 1),
    frame: {
      label,
      tint: params.tint ?? 'neutral',
      padding: 36,
    },
    provenance: {
      capturedAt: now,
      archiveStatus: 'archived-local',
    },
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Aligns selected items cleanly along left/center/right/top/middle/bottom edge.
 * Returns a new items array (unchanged if < 2 targets).
 */
export function alignItems(
  items: readonly ReferenceItem[],
  selectedIds: readonly string[],
  mode: AlignMode,
): ReferenceItem[] {
  const sel = new Set(selectedIds);
  const targets = items.filter((it) => sel.has(it.id) && !isSpatialFrame(it));
  if (targets.length < 2) return [...items];

  const minX = Math.min(...targets.map((t) => t.x));
  const maxX = Math.max(...targets.map((t) => t.x + t.width));
  const midX = (minX + maxX) / 2;

  const minY = Math.min(...targets.map((t) => t.y));
  const maxY = Math.max(...targets.map((t) => t.y + t.height));
  const midY = (minY + maxY) / 2;

  const now = Date.now();
  return items.map((it) => {
    if (!sel.has(it.id) || isSpatialFrame(it)) return it;
    let x = it.x;
    let y = it.y;
    if (mode === 'left') x = Math.round(minX);
    else if (mode === 'center-x') x = Math.round(midX - it.width / 2);
    else if (mode === 'right') x = Math.round(maxX - it.width);
    else if (mode === 'top') y = Math.round(minY);
    else if (mode === 'center-y') y = Math.round(midY - it.height / 2);
    else if (mode === 'bottom') y = Math.round(maxY - it.height);
    if (x === it.x && y === it.y) return it;
    return { ...it, x, y, updatedAt: now };
  });
}

/**
 * Distributes 3+ selected items with equal spacing between outermost edges.
 */
export function distributeItems(
  items: readonly ReferenceItem[],
  selectedIds: readonly string[],
  axis: DistributeAxis,
): ReferenceItem[] {
  const sel = new Set(selectedIds);
  const targets = items.filter((it) => sel.has(it.id) && !isSpatialFrame(it));
  if (targets.length < 3) return [...items];

  const ordered = [...targets].sort((a, b) =>
    axis === 'horizontal' ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x,
  );

  const updates = new Map<string, { x: number; y: number }>();
  if (axis === 'horizontal') {
    const start = ordered[0].x;
    const end = ordered[ordered.length - 1].x + ordered[ordered.length - 1].width;
    const totalW = ordered.reduce((acc, it) => acc + it.width, 0);
    const gap = Math.max(16, (end - start - totalW) / (ordered.length - 1));
    let cursor = start;
    for (const it of ordered) {
      updates.set(it.id, { x: Math.round(cursor), y: it.y });
      cursor += it.width + gap;
    }
  } else {
    const start = ordered[0].y;
    const end = ordered[ordered.length - 1].y + ordered[ordered.length - 1].height;
    const totalH = ordered.reduce((acc, it) => acc + it.height, 0);
    const gap = Math.max(16, (end - start - totalH) / (ordered.length - 1));
    let cursor = start;
    for (const it of ordered) {
      updates.set(it.id, { x: it.x, y: Math.round(cursor) });
      cursor += it.height + gap;
    }
  }

  const now = Date.now();
  return items.map((it) => {
    const pos = updates.get(it.id);
    if (!pos) return it;
    return { ...it, x: pos.x, y: pos.y, updatedAt: now };
  });
}

/**
 * Arranges selected items into a crisp reading-order grid preserving visual origin.
 */
export function tidyItemsGrid(
  items: readonly ReferenceItem[],
  selectedIds: readonly string[],
  gap = 24,
): ReferenceItem[] {
  const sel = new Set(selectedIds);
  const targets = items.filter((it) => sel.has(it.id) && !isSpatialFrame(it));
  if (targets.length < 2) return [...items];

  const originX = Math.min(...targets.map((t) => t.x));
  const originY = Math.min(...targets.map((t) => t.y));
  const cols = Math.min(4, Math.max(2, Math.ceil(Math.sqrt(targets.length))));

  // Reading order (top-to-bottom bands, then left-to-right)
  const avgH = targets.reduce((s, t) => s + t.height, 0) / targets.length;
  const band = Math.max(80, avgH * 0.55);
  const ordered = [...targets].sort((a, b) => {
    const rowA = Math.round(a.y / band);
    const rowB = Math.round(b.y / band);
    if (rowA !== rowB) return rowA - rowB;
    return a.x - b.x;
  });

  const updates = new Map<string, { x: number; y: number }>();
  let curY = originY;
  for (let i = 0; i < ordered.length; i += cols) {
    const row = ordered.slice(i, i + cols);
    let curX = originX;
    let rowMaxH = 0;
    for (const it of row) {
      updates.set(it.id, { x: Math.round(curX), y: Math.round(curY) });
      curX += it.width + gap;
      rowMaxH = Math.max(rowMaxH, it.height);
    }
    curY += rowMaxH + gap;
  }

  const now = Date.now();
  return items.map((it) => {
    const pos = updates.get(it.id);
    if (!pos) return it;
    return { ...it, x: pos.x, y: pos.y, updatedAt: now };
  });
}
