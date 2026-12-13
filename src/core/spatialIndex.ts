import type { ReferenceItem, SnapGuide, WorldRect } from '../types/relic';
import { FlatSpatialIndex } from '../runtime/spatialSoa';

const OVERLAY_COMPACT_THRESHOLD = 128;

/**
 * Unified spatial index adapter over the single canonical FlatSpatialIndex (SoA Hilbert BVH)
 * plus a tiny O(1) live mutation overlay so single-item drags/edits take microseconds (< 0.01 ms)
 * at 100k+ items without maintaining a second R-tree implementation.
 */
export class SpatialIndex {
  private readonly nodeSize: number;
  private flat = new FlatSpatialIndex(0, 16);
  private baseItems: ReferenceItem[] = [];
  private baseSlotById = new Map<string, number>();
  private removedBaseSlots = new Set<number>();
  private overlay = new Map<string, ReferenceItem>();
  private allById = new Map<string, ReferenceItem>();

  constructor(nodeSize = 16) {
    this.nodeSize = nodeSize >= 4 && nodeSize <= 64 ? nodeSize : 16;
  }

  get size(): number {
    return this.allById.size;
  }

  clear(): void {
    this.flat = new FlatSpatialIndex(0, this.nodeSize);
    this.baseItems = [];
    this.baseSlotById.clear();
    this.removedBaseSlots.clear();
    this.overlay.clear();
    this.allById.clear();
  }

  rebuild(list: readonly ReferenceItem[]): void {
    this.clear();
    const count = list.length;
    if (count === 0) return;

    const flat = new FlatSpatialIndex(count, this.nodeSize);
    this.baseItems = new Array(count);
    for (let i = 0; i < count; i++) {
      const it = list[i];
      this.baseItems[i] = it;
      this.baseSlotById.set(it.id, i);
      this.allById.set(it.id, it);
      flat.add(it.x, it.y, it.x + it.width, it.y + it.height);
    }
    flat.finish();
    this.flat = flat;
  }

  sync(list: readonly ReferenceItem[]): void {
    if (this.allById.size === 0) return this.rebuild(list);
    if (list.length === 0) return this.clear();

    const changed: ReferenceItem[] = [];
    let newCount = 0;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const prev = this.allById.get(it.id);
      if (!prev) {
        newCount += 1;
        changed.push(it);
      } else if (prev !== it) {
        if (prev.x !== it.x || prev.y !== it.y || prev.width !== it.width || prev.height !== it.height) {
          changed.push(it);
        } else {
          this.allById.set(it.id, it);
          const slot = this.baseSlotById.get(it.id);
          if (slot !== undefined && !this.removedBaseSlots.has(slot)) this.baseItems[slot] = it;
          else this.overlay.set(it.id, it);
        }
      }
    }

    const expectedDeleted = this.allById.size + newCount - list.length;
    const toDelete: string[] = [];
    if (expectedDeleted > 0) {
      const nextIds = new Set<string>();
      for (let i = 0; i < list.length; i++) nextIds.add(list[i].id);
      for (const id of this.allById.keys()) {
        if (!nextIds.has(id)) toDelete.push(id);
      }
    }

    if (list.length > 64 && changed.length + toDelete.length > list.length * 0.4) {
      return this.rebuild(list);
    }
    for (let i = 0; i < toDelete.length; i++) this.remove(toDelete[i]);
    for (let i = 0; i < changed.length; i++) this.upsert(changed[i]);
  }

  upsert(item: ReferenceItem): void {
    const prev = this.allById.get(item.id);
    if (prev && prev.x === item.x && prev.y === item.y && prev.width === item.width && prev.height === item.height) {
      this.allById.set(item.id, item);
      const slot = this.baseSlotById.get(item.id);
      if (slot !== undefined && !this.removedBaseSlots.has(slot)) this.baseItems[slot] = item;
      else this.overlay.set(item.id, item);
      return;
    }

    const slot = this.baseSlotById.get(item.id);
    if (slot !== undefined) this.removedBaseSlots.add(slot);
    this.overlay.set(item.id, item);
    this.allById.set(item.id, item);

    if (this.overlay.size > OVERLAY_COMPACT_THRESHOLD && this.overlay.size > this.allById.size * 0.05) {
      this.rebuild(Array.from(this.allById.values()));
    }
  }

  remove(id: string): void {
    if (!this.allById.delete(id)) return;
    this.overlay.delete(id);
    const slot = this.baseSlotById.get(id);
    if (slot !== undefined) this.removedBaseSlots.add(slot);
  }

  queryViewport(minX: number, minY: number, maxX: number, maxY: number): ReferenceItem[] {
    if (this.allById.size === 0) return [];
    const results: ReferenceItem[] = [];
    const baseHits = this.flat.search(minX, minY, maxX, maxY);
    for (let i = 0; i < baseHits.length; i++) {
      const slot = baseHits[i];
      if (!this.removedBaseSlots.has(slot)) results.push(this.baseItems[slot]);
    }
    if (this.overlay.size > 0) {
      for (const it of this.overlay.values()) {
        if (it.x <= maxX && it.x + it.width >= minX && it.y <= maxY && it.y + it.height >= minY) {
          results.push(it);
        }
      }
    }
    results.sort((a, b) => a.zIndex - b.zIndex);
    return results;
  }

  queryPoint(wx: number, wy: number, padding = 0): ReferenceItem | null {
    const candidates = this.queryViewport(wx - padding, wy - padding, wx + padding, wy + padding);
    for (let i = candidates.length - 1; i >= 0; i--) {
      const it = candidates[i];
      if (wx >= it.x - padding && wx <= it.x + it.width + padding && wy >= it.y - padding && wy <= it.y + it.height + padding) {
        return it;
      }
    }
    return null;
  }

  queryRect(minX: number, minY: number, maxX: number, maxY: number): ReferenceItem[] {
    return this.queryViewport(minX, minY, maxX, maxY);
  }
}

export interface SnapResult {
  dx: number;
  dy: number;
  guides: SnapGuide[];
}

export function computeSnapGuides(
  movingRect: WorldRect,
  movingIds: ReadonlySet<string>,
  candidates: readonly ReferenceItem[],
  thresholdWorld: number,
): SnapResult {
  let bestDx = 0;
  let bestDistX = thresholdWorld;
  let guideX: SnapGuide | null = null;
  let bestDy = 0;
  let bestDistY = thresholdWorld;
  let guideY: SnapGuide | null = null;

  const mXs = [movingRect.x, movingRect.x + movingRect.width / 2, movingRect.x + movingRect.width];
  const mYs = [movingRect.y, movingRect.y + movingRect.height / 2, movingRect.y + movingRect.height];

  for (let i = 0; i < candidates.length; i++) {
    const o = candidates[i];
    if (movingIds.has(o.id)) continue;
    const oXs = [o.x, o.x + o.width / 2, o.x + o.width];
    const oYs = [o.y, o.y + o.height / 2, o.y + o.height];
    for (let a = 0; a < 3; a++) {
      for (let b = 0; b < 3; b++) {
        const dx = oXs[b] - mXs[a];
        if (Math.abs(dx) < bestDistX) {
          bestDistX = Math.abs(dx);
          bestDx = dx;
          guideX = { axis: 'x', pos: oXs[b], from: Math.min(mYs[0], o.y) - 16, to: Math.max(mYs[2], o.y + o.height) + 16 };
        }
        const dy = oYs[b] - mYs[a];
        if (Math.abs(dy) < bestDistY) {
          bestDistY = Math.abs(dy);
          bestDy = dy;
          guideY = { axis: 'y', pos: oYs[b], from: Math.min(mXs[0], o.x) - 16, to: Math.max(mXs[2], o.x + o.width) + 16 };
        }
      }
    }
  }
  const guides: SnapGuide[] = [];
  if (guideX) guides.push(guideX);
  if (guideY) guides.push(guideY);
  return { dx: bestDx, dy: bestDy, guides };
}
