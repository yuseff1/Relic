# Relic Production Architecture — Desktop Native & Web Parity

## 1. Architectural Decision: Hybrid Embedded Rust + Shared TypeScript Domain Core

We evaluated four architectures for supporting both installed Windows Desktop (`Relic.exe`) and Web preview:

| Criterion | 1. Pure Tauri IPC Only | 2. Embedded Rust HTTP + Full Rust Rewrite of MCP/CAD | 3. Managed Node/Bun Sidecar | 4. Hybrid: Embedded Rust Native Infrastructure + Shared TS `RelicMcpHub` (Chosen) |
| --- | --- | --- | --- | --- |
| **External Agent Interop** | Fails — Claude Code, Codex, Antigravity, OpenCode cannot call Tauri IPC | Full HTTP + stdio | Full HTTP + stdio | Full Streamable HTTP (`127.0.0.1`) + built-in native `Relic.exe --mcp-stdio` |
| **Zero User Prerequisites** | Yes | Yes | No (must bundle ~60–100 MB Node/Bun binary) | Yes — single native Rust binary, zero Node/Bun/Python |
| **Single Source of Truth** | Yes | No — duplicates 2,900+ LOC of CAD, Taste DNA, spatial frames, and 29 MCP tools | Yes | Yes — exact same browser-safe `RelicMcpHub` runs in Express AND Desktop WebView |
| **Memory & Startup Overhead** | Minimal | Low (~10 MB) | High (+60–120 MB extra process + spawn latency) | Low (~6–12 MB Tokio/Axum in-process; instant bind) |
| **WebView CSP Preservation** | Full | Full | Weakens CSP if WebView calls localhost | Full — WebView stays locked to `connect-src 'self' ipc: http://ipc.localhost` |
| **Lifecycle / Orphan Risk** | None | None | High on Windows crash | None — in-process Tokio task tied to Tauri `RunEvent::Exit` + `oneshot` shutdown |

## 2. System Topology

```text
External Agents (Claude Code · Codex · Antigravity · OpenCode · Cursor)
        │  Streamable HTTP (POST http://127.0.0.1:43127/api/mcp + Bearer token)
        │  OR native stdio (`Relic.exe --mcp-stdio` -> reads runtime-endpoint.json)
        ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Relic.exe (Single Native Rust / Tauri 2 Process — Zero Sidecars)     │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ Embedded Rust Services (src-tauri/src/)                        │  │
│  │ • agent_server.rs : 127.0.0.1 Axum HTTP, Host/Origin guard,    │  │
│  │   Bearer token + scope enforcement, rate limit, op cancel,     │  │
│  │   bounded event journal, --mcp-stdio bridge, graceful shutdown │  │
│  │ • media_fetch.rs + net_guard.rs : DNS-pinned outbound capture  │  │
│  │ • credentials.rs : Windows Credential Manager (keyring) +      │  │
│  │   consent-gated Anthropic/OpenAI HTTPS proxy                   │  │
│  │ • board_store.rs : Atomic local board snapshots                │  │
│  └──────────────────────────┬─────────────────────────────────────┘  │
│                             │ Tauri IPC (relic://mcp-rpc-request     │
│                             │   <-> mcp_rpc_response oneshot)        │
│  ┌──────────────────────────▼─────────────────────────────────────┐  │
│  │ WebView2 Frontend (dist/, CSP: connect-src 'self' ipc: ...)    │  │
│  │ • backendTransport.ts : Unified Web/Desktop adapter            │  │
│  │ • desktopMcpWorker.ts : Lazy-loaded shared RelicMcpHub (29     │  │
│  │   tools, 3D CAD compiler, Taste DNA, optimistic concurrency)   │  │
│  │ • useMcpBridge.ts + mcpBatchOps.ts : Live canvas apply + Undo  │  │
│  └────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────┘
```

On Web preview (`server.ts`), Express mounts the exact same `RelicMcpHub`, `mediaFetcher.ts`, `boardStore.ts`, and `/api/ai/structured` routes, while `backendTransport.ts` routes frontend calls to `/api/*` instead of `invoke(...)`.

## 3. Lifecycle & Port Allocation

1. On desktop startup, `agent_server::start_embedded_server` binds `127.0.0.1:43127` (or `RELIC_MCP_PORT`), falling back cleanly to `127.0.0.1:0` if occupied (and always using an ephemeral port during `--verify-relic` so concurrent test runs never collide).
2. A secret-free discovery manifest is written atomically to `<app_data>/runtime-endpoint.json` containing `{ pid, port, endpoint, protocolVersion, executablePath, startedAt }`. Bearer tokens are NEVER written to the discovery file.
3. On `RunEvent::ExitRequested` / `RunEvent::Exit`, the Rust `AgentServerState` triggers its `oneshot` shutdown signal and removes `runtime-endpoint.json`, leaving zero orphaned processes or stale port files.

## 4. Bundle Discipline

- `@tauri-apps/api` is isolated into a lazy `tauri-bridge` chunk via `vite.config.ts` so Web users do not download Tauri IPC glue on initial paint.
- `desktopMcpWorker.ts` (`79.19 kB` uncompressed), `backendTransport.ts` (`7.07 kB`), and `McpPopover.tsx` (`20.85 kB`) are dynamically imported on demand.
- Production entry chunk `dist/assets/index-*.js` is **419,201 bytes** (under the 420,000-byte gate, 259 bytes smaller than baseline `419,460` B).
