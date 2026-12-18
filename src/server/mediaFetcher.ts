import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import type { IncomingMessage } from 'node:http';

export const MAX_IMAGE_BYTES = 12 * 1024 * 1024; // 12 MB
export const MAX_HTML_BYTES = 512 * 1024; // 512 KB
export const MAX_REDIRECTS = 6;
const FETCH_TIMEOUT_MS = 10_000;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

const SAFE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/svg+xml',
]);

export interface SafeImageResult {
  ok: true;
  resolution: 'image';
  finalUrl: string;
  mimeType: string;
  bytes: Uint8Array;
  title?: string;
}

export interface SafeWebpagePreviewResult {
  ok: true;
  resolution: 'webpage-preview';
  finalUrl: string;
  title?: string;
  description?: string;
  siteName?: string;
  author?: string;
  themeColor?: string;
  imageUrl: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface SafeWebpageMetaResult {
  ok: true;
  resolution: 'webpage-meta';
  finalUrl: string;
  title?: string;
  description?: string;
  siteName?: string;
  author?: string;
  themeColor?: string;
}

export interface SafeFetchError {
  ok: false;
  status: number;
  error: string;
}

export type SafeMediaFetchResult =
  | SafeImageResult
  | SafeWebpagePreviewResult
  | SafeWebpageMetaResult
  | SafeFetchError;

/**
 * Returns true if an IPv4 or IPv6 address belongs to a loopback, private,
 * link-local, CGNAT, multicast, broadcast, or reserved non-public range.
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  if (!ip) return true;

  // Strip IPv6 zone index if present (e.g. fe80::1%eth0)
  const cleanIp = ip.split('%')[0];

  const version = net.isIP(cleanIp);
  if (version === 4) {
    return isPrivateIPv4(cleanIp);
  }
  if (version === 6) {
    return isPrivateIPv6(cleanIp);
  }
  // Unrecognized IP literal — fail closed
  return true;
}

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8 current network
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  if (ip === '::' || ip === '::1') return true;

  // Handle IPv4-mapped IPv6 in dotted form (e.g. ::ffff:127.0.0.1)
  const v4MappedDotted = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4MappedDotted) {
    return isPrivateIPv4(v4MappedDotted[1]);
  }

  // Expand IPv6 into 8 16-bit groups
  const groups = expandIPv6(ip);
  if (!groups) return true;

  const allZero = groups.every((g) => g === 0);
  if (allZero) return true;
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true; // ::1

  // IPv4-mapped IPv6 in hex form (::ffff:XXXX:YYYY)
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff
  ) {
    const a = (groups[6] >> 8) & 0xff;
    const b = groups[6] & 0xff;
    const c = (groups[7] >> 8) & 0xff;
    const d = groups[7] & 0xff;
    return isPrivateIPv4(`${a}.${b}.${c}.${d}`);
  }

  // IPv4-compatible / NAT64 well-known prefix 64:ff9b::/96
  if (groups[0] === 0x0064 && groups[1] === 0xff9b) {
    const a = (groups[6] >> 8) & 0xff;
    const b = groups[6] & 0xff;
    const c = (groups[7] >> 8) & 0xff;
    const d = groups[7] & 0xff;
    return isPrivateIPv4(`${a}.${b}.${c}.${d}`);
  }

  const first = groups[0];
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 Unique Local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 Link-Local
  if ((first & 0xffc0) === 0xfec0) return true; // fec0::/10 Site-Local (deprecated)
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 Multicast
  if (first === 0x2001 && groups[1] === 0x0db8) return true; // 2001:db8::/32 documentation

  return false;
}

function expandIPv6(ip: string): number[] | null {
  const halves = ip.split('::');
  if (halves.length > 2) return null;

  const parseHalf = (segment: string): number[] | null => {
    if (!segment) return [];
    const parts = segment.split(':');
    const nums: number[] = [];
    for (const p of parts) {
      if (!/^[0-9a-f]{1,4}$/.test(p)) return null;
      nums.push(parseInt(p, 16));
    }
    return nums;
  };

  const left = parseHalf(halves[0]);
  const right = halves.length === 2 ? parseHalf(halves[1]) : [];
  if (!left || !right) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

/**
 * Validates URL syntax, scheme, credentials, and blocked internal hostnames.
 */
export function validateRemoteUrlSyntax(rawUrl: string): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: 'Enter a valid web address.' };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid http or https link.' };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: 'Only http and https links are supported.' };
  }

  if (url.username || url.password) {
    return { ok: false, error: 'Links with embedded credentials cannot be fetched.' };
  }

  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) {
    return { ok: false, error: 'Link is missing a host.' };
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return { ok: false, error: 'Local or private network addresses cannot be fetched.' };
  }

  // Strip IPv6 brackets for IP literal check
  const bareHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (net.isIP(bareHost)) {
    if (isPrivateOrReservedIp(bareHost)) {
      return { ok: false, error: 'Private or reserved IP addresses cannot be fetched.' };
    }
  } else if (!host.includes('.')) {
    return { ok: false, error: 'Enter a complete public domain.' };
  }

  return { ok: true, url };
}

export interface DnsAddressRecord {
  address: string;
  family: 4 | 6;
}

export interface SafeFetchDependencies {
  lookup?: (hostname: string) => Promise<DnsAddressRecord[]>;
  httpRequest?: typeof http.request;
  httpsRequest?: typeof https.request;
}

export interface PinnedHttpResponse {
  status: number;
  headers: Headers;
  stream: IncomingMessage;
}

async function resolveAndPinPublicHost(
  hostname: string,
  lookupFn?: (hostname: string) => Promise<DnsAddressRecord[]>,
): Promise<{ ok: true; address: string; family: 4 | 6 } | { ok: false; error: string }> {
  const bare = hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
  const ipVersion = net.isIP(bare);
  if (ipVersion === 4 || ipVersion === 6) {
    return isPrivateOrReservedIp(bare)
      ? { ok: false, error: 'Private or reserved IP addresses cannot be fetched.' }
      : { ok: true, address: bare, family: ipVersion };
  }

  try {
    const records: DnsAddressRecord[] = lookupFn
      ? await lookupFn(bare)
      : (await dns.lookup(bare, { all: true, verbatim: true })).map((rec) => ({
          address: rec.address,
          family: rec.family === 6 ? 6 : 4,
        }));
    if (records.length === 0) {
      return { ok: false, error: 'Could not resolve host address.' };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return { ok: false, error: 'Host resolves to a private or reserved network address.' };
      }
    }
    const pinned = records[0];
    const family: 4 | 6 = pinned.family === 6 || net.isIP(pinned.address) === 6 ? 6 : 4;
    return { ok: true, address: pinned.address, family };
  } catch {
    return { ok: false, error: 'Could not reach host.' };
  }
}

/**
 * Inspects binary magic bytes (or SVG markup) to verify an image payload and determine its safe MIME type.
 */
export function detectSafeImageMime(bytes: Uint8Array, declaredMime: string): string | null {
  if (bytes.length < 4) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // GIF: GIF87a / GIF89a
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return 'image/gif';
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  // AVIF / HEIF: ....ftyp(avif|avis|mif1)
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1') {
      return 'image/avif';
    }
  }

  // BMP: BM
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp';
  }

  // ICO: 00 00 01 00
  if (bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 && bytes[3] === 0x00) {
    return 'image/x-icon';
  }

  // SVG: only when declared as svg+xml (or starts cleanly with <svg / <?xml) and contains no active scripting
  const baseDeclared = declaredMime.split(';')[0].trim().toLowerCase();
  if (baseDeclared === 'image/svg+xml') {
    const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 65536));
    const trimmed = head.trimStart();
    if (!trimmed.startsWith('<svg') && !trimmed.startsWith('<?xml')) {
      return null;
    }
    // Reject active script payloads in untrusted SVGs
    if (/<script\b|<foreignObject\b|javascript:|on[a-z]+\s*=/i.test(head)) {
      return null;
    }
    return 'image/svg+xml';
  }

  return null;
}

/**
 * Extracts safe preview metadata (title, description, og:image / twitter:image) from HTML text.
 */
export function extractHtmlImageMeta(
  html: string,
  baseUrl: string,
): {
  title?: string;
  description?: string;
  siteName?: string;
  author?: string;
  themeColor?: string;
  imageUrl?: string;
} {
  const headSlice = html.slice(0, 260_000);

  const metaTags = headSlice.match(/<meta\b[^>]*>/gi) || [];
  let ogTitle: string | undefined;
  let ogDesc: string | undefined;
  let ogImage: string | undefined;
  let twitterImage: string | undefined;
  let metaDesc: string | undefined;
  let siteName: string | undefined;
  let author: string | undefined;
  let themeColor: string | undefined;

  for (const tag of metaTags) {
    const key = (readHtmlAttr(tag, 'property') || readHtmlAttr(tag, 'name') || '').toLowerCase();
    const content = readHtmlAttr(tag, 'content');
    if (!key || !content) continue;

    if ((key === 'og:title' || key === 'twitter:title') && !ogTitle) {
      ogTitle = decodeHtmlEntities(content).trim();
    } else if ((key === 'og:description' || key === 'twitter:description') && !ogDesc) {
      ogDesc = decodeHtmlEntities(content).trim();
    } else if (key === 'description' && !metaDesc) {
      metaDesc = decodeHtmlEntities(content).trim();
    } else if ((key === 'og:image' || key === 'og:image:secure_url') && !ogImage) {
      ogImage = decodeHtmlEntities(content).trim();
    } else if ((key === 'twitter:image' || key === 'twitter:image:src') && !twitterImage) {
      twitterImage = decodeHtmlEntities(content).trim();
    } else if ((key === 'og:site_name' || key === 'application-name') && !siteName) {
      siteName = decodeHtmlEntities(content).trim();
    } else if ((key === 'author' || key === 'article:author') && !author) {
      author = decodeHtmlEntities(content).trim();
    } else if (key === 'theme-color' && !themeColor) {
      const candidate = content.trim();
      if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(candidate)) {
        themeColor = candidate.toUpperCase();
      }
    }
  }

  let linkImage: string | undefined;
  if (!ogImage && !twitterImage) {
    const linkTags = headSlice.match(/<link\b[^>]*>/gi) || [];
    for (const tag of linkTags) {
      const rel = (readHtmlAttr(tag, 'rel') || '').toLowerCase();
      const asAttr = (readHtmlAttr(tag, 'as') || '').toLowerCase();
      const href = readHtmlAttr(tag, 'href');
      if (!href) continue;
      if (rel === 'image_src' || (rel === 'preload' && asAttr === 'image')) {
        linkImage = decodeHtmlEntities(href).trim();
        break;
      }
    }
  }

  let pinimgFallback: string | undefined;
  if (!ogImage && !twitterImage && !linkImage && /pinterest\./i.test(baseUrl)) {
    const pinMatch = headSlice.match(
      /https:\/\/i\.pinimg\.com\/(?:originals|736x|564x)\/[a-z0-9/_-]+\.(?:jpe?g|png|webp|gif)/i,
    );
    if (pinMatch?.[0]) {
      pinimgFallback = pinMatch[0];
    }
  }

  let title = ogTitle;
  if (!title) {
    const titleMatch = headSlice.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch?.[1]) {
      title = decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ')).trim();
    }
  }

  const rawImage = ogImage || twitterImage || linkImage || pinimgFallback;
  let resolvedImageUrl: string | undefined;
  if (rawImage) {
    try {
      const resolved = new URL(rawImage, baseUrl);
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
        resolvedImageUrl = resolved.href;
      }
    } catch {
      resolvedImageUrl = undefined;
    }
  }

  return {
    title: title ? title.slice(0, 140) : undefined,
    description: (ogDesc || metaDesc)?.slice(0, 260),
    siteName: siteName ? siteName.slice(0, 80) : undefined,
    author: author ? author.slice(0, 80) : undefined,
    themeColor,
    imageUrl: resolvedImageUrl,
  };
}

function readHtmlAttr(tag: string, attrName: string): string | null {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = tag.match(re);
  if (!m) return null;
  return m[1] ?? m[2] ?? m[3] ?? null;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : '';
    });
}

async function readNodeStreamWithLimit(
  stream: IncomingMessage,
  maxBytes: number,
): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    let settled = false;

    const finish = (value: Uint8Array | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    stream.on('data', (chunk: Buffer | Uint8Array | string) => {
      if (settled) return;
      const bytes =
        typeof chunk === 'string'
          ? new TextEncoder().encode(chunk)
          : new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      total += bytes.byteLength;
      if (total > maxBytes) {
        stream.destroy();
        finish(null);
        return;
      }
      chunks.push(bytes);
    });

    stream.on('end', () => {
      const out = new Uint8Array(total);
      let offset = 0;
      for (const part of chunks) {
        out.set(part, offset);
        offset += part.byteLength;
      }
      finish(out);
    });

    stream.on('error', () => finish(null));
    stream.on('aborted', () => finish(null));
  });
}

/**
 * Reads up to `maxBytes` from an HTML stream and returns the prefix collected so far
 * instead of discarding `<head>` metadata when a modern SPA page exceeds `maxBytes`.
 */
async function readNodeStreamPrefix(
  stream: IncomingMessage,
  maxBytes: number,
): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    let settled = false;

    const finalize = () => {
      if (settled) return;
      settled = true;
      if (total === 0) {
        resolve(null);
        return;
      }
      const out = new Uint8Array(total);
      let offset = 0;
      for (const part of chunks) {
        out.set(part, offset);
        offset += part.byteLength;
      }
      resolve(out);
    };

    stream.on('data', (chunk: Buffer | Uint8Array | string) => {
      if (settled) return;
      const bytes =
        typeof chunk === 'string'
          ? new TextEncoder().encode(chunk)
          : new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      const remaining = maxBytes - total;
      if (bytes.byteLength >= remaining) {
        if (remaining > 0) {
          chunks.push(bytes.subarray(0, remaining));
          total += remaining;
        }
        stream.destroy();
        finalize();
        return;
      }
      chunks.push(bytes);
      total += bytes.byteLength;
    });

    stream.on('end', finalize);
    stream.on('close', finalize);
    stream.on('error', () => {
      if (total > 0) finalize();
      else if (!settled) {
        settled = true;
        resolve(null);
      }
    });
  });
}

function executePinnedHttpRequest(
  url: URL,
  pinned: { address: string; family: 4 | 6 },
  acceptHeader: string,
  deps?: SafeFetchDependencies,
): Promise<PinnedHttpResponse> {
  return new Promise((resolve, reject) => {
    const isHttps = url.protocol === 'https:';
    const requestFn = isHttps
      ? deps?.httpsRequest ?? https.request
      : deps?.httpRequest ?? http.request;

    const bareHost =
      url.hostname.startsWith('[') && url.hostname.endsWith(']')
        ? url.hostname.slice(1, -1)
        : url.hostname;

    const pinnedLookup: http.RequestOptions['lookup'] = (_host, options, callback) => {
      const wantsAll = typeof options === 'object' && options !== null && Boolean(options.all);
      if (wantsAll) {
        (callback as (err: NodeJS.ErrnoException | null, addresses: DnsAddressRecord[]) => void)(
          null,
          [{ address: pinned.address, family: pinned.family }],
        );
      } else {
        callback(null, pinned.address, pinned.family);
      }
    };

    const reqOptions: https.RequestOptions = {
      protocol: url.protocol,
      hostname: bareHost,
      port: url.port ? Number(url.port) : isHttps ? 443 : 80,
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      lookup: pinnedLookup,
      headers: {
        Host: url.host,
        Accept: acceptHeader,
        'Accept-Encoding': 'identity',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      ...(isHttps && !net.isIP(bareHost) ? { servername: bareHost } : {}),
    };

    const req = requestFn(reqOptions, (res) => {
      const headers = new Headers();
      for (const [key, val] of Object.entries(res.headers)) {
        if (val === undefined) continue;
        if (Array.isArray(val)) {
          for (const v of val) headers.append(key, v);
        } else {
          headers.set(key, val);
        }
      }
      resolve({
        status: res.statusCode ?? 0,
        headers,
        stream: res,
      });
    });

    req.setTimeout(FETCH_TIMEOUT_MS, () => {
      req.destroy(new Error('Remote request timed out.'));
    });

    req.on('error', (err) => reject(err));
    req.end();
  });
}

export async function safeValidatedFetch(
  rawUrl: string,
  acceptHeader: string,
  deps?: SafeFetchDependencies,
): Promise<
  | { ok: true; response: PinnedHttpResponse; finalUrl: string; pinnedAddress: string }
  | { ok: false; status: number; error: string }
> {
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const syntax = validateRemoteUrlSyntax(currentUrl);
    if (!syntax.ok) {
      return { ok: false, status: 400, error: syntax.error };
    }

    const hostCheck = await resolveAndPinPublicHost(syntax.url.hostname, deps?.lookup);
    if (!hostCheck.ok) {
      return { ok: false, status: 403, error: hostCheck.error };
    }

    let response: PinnedHttpResponse;
    try {
      response = await executePinnedHttpRequest(syntax.url, hostCheck, acceptHeader, deps);
    } catch {
      return { ok: false, status: 502, error: 'Could not reach the remote server.' };
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      response.stream.resume();
      response.stream.destroy();
      if (!location) {
        return { ok: false, status: 502, error: 'Remote server sent an empty redirect.' };
      }
      try {
        currentUrl = new URL(location, syntax.url.href).href;
      } catch {
        return { ok: false, status: 502, error: 'Remote server sent an invalid redirect.' };
      }
      continue;
    }

    if (response.status < 200 || response.status >= 300) {
      response.stream.resume();
      response.stream.destroy();
      return {
        ok: false,
        status: 502,
        error: `Remote server returned HTTP ${response.status}.`,
      };
    }

    return {
      ok: true,
      response,
      finalUrl: syntax.url.href,
      pinnedAddress: hostCheck.address,
    };
  }

  return { ok: false, status: 502, error: 'Too many redirects while fetching link.' };
}

async function fetchImageOnly(
  imageUrl: string,
  deps?: SafeFetchDependencies,
): Promise<{ ok: true; mimeType: string; bytes: Uint8Array; finalUrl: string } | { ok: false }> {
  const fetched = await safeValidatedFetch(
    imageUrl,
    'image/avif,image/webp,image/png,image/jpeg,image/gif,image/*;q=0.9,*/*;q=0.1',
    deps,
  );
  if (!fetched.ok) return { ok: false };

  const declared = (fetched.response.headers.get('content-type') || '').toLowerCase();
  const contentLen = Number(fetched.response.headers.get('content-length') || '0');
  if (contentLen > MAX_IMAGE_BYTES) {
    fetched.response.stream.destroy();
    return { ok: false };
  }

  const bytes = await readNodeStreamWithLimit(fetched.response.stream, MAX_IMAGE_BYTES);
  if (!bytes || bytes.byteLength === 0) return { ok: false };

  const verifiedMime = detectSafeImageMime(bytes, declared);
  if (!verifiedMime || !SAFE_IMAGE_MIMES.has(verifiedMime)) {
    return { ok: false };
  }

  return { ok: true, mimeType: verifiedMime, bytes, finalUrl: fetched.finalUrl };
}

/**
 * Fetches an external image URL (or extracts & archives a webpage's OpenGraph preview image)
 * with DNS IP pinning, redirect-hop re-validation, byte caps, and magic-byte verification (INV-007).
 */
export async function fetchSafeRemoteMedia(
  rawUrl: string,
  deps?: SafeFetchDependencies,
): Promise<SafeMediaFetchResult> {
  const fetched = await safeValidatedFetch(
    rawUrl,
    'image/avif,image/webp,image/png,image/jpeg,image/gif,image/*;q=0.9,text/html;q=0.7,*/*;q=0.1',
    deps,
  );
  if (!fetched.ok) {
    return fetched;
  }

  const contentType = (fetched.response.headers.get('content-type') || '').toLowerCase();
  const baseType = contentType.split(';')[0].trim();

  if (baseType.startsWith('image/') || baseType === 'application/octet-stream' || !baseType) {
    const contentLen = Number(fetched.response.headers.get('content-length') || '0');
    if (contentLen > MAX_IMAGE_BYTES) {
      fetched.response.stream.destroy();
      return { ok: false, status: 413, error: 'Image is larger than the 12 MB limit.' };
    }

    const bytes = await readNodeStreamWithLimit(fetched.response.stream, MAX_IMAGE_BYTES);
    if (!bytes) {
      return { ok: false, status: 413, error: 'Image is larger than the 12 MB limit.' };
    }

    const verifiedMime = detectSafeImageMime(bytes, baseType);
    if (verifiedMime && SAFE_IMAGE_MIMES.has(verifiedMime)) {
      return {
        ok: true,
        resolution: 'image',
        finalUrl: fetched.finalUrl,
        mimeType: verifiedMime,
        bytes,
      };
    }

    return { ok: false, status: 422, error: 'Link did not return a supported image format.' };
  }

  if (baseType === 'text/html' || baseType === 'application/xhtml+xml') {
    const htmlBytes = await readNodeStreamPrefix(fetched.response.stream, MAX_HTML_BYTES);
    if (!htmlBytes) {
      return { ok: true, resolution: 'webpage-meta', finalUrl: fetched.finalUrl };
    }

    const html = new TextDecoder('utf-8', { fatal: false }).decode(htmlBytes);
    const meta = extractHtmlImageMeta(html, fetched.finalUrl);

    if (meta.imageUrl) {
      const preview = await fetchImageOnly(meta.imageUrl, deps);
      if (preview.ok) {
        return {
          ok: true,
          resolution: 'webpage-preview',
          finalUrl: fetched.finalUrl,
          title: meta.title,
          description: meta.description,
          siteName: meta.siteName,
          author: meta.author,
          themeColor: meta.themeColor,
          imageUrl: preview.finalUrl,
          mimeType: preview.mimeType,
          bytes: preview.bytes,
        };
      }
    }

    return {
      ok: true,
      resolution: 'webpage-meta',
      finalUrl: fetched.finalUrl,
      title: meta.title,
      description: meta.description,
      siteName: meta.siteName,
      author: meta.author,
      themeColor: meta.themeColor,
    };
  }

  fetched.response.stream.destroy();
  return {
    ok: false,
    status: 422,
    error: 'Unsupported link content type.',
  };
}
