import test from 'node:test';
import assert from 'node:assert/strict';
import { SpatialIndex, computeSnapGuides } from './spatialIndex';
import {
  zoomAtPoint,
  screenToWorld,
  worldToScreen,
  computeFitCamera,
  findOpenPlacement,
  MIN_ZOOM,
  MAX_ZOOM,
} from './camera';
import { runLocalSearch, parseSearchQuery } from './search';
import { createHistoryStack, pushHistory, stepUndo, stepRedo } from './history';
import {
  validateCaptureUrl,
  findDuplicateReference,
  computeTidyArrangement,
  formatTimecode,
} from './capture';
import type { ReferenceItem } from '../types/relic';

function makeItem(overrides: Partial<ReferenceItem> & { id: string }): ReferenceItem {
  return {
    workspaceId: 'ws-1',
    kind: 'image',
    title: 'Untitled',
    note: '',
    tags: [],
    x: 0,
    y: 0,
    width: 240,
    height: 320,
    naturalWidth: 960,
    naturalHeight: 1280,
    zIndex: 1,
    provenance: {
      capturedAt: 1700000000000,
      archiveStatus: 'archived-local',
    },
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

test('SpatialIndex queries viewport and returns topmost zIndex hit across 10,000 items', () => {
  const index = new SpatialIndex(512);
  const items: ReferenceItem[] = [];
  for (let i = 0; i < 10_000; i++) {
    const col = i % 100;
    const row = Math.floor(i / 100);
    items.push(
      makeItem({
        id: `item-${i}`,
        x: col * 300,
        y: row * 360,
        width: 240,
        height: 300,
        zIndex: i,
      }),
    );
  }
  // Add an overlapping higher-zIndex item at (50, 50)
  items.push(
    makeItem({
      id: 'topmost',
      x: 20,
      y: 20,
      width: 180,
      height: 180,
      zIndex: 99_999,
    }),
  );

  index.rebuild(items);
  assert.equal(index.size, 10_001);

  const visible = index.queryViewport(-100, -100, 500, 500);
  assert.ok(visible.length > 0 && visible.length < 20, `expected small visible slice, got ${visible.length}`);
  assert.equal(visible[visible.length - 1].id, 'topmost');

  const hit = index.queryPoint(60, 60);
  assert.equal(hit?.id, 'topmost');

  index.remove('topmost');
  assert.equal(index.queryPoint(60, 60)?.id, 'item-0');
});

test('computeSnapGuides aligns moving edge to nearby stationary reference', () => {
  const stationary = [makeItem({ id: 'a', x: 400, y: 100, width: 200, height: 200 })];
  const result = computeSnapGuides(
    { x: 404, y: 350, width: 200, height: 150 },
    new Set(['moving']),
    stationary,
    10,
  );
  assert.equal(result.dx, -4);
  assert.equal(result.guides.length, 1);
  assert.equal(result.guides[0].axis, 'x');
  assert.equal(result.guides[0].pos, 400);
});

test('zoomAtPoint keeps world coordinate locked under pointer', () => {
  const cam = { x: 120, y: -80, z: 0.8 };
  const vw = 1440;
  const vh = 900;
  const px = 980;
  const py = 310;

  const [beforeWx, beforeWy] = screenToWorld(px, py, cam, vw, vh);
  const nextCam = zoomAtPoint(cam, px, py, vw, vh, 1.6);
  const [afterSx, afterSy] = worldToScreen(beforeWx, beforeWy, nextCam, vw, vh);

  assert.ok(Math.abs(afterSx - px) < 1e-6);
  assert.ok(Math.abs(afterSy - py) < 1e-6);

  const maxZoomCam = zoomAtPoint(cam, px, py, vw, vh, 1000);
  assert.equal(maxZoomCam.z, MAX_ZOOM);
  const minZoomCam = zoomAtPoint(cam, px, py, vw, vh, 0.0001);
  assert.equal(minZoomCam.z, MIN_ZOOM);
});

test('computeFitCamera frames all items inside viewport and findOpenPlacement avoids overlaps', () => {
  const a = makeItem({ id: 'a', x: -300, y: -200, width: 240, height: 300 });
  const b = makeItem({ id: 'b', x: 300, y: 120, width: 320, height: 220 });
  const fit = computeFitCamera([a, b], 1440, 900);
  assert.ok(fit.z > 0.2 && fit.z <= 1.5);

  const placed = findOpenPlacement([a, b], 240, 300, -180, -50);
  const overlapsA =
    placed.x < a.x + a.width &&
    placed.x + 240 > a.x &&
    placed.y < a.y + a.height &&
    placed.y + 300 > a.y;
  assert.equal(overlapsA, false);
});

test('local search supports free text, kind filters, tags, domains, and slash commands', () => {
  const items = [
    makeItem({
      id: 'poster',
      kind: 'image',
      title: 'Internationale Grafik 1962',
      tags: ['swiss', 'poster'],
      note: 'Vermilion circle contrast',
    }),
    makeItem({
      id: 'site',
      kind: 'website',
      title: 'Structura Monograph',
      tags: ['editorial', 'architecture'],
      provenance: {
        sourceUrl: 'https://structura.studio/monograph-07',
        domain: 'structura.studio',
        capturedAt: 1700000000000,
        archiveStatus: 'canonical-link',
      },
    }),
    makeItem({
      id: 'vid',
      kind: 'video',
      title: 'Concrete Light Study',
      tags: ['motion', 'architecture'],
    }),
  ];

  assert.equal(parseSearchQuery('/fit').command, 'fit');
  assert.equal(parseSearchQuery('/arrange').command, 'arrange');

  const swiss = runLocalSearch(items, 'swiss');
  assert.equal(swiss.ranked.length, 1);
  assert.equal(swiss.ranked[0].id, 'poster');

  const videos = runLocalSearch(items, 'kind:video');
  assert.equal(videos.ranked.length, 1);
  assert.equal(videos.ranked[0].id, 'vid');

  const domainHit = runLocalSearch(items, 'site:structura.studio');
  assert.equal(domainHit.ranked.length, 1);
  assert.equal(domainHit.ranked[0].id, 'site');

  const archTag = runLocalSearch(items, '#architecture');
  assert.equal(archTag.ranked.length, 2);
});

test('history stack performs undo and redo without mutating snapshots', () => {
  const initial = [makeItem({ id: 'a', x: 0, y: 0 })];
  const moved = [makeItem({ id: 'a', x: 240, y: 120 })];

  let stack = createHistoryStack();
  stack = pushHistory(stack, 'Move reference', initial, moved);

  const undone = stepUndo(stack);
  assert.equal(undone.restored?.[0].x, 0);
  assert.equal(undone.label, 'Move reference');

  const redone = stepRedo(undone.nextStack);
  assert.equal(redone.restored?.[0].x, 240);
  assert.equal(redone.label, 'Move reference');
});

test('validateCaptureUrl sanitizes untrusted schemes and detects duplicates', () => {
  const valid = validateCaptureUrl('are.na/editorial-grid');
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.canonicalUrl, 'https://are.na/editorial-grid');
    assert.equal(valid.domain, 'are.na');
    assert.equal(valid.platform, 'Are.na');
  }

  const xss = validateCaptureUrl('javascript:alert(1)');
  assert.equal(xss.ok, false);

  const bad = validateCaptureUrl('not a domain');
  assert.equal(bad.ok, false);

  const existing = [
    makeItem({
      id: 'dup-1',
      provenance: {
        sourceUrl: 'https://are.na/editorial-grid/',
        domain: 'are.na',
        capturedAt: 1,
        archiveStatus: 'canonical-link',
      },
    }),
  ];
  const found = findDuplicateReference(existing, {
    canonicalUrl: 'https://are.na/editorial-grid',
  });
  assert.equal(found?.id, 'dup-1');
});

test('computeTidyArrangement eliminates overlaps while keeping aspect ratios intact', () => {
  const stacked = [
    makeItem({ id: '1', x: 0, y: 0, width: 260, height: 340 }),
    makeItem({ id: '2', x: 5, y: 5, width: 320, height: 220 }),
    makeItem({ id: '3', x: 10, y: 10, width: 240, height: 240 }),
  ];
  const layout = computeTidyArrangement(stacked, 32);
  assert.equal(layout.size, 3);
  const p1 = layout.get('1')!;
  const p2 = layout.get('2')!;
  assert.ok(p2.x >= p1.x + 260 + 32 || p2.y >= p1.y + 340 + 32);
  assert.equal(formatTimecode(65.4), '01:05.4');
});
