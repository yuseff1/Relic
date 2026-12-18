import test from 'node:test';
import assert from 'node:assert/strict';
import {
  colorDistanceRgb,
  extractDominantColorsFromRgba,
  hexToRgb,
  normalizeHex,
  parseHexesFromText,
  relativeLuminance,
  rgbToHex,
} from './colorPalette.ts';
import {
  alignItems,
  buildSpatialFrameItem,
  computeFrameBoundsForItems,
  distributeItems,
  getFrameMemberIds,
  isSpatialFrame,
  tidyItemsGrid,
} from './spatialFrames.ts';
import {
  analyzeShotPacing,
  computeFrameDifference,
  computeShotSampleTimestamps,
  planShotStripLayout,
} from './videoShots.ts';
import { computeLocalTasteProfile, findSimilarItems, getItemHexPalette } from './tasteEngine.ts';
import { referenceItemToSpatialObject, spatialObjectToReferenceItem } from '../runtime/types.ts';
import type { CanvasConnection, ReferenceItem } from '../types/relic.ts';

function makeRef(overrides: Partial<ReferenceItem> & { id: string }): ReferenceItem {
  const now = 1700000000000;
  return {
    workspaceId: 'ws-1',
    folderId: 'root:ws-1',
    kind: 'image',
    title: overrides.id,
    note: '',
    tags: [],
    x: 0,
    y: 0,
    width: 240,
    height: 180,
    naturalWidth: 480,
    naturalHeight: 360,
    zIndex: 1,
    provenance: { capturedAt: now, archiveStatus: 'archived-local' },
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test('colorPalette extracts distinct dominant colors and parses hex tokens accurately', () => {
  assert.equal(normalizeHex('#abc'), '#AABBCC');
  assert.equal(normalizeHex('1a2b3c'), '#1A2B3C');
  assert.equal(normalizeHex('not-a-color'), null);
  assert.deepEqual(hexToRgb('#FF8000'), { r: 255, g: 128, b: 0 });
  assert.equal(rgbToHex(16, 32, 48), '#102030');
  assert.ok(relativeLuminance({ r: 255, g: 255, b: 255 }) > 0.99);
  assert.ok(relativeLuminance({ r: 0, g: 0, b: 0 }) < 0.01);
  assert.equal(colorDistanceRgb({ r: 0, g: 0, b: 0 }, { r: 0, g: 0, b: 0 }), 0);
  assert.ok(colorDistanceRgb({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }) > 700);
  assert.deepEqual(parseHexesFromText('Stone #c8b090 and accent #223344 plus #c8b090'), ['#C8B090', '#223344']);

  // Build synthetic 10x10 RGBA buffer: 60% sandstone (#C8A882), 30% obsidian (#181818), 10% rust (#B44020)
  const buf = new Uint8ClampedArray(100 * 4);
  for (let i = 0; i < 100; i++) {
    const [r, g, b] = i < 60 ? [200, 168, 130] : i < 90 ? [24, 24, 24] : [180, 64, 32];
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = 255;
  }
  const palette = extractDominantColorsFromRgba(buf, 10, 10, 5);
  assert.equal(palette.length, 3);
  // Sorted dark -> light: obsidian, rust, sandstone
  assert.ok(colorDistanceRgb(hexToRgb(palette[0])!, { r: 24, g: 24, b: 24 }) < 30);
  assert.ok(colorDistanceRgb(hexToRgb(palette[1])!, { r: 180, g: 64, b: 32 }) < 30);
  assert.ok(colorDistanceRgb(hexToRgb(palette[2])!, { r: 200, g: 168, b: 130 }) < 30);
});

test('spatialFrames computes containment, alignment, distribution, and tidy grid layouts', () => {
  const a = makeRef({ id: 'a', x: 100, y: 120, width: 200, height: 140 });
  const b = makeRef({ id: 'b', x: 420, y: 200, width: 160, height: 120 });
  const c = makeRef({ id: 'c', x: 800, y: 80, width: 220, height: 160 });
  const outside = makeRef({ id: 'out', x: 2000, y: 2000, width: 200, height: 150 });

  const bounds = computeFrameBoundsForItems([a, b], 32, 42);
  assert.equal(bounds.x, 68);
  assert.equal(bounds.y, 46);
  assert.equal(bounds.width, 580 - 100 + 64);
  assert.equal(bounds.height, 320 - 120 + 64 + 42);

  const frame = buildSpatialFrameItem({
    id: 'frame-1',
    workspaceId: 'ws-1',
    folderId: 'root:ws-1',
    label: 'Hero Direction',
    tint: 'sand',
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minZIndex: 1,
  });
  assert.equal(isSpatialFrame(frame), true);
  assert.equal(isSpatialFrame(a), false);

  const members = getFrameMemberIds(frame, [frame, a, b, outside]);
  assert.deepEqual(members.sort(), ['a', 'b']);

  const alignedLeft = alignItems([a, b, c], ['a', 'b', 'c'], 'left');
  assert.deepEqual(
    alignedLeft.map((p) => p.x),
    [100, 100, 100],
  );

  const alignedBottom = alignItems([a, b, c], ['a', 'b', 'c'], 'bottom');
  assert.deepEqual(
    alignedBottom.map((p) => p.y + p.height),
    [320, 320, 320],
  );

  const distH = distributeItems([a, b, c], ['a', 'b', 'c'], 'horizontal');
  const distB = distH.find((p) => p.id === 'b')!;
  // Free space between a(100..300) and c(800..1020) is 500, minus b.width(160) = 340 -> gap 170 -> b.x = 470
  assert.equal(distB.x, 470);

  const tidied = tidyItemsGrid([a, b, c], ['a', 'b', 'c'], 24);
  assert.equal(tidied.length, 3);
  const ta = tidied.find((it) => it.id === 'a')!;
  const tb = tidied.find((it) => it.id === 'b')!;
  const tc = tidied.find((it) => it.id === 'c')!;
  assert.equal(Math.min(ta.x, tb.x, tc.x), 100);
  assert.equal(Math.min(ta.y, tb.y, tc.y), 80);
});

test('videoShots computes sample timestamps, frame difference, pacing cadence, and strip layout', () => {
  const stamps = computeShotSampleTimestamps(18, 6);
  assert.equal(stamps.length, 6);
  assert.ok(stamps[0] > 0 && stamps[5] < 18);

  const dark = new Uint8ClampedArray(64).fill(20);
  const bright = new Uint8ClampedArray(64).fill(230);
  assert.equal(computeFrameDifference(dark, dark), 0);
  assert.ok(computeFrameDifference(dark, bright) > 0.7);

  const contemplative = analyzeShotPacing(30, [2, 8, 14, 20, 26]);
  assert.equal(contemplative.cadence, 'contemplative');
  assert.equal(contemplative.avgShotSec, 6);

  const kinetic = analyzeShotPacing(9, [0.8, 2.2, 3.6, 5.1, 6.6, 8.0]);
  assert.equal(kinetic.cadence, 'kinetic');
  assert.equal(kinetic.markers.length, 6);

  const slots = planShotStripLayout({ x: 100, y: 100, width: 400, height: 225 }, 180, 108, 6, 16);
  assert.equal(slots.length, 6);
  assert.equal(slots[0].y, 100 + 225 + 52);
  assert.equal(slots[1].x - slots[0].x, 180 + 16);
});

test('tasteEngine computes local Taste DNA and ranks visually & semantically similar items', () => {
  const dune1 = makeRef({
    id: 'dune-1',
    title: 'Arrakis Sandstone Facade',
    tags: ['brutalist', 'desert', 'stone'],
    paletteHexes: ['#C4A682', '#3B3630', '#181614'],
    provenance: { domain: 'archdaily.com', capturedAt: 1, archiveStatus: 'archived-local' },
  });
  const dune2 = makeRef({
    id: 'dune-2',
    title: 'Desert Monolith Courtyard',
    tags: ['brutalist', 'desert', 'monolith'],
    paletteHexes: ['#C8AA86', '#38332D'],
    provenance: { domain: 'archdaily.com', capturedAt: 2, archiveStatus: 'archived-local' },
  });
  const neon = makeRef({
    id: 'neon-1',
    title: 'Cyberpunk UI Kit',
    kind: 'website',
    tags: ['neon', 'ui'],
    paletteHexes: ['#00FFAA', '#FF00CC'],
    provenance: { domain: 'dribbble.com', capturedAt: 3, archiveStatus: 'canonical-link' },
  });
  const links: CanvasConnection[] = [
    {
      id: 'edge-1',
      workspaceId: 'ws-1',
      folderId: 'root:ws-1',
      sourceId: 'dune-1',
      targetId: 'dune-2',
      style: 'solid',
      arrow: 'end',
      createdAt: 1,
    },
  ];

  assert.deepEqual(getItemHexPalette(dune1), ['#C4A682', '#3B3630', '#181614']);

  const profile = computeLocalTasteProfile([dune1, dune2, neon], links);
  assert.equal(profile.itemCount, 3);
  assert.equal(profile.topTags[0].tag, 'brutalist');
  assert.equal(profile.topDomains[0].domain, 'archdaily.com');
  assert.ok(profile.paletteDna.length >= 2);
  assert.ok(profile.brief.includes('brutalist'));

  const similar = findSimilarItems('dune-1', [dune1, dune2, neon], links, 5);
  assert.ok(similar.length >= 1);
  assert.equal(similar[0].item.id, 'dune-2');
  assert.ok(similar[0].reasons.some((r) => r.includes('palette') || r.includes('tags') || r.includes('Linked')));
});

test('runtime SpatialObject round-trip preserves SpatialFrame, paletteHexes, and video shotMarkers', () => {
  const frame = buildSpatialFrameItem({
    id: 'frame-rt',
    workspaceId: 'ws-1',
    folderId: 'root:ws-1',
    label: 'Act I References',
    tint: 'warm',
    x: 40,
    y: 60,
    width: 640,
    height: 420,
    minZIndex: 1,
  });
  const roundTrippedFrame = spatialObjectToReferenceItem(referenceItemToSpatialObject(frame));
  assert.deepEqual(roundTrippedFrame.frame, frame.frame);
  assert.equal(isSpatialFrame(roundTrippedFrame), true);

  const videoRef = makeRef({
    id: 'vid-rt',
    kind: 'video',
    title: 'Monolith Motion Study',
    paletteHexes: ['#B89A78', '#221E1B'],
    video: {
      durationSec: 12,
      avgShotSec: 2,
      pacingLabel: 'kinetic',
      shotMarkers: [{ timeSec: 1, label: 'Shot 01', changeScore: 0.42, isCut: true }],
    },
  });
  const rtVid = spatialObjectToReferenceItem(referenceItemToSpatialObject(videoRef));
  assert.deepEqual(rtVid.paletteHexes, ['#B89A78', '#221E1B']);
  assert.equal(rtVid.video?.avgShotSec, 2);
  assert.equal(rtVid.video?.pacingLabel, 'kinetic');
  assert.equal(rtVid.video?.shotMarkers?.[0].label, 'Shot 01');
});
