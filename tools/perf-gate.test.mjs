import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('desktop gate rejects missing shells, placeholders, and non-boolean pass claims', t => {
  const dir = mkdtempSync(join(tmpdir(), 'relic-shell-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = () => spawnSync(process.execPath, ['tools/codex-spikes/desktop-benchmark.mjs','--evaluate', dir],
    { env: { ...process.env, RELIC_RESULTS: dir }}).status;
  const sample = { idleRamMB: 200, activeBudgetRamMB: 900, panZoomP95FrameMs: 12, panZoomP99FrameMs: 14,
    gpu: 'test', windowsBuild: 'fixture', airspaceHudOverlapOk: true, liquidGlassWebgl2ParityOk: true, folderSwitchRamReclaimPct: 60 };
  const write = (framework, patch = {}) => writeFileSync(join(dir,'shell-' + framework + '.json'), JSON.stringify({ framework, ...sample, ...patch }));
  assert.equal(run(), 2);
  for (const kind of ['tauri2-webview2','electron-standard','electron-osr']) write(kind);
  assert.equal(run(), 0);
  for (const patch of [{idleRamMB: 0}, {activeBudgetRamMB: null}, {airspaceHudOverlapOk:'false'}, {panZoomP95FrameMs: 42}]) {
    write('electron-osr', patch);
    assert.equal(run(), 1);
  }
});

test('performance gate detects a regression and absent data independently', t => {
  const dir = mkdtempSync(join(tmpdir(), 'relic-perf-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const write = (name, data) => writeFileSync(join(dir,name+'-report.json'), JSON.stringify(data));
  write('headless', {ok:true,integrityOk:true,spatialFoldersVerified:true,scopedSearchVerified:true,
    resourceBudgetEvictionVerified:true,undoRedoVerified:true,revisionConflictDetected:true,
    idempotentReplayVerified:true,descriptorSummary:{privilegedOsExecutionAvailable:false}});
  const sql = {count:10000,integrityOk:true,rowsWrittenPerSingleMove:1,fts5HitCount:50,
    singleItemPatchMs:{p95:1,p99:2},rtreeViewportQueryMs:{p95:1},fts5SearchMs:{p95:1},
    groupCommit50PatchesMs:{totalMs:0.4,effectivePerPatchMs:0.008}};
  write('extended', {...sql,count:250000,edits:10000,reopen:{p50:4}});
  write('folders', {folders:[{n:10000,warm:{p95:2},warmEnter:{p95:4}}]});
  for (const [buildMs, expected] of [[40,0],[150,1],[undefined,1]]) {
    write('bench',{sqliteBenchmark10k:sql,spatialBenchmarks:[{count:1000000,flatSpatialIndex:{buildMs,viewportQueryMs:{p95:0.003}}}]});
    const result = spawnSync(process.execPath,['tools/perf-gate.mjs',dir],{encoding:'utf8'});
    assert.equal(result.status, expected, result.stdout + result.stderr);
  }
});
