import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { relicStorage } from './storage';
import { IndexedDbRuntimeBridge } from '../runtime/indexedDbBridge';
import { FlatSpatialIndex } from '../runtime/spatialSoa';

test('v3 upgrade indexes implicit roots, keeps scoped reads off the workspace scan, and follows moves', async () => {
  const item = { id: 'legacy', workspaceId: 'library-default', title: 'Grid', note: '', tags: [],
    kind: 'image' as const, x: 0, y: 1, width: 10, height: 20, naturalWidth: 10, naturalHeight: 20,
    zIndex: 2, provenance: { capturedAt: 1, archiveStatus: 'archived-local' as const }, createdAt: 1, updatedAt: 1 };
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.open('relic-library-v1', 3);
    req.onupgradeneeded = () => {
      const refs = req.result.createObjectStore('references', { keyPath: 'id' });
      refs.createIndex('byWorkspace', 'workspaceId');
      refs.add(item);
      refs.add({ ...item, id: 'inside', folderId: 'focus' });
      refs.add({ ...item, id: 'other', workspaceId: 'other', folderId: 'focus' });
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => { req.result.close(); resolve(); };
  });
  await relicStorage.init();
  const bridge = new IndexedDbRuntimeBridge(relicStorage);
  const original = relicStorage.listReferences;
  relicStorage.listReferences = async () => { throw Error('unexpected full scan'); };
  try {
    const ws = item.workspaceId;
    const ids = async (id: string) => (await bridge.listObjects(ws, id)).map(o => o.id);
    assert.deepEqual(await ids('root:' + ws), ['legacy']);
    assert.deepEqual(await ids('focus'), ['inside']);
    assert.equal((await bridge.getObject('legacy'))?.title, 'Grid');
    await relicStorage.saveReference({ ...item, folderId: 'focus', zIndex: 1 });
    assert.deepEqual(await ids('root:' + ws), []);
    assert.deepEqual(await ids('focus'), ['legacy', 'inside']);
    assert.equal((await bridge.searchObjects(ws, 'Grid', 5, { folderId: 'focus' })).length, 2);
    await relicStorage.saveReference(item);
    assert.deepEqual(await ids('root:' + ws), ['legacy']);
  } finally { relicStorage.listReferences = original; }
});

test('packed index agrees with brute force across key widths, overlapping and negative bounds', () => {
  for (const n of [0, 1, 16, 17, 4096, 4097, 25000]) {
    const index = new FlatSpatialIndex(n);
    const rows = Array.from({length: n}, (_, i) => {
      const x = i % 3 ? i * 139 % 1024 - 512 : 0;
      const y = i % 3 ? i * 733 % 997 - 500 : 0;
      index.add(x, y, x + 7, y + 10);
      return { x, y, i };
    });
    index.finish();
    for (let x = -512; x <= 512; x += 32) {
      const expected = rows.filter(r => r.x <= x + 80 && r.x + 7 >= x && r.y <= 100 && r.y + 10 >= -20);
      assert.deepEqual(index.search(x, -20, x + 80, 100).sort((a,b) => a-b), expected.map(r => r.i));
    }
  }
});
