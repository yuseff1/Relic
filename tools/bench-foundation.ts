import { mkdtempSync, rmSync } from 'node:fs';
import { cpus, platform, release, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { SpatialIndex } from '../src/core/spatialIndex';
import { FlatSpatialIndex } from '../src/runtime/spatialSoa';
import { SqliteRuntimeStorage } from '../src/runtime/sqliteStorage';
import type { ReferenceItem, SpatialObject } from '../src/runtime/types';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return Number(sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))].toFixed(3));
}

function summarize(samples: number[]): { p50: number; p95: number; p99: number; max: number } {
  const sorted = [...samples].sort((a, b) => a - b);
  return { p50: percentile(sorted, 50), p95: percentile(sorted, 95), p99: percentile(sorted, 99), max: Number(sorted[sorted.length - 1].toFixed(3)) };
}

function makeRng(seedStart: number): () => number {
  let seed = seedStart >>> 0;
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0xffffffff; };
}

function makeRef(i: number, x: number, y: number, w: number, h: number): ReferenceItem {
  return {
    id: `ref-${i}`, workspaceId: 'bench-ws', kind: 'image', title: `Reference ${i}`, note: '', tags: [],
    x, y, width: w, height: h, naturalWidth: w, naturalHeight: h, zIndex: i,
    provenance: { capturedAt: 1_700_000_000_000, archiveStatus: 'archived-local' },
    createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000,
  };
}

function makeSpatialObject(i: number, x: number, y: number, w: number, h: number): SpatialObject {
  return {
    id: `obj-${i}`, workspaceId: 'library-default', kind: 'reference',
    title: i % 100 === 0 ? `Bauhaus Grid Specimen ${i}` : `Visual Reference ${i}`,
    note: i % 50 === 0 ? 'Swiss monochrome typography layout study' : 'Spatial archive reference',
    tags: i % 100 === 0 ? ['bauhaus', 'grid', 'monochrome'] : ['archive'],
    bounds: { x, y, width: w, height: h }, naturalWidth: w, naturalHeight: h, zIndex: i,
    visualState: 'dormant', executionState: 'idle',
    provenance: { domain: 'relic.local', capturedAt: 1_700_000_000_000, archiveStatus: 'archived-local' },
    payload: { kind: 'reference', legacyKind: 'image' }, revision: 1,
    createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000,
  };
}

function measure32MbFloat64FloorMs(): { rawAllocAndCopyMs: number; rawFill1MBoxesMs: number } {
  const src = new Float64Array(4_000_000);
  src[0] = 1; src[3_999_999] = 2;
  const t0 = performance.now();
  const dst = new Float64Array(4_000_000);
  dst.set(src);
  const rawAllocAndCopyMs = Number((performance.now() - t0).toFixed(2));

  const rng = makeRng(202604 + 1_000_000);
  const t1 = performance.now();
  const fill = new Float64Array(4_000_000);
  for (let i = 0; i < 1_000_000; i++) {
    const x = rng() * 450_000, y = rng() * 450_000, w = 180 + rng() * 240, h = 140 + rng() * 220;
    const o = i << 2;
    fill[o] = x; fill[o + 1] = y; fill[o + 2] = x + w; fill[o + 3] = y + h;
  }
  const rawFill1MBoxesMs = Number((performance.now() - t1).toFixed(2));
  return { rawAllocAndCopyMs, rawFill1MBoxesMs };
}

async function runSpatialScaleBenchmark(count: number, compareObjectTree: boolean) {
  const rng = makeRng(202604 + count);
  const span = Math.sqrt(count) * 450;

  const memBeforeFlat = process.memoryUsage().rss;
  const flatBuildStart = performance.now();
  const flat = new FlatSpatialIndex(count, 16);
  for (let i = 0; i < count; i++) {
    const x = rng() * span, y = rng() * span, w = 180 + rng() * 240, h = 140 + rng() * 220;
    flat.add(x, y, x + w, y + h);
  }
  const tFinish0 = performance.now();
  flat.finish();
  const pureFinishMs = Number((performance.now() - tFinish0).toFixed(2));
  const flatBuildMs = Number((performance.now() - flatBuildStart).toFixed(2));
  const flatRssDeltaMb = Number(((process.memoryUsage().rss - memBeforeFlat) / (1024 * 1024)).toFixed(2));

  const queryRng = makeRng(9991 + count);
  const flatSamples: number[] = [];
  let flatTotalHits = 0;
  for (let q = 0; q < 200; q++) {
    const vx = queryRng() * (span - 1920), vy = queryRng() * (span - 1080);
    const t0 = performance.now();
    const hits = flat.search(vx, vy, vx + 1920, vy + 1080);
    flatSamples.push(performance.now() - t0);
    flatTotalHits += hits.length;
  }

  let objectTreeResult: Record<string, unknown> | null = null;
  if (compareObjectTree) {
    const rng2 = makeRng(202604 + count);
    const items: ReferenceItem[] = new Array(count);
    for (let i = 0; i < count; i++) {
      const x = rng2() * span, y = rng2() * span, w = 180 + rng2() * 240, h = 140 + rng2() * 220;
      items[i] = makeRef(i, x, y, w, h);
    }
    const idx = new SpatialIndex();
    const tBuild0 = performance.now();
    idx.rebuild(items);
    const objBuildMs = Number((performance.now() - tBuild0).toFixed(2));

    const qRng2 = makeRng(9991 + count);
    const objSamples: number[] = [];
    for (let q = 0; q < 200; q++) {
      const vx = qRng2() * (span - 1920), vy = qRng2() * (span - 1080);
      const t0 = performance.now();
      idx.queryViewport(vx, vy, vx + 1920, vy + 1080);
      objSamples.push(performance.now() - t0);
    }

    const incSamples: number[] = [];
    for (let m = 0; m < 100; m++) {
      const target = items[m * Math.max(1, Math.floor(count / 100))];
      const moved = { ...target, x: target.x + 15, y: target.y + 15 };
      const t0 = performance.now();
      idx.upsert(moved);
      incSamples.push(performance.now() - t0);
    }
    objectTreeResult = { buildMs: objBuildMs, viewportQueryMs: summarize(objSamples), incrementalMoveMs: summarize(incSamples) };
  }

  return {
    count,
    flatSpatialIndex: {
      buildMs: flatBuildMs,
      pureFinishMs,
      typedArrayMb: Number((flat.byteLength / (1024 * 1024)).toFixed(2)),
      rssDeltaMb: flatRssDeltaMb,
      avgHitsPerViewport: Number((flatTotalHits / 200).toFixed(1)),
      viewportQueryMs: summarize(flatSamples),
    },
    objectSpatialIndex: objectTreeResult,
  };
}

async function runSqliteBenchmark(count: number, extended = false) {
  const dir = mkdtempSync(join(tmpdir(), 'relic-bench-sql-'));
  const dbPath = join(dir, 'bench.sqlite');
  const storage = new SqliteRuntimeStorage({ dbPath });

  try {
    await storage.init();
    const rng = makeRng(7777 + count);
    const span = Math.sqrt(count) * 450;
    const objects: SpatialObject[] = new Array(count);
    for (let i = 0; i < count; i++) objects[i] = makeSpatialObject(i, rng() * span, rng() * span, 280, 200);

    const tBulk0 = performance.now();
    await storage.commitPatch({ workspaceId: 'library-default', upsert: objects, deleteIds: [] });
    const bulkInsertMs = Number((performance.now() - tBulk0).toFixed(2));
    storage.checkpoint();

    const diagBeforePatch = storage.getDiagnostics();
    storage.totalObjectRowsWritten = 0;
    const patchSamples: number[] = [];
    const edits = extended ? 10000 : 50;
    for (let i = 0; i < edits; i++) {
      const target = { ...objects[i], bounds: { ...objects[i].bounds, x: objects[i].bounds.x + 25 } };
      if (extended) {
        target.revision++;
        target.updatedAt = Date.now();
        if (i % 2) target.note = 'Selected studio reference ' + i;
      }
      const t0 = performance.now();
      await storage.commitPatch({ workspaceId: 'library-default', upsert: [target], deleteIds: [] });
      patchSamples.push(performance.now() - t0);
    }
    const rowsPerPatch = storage.totalObjectRowsWritten / edits;
    const writeAmpReduction = Number((count / rowsPerPatch).toFixed(0));

    // Durable WAL group-commit (50 sequential patches inside 1 atomic WAL transaction)
    const batchPatches = Array.from({ length: 50 }, (_, i) => ({
      workspaceId: 'library-default',
      upsert: [{ ...objects[50 + i], bounds: { ...objects[50 + i].bounds, x: objects[50 + i].bounds.x + 25 } }],
      deleteIds: [] as string[],
    }));
    const tBatch0 = performance.now();
    await storage.commitPatchBatch(batchPatches);
    const batchTotalMs = Number((performance.now() - tBatch0).toFixed(3));
    const batchPerPatchMs = Number((batchTotalMs / 50).toFixed(3));

    const qRng = makeRng(8888 + count);
    const rtreeSamples: number[] = [];
    for (let q = 0; q < 100; q++) {
      const vx = qRng() * (span - 1920), vy = qRng() * (span - 1080);
      const t0 = performance.now();
      await storage.queryViewport('library-default', { x: vx, y: vy, width: 1920, height: 1080 });
      rtreeSamples.push(performance.now() - t0);
    }

    const ftsSamples: number[] = [];
    let ftsHits = 0;
    for (let q = 0; q < 50; q++) {
      const t0 = performance.now();
      const hits = await storage.searchObjects('library-default', 'Bauhaus monochrome', 50);
      ftsSamples.push(performance.now() - t0);
      ftsHits = hits.length;
    }

    const integrity = await storage.checkIntegrity();
    const diagAfter = storage.getDiagnostics();
    const reopen: number[] = [];
    if (extended) {
      for (let i = 0; i < 7; i++) {
        await storage.close();
        const t = performance.now();
        await storage.init();
        reopen.push(performance.now() - t);
      }
    }

    return {
      count,
      journalMode: diagBeforePatch.journalMode,
      bulkInsertMs,
      dbSizeMb: Number((diagBeforePatch.dbBytes / (1024 * 1024)).toFixed(2)),
      ...(extended ? { reopen: summarize(reopen), edits } : {}),
      [extended ? 'walSizeKbAfter10050Patches' : 'walSizeKbAfter50Patches']: Number((diagAfter.walBytes / 1024).toFixed(1)),
      singleItemPatchMs: summarize(patchSamples),
      groupCommit50PatchesMs: { totalMs: batchTotalMs, effectivePerPatchMs: batchPerPatchMs },
      rowsWrittenPerSingleMove: rowsPerPatch,
      writeAmplificationReductionVsFullRewrite: `${writeAmpReduction}x`,
      rtreeViewportQueryMs: summarize(rtreeSamples),
      fts5SearchMs: summarize(ftsSamples),
      fts5HitCount: ftsHits,
      integrityOk: integrity.ok,
    };
  } finally {
    await storage.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const environment = {
    os: `${platform()} ${release()}`,
    cpuCount: cpus().length,
    cpuModel: cpus()[0]?.model ?? 'unknown',
    totalRamMb: Math.round(totalmem() / (1024 * 1024)),
    nodeVersion: process.version,
  };
  if (process.argv.includes('--extended')) {
    console.log(JSON.stringify(await runSqliteBenchmark(250_000, true), null, 2));
    return;
  }
  const hardwareFloor1M = measure32MbFloat64FloorMs();
  const spatial10k = await runSpatialScaleBenchmark(10_000, true);
  const spatial100k = await runSpatialScaleBenchmark(100_000, true);
  const spatial1M = await runSpatialScaleBenchmark(1_000_000, false);
  const sqlite10k = await runSqliteBenchmark(10_000);
  console.log(JSON.stringify({ environment, hardwareFloor1M, spatialBenchmarks: [spatial10k, spatial100k, spatial1M], sqliteBenchmark10k: sqlite10k }, null, 2));
}

void main();
