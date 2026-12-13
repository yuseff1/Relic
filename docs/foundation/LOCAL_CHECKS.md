# Relic Foundation · Local Windows + RTX 5060 Verification Packet

The Linux gVisor development container has no `rustc`/`cargo`, no Windows WebView2 runtime, and no NVIDIA RTX 5060 GPU. Everything that **can** be built, tested, and benchmarked here has been executed directly; this file batches the exact native checks to run on your Windows workstation (optionally assisted by Codex locally).

## Packet 1 · Verify Foundation Suite Locally on Windows (Node 22+)

```powershell
git pull origin main
npm ci
node tools/check-relic.mjs
npm test
npm run lint
npm run build
npx tsx tools/relic-headless.ts
npx tsx tools/bench-foundation.ts
```

**Expected**:
- All tests pass (including SQLite WAL crash recovery, differential parity, security isolation, and property/fuzz tests).
- Compare Windows NVMe + native CPU p50/p95/p99 numbers from `bench-foundation.ts` against the gVisor numbers recorded in `docs/foundation/PERFORMANCE.md`.

---

## Packet 2 · Tauri 2 vs. Electron WebView2 Airspace & Liquid Glass Spike (Gate for ADR F-02)

Before locking Tauri 2 as the permanent native desktop shell, verify these three failure modes on Windows 11 + RTX 5060:

1. **Liquid Glass WebGL2 Parity in WebView2**:
   - Scaffold a minimal Tauri 2 shell pointing `frontendDist` to Relic's `dist/` (do not modify `src/runtime/`).
   - Open `/?demo=1` in WebView2 and inspect:
     - Does `LiquidGlassLayer` (`glisse` / WebGL2 backdrop distortion + continuous corner clipping) render identically to Chromium with zero flickering or black frames?
     - Measure idle RAM in Task Manager / Process Explorer (`target <= 150 MB` idle with empty library).
2. **60 / 120 FPS Pan & Zoom Frame Pacing (RTX 5060)**:
   - Load 10,000 synthetic cards (using the same generator pattern as `tools/bench-foundation.ts`) and pan/zoom rapidly for 10 seconds while recording DevTools Performance frames.
   - Verify p95 frame time `<= 16.6 ms` (60 FPS) and ideally `<= 8.3 ms` (120 FPS) on RTX 5060 with zero >50 ms GC spikes.
3. **WebView2 HWND Airspace Check**:
   - Mount one focused child WebView2 (`web-preview` loading a live website or YouTube embed) inside a canvas rectangle.
   - Open Relic's floating Liquid Glass `PromptBar` or `InspectorPanel` overlapping the child WebView2 rectangle.
   - **Pass criterion**: HUD overlays remain visible and clickable over/around the focused webview (either via safe-area layout clamping or native compositor layering).
   - **Fail trigger (ADR F-02)**: If WebView2 HWND punches through floating Liquid Glass HUDs or breaks smooth canvas zooming even with single-focused promotion, pivot the native shell to Electron with `offscreen: true` (`useSharedTexture: true`) while keeping the Rust/SQLite core untouched.

---

## Packet 3 · Native Rust Core Parity Check (When Starting Phase F1)

```powershell
# Verify Rust toolchain & SQLite/R-tree/Tokio build
rustc --version
cargo --version
# Inside future src-tauri/ or crates/relic-core/:
cargo clippy --all-targets -- -D warnings
cargo test --all-targets
```

Verify that the Rust `rusqlite` migration creates the exact v3 SQLite schema documented in `docs/foundation/DATA_MODEL.md` and passes `PRAGMA integrity_check` on a `.sqlite` vault created by `tools/relic-headless.ts` (proving Node ↔ Rust vault binary interoperability!).

---

## Packet 4 · Native OS Sandbox Verification (Required Before Enabling `exec.shell`)

Before removing `ISOLATION_UNAVAILABLE` for `terminal` or local agent shell execution on Windows:
1. Verify agent child processes run inside a **Windows Job Object** (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, memory/CPU cap) + **Restricted Token / AppContainer** scoped strictly to the authorized workspace folder.
2. Verify an agent process inside the sandbox **cannot** read `%USERPROFILE%\.ssh`, `%APPDATA%`, or connect to unauthorized loopback/LAN endpoints unless explicitly granted by the user.
3. Verify `runtime.emergencyStop()` terminates the entire process tree within `< 250 ms` with zero orphaned child processes.
