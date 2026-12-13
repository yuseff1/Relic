/**
 * Byte-budgeted LRU decoded bitmap cache with <= 512px overview mipmaps (Phase 00B / INV-011).
 * - Tracks exact RGBA pixel memory (`width * height * 4`) and enforces a 256 MB hard cap.
 * - Evicts off-screen entries first and immediately calls `bitmap.close()` to release GPU/native memory.
 * - Never decodes full-resolution bitmaps until screen width > 480px (overview uses <= 512px mipmap).
 */

export interface CloseableBitmap {
  width: number;
  height: number;
  close?: () => void;
}

export interface DecodedBitmapEntry {
  key: string;
  /** <= 160px micro thumbnail for zoomed-out grids */
  sm?: CloseableBitmap;
  /** <= 512px overview mipmap (primary canvas render tier) */
  md?: CloseableBitmap;
  /** Full-resolution bitmap decoded lazily only when screenWidth > 480px */
  full?: CloseableBitmap | HTMLImageElement;
  naturalWidth: number;
  naturalHeight: number;
  bytes: number;
  lastUsed: number;
  failed?: boolean;
}

export const DEFAULT_BITMAP_BUDGET_BYTES = 256 * 1024 * 1024; // 256 MB
export const MIPMAP_MD_MAX_DIM = 512;
export const MIPMAP_SM_MAX_DIM = 160;
export const FULL_RES_THRESHOLD_PX = 480;

export function estimateBitmapBytes(bmp: CloseableBitmap | HTMLImageElement | undefined): number {
  if (!bmp) return 0;
  const w =
    typeof HTMLImageElement !== 'undefined' && bmp instanceof HTMLImageElement
      ? bmp.naturalWidth || bmp.width || 0
      : bmp.width || 0;
  const h =
    typeof HTMLImageElement !== 'undefined' && bmp instanceof HTMLImageElement
      ? bmp.naturalHeight || bmp.height || 0
      : bmp.height || 0;
  return Math.max(0, w * h * 4);
}

export function computeEntryBytes(entry: Pick<DecodedBitmapEntry, 'sm' | 'md' | 'full'>): number {
  return (
    estimateBitmapBytes(entry.sm) +
    estimateBitmapBytes(entry.md) +
    estimateBitmapBytes(entry.full)
  );
}

function closeBitmap(bmp: CloseableBitmap | HTMLImageElement | undefined): void {
  if (!bmp) return;
  if ('close' in bmp && typeof bmp.close === 'function') {
    try {
      bmp.close();
    } catch {
      // Already closed
    }
  }
}

export class ThumbnailLruCache {
  private readonly maxBytes: number;
  private readonly entries = new Map<string, DecodedBitmapEntry>();
  private totalBytes = 0;

  constructor(maxBytes = DEFAULT_BITMAP_BUDGET_BYTES) {
    this.maxBytes = Math.max(1024, maxBytes);
  }

  get byteUsage(): number {
    return this.totalBytes;
  }

  get size(): number {
    return this.entries.size;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  get(key: string, now = Date.now()): DecodedBitmapEntry | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    entry.lastUsed = now;
    // Refresh Map insertion order for O(1) LRU tracking
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  set(
    key: string,
    entry: Omit<DecodedBitmapEntry, 'key' | 'bytes'>,
    protectedKeys?: ReadonlySet<string>,
  ): DecodedBitmapEntry {
    const existing = this.entries.get(key);
    if (existing) {
      this.totalBytes = Math.max(0, this.totalBytes - existing.bytes);
      if (existing.sm && existing.sm !== entry.sm) closeBitmap(existing.sm);
      if (existing.md && existing.md !== entry.md) closeBitmap(existing.md);
      if (existing.full && existing.full !== entry.full) closeBitmap(existing.full);
      this.entries.delete(key);
    }

    const bytes = computeEntryBytes(entry);
    const stored: DecodedBitmapEntry = { ...entry, key, bytes };
    this.entries.set(key, stored);
    this.totalBytes += bytes;
    this.evictToBudget(protectedKeys);
    return stored;
  }

  /**
   * Releases the full-res bitmap of an entry while keeping its <= 512px mipmap warm.
   */
  downgradeFullRes(key: string): void {
    const entry = this.entries.get(key);
    if (!entry || !entry.full || !entry.md) return;
    closeBitmap(entry.full);
    entry.full = undefined;
    const nextBytes = computeEntryBytes(entry);
    this.totalBytes = Math.max(0, this.totalBytes - entry.bytes + nextBytes);
    entry.bytes = nextBytes;
  }

  evictToBudget(protectedKeys?: ReadonlySet<string>): number {
    if (this.totalBytes <= this.maxBytes) return 0;
    let evicted = 0;

    // Pass 1: Evict oldest unprotected (off-screen) entries first
    for (const [key, entry] of [...this.entries.entries()]) {
      if (this.totalBytes <= this.maxBytes) break;
      if (protectedKeys?.has(key)) continue;
      this.disposeEntry(key, entry);
      evicted += 1;
    }

    // Pass 2: If still over budget, drop full-res bitmaps from protected entries while keeping md mipmaps
    if (this.totalBytes > this.maxBytes) {
      for (const [key, entry] of [...this.entries.entries()]) {
        if (this.totalBytes <= this.maxBytes) break;
        if (entry.full && entry.md) {
          this.downgradeFullRes(key);
        }
      }
    }

    // Pass 3: Hard safety cap — evict oldest remaining entries except the single newest
    if (this.totalBytes > this.maxBytes && this.entries.size > 1) {
      const all = [...this.entries.entries()];
      for (let i = 0; i < all.length - 1; i++) {
        if (this.totalBytes <= this.maxBytes) break;
        const [key, entry] = all[i];
        this.disposeEntry(key, entry);
        evicted += 1;
      }
    }

    return evicted;
  }

  clear(): void {
    for (const [key, entry] of this.entries) {
      this.disposeEntry(key, entry);
    }
    this.entries.clear();
    this.totalBytes = 0;
  }

  private disposeEntry(key: string, entry: DecodedBitmapEntry): void {
    closeBitmap(entry.sm);
    closeBitmap(entry.md);
    closeBitmap(entry.full);
    this.totalBytes = Math.max(0, this.totalBytes - entry.bytes);
    this.entries.delete(key);
  }
}

export function selectMipmapSource(
  entry: DecodedBitmapEntry,
  screenWidthPx: number,
): CloseableBitmap | HTMLImageElement | null {
  if (entry.failed) return null;
  if (screenWidthPx <= 140 && entry.sm) return entry.sm;
  if (screenWidthPx <= FULL_RES_THRESHOLD_PX && entry.md) return entry.md;
  return entry.full ?? entry.md ?? entry.sm ?? null;
}

export function isDecodableImageMime(mimeType: string | undefined): boolean {
  if (!mimeType) return true;
  return mimeType.toLowerCase().startsWith('image/');
}
