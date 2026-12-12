# Relic — Revised Implementation Order & First Engineering Assignment

## 1. Why the Original Linear `00 → 10` Order Must Be Adjusted

The original sequence (`00 → 01 → 02 → 03 → 04 → 05 → 06 → 07 → 08 → 09 → 10`) places **ML/GPU/Scale-heavy** (`01`, `03`) and **security/platform-heavy** (`05`) capabilities *before* deterministic, zero-sidecar, 100%-browser-native capabilities (`02`, `04`, `08`, `09`)—and assumes `00-foundation` is a single quick cleanup pass when our audit reproduced **3 P0 and 6 P1 structural defects** in `00`.

Splitting `00` into **00A (Correctness/Privacy/UI/Patch-IDB)** and **00B (Scale/Workers/Capability Registry/SQLite-OPFS)** unlocks fast, rock-solid early wins (`02`, `08`, `04`, `09`) in Browser Preview while isolating GPU/native-sidecar capabilities (`01`, `03`, `07` live watch, `05` clipper) and deferring `10` until typed domain records exist.

---

## 2. Recommended Execution Order & Dependency Gates

| Wave | Phase | Scope | Hard Entry Gate | Runtime Target |
| --- | --- | --- | --- | --- |
| **Wave 0 (Now)** | **Phase `00A`** | **Foundation Hardening**: Revisioned patch IndexedDB + write queue (`INV-001`–`INV-003`), inverse `PatchOp[]` history, full SHA-256 (`INV-004`), blob GC + streaming backup (`INV-008`), local video poster (`INV-009`), zero-network default paste + DNS IP-pinning (`INV-005`–`INV-007`), `UI-01`–`UI-09` fixes, Liquid Glass bundle pruning (`<= 450 kB`) & pan throttling (`INV-012`, `INV-013`, `INV-024`). | Owner approval + PC-01 baseline FPS | Browser Preview + Windows PC |
| **Wave 1** | **Phase `00B`** | **Scale & Capability Host**: Extract normalized `VaultItem` + `CapabilityPayload` + lazy `CapabilityModule` registry (`App.tsx <= 600` lines), incremental R-tree, `activeAnimations` set (`INV-011`), `<= 512 px` thumbnail mipmaps + `256 MB` `ImageBitmap` LRU, Worker Search, SQLite WASM + OPFS evaluation behind `VaultPort`. | Phase `00A` 100% green (`INV-001`–`INV-010`, `012`, `013`, `024`) | Browser Preview + Windows PC |
| **Wave 2 (Fast Deterministic Wins)** | **`02` Design Playground** → **`08` Decisions** → **`04` Content Studio** → **`09` Finance** | High-value, 100% offline, zero-sidecar capabilities that validate `CapabilityModule`, `CapabilityPayload`, matte inspector craft, and `BigInt`/MAVT/WCAG invariants (`INV-015`, `017`, `021`, `022`) without waiting on GPU ML or native FFmpeg. | Phase `00A` (+ `00B` registry) | 100% Browser Preview |
| **Wave 3 (Media & Web Archival)** | **`01` Creative Intelligence** (Tier 1 OKLab → Tier 2 opt-in local embeddings) & **`05` Website Studio** (SingleFile + `sandbox=""` offline preview) | Introduces Worker ML/vector search (`<= 50k` exact scan, `INV-014`) and opaque-origin offline web preview (`INV-018`) + MV3 Clipper spec. | Phase `00B` + RTX 5060 ONNX check (`PC-04`) | Browser Preview v1 + Windows Sidecar/Clipper v2 |
| **Wave 4 (Heavy Local Knowledge & Code)** | **`06` Research** (PDF.js + W3C Annotations + RRF + Abstention) & **`07` Codebase Explorer** (TS Compiler API + Tree-sitter + Tarjan SCC clusters) | Builds deep document & software intelligence (`INV-019`, `INV-020`) leveraging Phase `00B` Workers and optional Phase `01` vectors for hybrid RRF. | Phase `00B` (+ optional `01`) | Browser Preview v1 (`<= 2.5k` files) + Windows Sidecar v2 |
| **Wave 5 (Native Media Pipeline)** | **`03` Video Intelligence** (Web Preview VFR/RVFC v1 → Windows FFmpeg + `whisper.cpp` RTX 5060 v2) | Requires real VFR codec experiments and Windows native sidecar (`PC-04`) for full value (`INV-016`). | Phase `00A` (`CS-04` fixed) + `00B` + `PC-04` | Web Preview v1 + Windows Sidecar v2 |
| **Wave 6 (Final — Personal Software)** | **`10` Software Generation** (Tier 1 Declarative Lenses → Tier 2 OCAP Opaque-Origin Widgets) | Composes real typed records from Waves 2–5 into safe personal software (`INV-023`); zero arbitrary same-origin codegen. | Waves 0–2 complete + adversarial sandbox escape harness green | Browser Preview + Windows PC |

---

## 3. Exact First Engineering Assignment (Phase `00A` — Ready to Assign)

**Objective**: Eliminate every P0/P1 correctness, privacy, asset, bundle, and live UI bug in `00-foundation` while preserving the owner's monochrome Liquid Glass aesthetic.

### Concrete Deliverables (Strict Scope — Do Not Add Capabilities `01–10`)
1. **Transactional Patch Storage & Inverse Undo (`src/core/storage.ts`, `src/core/history.ts`, `src/App.tsx`)**:
   - Introduce `VaultPort` with serialized per-workspace write queue, monotonic `revision`, and single-record patch `put`/`delete` (`<= 5` writes per single-item edit).
   - Replace full-array `cloneItems` history with `OpLogEntry` (`forward`/`inverse` `PatchOp[]`), appended **strictly after** storage commit resolves. Debounce Inspector typing (`350 ms` + blur/unload flush). Prune `selectedIds`/`inspectedId` on Undo/Redo and roll back cleanly on failure.
2. **Identity, Video Poster, Blob GC & Streaming Backup (`src/core/capture.ts`, `src/core/storage.ts`, `src/canvas/CanvasEngine.ts`)**:
   - Full 256-bit SHA-256 with pure-TS RFC 6234 fallback (remove 96-bit truncation & sampled 32-bit FNV-1a).
   - Persist `posterAssetSha256` on local video items and guard `CanvasEngine` against feeding non-image blobs to `new Image()`.
   - Add tombstone-aware blob refcount GC and streaming backup export/import.
3. **Zero-Network Default Paste & SSRF Pinning (`src/App.tsx`, `src/core/capture.ts`, `src/server/mediaFetcher.ts`)**:
   - Default URL paste = `0` network calls + clean non-numeric fallback title (fix `"123456789012345678"`). Move `/api/capture-url` behind explicit `"Fetch preview"` action with DNS IP pinning and redirect-hop re-validation.
4. **Live UI/A11y Polish & Bundle Cleanup (`src/components/*`, `src/core/camera.ts`, `src/fixtures/demoStudio.ts`)**:
   - Fix `UI-01` (Selection Bar caption clearance), `UI-02` (Inspector matte backing `>= 0.92`), `UI-03` (`1280×720` fit safe margins), `UI-04` (Inspector Title `aria-label` + Escape focus restoration), `UI-05` (Save Popover `tablist`/`tab` ARIA + pill alignment), `UI-07` (resize world-center preservation), `UI-08` (mobile short placeholder), `UI-09` (Inspector bottom scroll-fade mask).
   - Replace `src/components/liquid-glass` barrel imports with direct `GlassLayer` import, lazy-load Demo Studio JPEGs, and throttle/consolidate Liquid Glass backdrop resampling during active pan (`UI-06`).

### Hard Stop Condition for Assignment 1
Assignment 1 is **DONE** if and only if:
- `npm run lint`, `npm test` (including promoted `exp-00` fault/hash tests + new SSRF/video-poster tests), and `npm run build` pass.
- `dist/assets/index-*.js` is **`<= 450 kB` raw (`<= 140 kB` gzip)** and `0` Demo JPEGs are bundled into the boot chunk (`INV-024`).
- Playwright verification passes `INV-006` (`0` network calls on default URL paste), `INV-009` (video poster across reload), `INV-012` (keyboard/ARIA/Escape focus/reduced motion), and `INV-013` (zero HUD/caption overlaps at `360×800`, `640×360`, `1280×720`, `1920×1080`).
- `pc-verify.ps1` + RTX 5060 `PC-01` pan/zoom profiling confirms smooth frame pacing (`<= 16.6 ms` p95 @ 60 Hz / `<= 8.3 ms` @ 120 Hz) with zero visual regression to the owner's monochrome Liquid Glass aesthetic.
- **Stop immediately** if any invariant fails twice or if Liquid Glass compositor consolidation changes the visual aesthetic noticeably — show before/after screenshots to the owner before proceeding.
