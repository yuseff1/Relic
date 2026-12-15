import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ReferenceItem } from '../types/relic';
import { WorkerSearchClient } from './searchClient';

test('typing reuses the folder index and the current query follows edits, deletes and navigation', async t => {
  const client = new WorkerSearchClient();
  t.after(() => client.destroy());
  const first: ReferenceItem = {
    id: 'a', workspaceId: 'library', folderId: 'posters', kind: 'note', title: 'Quartz',
    note: '', tags: [], x: 0, y: 0, width: 10, height: 10, naturalWidth: 10, naturalHeight: 10,
    zIndex: 1, provenance: { capturedAt: 1, archiveStatus: 'archived-local' }, createdAt: 1, updatedAt: 1,
  };
  const second = { ...first, id: 'b', title: 'Quality', updatedAt: 2 };
  client.syncItems([first, second]);
  assert.deepEqual((await client.query('qua')).rankedIds, ['b', 'a']);
  assert.deepEqual((await client.query('quar')).rankedIds, ['a']);

  const edited = { ...second, title: 'Quartz detail', updatedAt: 3 };
  client.syncItems([first, edited]);
  assert.deepEqual((await client.query('quar')).rankedIds, ['b', 'a']);
  client.syncItems([edited]);
  assert.deepEqual((await client.query('quar')).rankedIds, ['b']);

  client.syncItems([{ ...first, id: 'c', folderId: 'photos' }]);
  assert.deepEqual((await client.query('quar')).rankedIds, ['c']);
  assert.deepEqual(await client.query(''), { isActive: false, matchedIds: null, rankedIds: [] });
  assert.deepEqual((await client.query('quar')).rankedIds, ['c']);
  client.syncItems([]);
  assert.deepEqual((await client.query('quar')).rankedIds, []);
});

test('search keeps ranked ties and verifies complete terms, kinds, tags and domains', async t => {
  const client = new WorkerSearchClient();
  t.after(() => client.destroy());
  const item: ReferenceItem = {
    id: 'a', workspaceId: 'library', kind: 'note', title: 'Quartz', note: '', tags: ['layout'],
    x: 0, y: 0, width: 10, height: 10, naturalWidth: 10, naturalHeight: 10, zIndex: 1,
    provenance: { capturedAt: 1, archiveStatus: 'archived-local', domain: 'design.example' },
    createdAt: 1, updatedAt: 1,
  };
  client.syncItems([item, { ...item, id: 'b', kind: 'image' }]);
  assert.deepEqual((await client.query('kind:image kind:note quartz')).rankedIds, ['b', 'a']);
  client.syncItems([
    item, { ...item, id: 'b', kind: 'image' },
    { ...item, id: 'c', title: 'Qua uar art rtz' },
    { ...item, id: 'f', title: 'Stone' },
    { ...item, id: 'd', title: 'Quartz layout', tags: [] },
    { ...item, id: 'e', title: 'Quartz design', provenance: { ...item.provenance, domain: 'other.example' } },
  ]);
  assert.deepEqual((await client.query('kind:image kind:note quartz')).rankedIds, ['a', 'b', 'd', 'e']);
  assert.deepEqual((await client.query('kind:note quartz #layout site:design')).rankedIds, ['a']);
  assert.deepEqual((await client.query('kind:video quartz')).rankedIds, []);
  assert.deepEqual((await client.query('kind:note other.example')).rankedIds, ['e']);
  assert.deepEqual((await client.query('kind:image other.example')).rankedIds, []);
});
