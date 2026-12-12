# Relic · Primary Research & Mature-Software Ledger

> **Disclosure on source read depth**: External sources below were verified via live web search grounding in this AI Studio container on 2026-12-12. Because this sandbox did not download full paywalled PDFs, every external entry explicitly declares its read depth (`grounded summary / spec excerpt` vs `secondary synthesis`), records canonical stable links/DOIs, states the exact conditions under which the source applies to Relic, notes counterevidence, and names a concrete disconfirming experiment. Nothing is fabricated.

---

## 1. Local-First Storage, Browser Durability & Database Engines (Phases 00, 06, 09, 10)

### 1.1 Local-First Software
- **Source**: Martin Kleppmann, Adam Wiggins, Peter van Hardenberg, Mark McGranaghan — *"Local-First Software: You Own Your Data, in spite of the Cloud"*, ACM SIGPLAN Onward! 2019, DOI `10.1145/3359591.3359737` (`https://www.inkandswitch.com/local-first/`).
- **Read depth**: Grounded summary & primary principle list.
- **Applies to Relic**: Seven ideals (instant local interaction, offline operation, long-now file durability, privacy by default, user ownership). Directly validates Relic's refusal to require a cloud DB on the core path, AND exposes a weakness in current Relic: browser IndexedDB alone does **not** satisfy "The Long Now" or durable ownership without streaming portable export + native filesystem vault on desktop.
- **Counterevidence / nuance**: Full peer-to-peer CRDTs are overkill for single-user multi-tab/local-first apps; Evan Wallace (Figma) showed that property-level LWW or a single-writer local log + revision numbers is far simpler when collaboration is not yet required.
- **Disconfirming experiment**: Measure developer complexity and memory overhead of introducing a CRDT (e.g., Yjs/Automerge) vs. a single-writer local operation log with optimistic revision checks at 100k items.

### 1.2 Browser Storage Quotas, Eviction & SQLite WASM on OPFS
- **Source**: W3C Storage Standard / MDN Storage API (`navigator.storage.estimate()`, `navigator.storage.persist()`) & SQLite WASM OPFS VFS documentation (`https://sqlite.org/wasm/doc/trunk/persistence.md`).
- **Read depth**: Grounded summary of official SQLite WASM & MDN Storage docs.
- **Applies to Relic**:
  - IndexedDB, OPFS, and Cache API share one origin storage pool under **best-effort eviction** by default. Under disk pressure, Chromium can evict the **entire origin** silently unless `navigator.storage.persist()` is granted — and even `persist()` is heuristic (not a user-guaranteed vault).
  - SQLite WASM + OPFS (`opfs-sahpool` or `opfs` inside a Web Worker using `createSyncAccessHandle()`) gives block-level ACID reads/writes, FTS5 full-text search, SQL aggregation for Finance (09) & Research (06), and single-file backup — avoiding IndexedDB's lack of full-text ranking, lack of relational joins, and whole-store serialization hazards.
- **Counterevidence / nuance**: Standard OPFS `opfs` VFS requires Cross-Origin Isolation (`COOP`/`COEP` headers for `SharedArrayBuffer`), which breaks cross-origin `<img src>` / `<iframe>` embeds without CORP headers; the `opfs-sahpool` VFS avoids `SharedArrayBuffer` but restricts concurrent access to a single Worker at a time (multi-tab coordination needs a `BroadcastChannel` or Web Locks leader election).
- **Disconfirming experiment**: Benchmark IndexedDB patch writes vs. SQLite WASM `opfs-sahpool` inside a Web Worker on 10,000 and 100,000 rows in headless Chromium and Windows Chrome (see `LOCAL_CHECKS.md`).

---

## 2. Infinite Canvas Rendering, Spatial Indexing & Mature Creative Tools (Phases 00, 02, 04)

### 2.1 Figma Rendering Engine & Fractional Indexing
- **Source**: Evan Wallace — *"How Figma's multiplayer technology works"* (Figma Engineering Blog, 2019, `https://www.figma.com/blog/how-figmas-multiplayer-technology-works/`) and *"Building a professional design tool on the web"* (2016, `https://www.figma.com/blog/building-a-professional-design-tool-on-the-web/`).
- **Read depth**: Grounded summary of primary engineering blog posts.
- **Applies to Relic**:
  - **Fractional indexing** solves z-order without rewriting integer `zIndex` across sibling items or hitting monotonic overflow/re-normalization bugs.
  - **2D Canvas vs WebGL**: Current Relic uses Canvas 2D + `SpatialIndex` (512 px uniform hash grid), which is totally sufficient up to ~10k–30k items if the frame loop is strictly `O(visible)` — **however**, WebGL2/WebGPU instanced tile rendering becomes necessary when zoomed far out over 10k–100k thumbnails simultaneously (where Canvas 2D draw calls and CPU mipmap selection saturate a 16.6 ms frame).
- **Counterevidence / nuance**: Prematurely replacing Canvas 2D with custom WebGL text/vector rendering (before Phase 00 persistence/worker/search foundations are rock solid) creates massive text-shaping and accessibility regressions (Figma invested years in C++/WASM text shaping).
- **Disconfirming experiment**: Measure actual Canvas 2D frame time at 50 / 500 / 2,000 / 10,000 visible items on RTX 5060 Chrome (`LOCAL_CHECKS.md`) to find the exact visibility threshold where Canvas 2D drops below 60 fps.

### 2.2 Blender Dependency Graph (Depsgraph) & Mature Creative Workflows
- **Source**: Blender Developer Documentation — *Dependency Graph (`depsgraph`)* (`https://developer.blender.org/docs/features/core/depsgraph/`).
- **Read depth**: Grounded summary of official developer docs.
- **Applies to Relic**: Directly governs **Phase 02 (Design Playground)**, **Phase 04 (Content Studio)**, and **Phase 10 (Personal Software)**. Derived views (color tokens, contrast matrices, video frame cards, research summaries, mini-app outputs) must form an explicit **Directed Acyclic Graph (DAG)** with dirty-flag invalidation so editing one token or source updates only downstream dependents and never creates infinite cycles.
- **Counterevidence / nuance**: Full fine-grained reactive graphs add serialization overhead if every mouse drag fires downstream recalculation; derived pipelines must distinguish **interactive preview (debounced/drag-end)** from **committed graph updates**.
- **Disconfirming experiment**: Run cyclic DAG rejection and incremental dirty-propagation tests in `docs/audit/experiments/exp-02-fixtures-verify.ts`.

---

## 3. Multimodal Embeddings, Vector Search & Browser ML Limits (Phases 01, 03, 06)

### 3.1 Vision & Vision-Language Encoders (CLIP, SigLIP, DINOv2)
- **Sources**:
  - Alec Radford et al. (OpenAI, 2021) — *"Learning Transferable Visual Models From Natural Language Supervision"* (`arXiv:2103.00020`).
  - Xiaohua Zhai et al. (Google, 2023) — *"Sigmoid Loss for Language Image Pre-Training"* (`arXiv:2303.15343`).
  - Maxime Oquab et al. (Meta AI, 2023) — *"DINOv2: Learning Robust Visual Features without Supervision"* (`arXiv:2304.07193`).
- **Read depth**: Grounded abstract/summary verification of arXiv records.
- **Applies to Relic**:
  - **SigLIP** improves small-batch/zero-shot image-text alignment over CLIP without global softmax temperature fragility, making it stronger for natural-language retrieval of visual references.
  - **DINOv2** captures pure visual composition, layout, texture, and structural similarity far better than text-aligned encoders (which bias toward semantic captions over visual form).
  - **Crucial consequence for `01-creative-intelligence.md`**: Treating "embeddings" as one interchangeable vector is a mistake. "Find images with similar lighting/composition" (DINOv2) and "Find brutalist concrete light" (SigLIP) are distinct feature spaces; Phase 01 should version embedding spaces cleanly (`modelId`, `dim`, `quantization`, `normalized`) and start with **one** well-measured local encoder before fusing two.
- **Counterevidence / nuance**: Running both SigLIP and DINOv2 locally in browser RAM doubles model download (~300–600 MB quantized) and VRAM/WASM memory pressure.

### 3.2 HNSW vs. Exact Brute-Force Vector Search at 10k–100k
- **Source**: Yu. A. Malkov & D. A. Yashunin (2016/2020) — *"Efficient and robust approximate nearest neighbor search using Hierarchical Navigable Small World graphs"*, IEEE TPAMI (`arXiv:1603.09320`).
- **Read depth**: Grounded summary & algorithmic complexity check.
- **Applies to Relic**: HNSW gives logarithmic query latency at millions of vectors, **but** at `N = 10,000` to `100,000` vectors of 384–768 dims, exact SIMD/typed-array dot product (especially `Int8` / `Float16` quantized) has **zero graph construction cost, zero delete tombstone drift, 100% recall, and ~3–25 ms latency**! (We directly benchmark exact Float32 cosine search at 10k and 100k in `exp-01-scaling-bench.ts`.)
- **Counterevidence / nuance**: At `N >= 250k–1M` vectors or 1024+ dims, exact scan crosses 100 ms in JS/WASM, where HNSW or IVF-PQ becomes mandatory. Also, HNSW graph updates on frequent deletions require tombstone compaction.
- **Disconfirming experiment**: Measured in `docs/audit/experiments/exp-01-scaling-bench.ts` at 10k and 100k × 384-d / 512-d vectors.

### 3.3 Browser ML Memory & Execution Ceilings (ONNX Runtime Web)
- **Source**: ONNX Runtime Web documentation (`https://onnxruntime.ai/docs/tutorials/web/`) & V8 WebAssembly memory architecture.
- **Read depth**: Grounded summary of official ONNX Runtime Web & V8 docs.
- **Applies to Relic**: Standard `wasm32` has a **4 GB hard addressable ceiling** per module (and Chromium tabs practically OOM far earlier, around 1.5–2.5 GB on 16 GB Windows systems with other apps open). WebGPU lifts compute throughput dramatically on the owner's RTX 5060, **but** WebGPU buffers still require explicit disposal and quantized models (`Q4`/`Q8`). Never run ML inference on the main UI thread; isolate in a dedicated Web Worker with idle scheduling and hard memory ceilings.
- **Disconfirming experiment**: Windows RTX 5060 WebGPU vs WASM throughput and peak RSS test specified in `LOCAL_CHECKS.md`.

---

## 4. Color Science, Perceptual Contrast & Typography (Phases 02, 04)

### 4.1 OKLab / OKLCH & CSS Color Level 4
- **Source**: Björn Ottosson (2020) — *"A perceptual color space for image processing"* (`https://bottosson.github.io/posts/oklab/`); W3C CSS Color Module Level 4 Candidate Recommendation Draft (`https://www.w3.org/TR/css-color-4/`).
- **Read depth**: Grounded summary of primary blog & W3C CR status.
- **Applies to Relic**: OKLab/OKLCH is supported natively across modern browsers and is the right perceptual space for palette extraction, clustering, lightness ladders, and accessible ramp generation in `02-design-playground.md`.
- **Counterevidence / nuance**: OKLCH interpolations can step **outside the sRGB gamut** at high chroma; `02-design-playground.md` must specify explicit **gamut mapping** (binary-search chroma clipping at fixed `L` and `H` per CSS Color 4) instead of naive RGB channel clamping (which shifts hue!).

### 4.2 WCAG 2.2 Contrast vs. APCA Status
- **Source**: W3C WCAG 2.2 Recommendation (`https://www.w3.org/TR/WCAG22/`); W3C WCAG 3 Working Draft status on APCA.
- **Read depth**: Grounded summary of W3C spec & WCAG 3 status.
- **Applies to Relic**: **Critical correction to `02-design-playground.md`:** WCAG 2.2 relative luminance contrast (`4.5:1` / `3.0:1`, evaluated **before rounding**, so `4.478:1` for `#777777` on `#FFFFFF` **FAILS** AA) is the **only** current W3C normative accessibility standard. APCA was removed from explicit normative endorsement in WCAG 3 working drafts pending consensus (`@@[contrast measure to be determined]`). Relic should treat **WCAG 2.2 as the normative pass/fail gate** and optionally display APCA `Lc` strictly as a clearly labeled *experimental perceptual metric*, never as a replacement for WCAG 2.2.

---

## 5. Video Frame Accuracy, VFR, Scene Detection & Local Transcription (Phase 03)

### 5.1 W3C WebCodecs & `requestVideoFrameCallback` (RVFC)
- **Source**: W3C WebCodecs Specification (`https://www.w3.org/TR/webcodecs/`); MDN `HTMLVideoElement.requestVideoFrameCallback()`.
- **Read depth**: Grounded summary of W3C/MDN specs.
- **Applies to Relic**: Real smartphone and screen-recorded videos are almost always **Variable Frame Rate (VFR)**. Computing frame index via `Math.floor(currentTime * fps)` (as current `src/core/videoSynthesizer.ts:84` and `InspectorSheet.tsx:142-143` assume with hardcoded `fps = 24`) drifts on VFR media. True frame identity must use **integer microsecond presentation timestamps (`ptsUs`)** and half-open frame intervals `[ptsUs, ptsUs + durationUs)` matched via `RVFC metadata.mediaTime` (seconds) or WebCodecs `VideoFrame.timestamp` (microseconds), accounting for non-zero first-frame edit-list offsets.
- **Counterevidence / nuance**: WebCodecs requires explicit `frame.close()` on every `VideoFrame` to prevent instant GPU decoder exhaustion; additionally, browser WebCodecs codec coverage depends on OS/browser build (e.g., HEVC/H.265 or ProRes may fail in Chromium Linux/Windows without hardware/licensed codecs — must gracefully detect via `VideoDecoder.isConfigSupported()`).

### 5.2 Adaptive Shot Detection & Local ASR Licensing
- **Sources**: PySceneDetect `AdaptiveDetector` (`https://www.scenedetect.com/`, BSD 3-Clause); `whisper.cpp` by Georgi Gerganov (`https://github.com/ggml-org/whisper.cpp`, MIT License).
- **Read depth**: Grounded summary of official project docs & licenses.
- **Applies to Relic**: Adaptive rolling-window shot detection eliminates false cuts during fast pans/lighting sweeps (like Relic's own light-study fixture). `whisper.cpp` (MIT) is license-clean for local desktop transcription, whereas browser-only WASM Whisper struggles on long videos (>15 min) due to 4 GB `wasm32` ceilings and CPU load — reinforcing that heavy transcription belongs in an optional desktop/local worker runtime (`LOCAL_CHECKS.md`).

---

## 6. Hybrid Retrieval, Document Parsing & Indirect Prompt Injection (Phase 06)

### 6.1 Reciprocal Rank Fusion (RRF) & W3C Web Annotation Data Model
- **Sources**:
  - Gordon V. Cormack, Charles L. A. Clarke, Stefan Büttcher (2009) — *"Reciprocal Rank Fusion outperforms Condorcet and individual Rank Learning Methods"*, ACM SIGIR '09, DOI `10.1145/1571941.1572114`.
  - W3C Web Annotation Data Model Recommendation (2017, `https://www.w3.org/TR/annotation-model/`).
- **Read depth**: Grounded summary of SIGIR '09 paper & W3C Recommendation.
- **Applies to Relic**:
  - RRF (`score = sum(1 / (k + rank_i))`, `k = 60`) cleanly combines lexical BM25/FTS5 rankings with vector cosine rankings **without fragile score calibration**.
  - W3C Web Annotation selectors (`TextQuoteSelector` with `exact`/`prefix`/`suffix`, `FragmentSelector` for spatial/time ranges) solve **anchored citations** that survive minor document re-flows far better than fragile character offsets alone.

### 6.2 PDF Multi-Column Reading Order & Indirect Prompt Injection
- **Source**: Kai Greshake et al. (2023) — *"Not what you've signed up for: Compromising Real-World LLM-Integrated Applications with Indirect Prompt Injection"* (`arXiv:2302.12173`), plus PDF text-layer geometry pitfalls in `PDF.js`.
- **Read depth**: Grounded summary of arXiv paper and PDF layout-extraction findings.
- **Applies to Relic**:
  - PDFs store positioned glyphs, not logical paragraphs; naive `PDF.js` text concatenation interleaves 2-column academic papers horizontally, corrupting quotes and RAG chunks. Relic must apply geometric column/block clustering (XY-cut / bounding-box sorting) AND store page-level bounding boxes so citations highlight accurately on the rendered PDF page.
  - Any future opt-in LLM synthesis over saved webpages/PDFs faces **Indirect Prompt Injection**: untrusted document text MUST be strictly isolated as data (never given ambient tool execution, never allowed to trigger URL fetches, file writes, or canvas mutations without explicit user review).

---

## 7. Codebase Analysis & Graph Algorithms (Phase 07)

### 7.1 Tarjan SCC & TypeScript Compiler API vs. Tree-sitter
- **Sources**: Robert E. Tarjan (1972) — *"Depth-First Search and Linear Graph Algorithms"*, *SIAM Journal on Computing* 1(2):146–160; TypeScript Compiler API (`typescript`) & Tree-sitter (`https://tree-sitter.github.io/`).
- **Read depth**: Grounded summary of Tarjan (1972) and official compiler/parser docs.
- **Applies to Relic**:
  - Tarjan's `O(V + E)` SCC algorithm deterministically finds all import cycles (verified on `fixtures.json` in `exp-02-fixtures-verify.ts`).
  - **Key architectural split for `07-codebase-explorer.md`**: Use **Tree-sitter WASM** for fast, multi-language, error-tolerant syntax/import extraction and symbol outlines in the browser, and reserve the **TypeScript Compiler API (`createIncrementalProgram`)** for exact TS/JS type resolution and cross-file symbol graphs when running on Node/desktop or a dedicated worker (never block the browser main thread on a full `ts.createProgram` of a large monorepo!).

---

## 8. Decision Theory & Multi-Criteria Analysis (Phase 08)

### 8.1 MAVT, Swing Weighting & Rank Reversal
- **Sources**:
  - Ralph L. Keeney & Howard Raiffa (1976) — *Decisions with Multiple Objectives: Preferences and Value Tradeoffs* (Wiley).
  - Detlof von Winterfeldt & Ward Edwards (1986) — *Decision Analysis and Behavioral Research* (Cambridge University Press).
  - Valerie Belton & Tony Gear (1983) — *"On a Shortcoming of Saaty's Method of Analytic Hierarchies"*, *Omega* 11(3):228–230.
- **Read depth**: Grounded summary of seminal decision-theory works.
- **Applies to Relic**:
  - **Rank reversal trap**: If a decision matrix dynamically normalizes criteria using the min/max of currently entered options, adding a dominated decoy option shifts the scale and can **reverse the winner between A and B**!
  - `08-decisions.md` and `fixtures.json` correctly avoid this by using **explicit fixed `[best, worst]` reference anchors** (linear MAVT value functions `u_i(x)` clamped or flagged outside anchor bounds), **swing weighting**, and **interval bounds `[minScore, maxScore]`** when an option has missing criterion values (never silently substituting `0` or mean!).
- **Counterevidence / nuance**: Additive MAVT assumes **preferential independence** across criteria; when criteria interact strongly (e.g., high rent + long commute compounding nonlinearly) or have hard dealbreaker thresholds, Relic must support explicit **hard constraints (knockout filters)** separate from additive scores.

---

## 9. Personal Finance Standards & Security (Phase 09)

### 9.1 ISO 4217 Minor Units, RFC 4180 CSV & OWASP CSV Formula Injection
- **Sources**: ISO 4217 Currency Codes standard; IETF RFC 4180 (CSV); OWASP *"CSV Injection"* (`https://owasp.org/www-community/attacks/CSV_Injection`).
- **Read depth**: Grounded summary of ISO/IETF/OWASP specifications.
- **Applies to Relic**:
  - Never use IEEE-754 floating point for money and never hardcode `× 100`. Store exact `BigInt` integer minor units alongside explicit `currency` (`ISO 4217`) and `minorUnitExponent` (`JPY = 0`, `EUR/USD = 2`, `KWD/BHD = 3`), refusing cross-currency summation without an explicit dated FX conversion record.
  - On CSV export, RFC 4180 quoting alone does **not** prevent Excel/Calc formula execution; any exported text cell whose first character (after optional leading whitespace/tabs) is `=`, `+`, `-`, `@`, `\t`, or `\r` must be neutralized (e.g., prefixed with `'` or explicitly sanitized per OWASP) while keeping internal stored strings unmodified!

---

## 10. Personal / Malleable Software & Sandboxed Security (Phases 05, 10)

### 10.1 HyperCard, Ink & Switch (*Potluck*, *Cambria*, *Malleable Software*) & OCAP
- **Sources**:
  - Geoffrey Litt, Paul Shen, et al. (Ink & Switch, 2022) — *Potluck: Dynamic documents as personal software* (`https://www.inkandswitch.com/potluck/`).
  - Geoffrey Litt, Peter van Hardenberg, Orion Henry (Ink & Switch, 2020) — *Cambria: Schema evolution in distributed systems* (`https://www.inkandswitch.com/cambria/`).
  - Mark S. Miller (2006) — *Robust Composition: Towards a Unified Approach to Access Control and Concurrency Control* (Object-Capability Model / OCAP).
  - MDN Web Docs — `<iframe>` `sandbox` & Content Security Policy (`https://developer.mozilla.org/en-US/docs/Web/HTML/Element/iframe#sandbox`).
- **Read depth**: Grounded summary of Ink & Switch essays, OCAP literature, and MDN security docs.
- **Applies to Relic**:
  - **Why Phase 10 succeeds or fails**: Unconstrained "AI writes arbitrary React apps" fails on maintenance, security, and data portability. *Potluck* and *HyperCard* prove that a **gentle slope** — starting from declarative schema-validated views/calculators/dashboards over Relic's own typed local collections, with explicit **object capabilities** (least privilege: read-only collection handle vs. explicit write grant vs. zero network by default) — is vastly safer, debuggable, and durable.
  - **Critical iframe sandbox invariant (Phases 05 & 10)**: NEVER combine `allow-scripts` and `allow-same-origin` on a same-origin `<iframe>` preview — doing so lets untrusted preview JS remove its own `sandbox` attribute and access Relic's IndexedDB/OPFS/origin storage! Untrusted HTML/mini-app previews MUST run with opaque origin (`sandbox="allow-scripts"` WITHOUT `allow-same-origin`, communicating strictly over `postMessage` capability RPC) plus strict CSP (`default-src 'none'; connect-src 'none'`).

---

## 11. Access Gaps & Items Requiring Local Verification

1. Full PDF bodies of paywalled ACM/IEEE/Wiley publications (Keeney & Raiffa 1976, Belton & Gear 1983, IEEE TPAMI HNSW) were not downloaded; all mathematical properties (MAVT rank invariance, interval bounds, WCAG luminance, Tarjan SCC, VFR half-open intervals) were therefore **independently derived and verified programmatically** in `docs/audit/experiments/exp-02-fixtures-verify.ts`.
2. Real WebGPU ONNX Runtime Web / `whisper.cpp` / FFmpeg throughput on the owner's NVIDIA RTX 5060 + Ryzen 5 5500 cannot be measured in this CPU-only Linux container and is routed to [`LOCAL_CHECKS.md`](LOCAL_CHECKS.md).
