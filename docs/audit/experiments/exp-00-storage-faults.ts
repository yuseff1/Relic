/**
 * Isolated Audit Experiment 00: Storage Faults, History Rollback Corruption,
 * Write Amplification, Blob Fingerprinting & URL Title Quality.
 *
 * Imports Relic's existing pure modules read-only; zero edits to production code.
 * Run: npx tsx docs/audit/experiments/exp-00-storage-faults.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { createHistoryStack, pushHistory, stepUndo, stepRedo, cloneReferences } from '../../../src/core/history';
import { computeBlobFingerprint, validateCaptureUrl } from '../../../src/core/capture';
import type { ReferenceItem } from '../../../src/types/relic';

function makeItem(i: number, wsId = 'ws-main'): ReferenceItem {
  return {
    id: `ref-${i}`,
    workspaceId: wsId,
    kind: i % 5 === 0 ? 'website' : i % 4 === 0 ? 'note' : 'image',
    title: `Reference ${i}`,
    subtitle: `Study ${i}`,
    note: `Saved note body for reference ${i} with spatial context.`,
    tags: ['design', `group-${i % 20}`],
    x: (i % 100) * 320,
    y: Math.floor(i / 100) * 380,
    width: 260,
    height: 320,
    naturalWidth: 1200,
    naturalHeight: 1600,
    zIndex: i + 1,
    provenance: {
      sourceUrl: `https://example.org/ref/${i}`,
      domain: 'example.org',
      capturedAt: 1735689600000 + i * 1000,
      archiveStatus: 'archived-local',
      byteSize: 240_000,
    },
    createdAt: 1735689600000 + i * 1000,
    updatedAt: 1735689600000 + i * 1000,
  };
}

// 1. Reproduce App.tsx:338-384 commitMutation history corruption on storage failure (op 17 of 50)
async function testCommitMutationFaultSequence() {
  let items: ReferenceItem[] = [];
  let history = createHistoryStack();
  let persistedItems: ReferenceItem[] = [];
  let persistedWrites = 0;

  // Mirrors exact control flow of src/App.tsx lines 344-372:
  // history is pushed BEFORE await replaceWorkspaceReferences; catch rolls back items ONLY.
  async function buggyCommitMutation(
    opNum: number,
    label: string,
    nextItems: ReferenceItem[],
    failOp: number | null,
  ): Promise<boolean> {
    const before = items;
    items = nextItems;
    history = pushHistory(history, label, before, nextItems);

    try {
      if (failOp !== null && opNum === failOp) {
        throw new Error('QuotaExceededError (simulated storage fault on op 17)');
      }
      persistedItems = cloneReferences(nextItems);
      persistedWrites++;
      return true;
    } catch {
      // Exact behavior of src/App.tsx:363 — sets items back to before, does NOT roll back history!
      items = before;
      return false;
    }
  }

  let failCaught = false;
  for (let op = 1; op <= 50; op++) {
    const next = [...items, makeItem(op)];
    const ok = await buggyCommitMutation(op, `Save #${op}`, next, 17);
    if (op === 17) {
      failCaught = !ok;
      // Retry op 17 after fault clears
      const retryOk = await buggyCommitMutation(17, `Save #17 (retry)`, next, null);
      if (!retryOk) throw new Error('Retry unexpectedly failed');
    }
  }

  const historyPastLen = history.past.length;
  // Walk back to find the corrupted entry from the failed op 17
  const op17Entries = history.past.filter((e) => e.label.startsWith('Save #17'));
  // Demonstrate undo-redo resurrection defect when fault is the latest op:
  let items2: ReferenceItem[] = [makeItem(1)];
  let hist2 = createHistoryStack();
  const next2 = [...items2, makeItem(2)];
  const before2 = items2;
  items2 = next2;
  hist2 = pushHistory(hist2, 'Save #2 (fails)', before2, next2);
  // Storage fails -> items2 rolled back to [1], hist2 NOT rolled back!
  items2 = before2;
  const undoAfterFail = stepUndo(hist2);
  const redoAfterFail = stepRedo(undoAfterFail.nextStack);

  return {
    failCaughtOnOp17: failCaught,
    expectedPersistedCount: 50,
    actualPersistedCount: persistedItems.length,
    persistedWrites,
    expectedHistoryDepthWithoutPhantom: 50,
    actualHistoryDepthWithPhantom: historyPastLen,
    phantomEntriesForOp17: op17Entries.map((e) => ({
      label: e.label,
      beforeCount: e.before.length,
      afterCount: e.after.length,
    })),
    undoRedoResurrectionReproduced: redoAfterFail.restored?.length === 2,
    details:
      'Because src/App.tsx:353 pushes to history BEFORE awaiting replaceWorkspaceReferences and catch (line 363) only rolls back items, a failed save leaves a phantom history entry; Undo then Redo resurrects the uncommitted item.',
  };
}

// 2. Measure O(N) whole-workspace rewrite amplification vs O(1) patch write
function testWriteAmplification() {
  const sizes = [100, 10_000];
  const rows = sizes.map((n) => {
    const ws = Array.from({ length: n }, (_, i) => makeItem(i));
    const singleItemBytes = Buffer.byteLength(JSON.stringify(ws[0]), 'utf8');
    const fullWorkspaceBytes = Buffer.byteLength(JSON.stringify(ws), 'utf8');

    // Simulate 1-item move + 20-char Inspector typing (20 un-debounced keystrokes in App.tsx:1144)
    const fullRewriteBytesFor1Move = fullWorkspaceBytes;
    const fullRewriteRecordsFor1Move = n * 2; // delete all N + put all N in storage.ts:165-173
    const fullRewriteRecordsFor20Keystrokes = n * 2 * 20;
    const patchBytesFor1Move = singleItemBytes;
    const patchRecordsFor1Move = 1;

    // Measure JSON serialization + cloneReferences cost for history push
    const t0 = performance.now();
    const cloned = cloneReferences(ws);
    const cloneMs = performance.now() - t0;

    return {
      itemCount: n,
      singleItemBytes,
      fullWorkspaceBytes,
      writeAmplificationFactor: Number((fullRewriteBytesFor1Move / patchBytesFor1Move).toFixed(1)),
      recordsTouchedPer1ItemMove_Current: fullRewriteRecordsFor1Move,
      recordsTouchedPer1ItemMove_Patch: patchRecordsFor1Move,
      recordsTouchedPer20InspectorKeystrokes_Current: fullRewriteRecordsFor20Keystrokes,
      cloneReferencesMs: Number(cloneMs.toFixed(2)),
      estimatedHistoryRamAt80EntriesMB: Number(((fullWorkspaceBytes * 2 * 80) / (1024 * 1024)).toFixed(1)),
      verifiedClonedLen: cloned.length,
    };
  });
  return rows;
}

// 3. Test computeBlobFingerprint truncation & non-secure-context fallback behavior
async function testFingerprintBehavior() {
  const payloadA = new Uint8Array(64 * 1024).fill(65);
  const payloadB = new Uint8Array(64 * 1024).fill(65);
  // Mutate a byte at index 1 (between 4096-stride fallback samples!)
  payloadB[1] = 66;

  const blobA = new Blob([payloadA], { type: 'application/octet-stream' });
  const blobB = new Blob([payloadB], { type: 'application/octet-stream' });

  const shaA = await computeBlobFingerprint(blobA);
  const shaB = await computeBlobFingerprint(blobB);

  // Test the exact fallback math in src/core/capture.ts:276-286 (used when crypto.subtle is undefined)
  function fallbackHash(bytes: Uint8Array): string {
    let hash = 2166136261;
    const step = Math.max(1, Math.floor(bytes.length / 4096));
    for (let i = 0; i < bytes.length; i += step) {
      hash ^= bytes[i];
      hash = Math.imul(hash, 16777619);
    }
    return `${bytes.length}-${(hash >>> 0).toString(16)}`;
  }

  const fbA = fallbackHash(payloadA);
  const fbB = fallbackHash(payloadB);

  return {
    subtleAvailableInNode: typeof crypto !== 'undefined' && Boolean(crypto.subtle),
    shaHexLength: shaA.length,
    shaBits: shaA.length * 4,
    fullSha256Bits: 256,
    shaTruncated: shaA.length < 64,
    shaDistinctOn1ByteDiff: shaA !== shaB,
    fallbackHashA: fbA,
    fallbackHashB: fbB,
    fallbackSilentCollisionOnDifferentFiles: fbA === fbB,
  };
}

// 4. Test URL capture edge cases (numeric Pinterest pin, private/local URLs, javascript: scheme)
function testUrlCaptureEdgeCases() {
  const cases = [
    'https://www.pinterest.com/pin/123456789012345678/',
    'https://es.pinterest.com/pin/9876543210/',
    'https://i.pinimg.com/736x/ab/cd/ef/abcdef123456.jpg',
    'https://are.na/editorial-typography',
    'javascript:alert(1)',
    'file:///C:/Users/owner/secret.png',
    'http://127.0.0.1:8080/private',
    'https://internal.corp/private-doc?token=secret',
  ];
  return cases.map((raw) => ({ raw, result: validateCaptureUrl(raw) }));
}

async function main() {
  const out = {
    experiment: 'exp-00-storage-faults',
    timestamp: new Date().toISOString(),
    nodeVersion: process.version,
    commitMutationFault: await testCommitMutationFaultSequence(),
    writeAmplification: testWriteAmplification(),
    blobFingerprint: await testFingerprintBehavior(),
    urlCaptureEdgeCases: testUrlCaptureEdgeCases(),
  };

  const outDir = path.resolve('docs/audit/experiments/results');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'exp-00-storage-faults.json');
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
