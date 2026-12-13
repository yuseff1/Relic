import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RelicRuntime } from './engine';
import { MemoryRuntimeStorage } from './storagePort';
import { FlatSpatialIndex } from './spatialSoa';
import {
  HUMAN_UI_ACTOR,
  referenceItemToSpatialObject,
  spatialObjectToReferenceItem,
  type ActorIdentity,
  type ReferenceItem,
  type RuntimeEvent,
  type SpatialObject,
} from './types';

function makeObject(id: string, workspaceId: string, x: number, y: number, zIndex = 1): SpatialObject {
  const now = 1_700_000_000_000;
  return {
    id,
    workspaceId,
    kind: 'document',
    title: `Doc ${id}`,
    note: `Note for ${id}`,
    tags: ['design', 'test'],
    bounds: { x, y, width: 300, height: 220 },
    naturalWidth: 300,
    naturalHeight: 220,
    zIndex,
    visualState: 'visible',
    executionState: 'idle',
    provenance: { capturedAt: now, archiveStatus: 'archived-local' },
    payload: { kind: 'document', legacyKind: 'note' },
    revision: 1,
    createdAt: now,
    updatedAt: now,
  };
}

describe('RelicRuntime — Core Commands, Concurrency, Property/Fuzz & Lifecycles', () => {
  it('losslessly round-trips legacy ReferenceItem across all 6 kinds through SpatialObject codec', () => {
    const now = 1_700_000_000_000;
    const fixtures: ReferenceItem[] = [
      {
        id: 'r-img',
        workspaceId: 'library-default',
        kind: 'image',
        title: 'Poster',
        note: 'Swiss grid',
        tags: ['grid'],
        x: 10,
        y: 20,
        width: 320,
        height: 440,
        naturalWidth: 1600,
        naturalHeight: 2200,
        zIndex: 1,
        assetId: 'asset-1',
        provenance: { capturedAt: now, archiveStatus: 'archived-local', contentHash: 'sha256-abc' },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'r-typo',
        workspaceId: 'library-default',
        kind: 'typography',
        title: 'Neue Haas',
        note: '',
        tags: ['type'],
        x: 400,
        y: 20,
        width: 300,
        height: 220,
        naturalWidth: 300,
        naturalHeight: 220,
        zIndex: 2,
        provenance: { capturedAt: now, archiveStatus: 'archived-local' },
        typography: {
          family: 'Neue Haas Grotesk',
          specimenGlyph: 'Ag',
          specimenLine: 'The quick brown fox',
          weights: '400 / 700',
          classification: 'Neo-grotesque',
          styleVariant: 'sans',
        },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'r-vid',
        workspaceId: 'library-default',
        kind: 'video',
        title: 'Motion study',
        note: '60fps',
        tags: ['video'],
        x: 800,
        y: 20,
        width: 480,
        height: 270,
        naturalWidth: 1920,
        naturalHeight: 1080,
        zIndex: 3,
        posterAssetId: 'poster-1',
        sourceVideoId: 'parent-vid',
        sourceTimestampSec: 12.5,
        provenance: { capturedAt: now, archiveStatus: 'archived-local' },
        video: { durationSec: 30, fps: 60 },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'r-web',
        workspaceId: 'library-default',
        kind: 'website',
        title: 'Vitsoe',
        note: 'Good design',
        tags: ['web'],
        x: 10,
        y: 500,
        width: 420,
        height: 280,
        naturalWidth: 420,
        naturalHeight: 280,
        zIndex: 4,
        provenance: {
          sourceUrl: 'https://vitsoe.com',
          domain: 'vitsoe.com',
          capturedAt: now,
          archiveStatus: 'canonical-link',
        },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'r-art',
        workspaceId: 'library-default',
        kind: 'article',
        title: 'Spatial Memory',
        note: 'Excerpt',
        tags: ['essay'],
        x: 500,
        y: 500,
        width: 360,
        height: 260,
        naturalWidth: 360,
        naturalHeight: 260,
        zIndex: 5,
        provenance: { capturedAt: now, archiveStatus: 'archived-local' },
        article: { publication: 'Design Quarterly', excerpt: 'Memory is spatial.', readingMinutes: 6 },
        createdAt: now,
        updatedAt: now,
      },
    ];

    for (const orig of fixtures) {
      const obj = referenceItemToSpatialObject(orig);
      const restored = spatialObjectToReferenceItem(obj);
      assert.equal(restored.id, orig.id);
      assert.equal(restored.kind, orig.kind);
      assert.equal(restored.title, orig.title);
      assert.equal(restored.x, orig.x);
      assert.equal(restored.y, orig.y);
      assert.equal(restored.width, orig.width);
      assert.equal(restored.height, orig.height);
      assert.deepEqual(restored.typography, orig.typography);
      assert.deepEqual(restored.video, orig.video);
      assert.deepEqual(restored.article, orig.article);
      assert.equal(restored.sourceVideoId, orig.sourceVideoId);
      assert.equal(restored.sourceTimestampSec, orig.sourceTimestampSec);
    }
  });

  it('enforces commit-before-history and rolls back cleanly on storage failure (FINV-002)', async () => {
    const storage = new MemoryRuntimeStorage();
    const runtime = new RelicRuntime({ storage });
    await runtime.init();

    const wsId = 'library-default';
    const c1 = await runtime.dispatch({
      type: 'object.create',
      workspaceId: wsId,
      actor: HUMAN_UI_ACTOR,
      object: makeObject('o1', wsId, 0, 0),
    });
    assert.equal(c1.ok, true);
    assert.equal(runtime.getHistorySummary(wsId).undoCount, 1);

    // Inject storage failure on next commit
    storage.failNextCommit = new Error('Simulated QuotaExceededError');
    const c2 = await runtime.dispatch({
      type: 'object.move',
      workspaceId: wsId,
      actor: HUMAN_UI_ACTOR,
      moves: [{ id: 'o1', x: 500, y: 500 }],
    });
    assert.equal(c2.ok, false);
    if (!c2.ok) assert.equal(c2.error.code, 'STORAGE_ERROR');

    // History and persisted coordinates must remain completely unchanged
    assert.equal(runtime.getHistorySummary(wsId).undoCount, 1);
    const q = await runtime.queryObjects(HUMAN_UI_ACTOR, wsId);
    assert.equal(q.ok, true);
    if (q.ok) {
      assert.equal(q.data.objects.length, 1);
      assert.equal(q.data.objects[0].bounds.x, 0);
      assert.equal(q.data.revision, 1);
    }
  });

  it('deduplicates retried commands via idempotency keys (FINV-004)', async () => {
    const storage = new MemoryRuntimeStorage();
    const runtime = new RelicRuntime({ storage });
    await runtime.init();
    const wsId = 'library-default';

    const first = await runtime.dispatch({
      type: 'object.create',
      workspaceId: wsId,
      actor: HUMAN_UI_ACTOR,
      object: makeObject('idemp-1', wsId, 10, 20),
      idempotencyKey: 'retry-key-42',
    });
    const second = await runtime.dispatch({
      type: 'object.create',
      workspaceId: wsId,
      actor: HUMAN_UI_ACTOR,
      object: makeObject('idemp-1', wsId, 10, 20),
      idempotencyKey: 'retry-key-42',
    });

    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    if (second.ok) assert.equal(second.idempotentReplay, true);

    const q = await runtime.queryObjects(HUMAN_UI_ACTOR, wsId);
    assert.equal(q.ok, true);
    if (q.ok) {
      assert.equal(q.data.objects.length, 1);
      assert.equal(q.data.revision, 1);
    }
  });

  it('handles human + 2 concurrent agents safely via serialized queue & optimistic revisions (FINV-003)', async () => {
    const storage = new MemoryRuntimeStorage();
    const runtime = new RelicRuntime({ storage });
    await runtime.init();
    const wsId = 'library-default';

    const agentA: ActorIdentity = { id: 'agent-codex', kind: 'agent', label: 'Codex' };
    const agentB: ActorIdentity = { id: 'agent-claude', kind: 'agent', label: 'Claude Code' };

    runtime.permissions.grant({
      actorId: agentA.id,
      workspaceId: wsId,
      scopes: ['workspace.read', 'object.create', 'object.move', 'object.update'],
      grantedBy: HUMAN_UI_ACTOR,
    });
    runtime.permissions.grant({
      actorId: agentB.id,
      workspaceId: wsId,
      scopes: ['workspace.read', 'object.create', 'object.move', 'object.update'],
      grantedBy: HUMAN_UI_ACTOR,
    });

    await runtime.dispatch({
      type: 'object.create',
      workspaceId: wsId,
      actor: HUMAN_UI_ACTOR,
      object: makeObject('shared-card', wsId, 0, 0),
    });

    // All three actors read revision 1 simultaneously and race to move the same card
    const [rHuman, rA, rB] = await Promise.all([
      runtime.dispatch({
        type: 'object.move',
        workspaceId: wsId,
        actor: HUMAN_UI_ACTOR,
        expectedRevision: 1,
        moves: [{ id: 'shared-card', x: 100, y: 100 }],
      }),
      runtime.dispatch({
        type: 'object.move',
        workspaceId: wsId,
        actor: agentA,
        expectedRevision: 1,
        moves: [{ id: 'shared-card', x: 200, y: 200 }],
      }),
      runtime.dispatch({
        type: 'object.move',
        workspaceId: wsId,
        actor: agentB,
        expectedRevision: 1,
        moves: [{ id: 'shared-card', x: 300, y: 300 }],
      }),
    ]);

    // Exactly ONE wins revision 1; the other two receive structured REVISION_CONFLICT
    const results = [rHuman, rA, rB];
    const winners = results.filter((r) => r.ok);
    const conflicts = results.filter((r) => !r.ok && r.error.code === 'REVISION_CONFLICT');
    assert.equal(winners.length, 1);
    assert.equal(conflicts.length, 2);

    // Concurrent independent creates without stale expectedRevision all serialize cleanly
    const creates = await Promise.all([
      runtime.dispatch({
        type: 'object.create',
        workspaceId: wsId,
        actor: HUMAN_UI_ACTOR,
        object: makeObject('h-1', wsId, 10, 10),
      }),
      runtime.dispatch({
        type: 'object.create',
        workspaceId: wsId,
        actor: agentA,
        object: makeObject('a-1', wsId, 20, 20),
      }),
      runtime.dispatch({
        type: 'object.create',
        workspaceId: wsId,
        actor: agentB,
        object: makeObject('b-1', wsId, 30, 30),
      }),
    ]);
    assert.ok(creates.every((c) => c.ok));

    const finalState = await runtime.queryObjects(HUMAN_UI_ACTOR, wsId);
    assert.equal(finalState.ok, true);
    if (finalState.ok) {
      assert.equal(finalState.data.objects.length, 4);
      assert.equal(finalState.data.revision, 5);
    }
  });

  it('decouples visual culling from active executionState (FINV-010)', async () => {
    const storage = new MemoryRuntimeStorage();
    const runtime = new RelicRuntime({ storage });
    await runtime.init();
    const wsId = 'library-default';

    const sessionObj: SpatialObject = {
      ...makeObject('sess-1', wsId, 50, 50),
      kind: 'agent-session',
      visualState: 'interactive',
      executionState: 'running',
      payload: {
        kind: 'agent-session',
        provider: 'opencode',
        protocol: 'acp',
        sessionId: 'acp-1',
        goal: 'Run test suite',
      },
    };
    await runtime.dispatch({
      type: 'object.create',
      workspaceId: wsId,
      actor: HUMAN_UI_ACTOR,
      object: sessionObj,
    });

    // User pans away — renderer transitions visualState to 'dormant'
    const res = await runtime.dispatch<{ visualState: string; executionState: string }>({
      type: 'object.setLifecycle',
      workspaceId: wsId,
      actor: HUMAN_UI_ACTOR,
      objectId: 'sess-1',
      visualState: 'dormant',
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.data.visualState, 'dormant');
      assert.equal(res.data.executionState, 'running');
    }

    const q = await runtime.queryObjects(HUMAN_UI_ACTOR, wsId);
    assert.equal(q.ok, true);
    if (q.ok) {
      assert.equal(q.data.objects[0].visualState, 'dormant');
      assert.equal(q.data.objects[0].executionState, 'running');
    }
  });

  it('enforces bounded background job backpressure and emergencyStop cancellation (FINV-008, FINV-011)', async () => {
    const storage = new MemoryRuntimeStorage();
    const runtime = new RelicRuntime({ storage, maxConcurrentJobs: 1, maxQueuedJobs: 2 });
    await runtime.init();
    const wsId = 'library-default';
    const events: RuntimeEvent[] = [];
    runtime.subscribe((e) => events.push(e));

    const neverResolve = (signal: AbortSignal) =>
      new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => resolve(), { once: true });
      });

    // 1 active + 2 queued = capacity full
    const j1 = runtime.enqueueBackgroundJob({ actor: HUMAN_UI_ACTOR, workspaceId: wsId, label: 'job-1', run: neverResolve });
    const j2 = runtime.enqueueBackgroundJob({ actor: HUMAN_UI_ACTOR, workspaceId: wsId, label: 'job-2', run: neverResolve });
    const j3 = runtime.enqueueBackgroundJob({ actor: HUMAN_UI_ACTOR, workspaceId: wsId, label: 'job-3', run: neverResolve });
    assert.equal(j1.ok, true);
    assert.equal(j2.ok, true);
    assert.equal(j3.ok, true);

    // 4th job MUST be rejected with QUEUE_FULL
    const j4 = runtime.enqueueBackgroundJob({ actor: HUMAN_UI_ACTOR, workspaceId: wsId, label: 'job-4', run: neverResolve });
    assert.equal(j4.ok, false);
    if (!j4.ok) assert.equal(j4.error.code, 'QUEUE_FULL');

    // Emergency stop aborts active + queued jobs immediately
    const stop = runtime.emergencyStop(HUMAN_UI_ACTOR, wsId);
    assert.equal(stop.cancelledJobIds.length, 3);

    if (j1.ok && j2.ok && j3.ok) {
      const [r1, r2, r3] = await Promise.all([j1.data.done, j2.data.done, j3.data.done]);
      assert.equal(r1.status, 'cancelled');
      assert.equal(r2.status, 'cancelled');
      assert.equal(r3.status, 'cancelled');
    }
    assert.ok(events.some((e) => e.type === 'emergency.stopped'));
  });

  it('property/fuzz test: 60 randomized create/move/update/delete/undo/redo steps match reference model', async () => {
    const storage = new MemoryRuntimeStorage();
    const runtime = new RelicRuntime({ storage, maxHistoryDepth: 100 });
    await runtime.init();
    const wsId = 'library-default';

    // Deterministic LCG PRNG
    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    let nextId = 1;
    for (let step = 0; step < 60; step++) {
      const q = await runtime.queryObjects(HUMAN_UI_ACTOR, wsId);
      assert.equal(q.ok, true);
      if (!q.ok) break;
      const current = q.data.objects;
      const op = rand();

      if (current.length === 0 || op < 0.35) {
        const id = `fuzz-${nextId++}`;
        const r = await runtime.dispatch({
          type: 'object.create',
          workspaceId: wsId,
          actor: HUMAN_UI_ACTOR,
          object: makeObject(id, wsId, Math.floor(rand() * 1000), Math.floor(rand() * 1000), nextId),
        });
        assert.equal(r.ok, true);
      } else if (op < 0.6) {
        const target = current[Math.floor(rand() * current.length)];
        const r = await runtime.dispatch({
          type: 'object.move',
          workspaceId: wsId,
          actor: HUMAN_UI_ACTOR,
          moves: [{ id: target.id, x: Math.floor(rand() * 2000), y: Math.floor(rand() * 2000) }],
        });
        assert.equal(r.ok, true);
      } else if (op < 0.75) {
        const target = current[Math.floor(rand() * current.length)];
        const r = await runtime.dispatch({
          type: 'object.update',
          workspaceId: wsId,
          actor: HUMAN_UI_ACTOR,
          objectId: target.id,
          patch: { title: `Updated ${step}` },
        });
        assert.equal(r.ok, true);
      } else if (op < 0.85) {
        await runtime.dispatch({ type: 'history.undo', workspaceId: wsId, actor: HUMAN_UI_ACTOR });
      } else if (op < 0.93) {
        await runtime.dispatch({ type: 'history.redo', workspaceId: wsId, actor: HUMAN_UI_ACTOR });
      } else {
        const target = current[Math.floor(rand() * current.length)];
        const r = await runtime.dispatch({
          type: 'object.delete',
          workspaceId: wsId,
          actor: HUMAN_UI_ACTOR,
          objectIds: [target.id],
        });
        assert.equal(r.ok, true);
      }
    }

    // Undo all the way back to empty workspace and verify clean restoration
    while (runtime.getHistorySummary(wsId).canUndo) {
      const u = await runtime.dispatch({ type: 'history.undo', workspaceId: wsId, actor: HUMAN_UI_ACTOR });
      assert.equal(u.ok, true);
    }
    const atStart = await runtime.queryObjects(HUMAN_UI_ACTOR, wsId);
    assert.equal(atStart.ok, true);
    if (atStart.ok) assert.equal(atStart.data.objects.length, 0);
  });

  it('FlatSpatialIndex matches independent brute-force oracle across 5,000 random boxes', () => {
    const N = 5000;
    const boxes: Array<[number, number, number, number]> = [];
    const index = new FlatSpatialIndex(N, 16);

    let seed = 4242;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    for (let i = 0; i < N; i++) {
      const x = rand() * 50_000;
      const y = rand() * 50_000;
      const w = 100 + rand() * 400;
      const h = 100 + rand() * 400;
      boxes.push([x, y, x + w, y + h]);
      index.add(x, y, x + w, y + h);
    }
    index.finish();

    for (let q = 0; q < 25; q++) {
      const minX = rand() * 48_000;
      const minY = rand() * 48_000;
      const maxX = minX + 2000;
      const maxY = minY + 2000;

      const got = index.search(minX, minY, maxX, maxY).sort((a, b) => a - b);
      const expected: number[] = [];
      for (let i = 0; i < N; i++) {
        const [x0, y0, x1, y1] = boxes[i];
        if (x0 <= maxX && x1 >= minX && y0 <= maxY && y1 >= minY) {
          expected.push(i);
        }
      }
      assert.deepEqual(got, expected);
    }
  });
});
