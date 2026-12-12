# Relic — Performance Model, Measured Baselines & Scaling Cliffs

**Test Environment (AI Studio Container)**: Linux x64, Node.js `v22.23.5`, Vite `6.4.6`, headless Chromium (SwiftShader software WebGL).
**Target Production Hardware (Not Measured Here — Routed to `LOCAL_CHECKS.md`)**: Windows (`D:\Relic`), AMD Ryzen 5 5500 (6C/12T), NVIDIA RTX 5060 (8 GB VRAM), 16 GB system RAM.
**Raw Evidence Files**:
- [`docs/audit/experiments/results/exp-00-storage-faults.json`](experiments/results/exp-00-storage-faults.json) (`reproduced here`)
- [`docs/audit/experiments/results/exp-01-scaling-bench.json`](experiments/results/exp-01-scaling-bench.json) (`reproduced here`)
- [`docs/audit/experiments/results/exp-03-browser-ui.json`](experiments/results/exp-03-browser-ui.json) (`reproduced here`)

---

## 1. Bundle & Cold-Start Baseline (`reproduced here`)

| Artifact | Baseline `2599dd5` (`PROGRESS.md`) | Current Checkout (`npm run build`) | Delta | Target Budget (Phase 00A) |
| --- | --- | --- | --- | --- |
| Main JS (`dist/assets/index-*.js`) | `756.78 kB` (`236.26 kB` gzip) | **`1,038.65 kB` (`316.84 kB` gzip)** | **`+281.87 kB` (+37.2%)** | `<= 450 kB` (`<= 140 kB` gzip) |
| CSS (`dist/assets/index-*.css`) | — | `99.01 kB` (`17.44 kB` gzip) | — | `<= 60 kB` (`<= 12 kB` gzip) |
| Static Demo JPEGs in `App.tsx` | — | **`3,956.41 kB`** (5 JPEGs statically imported) | — | `0 kB` in boot chunk (lazy-loaded on `?demo=1`) |
| `src/components/liquid-glass/` | — | **`1,140 kB` source across 38 files** (79.3% of all `src/` TS/CSS) | — | Import active `GlassLayer` only; prune unused barrel exports |

**Root Cause of `+282 kB` JS Regresson (`CS-10`)**: Barrel imports from `./components/liquid-glass` defeat tree-shaking and pull large unused components (`glass-popup`, `glass-sweep`, `glass-slide-to-confirm`, 50–97 KB each) into the boot chunk.

---

## 2. Empirical CPU & Memory Scaling Table (`100` → `10,000` → `100,000` Measured; `1,000,000` Modeled)

All `100`, `10k`, and `100k` numbers below are **direct measurements (`reproduced here`)** from `exp-01-scaling-bench.ts` (warm runs, 15–50 iterations; median & p95 reported). `1M` values are **`analytical estimates`** extrapolated from measured per-item costs.

| Operation | `100` items (med / p95) | `10,000` items (med / p95) | `100,000` items (med / p95) | `1,000,000` items (`analytical estimate`) | Frame Budget (`16.67 ms`) Verdict |
| --- | --- | --- | --- | --- | --- |
| **Dataset JS Heap** | `0.15 MB` | `3.15 MB` | `27.78 MB` | `~280 MB` | Exceeds mobile/tab comfort when paired with index + vectors |
| **`SpatialIndex` Heap** | `0.06 MB` | `14.87 MB` | **`149.08 MB`** (5.4× dataset!) | **`~1.49 GB` (OOM risk)** | Broken by `"cx,cy"` string keys + `Set<string>` |
| **`SpatialIndex.rebuild(items)`** (runs on EVERY `setItems`!) | `0.15 / 0.25 ms` | **`33.7 / 53.9 ms`** | **`311.5 / 332.3 ms`** | **`~3.2 s` freeze** | **BREAKS 60 fps by 10k items** |
| **`SpatialIndex.queryViewport`** (100% zoom, ~10–30 visible) | `0.016 / 0.044 ms` | `0.018 / 0.039 ms` | `0.007 / 0.025 ms` | `< 0.1 ms` (with R-tree) | PASS — viewport culling works once built |
| **`CanvasEngine.tick()` alpha loop** (`O(N)` per frame!) | `0.005 / 0.014 ms` | `1.06 / 1.54 ms` | **`33.6 / 229.3 ms`** | **`~340 ms+` (2 fps)** | **BREAKS 60 fps between 25k–50k items** |
| **`runLocalSearch(items, '')`** (EMPTY query on every edit!) | `0.015 / 0.029 ms` | `2.20 / 3.85 ms` | **`46.3 / 62.0 ms`** | **`~460 ms`** | **BREAKS interactivity unnecessarily** |
| **`runLocalSearch(items, 'archive')`** (broad match) | `0.098 / 0.149 ms` | `11.7 / 27.0 ms` | **`177.1 / 242.1 ms`** | **`~1.8 s`** | **Needs Web Worker + FTS5/trigram index** |
| **History `cloneItems` (1× clone; `pushHistory` does 2×!)** | `0.056 / 0.132 ms` | **`10.4 / 15.8 ms`** (`21 ms` per edit) | **`111.7 / 130.6 ms`** (`223 ms` per edit) | **`~2.2 s`/edit + OOM** | **BREAKS 60 fps at 5k–10k items** |
| **History RAM (80 entries × 2 clones)** | `~11.8 MB` | **`~778.7 MB`** | **`~7.8 GB` (Tab Crash!)** | **Impossible (~78 GB)** | **Immediate P0/P1 OOM cliff** |
| **Storage Write Payload (1-item move via `replaceWorkspaceReferences`)** | `~50 KB` (`100×`) | **`5.10 MB` (`10,500.7×` amp)** | **`~51 MB` (`105,000×` amp)** | **`~510 MB` per drag** | **Disqualifying write cliff** |

---

## 3. Vector Search Benchmark (Cap 01 Creative Intelligence & Cap 06 Research)

Measured in Node/V8 single-threaded exact Float32 cosine similarity top-20 scan (`exp-01-scaling-bench.json`, `reproduced here`):

| Corpus Size × Dim | Contiguous `Float32Array` RAM | Exact Scan Median | Exact Scan p95 | Int8 Quantized RAM (`analytical estimate`) | Verdict |
| --- | --- | --- | --- | --- | --- |
| `10,000 × 384d` | `14.65 MB` | **`8.55 ms`** | **`15.29 ms`** | `3.66 MB` | **Exact scan wins** (100% recall, zero index overhead) |
| `10,000 × 512d` | `19.53 MB` | **`11.26 ms`** | **`18.66 ms`** | `4.88 MB` | **Exact scan wins** |
| `100,000 × 384d` | `146.48 MB` | **`86.49 ms`** | **`89.70 ms`** | `36.62 MB` | **Cross-over cliff**: move to HNSW / IVF |
| `100,000 × 512d` | `195.31 MB` | **`106.0 ms`** | **`109.55 ms`** | `48.83 MB` | **HNSW / IVF required** for `<50 ms` interactive search |
| `1,000,000 × 512d` (`analytical estimate`) | **`1,953 MB` (~2 GB)** | **`~1,060 ms`** | **`~1,100 ms`** | `~488 MB` | **Exceeds browser WASM/RAM comfort**: requires disk-backed PQ/IVF or native desktop sidecar |

---

## 4. Browser Frame Pacing & Liquid Glass Overhead (`reproduced here` — Software GL Caveat)

Measured on `http://localhost:3000/?demo=1` (`8` items, `1280×720`) during 30 wheel-pan events (`exp-03-browser-ui.json`):
- **Active `<canvas>` elements on screen**: **6** (1 Canvas 2D `1280×720` + **5 independent WebGL Liquid Glass canvases**: `191×86`, `159×90`, `105×93`, `177×93`, `576×93`).
- **Headless Chromium (SwiftShader software GL) `rAF` frame interval**: `16.7 ms` median, **`133.2 ms` p95**, **`1,266.6 ms` max** (`11/24` frames > `16.7 ms`, `3/24` frames > `33.3 ms`).
- **Interpretation (Honest Caveat)**: SwiftShader executes WebGL fragment shaders on CPU, exaggerating frame spikes relative to the owner's NVIDIA RTX 5060. **However**, the owner independently reported lagging Liquid Glass on real desktop hardware (*"the liquid glass effects not working, its like they are lagging... its slow"*). Running 5 separate WebGL contexts that each perform full backdrop texture uploads on camera motion creates real GPU/compositor synchronization stalls (`gl.texImage2D` from the 2D canvas forces CPU↔GPU pipeline stalls in Chromium).
- **Required Fix + Hardware Verification**:
  1. Throttle/freeze Liquid Glass backdrop capture during active pan/zoom (`15–20 Hz` or settle-on-idle) and consolidate into 1 shared compositor context.
  2. Measure before/after frame timings (`p50`, `p95`, `p99`) on the **RTX 5060 Windows PC** via `docs/audit/LOCAL_CHECKS.md`.

---

## 5. 16 GB System RAM Budget Model (Windows Target PC: Ryzen 5 5500 + RTX 5060 8 GB)

Because the owner's target machine has **16 GB total RAM** (with Windows 11 + browser baseline consuming `~4.5–6.0 GB`), Relic's **total working set (browser tab + workers + desktop sidecar)** must stay **`<= 4.0 GB` peak** (`<= 1.5 GB` steady-state) to avoid OS paging thrash:

| Subsystem | Steady-State Target (`10k` items) | Peak Budget (Active AI / Video Indexing) | Current Risk If Unfixed |
| --- | --- | --- | --- |
| Main Thread JS + Spatial R-tree | `<= 60 MB` | `<= 150 MB` | Current `SpatialIndex` + `history` hits `~800 MB` at 10k, crashes at 100k |
| Decoded `ImageBitmap` Thumbnail LRU | `<= 150 MB` | `<= 256 MB` | Current `assetUrlCache` & `syntheticPreviewCache` never evict (`CS-09`) |
| Search Worker (FTS5 + Vectors) | `<= 64 MB` | `<= 256 MB` | Unquantized 100k×512d + HNSW = `~400 MB` |
| Local AI Model (CLIP/SigLIP/Whisper) | `0 MB` (unloaded when idle!) | `<= 1.5 GB` RAM / `<= 3.5 GB` VRAM | Loading CLIP + Whisper + LLM simultaneously in browser WASM hits 4 GB `wasm32` OOM (`RESEARCH.md` §3.3) |
| **Total Relic Footprint** | **`<= 275 MB`** | **`<= 2.2 GB` RAM** | Safe inside 16 GB Windows PC; **mandatory idle model unloading (`60 s`)** |

---

## 6. Performance Targets & Release Gates by Scale

| Metric | Phase 00A Gate (`10k` items) | Phase 00B Gate (`100k` items) | Verification Harness |
| --- | --- | --- | --- |
| Single-item move storage write | `<= 5` records, `< 15 ms` p95 | `<= 5` records, `< 15 ms` p95 | `exp-00` / Layer 2 |
| Undo / Redo latency | `< 5 ms` p95 (patch op) | `< 10 ms` p95 (patch op) | `exp-01` / Layer 2 |
| History RAM (80 ops) | `< 2 MB` | `< 5 MB` | `exp-01` / Layer 2 |
| `CanvasEngine.tick()` idle | `0` rAF spins (`< 0.1 ms`) | `0` rAF spins (`< 0.1 ms`) | Layer 2 + Layer 3 |
| Spatial update (move 1 item) | `< 0.5 ms` p95 | `< 0.5 ms` p95 | `exp-01` |
| Pan/Zoom `rAF` on RTX 5060 | `<= 8.3 ms` p95 (120 Hz) / `<= 16.6 ms` (60 Hz) | `<= 16.6 ms` p95 (with LOD/tiles) | `LOCAL_CHECKS.md` |
| Main JS Boot Bundle | `<= 450 kB` raw / `<= 140 kB` gzip | `<= 450 kB` raw (lazy capabilities) | `npm run build` |
