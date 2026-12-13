import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import type { RelicStorageAdapter } from '../core/storage';
import type { AssetRecord, CapabilityPayloadRecord, ReferenceItem, SpatialFolder, Workspace } from '../types/relic';
import { RelicRuntime } from './engine';
import { IndexedDbRuntimeBridge } from './indexedDbBridge';
import { migrateBackupIntoStorage } from './migration';
import { HumanFirstScheduler, ResourceGovernor } from './resourceGovernor';
import { SqliteRuntimeStorage } from './sqliteStorage';
import { MemoryRuntimeStorage, type RuntimeStoragePort } from './storagePort';
import {
  HUMAN_UI_ACTOR,
  rootFolderId,
  type ActorIdentity,
  type SpatialObject,
} from './types';

function makeTempDb(prefix: string): { dir: string; dbPath: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  return {
    dir,
    dbPath: path.join(dir, 'relic.sqlite'),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

function makeMockStorageAdapter(): RelicStorageAdapter {
  const workspaces = new Map<string, Workspace>();
  const folders = new Map<string, SpatialFolder>();
  const items = new Map<string, ReferenceItem>();
  const assets = new Map<string, AssetRecord>();
  const payloads = new Map<string, CapabilityPayloadRecord>();
  let activeWs: string | null = null;
  const activeFolderByWs = new Map<string, string>();
  return {
    init: async () => {},
    listWorkspaces: async () => [...workspaces.values()],
    saveWorkspace: async (ws) => { workspaces.set(ws.id, ws); },
    deleteWorkspace: async (id) => {
      workspaces.delete(id);
      for (const [k, f] of folders) if (f.workspaceId === id) folders.delete(k);
      for (const [k, r] of items) if (r.workspaceId === id) items.delete(k);
    },
    getActiveWorkspaceId: async () => activeWs,
    setActiveWorkspaceId: async (id) => { activeWs = id; },
    listReferences: async (wsId) => [...items.values()].filter((i) => i.workspaceId === wsId),
    listFolders: async (wsId) => [...folders.values()].filter((f) => f.workspaceId === wsId),
    saveFolder: async (f) => { folders.set(f.id, f); },
    deleteFolder: async (id) => { folders.delete(id); },
    getActiveFolderId: async (wsId) => activeFolderByWs.get(wsId) ?? null,
    setActiveFolderId: async (wsId, fid) => { activeFolderByWs.set(wsId, fid); },
    commitWorkspacePatch: async ({ workspaceId, upsert, deleteIds }) => {
      for (const id of deleteIds) items.delete(id);
      for (const i of upsert) items.set(i.id, i);
      const ws = workspaces.get(workspaceId);
      const revision = (ws?.revision ?? 0) + 1;
      if (ws) workspaces.set(workspaceId, { ...ws, revision, updatedAt: Date.now() });
      return { revision, writtenCount: upsert.length + deleteIds.length };
    },
    saveReference: async (item) => { items.set(item.id, item); },
    saveReferencesBatch: async (list) => { for (const i of list) items.set(i.id, i); },
    deleteReferences: async (ids) => { for (const id of ids) items.delete(id); },
    replaceWorkspaceReferences: async (wsId, list) => {
      for (const [k, v] of items) if (v.workspaceId === wsId) items.delete(k);
      for (const i of list) items.set(i.id, i);
    },
    saveAsset: async (a) => { assets.set(a.id, a); },
    getAsset: async (id) => assets.get(id) ?? null,
    deleteAsset: async (id) => { assets.delete(id); },
    garbageCollectAssets: async () => ({ removedCount: 0 }),
    getCapabilityPayload: async <T = unknown>(id: string) => (payloads.get(id) as CapabilityPayloadRecord<T>) ?? null,
    putCapabilityPayload: async (rec) => { payloads.set(rec.id, rec); },
    deleteCapabilityPayload: async (id) => { payloads.delete(id); },
    exportLibrarySnapshot: async () => ({ schemaVersion: 1, exportedAt: Date.now(), workspaces: [...workspaces.values()], references: [...items.values()], assets: [] }),
    importLibrarySnapshot: async () => ({ workspaceCount: 0, itemCount: 0 }),
    exportLibraryBlob: async () => ({ blob: new Blob([]), referenceCount: 0, assetCount: 0 }),
    importLibraryStream: async () => ({ workspaceCount: 0, itemCount: 0, assetCount: 0, format: 'ndjson-v2' }),
  };
}

function makeObject(
  workspaceId: string,
  folderId: string,
  id: string,
  title: string,
  kind: 'document' | 'web-preview' | 'terminal' | 'agent-session' | 'generated-app' = 'document',
  x = 0,
  y = 0,
): SpatialObject {
  const now = Date.now();
  return {
    id,
    workspaceId,
    folderId,
    kind,
    title,
    subtitle: kind,
    note: `Notes for ${title}`,
    tags: [kind, 'test'],
    bounds: { x, y, width: 260, height: 180 },
    naturalWidth: 260,
    naturalHeight: 180,
    zIndex: 1,
    visualState: 'visible',
    executionState: 'idle',
    provenance: { capturedAt: now, archiveStatus: 'archived-local', actorId: HUMAN_UI_ACTOR.id, actorKind: 'human', tainted: false },
    payload:
      kind === 'web-preview'
        ? { kind: 'web-preview', legacyKind: 'website', url: 'https://example.com', sandboxMode: 'snapshot-only' }
        : kind === 'terminal'
          ? { kind: 'terminal', shellLabel: 'pwsh', cwdScope: 'C:\\dev' }
          : kind === 'agent-session'
            ? { kind: 'agent-session', provider: 'codex', protocol: 'headless', sessionId: 'sess-1', goal: 'Audit workspace' }
            : kind === 'generated-app'
              ? { kind: 'generated-app', entrySpec: 'app:blank', sandboxOrigin: 'opaque', grantedCapabilities: [] }
              : { kind: 'document', legacyKind: 'note', bodyMarkdown: `Body for ${title}` },
    revision: 1,
    createdAt: now,
    updatedAt: now,
  };
}

test('3-way differential parity (Memory, IndexedDB Bridge, SQLite WAL v4) for Spatial Folders CRUD, cycle prevention, cascade delete, and scoped search', async () => {
  const temp = makeTempDb('relic-folder-parity-');
  const backends: Array<{ name: string; storage: RuntimeStoragePort }> = [
    { name: 'memory', storage: new MemoryRuntimeStorage() },
    { name: 'indexeddb-bridge', storage: new IndexedDbRuntimeBridge(makeMockStorageAdapter()) },
    { name: 'sqlite-wal', storage: new SqliteRuntimeStorage({ dbPath: temp.dbPath }) },
  ];

  try {
    const snapshots: Array<Record<string, unknown>> = [];
    for (const backend of backends) {
      const runtime = new RelicRuntime({ storage: backend.storage });
      await runtime.init();
      const wsId = 'ws-folders';
      const rootId = rootFolderId(wsId);
      const now = Date.now();
      await runtime.dispatch({
        type: 'workspace.create',
        actor: HUMAN_UI_ACTOR,
        workspace: { id: wsId, name: 'Studio', camera: { x: 0, y: 0, z: 1 }, revision: 0, createdAt: now, updatedAt: now },
      });

      const createdA = await runtime.dispatch<{ folder: SpatialFolder; portalObject?: SpatialObject }>({
        type: 'folder.create', actor: HUMAN_UI_ACTOR, workspaceId: wsId, folderId: 'fld-a', name: 'Research',
      });
      assert.equal(createdA.ok, true, `${backend.name}: create fld-a`);
      if (!createdA.ok) throw new Error('create fld-a failed');
      assert.ok(createdA.data.portalObject, `${backend.name}: portal created for fld-a`);

      const createdB = await runtime.dispatch<{ folder: SpatialFolder; portalObject?: SpatialObject }>({
        type: 'folder.create', actor: HUMAN_UI_ACTOR, workspaceId: wsId, parentFolderId: 'fld-a', folderId: 'fld-b', name: 'Deep Papers',
      });
      assert.equal(createdB.ok, true, `${backend.name}: create fld-b`);

      const createdC = await runtime.dispatch<{ folder: SpatialFolder; portalObject?: SpatialObject }>({
        type: 'folder.create', actor: HUMAN_UI_ACTOR, workspaceId: wsId, folderId: 'fld-c', name: 'Archive',
      });
      assert.equal(createdC.ok, true, `${backend.name}: create fld-c`);

      // Cycle prevention: moving fld-a into its own child fld-b MUST fail
      const cycleMove = await runtime.dispatch({
        type: 'folder.move', actor: HUMAN_UI_ACTOR, workspaceId: wsId, folderId: 'fld-a', newParentFolderId: 'fld-b',
      });
      assert.equal(cycleMove.ok, false, `${backend.name}: cycle move rejected`);
      if (!cycleMove.ok) assert.equal(cycleMove.error.code, 'VALIDATION_ERROR');

      // Root deletion MUST fail
      const delRoot = await runtime.dispatch({
        type: 'folder.delete', actor: HUMAN_UI_ACTOR, workspaceId: wsId, folderId: rootId,
      });
      assert.equal(delRoot.ok, false, `${backend.name}: root delete rejected`);
      if (!delRoot.ok) assert.equal(delRoot.error.code, 'VALIDATION_ERROR');

      // Rename fld-a and verify portal title synchronizes
      const renameA = await runtime.dispatch({
        type: 'folder.rename', actor: HUMAN_UI_ACTOR, workspaceId: wsId, folderId: 'fld-a', name: 'Systems Research',
      });
      assert.equal(renameA.ok, true);
      const rootObjsAfterRename = await runtime.queryObjects(HUMAN_UI_ACTOR, wsId, { folderId: rootId });
      assert.equal(rootObjsAfterRename.ok, true);
      if (!rootObjsAfterRename.ok) throw new Error('queryObjects failed');
      const portalA = rootObjsAfterRename.data.objects.find((o) => o.payload.kind === 'folder' && o.payload.targetFolderId === 'fld-a');
      assert.equal(portalA?.title, 'Systems Research', `${backend.name}: portal title synced`);

      // Populate distinct objects in root, fld-a, fld-b, fld-c with shared keyword "shader"
      await runtime.dispatch({ type: 'object.create', actor: HUMAN_UI_ACTOR, workspaceId: wsId, object: makeObject(wsId, rootId, 'obj-root', 'Shader Root Guide', 'document', 10, 10) });
      await runtime.dispatch({ type: 'object.create', actor: HUMAN_UI_ACTOR, workspaceId: wsId, object: makeObject(wsId, 'fld-a', 'obj-a', 'Shader Pipeline A', 'document', 20, 20) });
      await runtime.dispatch({ type: 'object.create', actor: HUMAN_UI_ACTOR, workspaceId: wsId, object: makeObject(wsId, 'fld-b', 'obj-b', 'Shader Kernel B', 'document', 30, 30) });
      await runtime.dispatch({ type: 'object.create', actor: HUMAN_UI_ACTOR, workspaceId: wsId, object: makeObject(wsId, 'fld-c', 'obj-c', 'Shader Archive C', 'document', 40, 40) });

      // Scoped search: current vs subtree vs workspace
      const searchCurrent = await runtime.querySearch(HUMAN_UI_ACTOR, wsId, 'shader', 20, { folderId: 'fld-a', scope: 'current' });
      const searchSubtree = await runtime.querySearch(HUMAN_UI_ACTOR, wsId, 'shader', 20, { folderId: 'fld-a', scope: 'subtree' });
      const searchWorkspace = await runtime.querySearch(HUMAN_UI_ACTOR, wsId, 'shader', 20, { folderId: 'fld-a', scope: 'workspace' });
      assert.equal(searchCurrent.ok && searchSubtree.ok && searchWorkspace.ok, true);
      if (!searchCurrent.ok || !searchSubtree.ok || !searchWorkspace.ok) throw new Error('search failed');

      const currentIds = searchCurrent.data.map((h) => h.objectId).sort();
      const subtreeIds = searchSubtree.data.map((h) => h.objectId).sort();
      const workspaceIds = searchWorkspace.data.map((h) => h.objectId).sort();
      assert.deepEqual(currentIds, ['obj-a'], `${backend.name}: current scope`);
      assert.deepEqual(subtreeIds, ['obj-a', 'obj-b'], `${backend.name}: subtree scope`);
      assert.deepEqual(workspaceIds, ['obj-a', 'obj-b', 'obj-c', 'obj-root'], `${backend.name}: workspace scope`);

      // Independent folder camera + working state persistence on enter/leave
      const enterA = await runtime.dispatch<{ folder: SpatialFolder; path: SpatialFolder[] }>({
        type: 'folder.enter',
        actor: HUMAN_UI_ACTOR,
        workspaceId: wsId,
        folderId: 'fld-a',
        saveLeavingState: {
          folderId: rootId,
          camera: { x: 111, y: 222, z: 1.5 },
          workingState: { selectedIds: ['obj-root'], inspectedId: 'obj-root', lastVisitedAt: now },
        },
      });
      assert.equal(enterA.ok, true);
      if (!enterA.ok) throw new Error('enterA failed');
      assert.deepEqual(enterA.data.path.map((f) => f.id), [rootId, 'fld-a']);

      await runtime.dispatch({
        type: 'folder.updateState',
        actor: HUMAN_UI_ACTOR,
        workspaceId: wsId,
        folderId: 'fld-a',
        camera: { x: -420, y: 310, z: 0.75 },
        workingState: { selectedIds: ['obj-a'], inspectedId: null, lastVisitedAt: now + 10 },
      });

      const rootAfterLeave = await backend.storage.getFolder(rootId);
      const fldAAfterUpdate = await backend.storage.getFolder('fld-a');
      assert.deepEqual(rootAfterLeave?.camera, { x: 111, y: 222, z: 1.5 }, `${backend.name}: root camera preserved`);
      assert.deepEqual(fldAAfterUpdate?.camera, { x: -420, y: 310, z: 0.75 }, `${backend.name}: fld-a camera independent`);

      // Cascade delete fld-a -> must delete fld-a, fld-b, obj-a, obj-b, and portalA in root, leaving root + fld-c intact
      const delA = await runtime.dispatch<{ deletedFolderIds: string[]; deletedObjectIds: string[] }>({
        type: 'folder.delete', actor: HUMAN_UI_ACTOR, workspaceId: wsId, folderId: 'fld-a',
      });
      assert.equal(delA.ok, true);
      if (!delA.ok) throw new Error('delete fld-a failed');
      assert.deepEqual(delA.data.deletedFolderIds.sort(), ['fld-a', 'fld-b'], `${backend.name}: cascade folders`);
      assert.equal(delA.data.deletedObjectIds.includes('obj-a'), true);
      assert.equal(delA.data.deletedObjectIds.includes('obj-b'), true);
      assert.equal(delA.data.deletedObjectIds.includes(portalA!.id), true);

      const remFoldersRes = await runtime.listFolders(HUMAN_UI_ACTOR, wsId);
      const remObjsRes = await runtime.queryObjects(HUMAN_UI_ACTOR, wsId);
      assert.equal(remFoldersRes.ok && remObjsRes.ok, true);
      if (!remFoldersRes.ok || !remObjsRes.ok) throw new Error('query remaining failed');
      const remainingFolders = remFoldersRes.data.map((f) => f.id).sort();
      const remainingObjects = remObjsRes.data.objects
        .map((o) => (o.payload.kind === 'folder' ? `portal:${o.payload.targetFolderId}` : o.id))
        .sort();
      snapshots.push({ currentIds, subtreeIds, workspaceIds, remainingFolders, remainingObjects });

      if (backend.storage.close) await backend.storage.close();
    }

    assert.deepEqual(snapshots[0], snapshots[1], 'Memory vs IndexedDB Bridge parity');
    assert.deepEqual(snapshots[0], snapshots[2], 'Memory vs SQLite WAL v4 parity');
  } finally {
    temp.cleanup();
  }
});

test('SQLite WAL v3 -> v4 schema migration backfills root folders, folder_id, and FTS5 without data loss', async () => {
  const temp = makeTempDb('relic-v3-to-v4-');
  try {
    // Construct an authentic pre-Spatial-Folders SQLite WAL v3 database directly.
    const raw = new DatabaseSync(temp.dbPath);
    raw.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL, description TEXT NOT NULL);
      INSERT INTO schema_migrations VALUES (3, 1000, 'v3 baseline');
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE workspaces (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0,
        camera_x REAL NOT NULL DEFAULT 0, camera_y REAL NOT NULL DEFAULT 0, camera_z REAL NOT NULL DEFAULT 1,
        revision INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE TABLE spatial_objects (
        id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, rtree_rowid INTEGER UNIQUE NOT NULL,
        kind TEXT NOT NULL, title TEXT NOT NULL, subtitle TEXT, note TEXT NOT NULL DEFAULT '', tags_json TEXT NOT NULL DEFAULT '[]',
        x REAL NOT NULL, y REAL NOT NULL, width REAL NOT NULL, height REAL NOT NULL,
        natural_width REAL NOT NULL DEFAULT 0, natural_height REAL NOT NULL DEFAULT 0, z_index INTEGER NOT NULL DEFAULT 0,
        parent_frame_id TEXT, visual_state TEXT NOT NULL DEFAULT 'dormant', execution_state TEXT NOT NULL DEFAULT 'idle',
        asset_id TEXT, poster_asset_id TEXT, thumb_asset_id TEXT, fixture_src TEXT,
        provenance_json TEXT NOT NULL, payload_json TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
        deleted_at INTEGER
      );
      CREATE VIRTUAL TABLE spatial_rtree USING rtree(id, min_x, max_x, min_y, max_y);
      CREATE VIRTUAL TABLE objects_fts USING fts5(object_id UNINDEXED, workspace_id UNINDEXED, title, note, tags, domain, kind);
    `);
    const now = Date.now();
    raw.prepare(`INSERT INTO workspaces VALUES (?, ?, 0, ?, ?, ?, 3, ?, ?)`).run(
      'ws-legacy', 'Legacy Studio', 50, -25, 1.25, now, now,
    );
    raw.prepare(`
      INSERT INTO spatial_objects (
        id, workspace_id, rtree_rowid, kind, title, subtitle, note, tags_json,
        x, y, width, height, natural_width, natural_height, z_index,
        visual_state, execution_state, provenance_json, payload_json, revision, created_at, updated_at
      ) VALUES (?, ?, 1, 'document', 'Legacy Typography Spec', 'Note', 'Swiss grid notes', '["type","swiss"]',
        10, 20, 300, 200, 300, 200, 1, 'visible', 'idle', ?, ?, 1, ?, ?)
    `).run(
      'obj-legacy-1', 'ws-legacy',
      JSON.stringify({ capturedAt: now, archiveStatus: 'archived-local', actorId: 'human:local', actorKind: 'human', tainted: false }),
      JSON.stringify({ kind: 'document', legacyKind: 'note', body: 'Swiss grid notes' }),
      now, now,
    );
    raw.prepare(`INSERT INTO spatial_rtree VALUES (1, 10, 310, 20, 220)`).run();
    raw.prepare(`INSERT INTO objects_fts(rowid, object_id, workspace_id, title, note, tags, domain, kind) VALUES (1, 'obj-legacy-1', 'ws-legacy', 'Legacy Typography Spec', 'Swiss grid notes', 'type swiss', '', 'document')`).run();
    raw.close();

    // Reopen through SqliteRuntimeStorage -> must cleanly migrate to schema v4
    const storage = new SqliteRuntimeStorage({ dbPath: temp.dbPath });
    await storage.init();
    const folders = await storage.listFolders('ws-legacy');
    assert.equal(folders.length, 1);
    assert.equal(folders[0].id, rootFolderId('ws-legacy'));
    assert.deepEqual(folders[0].camera, { x: 50, y: -25, z: 1.25 });

    const objs = await storage.listObjects('ws-legacy', rootFolderId('ws-legacy'));
    assert.equal(objs.length, 1);
    assert.equal(objs[0].id, 'obj-legacy-1');
    assert.equal(objs[0].folderId, rootFolderId('ws-legacy'));

    const hits = await storage.searchObjects('ws-legacy', 'Typography', 10, { folderId: rootFolderId('ws-legacy'), scope: 'current' });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].objectId, 'obj-legacy-1');
    assert.equal(hits[0].folderId, rootFolderId('ws-legacy'));

    const integrity = await storage.checkIntegrity();
    assert.equal(integrity.ok, true);
    await storage.close();
  } finally {
    temp.cleanup();
  }
});

test('Folder-scoped agent permissions enforce strict folder and subtree boundaries', async () => {
  const storage = new MemoryRuntimeStorage();
  const runtime = new RelicRuntime({ storage });
  await runtime.init();
  const wsId = 'ws-acl';
  const now = Date.now();
  await runtime.dispatch({
    type: 'workspace.create',
    actor: HUMAN_UI_ACTOR,
    workspace: { id: wsId, name: 'ACL Studio', camera: { x: 0, y: 0, z: 1 }, revision: 0, createdAt: now, updatedAt: now },
  });
  await runtime.dispatch({ type: 'folder.create', actor: HUMAN_UI_ACTOR, workspaceId: wsId, folderId: 'fld-allowed', name: 'Allowed' });
  await runtime.dispatch({ type: 'folder.create', actor: HUMAN_UI_ACTOR, workspaceId: wsId, parentFolderId: 'fld-allowed', folderId: 'fld-child', name: 'Child' });
  await runtime.dispatch({ type: 'folder.create', actor: HUMAN_UI_ACTOR, workspaceId: wsId, folderId: 'fld-secret', name: 'Secret' });

  const agent: ActorIdentity = { id: 'agent:codex-worker', kind: 'agent', label: 'Codex Worker' };
  const grant = await runtime.dispatch({
    type: 'permission.grant',
    actor: HUMAN_UI_ACTOR,
    workspaceId: wsId,
    folderId: 'fld-allowed',
    includeSubtree: true,
    targetActorId: agent.id,
    scopes: ['workspace.read', 'object.create'],
  });
  assert.equal(grant.ok, true);

  // Allowed in fld-allowed and descendant fld-child
  const inAllowed = await runtime.dispatch({
    type: 'object.create', actor: agent, workspaceId: wsId, object: makeObject(wsId, 'fld-allowed', 'a-1', 'Agent Note 1'),
  });
  assert.equal(inAllowed.ok, true);

  const inChild = await runtime.dispatch({
    type: 'object.create', actor: agent, workspaceId: wsId, object: makeObject(wsId, 'fld-child', 'a-2', 'Agent Child Note'),
  });
  assert.equal(inChild.ok, true);

  // Denied in sibling fld-secret (both write and read)
  const inSecretWrite = await runtime.dispatch({
    type: 'object.create', actor: agent, workspaceId: wsId, object: makeObject(wsId, 'fld-secret', 'a-3', 'Unauthorized'),
  });
  assert.equal(inSecretWrite.ok, false);
  if (!inSecretWrite.ok) assert.equal(inSecretWrite.error.code, 'PERMISSION_DENIED');

  const inSecretRead = await runtime.queryObjects(agent, wsId, { folderId: 'fld-secret' });
  assert.equal(inSecretRead.ok, false);
  if (!inSecretRead.ok) assert.equal(inSecretRead.error.code, 'PERMISSION_DENIED');
});

test('ResourceGovernor enforces configurable budgets, evicts inactive folders first, and protects pinned items', async () => {
  let clock = 1_000;
  const gov = new ResourceGovernor({ maxBrowserSurfaces: 2, maxDecodedMediaMB: 100 }, () => (clock += 10));
  gov.setActiveFolder('ws-1', 'fld-active');

  // Acquire 1 browser in inactive folder and 1 in active folder
  const r1 = gov.acquire({ objectId: 'web-inactive', workspaceId: 'ws-1', folderId: 'fld-other', category: 'browser-surface' });
  const r2 = gov.acquire({ objectId: 'web-active-1', workspaceId: 'ws-1', folderId: 'fld-active', category: 'browser-surface' });
  assert.equal(r1.ok && r2.ok, true);

  // Acquiring 3rd browser must evict inactive folder's web-inactive BEFORE web-active-1
  const r3 = gov.acquire({ objectId: 'web-active-2', workspaceId: 'ws-1', folderId: 'fld-active', category: 'browser-surface' });
  assert.equal(r3.ok, true);
  if (r3.ok) assert.deepEqual(r3.evicted.map((e) => e.objectId), ['web-inactive']);

  // Pinned leases cannot be evicted
  gov.acquire({ objectId: 'web-active-1', workspaceId: 'ws-1', folderId: 'fld-active', category: 'browser-surface', pinned: true });
  gov.acquire({ objectId: 'web-active-2', workspaceId: 'ws-1', folderId: 'fld-active', category: 'browser-surface', pinned: true });
  const rBlocked = gov.acquire({ objectId: 'web-active-3', workspaceId: 'ws-1', folderId: 'fld-active', category: 'browser-surface' });
  assert.equal(rBlocked.ok, false);

  // Decoded media byte budget enforcement (60 MB + 60 MB > 100 MB -> evicts first)
  const m1 = gov.acquire({ objectId: 'img-1', workspaceId: 'ws-1', folderId: 'fld-active', category: 'decoded-media', bytes: 60 * 1024 * 1024 });
  const m2 = gov.acquire({ objectId: 'img-2', workspaceId: 'ws-1', folderId: 'fld-active', category: 'decoded-media', bytes: 60 * 1024 * 1024 });
  assert.equal(m1.ok && m2.ok, true);
  if (m2.ok) assert.deepEqual(m2.evicted.map((e) => e.objectId), ['img-1']);
  assert.equal(gov.getSnapshot().decodedMediaMB, 60);

  // Live downsizing via RelicRuntime resource.setBudgets
  const runtime = new RelicRuntime({ storage: new MemoryRuntimeStorage(), resourceBudgets: { maxBrowserSurfaces: 2 } });
  await runtime.init();
  const wsId = 'ws-budget';
  const rootId = rootFolderId(wsId);
  const now = Date.now();
  await runtime.dispatch({
    type: 'workspace.create', actor: HUMAN_UI_ACTOR,
    workspace: { id: wsId, name: 'Budget', camera: { x: 0, y: 0, z: 1 }, revision: 0, createdAt: now, updatedAt: now },
  });
  await runtime.dispatch({ type: 'object.create', actor: HUMAN_UI_ACTOR, workspaceId: wsId, object: makeObject(wsId, rootId, 'w1', 'Site 1', 'web-preview') });
  await runtime.dispatch({ type: 'object.create', actor: HUMAN_UI_ACTOR, workspaceId: wsId, object: makeObject(wsId, rootId, 'w2', 'Site 2', 'web-preview') });
  await runtime.dispatch({ type: 'object.setLifecycle', actor: HUMAN_UI_ACTOR, workspaceId: wsId, objectId: 'w1', visualState: 'interactive' });
  await runtime.dispatch({ type: 'object.setLifecycle', actor: HUMAN_UI_ACTOR, workspaceId: wsId, objectId: 'w2', visualState: 'interactive' });

  const downsize = await runtime.dispatch<{ evicted: Array<{ objectId: string }> }>({
    type: 'resource.setBudgets', actor: HUMAN_UI_ACTOR, workspaceId: wsId, budgets: { maxBrowserSurfaces: 1 },
  });
  assert.equal(downsize.ok, true);
  if (downsize.ok) assert.equal(downsize.data.evicted.length, 1);
});

test('HumanFirstScheduler defers background slices during active interaction & settle window and executes human lane immediately', async () => {
  let now = 0;
  const scheduler = new HumanFirstScheduler({ settleWindowMs: 120, nowFn: () => now });
  const order: string[] = [];

  scheduler.schedule({ lane: 'maintenance-gc', label: 'gc', estimatedMs: 2, run: () => { order.push('gc'); } });
  scheduler.schedule({ lane: 'visible-decode', label: 'decode', estimatedMs: 2, run: () => { order.push('decode'); } });
  scheduler.schedule({ lane: 'background-index', label: 'index', estimatedMs: 2, run: () => { order.push('index'); } });

  // Human starts panning: zero background tasks may execute
  scheduler.beginHumanInteraction('pan');
  const duringPan = await scheduler.drainIdleSlice(10);
  assert.equal(duringPan.deferred, true);
  assert.equal(duringPan.executedIds.length, 0);

  // Human lane still executes immediately during pan
  const humanTask = scheduler.schedule({ lane: 'human-interactive', label: 'cursor', run: () => { order.push('human'); } });
  assert.equal(humanTask.executedImmediately, true);
  assert.deepEqual(order, ['human']);

  // Human ends pan -> still inside 120 ms settle window at t=50
  scheduler.endHumanInteraction('pan');
  now = 50;
  const duringSettle = await scheduler.drainIdleSlice(10);
  assert.equal(duringSettle.deferred, true);
  assert.equal(duringSettle.executedIds.length, 0);

  // After settle window (t=200), bounded idle slice executes highest-priority lane first
  now = 200;
  const slice1 = await scheduler.drainIdleSlice(3);
  assert.equal(slice1.deferred, false);
  assert.equal(slice1.executedIds.length, 1);
  assert.deepEqual(order, ['human', 'decode']);

  const slice2 = await scheduler.drainIdleSlice(10);
  assert.equal(slice2.executedIds.length, 2);
  assert.deepEqual(order, ['human', 'decode', 'index', 'gc']);
});

test('migrateBackupIntoStorage preserves Spatial Folders and folderId assignments losslessly from NDJSON v2', async () => {
  const target = new MemoryRuntimeStorage();
  await target.init();
  const now = Date.now();
  const ws: Workspace = { id: 'ws-mig', name: 'Migrated', camera: { x: 10, y: 20, z: 1 }, revision: 2, createdAt: now, updatedAt: now };
  const folder: SpatialFolder = {
    id: 'fld-custom',
    workspaceId: ws.id,
    parentFolderId: rootFolderId(ws.id),
    name: 'Moodboards',
    camera: { x: 300, y: -150, z: 0.9 },
    workingState: { selectedIds: [], inspectedId: null, lastVisitedAt: now },
    revision: 1,
    createdAt: now,
    updatedAt: now,
  };
  const item: ReferenceItem = {
    id: 'item-1',
    workspaceId: ws.id,
    folderId: 'fld-custom',
    kind: 'note',
    title: 'Color Study',
    subtitle: 'Note',
    note: 'Achromatic darkroom',
    tags: ['design'],
    x: 50,
    y: 60,
    width: 240,
    height: 160,
    naturalWidth: 240,
    naturalHeight: 160,
    zIndex: 1,
    provenance: { capturedAt: now, archiveStatus: 'archived-local' },
    createdAt: now,
    updatedAt: now,
  };

  const ndjson = [
    JSON.stringify({ type: 'header', schemaVersion: 2, exportedAt: now }),
    JSON.stringify({ type: 'workspace', workspace: ws }),
    JSON.stringify({ type: 'folder', folder }),
    JSON.stringify({ type: 'reference', reference: item }),
  ].join('\n');

  const report = await migrateBackupIntoStorage(target, ndjson);
  assert.equal(report.ok, true);
  assert.equal(report.folderCount, 1);
  assert.equal(report.objectCount, 1);
  const migratedObj = await target.getObject('item-1');
  assert.equal(migratedObj?.folderId, 'fld-custom');
  const migratedFolder = await target.getFolder('fld-custom');
  assert.deepEqual(migratedFolder?.camera, { x: 300, y: -150, z: 0.9 });
});
