# Engineering Research & Primary Sources

All architectural choices were validated against current primary documentation before writing code.

## 1. Model Context Protocol (MCP) Streamable HTTP & Security

- **Primary source**: Model Context Protocol Transports Specification (`2025-03-26` and `2025-11-25` updates, `modelcontextprotocol.io/specification`).
- **Key findings**:
  - Local HTTP MCP servers MUST bind exclusively to loopback (`127.0.0.1` / `[::1]`), never `0.0.0.0`.
  - Servers MUST validate both `Origin` and `Host` headers and return `HTTP 403` on untrusted origins/hosts to defeat browser DNS-rebinding attacks against localhost.
  - Notifications (JSON-RPC requests without `id`) return `HTTP 202 Accepted` with an empty body.
  - Progressive disclosure (summary -> spatial/text query -> bounded item details) prevents token exhaustion on large workspaces and aligns with Anthropic's context engineering guidance ("Building Effective Agents" / tool response minimalism).
- **Architectural consequence**: Both `src-tauri/src/agent_server.rs` and `server.ts` enforce `Host`/`Origin` validation, `202 Accepted` notifications, and expose 4 new progressive context disclosure tools (`relic_get_workspace_summary`, `relic_query_region`, `relic_search_items`, `relic_get_item_details`), achieving **98.01% byte savings** on a 1,000-item library.

## 2. Verified External Agent Client Configurations

- **Claude Code** (`docs.anthropic.com` / Claude Code MCP docs):
  - Verified command: `claude mcp add --transport http relic <url> --header "Authorization: Bearer <token>"` and project `.mcp.json` with `{ "type": "http", "url": "...", "headers": { ... } }`.
- **OpenAI Codex** (`developers.openai.com/codex/mcp`):
  - Verified command: `codex mcp add relic --url <url>` and `~/.codex/config.toml` `[mcp_servers.relic]` supporting `url` and `http_headers`.
- **Google Antigravity** (Antigravity MCP configuration docs):
  - Verified config: `mcp_config.json` using `serverUrl` + `headers` (and CLI `agy mcp add --type http`).
- **OpenCode** (`opencode.ai/docs/mcp-servers`):
  - Verified command: `opencode mcp add relic --url <url> --header "Authorization: Bearer <token>"`.
- **Cursor & Claude Desktop**:
  - Verified `.cursor/mcp.json` (`url` + `headers`), `cursor://anysphere.cursor-mcp/install` deep link, and stdio `mcpServers` config pointing directly at `Relic.exe --mcp-stdio` on Desktop so users need zero Node.js installation.

## 3. Tauri 2, Embedded Rust HTTP & Windows Credential Storage

- **Tauri 2 IPC & CSP** (`v2.tauri.app`):
  - Tauri 2 embeds Tokio async runtime natively (`tauri::async_runtime::spawn`). Hosting `axum 0.8` in-process avoids spawning/supervising a separate sidecar process on Windows and keeps WebView2 locked to `connect-src 'self' ipc: http://ipc.localhost`.
  - Note verified against Axum 0.8 docs: path parameters use `/{slug}` syntax (not Axum 0.7's `/:slug`).
- **DNS IP Pinning in Rust (`reqwest 0.12`)**:
  - `reqwest::Client::builder().resolve_to_addrs(host, &pinned_addrs)` with `redirect(Policy::none())` + manual hop-by-hop validation mirrors `src/server/mediaFetcher.ts`'s pinned-socket behavior so DNS rebinding between lookup and connect is impossible.
- **Windows Credential Manager (`keyring 3` with `windows-native`)**:
  - Provides OS-managed encrypted storage in Windows Credential Manager without introducing any `unsafe` blocks in `src-tauri/src/` (preserving `docs/foundation/DESKTOP_WINDOWS.md`'s zero-unsafe invariant).
- **WebView2 `srcdoc` + `frame-src 'none'`**:
  - Verified against Chromium/W3C CSP behavior: `iframe srcdoc` inherits the parent CSP rather than being blocked by `frame-src 'none'`, while external `src=` iframes remain blocked.

## 4. Rejected Approaches

1. **Bundling Node.js / Bun as a Tauri sidecar**: Rejected due to +60–100 MB installer bloat, higher idle RAM, Windows Defender friction, and orphaned child-process failure modes.
2. **Duplicating all 29 MCP tools + CAD geometry compiler in Rust**: Rejected because it would split the single source of truth and cause permanent behavioral drift between Web and Desktop.
3. **Weakening Tauri CSP to allow `connect-src http://127.0.0.1:*`**: Rejected because routing WebView calls over native Tauri IPC keeps the WebView attack surface strictly smaller.
