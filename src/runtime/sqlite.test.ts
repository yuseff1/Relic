import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildNdjsonBackupParts } from '../core/storage';
import { RelicRuntime } from './engine';
import { runHeadlessAgentWorkflow } from './headless';
import { migrateBackupIntoStorage } from './migration';
import { SqliteRuntimeStorage } from './sqliteStorage';
import { MemoryRuntimeStorage } from './storagePort';
import {
  HUMAN_UI_ACTOR,
  type AssetRecord,
  type ReferenceItem,
  type RuntimeCommand,
  type SpatialObject,
  type Workspace,
} from './types';

function makeObj(id: string, wsId: string, x: number, y: number, title: string, tags: string[]): SpatialObject {
  const now = 1_700_000_000_000;
  return {
    id,
    workspaceId: wsId,
    kind: 'document',
    title,
    note: `Spatial notes about ${title}`,
    tags,
    bounds: { x, y, width: 320, height: 220 },
    naturalWidth: 320,
    naturalHeight: 220,
    zIndex: 1,
    visualState: 'visible',
    executionState: 'idle',
    provenance: { domain: 'relic.local', capturedAt: now, archiveStatus: 'archived-local' },
    payload: { kind: 'document', legacyKind: 'note' },
    revision: 1,
    createdAt: now,
    updatedAt: now,
  };
}

describe('SqliteRuntimeStorage (WAL + R*Tree + FTS5) — Differential, Crash Recovery & Migration', () => {
  it('verifies WAL mode, R*Tree viewport accuracy, FTS5 BM25 search, SHA-256 blob vault, and restart recovery', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'relic-sql-'));
    const dbPath = join(dir, 'vault.sqlite');
    const blobDir = join(dir, 'blobs');

    try {
      const storage = new SqliteRuntimeStorage({ dbPath, blobDir });
      const runtime = new RelicRuntime({ storage });
      await runtime.init();

      const diag = storage.getDiagnostics();
      assert.equal(diag.journalMode.toLowerCase(), 'wal');

      const wsId = 'library-default';
      // Save real content-addressed blob
      const bytes = new TextEncoder().encode('Relic binary asset fixture');
      const hex = createHash('sha256').update(bytes).digest('hex');
      const asset: AssetRecord = {
        id: `sha256-${hex}`,
        blob: new Blob([bytes], { type: 'text/plain' }),
        mimeType: 'text/plain',
        byteSize: bytes.byteLength,
        contentHash: `sha256-${hex}`,
        width: 100,
        height: 100,
        createdAt: Date.now(),
      };
      await storage.saveAsset(asset);

      // Populate 1,000 objects, then move 1 object and prove O(1) write amplification (FINV-012)
      const batch: SpatialObject[] = [];
      for (let i = 0; i < 1000; i++) {
        const x = (i % 50) * 400;
        const y = Math.floor(i / 50) * 320;
        batch.push(
          makeObj(
            `card-${i}`,
            wsId,
            x,
            y,
            i === 42 ? 'Bauhaus Swiss Grid Typography' : `Reference Card ${i}`,
            i === 42 ? ['bauhaus', 'typography'] : ['archive'],
          ),
        );
      }
      await storage.commitPatch({ workspaceId: wsId, upsert: batch, deleteIds: [] });

      storage.totalObjectRowsWritten = 0;
      const moveRes = await runtime.dispatch({
        type: 'object.move',
        workspaceId: wsId,
        actor: HUMAN_UI_ACTOR,
        moves: [{ id: 'card-42', x: 50, y: 50 }],
      });
      assert.equal(moveRes.ok, true);
      // Moving 1 card in a 1,000-card workspace writes ONLY 1 object row (1000x lower write amplification!)
      assert.equal(storage.totalObjectRowsWritten, 1);

      // FTS5 BM25 search finds card-42
      const hits = await storage.searchObjects(wsId, 'Bauhaus typography');
      assert.equal(hits.length, 1);
      assert.equal(hits[0].objectId, 'card-42');

      // SQLite R*Tree viewport query matches brute-force oracle
      const rect = { x: 0, y: 0, width: 900, height: 700 };
      const rtreeHits = await storage.queryViewport(wsId, rect);
      const all = await storage.listObjects(wsId);
      const oracle = all.filter(
        (o) =>
          o.bounds.x <= rect.x + rect.width &&
          o.bounds.x + o.bounds.width >= rect.x &&
          o.bounds.y <= rect.y + rect.height &&
          o.bounds.y + o.bounds.height >= rect.y,
      );
      assert.deepEqual(
        rtreeHits.map((o) => o.id),
        oracle.map((o) => o.id),
      );

      // Crash simulation: fail mid-transaction before COMMIT — SQLite WAL rolls back atomically
      storage.failBeforeCommit = new Error('Simulated crash before COMMIT');
      const crashedMove = await runtime.dispatch({
        type: 'object.move',
        workspaceId: wsId,
        actor: HUMAN_UI_ACTOR,
        moves: [{ id: 'card-42', x: 99999, y: 99999 }],
      });
      assert.equal(crashedMove.ok, false);

      const intactCard = await storage.getObject('card-42');
      assert.equal(intactCard?.bounds.x, 50);

      const integrity = await storage.checkIntegrity();
      assert.equal(integrity.ok, true);
      await storage.close();

      // Reopen fresh SQLite instance from disk and verify full persistence + blob bytes
      const reopened = new SqliteRuntimeStorage({ dbPath, blobDir });
      await reopened.init();
      const loadedCard = await reopened.getObject('card-42');
      assert.equal(loadedCard?.bounds.x, 50);
      assert.equal(loadedCard?.title, 'Bauhaus Swiss Grid Typography');

      const loadedAsset = await reopened.getAsset(asset.id);
      assert.ok(loadedAsset);
      assert.equal(await loadedAsset.blob.text(), 'Relic binary asset fixture');
      assert.equal((await reopened.checkIntegrity()).ok, true);
      await reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('proves differential storage parity between MemoryRuntimeStorage and SqliteRuntimeStorage (FINV-014)', async () => {
    const memStorage = new MemoryRuntimeStorage();
    const sqlStorage = new SqliteRuntimeStorage({ dbPath: ':memory:' });
    const memRt = new RelicRuntime({ storage: memStorage });
    const sqlRt = new RelicRuntime({ storage: sqlStorage });
    await Promise.all([memRt.init(), sqlRt.init()]);

    const wsId = 'library-default';
    const commands: RuntimeCommand[] = [
      {
        type: 'object.create',
        workspaceId: wsId,
        actor: HUMAN_UI_ACTOR,
        object: makeObj('d1', wsId, 10, 20, 'Alpha Minimalism', ['minimal']),
        idempotencyKey: 'k1',
      },
      {
        type: 'object.create',
        workspaceId: wsId,
        actor: HUMAN_UI_ACTOR,
        object: makeObj('d2', wsId, 400, 30, 'Beta Brutalism', ['brutal']),
        idempotencyKey: 'k2',
      },
      // Duplicate idempotent command replay
      {
        type: 'object.create',
        workspaceId: wsId,
        actor: HUMAN_UI_ACTOR,
        object: makeObj('d2', wsId, 400, 30, 'Beta Brutalism', ['brutal']),
        idempotencyKey: 'k2',
      },
      {
        type: 'relationship.create',
        workspaceId: wsId,
        actor: HUMAN_UI_ACTOR,
        relationship: { id: 'rel-1', workspaceId: wsId, sourceId: 'd2', targetId: 'd1', kind: 'inspired-by' },
      },
      {
        type: 'object.move',
        workspaceId: wsId,
        actor: HUMAN_UI_ACTOR,
        moves: [{ id: 'd1', x: 150, y: 250 }],
      },
      {
        type: 'object.update',
        workspaceId: wsId,
        actor: HUMAN_UI_ACTOR,
        objectId: 'd2',
        patch: { title: 'Beta Swiss Minimalism', tags: ['swiss', 'minimal'] },
      },
      {
        type: 'history.undo',
        workspaceId: wsId,
        actor: HUMAN_UI_ACTOR,
      },
      {
        type: 'history.redo',
        workspaceId: wsId,
        actor: HUMAN_UI_ACTOR,
      },
    ];

    for (const cmd of commands) {
      const [rm, rs] = await Promise.all([memRt.dispatch(cmd), sqlRt.dispatch(cmd)]);
      assert.equal(rm.ok, rs.ok);
    }

    const [memObjs, sqlObjs] = await Promise.all([
      memStorage.listObjects(wsId),
      sqlStorage.listObjects(wsId),
    ]);
    assert.deepEqual(
      memObjs.map((o) => ({ id: o.id, title: o.title, bounds: o.bounds, tags: o.tags })),
      sqlObjs.map((o) => ({ id: o.id, title: o.title, bounds: o.bounds, tags: o.tags })),
    );

    const [memRels, sqlRels] = await Promise.all([
      memStorage.listRelationships(wsId),
      sqlStorage.listRelationships(wsId),
    ]);
    assert.deepEqual(
      memRels.map((r) => ({ id: r.id, sourceId: r.sourceId, targetId: r.targetId, kind: r.kind })),
      sqlRels.map((r) => ({ id: r.id, sourceId: r.sourceId, targetId: r.targetId, kind: r.kind })),
    );

    const [memWs, sqlWs] = await Promise.all([
      memStorage.getWorkspace(wsId),
      sqlStorage.getWorkspace(wsId),
    ]);
    assert.equal(memWs?.revision, sqlWs?.revision);

    // Deleting d1 cascades relationship deletion identically in both stores
    await Promise.all([
      memRt.dispatch({ type: 'object.delete', workspaceId: wsId, actor: HUMAN_UI_ACTOR, objectIds: ['d1'] }),
      sqlRt.dispatch({ type: 'object.delete', workspaceId: wsId, actor: HUMAN_UI_ACTOR, objectIds: ['d1'] }),
    ]);
    assert.equal((await memStorage.listRelationships(wsId)).length, 0);
    assert.equal((await sqlStorage.listRelationships(wsId)).length, 0);

    await sqlStorage.close();
  });

  it('migrates v2 NDJSON backup into SQLite safely and rolls back cleanly if interrupted (FINV-015)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'relic-mig-'));
    const storage = new SqliteRuntimeStorage({
      dbPath: join(dir, 'vault.sqlite'),
      blobDir: join(dir, 'blobs'),
    });

    try {
      await storage.init();
      const now = 1_700_000_000_000;
      const ws: Workspace = {
        id: 'ws-legacy',
        name: 'Legacy Archive',
        camera: { x: 10, y: 20, z: 1 },
        revision: 3,
        createdAt: now,
        updatedAt: now,
      };
      const bytes = new TextEncoder().encode('archived-png-bytes');
      const hex = createHash('sha256').update(bytes).digest('hex');
      const asset: AssetRecord = {
        id: `sha256-${hex}`,
        blob: new Blob([bytes], { type: 'image/png' }),
        mimeType: 'image/png',
        byteSize: bytes.byteLength,
        contentHash: `sha256-${hex}`,
        width: 400,
        height: 300,
        createdAt: now,
      };
      const ref: ReferenceItem = {
        id: 'legacy-ref-1',
        workspaceId: ws.id,
        kind: 'image',
        title: 'Rams Radio',
        note: 'TP1 portable',
        tags: ['braun', 'industrial'],
        x: 120,
        y: 80,
        width: 400,
        height: 300,
        naturalWidth: 400,
        naturalHeight: 300,
        zIndex: 1,
        assetId: asset.id,
        provenance: { capturedAt: now, archiveStatus: 'archived-local', contentHash: asset.contentHash },
        createdAt: now,
        updatedAt: now,
      };

      const parts = await buildNdjsonBackupParts([ws], [ref], [asset]);
      const ndjson = parts.join('');

      // 1. Interrupted migration MUST roll back cleanly with zero partial workspaces left behind
      const interrupted = await migrateBackupIntoStorage(storage, ndjson, {
        interruptAfterWorkspace: true,
      });
      assert.equal(interrupted.ok, false);
      assert.equal(interrupted.rolledBack, true);
      assert.equal(await storage.getWorkspace('ws-legacy'), null);

      // 2. Full clean migration succeeds with 100% parity
      const migrated = await migrateBackupIntoStorage(storage, ndjson);
      assert.equal(migrated.ok, true);
      assert.equal(migrated.workspaceCount, 1);
      assert.equal(migrated.objectCount, 1);
      assert.equal(migrated.assetCount, 1);

      const loaded = await storage.listObjects('ws-legacy');
      assert.equal(loaded.length, 1);
      assert.equal(loaded[0].title, 'Rams Radio');
      const loadedAsset = await storage.getAsset(asset.id);
      assert.equal(await loadedAsset?.blob.text(), 'archived-png-bytes');
    } finally {
      await storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('executes complete headless agent end-to-end workflow across SQLite restart (FINV-018)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'relic-e2e-'));
    try {
      const report = await runHeadlessAgentWorkflow({
        dbPath: join(dir, 'vault.sqlite'),
        blobDir: join(dir, 'blobs'),
      });
      assert.equal(report.ok, true);
      assert.equal(report.initialDeniedCode, 'PERMISSION_DENIED');
      assert.equal(report.shellBlockedCode, 'ISOLATION_UNAVAILABLE');
      assert.equal(report.taintedEscalationCode, 'TAINTED_PRIVILEGE_ESCALATION');
      assert.equal(report.idempotentReplayVerified, true);
      assert.equal(report.revisionConflictDetected, true);
      assert.equal(report.lifecycleDecoupledVerified, true);
      assert.equal(report.undoRedoVerified, true);
      assert.equal(report.restartedObjectCount, 5);
      assert.equal(report.restartedRelationshipCount, 1);
      assert.equal(report.spatialFoldersVerified, true);
      assert.equal(report.scopedSearchVerified, true);
      assert.equal(report.resourceBudgetEvictionVerified, true);
      assert.equal(report.integrityOk, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

it('subtree search applies its limit after excluding higher-ranked siblings', async () => {
  const storage = new SqliteRuntimeStorage({ dbPath: ':memory:' });
  await storage.init();
  try {
    const ws = 'library-default';
    const root = (await storage.listFolders(ws))[0];
    await storage.saveFolder({ ...root, id: 'target', parentFolderId: root.id });
    await storage.commitPatch({ workspaceId: ws, deleteIds: [], upsert: [
      ...Array.from({ length: 210 }, (_, i) => makeObj('a' + i, ws, i, 0, 'Typography', [])),
      { ...makeObj('z', ws, 0, 0, 'Typography', []), folderId: 'target' },
    ] });
    const results = await storage.searchObjects(ws, 'Typography', 1, { scope: 'subtree', folderId: 'target' });
    assert.deepEqual(results.map(r => r.objectId), ['z']);
  } finally { await storage.close(); }
});
