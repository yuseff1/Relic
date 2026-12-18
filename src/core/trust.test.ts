import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {
  buildNdjsonBackupParts,
  computeBackupLinesDigest,
  relicStorage,
  type NdjsonBackupRecord,
} from './storage';
import { validateBackup } from './validateBackup';
import { validateLegacyBackup } from '../runtime/migration';
import { MemoryRuntimeStorage } from '../runtime/storagePort';
import { RelicRuntime } from '../runtime/engine';
import { HUMAN_UI_ACTOR, rootFolderId } from '../runtime/types';
import { clampDetailRegion, computeContrastRatio } from '../creative/directionModel';
import type { ReferenceItem, Workspace } from '../types/relic';

function makeWorkspace(id = 'ws-trust'): Workspace {
  const now = 1_700_000_000_000;
  return {
    id,
    name: 'Trust Vault',
    camera: { x: 0, y: 0, z: 1 },
    revision: 1,
    createdAt: now,
    updatedAt: now,
  };
}

function makeItem(id: string, wsId = 'ws-trust'): ReferenceItem {
  const now = 1_700_000_000_000;
  return {
    id,
    workspaceId: wsId,
    folderId: rootFolderId(wsId),
    kind: 'note',
    title: `Ref ${id}`,
    note: 'Quiet darkroom test note',
    tags: ['swiss', 'grid'],
    x: 40,
    y: 40,
    width: 280,
    height: 180,
    naturalWidth: 280,
    naturalHeight: 180,
    zIndex: 1,
    provenance: { archiveStatus: 'archived-local', capturedAt: now },
    createdAt: now,
    updatedAt: now,
  };
}

describe('Phase 2 Trust Foundation', () => {
  it('NDJSON v2 trailing manifest detects silent truncation and digest tampering while keeping legacy v2 readable', async () => {
    const ws = makeWorkspace();
    const item = makeItem('item-1');

    // 1. Strict manifest archive
    const parts = await buildNdjsonBackupParts([ws], [item], [], [], 1_700_000_000_000, [], { includeManifest: true });
    const fullText = parts.join('');
    const lines = fullText.trim().split('\n');
    assert.equal(lines.length, 4, 'header + workspace + item + manifest');
    const manifestRec = JSON.parse(lines[lines.length - 1]) as NdjsonBackupRecord;
    assert.equal(manifestRec.type, 'manifest');

    const okFile = new File([fullText], 'valid.ndjson', { type: 'application/x-ndjson' });
    const valid = await validateBackup(okFile);
    assert.equal(valid.verifiedManifest, true);
    assert.equal(valid.refs.size, 1);

    // 2. Truncated archive (manifest stripped while header requires it) MUST fail
    const truncatedText = lines.slice(0, -1).join('\n') + '\n';
    const truncFile = new File([truncatedText], 'truncated.ndjson', { type: 'application/x-ndjson' });
    await assert.rejects(() => validateBackup(truncFile), /Invalid or incomplete backup/i);
    const migTrunc = validateLegacyBackup(truncatedText);
    assert.equal(migTrunc.valid, false);

    // 3. Tampered payload digest MUST fail
    const tamperedLines = [...lines];
    tamperedLines[2] = tamperedLines[2].replace('Ref item-1', 'Tampered-1');
    const tamperedFile = new File([tamperedLines.join('\n') + '\n'], 'tampered.ndjson');
    await assert.rejects(() => validateBackup(tamperedFile), /Invalid or incomplete backup/i);

    // 4. Trailing data after manifest MUST fail
    const extraLineFile = new File([fullText + JSON.stringify({ type: 'reference', reference: makeItem('rogue') }) + '\n'], 'extra.ndjson');
    await assert.rejects(() => validateBackup(extraLineFile), /Invalid or incomplete backup/i);

    // 5. Legacy pre-manifest v2 archive (no manifestRequired flag) stays readable for backward compatibility
    const legacyParts = await buildNdjsonBackupParts([ws], [item], []);
    const legacyFile = new File([legacyParts.join('')], 'legacy.ndjson');
    const legacyValid = await validateBackup(legacyFile);
    assert.equal(legacyValid.verifiedManifest, false);
    assert.equal(legacyValid.refs.size, 1);

    // Verify helper digest determinism
    const d1 = await computeBackupLinesDigest(['a', 'b']);
    const d2 = await computeBackupLinesDigest(['a', 'b']);
    assert.equal(d1, d2);
  });

  it('atomic browser import preserves existing IndexedDB data when a corrupt backup fails validation', async () => {
    await relicStorage.init();
    const ws = makeWorkspace('ws-keep-trust');
    await relicStorage.saveWorkspace(ws);
    await relicStorage.saveReference(makeItem('item-keep-trust', ws.id));

    // Build a manifest-required backup and truncate it so restore fails
    const parts = await buildNdjsonBackupParts(
      [makeWorkspace('ws-new-trust')],
      [makeItem('item-new-trust', 'ws-new-trust')],
      [],
      [],
      1_700_000_000_000,
      [],
      { includeManifest: true },
    );
    const broken = parts.slice(0, -1).join('');
    const badFile = new File([broken], 'broken.ndjson');

    await assert.rejects(() => relicStorage.importLibraryStream(badFile));

    // Existing workspace & item MUST remain completely intact
    const workspaces = await relicStorage.listWorkspaces();
    assert.ok(workspaces.some((w) => w.id === ws.id));
    const keptItems = await relicStorage.listReferences(ws.id);
    assert.ok(keptItems.some((it) => it.id === 'item-keep-trust'));

    // Now restore a valid archive including workspace-scoped Taste Memory capability payload
    const validParts = await buildNdjsonBackupParts(
      [makeWorkspace('ws-restored-trust')],
      [makeItem('item-restored-trust', 'ws-restored-trust')],
      [],
      [
        {
          id: 'taste-memory:ws-restored-trust',
          itemId: '__workspace__',
          workspaceId: 'ws-restored-trust',
          capabilityType: 'creative-intelligence',
          schemaVersion: 1,
          data: { schemaVersion: 1, workspaceId: 'ws-restored-trust', confirmedRules: [], inferredSignals: [], updatedAt: 1 },
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      1_700_000_000_000,
      [],
      { includeManifest: true },
    );
    const goodFile = new File([validParts.join('')], 'good.ndjson');
    const summary = await relicStorage.importLibraryStream(goodFile);
    assert.equal(summary.itemCount, 1);
    const restoredItems = await relicStorage.listReferences('ws-restored-trust');
    assert.equal(restoredItems.length, 1);
    assert.equal(restoredItems[0].id, 'item-restored-trust');
    const restoredTaste = await relicStorage.getCapabilityPayload('taste-memory:ws-restored-trust');
    assert.ok(restoredTaste);
  });

  it('idempotency cache remains bounded at <= 2,000 entries under long-running mutation streams', async () => {
    const storage = new MemoryRuntimeStorage();
    const runtime = new RelicRuntime({ storage });
    await runtime.init();
    const ws = makeWorkspace('ws-idemp');
    await runtime.dispatch({ type: 'workspace.create', workspace: ws, actor: HUMAN_UI_ACTOR });

    for (let i = 0; i < 2300; i++) {
      await storage.commitPatch({
        workspaceId: ws.id,
        upsert: [],
        deleteIds: [],
        idempotency: {
          key: `k-${i}`,
          commandType: 'object.move',
          resultJson: JSON.stringify({ ok: true }),
        },
      });
    }

    // Oldest key evicted, newest key still cached
    const evicted = await storage.getIdempotencyResult(ws.id, 'k-0');
    const recent = await storage.getIdempotencyResult(ws.id, 'k-2299');
    assert.equal(evicted, null, 'oldest idempotency key should be evicted once cap is exceeded');
    assert.ok(recent, 'recent idempotency key must remain cached');
  });

  it('enforces INV-014 normalized crop bounds and INV-015 pre-rounding WCAG contrast calculation', () => {
    const c1 = clampDetailRegion({ x: -0.5, y: 1.4, w: 5, h: -2 });
    assert.ok(c1.x >= 0 && c1.y >= 0);
    assert.ok(c1.w >= 0.05 && c1.h >= 0.05);
    assert.ok(c1.x + c1.w <= 1 + 1e-6);
    assert.ok(c1.y + c1.h <= 1 + 1e-6);

    const c2 = clampDetailRegion({ x: Number.NaN, y: Number.POSITIVE_INFINITY, w: Number.NaN, h: 0.001 });
    assert.ok(Number.isFinite(c2.x) && Number.isFinite(c2.y) && Number.isFinite(c2.w) && Number.isFinite(c2.h));
    assert.ok(c2.x + c2.w <= 1 + 1e-6);

    const blackWhite = computeContrastRatio('#FFFFFF', '#000000');
    assert.ok(Math.abs(blackWhite - 21) < 0.01);
    const darkroomInk = computeContrastRatio('#F2F2F2', '#101010');
    assert.ok(darkroomInk > 15, `expected high darkroom contrast, got ${darkroomInk}`);
    const mutedDarkroom = computeContrastRatio('#A8A8A8', '#101010');
    assert.ok(mutedDarkroom > 7.5, `expected WCAG AA/AAA muted text contrast, got ${mutedDarkroom}`);
  });
});
