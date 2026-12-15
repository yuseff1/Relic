import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const report = name => JSON.parse(readFileSync(join(dir, name + '-report.json'), 'utf8'));
const flow = report('headless');
for (const key of ['ok','integrityOk','spatialFoldersVerified','scopedSearchVerified','resourceBudgetEvictionVerified','undoRedoVerified','revisionConflictDetected','idempotentReplayVerified']) {
  assert.equal(flow[key], true, key);
}
assert.equal(flow.descriptorSummary.privilegedOsExecutionAvailable, false);
const bench = report('bench');
const index = bench.spatialBenchmarks.find(r => r.count === 1_000_000).flatSpatialIndex;
const sql = bench.sqliteBenchmark10k;
assert.equal(sql.count, 10000);
assert.equal(sql.integrityOk, true);
assert.equal(sql.rowsWrittenPerSingleMove, 1);
assert.equal(sql.fts5HitCount, 50);
const assets = readdirSync('dist/assets').filter(f => f.endsWith('.js'));
assert(assets.length > 0);
for (const file of assets) assert(!readFileSync(join('dist/assets',file),'utf8').includes('node:sqlite'), file);
const html = readFileSync('dist/index.html','utf8');
const entry = html.match(/<script[^>]+src="\/assets\/([^"]+\.js)"/)?.[1];
assert(entry && assets.includes(entry), 'Missing production entry');
function budget(label, value, max) {
  console.log(label, value, 'limit', max);
  if (!Number.isFinite(value) || value <= 0 || value > max) process.exitCode = 1;
}
budget('Full index build ms', index.buildMs, 85);
budget('Viewport p95 ms', index.viewportQueryMs.p95, 0.05);
budget('Edit p95 ms', sql.singleItemPatchMs.p95, 4);
budget('Search p95 ms', sql.fts5SearchMs.p95, 12);
budget('Rtree p95 ms', sql.rtreeViewportQueryMs.p95, 12);
budget('Batch total ms', sql.groupCommit50PatchesMs.totalMs, 0.50);
budget('Batch amortized ms', sql.groupCommit50PatchesMs.effectivePerPatchMs, 0.50);

const folders = report('folders');
const active = folders.folders.find(r => r.n === 10000);
budget('Simulated folder read p95 ms', active.warm.p95, 16);
budget('Simulated folder enter p95 ms', active.warmEnter.p95, 16);
const extended = report('extended');
assert.equal(extended.count, 250000);
assert.equal(extended.edits, 10000);
assert.equal(extended.integrityOk, true);
budget('SQLite reopen median ms', extended.reopen.p50, 16);
budget('250k edit p95 ms', extended.singleItemPatchMs.p95, 4);
budget('250k FTS p95 ms', extended.fts5SearchMs.p95, 12);
budget('250k viewport p95 ms', extended.rtreeViewportQueryMs.p95, 12);

budget('Production entry bytes', readFileSync(join('dist/assets',entry)).length, 420000);
budget('250k edit p99 ms', extended.singleItemPatchMs.p99, 25);

const goals = [
  ['index build ms',index.buildMs,16],
  ['edit p95 ms',extended.singleItemPatchMs.p95,0.1],
  ['edit p99 ms',extended.singleItemPatchMs.p99,1],
  ['search p95 ms',extended.fts5SearchMs.p95,0.8],
  ['viewport p95 ms',extended.rtreeViewportQueryMs.p95,0.1],
  ['entry bytes',readFileSync(join('dist/assets',entry)).length,150000],
  ['folder enter (simulation) p95 ms',active.warmEnter.p95,16],
];
for (const [label, value, limit] of goals) console.log(value <= limit ? 'TARGET MET' : 'TARGET MISSED', label, value, limit);
