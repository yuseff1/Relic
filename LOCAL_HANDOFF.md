# Relic · Local Windows Handoff (`LOCAL_HANDOFF.md`)

**Date:** 2026-12-15  
**From:** Autonomous Ownership Session (Linux container, Node `v22.23.5`, headless Chromium)  
**To:** Codex / Founder on Windows x64 PC (Ryzen 5 5500, 15.9 GiB RAM, RTX 5060, Rust/Tauri v2)  
**Baseline:** Relic `0.1.7` (`yuseff1/Relic`)

---

## 1. Executive Summary of What Changed

This session hardened Relic's local-first trust boundary and shipped Relic's core end-to-end **Spatial Creative Direction & Taste Memory** workflow without breaking any existing gate, violating `DESIGN.md`, or requiring cloud API keys.

### Key Deliverables Shipped & Verified in Linux Container
1. **Baseline & Research Artifacts**:
   - `docs/foundation/READINESS_AND_DECISIONS.md` — full `0.1.7` audit, failure-mode inventory, and product/architecture decisions.
   - `docs/foundation/RESEARCH_LEDGER.md` — primary-source research covering CaMeL/prompt-injection isolation, spatial context assembly, explicit-vs-inferred taste memory, and deterministic vs. opt-in cloud inference.
   - `docs/foundation/CREATIVE_EVAL_PROTOCOL.md` — pre-registered 30-comparison blind human evaluation protocol (passing bar: `>= 24/30` on at least 3 of 4 criteria, zero fabricated attributions).
2. **Trust Foundation Hardening**:
   - **NDJSON v2 Integrity & Atomic Restore**: `src/core/storage.ts`, `src/core/validateBackup.ts`, and `src/runtime/migration.ts` now write and verify a trailing `manifest` record containing exact counts and a SHA-256 `computeBackupLinesDigest`. Browser restores execute via single-transaction `restoreBrowserLibrary` (zero partial restores on crash, truncation, or trailing garbage).
   - **Atomic Capture & Stale-Context Guards**: `src/hooks/useCaptureActions.ts` + lazy `src/hooks/captureAsyncOps.ts` guard against workspace/folder switches mid-capture and roll back failed capture/preview/frame writes cleanly.
   - **Bounded Runtime Retention**: `src/runtime/indexedDbBridge.ts` and `src/runtime/storagePort.ts` cap idempotency caches at `<= 2,000` entries.
3. **Provider-Independent AI Boundary & Scoped Agent Harness**:
   - `src/ai/types.ts` + `src/ai/providers.ts`: `LocalDeterministicProvider` (100% offline default, zero network, zero cost), `SimulatedFaultProvider` (for deterministic fault testing), and strictly opt-in `CloudProxyProvider` (enforces `CONSENT_REQUIRED`, `BUDGET_EXCEEDED`, `OFFLINE`, timeouts, bounded retries, and strict schema validation).
   - `server.ts` + `.env.example`: Rate-limited, consent-gated `POST /api/ai/structured` proxy allowlisting only `api.anthropic.com` and `api.openai.com` using server-side env vars only; returns `400 CONSENT_REQUIRED` without explicit consent and `503 PROVIDER_UNAVAILABLE` when unconfigured.
   - `src/ai/agentHarness.ts`: `runCreativeDirectionAgent` executes through `RelicRuntime.dispatch()` with a temporary, folder-scoped capability grant revoked in `finally`, CaMeL taint separation, stale workspace/folder/selection guard, AbortSignal cancellation, `derived-from` provenance edges, and single-step grouped Undo/Redo. `src/runtime/engine.ts` resolves `relationship.create` folder scope only when both endpoints reside in the same folder.
4. **Spatial Creative Direction Workflow & Taste Memory**:
   - `src/creative/directionModel.ts`, `src/creative/tasteMemory.ts`, `src/creative/contextBuilder.ts`, `src/creative/directionRenderer.ts`: editable direction schema, WCAG `>= 4.5:1` contrast enforcement, persistent `TasteMemoryLedger` strictly separating `confirmedRules` from `inferredSignals`, `O(|selected| + |confirmedRules|)` context assembly, high-DPI Canvas2D card rendering, and high-DPI PNG + CSS token export.
   - `src/components/CreativeDirectionInspector.tsx`, `src/components/PromptBar.tsx`, `src/components/InspectorSheet.tsx`, `src/canvas/CanvasEngine.ts`, `src/hooks/useCreativeAgent.ts`, `src/hooks/creativeOps.ts`: mark detail regions on references, synthesize 3 non-overlapping editable direction cards directly on canvas with provenance threads, edit typography/copy/layout/palette live, Accept & explicitly confirm Taste Rules, Reject with Undo, or opt into cloud models only after viewing exact payload bytes, host, and cost cap.
   - **Atlas policy**: Remains experimental and disabled by default (`18/30` vs. `24/30` threshold).

---

## 2. Verified Linux Container Baseline (Exact Measurements)

All checks below ran cleanly on `2026-12-15` in the Linux container (`Node v22.23.5`, `npm 10.9.9`, headless Chromium):

| Check | Command | Measured Result | Gate / Threshold |
| --- | --- | --- | --- |
| Repo & skill integrity | `node tools/check-relic.mjs` | **PASS** (`22` sections, `39` skills, `8` fundamentals, `0` stock icon packages) | Exit 0 |
| Typecheck + prod build | `NODE_ENV=production npm run build` | **PASS** (`tsc --noEmit` 0 errors, Vite built in ~6.1s) | Exit 0 |
| Main entry bundle size | `stat -c '%s' dist/assets/index-*.js` | **`418,186 bytes`** (`127.22 kB` gzip) | `<= 420,000 bytes` |
| Session & App LOC gates | `wc -l src/hooks/useLibrarySession.ts src/App.tsx` | **`249`** / **`272`** lines | `<= 250` / `<= 600` |
| Perf gate self-test | `node --test tools/perf-gate.test.mjs` | **PASS** (`2 / 2`) | 100% pass |
| Full automated test suite | `npm test` | **PASS** (`81 / 81` across `7` suites, `0` fail, `11.45s`) | 100% pass |
| Headless SQLite workflow | `npm run --silent headless` | **PASS** (`ok: true`, `integrityOk: true`, `auditCount: 15`) | `ok: true` |
| Atlas deterministic eval | `node --import tsx tools/atlas-eval.ts` | `Overall 120/120`, `Color 0 wins / 40 ties / 120`, warm `151.5–194.5 ms` | Informational (flag stays off) |
| Cloud proxy guardrails | `curl -X POST http://localhost:3000/api/ai/structured` | `400 CONSENT_REQUIRED` without consent; `503 PROVIDER_UNAVAILABLE` without key | Zero silent outbound calls |
| Live Chromium E2E (`1440×900`) | `playwright-cli` on `/?demo=1` and `/` | `0` console errors, `0` page errors, `0` `/api/ai/` calls on Local Studio & cancelled consent; non-overlapping 3-card placement; `scrollTop === 0`; live serif/headline edit; `1 confirmed` Taste Rule; Reject + Undo; full IndexedDB reload persistence (`Library 3`) | Zero errors, reload intact |

> **Important Build Note**: Always set `NODE_ENV=production` when running `npm run build` for bundle-size checks. In dev-mode shells where `NODE_ENV=development` is exported, Vite includes dev React code that inflates the entry chunk above `420,000` bytes.

---

## 3. Exact Commands for Codex to Run on Windows PC

Run these in order from the repository root on Windows (PowerShell):

### Step 1: Reproduce Web / Core / AI / Creative Gates
```powershell
npm ci
node tools/check-relic.mjs
$env:NODE_ENV="production"; npm run build
(Get-Item dist/assets/index-*.js).Length   # Must be <= 420000
node --test tools/perf-gate.test.mjs
npm test                                    # Must be 81 / 81 pass, 0 fail
npm run --silent headless                   # Must output "ok": true, "integrityOk": true
node --import tsx tools/atlas-eval.ts
```

### Step 2: Native Desktop (Rust / Tauri v2) Build & Verification (Windows-Only)
> Not runnable in Linux container (`rustc`, `cargo`, WebView2, and RTX 5060 are absent there).
```powershell
npm run desktop:test
npm run desktop:build
# Run the desktop verification & startup/memory harness per docs/foundation/DESKTOP_WINDOWS.md and STARTUP_WINDOWS.md:
# Record warm/cold launch, visible WebView2 first presentation, and RTX 5060 120 Hz pan/zoom pacing.
```

### Step 3: Live Visual & Export Smoke Test on Windows Desktop Build
1. Launch Relic (`/?demo=1` and default persistent workspace).
2. Select 2–4 references (e.g., Swiss poster, concrete interior, editorial website, industrial audio).
3. Open Inspector, mark at least 2 detail regions (`typography`, `framing`). Verify hairline crop brackets appear on hover/selection.
4. Submit a creative prompt in the bottom prompt bar with **Local Studio** selected (disconnect Wi-Fi / verify zero outbound traffic).
5. Verify 3 editable Creative Direction cards appear in open space to the right of existing references (zero overlap) with provenance threads.
6. Edit headline, subhead, display font (`Serif`), and format (`16:9` / `4:5`), then test **Export PNG** (verify actual downloaded 1080×1350 / 1600×900 crisp PNG file) and **Copy CSS** (verify clipboard tokens).
7. Click **Accept** → **Confirm as Taste Rule** → verify `1 confirmed` in Taste Memory.
8. Close and relaunch the desktop app; verify all references, detail regions, generated directions, edits, and confirmed Taste Memory rules survive restart.
9. Test **Export Backup** (NDJSON v2) and **Import Backup** on a clean profile; verify trailing manifest SHA-256 passes and a manually truncated copy is cleanly rejected with zero partial overwrite.
10. Switch Model Picker to **Claude Sonnet 4.5**, submit a prompt, verify the **Confirm outbound request** banner displays exact byte count, destination host, and cost cap, and verify **Cancel** sends zero traffic.

### Step 4: Optional Live Cloud Proxy Smoke Test (Founder Approval Required)
Only if the founder authorizes a paid API smoke test (`< $0.05` cap):
1. Set `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` in local `.env` (never commit `.env`).
2. Start server, approve the Cloud Consent preview banner once, verify 3 schema-validated directions return with zero hallucinated source IDs, and verify rate limit / budget cap behavior.

---

## 4. Windows-Only Engineering Work Remaining

These items could **not** be built or verified inside the Linux container and belong to the Windows workstation track:

1. **Native Desktop Verification & GPU Profiling**:
   - Compile & verify `src-tauri` with `npm run desktop:test` and `npm run desktop:build`.
   - Measure visible WebView2 first presentation, idle private commit (target `< 100 MB` vs. `244.57 MiB` measured on 0.1.2), and RTX 5060 `120 Hz` pan/zoom frame pacing (`<= 8.33 ms` p95) while Creative Direction cards, provenance threads, and region brackets are on screen.
2. **Windows Credential Manager (`keyring`) for Optional Cloud Keys**:
   - In native Tauri desktop mode (where there is no Node `server.ts` process), route optional opt-in cloud inference through a Rust Tauri command that reads API keys from Windows Credential Manager (`keyring` crate) rather than browser storage or `.env`. Keep Local Studio offline as the zero-key default.
3. **Signed Windows Installer & Auto-Update Packaging**:
   - Build and sign NSIS/MSI installer, verify clean install/uninstall and user data preservation across version upgrades.
4. **Pre-Registered Blind Human Evaluation (`docs/foundation/CREATIVE_EVAL_PROTOCOL.md`)**:
   - Run the 30-comparison blind evaluation (Relic spatial-context directions vs. generic prompt baseline across 6 real creative briefs) before claiming creative-quality superiority publicly.
5. **OS-Level Sandbox Isolation (If Future Shell/Code Execution Is Enabled)**:
   - Keep `exec.shell` hard-blocked (`ISOLATION_UNAVAILABLE`) until real OS-enforced filesystem/network sandboxing is implemented and verified on Windows.

---

## 5. Honest Readiness Verdicts

| Release Stage | Verdict | Rationale & Exact Blockers |
| --- | --- | --- |
| **(a) Internal Preview (Web / Local Studio)** | **READY** | All `81/81` tests (including 10,000-op fuzzing, 43/43 invariants, atomic NDJSON v2 manifest/restore, and 100k-item context scaling), `check-relic.mjs`, `418,186 B` production bundle gate, headless SQLite workflow, and live Chromium E2E + IndexedDB reload pass with zero console/page errors and zero silent network calls. |
| **(b) Limited Pilot (Windows Desktop Testers)** | **NOT YET READY — 3 Blockers** | Requires on Windows PC: (1) green `npm run desktop:test` + `npm run desktop:build` + visible RTX 5060 frame pacing check, (2) native Tauri PNG export + backup roundtrip smoke test, and (3) either Local-Studio-only pilot scope or Windows Credential Manager (`keyring`) wiring for opt-in cloud keys (since packaged Tauri has no Express `server.ts`). |
| **(c) Public Release** | **NOT YET READY — 5 Blockers** | In addition to Limited Pilot blockers: (1) complete the 30-comparison blind human creative evaluation (`>= 24/30` bar in `docs/foundation/CREATIVE_EVAL_PROTOCOL.md`), (2) close WebView2 startup/memory gaps (`IMPOSSIBLE.md`), (3) signed Windows installer + crash-recovery power-loss validation, (4) keep Atlas off unless it passes `>= 24/30` unseen human triplets, and (5) keep `exec.shell` disabled until OS isolation is proven. |
