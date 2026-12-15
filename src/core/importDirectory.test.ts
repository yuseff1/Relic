import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { importDirectory } from './importDirectory';
import { openRelicDb, txDone, reqRes, S_FOLDER, S_REF, S_WS, S_ASSET } from './storage';
import type { ReferenceItem, SpatialFolder } from '../types/relic';

async function setup() {
  const name = crypto.randomUUID();
  const db = await openRelicDb(name);
  const tx = db.transaction([S_FOLDER, S_WS], 'readwrite');
  tx.objectStore(S_WS).add({ id: 'w', revision: 1 });
  tx.objectStore(S_FOLDER).add({ id: 'parent', workspaceId: 'w' });
  await txDone(tx);
  const controller = new AbortController();
  const options = { workspaceId: 'w', parentId: 'parent', viewport: { width: 1280, height: 720 },
    anchor: { x: 50, y: 50 }, signal: controller.signal };
  return { name, db, controller, options };
}
const text = (path: string) => ({ path, file: new File(['hello'], 'notes.txt', { type: 'text/plain' }) });

test('directory import preserves the tree, duplicate names, empty folders and shared bytes across restart', async () => {
  const { db, name, options } = await setup();
  const { folder, files } = await importDirectory(db, [
    text('Project/notes.txt'), text('Project/Brand/notes.txt'), { path: 'Project/Empty' },
    { path: 'Project/Brand/raw.bin', file: new File([new Uint8Array([0, 255])], 'raw.bin') },
  ], options);
  assert.equal(files, 3);
  assert.equal(folder.name, 'Project');
  db.close();
  const reopened = await openRelicDb(name);
  const tx = reopened.transaction([S_FOLDER, S_REF, S_ASSET, S_WS]);
  const [folders, refs, assets, ws] = await Promise.all([
    reqRes<SpatialFolder[]>(tx.objectStore(S_FOLDER).getAll()), reqRes<ReferenceItem[]>(tx.objectStore(S_REF).getAll()),
    reqRes(tx.objectStore(S_ASSET).getAll()), reqRes(tx.objectStore(S_WS).get('w')),
  ]);
  assert.equal(folders.length, 4);
  assert.equal(folders.find(f => f.name === 'Empty')?.parentFolderId, folder.id);
  assert.equal(refs.filter(r => r.folderId === 'parent').length, 1);
  assert.equal(refs.filter(r => r.folderId === folder.id).length, 3);
  const notes = refs.filter(r => r.title === 'notes.txt');
  assert.equal(notes.length, 2);
  assert.notEqual(notes[0].folderId, notes[1].folderId);
  assert.equal(notes[0].assetId, notes[1].assetId);
  assert.equal(assets.length, 2);
  assert.equal(ws.revision, 2);
  const raw = assets.find(a => a.id === refs.find(r => r.title === 'raw.bin')?.assetId);
  assert.deepEqual(new Uint8Array(await raw.blob.arrayBuffer()), new Uint8Array([0, 255]));
  reopened.close();
});

test('missing destination, canceled reads and invalid paths leave no partial import', async () => {
  const { db, options, controller } = await setup();
  await assert.rejects(importDirectory(db, [text('A/notes.txt')], { ...options, parentId: 'gone' }));
  await assert.rejects(importDirectory(db, [text('A/../notes.txt')], options));
  await assert.rejects(importDirectory(db, [text('A/notes.txt')], { ...options, progress: () => controller.abort() }));
  for (const store of [S_ASSET, S_REF, S_FOLDER])
    assert.equal(await reqRes(db.transaction(store).objectStore(store).count()), store === S_FOLDER ? 1 : 0);
  db.close();
});
