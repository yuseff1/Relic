/**
 * Isolated Audit Experiment 01: Scaling Benchmarks (100 / 10,000 / 100,000 items + 1M analytical model)
 * Benchmarks Relic's actual SpatialIndex, runLocalSearch, computeTidyArrangement,
 * findOpenPlacement, cloneReferences, and exact Float32 cosine similarity search.
 *
 * Run: npx tsx docs/audit/experiments/exp-01-scaling-bench.ts
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { SpatialIndex } from '../../../src/core/spatialIndex';
import { runLocalSearch } from '../../../src/core/search';
import { computeTidyArrangement } from '../../../src/core/capture';
import { findOpenPlacement } from '../../../src/core/camera';
import { cloneReferences } from '../../../src/core/history';
import type { ReferenceItem, ReferenceKind } from '../../../src/types/relic';

function seededRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const KINDS: ReferenceKind[] = ['image', 'video', 'website', 'article', 'typography', 'note'];
const TAG_POOL = [
  'swiss',
  'poster',
  'architecture',
  'light',
  'concrete',
  'editorial',
  'motion',
  'grid',
  'typography',
  'monochrome',
  'packaging',
  'industrial',
  'film',
  'color',
  'layout',
  'minimal',
];

function generateDataset(n: number): ReferenceItem[] {
  const rand = seededRng(20261212 + n);
  const cols = Math.ceil(Math.sqrt(n));
  const items: ReferenceItem[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const kind = KINDS[i % KINDS.length];
    const t1 = TAG_POOL[Math.floor(rand() * TAG_POOL.length)];
    const t2 = TAG_POOL[Math.floor(rand() * TAG_POOL.length)];
    items[i] = {
      id: `item-${i}`,
      workspaceId: 'bench-ws',
      kind,
      title: `${t1} study ${i} ${i % 97 === 0 ? 'bauhaus vermilion' : 'archive'}`,
      subtitle: `${kind} specimen`,
      note: `Observation ${i} about ${t1} and ${t2} pacing and contrast.`,
      tags: t1 === t2 ? [t1] : [t1, t2],
      x: col * 320 + Math.round((rand() - 0.5) * 40),
      y: row * 380 + Math.round((rand() - 0.5) * 40),
      width: 240 + Math.round(rand() * 140),
      height: 200 + Math.round(rand() * 160),
      naturalWidth: 1200,
      naturalHeight: 900,
      zIndex: i + 1,
      provenance: {
        domain: i % 3 === 0 ? 'are.na' : i % 3 === 1 ? 'structura.studio' : 'fontsinuse.com',
        capturedAt: 1735689600000 + i * 1000,
        archiveStatus: i % 4 === 0 ? 'canonical-link' : 'archived-local',
      },
      createdAt: 1735689600000 + i * 1000,
      updatedAt: 1735689600000 + i * 1000,
    };
  }
  return items;
}

function stats(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  const p = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
  return {
    coldMs: Number(samples[0].toFixed(3)),
    medianMs: Number(p(0.5).toFixed(3)),
    p95Ms: Number(p(0.95).toFixed(3)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(3)),
  };
}

function bench(fn: () => void, runs: number) {
  const samples: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    samples.push(performance.now() - t0);
  }
  return stats(samples);
}

// Exact Float32 cosine similarity scan over normalized vectors (Phase 01 comparison vs HNSW)
function benchExactVectorScan(n: number, dim: number, runs: number) {
  const rand = seededRng(99 + n + dim);
  const matrix = new Float32Array(n * dim);
  for (let i = 0; i < n; i++) {
    let norm = 0;
    const base = i * dim;
    for (let d = 0; d < dim; d++) {
      const v = rand() - 0.5;
      matrix[base + d] = v;
      norm += v * v;
    }
    const inv = 1 / Math.sqrt(norm || 1);
    for (let d = 0; d < dim; d++) matrix[base + d] *= inv;
  }
  const query = new Float32Array(dim);
  for (let d = 0; d < dim; d++) query[d] = rand() - 0.5;

  const topK = 20;
  let checksum = 0;
  const timing = bench(() => {
    const topScores = new Float32Array(topK).fill(-Infinity);
    const topIdx = new Int32Array(topK).fill(-1);
    let minSlot = 0;
    let minVal = -Infinity;

    for (let i = 0; i < n; i++) {
      const base = i * dim;
      let dot = 0;
      for (let d = 0; d < dim; d++) {
        dot += matrix[base + d] * query[d];
      }
      if (dot > minVal) {
        topScores[minSlot] = dot;
        topIdx[minSlot] = i;
        minVal = topScores[0];
        minSlot = 0;
        for (let k = 1; k < topK; k++) {
          if (topScores[k] < minVal) {
            minVal = topScores[k];
            minSlot = k;
          }
        }
      }
    }
    checksum += topIdx[0];
  }, runs);

  return {
    n,
    dim,
    memoryMB: Number(((matrix.byteLength) / (1024 * 1024)).toFixed(2)),
    ...timing,
    checksum,
  };
}

function runScalePoint(n: number) {
  const memBefore = process.memoryUsage().heapUsed;
  const items = generateDataset(n);
  const memAfterGen = process.memoryUsage().heapUsed;

  const index = new SpatialIndex(512);
  const rebuildTiming = bench(() => index.rebuild(items), n <= 10_000 ? 7 : 3);
  const memAfterIndex = process.memoryUsage().heapUsed;

  // Typical viewport at 100% zoom (~1440x900 world units -> ~12-20 visible items)
  let visibleAt100 = 0;
  const viewport100 = bench(() => {
    const res = index.queryViewport(200, 200, 1640, 1100);
    visibleAt100 = res.length;
  }, 40);

  // Zoomed far out (0.04x zoom on 1440x900 -> 36,000 x 22,500 world units!)
  let visibleAtMinZoom = 0;
  const viewportZoomedOut = bench(() => {
    const res = index.queryViewport(-2000, -2000, 34000, 20500);
    visibleAtMinZoom = res.length;
  }, n <= 10_000 ? 15 : 5);

  // CanvasEngine.ts:698-709 per-frame O(N) alpha loop simulation
  const alphaMap = new Map<string, number>();
  for (const it of items) alphaMap.set(it.id, 1);
  const matched = new Set<string>(items.slice(0, 50).map((it) => it.id));
  const perFrameAlphaLoop = bench(() => {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const targetA = matched.has(it.id) ? 1 : 0.14;
      const cur = alphaMap.get(it.id) ?? 1;
      if (Math.abs(targetA - cur) > 0.005) {
        alphaMap.set(it.id, cur + (targetA - cur) * 0.2);
      }
    }
  }, 20);

  // Local search benchmarks: empty query (still runs in App.tsx:444!), selective query, broad query
  const searchEmpty = bench(() => {
    runLocalSearch(items, '');
  }, n <= 10_000 ? 25 : 7);

  let selectiveHits = 0;
  const searchSelective = bench(() => {
    selectiveHits = runLocalSearch(items, 'bauhaus #swiss kind:image').ranked.length;
  }, n <= 10_000 ? 25 : 7);

  let broadHits = 0;
  const searchBroad = bench(() => {
    broadHits = runLocalSearch(items, 'archive').ranked.length;
  }, n <= 10_000 ? 15 : 5);

  // findOpenPlacement worst-case (near occupied center)
  const placementTiming = bench(() => {
    findOpenPlacement(items, 280, 320, 600, 600);
  }, n <= 10_000 ? 15 : 3);

  // cloneReferences (used twice per history entry!)
  const cloneTiming = bench(() => {
    cloneReferences(items);
  }, n <= 10_000 ? 11 : 3);

  // computeTidyArrangement (run on full set at 100/10k, and on 200-item selection at 100k)
  const tidyTarget = n <= 10_000 ? items : items.slice(0, 200);
  const tidyTiming = bench(() => {
    computeTidyArrangement(tidyTarget, 32);
  }, n <= 10_000 ? 7 : 11);

  return {
    n,
    heapDatasetMB: Number(((memAfterGen - memBefore) / (1024 * 1024)).toFixed(2)),
    heapSpatialIndexMB: Number(((memAfterIndex - memAfterGen) / (1024 * 1024)).toFixed(2)),
    spatialRebuild: rebuildTiming,
    viewport100: { ...viewport100, visibleCount: visibleAt100 },
    viewportMinZoom004: { ...viewportZoomedOut, visibleCount: visibleAtMinZoom },
    canvasTickAlphaLoop_ON: perFrameAlphaLoop,
    searchEmptyQuery_ON: searchEmpty,
    searchSelective: { ...searchSelective, hits: selectiveHits },
    searchBroad: { ...searchBroad, hits: broadHits },
    findOpenPlacement,
    placementTiming,
    cloneReferences: cloneTiming,
    tidyArrangement: { subsetN: tidyTarget.length, ...tidyTiming },
  };
}

function main() {
  const scale100 = runScalePoint(100);
  const scale10k = runScalePoint(10_000);
  const scale100k = runScalePoint(100_000);

  // Vector scan benchmarks (384-d and 512-d)
  const vectorBench = [
    benchExactVectorScan(10_000, 384, 20),
    benchExactVectorScan(10_000, 512, 20),
    benchExactVectorScan(100_000, 384, 7),
    benchExactVectorScan(100_000, 512, 7),
  ];

  // Analytical 1,000,000-item projection derived linearly from 100k measurements
  const linear1M = {
    basis: 'Analytical 10x linear extrapolation from measured 100,000-item benchmarks (lower bound; ignores GC pauses and V8 heap ceiling)',
    estimatedDatasetHeapMB: Number((scale100k.heapDatasetMB * 10).toFixed(0)),
    estimatedSpatialIndexHeapMB: Number((scale100k.heapSpatialIndexMB * 10).toFixed(0)),
    estimatedSpatialRebuildMs: Number((scale100k.spatialRebuild.medianMs * 10).toFixed(1)),
    estimatedLinearSearchBroadMs: Number((scale100k.searchBroad.medianMs * 10).toFixed(1)),
    estimatedCanvasAlphaLoopMs: Number((scale100k.canvasTickAlphaLoop_ON.medianMs * 10).toFixed(1)),
    estimatedExactVector512dScanMs: Number((vectorBench[3].medianMs * 10).toFixed(1)),
    estimatedExactVector512dRamMB: Number((vectorBench[3].memoryMB * 10).toFixed(0)),
    verdict:
      'In-memory JS object array + SpatialIndex + full-array history cloning CANNOT fit in a browser tab at 1M items (would exceed V8 ~2-4 GB practical tab heap). Requires SQLite/OPFS paged storage, R-tree/tile pyramids, and off-main-thread query paging.',
  };

  const result = {
    experiment: 'exp-01-scaling-bench',
    timestamp: new Date().toISOString(),
    hardware: {
      platform: process.platform,
      arch: process.arch,
      nodeVersion: process.version,
      cpuModel: os.cpus()[0]?.model ?? 'unknown',
      cpuCores: os.cpus().length,
      totalMemGB: Number((os.totalmem() / (1024 ** 3)).toFixed(2)),
    },
    scales: [
      { ...scale100, findOpenPlacement: undefined },
      { ...scale10k, findOpenPlacement: undefined },
      { ...scale100k, findOpenPlacement: undefined },
    ],
    exactVectorSearch: vectorBench,
    analytical1MProjection: linear1M,
  };

  const outDir = path.resolve('docs/audit/experiments/results');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'exp-01-scaling-bench.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}

main();
