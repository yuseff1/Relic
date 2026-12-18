# Engineering Progress Log

Chronological summary of the **Relic Desktop Production Parity & Live Agent Runtime** milestone.

---

## Phase 1 — Repository Audit & Parity Matrix
- Audited every `isTauri`, `/api/`, `localhost`, and desktop conditional across `src/`, `server.ts`, and `src-tauri/`.
- Identified 11 concrete parity regressions in the shipped Windows executable (`d114f18`), including disabled MCP UI, disabled CAD creation on desktop, disabled URL preview fetching, disabled MCP live stream/sync, disabled board sharing/remix, and Express-only cloud AI inference.
- Documented the complete capability-by-capability ledger in `docs/desktop/PARITY_MATRIX.md`.

## Phase 2 — Primary-Source Engineering Research
- Researched Tauri 2 capabilities/CSP, Rust Tokio + Axum 0.8 embedded servers, DNS-pinned `reqwest` fetching, Windows Credential Manager via `keyring 3`, Model Context Protocol Streamable HTTP (2025-03-26 / 2025-11-25) & stdio transports, progressive context disclosure, optimistic concurrency, and prompt-injection defense.
- Recorded findings and trade-offs in `docs/desktop/RESEARCH.md` and `docs/desktop/ARCHITECTURE.md`.

## Phase 3 — Embedded Rust Desktop Backend & Unified Transport
- Upgraded `src-tauri/Cargo.toml` and implemented 5 focused Rust modules:
  - `src-tauri/src/net_guard.rs` — private/loopback/link-local/metadata IP & URL blocking.
  - `src-tauri/src/media_fetch.rs` — DNS-pinned `capture_url` with Pinterest/OpenGraph extraction and magic-byte validation.
  - `src-tauri/src/credentials.rs` — Windows Credential Manager (`keyring 3`) + consent-gated `ai_structured_request`.
  - `src-tauri/src/board_store.rs` — atomic local board publish/load store.
  - `src-tauri/src/agent_server.rs` — embedded `127.0.0.1:43127` Axum 0.8 HTTP server, `Host`/`Origin` guard, scoped Bearer tokens, 500-entry event journal, Tauri IPC RPC bridge, native `--mcp-stdio` bridge, and graceful shutdown.
- Upgraded `src/server/mcpServer.ts` to be 100% browser-safe with 29 MCP tools, 4 progressive context disclosure tools, `_trustBoundary` metadata, optimistic concurrency (`CONFLICT_STALE_REVISION`), idempotency keys, per-client scoped tokens, cancellation, and monotonic `seq` replay.
- Added `src/core/backendTransport.ts` and `src/core/desktopMcpWorker.ts` so Web and Desktop share identical domain behavior through a single adapter.

## Phase 4 — Full Desktop Feature Parity & Live Agent Runtime UI
- Removed all 5 desktop-disabling conditionals in `src/App.tsx` (kept at `576` LOC).
- Enabled live MCP sync/events on Desktop in `src/hooks/useMcpBridge.ts`, URL preview fetching in `src/hooks/captureAsyncOps.ts`, board sharing in `src/hooks/useSharedBoard.ts`, cloud inference in `src/ai/providers.ts`, and offline CAD/MCP demos in `src/core/mcpCadDemo.ts` and `src/core/mcpDemoPipeline.ts`.
- Upgraded `src/core/mcpClients.ts` and `src/components/McpPopover.tsx` with 6 verified client configs (`Claude`, `Codex`, `Antigravity`, `OpenCode`, `Cursor`, native `Relic.exe --mcp-stdio`), scoped token issuance/revocation UI, interrupt/undo controls, and Desktop OS Credential Manager controls.

## Phase 5 — Parity Regression Guards, Benchmarks & Performance Recovery
- Added `src/core/desktopParity.test.ts` and `src/server/agentRuntime.test.ts` (bringing suite to **141/141 passing tests**).
- Extended `src/desktopVerification.ts` and `tools/verify-desktop.ps1` to assert `desktopParity === true` on Windows restarts.
- Caught and resolved 3 real defects during build & test verification:
  1. Aligned `SharedBoardSnapshot` (`createdAt` / `created_at`) between `backendTransport.ts` and `board_store.rs`.
  2. Supplied a valid verification item in `desktopVerification.ts` for `board_publish`.
  3. Isolated `@tauri-apps/api` into a lazy `tauri-bridge` chunk in `vite.config.ts` and split `mcpBatchOps.ts`, reducing `dist/assets/index-*.js` from `422,338 B` down to **`419,201 B`** (`<= 420,000 B`, passing `tools/perf-gate.test.mjs` 2/2).

## Phase 6 — Architecture, Security, Performance & Handoff Documentation
- Authored all 10 production docs under `docs/desktop/`: `PARITY_MATRIX.md`, `ARCHITECTURE.md`, `RESEARCH.md`, `AGENT_RUNTIME.md`, `SECURITY.md`, `DECISIONS.md`, `PERFORMANCE.md`, `VERIFICATION.md`, `PROGRESS.md`, and `LOCAL_HANDOFF.md`.

## Phase 7 — Final Live Browser E2E & Handoff
- Restart dev server, run real Chromium Playwright E2E + visual Liquid Glass audit, execute final `compile_applet` + `lint_applet`, and hand off the executable Windows verification runbook (`docs/desktop/LOCAL_HANDOFF.md`).
