# Architectural Decision Records (ADRs)

Every decision below reflects verified primary-source research (`docs/desktop/RESEARCH.md`), real implementation constraints, and measured results.

---

## ADR-001: Hybrid Embedded Rust Infrastructure + Shared TypeScript Domain Hub

- **Status:** Accepted and implemented
- **Context:** Relic runs both as a Vite/Express web application and as a standalone Tauri 2 Windows executable (`Relic.exe`). Earlier desktop builds disabled MCP, CAD creation, URL preview fetching, board sharing, and cloud AI because those features relied on `/api/*` Express endpoints.
- **Options Evaluated:**
  1. Pure Tauri IPC only (no local HTTP server) — breaks Streamable HTTP MCP clients (Claude Code, Codex, Antigravity, OpenCode, Cursor).
  2. Managed Node.js / Bun sidecar — adds 35–60 MB binary bloat, slow cold boot, extra process supervision, and orphan process risk on Windows.
  3. Rewriting all 29 MCP tools and canvas domain logic in Rust — duplicates `RelicMcpHub` and causes long-term schema drift between Web and Desktop.
  4. **Hybrid Embedded Rust + Shared TypeScript Hub (Chosen):** Rust (`src-tauri`) owns OS-native infrastructure (embedded `127.0.0.1` Axum 0.8 HTTP server, DNS-pinned outbound media fetch, Windows Credential Manager via `keyring 3`, atomic board persistence, and native `--mcp-stdio` bridge), while `src/server/mcpServer.ts` (`RelicMcpHub`) remains the single browser-safe TypeScript source of truth shared between Express (Web) and `src/core/desktopMcpWorker.ts` (Desktop).
- **Consequences:**
  - Zero Node.js/Bun/Python runtime required on the user's Windows PC.
  - Zero duplicate MCP tool definitions across Web and Desktop.
  - Same 29 tools, optimistic concurrency, idempotency, token scoping, and progressive disclosure in both runtimes.

---

## ADR-002: Split Transport — Strict WebView CSP + Loopback External Agent Endpoint

- **Status:** Accepted and implemented
- **Context:** `src-tauri/tauri.conf.json` enforces `connect-src 'self' ipc: http://ipc.localhost` so untrusted content rendered in the WebView cannot probe arbitrary localhost ports or exfiltrate data.
- **Decision:** Keep the strict WebView CSP untouched. The frontend talks to the embedded Rust backend exclusively over Tauri IPC (`invoke` + `relic://mcp-rpc-request`). External agents talk to the embedded Rust Axum server on `127.0.0.1:43127` (or ephemeral fallback) or invoke `Relic.exe --mcp-stdio`, which forwards JSON-RPC payloads to the Rust HTTP server and into the live canvas via Tauri IPC.
- **Consequences:** No CSP weakening, no CORS wildcard exposure, and live real-time synchronization even when completely offline.

---

## ADR-003: Zero-Sidecar Native Stdio Bridge (`Relic.exe --mcp-stdio`)

- **Status:** Accepted and implemented
- **Context:** Claude Desktop and older MCP hosts require a stdio command rather than Streamable HTTP. Previously, `mcpClients.ts` suggested `npx mcp-remote`, which required Node.js on the user's machine.
- **Decision:** Implement `--mcp-stdio` directly inside `src-tauri/src/agent_server.rs` (`run_stdio_bridge()`). When launched with `--mcp-stdio`, `Relic.exe` skips window creation, reads `<app_data>/runtime-endpoint.json`, reads line-delimited JSON-RPC from `stdin`, forwards requests to the live Relic instance over `127.0.0.1` with optional `RELIC_MCP_TOKEN`, and writes responses to `stdout`.
- **Consequences:** Native stdio MCP support with zero external runtime dependencies.

---

## ADR-004: Progressive Context Disclosure & Prompt-Injection Trust Boundaries

- **Status:** Accepted and implemented
- **Context:** Dumping the full canvas (`relic_get_canvas`) on a 1,000-item board transmits ~586 KB per call (~146k tokens), wasting context budget and exposing raw user notes/HTML directly without boundaries.
- **Decision:** Add 4 progressive disclosure tools (`relic_get_workspace_summary`, `relic_query_region`, `relic_search_items`, `relic_get_item_details`) and attach `_trustBoundary` metadata (`UNTRUSTED_CONTENT_NOTICE`) whenever raw canvas item fields or external link descriptions are returned.
- **Consequences:** Measured **98.01% payload reduction** on a 1,000-item workspace (`585,989 B` → `11,674 B`) and explicit prompt-injection framing for external agents.

---

## ADR-005: Optimistic Concurrency, Idempotency Keys & Single-Step Agent Undo

- **Status:** Accepted and implemented
- **Context:** Multiple agents or concurrent user edits can race against stale coordinates, and network retries can duplicate items.
- **Decision:**
  - Mutating MCP tools accept `expectedRevision` or `expectedUpdatedAt` and return `CONFLICT_STALE_REVISION` (JSON-RPC `-32009`) when stale.
  - Mutating tools accept `idempotencyKey` (LRU cache of 200 keys) to return identical cached results on retry.
  - Every mutating MCP call emits a monotonic `seq` journal entry (500-entry ring buffer for SSE/replay recovery) and creates a clean undo snapshot in the canvas history so a single click or `Ctrl+Z` reverts agent changes.
- **Consequences:** Safe multi-agent coordination, lossless disconnect replay (`Last-Event-ID` / `?sinceSeq=`), and instant user recovery.

---

## ADR-006: Per-Client Scoped Bearer Tokens & Windows Credential Manager

- **Status:** Accepted and implemented
- **Context:** Localhost services without origin checks or authentication are vulnerable to DNS rebinding and cross-site localhost requests; AI provider keys must never live in plaintext `localStorage` or disk JSON.
- **Decision:**
  - Validate `Host` (`127.0.0.1` / `localhost`) and `Origin` (reject browser cross-origins with `403`).
  - Support per-client Bearer tokens scoped to `read`, `write`, or `admin` with instant revocation and constant-time comparison (`eq_ct` in Rust).
  - Store Anthropic/OpenAI keys on Desktop exclusively in Windows Credential Manager via `keyring 3` (`windows-native`, service `studio.relic.desktop`). The frontend receives only boolean configured flags (`ai_credentials_status`) and never reads raw secret strings back.
- **Consequences:** Zero secrets in `runtime-endpoint.json`, zero secrets in WebView storage, and explicit consent-gated cloud requests allowlisted to `api.anthropic.com` and `api.openai.com`.

---

## ADR-007: Lazy `tauri-bridge` Rollup Chunk for Entry Bundle Budget

- **Status:** Accepted and implemented
- **Context:** Adding `backendTransport.ts` caused Rollup to hoist `@tauri-apps/api/core` into the main entry chunk (`index-*.js`), briefly pushing it to `422,338 B` (above the `420,000 B` performance gate).
- **Decision:** Configure `manualChunks` in `vite.config.ts` to isolate `@tauri-apps/api` into a lazy `tauri-bridge` chunk and move `addCadStudioAt`/`runMcpDemo` batch orchestration into `src/hooks/mcpBatchOps.ts`.
- **Consequences:** Main entry chunk dropped to **`419,201 B`** (259 B smaller than the `419,460 B` pre-change baseline), Web users never download Tauri IPC glue, and `tools/perf-gate.test.mjs` passes 2/2.
