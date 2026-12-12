import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectSafeImageMime,
  extractHtmlImageMeta,
  isPrivateOrReservedIp,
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

test('extractHtmlImageMeta parses OpenGraph title, description, and relative image URL', () => {
  const html = `
    <html>
      <head>
        <title>Fallback Title</title>
        <meta property="og:title" content="Swiss Poster &amp; Grid" />
        <meta property="og:description" content="Editorial study" />
        <meta property="og:image" content="/media/poster-1962.jpg" />
      </head>
    </html>
  `;
  const meta = extractHtmlImageMeta(html, 'https://archive.example.org/work/1962');
  assert.equal(meta.title, 'Swiss Poster & Grid');
  assert.equal(meta.description, 'Editorial study');
  assert.equal(meta.imageUrl, 'https://archive.example.org/media/poster-1962.jpg');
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
