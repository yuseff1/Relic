# Relic — Executive Engineering Assessment

**Audit Date**: 2026-12-12
**Audited Target**: Relic codebase + all 11 capability briefs (`docs/capabilities/00–10`) + `ENGINEERING.md`, `LOOP.md`, `PROGRESS.md`, `fixtures.json`, and root rules.
**Repo Integrity**: **Zero production or planning files were modified**; all deliverables live strictly inside `docs/audit/`.

---

## 1. Bottom-Line Verdict

**Is Relic's roadmap sound?**
**Yes — the architectural vision and mathematical rigor in `fixtures.json` (`10/10` oracles verified) are unusually strong.** Relic can genuinely become a fast, private, darkroom spatial studio that scales into personal software.

**Is `00-foundation` ready to build Capabilities `01–10` on top of today?**
**NO — `REQUIRES REDESIGN` (Phase `00A` + `00B`) BEFORE starting any capability `01–10`.**
Direct code inspection, fault-injection experiments (`exp-00`), scaling benchmarks (`exp-01`), and live browser testing (`exp-03`) reproduced **3 P0 and 6 P1 structural defects** in the current foundation:

1. **Data Integrity & History Corruption (P0 — `CS-01`, `CS-02`, `CS-03`)**: `commitMutation` records Undo history *before* storage resolves and fails to roll back history on error (Undo → Redo **resurrects uncommitted failed saves**, `reproduced here`). Every edit—including every Inspector keystroke—deletes and rewrites all `N` rows in IndexedDB without a write queue (`10,500.7×` write amplification at 10k items).
2. **Privacy Leakage & SSRF Gap (P0 — `CS-05`, `CS-11`)**: Pasting any URL silently `POST`s it to `/api/capture-url` (reproduced live on a Pinterest pin URL, which also saved raw numeric title `"123456789012345678"`). The server fetcher has a DNS-rebinding TOCTOU window (`dns.lookup` without IP pinning).
3. **Broken Local Media & Hash Collisions (P1 — `CS-04`, `CS-07`, `CS-08`)**: Uploaded local videos save then discard `posterAssetId`, causing `CanvasEngine` to render blank gray rectangles; blob fingerprinting truncates SHA-256 to 96 bits with a sampled 32-bit FNV fallback that collided on two distinct 64 KB files (`65536-26f8edc5`); deleted items never GC blobs; JSON export base64-encodes the whole vault in RAM.
4. **10k–100k Scaling Cliffs (P1 — `CS-06`, `CS-09`)**: Full-array history clones burn `778.7 MB` at 10k items (`~7.8 GB` OOM at 100k); `SpatialIndex.rebuild` takes `311.5 ms` (`149 MB` heap) at 100k; `CanvasEngine.tick()`'s `O(N)` alpha loop takes `33.6 ms` med / `229.3 ms` p95 at 100k; even an empty search (`''`) takes `46.3 ms` at 100k.
5. **Live UI/A11y & Bundle Regressions (P1 — `CS-10`, `UI-01`–`UI-06`)**: Main JS grew `+282 kB` to `1,038.65 kB` (+ `3.96 MB` static demo JPEGs) due to `liquid-glass` barrel imports; 5 separate WebGL Liquid Glass canvases cause pan jitter (`133.2 ms` p95 in SwiftShader; hardware check routed to RTX 5060); Selection Bar slices item captions; Inspector bleeds canvas text into Notes; `1280×720` initial fit (`85%`) overlaps PromptBar; Escape from Inspector drops focus to `BODY`; Save Popover lacks `tablist`/`tab` ARIA.

---

## 2. Capability-by-Capability Verdict Table (`00–10`)

| Phase | Capability | Verdict | Core Reason & Key Condition | Audit Link |
| --- | --- | --- | --- | --- |
| **00** | Foundation | **`REQUIRES REDESIGN`** | Split into **00A** (patch IDB, commit-before-history, full SHA-256, zero-network paste, video poster, `UI-01`–`UI-09`, bundle `<= 450 kB`) & **00B** (R-tree, `activeAnimations`, Worker search, `VaultItem`/`CapabilityModule`, SQLite-OPFS). | [`capabilities/00-foundation.md`](capabilities/00-foundation.md) |
| **01** | Creative Intelligence | **`APPROVED WITH CONDITIONS`** | Add `modelId` provenance (`INV-014`), OKLab deterministic Tier 1, exact scan `< 50k` (`8.55 ms` @ 10k) before HNSW, single-model `60 s` idle unload (`wasm32` 4 GB cap). | [`capabilities/01-creative-intelligence.md`](capabilities/01-creative-intelligence.md) |
| **02** | Design Playground | **`APPROVED WITH CONDITIONS`** | Strict pre-rounding WCAG 2.2 (`#777777/#ffffff` = `4.4781` fails AA), APCA advisory-only, CSS Color 4 OKLCH gamut mapping, DTCG export. Great Wave 2 early ship! | [`capabilities/02-design-playground.md`](capabilities/02-design-playground.md) |
| **03** | Video Intelligence | **`REQUIRES EXPERIMENT`** | Fix `CS-04` first; enforce VFR microsecond PTS + half-open `[startUs, endUs)`; split Browser Preview (`H.264/VP9/AV1`) from Windows RTX 5060 sidecar (`FFmpeg` + `whisper.cpp`). | [`capabilities/03-video-intelligence.md`](capabilities/03-video-intelligence.md) |
| **04** | Content Studio | **`APPROVED WITH CONDITIONS`** | Immutable citation snapshots with orphan handling (`INV-017`), 100% offline deterministic Markdown/asset bundle export, coalesced typing patches. Great Wave 2 early ship! | [`capabilities/04-content-studio.md`](capabilities/04-content-studio.md) |
| **05** | Website Studio | **`REQUIRES REDESIGN`** | Ban `sandbox="allow-scripts allow-same-origin"` (`INV-018`); default to offline static `sandbox=""` + zero-beacon CSP; lead with SingleFile `.html` + MV3 Clipper instead of fighting Cloudflare/bot walls. | [`capabilities/05-website-studio.md`](capabilities/05-website-studio.md) |
| **06** | Research | **`APPROVED WITH CONDITIONS`** | Keep exemplary grounded abstention (`INV-019`); add W3C `TextQuoteSelector` + `PageRect`, PDF.js multi-column order + scanned-PDF honesty, `RRF (k=60)`, and indirect prompt-injection isolation. | [`capabilities/06-research.md`](capabilities/06-research.md) |
| **07** | Codebase Explorer | **`APPROVED WITH CONDITIONS`** | Pair TS Compiler API (barrel re-exports) + Tree-sitter (multi-lang) + iterative Tarjan SCC (`INV-020`); default to collapsed directory clusters; cap Browser Preview at `<= 2.5k` files, live watch on Windows sidecar. | [`capabilities/07-codebase-explorer.md`](capabilities/07-codebase-explorer.md) |
| **08** | Decisions | **`APPROVED`** | Soundest math in the roadmap (fixed-anchor MAVT, intervals, crossover, decoy invariance verified); add visible swing-weight anchor spans and explicit out-of-range flags. Great Wave 2 early ship! | [`capabilities/08-decisions.md`](capabilities/08-decisions.md) |
| **09** | Finance | **`APPROVED WITH CONDITIONS`** | Blocked on Phase 00A (`INV-001`–`INV-008`); add ISO 4217 exponents (`JPY:0`, `KWD:3`), largest-remainder splits, OWASP CSV formula escaping (`INV-022`), and occurrence-indexed duplicate import safety. | [`capabilities/09-finance.md`](capabilities/09-finance.md) |
| **10** | Software Generation | **`DEFER`** | Move to final wave after typed domain payloads exist; redesign into **Tier 1 Declarative Reactive Lenses** (zero arbitrary JS) → **Tier 2 Opaque-Origin OCAP Sandboxed Widgets** (`INV-023`). | [`capabilities/10-software-generation.md`](capabilities/10-software-generation.md) |

---

## 3. Five Highest-Leverage Changes to Make Right Now

1. **Hold Capabilities `01–10` and execute Phase `00A` first** (`IMPLEMENTATION_ORDER.md` §3): Eliminating `CS-01`–`CS-08`, `CS-10`, `CS-11`, and `UI-01`–`UI-09` neutralizes >70% of cross-capability failure chains (`RISKS.md` §2).
2. **Normalize `VaultItem` vs. `CapabilityPayload` and enforce `0 kB` boot cost for `01–10`**: Stop `ReferenceItem` and `App.tsx` (already 1,246 lines) from turning into an unmaintainable god-object (`ARCHITECTURE.md` §4, §8).
3. **Preserve the owner's monochrome Liquid Glass aesthetic while fixing its runtime cost**: Prune the 38-file `liquid-glass/` barrel imports (`1,038 kB → <= 450 kB` JS), lazy-load Demo JPEGs (`3.96 MB`), throttle/consolidate backdrop resampling during active pan, and benchmark directly on your RTX 5060 (`LOCAL_CHECKS.md`).
4. **Reorder execution into Waves (`00A → 00B → [02, 08, 04, 09] → [01, 05] → [06, 07] → 03 → 10`)**: Ship fast, zero-sidecar deterministic wins immediately after Foundation instead of stalling on native video/GPU pipelines.
5. **Upgrade `LOOP.md` & `fixtures.json` from static presence checks to hard automated gates**: Enforce bundle budgets, fault-injection undo tests, zero-network URL paste, and live Playwright HUD/a11y assertions (`VERIFICATION.md`, `AGENT_WORKFLOW.md`).
