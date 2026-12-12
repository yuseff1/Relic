# Relic — Agent Workflow, Rules & Verification Loop Audit

**Audited Artifacts**: `AGENTS.md`, `GEMINI.md`, `SKILLS.md`, `MASTER_PROMPT.md`, `DESIGN.md`, `tools/check-relic.mjs`, `docs/capabilities/README.md`, `docs/capabilities/ENGINEERING.md`, `docs/capabilities/LOOP.md`, `docs/capabilities/PROGRESS.md`, `docs/capabilities/fixtures.json`.
*(Per audit rules, `LOOP.md` was audited strictly as an artifact and NOT executed; none of these files were edited.)*

---

## 1. What Works Exceptionally Well

1. **Unusually high engineering standard in `ENGINEERING.md` & `fixtures.json`**: The discipline around exact failure-mode fixtures (pre-rounding WCAG `4.4781`, VFR microsecond PTS, Tarjan SCC on re-exports, MAVT decoy invariance, RFC 4180 + BigInt ledger, OCAP default deny) is far stronger than typical AI roadmaps.
2. **Clear aesthetic constitution (`DESIGN.md` + `AGENTS.md` rejection protocol)**: Requiring before/after screenshots at identical camera/viewport/scale and rejecting superficial color-only tweaks prevents churn and protects the owner's monochrome darkroom craft.
3. **Explicit browser-preview vs. desktop isolation (`GEMINI.md`)**: Keeping browser preview working without a cloud DB while isolating native features behind small interfaces is the right architecture for AI Studio + local Windows PC handoff.

---

## 2. Structural Gaps & Failure Modes Found in the Current Agent Workflow

| ID | Artifact | Defect (`reproduced here`) | Real-World Consequence |
| --- | --- | --- | --- |
| **AW-01** | `tools/check-relic.mjs` | **Checks presence of skill files, not actual compliance**. It passed (`0` issues) while the live app had caption-slicing `SelectionBar` (`UI-01`), bleeding Inspector backdrop (`UI-02`), `1280×720` PromptBar overlap (`UI-03`), broken focus return (`UI-04`), and missing tab ARIA (`UI-05`). | Agents can run `check-relic.mjs`, report "PASS", and ship broken UI. |
| **AW-02** | `docs/capabilities/PROGRESS.md` | **Stale baseline drift**: Records commit `2599dd5` (`dist/assets/index-*.js` = `756.78 kB`, zero Liquid Glass) as the current state, whereas the actual repo already has owner-approved Liquid Glass (`1,038.65 kB` JS, `+282 kB` bloat, `38` files in `src/components/liquid-glass/`). | An agent blindly trusting `PROGRESS.md` would miss the `+282 kB` regression, `CS-05` URL auto-fetch, and Liquid Glass WebGL overhead. |
| **AW-03** | `docs/capabilities/LOOP.md` | **Missing four hard stop-gates**: `LOOP.md` runs lint/test/build + capability checks, but has **no** automated stop-gate for: (1) bundle-size regression (`INV-024`), (2) storage write-amplification (`INV-003`), (3) commit-before-history fault injection (`INV-001`), or (4) Playwright HUD collision & keyboard focus return (`INV-012`, `INV-013`). | Allows silent O(N) performance and privacy regressions to slip through green builds. |
| **AW-04** | `AGENTS.md` + `DESIGN.md` vs. current app | **Design-doc drift on Liquid Glass & accent policy**: Earlier drafts/references still contain historical traces or ambiguity around accent tokens and glass chrome. The owner explicitly approved **monochrome Liquid Glass (no blue/amber accent, skinny/hidden scrollbars)**. | Future agents may accidentally re-introduce amber accents or strip Liquid Glass unless `DESIGN.md` explicitly locks the owner's approved monochrome Liquid Glass tokens and regression check. |
| **AW-05** | `AGENTS.md` skill checklist | **High ceremony risk (8–10 skill reads on every tiny edit)**: Reading 10 full `SKILL.md` files verbatim on every single-line bug fix burns context window and can push agents toward superficial summaries rather than real browser testing. | Better to keep the 8 fundamentals as a **compact machine-checked + browser-verified rubric** and reserve full deep-skill reads for new surfaces or design rejections. |
| **AW-06** | `docs/capabilities/README.md` & `LOOP.md` | **No explicit "Browser Preview vs. Windows Sidecar" capability tag**: Capabilities `03` (Video) and `07` (Codebase) mix browser-achievable features with native-only features (FFmpeg, `whisper.cpp`, live git repo watch) without a strict phase gate separating Web Preview v1 from Desktop Sidecar v2. | Agents may waste hours trying to cram FFmpeg.wasm or live FS watchers into the browser tab and hit hard platform walls (`IMPOSSIBLE.md`). |
| **AW-07** | `docs/capabilities/LOOP.md` | **No anti-god-object structural check**: Nothing stops an autonomous agent executing `01 → 10` sequentially from appending thousands of lines into `src/App.tsx` (already `1,246` lines) and `src/types/relic.ts` (`ReferenceItem`). | By Phase 04, `App.tsx` becomes unmaintainable and every change risks breaking earlier phases. |

---

## 3. Recommended Upgraded Autonomous Agent Loop (Replacement Blueprint for `LOOP.md`)

When the owner authorizes updating `LOOP.md` and `ENGINEERING.md` after reviewing this audit, replace the generic loop with this **7-Gate Deterministic Loop**:

1. **Gate 0 — Repo Reality Check (Never Trust Stale Docs)**:
   - Measure live `git rev-parse HEAD` (or file hash manifest), `dist/assets/*.js` byte size, `npm test`, and inspect actual modified files before planning. Reconcile `PROGRESS.md` with reality first.
2. **Gate 1 — Scope & Boundary Lock**:
   - Confirm whether the task belongs in `00-foundation` or a lazy-loaded `src/capabilities/<id>/` module.
   - Enforce `App.tsx` budget (`<= 600` lines shell) and `VaultItem` normalization (no capability fields dumped onto `VaultItem`).
   - Tag every acceptance criterion explicitly as `[WEB-PREVIEW]` or `[WINDOWS-SIDECAR]`.
3. **Gate 2 — Test-First Invariant & Fixture Extension**:
   - Before writing feature code, add failing deterministic tests (Layer 1 oracle/property + Layer 2 fault/concurrency) mapped to an `INV-XXX` ID from `INVARIANTS.md`.
4. **Gate 3 — Minimal Vertical Slice Implementation**:
   - Implement pure logic in `src/core/` or `src/capabilities/<id>/core/` (zero React/DOM imports), wire through `VaultPort` / worker boundary, then connect thin UI chrome respecting the 4-corner ceiling (`DESIGN_REVIEW.md` §4).
5. **Gate 4 — Automated Build, Size & Fault Verification**:
   - Run `npm run lint` + `npm test` (including fault-injection & scale micro-gates) + `npm run build`.
   - **Hard Fail** if main JS boot chunk grows by `> 5 kB` for any capability `01–10` (`INV-024`) or exceeds `450 kB` raw / `140 kB` gzip after Phase 00A.
6. **Gate 5 — Mandatory Live Browser Verification (Every UI Change)**:
   - Run Playwright against `http://localhost:3000/` and `/?demo=1` across `360×800`, `640×360` (200% zoom), `1280×720`, `1920×1080`:
     - Assert `0` console errors and `0` unexpected `/api/*` network requests on default URL paste (`INV-006`).
     - Assert zero HUD/card/caption bounding-box overlaps (`INV-013`).
     - Assert keyboard Tab, ARIA roles, `Escape` focus restoration, and `prefers-reduced-motion: reduce` (`INV-012`).
     - Inspect screenshots directly; save before/after pairs locally (untracked in Git).
7. **Gate 6 — Evidence-Grounded Checkpoint & Honest Handoff**:
   - Update `PROGRESS.md` with exact commit SHA, exact measured numbers (`bundle bytes`, `test count`, `p95 ms`, `screenshots checked`), and explicitly route any GPU/native/hardware checks to `LOCAL_CHECKS.md`.
   - **Stop immediately** if an invariant fails twice or if a platform limit in `IMPOSSIBLE.md` is hit — escalate to the owner with two concrete options instead of hacking around it.
