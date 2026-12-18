import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSelectionConnections,
  computeConnectionGeometry,
  computeDraftConnectionGeometry,
  hitTestConnection,
  hitTestItemPort,
  pruneOrphanConnections,
  removeConnectionsForIds,
  reverseConnection,
  toggleConnectionStyle,
  updateConnectionLabel,
  upsertConnection,
} from './connections';
import type { CanvasConnection, ReferenceItem } from '../types/relic';

function stubItem(partial: Partial<ReferenceItem> & { id: string }): ReferenceItem {
  return {
    workspaceId: 'ws-1',
    folderId: 'root:ws-1',
    kind: 'note',
    title: partial.id,
    note: '',
    tags: [],
    x: 0,
    y: 0,
    width: 240,
    height: 160,
    naturalWidth: 480,
    naturalHeight: 320,
    zIndex: 1,
    provenance: { capturedAt: 1, archiveStatus: 'archived-local' },
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  };
}

test('computeConnectionGeometry picks horizontal right->left ports for left-to-right cards', () => {
  const geom = computeConnectionGeometry(
    { x: 0, y: 0, width: 200, height: 100 },
    { x: 400, y: 20, width: 300, height: 200 },
  );
  assert.equal(geom.start.x, 200);
  assert.equal(geom.start.y, 50);
  assert.equal(geom.end.x, 400);
  assert.equal(geom.end.y, 120);
  assert.ok(geom.cp1.x > geom.start.x);
  assert.ok(geom.cp2.x < geom.end.x);
  assert.ok(Number.isFinite(geom.endAngle));
});

test('computeConnectionGeometry picks vertical bottom->top ports when stacked vertically', () => {
  const geom = computeConnectionGeometry(
    { x: 100, y: 0, width: 200, height: 100 },
    { x: 110, y: 360, width: 200, height: 120 },
  );
  assert.equal(geom.start.x, 200);
  assert.equal(geom.start.y, 100);
  assert.equal(geom.end.x, 210);
  assert.equal(geom.end.y, 360);
});

test('upsertConnection deduplicates same source/target pair and ignores self-loops', () => {
  const base: CanvasConnection = {
    id: 'e1',
    workspaceId: 'ws-1',
    folderId: 'root:ws-1',
    sourceId: 'a',
    targetId: 'b',
    label: 'palette',
    createdAt: 1,
  };
  let list = upsertConnection([], base);
  assert.equal(list.length, 1);

  // Self loop ignored
  list = upsertConnection(list, { ...base, id: 'e2', sourceId: 'a', targetId: 'a' });
  assert.equal(list.length, 1);

  // Same endpoints updates existing edge rather than duplicating
  list = upsertConnection(list, { ...base, id: 'e3', label: 'type scale' });
  assert.equal(list.length, 1);
  assert.equal(list[0].label, 'type scale');
});

test('pruneOrphanConnections and removeConnectionsForIds clean up deleted items', () => {
  const edges: CanvasConnection[] = [
    { id: 'e1', workspaceId: 'ws-1', sourceId: 'a', targetId: 'b', createdAt: 1 },
    { id: 'e2', workspaceId: 'ws-1', sourceId: 'b', targetId: 'c', createdAt: 2 },
  ];
  assert.equal(pruneOrphanConnections(edges, new Set(['a', 'b'])).length, 1);
  assert.equal(removeConnectionsForIds(edges, new Set(['b'])).length, 0);
});

test('buildSelectionConnections fans cards into a single live website window', () => {
  const sketch = stubItem({
    id: 'sk-1',
    x: 0,
    y: 0,
    sketch: { viewWidth: 320, viewHeight: 220, strokes: [], shapes: [] },
  });
  const palette = stubItem({
    id: 'pal-1',
    x: 0,
    y: 260,
    kind: 'typography',
    typography: {
      family: 'Palette',
      specimenGlyph: '#111111',
      specimenLine: '#111111 · #F5F5F5',
      weights: '2 swatches',
      classification: 'Color swatch',
      styleVariant: 'mono',
      backgroundHex: '#111111',
    },
  });
  const website = stubItem({
    id: 'web-1',
    kind: 'website',
    x: 500,
    y: 0,
    liveArtifact: { html: '<h1>Live</h1>', windowLabel: 'Product window' },
  });

  let n = 0;
  const built = buildSelectionConnections([sketch, palette, website], 'ws-1', 'root:ws-1', (p) => `${p}-${++n}`);
  assert.equal(built.length, 2);
  assert.equal(built[0].sourceId, 'sk-1');
  assert.equal(built[0].targetId, 'web-1');
  assert.equal(built[0].label, 'wireframe');
  assert.equal(built[0].style, 'dashed');
  assert.equal(built[1].sourceId, 'pal-1');
  assert.equal(built[1].targetId, 'web-1');
  assert.equal(built[1].label, 'palette');
});

test('hitTestItemPort detects cardinal edge ports and computeDraftConnectionGeometry snaps to target box', () => {
  const box = { x: 100, y: 100, width: 200, height: 100 };
  const hitRight = hitTestItemPort(305, 152, 'item-1', box, 14);
  assert.equal(hitRight?.side, 'right');
  assert.equal(hitRight?.itemId, 'item-1');
  assert.equal(hitTestItemPort(200, 150, 'item-1', box, 14), null);

  const draftFree = computeDraftConnectionGeometry(box, 'right', { x: 460, y: 210 });
  assert.equal(draftFree.start.x, 300);
  assert.equal(draftFree.end.x, 460);

  const target = { x: 500, y: 100, width: 200, height: 100 };
  const draftSnap = computeDraftConnectionGeometry(box, 'right', { x: 550, y: 150 }, target);
  assert.equal(draftSnap.end.x, 500);
  assert.equal(draftSnap.end.y, 150);
});

test('hitTestConnection hits curved Bézier lines and editing helpers reverse, toggle style, and relabel', () => {
  const a = stubItem({ id: 'a', x: 0, y: 0, width: 200, height: 100 });
  const b = stubItem({ id: 'b', x: 400, y: 0, width: 200, height: 100 });
  const items = new Map([
    [a.id, a],
    [b.id, b],
  ]);
  const edges: CanvasConnection[] = [
    { id: 'e1', workspaceId: 'ws-1', sourceId: 'a', targetId: 'b', label: 'wireframe', style: 'solid', createdAt: 1 },
  ];

  // Midpoint between right edge of a (200,50) and left edge of b (400,50) is (300,50)
  const hit = hitTestConnection(300, 52, edges, items, (it) => ({ x: it.x, y: it.y }), 10);
  assert.equal(hit?.id, 'e1');
  assert.equal(hitTestConnection(300, 160, edges, items, (it) => ({ x: it.x, y: it.y }), 10), null);

  const reversed = reverseConnection(edges, 'e1');
  assert.equal(reversed[0].sourceId, 'b');
  assert.equal(reversed[0].targetId, 'a');

  const dashed = toggleConnectionStyle(reversed, 'e1');
  assert.equal(dashed[0].style, 'dashed');

  const relabeled = updateConnectionLabel(dashed, 'e1', '  builds into  ');
  assert.equal(relabeled[0].label, 'builds into');
});
