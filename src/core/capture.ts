import type { ReferenceItem, ReferenceKind } from '../types/relic';

export interface ValidatedUrl {
  ok: true;
  canonicalUrl: string;
  domain: string;
  pathTitle: string;
  platform: string;
  inferredKind: ReferenceKind;
}

export interface InvalidUrl {
  ok: false;
  reason: string;
}

const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|avif|gif|svg|bmp|ico)(?:$|\?)/i;
const IMAGE_QUERY_RE = /(?:^|[?&])(?:fm|format|ext)=(?:png|jpe?g|webp|avif|gif)(?:$|&)/i;
const IMAGE_CDN_HOSTS = new Set([
  'images.unsplash.com',
  'i.pinimg.com',
  'pbs.twimg.com',
  'i.imgur.com',
  'i.redd.it',
  'images.pexels.com',
  'cdn.dribbble.com',
]);
const VIDEO_EXT_RE = /\.(?:mp4|webm|mov|m4v)(?:$|\?)/i;
const ARTICLE_PATH_RE = /\/(?:essay|essays|article|articles|blog|journal|notes|writing|posts?|p\/)/i;

const PLATFORM_MAP: Record<string, string> = {
  'are.na': 'Are.na',
  'github.com': 'GitHub',
  'vimeo.com': 'Vimeo',
  'youtube.com': 'YouTube',
  'youtu.be': 'YouTube',
  'behance.net': 'Behance',
  'dribbble.com': 'Dribbble',
  'cosmos.so': 'Cosmos',
  'savee.it': 'Savee',
  'x.com': 'X',
  'twitter.com': 'X',
  'instagram.com': 'Instagram',
  'medium.com': 'Medium',
  'substack.com': 'Substack',
  'fonts.google.com': 'Google Fonts',
  'fontsinuse.com': 'Fonts In Use',
  'unsplash.com': 'Unsplash',
  'pinimg.com': 'Pinterest',
  'pinterest.com': 'Pinterest',
  'imgur.com': 'Imgur',
};

/**
 * Extracts a safe http/https image URL from clipboard or drag-and-drop HTML fragments
 * (such as "Copy Image" or dragging an image from another browser tab).
 */
export function extractImageUrlFromHtml(html: string): string | null {
  if (!html) return null;
  const imgMatch = html.match(/<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  const raw = imgMatch?.[1] ?? imgMatch?.[2] ?? imgMatch?.[3];
  if (!raw) return null;
  const decoded = raw.replace(/&amp;/gi, '&').trim();
  const checked = validateCaptureUrl(decoded);
  return checked.ok ? checked.canonicalUrl : null;
}

/**
 * Extracts the first non-comment URL from a text/uri-list payload (RFC 2483).
 */
export function extractFirstUrlFromUriList(uriList: string): string | null {
  if (!uriList) return null;
  for (const line of uriList.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    return trimmed;
  }
  return null;
}

/**
 * Strictly validates and normalizes an untrusted URL input.
 * Rejects javascript:, data:, file:, or malformed URLs with actionable human copy.
 */
export function validateCaptureUrl(rawInput: string): ValidatedUrl | InvalidUrl {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, reason: 'Paste a web address such as are.na/channel.' };
  }

  // Reject dangerous or non-web schemes explicitly
  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      return {
        ok: false,
        reason: 'Only http and https links can be saved. Check the address and try again.',
      };
    }
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return {
      ok: false,
      reason: 'Enter a valid web address such as fontsinuse.com or https://are.na.',
    };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, reason: 'Only http and https links can be saved.' };
  }

  // Require a valid domain with a dot (rejects bare words like "hello")
  if (!url.hostname.includes('.') || url.hostname.startsWith('.') || url.hostname.endsWith('.')) {
    return {
      ok: false,
      reason: 'Enter a complete domain such as are.na or example.com.',
    };
  }

  const domain = url.hostname.replace(/^www\./i, '').toLowerCase();
  const cleanSegments = url.pathname
    .split('/')
    .map((seg) => decodeURIComponentSafe(seg))
    .filter(Boolean);

  const lastSegment = cleanSegments[cleanSegments.length - 1] || '';
  const pathTitle = lastSegment
    ? humanizeSlug(lastSegment.replace(/\.[a-z0-9]{2,5}$/i, ''))
    : domain;

  const platform =
    PLATFORM_MAP[domain] ||
    Object.entries(PLATFORM_MAP).find(([host]) => domain.endsWith(`.${host}`))?.[1] ||
    domain;

  let inferredKind: ReferenceKind = 'website';
  if (
    IMAGE_EXT_RE.test(url.pathname) ||
    IMAGE_QUERY_RE.test(url.search) ||
    IMAGE_CDN_HOSTS.has(domain)
  ) {
    inferredKind = 'image';
  } else if (VIDEO_EXT_RE.test(url.pathname) || domain === 'vimeo.com' || domain === 'youtu.be' || (domain === 'youtube.com' && url.pathname.includes('watch'))) {
    inferredKind = 'video';
  } else if (domain === 'fontsinuse.com' || domain === 'fonts.google.com') {
    inferredKind = 'typography';
  } else if (ARTICLE_PATH_RE.test(url.pathname) || domain.endsWith('substack.com') || domain === 'medium.com') {
    inferredKind = 'article';
  }

  // Normalize canonical URL (strip trailing hash noise, preserve path/query)
  const canonicalUrl = url.href.replace(/\/$/, '');

  return {
    ok: true,
    canonicalUrl,
    domain,
    pathTitle: pathTitle || domain,
    platform,
    inferredKind,
  };
}

function decodeURIComponentSafe(val: string): string {
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

export function humanizeSlug(slug: string): string {
  const cleaned = slug
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * Checks whether an incoming canonical URL or content hash already exists in the current workspace.
 */
export function findDuplicateReference(
  items: readonly ReferenceItem[],
  criteria: { canonicalUrl?: string; contentHash?: string },
): ReferenceItem | null {
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (
      criteria.contentHash &&
      it.provenance.contentHash &&
      it.provenance.contentHash === criteria.contentHash
    ) {
      return it;
    }
    if (
      criteria.canonicalUrl &&
      it.provenance.sourceUrl &&
      it.provenance.sourceUrl.replace(/\/$/, '').toLowerCase() ===
        criteria.canonicalUrl.replace(/\/$/, '').toLowerCase()
    ) {
      return it;
    }
  }
  return null;
}

/**
 * Computes a clean, non-destructive row-packed gallery arrangement around the items' centroid.
 * Preserves every reference's exact aspect ratio and size while tidying overlaps.
 */
export function computeTidyArrangement(
  items: readonly ReferenceItem[],
  gap = 32,
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  if (items.length === 0) return positions;

  // Compute centroid of current layout so arrangement stays anchored to user's spatial neighborhood
  let sumCx = 0;
  let sumCy = 0;
  for (const it of items) {
    sumCx += it.x + it.width / 2;
    sumCy += it.y + it.height / 2;
  }
  const centroidX = sumCx / items.length;
  const centroidY = sumCy / items.length;

  // Group gently by kind order for visual harmony, then natural reading order
  const kindOrder: Record<ReferenceKind, number> = {
    image: 0,
    video: 1,
    website: 2,
    typography: 3,
    article: 4,
    note: 5,
  };
  const sorted = [...items].sort(
    (a, b) => kindOrder[a.kind] - kindOrder[b.kind] || a.createdAt - b.createdAt,
  );

  // Target total row width proportional to sqrt(total area) for balanced ~16:10 composition
  const totalArea = sorted.reduce((acc, it) => acc + (it.width + gap) * (it.height + gap), 0);
  const targetRowWidth = Math.max(760, Math.sqrt(totalArea * 1.45));

  const rows: ReferenceItem[][] = [];
  let currentRow: ReferenceItem[] = [];
  let rowW = 0;

  for (const it of sorted) {
    if (currentRow.length > 0 && rowW + gap + it.width > targetRowWidth) {
      rows.push(currentRow);
      currentRow = [it];
      rowW = it.width;
    } else {
      rowW = currentRow.length === 0 ? it.width : rowW + gap + it.width;
      currentRow.push(it);
    }
  }
  if (currentRow.length > 0) rows.push(currentRow);

  // Lay out rows top-to-bottom, centered horizontally per row
  const temp = new Map<string, { x: number; y: number }>();
  let cursorY = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const row of rows) {
    const totalRowW = row.reduce((acc, it, idx) => acc + it.width + (idx > 0 ? gap : 0), 0);
    const maxRowH = row.reduce((acc, it) => Math.max(acc, it.height), 0);
    let cursorX = -totalRowW / 2;

    for (const it of row) {
      const yOffset = Math.round((maxRowH - it.height) / 2);
      const x = Math.round(cursorX);
      const y = Math.round(cursorY + yOffset);
      temp.set(it.id, { x, y });
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x + it.width);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y + it.height);
      cursorX += it.width + gap;
    }

    cursorY += maxRowH + gap;
  }

  const layoutCenterX = (minX + maxX) / 2;
  const layoutCenterY = (minY + maxY) / 2;
  const shiftX = Math.round(centroidX - layoutCenterX);
  const shiftY = Math.round(centroidY - layoutCenterY);

  for (const [id, pos] of temp) {
    positions.set(id, { x: pos.x + shiftX, y: pos.y + shiftY });
  }

  return positions;
}

/**
 * Generates a fast non-cryptographic SHA-like hex fingerprint for local duplicate checks.
 */
export async function computeBlobFingerprint(blob: Blob): Promise<string> {
  try {
    const buf = await blob.arrayBuffer();
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest))
        .slice(0, 12)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    const bytes = new Uint8Array(buf);
    let h = 2166136261;
    const step = Math.max(1, Math.floor(bytes.length / 4096));
    for (let i = 0; i < bytes.length; i += step) {
      h = Math.imul(h ^ bytes[i], 16777619);
    }
    return `${blob.size.toString(16)}-${(h >>> 0).toString(16)}`;
  } catch {
    return `${blob.size}-${blob.type}-${Date.now()}`;
  }
}

export function formatTimecode(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const tenths = Math.floor((clamped % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function formatByteSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}
