import type { ReferenceItem, SnapGuide, WorldRect } from '../types/relic';

/**
 * Uniform spatial hash grid engineered for 100,000+ spatial references.
 * Keeps frustum culling and pointer hit-testing O(visible) instead of O(N).
 */
export class SpatialIndex {
  private readonly cellSize: number;
  private readonly cells = new Map<string, Set<string>>();
  private readonly itemCells = new Map<string, string[]>();
  private readonly items = new Map<string, ReferenceItem>();

  constructor(cellSize = 512) {
    this.cellSize = cellSize;
  }

  get size(): number {
    return this.items.size;
  }

  clear(): void {
    this.cells.clear();
    this.itemCells.clear();
    this.items.clear();
  }

  rebuild(list: readonly ReferenceItem[]): void {
    this.clear();
    for (let i = 0; i < list.length; i++) {
      this.upsert(list[i]);
    }
  }

  upsert(item: ReferenceItem): void {
    if (this.itemCells.has(item.id)) {
      this.remove(item.id);
    }
    this.items.set(item.id, item);
    const keys = this.computeCellKeys(item.x, item.y, item.x + item.width, item.y + item.height);
    this.itemCells.set(item.id, keys);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      let bucket = this.cells.get(key);
      if (!bucket) {
        bucket = new Set<string>();
        this.cells.set(key, bucket);
      }
      bucket.add(item.id);
    }
  }

  remove(id: string): void {
    const keys = this.itemCells.get(id);
    if (keys) {
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const bucket = this.cells.get(key);
        if (bucket) {
          bucket.delete(id);
          if (bucket.size === 0) {
            this.cells.delete(key);
          }
        }
      }
      this.itemCells.delete(id);
    }
    this.items.delete(id);
  }

  /**
   * Returns items intersecting the world rectangle [minX..maxX, minY..maxY], sorted by zIndex ascending.
   */
  queryViewport(minX: number, minY: number, maxX: number, maxY: number): ReferenceItem[] {
    if (this.items.size === 0) return [];
    const c0x = Math.floor(minX / this.cellSize);
    const c1x = Math.floor(maxX / this.cellSize);
    const c0y = Math.floor(minY / this.cellSize);
    const c1y = Math.floor(maxY / this.cellSize);

    // If zoomed extremely far out across thousands of cells, iterate items directly to avoid empty-cell loops
    const cellSpan = (c1x - c0x + 1) * (c1y - c0y + 1);
    const results: ReferenceItem[] = [];

    if (cellSpan > this.items.size * 2 && cellSpan > 256) {
      for (const item of this.items.values()) {
        if (
          item.x <= maxX &&
          item.x + item.width >= minX &&
          item.y <= maxY &&
          item.y + item.height >= minY
        ) {
          results.push(item);
        }
      }
    } else {
      const seen = new Set<string>();
      for (let cy = c0y; cy <= c1y; cy++) {
        for (let cx = c0x; cx <= c1x; cx++) {
          const bucket = this.cells.get(`${cx},${cy}`);
          if (!bucket) continue;
          for (const id of bucket) {
            if (seen.has(id)) continue;
            seen.add(id);
            const item = this.items.get(id);
            if (
              item &&
              item.x <= maxX &&
              item.x + item.width >= minX &&
              item.y <= maxY &&
              item.y + item.height >= minY
            ) {
              results.push(item);
            }
          }
        }
      }
    }

    results.sort((a, b) => a.zIndex - b.zIndex);
    return results;
  }

  /**
   * Hit-test a world point, returning the topmost (highest zIndex) reference under the pointer.
   */
  queryPoint(wx: number, wy: number, padding = 0): ReferenceItem | null {
    const candidates = this.queryViewport(
      wx - padding,
      wy - padding,
      wx + padding,
      wy + padding,
    );
    for (let i = candidates.length - 1; i >= 0; i--) {
      const it = candidates[i];
      if (
        wx >= it.x - padding &&
        wx <= it.x + it.width + padding &&
        wy >= it.y - padding &&
        wy <= it.y + it.height + padding
      ) {
        return it;
      }
    }
    return null;
  }

  queryRect(minX: number, minY: number, maxX: number, maxY: number): ReferenceItem[] {
    return this.queryViewport(minX, minY, maxX, maxY);
  }

  private computeCellKeys(minX: number, minY: number, maxX: number, maxY: number): string[] {
    const c0x = Math.floor(minX / this.cellSize);
    const c1x = Math.floor(maxX / this.cellSize);
    const c0y = Math.floor(minY / this.cellSize);
    const c1y = Math.floor(maxY / this.cellSize);
    const keys: string[] = [];
    for (let cy = c0y; cy <= c1y; cy++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        keys.push(`${cx},${cy}`);
      }
    }
    return keys;
  }
}

export interface SnapResult {
  dx: number;
  dy: number;
  guides: SnapGuide[];
}

/**
 * Computes subtle magnetic edge & center alignment guides against nearby non-moving items.
 */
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

  const mLeft = movingRect.x;
  const mCenterX = movingRect.x + movingRect.width / 2;
  const mRight = movingRect.x + movingRect.width;

  const mTop = movingRect.y;
  const mCenterY = movingRect.y + movingRect.height / 2;
  const mBottom = movingRect.y + movingRect.height;

  const mXs = [mLeft, mCenterX, mRight];
  const mYs = [mTop, mCenterY, mBottom];

  for (let i = 0; i < candidates.length; i++) {
    const other = candidates[i];
    if (movingIds.has(other.id)) continue;

    const oXs = [other.x, other.x + other.width / 2, other.x + other.width];
    const oYs = [other.y, other.y + other.height / 2, other.y + other.height];

    for (let a = 0; a < 3; a++) {
      for (let b = 0; b < 3; b++) {
        const diffX = oXs[b] - mXs[a];
        const absX = Math.abs(diffX);
        if (absX < bestDistX) {
          bestDistX = absX;
          bestDx = diffX;
          guideX = {
            axis: 'x',
            pos: oXs[b],
            from: Math.min(mTop, other.y) - 16,
            to: Math.max(mBottom, other.y + other.height) + 16,
          };
        }

        const diffY = oYs[b] - mYs[a];
        const absY = Math.abs(diffY);
        if (absY < bestDistY) {
          bestDistY = absY;
          bestDy = diffY;
          guideY = {
            axis: 'y',
            pos: oYs[b],
            from: Math.min(mLeft, other.x) - 16,
            to: Math.max(mRight, other.x + other.width) + 16,
          };
        }
      }
    }
  }

  const guides: SnapGuide[] = [];
  if (guideX) guides.push(guideX);
  if (guideY) guides.push(guideY);
  return { dx: bestDx, dy: bestDy, guides };
}
