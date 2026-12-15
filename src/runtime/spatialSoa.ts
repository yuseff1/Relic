/**
 * Canonical Contiguous TypedArray Structure-of-Arrays (SoA) Hilbert BVH.
 * Single spatial index backing both 1M-object runtime queries and CanvasEngine.
 * Uses precomputed Hilbert LUT + stable counting sort
 * on compact (key, index) arrays followed by a single sequential-write gather pass.
 */

let hilbert8Lut: Uint16Array | null = null;
let hilbert6Lut: Uint16Array | null = null;

function buildHilbertLut(order: number): Uint16Array {
  const n = 1 << order;
  const lut = new Uint16Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let rx = 0;
      let ry = 0;
      let d = 0;
      let px = x;
      let py = y;
      for (let s = n >> 1; s > 0; s >>= 1) {
        rx = (px & s) > 0 ? 1 : 0;
        ry = (py & s) > 0 ? 1 : 0;
        d += s * s * ((3 * rx) ^ ry);
        if (ry === 0) {
          if (rx === 1) {
            px = n - 1 - px;
            py = n - 1 - py;
          }
          const t = px;
          px = py;
          py = t;
        }
      }
      lut[(y << order) | x] = d;
    }
  }
  return lut;
}

function getHilbert8Lut(): Uint16Array {
  return (hilbert8Lut ??= buildHilbertLut(8));
}

function getHilbert6Lut(): Uint16Array {
  return (hilbert6Lut ??= buildHilbertLut(6));
}

export class FlatSpatialIndex {
  private readonly nodeSize: number;
  private readonly count: number;
  private readonly totalNodes: number;
  private boxes: Float64Array;
  private indices: Uint32Array;
  private rawBoxes: Float64Array | null;
  private writeBuf: Float64Array;
  private readonly levelBounds: number[] = [];
  private filled = 0;
  private globalMinX = Infinity;
  private globalMinY = Infinity;
  private globalMaxX = -Infinity;
  private globalMaxY = -Infinity;

  constructor(count: number, nodeSize = 16) {
    this.count = Math.max(0, count);
    this.nodeSize = Math.min(Math.max(4, nodeSize), 64);

    if (this.count === 0) {
      this.totalNodes = 0;
      this.boxes = new Float64Array(0);
      this.indices = new Uint32Array(0);
      this.rawBoxes = null;
      this.writeBuf = this.boxes;
      return;
    }

    let n = this.count;
    let totalNodes = n;
    this.levelBounds.push(n);
    while (n > 1) {
      n = Math.ceil(n / this.nodeSize);
      totalNodes += n;
      this.levelBounds.push(totalNodes);
    }

    this.totalNodes = totalNodes;
    if (this.count <= this.nodeSize) {
      this.boxes = new Float64Array(totalNodes * 4);
      this.indices = new Uint32Array(totalNodes);
      this.rawBoxes = null;
      this.writeBuf = this.boxes;
    } else {
      this.rawBoxes = new Float64Array(this.count * 4);
      this.boxes = new Float64Array(0);
      this.indices = new Uint32Array(0);
      this.writeBuf = this.rawBoxes;
    }
  }

  get size(): number {
    return this.filled;
  }

  get byteLength(): number {
    return (
      this.boxes.byteLength +
      this.indices.byteLength +
      (this.rawBoxes ? this.rawBoxes.byteLength : 0)
    );
  }

  add(minX: number, minY: number, maxX: number, maxY: number): number {
    const idx = this.filled;
    if (idx >= this.count) {
      throw new Error(`FlatSpatialIndex capacity exceeded (${this.count}).`);
    }
    const pos = idx * 4;
    const dst = this.writeBuf;
    dst[pos] = minX;
    dst[pos + 1] = minY;
    dst[pos + 2] = maxX;
    dst[pos + 3] = maxY;
    if (minX < this.globalMinX) this.globalMinX = minX;
    if (minY < this.globalMinY) this.globalMinY = minY;
    if (maxX > this.globalMaxX) this.globalMaxX = maxX;
    if (maxY > this.globalMaxY) this.globalMaxY = maxY;
    this.filled = idx + 1;
    return idx;
  }

  /**
   * Builds the packed Hilbert BVH in O(N) using stable counting sort
   * on compact index arrays + single sequential-write gather into the leaf slab.
   */
  finish(): void {
    const n = this.filled;
    if (n === 0) return;

    if (n <= this.nodeSize) {
      for (let i = 0; i < n; i++) this.indices[i] = i;
      const rootPos = n * 4;
      if (rootPos + 3 < this.boxes.length) {
        this.boxes[rootPos] = this.globalMinX;
        this.boxes[rootPos + 1] = this.globalMinY;
        this.boxes[rootPos + 2] = this.globalMaxX;
        this.boxes[rootPos + 3] = this.globalMaxY;
        this.indices[n] = 0;
      }
      return;
    }

    const src = this.rawBoxes!;
    const use8Bit = n > 4096;
    const order = use8Bit ? 8 : 6;
    const gridMax = (1 << order) - 1;
    const lut = use8Bit ? getHilbert8Lut() : getHilbert6Lut();

    const minX = this.globalMinX;
    const minY = this.globalMinY;
    const invW = gridMax / (this.globalMaxX - minX || 1);
    const invH = gridMax / (this.globalMaxY - minY || 1);

    const keys = new Uint16Array(n);
    const boxes = new Float64Array(this.totalNodes * 4);
    const indices = new Uint32Array(this.totalNodes);

    // Counting the entire key range avoids an extra radix pass and two N-sized buffers.
    const counts = new Uint32Array(lut.length);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const x = Math.max(0, Math.min(gridMax, ((src[p] + src[p + 2]) * 0.5 - minX) * invW | 0));
      const y = Math.max(0, Math.min(gridMax, ((src[p + 1] + src[p + 3]) * 0.5 - minY) * invH | 0));
      const h = lut[(y << order) | x];
      keys[i] = h;
      counts[h]++;
    }
    for (let k = 0, off = 0; k < counts.length; k++) {
      const count = counts[k];
      counts[k] = off;
      off += count;
    }
    for (let i = 0; i < n; i++) indices[counts[keys[i]]++] = i;
    // Single sequential-write gather into packed leaf boxes
    for (let i = 0, dp = 0; i < n; i++, dp += 4) {
      const sp = indices[i] * 4;
      boxes[dp] = src[sp];
      boxes[dp + 1] = src[sp + 1];
      boxes[dp + 2] = src[sp + 2];
      boxes[dp + 3] = src[sp + 3];
    }

    this.boxes = boxes;
    this.indices = indices;
    this.rawBoxes = null;
    this.writeBuf = boxes;

    // Build upper BVH levels bottom-up
    const nodeSize = this.nodeSize;
    const levelBounds = this.levelBounds;
    let pos = 0;
    for (let level = 0; level < levelBounds.length - 1; level++) {
      const end = levelBounds[level];
      let writeIdx = end;
      while (pos < end) {
        const nodeStart = pos;
        let nMinX = Infinity;
        let nMinY = Infinity;
        let nMaxX = -Infinity;
        let nMaxY = -Infinity;
        const limit = pos + nodeSize < end ? pos + nodeSize : end;
        for (let bp = pos * 4; pos < limit; pos++, bp += 4) {
          const x0 = boxes[bp];
          const y0 = boxes[bp + 1];
          const x1 = boxes[bp + 2];
          const y1 = boxes[bp + 3];
          if (x0 < nMinX) nMinX = x0;
          if (y0 < nMinY) nMinY = y0;
          if (x1 > nMaxX) nMaxX = x1;
          if (y1 > nMaxY) nMaxY = y1;
        }
        const wp = writeIdx * 4;
        boxes[wp] = nMinX;
        boxes[wp + 1] = nMinY;
        boxes[wp + 2] = nMaxX;
        boxes[wp + 3] = nMaxY;
        indices[writeIdx] = nodeStart;
        writeIdx += 1;
      }
    }
  }

  /** Queries all original item indices intersecting [minX..maxX, minY..maxY]. */
  search(minX: number, minY: number, maxX: number, maxY: number): number[] {
    const n = this.filled;
    if (n === 0) return [];
    const results: number[] = [];
    const boxes = this.boxes;
    const indices = this.indices;

    if (n <= this.nodeSize) {
      for (let i = 0, p = 0; i < n; i++, p += 4) {
        if (boxes[p] <= maxX && boxes[p + 2] >= minX && boxes[p + 1] <= maxY && boxes[p + 3] >= minY) {
          results.push(indices[i]);
        }
      }
      return results;
    }

    const nodeSize = this.nodeSize;
    const levelBounds = this.levelBounds;
    let nodeIndex = (boxes.length >> 2) - 1;
    let level = levelBounds.length - 1;
    const queue: number[] = [];

    while (true) {
      const boundEnd = levelBounds[level];
      const end = nodeIndex + nodeSize < boundEnd ? nodeIndex + nodeSize : boundEnd;
      const isLeaf = level === 0;

      for (let pos = nodeIndex, bp = nodeIndex * 4; pos < end; pos++, bp += 4) {
        if (boxes[bp] > maxX || boxes[bp + 2] < minX || boxes[bp + 1] > maxY || boxes[bp + 3] < minY) {
          continue;
        }
        const idx = indices[pos];
        if (isLeaf) results.push(idx);
        else queue.push(idx, level - 1);
      }

      if (queue.length === 0) break;
      level = queue.pop()!;
      nodeIndex = queue.pop()!;
    }

    return results;
  }
}
