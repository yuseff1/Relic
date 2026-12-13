# Relic · progress

Baseline for planning: 2599dd5. No roadmap capability has been certified. Existing partial functionality should be tested and reused. This file is the handoff between sessions.

Use Planned → Active → Verified. Use Blocked for a concrete missing dependency and record what would unblock it. If the first unfinished row is blocked, retest the blocker and finish independent work in the same row. Do not silently skip a row. One active row at a time. Reopen a verified row when its proof regresses.

| Brief | State | Next proof |
| --- | --- | --- |
| [00 · Trust the save](00-foundation.md) | Active | Local GPU pan/zoom pacing (`LOCAL_CHECKS.md`) and native desktop build verification |
| [01 · Creative intelligence](01-creative-intelligence.md) | Planned | Mark a detail and recover its source on a new search |
| [02 · Design playground](02-design-playground.md) | Planned | Derive an editable palette and export CSS |
| [03 · Video intelligence](03-video-intelligence.md) | Planned | Extract the verified frame at a cut |
| [04 · Content studio](04-content-studio.md) | Planned | Make three editable directions from one draft |
| [05 · Website studio](05-website-studio.md) | Planned | Rework a captured section at two widths |
| [06 · Research workspace](06-research.md) | Planned | Trace a claim back to a highlighted passage |
| [07 · Codebase explorer](07-codebase-explorer.md) | Planned | Trace one action from UI to storage |
| [08 · Decision workspace](08-decisions.md) | Planned | Explain how a change of priorities flips the result |
| [09 · Private finance](09-finance.md) | Planned | Reconcile an offline statement to the cent |
| [10 · Software generation](10-software-generation.md) | Planned | Compose a tool, change it and restore a previous version |

## Evidence

### 00 · Trust the save (Phase 00A + Phase 00B — Browser Preview Complete)

- **Implemented behavior**:
  - **Phase 00A (`INV-001`–`INV-010`, `INV-012`, `INV-013`, `INV-024`, `UI-01`–`UI-09`)**: Transactional `WorkspaceMutationController` with commit-before-history rollback, single-record IndexedDB patch commits with monotonic workspace `revision`, 350 ms debounced inverse-patch undo/redo with stale-selection pruning, pure-TS SHA-256 asset hashing, readable opaque-URL title derivation (`Pinterest pin`), zero-network default link save with explicit opt-in Inspector `"Fetch preview"`, IP-pinned public-host media fetcher with redirect validation, persisted video `posterAssetId` guard, streaming NDJSON v2 export/import with undo-safe blob GC, matte darkroom Inspector (`UI-02`), instant accessible Save `role="tablist"` (`UI-05`), deterministic Escape focus restoration (`UI-04`), and bottom scroll-fade cue (`UI-09`).
  - **Phase 00B (`INV-011`)**: Normalized `VaultItem`/`VaultPort` + capability probe, lazy `CapabilityRegistry`, incremental STR R-tree `SpatialIndex` (verified at 10k and 100k items), off-main-thread trigram search Web Worker with `O(1)` empty query, `CanvasEngine` `activeAnimations` set (`0` idle rAF spins) + `256 MB` mipmap `ImageBitmap` LRU cache, and modularized `src/App.tsx` (214 lines).
- **Skills applied & concrete decision**: Applied `better-ui`, `better-typography`, `better-colors`, `better-accessibility`, `better-layout`, `better-writing`, `better-motion`, `better-interface`, plus live Playwright visual inspection — caught and fixed unlayered `.lg-glass { display: block }` wrapping the toast pill (restored to 42 px single-row pill), raised `computeFitCamera` desktop `bottomSafe` to `204 px` so Demo Studio cards clear the Search pill, and widened the horizontal gap between `InspectorSheet` (352 px) and centered `PromptBar` (512 px) to an 8 px non-overlapping gutter at 1280×720.
- **Checks run**:
  - `npm test`: **30 / 30 passed** (`core.test.ts`, `phase00a.test.ts`, `phase00b.test.ts`, `mediaFetcher.test.ts`).
  - `npm run build` (`tsc --noEmit && NODE_ENV=production vite build`): **passed**; main JS boot chunk `356.48 kB` raw / `111.49 kB` gzip (`<= 450 kB` / `<= 140 kB`), CSS `49.29 kB` raw / `10.31 kB` gzip (`<= 60 kB` / `<= 12 kB`), `0 kB` Demo Studio JPEGs in boot chunk.
  - `node tools/check-relic.mjs`: **passed** (`0` stock icon package references).
  - Live headless Chromium verification (`1280×720`, `640×360`, `360×800`, `prefers-reduced-motion: reduce`): `0` console errors, `0` page errors, `0` `/api/*` requests on link save, reload persistence confirmed (`data-item-count="1"`), `Escape` focus returned to `BUTTON` (`selection-inspect`), `0 px` horizontal overflow, `8 px` Inspector/PromptBar clearance.
- **Remaining gaps**: Hardware GPU Liquid Glass pan/zoom frame pacing (`LOCAL_CHECKS.md`) and native desktop filesystem/SQLite-OPFS verification remain for a local/native machine run before promoting row 00 from `Active` to `Verified`.
- **Next action**: Run `LOCAL_CHECKS.md` GPU pacing on desktop hardware, then begin `01 · Creative intelligence`.
