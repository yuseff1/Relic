# Relic · progress

Baseline for planning: 2599dd5. No roadmap capability has been certified. Existing partial functionality should be tested and reused. This file is the handoff between sessions.

Use Planned → Active → Verified. Use Blocked for a concrete missing dependency and record what would unblock it. If the first unfinished row is blocked, retest the blocker and finish independent work in the same row. Do not silently skip a row. One active row at a time. Reopen a verified row when its proof regresses.

| Brief | State | Next proof |
| --- | --- | --- |
| [00 · Trust the save](00-foundation.md) | Active | Local GPU pan/zoom pacing (`LOCAL_CHECKS.md`) and native desktop build verification (`LOCAL_HANDOFF.md`) |
| [01 · Creative intelligence](01-creative-intelligence.md) | Active | Blind 30-comparison human evaluation (`docs/foundation/CREATIVE_EVAL_PROTOCOL.md`) and Windows desktop check (`LOCAL_HANDOFF.md`) |
| [02 · Design playground](02-design-playground.md) | Planned | Derive an editable palette and export CSS |
| [03 · Video intelligence](03-video-intelligence.md) | Planned | Extract the verified frame at a cut |
| [04 · Content studio](04-content-studio.md) | Active | Native Windows PNG/CSS export verification + blind human evaluation (`docs/foundation/CREATIVE_EVAL_PROTOCOL.md`) |
| [05 · Website studio](05-website-studio.md) | Planned | Rework a captured section at two widths |
| [06 · Research workspace](06-research.md) | Planned | Trace a claim back to a highlighted passage |
| [07 · Codebase explorer](07-codebase-explorer.md) | Planned | Trace one action from UI to storage |
| [08 · Decision workspace](08-decisions.md) | Planned | Explain how a change of priorities flips the result |
| [09 · Private finance](09-finance.md) | Planned | Reconcile an offline statement to the cent |
| [10 · Software generation](10-software-generation.md) | Planned | Compose a tool, change it and restore a previous version |

## Evidence

### 2026-12-15 · Trust Hardening + Local-First Creative Direction Workflow (Linux Preview Verified)

- **Implemented behavior**:
  - **Trust foundation hardening (`00`)**: Added mandatory trailing `manifest` record (exact counts + SHA-256 `computeBackupLinesDigest`) to NDJSON v2 exports (`src/core/storage.ts`, `src/core/validateBackup.ts`, `src/runtime/migration.ts`); routed browser NDJSON v2 restores through single-transaction atomic `restoreBrowserLibrary` (zero partial restore on crash/truncation); hardened `useCaptureActions.ts` + lazy `captureAsyncOps.ts` with stale workspace/folder guards and atomic rollback on failure; bounded runtime idempotency caches (`<= 2,000` entries).
  - **AI boundary & scoped agent harness (`01` / `04`)**: Built provider-independent `src/ai/types.ts`, offline-default `LocalDeterministicProvider`, fault-injection `SimulatedFaultProvider`, and strictly opt-in `CloudProxyProvider` (`src/ai/providers.ts`) behind rate-limited, consent-gated `POST /api/ai/structured` (`server.ts`, server-side env keys only, honest `503 PROVIDER_UNAVAILABLE` when unconfigured). Built `runCreativeDirectionAgent` (`src/ai/agentHarness.ts`) over `RelicRuntime.dispatch()` with temporary revocable folder-scoped capability grants (revoked in `finally`), CaMeL taint boundary, stale-context guard, AbortSignal cancellation, `derived-from` provenance edges, and single-step grouped Undo/Redo.
  - **Editable Creative Direction + Taste Memory (`01` / `04`)**: Added `detailRegions` and `creativeDirection` persistence (`src/types/relic.ts`, `src/runtime/types.ts`), persistent `TasteMemoryLedger` strictly separating `confirmedRules` from `inferredSignals` (`src/creative/tasteMemory.ts`), `O(|selected| + |confirmedRules|)` `assembleCreativeContext` (`src/creative/contextBuilder.ts`), high-DPI Canvas2D `drawCreativeDirectionCard` + PNG/CSS export (`src/creative/directionRenderer.ts`), lazy `CreativeDirectionInspector`, provenance threads and hairline region brackets on `CanvasEngine`, and wired `PromptBar` with `Local Studio (Offline)` default + explicit Cloud Consent preview banner.
- **Skills applied & concrete UI decisions**: Applied all 8 `.agents/skills/better-*` fundamentals (`better-ui`, `better-typography`, `better-colors`, `better-accessibility`, `better-layout`, `better-writing`, `better-motion`, `better-interface`) plus live Chromium (`playwright-cli`) inspection. Visual inspection caught and fixed 3 real UI bugs before handoff: (1) `computePlacementAnchor` now places generated cards strictly to the right of all folder items so they never overlap unselected references, (2) centered direction layouts left-align kickers with reserved right space so `DRAFT`/`ACCEPTED` badges never collide with kickers, and (3) `InspectorSheet` resets `scrollBodyRef.current.scrollTop = 0` on item switch so newly generated direction previews open at the top.
- **Checks run (Linux container, Node `v22.23.5`)**:
  - `node tools/check-relic.mjs`: **PASS** (`22 sections, 39 skills, 8 fundamentals, no detected stock icon package references`).
  - `NODE_ENV=production npm run build` (`tsc --noEmit && vite build`): **PASS** (`dist/assets/index-DA6LqNDW.js = 418,186 bytes <= 420,000 B`; `useLibrarySession.ts = 249 lines <= 250`; `App.tsx = 272 lines <= 600`).
  - `node --test tools/perf-gate.test.mjs`: **PASS** (`2 / 2`).
  - `npm test`: **PASS** (`81 / 81` tests across 7 suites, including `trust.test.ts`, `aiHarness.test.ts` with 10,000-op interleaved fuzzing, `creativeWorkflow.test.ts` with 100k-item context scaling, and all 43/43 runtime invariants).
  - `npm run --silent headless`: **PASS** (`ok: true`, `integrityOk: true`, `auditCount: 15`).
  - `node --import tsx tools/atlas-eval.ts`: ran cleanly (`Overall 120/120`, `Color 0 wins / 40 ties / 120`; Atlas remains experimental and off by default until `>= 24/30` human agreement).
  - Live headless Chromium (`playwright-cli`, `1440×900`, both `/?demo=1` and persistent `/`): verified `0` console errors, `0` page errors, `0` `/api/ai/` calls on Local Studio and cancelled Cloud Consent, `scrollTop === 0`, detail region marking, 3 non-overlapping editable direction cards, live serif/headline editing, Accept + explicit Taste Rule confirmation (`1 confirmed`), Reject + Undo restoration, Cloud Consent preview (`683 bytes`, host, cost cap), and full reload persistence in IndexedDB (`Library 3` retained intact). Also verified `POST /api/ai/structured` returns `400 CONSENT_REQUIRED` without consent and `503 PROVIDER_UNAVAILABLE` without server API keys.
- **Remaining gaps (Windows PC required)**: Native Rust/Tauri v2 build (`npm run desktop:test`, `npm run desktop:build`), WebView2 + RTX 5060 GPU frame pacing, OS credential manager (`keyring`), signed installer, and the pre-registered 30-comparison blind human evaluation (`docs/foundation/CREATIVE_EVAL_PROTOCOL.md`). See `LOCAL_HANDOFF.md`.

### 00 · Trust the save (Phase 00A + Phase 00B — Browser Preview Complete)

- **Implemented behavior**:
  - **Phase 00A (`INV-001`–`INV-010`, `INV-012`, `INV-013`, `INV-024`, `UI-01`–`UI-09`)**: Transactional `WorkspaceMutationController` with commit-before-history rollback, single-record IndexedDB patch commits with monotonic workspace `revision`, 350 ms debounced inverse-patch undo/redo with stale-selection pruning, pure-TS SHA-256 asset hashing, readable opaque-URL title derivation (`Pinterest pin`), zero-network default link save with explicit opt-in Inspector `"Fetch preview"`, IP-pinned public-host media fetcher with redirect validation, persisted video `posterAssetId` guard, streaming NDJSON v2 export/import with undo-safe blob GC, matte darkroom Inspector (`UI-02`), instant accessible Save `role="tablist"` (`UI-05`), deterministic Escape focus restoration (`UI-04`), and bottom scroll-fade cue (`UI-09`).
  - **Phase 00B (`INV-011`)**: Normalized `VaultItem`/`VaultPort` + capability probe, lazy `CapabilityRegistry`, incremental STR R-tree `SpatialIndex` (verified at 10k and 100k items), off-main-thread trigram search Web Worker with `O(1)` empty query, `CanvasEngine` `activeAnimations` set (`0` idle rAF spins) + `256 MB` mipmap `ImageBitmap` LRU cache, and modularized `src/App.tsx`.
- **Remaining gaps**: Hardware GPU Liquid Glass pan/zoom frame pacing (`LOCAL_CHECKS.md`) and native desktop filesystem/SQLite-OPFS verification remain for a local/native machine run before promoting row 00 from `Active` to `Verified`.
