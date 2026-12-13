# Relic Foundation · Progress Log

## Environment Baseline (Measured)
- **Host**: `Linux 4.19.0-gvisor x86_64`, 4 CPU cores, 4,096 MB RAM.
- **Runtime**: Node `v22.23.5`, npm `10.9.9`, tsx `v4.23.15`, built-in `node:sqlite` (**SQLite 3.54.1** with `ENABLE_FTS5`, `ENABLE_RTREE`, `ENABLE_DBSTAT_VTAB`, WAL).
- **Browser Automation**: `playwright-cli 0.1.22` (headless Chromium).
- **Unavailable in Container**: `rustc`, `cargo`, Windows WebView2, NVIDIA RTX 5060 GPU, `.git` directory.

## Milestone Status

| Milestone | Status | Evidence |
| --- | --- | --- |
| 1. Codebase Audit & Primary Research (Domains A–G + License Audit) | **Verified** | `docs/foundation/RESEARCH.md` (including WebView2 HWND airspace counter-evidence & Rare UI / Aceternity license findings). |
| 2. Durable Engineering Memory (`docs/foundation/*`) | **Verified** | 16 structured docs + `acceptance-criteria.json`; `docs/audit/` preserved untouched. |
| 3. Foundation Runtime (`src/runtime/*`) + Real SQLite WAL Adapter | **Verified** | `types.ts`, `permissions.ts`, `storagePort.ts`, `sqliteStorage.ts`, `indexedDbBridge.ts`, `migration.ts`, `spatialSoa.ts`, `engine.ts` (`O(changed)` delta history). |
| 4. UI Wiring (`useLibrarySession.ts`) & Headless Agent CLI (`tools/relic-headless.ts`) | **Verified** | Both UI and headless CLI execute through identical `RelicRuntime.dispatch()`; `npm run headless` passes (`"ok": true`). |
| 5. Verification Suite & 10k/100k/1M Benchmarks | **Verified** | `npm test` (`47/47` pass), `node tools/check-relic.mjs` pass, `npm run bench` measured (`1M` boxes in `36.62 MB`, `0.006 ms` p95; SQLite WAL `10,000x` write-amp reduction, `0.417 ms` R*Tree p50, `0.586 ms` FTS5 p50). |
| 6. Live Browser UI Verification & Review Passes | **Verified** | `playwright-cli` verified empty state, Note save + reload persistence (`data-item-count="1"`), Demo Studio (`/?demo=1`), 4-corner Liquid Glass HUD, `0` console errors; `index-*.js` = `384.16 kB` raw / `117.65 kB` gzip (`0` `node:sqlite` leakage). |
| 7. Spatial Folders, Resource Budgets & Human-First Scheduler | **Verified** | `docs/foundation/SPATIAL_FOLDERS_ARCHITECTURE.md`, `src/runtime/resourceGovernor.ts`, SQLite WAL v4 (`0.254 ms` p50 patch / `0.319 ms` p50 R*Tree), IndexedDB v3, `61/61` tests (`43/43` invariants + 3-way parity + v3→v4 migration), live Chromium verified (`0` errors). |
| 8. Windows Desktop Shell & Security Spikes (Codex Handoff) | **Ready for Windows RTX 5060** | `docs/foundation/CODEX_HANDOFF.md`, `tools/codex-spikes/run-all.ps1`, `desktop-benchmark.mjs`, `security-verify.ps1`, `security-probe.mjs`. |

## Defects Caught & Fixed During Review & Benchmarking (Same-Model Independent Passes)
1. **SQLite R*Tree Query Planner Bottleneck (Database Pass)**: Initial `INNER JOIN` scanned `idx_objects_workspace_z` first (`16.34 ms` p50 at 10k rows). Switching to `CROSS JOIN` from `spatial_rtree` first dropped viewport query latency **39x** to **`0.417 ms` p50 / `0.650 ms` p95**.
2. **Pre-Aborted Job Race in `pumpJobs()` (Reliability Pass)**: Synchronous `emergencyStop()` right after `enqueueBackgroundJob()` aborted the `AbortController` before the microtask started `next.run()`. Fixed by guarding `if (next.controller.signal.aborted) return;` inside the microtask before invoking `next.run()`.
3. **Full-Workspace Undo Snapshot Overhead (Systems Architect Pass)**: Upgraded `RelicRuntime` history from full-workspace snapshots to **`O(changed)` delta patches** (`inverse` / `forward`), eliminating full-workspace `listObjects()` scans on `object.create`, `object.move`, `object.update`, and `object.delete`.
4. **`deleteIds` Property Reference Typo (Compile/E2E Pass)**: Caught and fixed 3 `deletedIds` typos in `engine.ts` (`object.replaceAll`, `history.undo`, `history.redo`) and added missing `'workspace.delete'` scope to `CapabilityScope`.
