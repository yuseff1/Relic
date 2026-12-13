# Relic Foundation · Verification Strategy

Verification follows an explicit test pyramid using independent oracles, real SQLite execution, failure injection, concurrency stress, and live headless browser checks. No claim is marked `Verified` without a passing automated command or live browser capture recorded in `PROGRESS.md`.

## 1. Automated Verification Pyramid

| Layer | Suite / Command | What It Proves |
| --- | --- | --- |
| **Governance & Icon Purity** | `node tools/check-relic.mjs` | All 8 design fundamentals present, zero stock icon packages (`lucide-react`, `@heroicons`, etc.) imported. |
| **Type Safety & Production Bundle** | `npm run lint` (`tsc --noEmit`) & `npm run build` | Zero TypeScript errors, browser main chunk `<= 450 kB` raw / `<= 140 kB` gzip, CSS `<= 60 kB`, zero Node-only modules (`node:sqlite`, `node:fs`) leaked into browser `dist/`. |
| **Existing Core & Server Suite** | `src/core/*.test.ts`, `src/server/*.test.ts` (`30` baseline tests) | Camera math, spatial index, capture/tidy, search, SHA-256, NDJSON v2 streaming, `WorkspaceMutationController`, thumbnail LRU, IP-pinned `mediaFetcher`. |
| **Runtime Unit, Property & Concurrency Suite** | `src/runtime/runtime.test.ts` | Typed commands, idempotency replay, optimistic revision conflicts, commit-before-history failure injection, property/fuzz tests across randomized create/move/update/delete/undo/redo sequences, human + 2 concurrent agents, decoupled visual vs. execution lifecycles, bounded job backpressure & emergency stop, `describe()` discovery. |
| **Security & Isolation Suite** | `src/runtime/security.test.ts` | Default-deny capability matrix, scoped grants, instant revocation, CaMeL tainted-source indirect prompt injection escalation blocking, `exec.shell`/`fs.host` `ISOLATION_UNAVAILABLE` denial, immutable audit log, blob path traversal rejection. |
| **Real SQLite WAL & Differential Suite** | `src/runtime/sqlite.test.ts` | Real `node:sqlite` (SQLite 3.54.1) WAL mode, `PRAGMA integrity_check`, `FOREIGN KEY` cascade, native `R*Tree` viewport query parity vs brute-force oracle, native `FTS5` BM25 search, single-record `O(1)` patch write amplification, **differential parity** (`MemoryRuntimeStorage` vs `SqliteRuntimeStorage`), simulated crash / aborted-transaction recovery, v1/v2→v3 safe migration + interrupted-migration rollback, and persistence across full runtime restart. |
| **Headless Agent End-to-End CLI** | `npx tsx tools/relic-headless.ts` | Full programmatic agent workflow (discover -> verify denial -> grant -> create workspace & objects -> link relationships -> spatial query -> search -> revision conflict recovery -> idempotent retry -> undo/redo -> SQLite restart -> verify intact recovery). |
| **Scale & Memory Benchmarks** | `npx tsx tools/bench-foundation.ts` | Reproducible p50/p95/p99 latency, memory delta, and write amplification at **10,000**, **100,000**, and **1,000,000** synthetic spatial objects comparing `SpatialIndex`, `FlatSpatialIndex` (TypedArray SoA), and SQLite `R*Tree` + single-item WAL patch vs full rewrite. |
| **Live Browser UI Verification** | `playwright-cli` against `http://localhost:3000` & `/?demo=1` | Existing darkroom canvas, Liquid Glass, PromptBar, ModelPicker, Demo Studio fit, Inspector, Save popover, persistence across page reload, and zero console/page errors. |

## 2. Independent Oracle Principle
- Spatial index queries (`SpatialIndex`, `FlatSpatialIndex`, and SQLite `spatial_rtree`) are always cross-checked against an independent brute-force linear scan oracle over identical bounds.
- Differential tests execute identical randomized command logs against `MemoryRuntimeStorage` and `SqliteRuntimeStorage`, asserting exact equality of final objects, relationships, revisions, and query results.
- Migration tests assert exact counts, IDs, geometry, tags, and SHA-256 asset byte equality before and after migration.

## 3. Native Checks Deferred to Windows Workstation (`LOCAL_CHECKS.md`)
Tests requiring `rustc`/`cargo`, Windows WebView2 HWND airspace testing, NVIDIA RTX 5060 60/120 FPS frame pacing, and native OS process sandboxing are explicitly marked `Blocked` in `acceptance-criteria.json` with exact reproducible commands in `LOCAL_CHECKS.md`.
