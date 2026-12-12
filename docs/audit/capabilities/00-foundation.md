# Capability Audit — `00-foundation`

**Source Brief**: [`docs/capabilities/00-foundation.md`](../../capabilities/00-foundation.md)
**Verdict**: **`REQUIRES REDESIGN`** *(Specifically: harden Phase 00A/00B architecture before opening ANY Phase 01–10 work; current codebase has 3 P0 and 6 P1 defects reproduced here).*

---

## 1. Present Behavior (`reproduced here`)

- **Optimistic History Corruption (`CS-01`, P0)**: `src/App.tsx:338-384` (`commitMutation`) appends to `historyRef` / `history` *before* awaiting `relicStorage.replaceWorkspaceReferences`, and `catch` (line 363) restores `items` without rolling back `history`. Reproduced in `exp-00`: failing op #17 leaves `51` history entries and Undo → Redo resurrects the uncommitted item (`undoRedoResurrectionReproduced: true`).
- **Full-Workspace Rewrite & Keystroke Storms (`CS-02`, `CS-03`, P0)**: `src/core/storage.ts:154-179` (`replaceWorkspaceReferences`) deletes all rows for a workspace and re-inserts all `N` rows per edit without a write queue or revision guard (`10,500.7×` write amplification at 10k items = `5.10 MB` rewritten per drag). `src/App.tsx:1144-1154` (`handleUpdateItem`) calls `commitMutation` on every single Inspector keystroke.
- **Ambient Outbound Network Fetch (`CS-05`, P0) & Numeric Pin Title (`CS-13`, P2)**: `src/App.tsx:475-638, 729` (`hydrateUrlReference`) automatically `POST`s every pasted URL to `/api/capture-url` (reproduced live in `exp-03` with `https://www.pinterest.com/pin/123456789012345678/`, which fired an unprompted `POST` and saved `title: "123456789012345678"`). Also commits hydrated image with `{ recordHistory: false }`, losing it on Undo → Redo.
- **Broken Local Video Rendering (`CS-04`, P1)**: `src/App.tsx:802-852` extracts and stores `posterAssetId`, then discards it; `src/canvas/CanvasEngine.ts:1276` (`drawVideoItem`) passes `item.assetId` (`.mp4`/`.webm`) to `new Image()`, rendering a blank gray card.
- **Full-Array Clone History OOM (`CS-06`, P1)**: `src/core/history.ts:21-52` deep-clones the entire `ReferenceItem[]` array twice per entry (cap 80) → `778.7 MB` RAM at 10k items; `223 ms`/edit + ~`7.8 GB` OOM at 100k (`exp-01`).
- **Hash Truncation & Collision (`CS-07`, P1)**: `src/core/capture.ts:268-288` (`computeBlobFingerprint`) truncates SHA-256 to 96 bits and falls back to sampled 32-bit FNV-1a (reproduced identical key `65536-26f8edc5` for two distinct 64 KB files in `exp-00`).
- **Unbounded Blobs & Base64 Export Crash (`CS-08`, P1)**: Deleting items never GCs `STORE_ASSETS`; `exportLibrarySnapshot` concatenates every base64 asset into one JS string.
- **Main-Thread `O(N)` Scaling Cliffs (`CS-09`, P1)**: `SpatialIndex.rebuild` = `33.7 ms` @ 10k / `311.5 ms` @ 100k (`149.1 MB` heap); `CanvasEngine.tick()` alpha loop = `33.6 ms` med / `229.3 ms` p95 @ 100k; `runLocalSearch('')` = `46.3 ms` @ 100k (`exp-01`).
- **Bundle Bloat (`CS-10`, P1)** & **DNS Rebinding (`CS-11`, P2)**: Main JS grew to `1,038.65 kB` (`+282 kB` from `liquid-glass` barrel imports) + `3.96 MB` static demo JPEGs; `mediaFetcher.ts:169-203` checks DNS without IP pinning.
- **Live UI/A11y Regressions (`UI-01`–`UI-09`, P1/P2)**: Selection Bar slices captions; Inspector backdrop bleeds canvas text into Notes; `1280×720` initial fit (`85%`) overlaps PromptBar; Inspector Escape drops focus to `BODY`; Save Popover lacks `tablist`/`tab` ARIA and pill lags; 5 WebGL Liquid Glass canvases cause `133.2 ms` p95 in SwiftShader (`exp-03`).

---

## 2. Missing Requirements & Mistaken Assumptions

- **Missing**: Explicit `VaultItem` vs. `CapabilityPayload` separation (so `01–10` don't bloat `ReferenceItem`); single-writer revisioned op-log; streaming backup/restore + blob refcount GC; DNS-pinned SSRF protection; `App.tsx` modularization (`<= 600` lines); bundle-size budget (`<= 450 kB` raw JS); and a formal **Phase 00A (correctness/UI/privacy/patch-IDB)** vs **Phase 00B (scale/R-tree/worker search/SQLite-OPFS)** split.
- **Mistaken Assumptions in Brief**:
  1. Assuming the existing IndexedDB + `history.ts` + `SpatialIndex` only needs minor cleanup — in reality, all three hit hard correctness or OOM cliffs by `10k` items.
  2. Treating browser storage as durably equivalent to desktop filesystem storage without explicit persistence warnings (`navigator.storage.persist()`) and streaming export.
  3. Assuming `tools/check-relic.mjs` certifies UI quality (it only checks static file presence).

---

## 3. Design & Data Implications

- **Data**: Introduce normalized `VaultItem` (with `posterAssetSha256`, `thumbAssetSha256`, `canonicalUrl`, `deletedAt`, `revision`), full 256-bit SHA-256 `BlobRecord` with refcount GC, and `OpLogEntry` (`forward`/`inverse` `PatchOp[]`).
- **UI**: Preserve the owner's monochrome Liquid Glass aesthetic; fix `UI-01`–`UI-09`, consolidate/throttle Liquid Glass backdrop resampling during pan (`UI-06`), and lock the 4-corner chrome ceiling (`DESIGN_REVIEW.md` §4).

---

## 4. Chosen Approach vs. Rejected Alternatives

- **Chosen**: Split into **Phase 00A** (commit-before-history `INV-001`, revisioned write queue + patch IndexedDB `INV-002`/`INV-003`, full SHA-256 `INV-004`, zero-network default paste `INV-006`, DNS IP-pinning `INV-007`, video poster persistence `INV-009`, blob GC + streaming backup `INV-008`, `UI-01`–`UI-09`, bundle pruning `INV-024`) followed by **Phase 00B** (incremental R-tree, `activeAnimations` set, off-main-thread search worker, thumbnail mipmaps, and SQLite WASM + OPFS evaluation).
- **Rejected**: (1) Keeping full-workspace rewrites; (2) jumping straight to CRDTs (`ADR-02`); (3) removing Liquid Glass (`ADR-05`).

---

## 5. Dependencies, Budgets & Release Criteria

- **Dependencies**: None — Phase 00A is the mandatory gate for **all** capabilities `01–10`.
- **Budgets**: Main JS `<= 450 kB` raw (`<= 140 kB` gzip); `0 kB` Demo JPEGs in boot chunk; single-item edit `<= 5` storage writes (`< 15 ms` p95); 80-op undo stack `< 2 MB` at 10k items; `0` idle rAF spins; `0` outbound network calls on default URL paste.
- **Release Criteria**: `INV-001` through `INV-013` and `INV-024` green across Layers 1–3, plus RTX 5060 Liquid Glass frame pacing verified via `LOCAL_CHECKS.md`.

---

## 6. Concrete Replacement Wording (Keyed to Original Headings)

### ## Interaction
Keep Relic's quiet monochrome Liquid Glass darkroom (`#101010` canvas, `#f2f2f2` ink, 4-corner floating chrome + center PromptBar). Capturing a URL saves a local canonical link immediately with zero outbound network calls and a human-readable fallback title (never raw numeric path IDs such as `123456789012345678`); preview hydration and remote archiving are explicit opt-in actions. Uploading a local video persists and renders its extracted poster frame on the canvas and across reload. Every toast confirmation fires only after durable storage commit. The Selection Bar clears the item caption band when flipped below a card; the Inspector uses an opaque/high-blur matte backing (`>= 0.92`) with a subtle bottom scroll fade so canvas text never bleeds into Notes and below-fold tags remain discoverable; Escape returns focus to the triggering control or canvas landmark; Save Popover modes expose proper `tablist`/`tab`/`aria-selected` semantics; initial fit stays strictly inside chrome safe margins across `360×800`, `640×360` (200% zoom), `1280×720`, and `1920×1080`, and viewport resize preserves canvas world-center visibility.

### ## Implementation order
1. **Phase 00A — Correctness, Privacy, Assets & Craft (Hard Blocker for 01–10)**:
   - Replace full-workspace IndexedDB writes with a single-writer, revision-checked patch store (`VaultPort`) and coalesced debounced typing/drag commits (`INV-001`, `INV-002`, `INV-003`).
   - Replace full-array deep-clone history with an inverse `PatchOp[]` log committed strictly *after* storage transaction resolution; prune selection/inspector state on Undo/Redo (`INV-001`, `INV-010`).
   - Upgrade blob identity to full 256-bit SHA-256 with a pure-TS RFC 6234 fallback, add tombstone-aware blob refcount GC, and replace base64 JSON export with streaming backup/restore (`INV-004`, `INV-008`).
   - Persist `posterAssetSha256` on local videos and block non-image blobs from `new Image()` (`INV-009`).
   - Make URL paste strictly local/zero-network by default; fix DNS-rebinding IP pinning on optional `/api/capture-url`; sanitize numeric URL fallback titles (`INV-005`, `INV-006`, `INV-007`).
   - Fix `UI-01`–`UI-09`, prune unused `liquid-glass` barrel exports, lazy-load Demo Studio JPEGs, and throttle/consolidate Liquid Glass backdrop resampling during active pan (`INV-012`, `INV-013`, `INV-024`).
2. **Phase 00B — Scale & Modular Capability Host (Before >15k Items or Cap 01/03/06)**:
   - Replace `SpatialIndex` string-keyed grid with an incremental R-tree, replace `CanvasEngine.tick()` `O(N)` alpha sweep with `activeAnimations: Set<string>`, add `<= 512 px` thumbnail mipmaps + `256 MB` `ImageBitmap` LRU, and move search indexing to a Web Worker (`INV-011`).
   - Extract normalized `VaultItem` + `CapabilityPayload` registry (`CapabilityModule`) out of `App.tsx` (`<= 600` lines shell) and benchmark SQLite WASM + OPFS behind `VaultPort`.

### ## Acceptance tests
- **Fault & Concurrency (`INV-001`, `INV-002`, `INV-003`)**: Inject storage failure on op #17 of 50 → assert `0` phantom history entries and Undo → Redo cannot resurrect failed save; move 1 item & type 20 chars at `10,000` items → assert `<= 5` storage record writes per transaction; run interleaved drag + hydration + undo → assert deterministic final revision.
- **Identity, Video & Backup (`INV-004`, `INV-008`, `INV-009`)**: Hash two 64 KB buffers differing at byte 1 with `crypto.subtle` disabled → assert distinct 64-hex SHA-256 digests; upload local `.mp4`/`.webm` → reload → assert non-blank poster pixels; delete items & flush tombstones → assert blob GC; streaming export → wipe → import → assert 100% SHA-256 parity.
- **Privacy & SSRF (`INV-006`, `INV-007`)**: Paste `https://www.pinterest.com/pin/123456789012345678/` and `https://private.internal/doc?token=secret` → assert `0` `/api/*` requests and non-numeric fallback title; mock DNS rebinding on optional `/api/capture-url` → assert `403` before socket connect.
- **UI, A11y & Budgets (`INV-011`, `INV-012`, `INV-013`, `INV-024`)**: Playwright bounding-box non-overlap & keyboard focus return across `360×800`, `640×360`, `1280×720`, `1920×1080`; `prefers-reduced-motion: reduce` = `0s`; main JS `<= 450 kB` raw / `<= 140 kB` gzip; RTX 5060 pan/zoom pacing logged in `LOCAL_CHECKS.md`.

### ## Release boundary
Phase 00A ships when `capture → place → inspect → reload → find` (including local video poster, link-only privacy, fault-safe undo, streaming backup, and zero UI/a11y regressions) passes all Layer 1–3 tests and RTX 5060 Liquid Glass pacing checks. Phase 00B ships when a `10,000`-item (and `100,000`-item synthetic) workspace meets `INV-011` and the lazy `CapabilityModule` contract is proven with `0 kB` boot regression. Native desktop filesystem vault packaging stays isolated behind `VaultPort` for Windows verification.

### ## Engineering references
- `docs/audit/CURRENT_SYSTEM.md` (`CS-01`–`CS-13`)
- `docs/audit/ARCHITECTURE.md` (§3–§6, `VaultPort`, `VaultItem`, `OpLogEntry`)
- `docs/audit/INVARIANTS.md` (`INV-001`–`INV-013`, `INV-024`)
- `docs/audit/DESIGN_REVIEW.md` (`UI-01`–`UI-09`)
- `docs/audit/PERFORMANCE.md` & `docs/audit/experiments/results/exp-00..03`
- `docs/audit/LOCAL_CHECKS.md` (Windows RTX 5060 GPU/Liquid Glass verification)
