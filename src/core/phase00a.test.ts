import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AssetRecord, ReferenceItem, Workspace } from '../types/relic.ts';
import { computeFitCamera } from './camera.ts';
import { validateCaptureUrl } from './capture.ts';
import {
  collectProtectedAssetIds,
  createHistoryStack,
  pushHistory,
  stepUndo,
} from './history.ts';
import { computeBlobSha256, sha256Hex } from './sha256.ts';
import {
  buildNdjsonBackupParts,
  decodeNdjsonAssetRecord,
  iterateBlobLines,
} from './storage.ts';
import { WorkspaceMutationController } from './workspaceStore.ts';
import type { VaultPort, WorkspacePatchCommit } from './vault.ts';

function makeRef(id: string, overrides: Partial<ReferenceItem> = {}): ReferenceItem {
  const now = 1_735_689_600_000;
  return {
    id,
    workspaceId: 'ws-test',
    kind: 'image',
    title: `Reference ${id}`,
    note: '',
    tags: ['study'],
    x: 0,
    y: 0,
    width: 300,
    height: 220,
    naturalWidth: 600,
    naturalHeight: 440,
    zIndex: 1,
    provenance: {
      capturedAt: now,
      archiveStatus: 'archived-local',
    },
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test('INV-001: storage failure on op 17 of 50 rolls back state, selection, and history with zero phantom entries', async () => {
  const persisted = new Map<string, ReferenceItem>();
  let revision = 0;
  let attempts = 0;

  const mockVault: Pick<VaultPort, 'commitWorkspacePatch'> = {
    async commitWorkspacePatch(commit: WorkspacePatchCommit) {
      attempts += 1;
      if (attempts === 17) {
        throw new Error('QuotaExceededError: disk full on op 17');
      }
      for (const id of commit.deleteIds) persisted.delete(id);
      for (const item of commit.upsert) persisted.set(item.id, item);
      revision += 1;
      return { revision, writtenCount: commit.upsert.length + commit.deleteIds.length };
    },
  };

  const controller = new WorkspaceMutationController(
    mockVault,
    { workspaceId: 'ws-test', items: [], revision: 0 },
    { debounceMs: 10 },
  );

  let failedAt = -1;
  for (let i = 1; i <= 50; i++) {
    const item = makeRef(`ref-${i}`, { x: i * 10, zIndex: i });
    const next = [...controller.getSnapshot().items, item];
    const res = await controller.commit(`Add ${i}`, next, {
      nextSelection: { selectedIds: [item.id], inspectedId: item.id },
    });
    if (!res.ok) {
      failedAt = i;
      assert.equal(controller.getSnapshot().items.length, i - 1);
      assert.equal(controller.getSnapshot().history.past.length, i - 1);
      assert.equal(controller.getSnapshot().items.some((r) => r.id === item.id), false);
      assert.equal(controller.getSnapshot().selection.selectedIds.includes(item.id), false);
    }
  }

  assert.equal(failedAt, 17);
  assert.equal(controller.getSnapshot().items.length, 49);
  assert.equal(controller.getSnapshot().history.past.length, 49);
  assert.equal(persisted.size, 49);
  assert.equal(revision, 49);
});

test('INV-002 & INV-003: single-record patch commit and 350ms debounced typing produce 1 durable write and 1 undo step', async () => {
  const commits: WorkspacePatchCommit[] = [];
  let rev = 0;
  const mockVault: Pick<VaultPort, 'commitWorkspacePatch'> = {
    async commitWorkspacePatch(commit) {
      commits.push(commit);
      rev += 1;
      return { revision: rev, writtenCount: commit.upsert.length + commit.deleteIds.length };
    },
  };

  const initial = Array.from({ length: 500 }, (_, i) =>
    makeRef(`r-${i}`, { x: i * 20, zIndex: i + 1 }),
  );
  const controller = new WorkspaceMutationController(
    mockVault,
    { workspaceId: 'ws-test', items: initial, revision: 0 },
    { debounceMs: 40 },
  );

  // Rapidly type 40 keystrokes into a single item's note
  for (let i = 1; i <= 40; i++) {
    controller.stageCoalescedEdit('r-42', { note: 'x'.repeat(i) });
  }
  assert.equal(commits.length, 0, 'Typing should not write on every keystroke');

  // Explicit flush commits once with ONLY 1 upserted record (not 500!)
  const flushed = await controller.flushPendingEdit();
  assert.equal(flushed?.ok, true);
  assert.equal(commits.length, 1);
  assert.equal(commits[0].upsert.length, 1);
  assert.equal(commits[0].upsert[0].id, 'r-42');
  assert.equal(commits[0].deleteIds.length, 0);
  assert.equal(controller.getSnapshot().history.past.length, 1);

  // Undo restores original empty note in one step
  const undone = await controller.undo();
  assert.equal(undone.ok, true);
  assert.equal(controller.getSnapshot().items.find((r) => r.id === 'r-42')?.note, '');
});

test('INV-003: 80 patch history entries over 2,000 items stay compact (< 2 MB serialized)', () => {
  let current = Array.from({ length: 2000 }, (_, i) =>
    makeRef(`item-${i}`, { x: i * 4, y: i * 2, zIndex: i + 1 }),
  );
  let stack = createHistoryStack();

  for (let step = 0; step < 80; step++) {
    const idx = step % 2000;
    const next = current.map((it, i) =>
      i === idx ? { ...it, x: it.x + 12, updatedAt: it.updatedAt + step + 1 } : it,
    );
    stack = pushHistory(stack, `Move ${step}`, current, next);
    current = next;
  }

  const bytes = Buffer.byteLength(JSON.stringify(stack), 'utf8');
  assert.equal(stack.past.length, 80);
  assert.ok(bytes < 2 * 1024 * 1024, `Expected compact history < 2 MB, got ${bytes} bytes`);

  const undone = stepUndo(stack, current);
  assert.equal(undone.restored?.length, 2000);
});

test('INV-004: SHA-256 matches node:crypto and distinguishes files differing only at byte 1', async () => {
  const a = new Uint8Array(1024);
  const b = new Uint8Array(1024);
  a[1] = 0x11;
  b[1] = 0x12;

  const expectedA = crypto.createHash('sha256').update(a).digest('hex');
  const expectedB = crypto.createHash('sha256').update(b).digest('hex');

  assert.equal(sha256Hex(a), expectedA);
  assert.equal(sha256Hex(b), expectedB);
  assert.notEqual(expectedA, expectedB);

  const blobHashA = await computeBlobSha256(new Blob([a], { type: 'application/octet-stream' }));
  const blobHashB = await computeBlobSha256(new Blob([b], { type: 'application/octet-stream' }));
  assert.equal(blobHashA, expectedA);
  assert.equal(blobHashB, expectedB);
  assert.equal(blobHashA.length, 64);
});

test('INV-005 & CS-13: opaque numeric Pinterest pin URL produces readable title', () => {
  const res = validateCaptureUrl('https://www.pinterest.com/pin/123456789012345678/');
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.pathTitle, 'Pinterest pin');
    assert.equal(res.platform, 'Pinterest');
  }
});

test('INV-008: streaming NDJSON v2 export/import round-trips assets & history protects undo assets from GC', async () => {
  const ws: Workspace = {
    id: 'ws-backup',
    name: 'Studio',
    camera: { x: 0, y: 0, z: 1 },
    revision: 3,
    createdAt: 1000,
    updatedAt: 2000,
  };
  const payloadBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const asset: AssetRecord = {
    id: 'asset-1',
    blob: new Blob([payloadBytes], { type: 'image/png' }),
    mimeType: 'image/png',
    byteSize: payloadBytes.byteLength,
    contentHash: sha256Hex(payloadBytes),
    width: 100,
    height: 80,
    createdAt: 1000,
  };
  const ref = makeRef('ref-1', { workspaceId: ws.id, assetId: asset.id, posterAssetId: 'poster-1' });

  const parts = await buildNdjsonBackupParts([ws], [ref], [asset]);
  const ndjsonBlob = new Blob(parts, { type: 'application/x-ndjson' });

  const lines: string[] = [];
  for await (const line of iterateBlobLines(ndjsonBlob)) {
    lines.push(line);
  }
  assert.equal(lines.length, 4); // header + workspace + reference + asset

  const parsedAssetLine = JSON.parse(lines[3]);
  assert.equal(parsedAssetLine.type, 'asset');
  const decoded = decodeNdjsonAssetRecord(parsedAssetLine);
  const roundTripped = new Uint8Array(await decoded.blob.arrayBuffer());
  assert.deepEqual(roundTripped, payloadBytes);

  // Verify history protects deleted item's assetId and posterAssetId from GC
  const stack = pushHistory(createHistoryStack(), 'Delete ref', [ref], []);
  const protectedIds = collectProtectedAssetIds(stack);
  assert.equal(protectedIds.has('asset-1'), true);
  assert.equal(protectedIds.has('poster-1'), true);
});

test('INV-010: Undo and Redo prune stale selection/inspector and roll back atomically if persistence fails', async () => {
  let failNext = false;
  let rev = 0;
  const mockVault: Pick<VaultPort, 'commitWorkspacePatch'> = {
    async commitWorkspacePatch() {
      if (failNext) throw new Error('Simulated IDB failure');
      rev += 1;
      return { revision: rev, writtenCount: 1 };
    },
  };

  const controller = new WorkspaceMutationController(mockVault, {
    workspaceId: 'ws-test',
    items: [],
    revision: 0,
  });

  const item = makeRef('ref-undo');
  await controller.commit('Add item', [item], {
    nextSelection: { selectedIds: [item.id], inspectedId: item.id },
  });
  assert.deepEqual(controller.getSnapshot().selection, {
    selectedIds: ['ref-undo'],
    inspectedId: 'ref-undo',
  });

  // Failing undo must keep item, history, and selection intact
  failNext = true;
  const failedUndo = await controller.undo();
  assert.equal(failedUndo.ok, false);
  assert.equal(controller.getSnapshot().items.length, 1);
  assert.equal(controller.getSnapshot().history.past.length, 1);
  assert.equal(controller.getSnapshot().selection.inspectedId, 'ref-undo');

  // Succeeding undo removes item and prunes selection + inspector
  failNext = false;
  const okUndo = await controller.undo();
  assert.equal(okUndo.ok, true);
  assert.equal(controller.getSnapshot().items.length, 0);
  assert.deepEqual(controller.getSnapshot().selection, {
    selectedIds: [],
    inspectedId: null,
  });

  // Failing redo keeps empty state and future stack intact
  failNext = true;
  const failedRedo = await controller.redo();
  assert.equal(failedRedo.ok, false);
  assert.equal(controller.getSnapshot().items.length, 0);
  assert.equal(controller.getSnapshot().history.future.length, 1);

  // Succeeding redo restores item
  failNext = false;
  const okRedo = await controller.redo();
  assert.equal(okRedo.ok, true);
  assert.equal(controller.getSnapshot().items.length, 1);
});

test('UI-03: computeFitCamera at 1280x720 clears top pills and bottom PromptBar/GooeyInput safe zone', () => {
  const items = [
    makeRef('a', { x: -540, y: -335, width: 285, height: 380 }),
    makeRef('b', { x: 105, y: 298, width: 440, height: 196 }),
  ];
  const cam = computeFitCamera(items, 1280, 720, 0);

  const minX = -540;
  const minY = -335;
  const maxX = 545;
  const maxY = 494;

  const topScreenY = (minY - cam.y) * cam.z + 720 / 2;
  const bottomScreenY = (maxY - cam.y) * cam.z + 720 / 2;
  const leftScreenX = (minX - cam.x) * cam.z + 1280 / 2;
  const rightScreenX = (maxX - cam.x) * cam.z + 1280 / 2;

  assert.ok(topScreenY >= 86, `Expected top edge >= 86px, got ${topScreenY}`);
  assert.ok(bottomScreenY <= 720 - 154, `Expected bottom edge <= 566px, got ${bottomScreenY}`);
  assert.ok(leftScreenX >= 70, `Expected left edge >= 70px, got ${leftScreenX}`);
  assert.ok(rightScreenX <= 1280 - 70, `Expected right edge <= 1210px, got ${rightScreenX}`);
});
