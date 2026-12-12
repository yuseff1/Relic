# Capability Audit — `01-creative-intelligence`

**Source Brief**: [`docs/capabilities/01-creative-intelligence.md`](../../capabilities/01-creative-intelligence.md)
**Verdict**: **`APPROVED WITH CONDITIONS`** *(Strong core direction; requires Phase 00A/00B worker & storage foundation, explicit model provenance, exact-scan-before-HNSW threshold, and RTX 5060/browser memory budget guardrails).*

---

## 1. Present Behavior (`reproduced here`)

- **Not yet implemented in `src/`**: Current search (`src/core/search.ts`) is pure lexical token matching over `title`, `note`, `tags`, `domain`, and `kind` (`11.7 ms` med / `27.0 ms` p95 at 10k; `177.1 ms` med at 100k, `exp-01`).
- **Oracle `01` Verified (`exp-02`)**: Crop geometry clamping/normalization passed against `docs/capabilities/fixtures.json`.
- **Vector Scan Benchmarked (`exp-01`)**: Exact Float32 cosine top-20 scan runs in `8.55 ms` med (`15.29 ms` p95) at `10k × 384d` (`14.65 MB` RAM) and `11.26 ms` med (`18.66 ms` p95) at `10k × 512d` (`19.53 MB` RAM), crossing budget at `100k × 512d` (`106.0 ms`, `195.3 MB`).

---

## 2. Missing Requirements & Mistaken Assumptions

- **Missing**:
  1. **Embedding Model Provenance (`INV-014`)**: No schema requirement tagging every vector with `{ modelId, version, dim, quantization, cropBBox }`. Without it, switching from e.g. `SigLIP-base` to `DINOv2-small` silently mixes incompatible vector spaces.
  2. **Browser `wasm32` 4 GB Ceiling & Idle Model Unloading**: Loading CLIP/SigLIP + DINOv2 concurrently inside browser ONNX Runtime Web will crash 16 GB Windows tabs (`RESEARCH.md` §3.3). Must enforce **single active model + `60 s` idle unload** in browser preview and route heavy batch indexing to the Windows RTX 5060 DirectML/CUDA sidecar.
  3. **Visual vs. Semantic Model Split**: Text-image models (CLIP/SigLIP) excel at semantic prompt queries (`"brutalist concrete staircase"`), whereas self-supervised vision encoders (DINOv2) excel at purely visual composition/texture similarity (`RESEARCH.md` §3.1). Clarify which task uses which encoder rather than promising one model does both perfectly.
  4. **Deterministic Color Palette Extraction**: Extract dominant swatches in **OKLab** (`k-means` / median-cut in OKLab space, not naive RGB) so `"similar warm terracotta"` search matches human perception.
- **Mistaken Assumptions**:
  1. Reaching for HNSW/ANN prematurely for `< 50,000` items — exact typed-array cosine scan gives 100% recall, zero tombstone bugs, and `< 16 ms` p95 at `10k` (`exp-01`, `ADR-06`).
  2. Running thumbnail decoding or embedding inference on the main thread alongside Canvas pan/drag.

---

## 3. Design & Data Implications

- **Data (`ARCHITECTURE.md` §4.3)**: Store embeddings and OKLab swatches in dedicated `embeddings` / `color_extracts` capability tables/stores keyed by `(itemId, modelId, cropId)` — **never** embed raw `Float32Array` arrays inside `VaultItem` JSON!
- **UI (`DESIGN_REVIEW.md` §4)**: Keep 4-corner chrome intact. Surface `"Find visually similar"`, `"Crop region search"`, and `"Filter by color swatch"` strictly via **Selection Bar / Inspector** and **PromptBar** (`color:#c94228`, `similar:<selected>`). Never add an always-on AI sidebar.

---

## 4. Chosen Approach vs. Rejected Alternatives

- **Chosen**:
  - **Tier 1 (Zero-ML Instant Value, Works 100% Offline in Browser)**: Deterministic OKLab 5-swatch palette extraction + aspect-ratio/luminance/contrast descriptors + exact region crop extraction (`INV-014`) in a Media Worker.
  - **Tier 2 (Opt-In Local Visual/Semantic Embeddings)**: Single lazy-loaded quantized vision model (e.g., `SigLIP` int8/fp16 via ONNX Runtime WebGPU/WASM in a dedicated Worker, unloaded after `60 s` idle) with exact contiguous `Float32Array`/`Int8Array` scan up to `50,000` items (`ADR-06`), pivoting to HNSW/IVF beyond `50,000`, and optional DirectML/CUDA acceleration on Windows RTX 5060 (`LOCAL_CHECKS.md`).
- **Rejected**: Cloud vision APIs by default (violates private local-first rule); HNSW at `< 50k` items; stuffing vectors onto `ReferenceItem`.

---

## 5. Dependencies, Budgets, Failure Cases & Release Criteria

- **Dependencies**: Phase 00A (`VaultPort`, `BlobRecord` SHA-256, `posterAssetSha256`) + Phase 00B (`CapabilityModule`, Search Worker, `ImageBitmap` LRU).
- **Budgets**: `0 kB` added to initial boot chunk (`INV-024`); model download opt-in with explicit byte size disclosure; search p95 `<= 25 ms` at `10k` items (`< 50 ms` at `100k` via HNSW); peak browser worker RAM `<= 1.2 GB`; pan/drag frame drops during background indexing = `0`.
- **Failure Cases**: WebGPU unavailable (graceful fallback to WASM SIMD or OKLab-only mode); model download interrupted (resumable/clean abort without corrupting vault); mismatched `modelId` comparison (explicit error + background re-index prompt); out-of-bounds crop rectangle (clamped strictly to `[0, naturalWidth] × [0, naturalHeight]`).

---

## 6. Concrete Replacement Wording (Keyed to Original Headings)

### ## Interaction
Keep creative search inside the existing PromptBar and selection-revealed Inspector with zero permanent sidebars. Users can extract a deterministic OKLab color palette for any image or video poster, drag a bounded crop region inside Inspector to search by detail (`"Find similar to crop"`), filter by swatch/luminance/aspect ratio, or run opt-in local visual/semantic similarity queries. Model downloads never occur silently: first-time activation displays exact local model size and allows staying in zero-ML OKLab/lexical mode. Search results highlight and fly-to matching items cleanly without mutating user layout unless the user explicitly invokes an undoable `"Arrange similarity cluster"` action.

### ## Implementation order
1. Register lazy `01-creative-intelligence` `CapabilityModule` (`0 kB` boot cost) and normalized `embeddings` + `color_extracts` capability stores keyed by `(itemId, modelId, version, cropId)`.
2. Build deterministic off-main-thread **OKLab palette extraction** + bounded crop geometry utilities (`INV-014`) in a dedicated Media/Search Worker.
3. Build worker-hosted **exact Float32/Int8 cosine scan** (`<= 50,000` vectors, `< 20 ms` p95 at 10k) with strict `modelId` provenance guards and hybrid lexical+visual RRF ranking.
4. Add opt-in quantized local vision encoder (ONNX Runtime WebGPU with WASM fallback; single active model; automatic `60 s` idle unload) and reserve HNSW/IVF index switch for `> 50,000` vectors.
5. Expose native DirectML/CUDA worker backend interface for Windows RTX 5060 batch indexing (`LOCAL_CHECKS.md`).

### ## Acceptance tests
- **Crop Geometry (`INV-014` / `fixtures.json` `01`)**: Exact bounding-box clamping and aspect integrity across edge, out-of-bounds, and fractional coordinates.
- **Model Provenance (`INV-014`)**: Attempting to score a `384d` vector against a `512d` or different `modelId` index fails deterministically and triggers isolated per-model query/reindex.
- **Search Performance (`exp-01` gate)**: Exact top-20 cosine scan over `10,000 × 384d` vectors completes in `<= 25 ms` p95 in Worker with `0` main-thread pan stutter during background indexing of 500 images.
- **Privacy & Graceful Degradation**: `0` external API calls during indexing or query (after optional local model weights fetch); when WebGPU/model is disabled, OKLab palette & lexical search remain 100% functional.
- **Memory Discipline**: Verify worker releases model session after `60 s` idle; measure RTX 5060 batch indexing throughput & VRAM peak in `LOCAL_CHECKS.md`.

### ## Release boundary
Browser Preview v1 ships deterministic OKLab color search, crop-region matching, exact worker cosine search (`<= 50k` vectors), and opt-in single-model WebGPU/WASM embeddings with idle unloading. Desktop Sidecar v2 adds RTX 5060 DirectML/CUDA batch indexing and HNSW/IVF scaling for `50k–1M` assets. Zero cloud inference is enabled by default.

### ## Engineering references
- `docs/audit/RESEARCH.md` (§3 Visual Embeddings, ANN & ONNX Web Limits)
- `docs/audit/PERFORMANCE.md` (§3 Vector Search Benchmark, §5 16 GB RAM Budget)
- `docs/audit/DECISIONS.md` (`ADR-06`)
- `docs/audit/INVARIANTS.md` (`INV-014`, `INV-024`)
- `docs/audit/LOCAL_CHECKS.md` (RTX 5060 ONNX DirectML/WebGPU check)
