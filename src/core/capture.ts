import type { ReferenceItem, ReferenceKind } from '../types/relic';
import { computeBlobSha256 } from './sha256';

export interface ValidatedUrl { ok: true; canonicalUrl: string; domain: string; pathTitle: string; platform: string; inferredKind: ReferenceKind; }
export interface InvalidUrl { ok: false; reason: string; }

const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|avif|gif|svg|bmp|ico)(?:$|\?)/i;
const IMAGE_QUERY_RE = /(?:^|[?&])(?:fm|format|ext)=(?:png|jpe?g|webp|avif|gif)(?:$|&)/i;
const IMAGE_CDN_HOSTS = new Set(['images.unsplash.com', 'i.pinimg.com', 'pbs.twimg.com', 'i.imgur.com', 'i.redd.it', 'images.pexels.com', 'cdn.dribbble.com']);
const VIDEO_EXT_RE = /\.(?:mp4|webm|mov|m4v)(?:$|\?)/i;
const ARTICLE_PATH_RE = /\/(?:essay|essays|article|articles|blog|journal|notes|writing|posts?|p\/)/i;

const PLATFORM_MAP: Record<string, string> = {
  'are.na': 'Are.na', 'github.com': 'GitHub', 'vimeo.com': 'Vimeo', 'youtube.com': 'YouTube', 'youtu.be': 'YouTube',
  'behance.net': 'Behance', 'dribbble.com': 'Dribbble', 'cosmos.so': 'Cosmos', 'savee.it': 'Savee', 'x.com': 'X', 'twitter.com': 'X',
  'instagram.com': 'Instagram', 'medium.com': 'Medium', 'substack.com': 'Substack', 'fonts.google.com': 'Google Fonts',
  'fontsinuse.com': 'Fonts In Use', 'unsplash.com': 'Unsplash', 'pinimg.com': 'Pinterest', 'pinterest.com': 'Pinterest', 'pin.it': 'Pinterest', 'imgur.com': 'Imgur',
};

const PINTEREST_HOST_RE = /(?:^|\.)pinterest(?:\.[a-z]{2,3}){1,2}$/i;

function isPinterestPinLink(domain: string, pathname: string): boolean {
  if (domain === 'pin.it') return pathname.replace(/^\/+|\/+$/g, '').length > 0;
  return PINTEREST_HOST_RE.test(domain) && /^\/pin\/[^/]+/i.test(pathname);
}

const GENERIC_PATH_LABELS = new Map<string, string>([
  ['pin', 'pin'], ['pins', 'pin'], ['p', 'post'], ['post', 'post'], ['posts', 'post'], ['status', 'post'],
  ['reel', 'reel'], ['watch', 'video'], ['video', 'video'], ['videos', 'video'], ['photo', 'photo'],
  ['photos', 'photo'], ['block', 'block'], ['blocks', 'block'], ['shots', 'shot'], ['shot', 'shot'], ['item', 'item'], ['items', 'item'],
]);

export function extractImageUrlFromHtml(html: string): string | null {
  if (!html) return null;
  const m = html.match(/<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  const raw = m?.[1] ?? m?.[2] ?? m?.[3];
  if (!raw) return null;
  const checked = validateCaptureUrl(raw.replace(/&amp;/gi, '&').trim());
  return checked.ok ? checked.canonicalUrl : null;
}

export function extractFirstUrlFromUriList(uriList: string): string | null {
  if (!uriList) return null;
  for (const line of uriList.split(/\r?\n/)) { const t = line.trim(); if (t && !t.startsWith('#')) return t; }
  return null;
}

export function validateCaptureUrl(rawInput: string): ValidatedUrl | InvalidUrl {
  const trimmed = rawInput.trim();
  if (!trimmed) return { ok: false, reason: 'Paste a web address such as are.na/channel.' };
  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (schemeMatch && !['http', 'https'].includes(schemeMatch[1].toLowerCase())) {
    return { ok: false, reason: 'Only http and https links can be saved. Check the address and try again.' };
  }
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`); }
  catch { return { ok: false, reason: 'Enter a valid web address such as fontsinuse.com or https://are.na.' }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, reason: 'Only http and https links can be saved.' };
  if (!url.hostname.includes('.') || url.hostname.startsWith('.') || url.hostname.endsWith('.')) {
    return { ok: false, reason: 'Enter a complete domain such as are.na or example.com.' };
  }

  const domain = url.hostname.replace(/^www\./i, '').toLowerCase();
  const segments = url.pathname.split('/').map((s) => { try { return decodeURIComponent(s); } catch { return s; } }).filter(Boolean);
  const platform =
    PLATFORM_MAP[domain] ||
    Object.entries(PLATFORM_MAP).find(([h]) => domain.endsWith(`.${h}`))?.[1] ||
    (PINTEREST_HOST_RE.test(domain) ? 'Pinterest' : domain);
  const isPinLink = isPinterestPinLink(domain, url.pathname);
  const pathTitle = isPinLink ? 'Pinterest pin' : deriveReadablePathTitle(segments, domain, platform);

  let inferredKind: ReferenceKind = 'website';
  if (IMAGE_EXT_RE.test(url.pathname) || IMAGE_QUERY_RE.test(url.search) || IMAGE_CDN_HOSTS.has(domain) || isPinLink) inferredKind = 'image';
  else if (VIDEO_EXT_RE.test(url.pathname) || domain === 'vimeo.com' || domain === 'youtu.be' || (domain === 'youtube.com' && url.pathname.includes('watch'))) inferredKind = 'video';
  else if (domain === 'fontsinuse.com' || domain === 'fonts.google.com') inferredKind = 'typography';
  else if (ARTICLE_PATH_RE.test(url.pathname) || domain.endsWith('substack.com') || domain === 'medium.com') inferredKind = 'article';

  return { ok: true, canonicalUrl: url.href.replace(/\/$/, ''), domain, pathTitle: pathTitle || domain, platform, inferredKind };
}

export function humanizeSlug(slug: string): string {
  const c = slug.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return c ? c.charAt(0).toUpperCase() + c.slice(1) : '';
}

function isOpaqueSegment(seg: string): boolean {
  const stem = seg.replace(/\.[a-z0-9]{2,5}$/i, '').trim();
  if (!stem || /^\d+$/.test(stem) || /^[0-9a-f]{12,}$/i.test(stem) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(stem)) return true;
  const digits = (stem.match(/\d/g) || []).length;
  const letters = (stem.match(/[a-z]/gi) || []).length;
  return stem.length >= 10 && digits > letters && !stem.includes('-') && !stem.includes('_');
}

export function deriveReadablePathTitle(segments: readonly string[], domain: string, platform: string): string {
  const host = platform && platform !== domain ? platform : domain;
  if (!segments.length) return host;
  const lastStem = segments[segments.length - 1].replace(/\.[a-z0-9]{2,5}$/i, '');
  if (!isOpaqueSegment(lastStem)) { const h = humanizeSlug(lastStem); if (h.length >= 2) return h; }
  for (let i = segments.length - 2; i >= 0; i--) {
    const mapped = GENERIC_PATH_LABELS.get(segments[i].toLowerCase());
    if (mapped) return `${host} ${mapped}`;
    if (!isOpaqueSegment(segments[i])) { const h = humanizeSlug(segments[i]); if (h.length >= 2) return h; }
  }
  return `${host} link`;
}

export function findDuplicateReference(items: readonly ReferenceItem[], criteria: { canonicalUrl?: string; contentHash?: string }): ReferenceItem | null {
  const targetUrl = criteria.canonicalUrl?.replace(/\/$/, '').toLowerCase();
  for (const it of items) {
    if (criteria.contentHash && it.provenance.contentHash === criteria.contentHash) return it;
    if (targetUrl && it.provenance.sourceUrl?.replace(/\/$/, '').toLowerCase() === targetUrl) return it;
  }
  return null;
}

export function computeTidyArrangement(items: readonly ReferenceItem[], gap = 32): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  if (!items.length) return positions;
  let cx = 0, cy = 0;
  for (const it of items) { cx += it.x + it.width / 2; cy += it.y + it.height / 2; }
  cx /= items.length; cy /= items.length;

  const order: Record<ReferenceKind, number> = { folder: 0, image: 1, video: 2, website: 3, typography: 4, article: 5, note: 6 };
  const sorted = [...items].sort((a, b) => order[a.kind] - order[b.kind] || a.createdAt - b.createdAt);
  const totalArea = sorted.reduce((acc, it) => acc + (it.width + gap) * (it.height + gap), 0);
  const targetW = Math.max(760, Math.sqrt(totalArea * 1.45));

  const rows: ReferenceItem[][] = [];
  let row: ReferenceItem[] = [], rowW = 0;
  for (const it of sorted) {
    if (row.length && rowW + gap + it.width > targetW) { rows.push(row); row = [it]; rowW = it.width; }
    else { rowW = row.length ? rowW + gap + it.width : it.width; row.push(it); }
  }
  if (row.length) rows.push(row);

  const temp = new Map<string, { x: number; y: number }>();
  let cursorY = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const r of rows) {
    const totalW = r.reduce((acc, it, idx) => acc + it.width + (idx ? gap : 0), 0);
    const maxH = r.reduce((acc, it) => Math.max(acc, it.height), 0);
    let cursorX = -totalW / 2;
    for (const it of r) {
      const x = Math.round(cursorX), y = Math.round(cursorY + (maxH - it.height) / 2);
      temp.set(it.id, { x, y });
      if (x < minX) minX = x; if (x + it.width > maxX) maxX = x + it.width;
      if (y < minY) minY = y; if (y + it.height > maxY) maxY = y + it.height;
      cursorX += it.width + gap;
    }
    cursorY += maxH + gap;
  }
  const shiftX = Math.round(cx - (minX + maxX) / 2), shiftY = Math.round(cy - (minY + maxY) / 2);
  for (const [id, pos] of temp) positions.set(id, { x: pos.x + shiftX, y: pos.y + shiftY });
  return positions;
}

export async function computeBlobFingerprint(blob: Blob): Promise<string> { return computeBlobSha256(blob); }

export function formatTimecode(seconds: number): string {
  const c = Math.max(0, seconds);
  return `${String(Math.floor(c / 60)).padStart(2, '0')}:${String(Math.floor(c % 60)).padStart(2, '0')}.${Math.floor((c % 1) * 10)}`;
}

export function formatByteSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} B`;
}
