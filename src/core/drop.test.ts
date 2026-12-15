import test from 'node:test';
import assert from 'node:assert/strict';
import { CanvasEngine } from '../canvas/CanvasEngine';
import { SpatialIndex } from './spatialIndex';
import type { ReferenceItem } from '../types/relic';

test('folder stays at the latest drop through slow, overlapping and failed saves', async () => {
  // Exercise the real viewport and hit index without a DOM or animation timer.
  const spatial = new SpatialIndex();
  const saves: Array<(saved: boolean) => void> = [];
  const engine: CanvasEngine = Object.assign(Object.create(CanvasEngine.prototype), {
    spatial, itemById: new Map(), itemAlpha: new Map(), pendingDrops: new Map(),
    selectedIds: new Set(['folder']), dragCurrentPositions: new Map(),
    cam: { x: 0, y: 0, z: 1 }, vw: 640, vh: 480, rafId: 1,
    callbacks: {
      onMoveCommit: () => new Promise<boolean>(resolve => saves.push(resolve)),
      onSelectionScreenRect() {},
    },
  });
  const items = (x: number) => [{ id: 'folder', kind: 'folder', x, y: 0, width: 40, height: 40 } as ReferenceItem];
  const drop = (x: number) => engine['commitDrop'](new Map([['folder', { x, y: 0 }]]));
  const check = (x: number) => {
    assert.deepEqual(engine['getVisibleItems']().map(item => item.x), [x]);
    assert.equal(spatial.queryPoint(x + 1, 1)?.id, 'folder');
    assert.equal(engine['itemById'].get('folder')?.x, x);
    assert.equal(spatial.queryPoint(1, 1), null);
  };
  engine.setItems(items(0));
  const first = drop(90);
  check(90);
  const second = drop(180);
  check(180);
  saves[0](true);
  await first;
  engine.setItems(items(90));
  check(180);
  saves[1](false);
  await second;
  check(90);
  const third = drop(270);
  saves[2](true);
  await third;
  check(270);
  engine.setItems(items(270));
  check(270);
  engine.setItems(items(90)); // undo
  check(90);
});
