import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import {
  detectSafeImageMime,
  extractHtmlImageMeta,
  isPrivateOrReservedIp,
  safeValidatedFetch,
  validateRemoteUrlSyntax,
} from './mediaFetcher.ts';
import {
  extractFirstUrlFromUriList,
  extractImageUrlFromHtml,
  validateCaptureUrl,
} from '../core/capture.ts';

test('isPrivateOrReservedIp blocks loopback, private, link-local, metadata, and IPv4-mapped IPv6 addresses', () => {
  const blocked = [
    '127.0.0.1',
    '127.255.255.254',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    '::ffff:7f00:1',
  ];
  for (const ip of blocked) {
    assert.equal(isPrivateOrReservedIp(ip), true, `Expected ${ip} to be blocked`);
  }

  const allowed = ['1.1.1.1', '8.8.8.8', '151.101.1.140', '2606:4700:4700::1111'];
  for (const ip of allowed) {
    assert.equal(isPrivateOrReservedIp(ip), false, `Expected ${ip} to be allowed`);
  }
});

test('validateRemoteUrlSyntax rejects dangerous schemes, credentials, and local hosts', () => {
  assert.equal(validateRemoteUrlSyntax('javascript:alert(1)').ok, false);
  assert.equal(validateRemoteUrlSyntax('file:///etc/passwd').ok, false);
  assert.equal(validateRemoteUrlSyntax('http://localhost:3000/img.png').ok, false);
  assert.equal(validateRemoteUrlSyntax('http://127.0.0.1/secret.png').ok, false);
  assert.equal(validateRemoteUrlSyntax('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validateRemoteUrlSyntax('http://metadata.google.internal/computeMetadata').ok, false);
  assert.equal(validateRemoteUrlSyntax('https://user:pass@example.com/a.png').ok, false);

  const ok = validateRemoteUrlSyntax('https://images.unsplash.com/photo-123?auto=format&fit=crop&w=800');
  assert.equal(ok.ok, true);
});

test('detectSafeImageMime validates magic bytes and rejects scripted SVG payloads', () => {
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  assert.equal(detectSafeImageMime(pngBytes, 'application/octet-stream'), 'image/png');

  const jpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  assert.equal(detectSafeImageMime(jpgBytes, 'image/jpeg'), 'image/jpeg');

  const cleanSvg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>');
  assert.equal(detectSafeImageMime(cleanSvg, 'image/svg+xml'), 'image/svg+xml');

  const xssSvg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  assert.equal(detectSafeImageMime(xssSvg, 'image/svg+xml'), null);

  const htmlDisguisedAsPng = new TextEncoder().encode('<!doctype html><html><body>oops</body></html>');
  assert.equal(detectSafeImageMime(htmlDisguisedAsPng, 'image/png'), null);
});

test('extractHtmlImageMeta parses OpenGraph title, description, siteName, author, safe themeColor, and relative image URL', () => {
  const html = `
    <html>
      <head>
        <title>Fallback Title</title>
        <meta property="og:title" content="Swiss Poster &amp; Grid" />
        <meta property="og:description" content="Editorial study" />
        <meta property="og:site_name" content="Design Archive" />
        <meta name="author" content="Josef M." />
        <meta name="theme-color" content="#c8b090" />
        <meta property="og:image" content="/media/poster-1962.jpg" />
      </head>
    </html>
  `;
  const meta = extractHtmlImageMeta(html, 'https://archive.example.org/work/1962');
  assert.equal(meta.title, 'Swiss Poster & Grid');
  assert.equal(meta.description, 'Editorial study');
  assert.equal(meta.siteName, 'Design Archive');
  assert.equal(meta.author, 'Josef M.');
  assert.equal(meta.themeColor, '#C8B090');
  assert.equal(meta.imageUrl, 'https://archive.example.org/media/poster-1962.jpg');

  const unsafeColorHtml = `<html><head><meta name="theme-color" content="url(javascript:alert(1))" /></head></html>`;
  const unsafeMeta = extractHtmlImageMeta(unsafeColorHtml, 'https://archive.example.org/unsafe');
  assert.equal(unsafeMeta.themeColor, undefined);
});

test('clipboard and drag helpers extract image URLs from HTML and URI lists', () => {
  const fromHtml = extractImageUrlFromHtml(
    '<meta charset="utf-8"><img src="https://images.unsplash.com/photo-1?w=800&amp;fm=webp" alt="chair">',
  );
  assert.equal(fromHtml, 'https://images.unsplash.com/photo-1?w=800&fm=webp');

  assert.equal(extractImageUrlFromHtml('<img src="javascript:alert(1)">'), null);
  assert.equal(
    extractFirstUrlFromUriList('# comment line\nhttps://example.com/poster.png\nhttps://example.com/other'),
    'https://example.com/poster.png',
  );

  const cdnHint = validateCaptureUrl('https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?w=800');
  assert.equal(cdnHint.ok, true);
  if (cdnHint.ok) {
    assert.equal(cdnHint.inferredKind, 'image');
  }
});

test('INV-007: safeValidatedFetch pins resolved public IP into socket lookup and preserves SNI + Host', async () => {
  let seenLookupIp = '';
  let seenServername = '';
  let seenHostHeader = '';

  const fakeHttpsRequest = ((
    options: {
      lookup?: (
        host: string,
        opts: { all?: boolean },
        cb: (err: NodeJS.ErrnoException | null, addr: string, family: number) => void,
      ) => void;
      servername?: string;
      headers?: Record<string, string>;
    },
    callback?: (res: IncomingMessage) => void,
  ) => {
    seenServername = options.servername || '';
    seenHostHeader = options.headers?.Host || '';
    options.lookup?.('cdn.example.com', {}, (_err, addr) => {
      seenLookupIp = addr;
    });

    const req = new EventEmitter() as ClientRequest;
    req.setTimeout = (() => req) as unknown as ClientRequest['setTimeout'];
    req.destroy = (() => req) as unknown as ClientRequest['destroy'];
    req.end = (() => {
      const res = new EventEmitter() as IncomingMessage;
      res.statusCode = 200;
      res.headers = { 'content-type': 'image/png' };
      res.resume = () => res;
      res.destroy = () => res;
      callback?.(res);
      queueMicrotask(() => {
        res.emit('data', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
        res.emit('end');
      });
      return req;
    }) as unknown as ClientRequest['end'];
    return req;
  }) as unknown as typeof import('node:https').request;

  const result = await safeValidatedFetch('https://cdn.example.com/poster.png', 'image/*', {
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    httpsRequest: fakeHttpsRequest,
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.pinnedAddress, '93.184.216.34');
  }
  assert.equal(seenLookupIp, '93.184.216.34');
  assert.equal(seenServername, 'cdn.example.com');
  assert.equal(seenHostHeader, 'cdn.example.com');
});

test('INV-007: safeValidatedFetch blocks mixed DNS responses containing any private IP', async () => {
  const result = await safeValidatedFetch('https://rebind.example.com/img.png', 'image/*', {
    lookup: async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ],
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 403);
  }
});

test('INV-007: safeValidatedFetch blocks redirect hopping from public host to private metadata IP', async () => {
  const fakeHttpsRequest = ((
    _options: unknown,
    callback?: (res: IncomingMessage) => void,
  ) => {
    const req = new EventEmitter() as ClientRequest;
    req.setTimeout = (() => req) as unknown as ClientRequest['setTimeout'];
    req.destroy = (() => req) as unknown as ClientRequest['destroy'];
    req.end = (() => {
      const res = new EventEmitter() as IncomingMessage;
      res.statusCode = 302;
      res.headers = { location: 'http://169.254.169.254/latest/meta-data/' };
      res.resume = () => res;
      res.destroy = () => res;
      callback?.(res);
      return req;
    }) as unknown as ClientRequest['end'];
    return req;
  }) as unknown as typeof import('node:https').request;

  const result = await safeValidatedFetch('https://public.example.com/redirect', 'image/*', {
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    httpsRequest: fakeHttpsRequest,
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 400);
  }
});

test('validateCaptureUrl classifies pin.it and regional Pinterest pin links as Pinterest image references', () => {
  const shortPin = validateCaptureUrl('https://pin.it/1GGPa33Ux');
  assert.equal(shortPin.ok, true);
  if (shortPin.ok) {
    assert.equal(shortPin.platform, 'Pinterest');
    assert.equal(shortPin.inferredKind, 'image');
    assert.equal(shortPin.pathTitle, 'Pinterest pin');
  }

  const regionalPin = validateCaptureUrl('https://es.pinterest.com/pin/810085051762551045/');
  assert.equal(regionalPin.ok, true);
  if (regionalPin.ok) {
    assert.equal(regionalPin.platform, 'Pinterest');
    assert.equal(regionalPin.inferredKind, 'image');
  }
});

test('fetchSafeRemoteMedia extracts og:image from HTML pages larger than MAX_HTML_BYTES (e.g. Pinterest)', async () => {
  const { fetchSafeRemoteMedia, MAX_HTML_BYTES } = await import('./mediaFetcher.ts');
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const bigHtml =
    `<!doctype html><html><head>` +
    `<meta property="og:title" content="Ghost Icon Study" />` +
    `<meta property="og:image" content="https://i.pinimg.com/736x/96/f4/f5/example.png" />` +
    `</head><body>${'x'.repeat(MAX_HTML_BYTES + 140_000)}</body></html>`;

  const fakeHttpsRequest = ((
    options: { hostname?: string; headers?: Record<string, string> },
    callback?: (res: IncomingMessage) => void,
  ) => {
    const req = new EventEmitter() as ClientRequest;
    req.setTimeout = (() => req) as unknown as ClientRequest['setTimeout'];
    req.destroy = (() => req) as unknown as ClientRequest['destroy'];
    req.end = (() => {
      const res = new EventEmitter() as IncomingMessage;
      res.statusCode = 200;
      const isImg = options.hostname === 'i.pinimg.com';
      res.headers = { 'content-type': isImg ? 'image/png' : 'text/html; charset=utf-8' };
      res.resume = () => res;
      res.destroy = () => {
        queueMicrotask(() => res.emit('close'));
        return res;
      };
      callback?.(res);
      setTimeout(() => {
        if (isImg) {
          res.emit('data', pngHeader);
          res.emit('end');
        } else {
          const buf = Buffer.from(bigHtml, 'utf8');
          for (let off = 0; off < buf.length; off += 65536) {
            res.emit('data', buf.subarray(off, off + 65536));
          }
          res.emit('end');
        }
      }, 0);
      return req;
    }) as unknown as ClientRequest['end'];
    return req;
  }) as unknown as typeof import('node:https').request;

  const result = await fetchSafeRemoteMedia('https://es.pinterest.com/pin/810085051762551045/', {
    lookup: async () => [{ address: '151.101.1.140', family: 4 }],
    httpsRequest: fakeHttpsRequest,
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.resolution, 'webpage-preview');
    if (result.resolution === 'webpage-preview') {
      assert.equal(result.title, 'Ghost Icon Study');
      assert.equal(result.mimeType, 'image/png');
      assert.equal(result.imageUrl, 'https://i.pinimg.com/736x/96/f4/f5/example.png');
    }
  }
});


