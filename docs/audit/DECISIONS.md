# Relic — Architectural Decision Register (ADRs)

Every major architectural fork across capabilities `00–10` is recorded here with the **chosen path**, **strongest rejected alternatives**, **strongest counterargument against the choice**, **evidence quality vs. confidence**, and **explicit reversal conditions**.

---

## ADR-01: Storage Engine Progression — IndexedDB Patch Store → SQLite WASM (OPFS) → Native Desktop Vault
- **Decision**: Ship **Phase 00A** by upgrading IndexedDB to a serialized, revisioned, single-record patch store with streaming backup and blob refcounting; migrate to **SQLite WASM + OPFS** (`SyncAccessHandle` in a Worker) before enabling Capabilities `01 / 06 / 09` at scale (`>15k` items); isolate both behind `VaultPort` so the future Windows desktop shell plugs in native SQLite WAL + local vault directory cleanly.
- **Rejected Alternatives**:
  1. *Keep `replaceWorkspaceReferences` (full delete + rewrite)* — Disqualified (`10,500.7×` write amplification at 10k items, `reproduced here`).
  2. *Jump directly to SQLite WASM + OPFS in Phase 00A* — Risky for immediate browser preview because OPFS `SyncAccessHandle` requires a Dedicated Worker and `SharedArrayBuffer` / COOP+COEP headers can break iframe embeds (including AI Studio preview) or third-party assets if misconfigured.
  3. *Cloud database (Firebase/Postgres)* — Explicitly violates `GEMINI.md` and Relic's local-first private library guarantee.
- **Strongest Counterargument**: Maintaining an IndexedDB patch adapter first means writing one temporary storage implementation before SQLite WASM.
- **Reversal Condition**: If COOP/COEP-free SQLite WASM (`wa-sqlite` with `OPFSCoopSyncVFS` or `IDBBatchAtomicVFS`) passes 100% of our fault-injection & reload tests inside the AI Studio preview iframe with `<150 kB` gzip overhead and `<15 ms` p95 patch commit, skip IndexedDB patch evolution and adopt SQLite WASM directly in Phase 00B.
- **Evidence**: `reproduced here` (`exp-00`, `exp-01`) + `externally supported` (`RESEARCH.md` §1.2). **Confidence**: High.

---

## ADR-02: Undo/Redo & Persistence Model — Revisioned Inverse Op-Log vs. Full Snapshots vs. CRDTs
- **Decision**: Replace full-array deep-clone snapshots (`src/core/history.ts`) with a **single-writer revisioned inverse `PatchOp[]` log**, committed **strictly after** storage transaction completion (`INV-001`). Do **not** adopt CRDTs (Yjs/Automerge) for a single-user private library.
- **Rejected Alternatives**:
  1. *Full-array deep clone snapshots (current)* — Disqualified (`778.7 MB` RAM at 10k items; `223 ms`/edit + OOM at 100k, `reproduced here`).
  2. *CRDT document (Yjs / Automerge)* — Adds memory overhead (tombstones + Lamport/vector clocks), complicates transactional relational tables (`09` financial double-entry ledger, `08` MAVT invariants), and solves multi-writer real-time sync Relic does not need.
- **Strongest Counterargument**: If Relic later adds multi-device offline sync, a single-writer op-log requires deterministic per-field LWW or rebase merge logic.
- **Reversal Condition**: Revisit CRDTs **only** if the owner explicitly adds real-time multi-user multiplayer editing on the same canvas. Even then, keep `09` Finance strictly ledger/event-sourced rather than CRDT-merged.
- **Evidence**: `reproduced here` (`exp-00`, `exp-01`) + `externally supported` (`RESEARCH.md` §1.1). **Confidence**: High.

---

## ADR-03: Content Identity & Deduplication — Full 256-bit SHA-256 Everywhere
- **Decision**: Compute full **256-bit SHA-256 (64 lowercase hex chars)** via `crypto.subtle.digest('SHA-256', ...)` with a pure-TS RFC 6234 streaming SHA-256 fallback when `crypto.subtle` is absent (non-HTTPS contexts). Remove the 96-bit truncation and the sampled 32-bit FNV-1a fallback (`CS-07`).
- **Rejected Alternatives**:
  1. *Current 96-bit truncated SHA-256 + 32-bit sampled FNV-1a* — Disqualified (reproduced silent collision `65536-26f8edc5` between two distinct 64 KB files in `exp-00`).
  2. *BLAKE3 WASM* — Faster for multi-GB video files on desktop, but adds WASM bundle weight for browser preview; standard SHA-256 is hardware-accelerated in WebCrypto and natively interoperable with git/manifests/Windows `Get-FileHash`.
- **Strongest Counterargument**: WebCrypto `crypto.subtle.digest` buffers the full ArrayBuffer in RAM; hashing a 2 GB video file in-browser via WebCrypto would spike RAM.
- **Reversal Condition**: For files `> 64 MB`, stream-hash in `4 MB` chunks via a pure-TS/WASM incremental SHA-256 (or native sidecar SHA-256 on Windows desktop) so peak hashing RAM stays `<= 16 MB`.
- **Evidence**: `reproduced here` (`exp-00`). **Confidence**: High.

---

## ADR-04: Network & URL Capture Policy — Local Link-Only Default, Explicit Opt-In Hydration
- **Decision**: Pasting or saving a URL **immediately saves a local canonical link with zero outbound network requests**. Fetching page metadata, OpenGraph images, or archiving remote media requires explicit user action (`"Fetch preview"` / `"Archive copy"`) or an explicit per-domain allow rule—and blocks private/localhost/RFC-1918 IPs with DNS IP pinning (`CS-05`, `CS-11`).
- **Rejected Alternatives**:
  1. *Auto-fetch every pasted URL via `/api/capture-url` (current)* — Disqualified: leaks private/intranet/auth-token URLs to outbound servers (`reproduced here` with Pinterest pin URL), slows offline capture, and breaks undo coherence (`recordHistory: false`).
  2. *Never allow preview fetching* — Degrades visual library value when the user intentionally wants to archive a public image URL.
- **Strongest Counterargument**: Users accustomed to Are.na / Pinterest expect pasted image links to automatically show a thumbnail.
- **Reversal Condition**: The owner may optionally enable a clearly labeled user setting `"Auto-fetch public image previews"` (**default OFF** in Phase 00 per `00-foundation.md` privacy rule), still strictly excluding localhost, private IPs, and URLs containing credential/token query params.
- **Evidence**: `reproduced here` (`exp-03`) + `docs/capabilities/00-foundation.md`. **Confidence**: High (subject to owner UX preference on opt-in default).

---

## ADR-05: Spatial Rendering & Liquid Glass — Canvas 2D + Incremental R-Tree → WebGL2 Tile Pyramid (>1,500 Visible), Throttled Liquid Glass
- **Decision**:
  1. Keep **Canvas 2D** for `0 – 1,500` visible items, replacing `SpatialIndex` full rebuilds (`311.5 ms` at 100k) with an incremental R-tree (`rbush`) and `itemAlpha` full sweep (`33.6 ms` median / `229.3 ms` p95) with `activeAnimations: Set<string>`.
  2. Evolve to **WebGL2 instanced quads + spatial overview tile pyramid** when zoomed-out visible item counts exceed `1,500` or total workspace exceeds `50k` items.
  3. **Preserve the owner-approved Liquid Glass visual appearance**, but remove unused 38-file barrel imports (`CS-10`) and throttle/freeze live WebGL backdrop readback during active pan/zoom (`UI-06`), re-sampling crisp refraction on settle.
- **Rejected Alternatives**:
  1. *Rewrite entire canvas in WebGL2/WebGPU immediately in Phase 00* — Premature complexity; crisp high-DPI canvas typography (`Ag` specimens, article cards, tables) is notoriously harder in raw WebGL than Canvas 2D.
  2. *Remove Liquid Glass completely* — Violates explicit owner direction (*"dont change the liquid glass i like it how it is now. but its slow"*).
- **Strongest Counterargument**: Freezing Liquid Glass refraction during fast pan slightly softens real-time refraction while dragging, though crisp refraction restores immediately upon settle (`~100 ms`).
- **Reversal Condition**: If RTX 5060 desktop profiling (`LOCAL_CHECKS.md`) confirms a single shared WebGL2 Liquid Glass compositor hits `<= 8 ms` p95 frame time during active pan at 144 Hz, keep live refraction active on hardware-accelerated GPUs and throttle only when frame time exceeds `12 ms` (adaptive quality).
- **Evidence**: `reproduced here` (`exp-01`, `exp-03`) + `owner judgment`. **Confidence**: High.

---

## ADR-06: Vector Search Architecture (Cap 01 / 06) — Exact Typed-Array Scan (<50k) → HNSW / IVF (>50k)
- **Decision**: Use **exact Float32 / Int8 quantized cosine similarity** over a contiguous `TypedArray` inside a dedicated Search Worker for up to `50,000` vectors (`8.55 ms` median / `15.29 ms` p95 at `10k × 384d`; `11.26 ms` at `10k × 512d`, `reproduced here`). Adopt **HNSW / Disk-backed IVF** only beyond `50,000` vectors.
- **Rejected Alternatives**:
  1. *Ship HNSW in MVP for <10k items* — Unnecessary complexity, graph memory overhead (~2× vector bytes), tricky deletion tombstones, and recall degradation vs 100%-recall exact scan that already runs in `<12 ms`.
  2. *Exact JS scan at 100k–1M items* — Disqualified (`106 ms` at `100k × 512d`; `>1,000 ms` + `1.95 GB` RAM at `1M`, `reproduced here` + `analytical estimate`).
- **Strongest Counterargument**: Exact scan scales linearly `O(N·D)` and cannot support instant keystroke-by-keystroke search past `~50k` items.
- **Reversal Condition**: Switch to worker-hosted HNSW (`usearch` / `hnswlib-wasm` or native `sqlite-vec` / `usearch` on desktop) as soon as indexed vector count crosses `50,000` or p95 search latency exceeds `50 ms`.
- **Evidence**: `reproduced here` (`exp-01`) + `externally supported` (`RESEARCH.md` §3.2). **Confidence**: High.

---

## ADR-07: Color Contrast Standard (Cap 02) — WCAG 2.2 Strict Pre-Rounding Primary, APCA Advisory Only
- **Decision**: Compute **WCAG 2.2 relative luminance contrast** strictly **before rounding** (so `#777777` on `#ffffff` = `4.4781:1` FAILS AA `4.5:1`, verified in `exp-02`) as the authoritative pass/fail standard. Display **APCA (`Lc`)** strictly as an **advisory / experimental metric**, never as a normative compliance gate.
- **Rejected Alternatives**:
  1. *Treat APCA as normative pass/fail* — Disqualified: WCAG 3 / APCA remains a W3C Working Draft (`RESEARCH.md` §4.2), subject to formula changes and not legally/regulatorily normative.
  2. *Round WCAG ratios to 1 decimal before checking `>= 4.5`* — Disqualified: false-passes `#777777/#ffffff` (`4.4781` rounds to `4.5`).
- **Strongest Counterargument**: APCA is perceptually superior for dark-mode interfaces like Relic's `#101010` darkroom.
- **Reversal Condition**: Promote APCA to co-normative only when W3C publishes WCAG 3.0 as a W3C Recommendation.
- **Evidence**: `reproduced here` (`exp-02`) + `externally supported` (`RESEARCH.md` §4.2). **Confidence**: High.

---

## ADR-08: Video Processing Boundary (Cap 03) — Browser Preview (WebCodecs / RVFC) vs. Native Desktop Sidecar (FFmpeg + `whisper.cpp`)
- **Decision**: In browser preview, support only Chromium-decodable codecs (`H.264`, `VP9`, `AV1` where supported) using **microsecond PTS (`VideoFrame.timestamp`)** and **half-open intervals `[startUs, endUs)`** with explicit VFR handling; require the **Windows native sidecar (`FFmpeg` + `whisper.cpp` CUDA/DirectML on RTX 5060)** for full transcoding, HEVC/ProRes, accurate frame-level scene detection on large files, and fast local transcription.
- **Rejected Alternatives**:
  1. *FFmpeg.wasm for full 4K/long-form video indexing in browser* — Disqualified: hits `wasm32` 4 GB ceiling, lacks hardware NVDEC/NVENC on RTX 5060, and runs 10–30× slower than native FFmpeg (`RESEARCH.md` §5.2).
  2. *Constant-FPS frame numbering (`frame = t * fps`)* — Disqualified: breaks silently on VFR screen recordings & phone videos (`exp-02` oracle `03`).
- **Strongest Counterargument**: Splitting browser preview from desktop sidecar means full Cap 03 workflows cannot run purely inside AI Studio's web preview.
- **Reversal Condition**: None until browsers expose universal hardware transcoding and >4 GB WASM64 memory safely across platforms.
- **Evidence**: `reproduced here` (`exp-02`) + `externally supported` (`RESEARCH.md` §5.1–5.3). **Confidence**: High.

---

## ADR-09: Codebase Indexing Engine (Cap 07) — TypeScript Compiler API for TS/JS Semantics + Tree-sitter for Multi-Language Syntax
- **Decision**: Use the **TypeScript Compiler API** (type/symbol/module resolution, barrel re-exports, path aliases) for TS/JS projects and **Tree-sitter** for fast incremental multi-language syntax parsing (Python, Rust, Go, C++), paired with deterministic **Tarjan Strongly Connected Components** for circular dependency detection (`exp-02` oracle `07`).
- **Rejected Alternatives**:
  1. *Regex import scraping* — Fails on `export { a } from './b'`, dynamic imports, comments, and `tsconfig.json` `paths`.
  2. *Tree-sitter alone* — Cannot resolve barrel re-exports, TypeScript path mappings, or cross-file type edges accurately (`RESEARCH.md` §8.2).
- **Strongest Counterargument**: TS Compiler API is heavier in browser preview than Tree-sitter WASM.
- **Reversal Condition**: Run TS Compiler API lazily in a dedicated Worker (or desktop sidecar for >10k-file monorepos), falling back to Tree-sitter syntactic import graph only when `tsconfig.json` is absent or language is non-TS/JS.
- **Evidence**: `reproduced here` (`exp-02`) + `externally supported` (`RESEARCH.md` §8.1–8.2). **Confidence**: High.

---

## ADR-10: Decision Modeling Math (Cap 08) — Fixed-Anchor MAVT + Swing Weighting Over Pairwise AHP
- **Decision**: Use **Multi-Attribute Value Theory (MAVT)** with **explicit fixed `[minAnchor, maxAnchor]` scales per criterion**, **swing weighting** (explicitly conditioned on each criterion's anchor span), **interval uncertainty propagation**, and **exact weight-crossover sensitivity** (`exp-02` oracle `08`). Never normalize scores dynamically against the current alternative set (`min(alternatives)..max(alternatives)`).
- **Rejected Alternatives**:
  1. *Dynamic min-max normalization across current options / Classic AHP* — Disqualified: vulnerable to **rank reversal** when a decoy/irrelevant option is added or removed (`RESEARCH.md` §9.1 — Belton & Gear 1983).
  2. *Unanchored 1–10 Likert sliders without swing ranges* — Conflates criterion importance with range width.
- **Strongest Counterargument**: Fixed anchors require the user to define realistic best/worst bounds up front.
- **Reversal Condition**: Offer sensible domain presets for anchor bounds, while keeping fixed-anchor invariance non-negotiable.
- **Evidence**: `reproduced here` (`exp-02`) + `externally supported` (`RESEARCH.md` §9.1–9.2). **Confidence**: High.

---

## ADR-11: Financial Arithmetic & Storage (Cap 09) — Integer Minor Units (`BigInt`) + ISO 4217 Currency Registry
- **Decision**: Represent every monetary value as `{ amountMinor: bigint, currency: Iso4217Code }` (serialized as decimal string in JSON/SQLite), using ISO 4217 minor-unit exponents (`USD: 2`, `JPY: 0`, `KWD: 3`) and **never** IEEE-754 `number` floats. Parse CSVs strictly per **RFC 4180** and sanitize exports against **OWASP CSV Injection**.
- **Rejected Alternatives**:
  1. *JavaScript `number` dollars/cents (`0.1 + 0.2 !== 0.3`)* — Disqualified: accumulates silent rounding drift and fails reconciliation conservation.
  2. *Hardcoded `× 100` cents assumption* — Fails immediately on zero-decimal (`JPY`, `KRW`) and 3-decimal (`KWD`, `BHD`, `OMR`) currencies.
- **Strongest Counterargument**: `BigInt` requires explicit string serialization for JSON and IndexedDB/SQLite portability.
- **Reversal Condition**: Never reverse; integer minor units + explicit rounding policy (e.g., half-even / largest-remainder split allocation) are non-negotiable financial engineering invariants.
- **Evidence**: `reproduced here` (`exp-02`) + `externally supported` (`RESEARCH.md` §11.1–11.3). **Confidence**: High.

---

## ADR-12: Software Generation Scope (Cap 10) — Declarative Reactive Views First → OCAP Sandboxed Widgets, Never Unconstrained Arbitrary Codegen
- **Decision**: Phase 10 ships in two strict tiers:
  - **Tier 1 (Default)**: Declarative, schema-validated **Canvas Views / Live Lenses** (inspired by Ink & Switch *Potluck* & *Cambria*) over typed Relic items—zero arbitrary JS execution, instant undo, zero XSS/sandbox escape surface.
  - **Tier 2 (Opt-In Custom Widgets)**: Sandboxed **opaque-origin `sandbox="allow-scripts"` iframe** (NEVER `allow-same-origin`) with strict **Object-Capability (OCAP)** `MessageChannel` grants (`default deny`, scoped per workspace/item, user-revocable, zero ambient network).
- **Rejected Alternatives**:
  1. *`eval()` / `new Function()` / same-origin `sandbox="allow-scripts allow-same-origin"`* — Disqualified: total vault compromise (any generated widget can wipe IndexedDB/OPFS or exfiltrate private user data, `RESEARCH.md` §12.2).
  2. *Prompt-to-full-stack-arbitrary-app generator* — Unverifiable, fragile, impossible to migrate safely across schema versions.
- **Strongest Counterargument**: Tier 1 declarative views are less expressive than arbitrary React/NPM codegen.
- **Reversal Condition**: Expand Tier 2 capability surface incrementally (e.g., read-only canvas query → scoped write with diff preview) only after the OCAP permission broker and opaque-origin isolation pass adversarial escape tests (`INV-024`).
- **Evidence**: `reproduced here` (`exp-02`) + `externally supported` (`RESEARCH.md` §12.1–12.3). **Confidence**: High.
