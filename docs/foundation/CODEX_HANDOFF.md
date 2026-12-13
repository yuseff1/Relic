# Relic · Codex Handoff & Local Verification Protocol (Windows + RTX 5060)

> **Purpose**: This document is the exact, reproducible engineering handoff for Codex to independently audit Relic's Spatial Folders foundation, run native Windows + RTX 5060 desktop shell spikes, and execute native Windows security/isolation verification before any desktop framework or Rust migration decision is locked in.

---

## 0. Repository Sync Prerequisite

Inside the AI Studio build container there is **no `.git` directory**, so files are saved in the workspace and exported to `https://github.com/yuseff1/Relic` via AI Studio's GitHub sync/export control.

Before starting on Windows, confirm your local clone is on the latest exported commit:

```powershell
git pull origin main
git status --short
npm ci
```

Confirm Node.js `>= 22.14` (required for `node:sqlite`):
```powershell
node -v
```

---

## 1. Epistemic Status Summary (What Is Verified vs. What Codex Must Prove)

| Layer | Status Today | What Codex Must Verify Locally on Windows + RTX 5060 |
| --- | --- | --- |
| Spatial Folders runtime + SQLite WAL v4 + IndexedDB v3 + Memory 3-way parity | `[VERIFIED]` in Linux CI/Node | Reproduce on Windows NTFS + NVMe; record `p50`/`p95` WAL commit latency |
| `ResourceGovernor` + `HumanFirstScheduler` + 43+ invariants | `[VERIFIED]` in Linux CI/Node | Reproduce full suite + headless SQLite v4 workflow on Windows |
| Minimal Liquid Glass UI + Spatial Folder navigation & persistence | `[VERIFIED]` in headless Chromium | Verify WebGL2 refraction + 120Hz presentation on RTX 5060 |
| Desktop shell choice (**Tauri 2 vs. Electron `WebContentsView` vs. Electron OSR `useSharedTexture`**) | `[PROPOSED]` — **NOT LOCKED** | Run Experiment Group B below; lock framework ONLY on measured evidence |
| Native Windows process/OS sandbox (**Win32 Job Objects + WSL2 / AppContainer**) | `[PROPOSED]` — script ready | Run Experiment Group C below before flipping `osIsolationVerified = true` |
| TypeScript vs. Rust runtime boundary | `[VERIFIED]` decision + triggers | Check telemetry against `MIG-01..MIG-04` in `docs/foundation/SPATIAL_FOLDERS_ARCHITECTURE.md` |

---

## 2. Single-Command Foundation + Security Kickoff

Run from the repository root in PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File tools/codex-spikes/run-all.ps1
```

This writes structured JSON evidence into `tools/codex-spikes/results/`:
- `hardware.json` (CPU, RAM, RTX 5060 driver/GPU, OS build, Node version)
- `headless-report.json` (end-to-end agent workflow over SQLite WAL v4 + Spatial Folders + resource eviction)
- `bench-report.json` (FlatSpatialIndex 1M build + SQLite WAL commit p50/p95 on NTFS NVMe)
- `security-report.json` (Win32 Job Object process-tree kill latency + quarantine probes)
- `workload.html` & `shell-result-template.json` (shared deterministic canvas benchmark for Experiment Group B)

---

## 3. Experiment Group A — Foundation & Performance Reproduction (Windows NTFS + NVMe)

| Exp ID | Command | Purpose | Expected Baseline (Linux Container) | Pass / Fail Acceptance Criterion |
| --- | --- | --- | --- | --- |
| **A1** | `node tools/check-relic.mjs` | Verify first-party icons, design tokens, skills, zero stock icon imports | `PASS` (exit 0) | **PASS**: exit code `0`, 0 errors |
| **A2** | `npm test` | Run all unit, security, SQLite WAL v4, Spatial Folder, ResourceGovernor, HumanFirstScheduler, and 43+ property invariant tests | 100% passing (0 failures) | **PASS**: 0 failed tests, 0 skipped tests |
| **A3** | `npm run headless` | End-to-end headless agent workflow with Spatial Folders, scoped search, resource eviction, and SQLite v4 restart | `"ok": true`, `"integrityOk": true`, `"spatialFoldersVerified": true`, `"scopedSearchVerified": true`, `"resourceBudgetEvictionVerified": true` | **PASS**: JSON `"ok": true` and exit code `0` |
| **A4** | `npm run bench` | Measure `FlatSpatialIndex` 1M-object build + SQLite WAL commit latency on Windows NTFS NVMe | Linux container: 1M build ~`35–60 ms`, SQLite group-commit `< 0.38 ms` p50 | **PASS**: 1M build `< 85 ms`; SQLite batch commit `< 0.50 ms` p50; single-item sync commit recorded honestly for NTFS comparison |
| **A5** | `npm run build` | Build production browser bundle and confirm zero Node-only leakage | Raw entry `< 420 kB`, gzip `< 130 kB`, `0` matches for `node:sqlite` in `dist/` | **PASS**: build exit `0` AND `0` matches of `node:sqlite` in `dist/assets/*.js` |

---

## 4. Experiment Group B — Desktop Shell Comparison Spikes (Do NOT Lock Framework Before Evidence)

Under Relic's **Spatial Folders + Bounded Active Workspace** model, the active folder runs at most `maxBrowserSurfaces: 2`, `maxLiveApps: 2`, `maxPlayingVideos: 1`, `maxLiveTerminals: 3` (all user-configurable). We no longer need 100 simultaneously live Chromium webviews—so **Tauri 2 (WebView2)**, **Electron standard (`WebContentsView`)**, and **Electron OSR (`useSharedTexture: true`)** are all credible contenders until tested on real Windows + RTX 5060.

### Shared Test Workload
Run `tools/codex-spikes/results/workload.html` (emitted by `run-all.ps1`) PLUS the live Relic Vite preview (`npm run dev` on `http://localhost:3000`) inside each candidate shell with **2 live web surfaces** (`https://example.com` and `https://developer.mozilla.org`) and **1 local HTML5 video** mounted simultaneously on the canvas.

### Candidate Spikes to Execute Locally

1. **Spike B1 — Tauri 2 + WebView2 (Multi-Webview / Child Webview)**
   - Initialize an isolated spike directory outside `src/` (e.g. `../relic-spike-tauri2`) pointing at `http://localhost:3000` and `workload.html`.
   - Mount 2 WebView2 child webviews positioned inside the window while rendering the floating Liquid Glass HUD over them.
   - **Critical probe (Airspace Test)**: Place the top-left Liquid Glass workspace popover and bottom-left Save popover so they **overlap** one of the live WebView2 surfaces. Attempt to click buttons inside the overlapping popover and inspect whether the WebView2 HWND clips/covers the Liquid Glass HUD!
   - Measure:
     - Idle RAM (working set across all WebView2 + Tauri processes) with empty root folder.
     - Active RAM with 2 live web surfaces + 1 playing video + 2,000 canvas cards.
     - 10-second rapid pan/zoom sweep (`await window.__runRelicBench(10000)`) p50/p95/p99 frame time on RTX 5060.
     - Folder-switch RAM reclamation % 5 seconds after closing the 2 child webviews (leaving the folder).
   - Save measurements to `tools/codex-spikes/results/shell-tauri2.json`.

2. **Spike B2 — Electron Standard (`WebContentsView`)**
   - Isolated spike directory (`../relic-spike-electron-std`) loading `http://localhost:3000` + 2 `WebContentsView` children.
   - Run the exact same Airspace Test (popover overlapping `WebContentsView`), 10s pan/zoom sweep, idle/active RAM, and folder-switch reclamation test.
   - Save measurements to `tools/codex-spikes/results/shell-electron-std.json`.

3. **Spike B3 — Electron OSR (`webPreferences: { offscreen: { useSharedTexture: true } }`)**
   - Isolated spike directory (`../relic-spike-electron-osr`) rendering the 2 live browser surfaces via D3D11/DXGI shared textures composited directly into the Relic canvas/WebGL2 layer so Liquid Glass HUD overlays sit cleanly above live web surfaces with **zero HWND airspace defects**.
   - Run the exact same 10s pan/zoom sweep, input forwarding latency check (typing + scrolling inside the OSR surface), idle/active RAM, and folder-switch reclamation test.
   - Save measurements to `tools/codex-spikes/results/shell-electron-osr.json`.

4. **Evaluate All Results Automatically**:
   ```powershell
   node tools/codex-spikes/desktop-benchmark.mjs --evaluate tools/codex-spikes/results
   ```

### Desktop Framework Lock-In Decision Matrix

| Criterion | Hard Pass Gate | Stretch Target (RTX 5060) |
| --- | --- | --- |
| Idle RAM (empty root folder) | `<= 400 MB` | `<= 250 MB` |
| Active RAM (2 live webviews + 1 video + 2,000 cards) | `<= 2,048 MB` | `<= 1,200 MB` |
| Rapid pan/zoom p95 frame time | `<= 16.6 ms` (60 FPS) | `<= 8.3 ms` (120 FPS) |
| Airspace / Liquid Glass HUD overlap over live web surface | **ZERO clipping**, clicks hit HUD cleanly | Smooth glass refraction over live web surface |
| Liquid Glass WebGL2 shader parity | Identical to Chrome preview | 0 console/shader warnings |
| Folder-switch RAM reclamation (destroy 2 inactive webviews) | `>= 40%` of webview delta reclaimed within 5s | `>= 70%` reclaimed |

**Lock-in Rule**:
- **Choose Tauri 2 (WebView2)** IF AND ONLY IF Spike B1 passes all 6 hard gates (including zero HUD airspace clipping via either WebView2 CompositionController / surface-pause-on-popover fallback that does not degrade UX).
- **Choose Electron OSR (`useSharedTexture: true`)** IF Tauri 2 fails the HWND airspace gate and Spike B3 passes all 6 hard gates with crisp text/input forwarding.
- **Investigate CEF + custom WGPU/Skia compositor** ONLY IF both Tauri 2 and Electron OSR fail hard RAM or frame-pacing gates on RTX 5060.

---

## 5. Experiment Group C — Native Windows Security & Isolation Verification

All checks are automated by `tools/codex-spikes/security-verify.ps1` (also invoked by `run-all.ps1`):

| Exp ID | Mechanism Tested | Pass / Fail Acceptance Criterion |
| --- | --- | --- |
| **C1** | **Win32 Job Object Process-Tree Kill** (`CreateJobObjectW` + `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` + `TerminateJobObject`) against a 4-process Node parent + 3 grandchild tree | **PASS**: `elapsedMs < 250` AND `survivingPids.length === 0` |
| **C2** | **Host Isolation Boundary Audit** (WSL2 micro-VM status + Windows ACL / Low-Integrity boundary check) | **PASS**: Verify WSL2 micro-VM is active (`wsl --status` exit 0) OR AppContainer profile created; verify an isolated test process CANNOT read a canary file at `$env:USERPROFILE\.ssh\relic-canary.txt` and CANNOT reach a local test TCP server on `127.0.0.1` |
| **C3** | **Deferred-Execution Quarantine** (`tools/codex-spikes/security-probe.mjs --quarantine-check`) | **PASS**: Writes to `.git/hooks/*`, `.vscode/tasks.json`, `package.json` lifecycle scripts (`postinstall`/`prepare`), and `../../` path escapes all blocked (`"ok": true`); safe `src/app.ts` write allowed |

> **Security Gate**: Keep `osIsolationVerified: false` in `PermissionBroker` (keeping `exec.shell` hard-denied) until C1, C2, and C3 ALL pass with recorded JSON evidence from Windows.

---

## 6. TypeScript + `node:sqlite` vs. Rust Decision Check

Full rationale is documented in `docs/foundation/SPATIAL_FOLDERS_ARCHITECTURE.md` (§5). While running Experiments A–C, verify whether any of the 4 migration triggers fire:
- `MIG-01`: Active-folder SQLite WAL commit `p95 > 4 ms` on NVMe across 10k realistic edits.
- `MIG-02`: Spatial query or FTS5 search `p95 > 12 ms` at 250k library objects.
- `MIG-03`: Runtime idle memory exceeds `180 MB` RSS or GC pauses exceed `8 ms` during rapid pan/zoom.
- `MIG-04`: Direct native OS handle ownership (DXGI shared textures, Win32 Job Objects, ConPTY) requires a compiled native sidecar/host layer—in which case isolate ONLY the OS host shim in Rust/N-API while keeping the TypeScript runtime & shared schemas as the single source of truth.

---

## 7. What Codex Should Return

After running the suite on Windows + RTX 5060, commit or return:
1. `tools/codex-spikes/results/hardware.json`
2. `tools/codex-spikes/results/headless-report.json`
3. `tools/codex-spikes/results/bench-report.json`
4. `tools/codex-spikes/results/security-report.json`
5. `tools/codex-spikes/results/shell-tauri2.json`, `shell-electron-std.json`, `shell-electron-osr.json`
6. Output of `node tools/codex-spikes/desktop-benchmark.mjs --evaluate tools/codex-spikes/results` and the resulting desktop shell recommendation.
