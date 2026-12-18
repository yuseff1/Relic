/**
 * Pure local dominant color palette extractor for Relic.
 * Quantizes RGBA pixels into perceptual buckets, merges near-duplicates,
 * and returns a balanced studio palette (up to `count` hex swatches).
 */

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function rgbToHex(r: number, g: number, b: number): string {
  const hex = (v: number) => clampByte(v).toString(16).padStart(2, '0').toUpperCase();
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

export function hexToRgb(hex: string): RgbColor | null {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return { r, g, b };
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return null;
}

export function normalizeHex(hex: string): string | null {
  const rgb = hexToRgb(hex);
  return rgb ? rgbToHex(rgb.r, rgb.g, rgb.b) : null;
}

/**
 * Redmean perceptual RGB distance (0..~765). Fast, deterministic, zero deps.
 */
export function colorDistanceRgb(a: RgbColor, b: RgbColor): number {
  const rMean = (a.r + b.r) / 2;
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(
    (2 + rMean / 256) * dr * dr +
      4 * dg * dg +
      (2 + (255 - rMean) / 256) * db * db,
  );
}

export function relativeLuminance(rgb: RgbColor): number {
  return (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
}

function saturationScore(rgb: RgbColor): number {
  const max = Math.max(rgb.r, rgb.g, rgb.b);
  const min = Math.min(rgb.r, rgb.g, rgb.b);
  if (max === 0) return 0;
  return (max - min) / max;
}

/**
 * Extracts `count` visually distinct dominant hex colors from raw RGBA pixels.
 * Prefers balanced coverage while preserving high-character accents.
 */
export function extractDominantColorsFromRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  count = 5,
): string[] {
  const totalPixels = Math.min(Math.floor(rgba.length / 4), width * height);
  if (totalPixels <= 0 || count <= 0) return [];

  const stride = Math.max(1, Math.floor(totalPixels / 2500));
  const buckets = new Map<number, { r: number; g: number; b: number; weight: number }>();

  for (let p = 0; p < totalPixels; p += stride) {
    const i = p * 4;
    const a = rgba[i + 3];
    if (a < 120) continue;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    // 5-bit quantization (32 levels per channel) gives smooth perceptual grouping
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const sat = saturationScore({ r, g, b });
    const w = 1 + sat * 0.65;
    const entry = buckets.get(key);
    if (entry) {
      entry.r += r * w;
      entry.g += g * w;
      entry.b += b * w;
      entry.weight += w;
    } else {
      buckets.set(key, { r: r * w, g: g * w, b: b * w, weight: w });
    }
  }

  if (buckets.size === 0) return [];

  const ranked = Array.from(buckets.values())
    .map((b) => ({
      rgb: {
        r: Math.round(b.r / b.weight),
        g: Math.round(b.g / b.weight),
        b: Math.round(b.b / b.weight),
      },
      weight: b.weight,
    }))
    .sort((a, b) => b.weight - a.weight);

  const picked: RgbColor[] = [];
  const minDistance = 56;

  for (const cand of ranked) {
    if (picked.length >= count) break;
    const tooClose = picked.some((p) => colorDistanceRgb(p, cand.rgb) < minDistance);
    if (!tooClose) picked.push(cand.rgb);
  }

  // Relax distance threshold if the image is monochromatic/minimalist
  if (picked.length < Math.min(count, ranked.length)) {
    for (const cand of ranked) {
      if (picked.length >= count) break;
      const tooClose = picked.some((p) => colorDistanceRgb(p, cand.rgb) < 22);
      if (!tooClose) picked.push(cand.rgb);
    }
  }

  // Sort dark -> light for a clean architectural swatch rhythm
  picked.sort((a, b) => relativeLuminance(a) - relativeLuminance(b));
  return picked.map((c) => rgbToHex(c.r, c.g, c.b));
}

/**
 * Browser helper: decodes a Blob onto a 64×64 offscreen canvas and extracts dominant colors.
 */
export async function extractDominantColorsFromBlob(blob: Blob, count = 5): Promise<string[]> {
  if (typeof document === 'undefined') return [];
  let url: string | null = null;
  try {
    url = URL.createObjectURL(blob);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = url!;
    });
    const w = 64;
    const h = Math.max(16, Math.min(64, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * 64)));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return [];
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    return extractDominantColorsFromRgba(data, w, h, count);
  } catch {
    return [];
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

/**
 * Extracts explicit `#RRGGBB` tokens from any text string (e.g., palette notes/subtitles).
 */
export function parseHexesFromText(text: string): string[] {
  const matches = text.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of matches) {
    const norm = normalizeHex(raw);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  }
  return out;
}
