# Relic Foundation · Engineering Memory

This directory is the durable architectural record for Relic's transition from a private, local-first spatial creative library into a **programmable spatial computing environment where humans and AI agents collaborate safely**.

Existing historical audit records under `docs/audit/` are intentionally preserved unchanged as prior evidence. This directory builds on them, re-evaluates earlier findings against the current repository state, and documents the new architectural foundation.

## Reading Order

1. [`VISION.md`](./VISION.md) — What Relic is becoming, non-goals, and design preservation rules.
2. [`RESEARCH.md`](./RESEARCH.md) — Primary-source research across all seven required domains (A–G), failed approaches, counter-evidence, and license audit.
3. [`ARCHITECTURE.md`](./ARCHITECTURE.md) — Target layered runtime architecture, desktop shell analysis, WebView airspace constraints, agent integration, and dual-backend storage.
4. [`DECISIONS.md`](./DECISIONS.md) — Architecture Decision Records (ADRs `F-01`–`F-12`) with tradeoffs and explicit reversal triggers.
5. [`DATA_MODEL.md`](./DATA_MODEL.md) — Core domain entities, spatial object envelopes, typed payloads, relationships, revisions, commands, events, permissions, and SQLite DDL.
6. [`INVARIANTS.md`](./INVARIANTS.md) — Non-negotiable system invariants (`FINV-001`–`FINV-018`) extending `docs/audit/INVARIANTS.md`.
7. [`THREAT_MODEL.md`](./THREAT_MODEL.md) — Trust boundaries, indirect prompt injection defense, capability-based permissions, revocation, and isolation boundaries.
8. [`PERFORMANCE.md`](./PERFORMANCE.md) — Performance targets, methodology, and measured benchmarks at 10k, 100k, and 1,000,000 objects.
9. [`VERIFICATION.md`](./VERIFICATION.md) — Verification pyramid, differential storage checks, fuzz/property tests, failure injection, and CI gates.
10. [`MIGRATION.md`](./MIGRATION.md) — Reversible v1→v2→v3 schema migration, rollback procedure, and third-party license remediation plan.
11. [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md) — Phased implementation roadmap from the verified foundation runtime to native desktop and agent capabilities.
12. [`LOCAL_CHECKS.md`](./LOCAL_CHECKS.md) — Batched Windows + RTX 5060 + Codex verification packet for native checks impossible inside this Linux gVisor container.
13. [`IMPOSSIBLE.md`](./IMPOSSIBLE.md) — Honest architectural ceilings, environment blockers, and unresolved platform risks.
14. [`PROGRESS.md`](./PROGRESS.md) & [`acceptance-criteria.json`](./acceptance-criteria.json) — Current verified status with evidence pointers.

## How to Resume Work

1. Read `PROGRESS.md` and `acceptance-criteria.json` to see which items are `Verified`, `Implemented`, `Pending`, or `Blocked`.
2. Run the automated verification gate:
   - `node tools/check-relic.mjs`
   - `npm test`
   - `npm run lint`
   - `npm run build`
   - `npx tsx tools/relic-headless.ts`
3. If running on the native Windows development workstation with Rust/Cargo and an NVIDIA RTX 5060 GPU, execute the batched verification packet in [`LOCAL_CHECKS.md`](./LOCAL_CHECKS.md) and append observed results to `PERFORMANCE.md` and `PROGRESS.md`.
