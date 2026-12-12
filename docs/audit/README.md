# Relic — Complete Independent Engineering Audit

This directory contains the complete, independent founding-principal-engineer audit of **Relic** (`src/`, `server.ts`, root rules, and `docs/capabilities/00–10`). Zero production or planning files outside `docs/audit/` were modified.

**Start here**: Read [`EXECUTIVE_ASSESSMENT.md`](EXECUTIVE_ASSESSMENT.md) first (5 minutes), then [`IMPLEMENTATION_ORDER.md`](IMPLEMENTATION_ORDER.md) for the exact Phase 00A assignment, and [`LOCAL_CHECKS.md`](LOCAL_CHECKS.md) for what to run on your Windows RTX 5060 PC.

---

## Evidence & Confidence Legend

Every claim across this audit distinguishes **evidence quality** from **recommendation confidence**:
- **`reproduced here`**: Directly executed, measured, or observed in this audit environment (`Node v22.23.5`, `Vite 6.4.6`, headless Chromium via `playwright-cli`, and saved under `docs/audit/experiments/results/`).
- **`externally supported`**: Grounded in primary specifications, peer-reviewed papers, or vendor engineering docs verified via web research ([`RESEARCH.md`](RESEARCH.md)).
- **`analytical estimate`**: Extrapolated mathematically from directly measured unit costs (e.g., `1M`-item heap/scan projections from measured `10k`/`100k` benchmarks).
- **`unverified hypothesis`**: Plausible failure mode or hardware behavior not directly testable in this Linux software-GL container (e.g., RTX 5060 WebGL2 frame pacing — routed to [`LOCAL_CHECKS.md`](LOCAL_CHECKS.md)).
- **`owner judgment`**: Aesthetic or product direction explicitly set by the owner (e.g., preserving the monochrome Liquid Glass darkroom with zero amber accent).

---

## Document Map

### Executive & Action Plan
- [`EXECUTIVE_ASSESSMENT.md`](EXECUTIVE_ASSESSMENT.md) — Direct founder verdict, Phase 00 readiness, 00–10 verdict table, top 5 changes.
- [`IMPLEMENTATION_ORDER.md`](IMPLEMENTATION_ORDER.md) — Revised wave-based roadmap + exact first Phase 00A engineering assignment & stop condition.
- [`LOCAL_CHECKS.md`](LOCAL_CHECKS.md) — Windows PC (`D:\Relic`, Ryzen 5 5500, RTX 5060, 16 GB RAM) checks, PowerShell script instructions, and compact Codex handoff.
- [`PROGRESS.md`](PROGRESS.md) — Audit execution log and completion checkpoint.

### Deep Engineering Audits
- [`CURRENT_SYSTEM.md`](CURRENT_SYSTEM.md) — Line-level inspection of the live codebase (`CS-01`–`CS-13`) and baseline build/test measurements.
- [`DESIGN_REVIEW.md`](DESIGN_REVIEW.md) — Live browser UI, accessibility, responsive (`360×800`, `640×360`, `1280×720`, `1920×1080`), reduced-motion, and 8-fundamental review (`UI-01`–`UI-09`) + scale UX (`10` → `1M`).
- [`RESEARCH.md`](RESEARCH.md) — Primary technical research across local-first storage, spatial engines, embeddings/ANN, OKLab/WCAG/APCA, WebCodecs/VFR/Whisper, RRF/W3C Annotations/Prompt Injection, Tarjan SCC/TS API, MAVT, ISO 4217/RFC 4180/OWASP CSV, and OCAP/iframe sandboxing.
- [`ARCHITECTURE.md`](ARCHITECTURE.md) — Target layered architecture, normalized `VaultItem` + `CapabilityPayload`, revisioned `OpLogEntry`, `VaultPort` storage evolution, rendering thresholds, and OCAP sandbox boundaries.
- [`DECISIONS.md`](DECISIONS.md) — 12 Architectural Decision Records (`ADR-01`–`ADR-12`) with rejected alternatives, strongest counterarguments, and explicit reversal conditions.
- [`INVARIANTS.md`](INVARIANTS.md) — Traceable register of 24 testable system invariants (`INV-001`–`INV-024`) mapped to failure modes and milestones.
- [`PERFORMANCE.md`](PERFORMANCE.md) — Empirical `100 / 10k / 100k` benchmarks, vector scan measurements, bundle bloat breakdown, 16 GB Windows RAM budget, and release gates.
- [`VERIFICATION.md`](VERIFICATION.md) — Four-layer verification pyramid and detailed `docs/capabilities/fixtures.json` audit (`10/10` verified + missing fixtures to add).
- [`RISKS.md`](RISKS.md) — P0–P3 risk matrix (`RSK-01`–`RSK-14`) and cross-capability failure interaction map.
- [`IMPOSSIBLE.md`](IMPOSSIBLE.md) — Honest taxonomy of browser-impossible, scale-ceiling, and mathematically impossible targets.
- [`AGENT_WORKFLOW.md`](AGENT_WORKFLOW.md) — Deep audit of `AGENTS.md`, `GEMINI.md`, `check-relic.mjs`, `LOOP.md`, and `PROGRESS.md` + upgraded 7-gate loop.

### Capability-by-Capability Brief Audits (`00–10`)
Each includes verdict, present behavior, gaps, design/data implications, budgets, failure cases, acceptance tests, and **concrete replacement wording keyed to the original brief's exact headings**:
- [`capabilities/00-foundation.md`](capabilities/00-foundation.md) (`REQUIRES REDESIGN`)
- [`capabilities/01-creative-intelligence.md`](capabilities/01-creative-intelligence.md) (`APPROVED WITH CONDITIONS`)
- [`capabilities/02-design-playground.md`](capabilities/02-design-playground.md) (`APPROVED WITH CONDITIONS`)
- [`capabilities/03-video-intelligence.md`](capabilities/03-video-intelligence.md) (`REQUIRES EXPERIMENT`)
- [`capabilities/04-content-studio.md`](capabilities/04-content-studio.md) (`APPROVED WITH CONDITIONS`)
- [`capabilities/05-website-studio.md`](capabilities/05-website-studio.md) (`REQUIRES REDESIGN`)
- [`capabilities/06-research.md`](capabilities/06-research.md) (`APPROVED WITH CONDITIONS`)
- [`capabilities/07-codebase-explorer.md`](capabilities/07-codebase-explorer.md) (`APPROVED WITH CONDITIONS`)
- [`capabilities/08-decisions.md`](capabilities/08-decisions.md) (`APPROVED`)
- [`capabilities/09-finance.md`](capabilities/09-finance.md) (`APPROVED WITH CONDITIONS`)
- [`capabilities/10-software-generation.md`](capabilities/10-software-generation.md) (`DEFER`)

### Executable Experiments & Measured Results
- [`experiments/exp-00-storage-faults.ts`](experiments/exp-00-storage-faults.ts) → [`results/exp-00-storage-faults.json`](experiments/results/exp-00-storage-faults.json)
- [`experiments/exp-01-scaling-bench.ts`](experiments/exp-01-scaling-bench.ts) → [`results/exp-01-scaling-bench.json`](experiments/results/exp-01-scaling-bench.json)
- [`experiments/exp-02-fixtures-verify.ts`](experiments/exp-02-fixtures-verify.ts) → [`results/exp-02-fixtures-verify.json`](experiments/results/exp-02-fixtures-verify.json)
- [`experiments/results/exp-03-browser-ui.json`](experiments/results/exp-03-browser-ui.json) (Live Playwright headless Chromium audit)
- [`experiments/pc-verify.ps1`](experiments/pc-verify.ps1) (Ready-to-run Windows PC verification script)
