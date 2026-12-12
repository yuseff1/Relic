# Relic — Local Windows PC Verification & Codex Handoff

**Why This File Exists**: The AI Studio audit environment is a Linux container with headless Chromium (SwiftShader software WebGL), zero GPU, zero Windows filesystem APIs, and no Chrome extension host. Every check that **could** run in the container was already executed and measured (`exp-00`, `exp-01`, `exp-02`, `exp-03`). Only **genuinely hardware-, Windows-, GPU-, or browser-extension-dependent** checks are routed here for your local PC (`D:\Relic`, AMD Ryzen 5 5500, NVIDIA RTX 5060 8 GB, 16 GB RAM).

---

## 1. Quick Start — One-Command Baseline Verification on Windows

From PowerShell in `D:\Relic`:

```powershell
cd D:\Relic
git pull origin main
powershell -ExecutionPolicy Bypass -File docs\audit\experiments\pc-verify.ps1
```

This verifies your exact git SHA, hardware/driver inventory, FFmpeg availability, `check-relic.mjs`, `lint`, `test`, `build`, bundle size, and re-runs `exp-00`, `exp-01`, and `exp-02` on your Ryzen 5 5500, writing `docs/audit/experiments/results/pc-verify-report.json`.

---

## 2. Checks Requiring Your Windows PC + RTX 5060

### Check PC-01: Hardware GPU Liquid Glass Pan/Zoom Frame Pacing (Priority: **P0 for Phase 00A**)
- **Why local**: AI Studio headless Chromium uses CPU SwiftShader (`133.2 ms` p95 / `1,266.6 ms` max in `exp-03`), which exaggerates WebGL fragment shader time; you previously reported visible lag on real hardware.
- **How to run**:
  1. Start `npm run dev` in `D:\Relic`.
  2. Open `http://localhost:3000/?demo=1` in Chrome/Edge (`chrome://gpu` confirming WebGL2 Hardware Accelerated on NVIDIA RTX 5060).
  3. Open DevTools → Performance → Record → pan and pinch/wheel zoom briskly for 5 seconds → Stop.
  4. Record `p50`, `p95`, max frame time, and GPU process % with the current 5 WebGL Liquid Glass canvases vs. after Phase 00A throttles/consolidates backdrop resampling (`UI-06`).
- **Pass Bar**: `<= 16.6 ms` p95 at 60 Hz (`<= 8.3 ms` p95 at 120 Hz) with zero dropped frames during continuous pan.

### Check PC-02: Real Local Video Upload & Reload (Priority: **P1 — Confirms `CS-04`**)
- **How to run**:
  1. Open `http://localhost:3000/` (empty Library).
  2. Drop a real local `.mp4` (H.264) and `.webm` (VP9) file from disk onto the canvas.
  3. Observe card rendering immediately and after `Ctrl+R` reload.
- **Expected Before Phase 00A Fix**: Blank gray card (`CanvasEngine` feeds video blob to `new Image()` and `posterAssetId` was discarded).
- **Pass Bar After Phase 00A Fix**: Crisp extracted poster frame persists across hard reload and renders cleanly on canvas.

### Check PC-03: Real Browser Storage Quota, Persistence & Reload Soak (Priority: **P1 — Phase 00A/00B**)
- **How to run** (DevTools Console on `http://localhost:3000/`):
  ```js
  console.log('estimate:', await navigator.storage.estimate());
  console.log('persisted:', await navigator.storage.persist());
  ```
- **Also verify after Phase 00B**: Check whether `SQLite WASM + OPFS` (`SyncAccessHandle` in Worker) works smoothly on `http://localhost:3000` in Windows Chrome/Edge with zero COOP/COEP issues, and run a 1,000-image mixed-media import → streaming backup export → wipe → restore soak measuring peak Windows Task Manager RAM (`<= 2.5 GB`).

### Check PC-04: RTX 5060 Local AI & Video Sidecar Baseline (Priority: **Pre-Cap 01 & Pre-Cap 03**)
- **Only needed before starting Phase `01` (embeddings) or Phase `03` (video sidecar)**:
  1. Verify `nvidia-smi` reports RTX 5060 (8 GB VRAM) and `ffmpeg -version` reports NVDEC/hardware support (`ffmpeg -hwaccels`).
  2. Benchmark 100 real 1080p/4K photos through single-model ONNX Runtime WebGPU vs. DirectML/CUDA sidecar; record throughput (images/sec), peak VRAM (`<= 3.5 GB`), peak system RAM (`<= 4.0 GB` on 16 GB PC), and confirm idle memory drops cleanly after `60 s` unload.
  3. Benchmark 1 real VFR screen recording (`OBS` or phone `.mp4`, 3–5 min) through FFmpeg scene-cut + `whisper.cpp` CUDA/DirectML; confirm `ptsUs` VFR accuracy (`INV-016`).

### Check PC-05: Windows Native Vault Directory & MV3 Browser Clipper (Priority: **Pre-Cap 05 / Desktop Sidecar**)
- **Why local**: Cannot install Chrome MV3 extensions or test NTFS `ReadDirectoryChangesW` watchers in AI Studio container.
- **Pass Bar**:
  - Load unpacked MV3 clipper extension in Chrome/Edge → clip a Pinterest or authenticated page → confirm local-only localhost handoff saves rendered media + `canonicalUrl` with zero external cloud upload.
  - Verify Windows native vault directory (`D:\Relic\vault\blobs\<ab>\<sha256>`) handles NTFS long paths, spaces/Unicode filenames, and clean restart recovery.

---

## 3. Compact Codex Handoff (Copy-Paste Ready for Local `D:\Relic` Session)

```text
Context: Independent principal-engineer audit of Relic is complete under docs/audit/.
Entry point: docs/audit/README.md
Executive verdict: docs/audit/EXECUTIVE_ASSESSMENT.md
Execution order & exact first assignment: docs/audit/IMPLEMENTATION_ORDER.md

Hard facts already reproduced (do NOT re-investigate unless verifying a fix):
- Baseline build: 1,038.65 kB JS (+282 kB from src/components/liquid-glass/ barrel imports) + 3.96 MB static demo JPEGs.
- P0 CS-01: commitMutation pushes history BEFORE storage write and fails to roll back history on error (Undo->Redo resurrects failed save).
- P0 CS-02/03: replaceWorkspaceReferences rewrites all N rows per edit (10,500.7x write amp @ 10k) on every Inspector keystroke.
- P0 CS-05: Pasting any URL silently POSTs /api/capture-url (reproduced on Pinterest pin -> saved raw numeric title "123456789012345678").
- P1 CS-04: Local video posterAssetId is saved then discarded; CanvasEngine passes video blob to new Image().
- P1 CS-06/07/08/09: Full-array clone history (778 MB @ 10k), 96-bit SHA-256 + colliding 32-bit FNV fallback, no blob GC, O(N) tick/rebuild/empty-search cliffs.
- P1 UI-01..06: SelectionBar slices captions; Inspector bleeds canvas text into Notes; 1280x720 85% fit overlaps PromptBar; Inspector Escape drops focus to BODY; SavePopover lacks tablist/tab ARIA; 5 WebGL Liquid Glass canvases cause frame jitter.

First engineering task (ONLY after owner approves starting Phase 00A):
1. Run docs/audit/experiments/pc-verify.ps1 on D:\Relic and record RTX 5060 Liquid Glass baseline FPS (PC-01).
2. Execute Phase 00A strictly per docs/audit/IMPLEMENTATION_ORDER.md (INV-001..INV-010, INV-012, INV-013, INV-024).
3. Preserve the owner's monochrome Liquid Glass aesthetic (no amber accent resurrection).
4. Do NOT start Capabilities 01-10 until Phase 00A passes all Layer 1-3 gates and PC-01/PC-02.
```
