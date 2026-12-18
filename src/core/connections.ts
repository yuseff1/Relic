import type { CanvasConnection, ReferenceItem } from '../types/relic';

export interface Point2D {
  x: number;
  y: number;
}

export interface BezierEdgeGeometry {
  start: Point2D;
  cp1: Point2D;
  cp2: Point2D;
  end: Point2D;
  mid: Point2D;
  endAngle: number;
  startAngle: number;
}

export type PortSide = 'left' | 'right' | 'top' | 'bottom';

export interface BoxBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function portPoint(b: BoxBounds, side: PortSide): Point2D {
  switch (side) {
    case 'left':
      return { x: b.x, y: b.y + b.height / 2 };
    case 'right':
      return { x: b.x + b.width, y: b.y + b.height / 2 };
    case 'top':
      return { x: b.x + b.width / 2, y: b.y };
    case 'bottom':
      return { x: b.x + b.width / 2, y: b.y + b.height };
  }
}

export function getItemPorts(b: BoxBounds): Array<{ side: PortSide; x: number; y: number }> {
  return [
    { side: 'top', ...portPoint(b, 'top') },
    { side: 'right', ...portPoint(b, 'right') },
    { side: 'bottom', ...portPoint(b, 'bottom') },
    { side: 'left', ...portPoint(b, 'left') },
  ];
}

export function hitTestItemPort(
  wx: number,
  wy: number,
  itemId: string,
  bounds: BoxBounds,
  radiusWorld: number,
): { itemId: string; side: PortSide; x: number; y: number } | null {
  const ports = getItemPorts(bounds);
  let best: { itemId: string; side: PortSide; x: number; y: number; d: number } | null = null;
  for (const p of ports) {
    const d = Math.hypot(wx - p.x, wy - p.y);
    if (d <= radiusWorld && (!best || d < best.d)) {
      best = { itemId, side: p.side, x: p.x, y: p.y, d };
    }
  }
  return best ? { itemId: best.itemId, side: best.side, x: best.x, y: best.y } : null;
}

function outwardNormal(side: PortSide): Point2D {
  switch (side) {
    case 'left':
      return { x: -1, y: 0 };
    case 'right':
      return { x: 1, y: 0 };
    case 'top':
      return { x: 0, y: -1 };
    case 'bottom':
      return { x: 0, y: 1 };
  }
}

/**
 * Picks clean orthogonal edge ports between two boxes and computes a smooth
 * architectural cubic Bézier curve (plus midpoint and tangent angles for arrows).
 */
export function computeConnectionGeometry(source: BoxBounds, target: BoxBounds): BezierEdgeGeometry {
  const scx = source.x + source.width / 2;
  const scy = source.y + source.height / 2;
  const tcx = target.x + target.width / 2;
  const tcy = target.y + target.height / 2;
  const dx = tcx - scx;
  const dy = tcy - scy;

  let sourceSide: PortSide;
  let targetSide: PortSide;

  // Prefer horizontal flow (left -> right) when horizontal separation dominates or overlaps vertically
  if (Math.abs(dx) >= Math.abs(dy) * 0.72) {
    sourceSide = dx >= 0 ? 'right' : 'left';
    targetSide = dx >= 0 ? 'left' : 'right';
  } else {
    sourceSide = dy >= 0 ? 'bottom' : 'top';
    targetSide = dy >= 0 ? 'top' : 'bottom';
  }

  const start = portPoint(source, sourceSide);
  const end = portPoint(target, targetSide);
  const dist = Math.hypot(end.x - start.x, end.y - start.y);
  const handle = Math.max(36, Math.min(180, dist * 0.42));

  const n1 = outwardNormal(sourceSide);
  const n2 = outwardNormal(targetSide);

  const cp1: Point2D = { x: start.x + n1.x * handle, y: start.y + n1.y * handle };
  const cp2: Point2D = { x: end.x + n2.x * handle, y: end.y + n2.y * handle };

  // Cubic Bézier midpoint at t = 0.5
  const mid: Point2D = {
    x: 0.125 * start.x + 0.375 * cp1.x + 0.375 * cp2.x + 0.125 * end.x,
    y: 0.125 * start.y + 0.375 * cp1.y + 0.375 * cp2.y + 0.125 * end.y,
  };

  // End tangent direction (from cp2 -> end) for arrowhead
  const endAngle = Math.atan2(end.y - cp2.y, end.x - cp2.x);
  const startAngle = Math.atan2(start.y - cp1.y, start.x - cp1.x);

  return { start, cp1, cp2, end, mid, endAngle, startAngle };
}

export function computeDraftConnectionGeometry(
  source: BoxBounds,
  sourceSide: PortSide | null,
  cursorWorld: Point2D,
  targetBox?: BoxBounds | null,
): BezierEdgeGeometry {
  if (targetBox) {
    return computeConnectionGeometry(source, targetBox);
  }
  const scx = source.x + source.width / 2;
  const scy = source.y + source.height / 2;
  const dx = cursorWorld.x - scx;
  const dy = cursorWorld.y - scy;
  const side: PortSide =
    sourceSide ??
    (Math.abs(dx) >= Math.abs(dy) * 0.72 ? (dx >= 0 ? 'right' : 'left') : dy >= 0 ? 'bottom' : 'top');
  const start = portPoint(source, side);
  const end = cursorWorld;
  const dist = Math.hypot(end.x - start.x, end.y - start.y);
  const handle = Math.max(28, Math.min(160, dist * 0.4));
  const n1 = outwardNormal(side);
  const cp1: Point2D = { x: start.x + n1.x * handle, y: start.y + n1.y * handle };
  const cp2: Point2D = { x: end.x - (end.x - start.x) * 0.25, y: end.y - (end.y - start.y) * 0.25 };
  const mid: Point2D = {
    x: 0.125 * start.x + 0.375 * cp1.x + 0.375 * cp2.x + 0.125 * end.x,
    y: 0.125 * start.y + 0.375 * cp1.y + 0.375 * cp2.y + 0.125 * end.y,
  };
  const endAngle = Math.atan2(end.y - cp2.y, end.x - cp2.x);
  const startAngle = Math.atan2(start.y - cp1.y, start.x - cp1.x);
  return { start, cp1, cp2, end, mid, endAngle, startAngle };
}

function pointToSegmentDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / lenSq));
  return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}

function evalCubic(geom: BezierEdgeGeometry, t: number): Point2D {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * geom.start.x + 3 * mt2 * t * geom.cp1.x + 3 * mt * t2 * geom.cp2.x + t2 * t * geom.end.x,
    y: mt2 * mt * geom.start.y + 3 * mt2 * t * geom.cp1.y + 3 * mt * t2 * geom.cp2.y + t2 * t * geom.end.y,
  };
}

export function hitTestConnection(
  wx: number,
  wy: number,
  connections: readonly CanvasConnection[],
  itemById: ReadonlyMap<string, ReferenceItem>,
  getPos: (item: ReferenceItem) => { x: number; y: number },
  toleranceWorld: number,
): CanvasConnection | null {
  let best: { conn: CanvasConnection; d: number } | null = null;
  for (let i = connections.length - 1; i >= 0; i--) {
    const conn = connections[i];
    const src = itemById.get(conn.sourceId);
    const dst = itemById.get(conn.targetId);
    if (!src || !dst) continue;
    const sp = getPos(src);
    const dp = getPos(dst);
    const geom = computeConnectionGeometry(
      { x: sp.x, y: sp.y, width: src.width, height: src.height },
      { x: dp.x, y: dp.y, width: dst.width, height: dst.height },
    );

    // Quick bounding box reject
    const pad = toleranceWorld + 24;
    const minX = Math.min(geom.start.x, geom.cp1.x, geom.cp2.x, geom.end.x) - pad;
    const maxX = Math.max(geom.start.x, geom.cp1.x, geom.cp2.x, geom.end.x) + pad;
    const minY = Math.min(geom.start.y, geom.cp1.y, geom.cp2.y, geom.end.y) - pad;
    const maxY = Math.max(geom.start.y, geom.cp1.y, geom.cp2.y, geom.end.y) + pad;
    if (wx < minX || wx > maxX || wy < minY || wy > maxY) continue;

    // Label pill midpoint hit
    if (conn.label) {
      const labelDist = Math.hypot((wx - geom.mid.x) * 0.55, wy - geom.mid.y);
      if (labelDist <= toleranceWorld + 12 && (!best || labelDist < best.d)) {
        best = { conn, d: labelDist };
        continue;
      }
    }

    let prev = geom.start;
    let minD = Infinity;
    const steps = 18;
    for (let s = 1; s <= steps; s++) {
      const cur = evalCubic(geom, s / steps);
      const d = pointToSegmentDist(wx, wy, prev.x, prev.y, cur.x, cur.y);
      if (d < minD) minD = d;
      prev = cur;
    }
    if (minD <= toleranceWorld && (!best || minD < best.d)) {
      best = { conn, d: minD };
    }
  }
  return best?.conn ?? null;
}

export function reverseConnection(
  connections: readonly CanvasConnection[],
  connectionId: string,
): CanvasConnection[] {
  return connections.map((c) =>
    c.id === connectionId ? { ...c, sourceId: c.targetId, targetId: c.sourceId } : c,
  );
}

export function toggleConnectionStyle(
  connections: readonly CanvasConnection[],
  connectionId: string,
): CanvasConnection[] {
  return connections.map((c) =>
    c.id === connectionId ? { ...c, style: c.style === 'dashed' ? 'solid' : 'dashed' } : c,
  );
}

export function updateConnectionLabel(
  connections: readonly CanvasConnection[],
  connectionId: string,
  label: string,
): CanvasConnection[] {
  const clean = label.trim().slice(0, 48) || undefined;
  return connections.map((c) => (c.id === connectionId ? { ...c, label: clean } : c));
}

export function upsertConnection(
  existing: readonly CanvasConnection[],
  incoming: CanvasConnection,
): CanvasConnection[] {
  if (!incoming.sourceId || !incoming.targetId || incoming.sourceId === incoming.targetId) {
    return [...existing];
  }
  const dupIdx = existing.findIndex(
    (c) =>
      c.id === incoming.id ||
      (c.sourceId === incoming.sourceId &&
        c.targetId === incoming.targetId &&
        (c.folderId ?? '') === (incoming.folderId ?? '')),
  );
  if (dupIdx >= 0) {
    const next = [...existing];
    next[dupIdx] = { ...next[dupIdx], ...incoming };
    return next;
  }
  return [...existing, incoming];
}

export function pruneOrphanConnections(
  connections: readonly CanvasConnection[],
  validItemIds: ReadonlySet<string>,
): CanvasConnection[] {
  return connections.filter((c) => validItemIds.has(c.sourceId) && validItemIds.has(c.targetId));
}

export function removeConnectionsForIds(
  connections: readonly CanvasConnection[],
  itemIds: ReadonlySet<string>,
): CanvasConnection[] {
  return connections.filter((c) => !itemIds.has(c.sourceId) && !itemIds.has(c.targetId));
}

/**
 * Given 2+ selected items, connects them cleanly:
 * - If the last selected item (or any single live website window) is a clear destination,
 *   fans all other selected items into that destination;
 * - Otherwise chains them in spatial left-to-right order.
 */
export function buildSelectionConnections(
  selectedItems: readonly ReferenceItem[],
  workspaceId: string,
  folderId: string,
  makeId: (prefix: string) => string,
  label?: string,
): CanvasConnection[] {
  if (selectedItems.length < 2) return [];
  const now = Date.now();
  const liveTargets = selectedItems.filter((it) => Boolean(it.liveArtifact));
  if (liveTargets.length === 1 && selectedItems.length >= 2) {
    const target = liveTargets[0];
    return selectedItems
      .filter((it) => it.id !== target.id)
      .map((src) => ({
        id: makeId('edge'),
        workspaceId,
        folderId,
        sourceId: src.id,
        targetId: target.id,
        label: label ?? inferEdgeLabel(src, target),
        style: src.sketch ? 'dashed' : 'solid',
        arrow: 'end',
        createdBy: 'human-local',
        createdAt: now,
      }));
  }

  // Otherwise sort left-to-right and chain sequentially
  const ordered = [...selectedItems].sort((a, b) => a.x - b.x || a.y - b.y);
  const out: CanvasConnection[] = [];
  for (let i = 0; i < ordered.length - 1; i++) {
    const src = ordered[i];
    const dst = ordered[i + 1];
    out.push({
      id: makeId('edge'),
      workspaceId,
      folderId,
      sourceId: src.id,
      targetId: dst.id,
      label: label ?? inferEdgeLabel(src, dst),
      style: src.sketch ? 'dashed' : 'solid',
      arrow: 'end',
      createdBy: 'human-local',
      createdAt: now + i,
    });
  }
  return out;
}

export function inferEdgeLabel(src: ReferenceItem, dst: ReferenceItem): string {
  if (src.sketch && dst.liveArtifact) return 'wireframe';
  if (src.typography?.classification === 'Color swatch') return 'palette';
  if (src.kind === 'typography') return 'type scale';
  if (src.creativeDirection) return 'direction';
  if (dst.liveArtifact) return 'builds into';
  return 'informs';
}

const STORAGE_PREFIX = 'relic.connections.v1.';

export function loadWorkspaceConnections(workspaceId: string): CanvasConnection[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${workspaceId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c): c is CanvasConnection =>
        Boolean(c) &&
        typeof c.id === 'string' &&
        typeof c.sourceId === 'string' &&
        typeof c.targetId === 'string',
    );
  } catch {
    return [];
  }
}

export function saveWorkspaceConnections(workspaceId: string, connections: readonly CanvasConnection[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${workspaceId}`, JSON.stringify(connections));
  } catch {
    // ignore quota errors
  }
}
