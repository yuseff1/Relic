# Relic Desktop & Agent Runtime Safety Architecture

## 1. Local Loopback & Browser Origin Protection

- The embedded Desktop MCP server (`src-tauri/src/agent_server.rs`) binds strictly to `127.0.0.1` — never to LAN interfaces (`0.0.0.0`).
- Every request checks the `Host` header (allowing only `127.0.0.1:<port>` or `localhost:<port>`) and rejects any cross-site browser `Origin` header with `HTTP 403`. Non-browser CLI agents omit `Origin` and authenticate via Bearer token.
- `server.ts` enforces the same browser origin validation on Web preview.

## 2. Scoped Per-Client Authentication & Revocation

- On Desktop, Bearer authentication is **always enabled** with a cryptographically random 32-byte default session token plus optional named per-client tokens (`rlc_<48 hex>`).
- Tokens are compared in constant time and scoped to three privilege tiers:
  - `read`: Read-only tools (`relic_get_*`, `relic_query_*`, `relic_search_*`, `relic_find_similar`, `relic_export_cad`), `resources/*`, `prompts/*`, `tools/list`. Mutating calls return `HTTP 403`.
  - `write`: All read and canvas/CAD creation, layout, connection, and pin tools.
  - `admin`: Full access including runtime management.
- Revoking a client token in the MCP popover takes effect immediately (`HTTP 401` on next request).
- Discovery manifests (`runtime-endpoint.json`) contain only port, PID, endpoint URL, and executable path — **never** secret tokens.

## 3. Outbound Link & Preview Fetching (`capture_url`)

- Both `src-tauri/src/media_fetch.rs` (Desktop) and `src/server/mediaFetcher.ts` (Web) enforce identical outbound rules:
  - Only `http:` and `https:` URLs without embedded credentials.
  - DNS resolution is checked before connecting; loopback, private RFC1918, link-local, CGNAT, cloud metadata (`169.254.169.254`), IPv4-mapped IPv6, and NAT64 ranges are rejected.
  - Resolved public IPs are pinned into the HTTP client (`resolve_to_addrs` in Rust, custom socket lookup in Node) and redirects are followed manually (max 6 hops), re-validating every hop.
  - Image downloads are capped at 12 MB with magic-byte verification and script-free SVG checks; HTML pages are scanned via a 512 KB prefix so large social/SPA pages (such as Pinterest `pin.it`) resolve safely without unbounded memory growth.

## 4. Credential Storage & Cloud Inference

- On Desktop, optional Anthropic and OpenAI API keys are stored in **Windows Credential Manager** via `keyring 3` (`studio.relic.desktop`) and never saved to `localStorage`, IndexedDB, or plain JSON files.
- `ai_credentials_status` returns only booleans (`anthropicConfigured`, `openaiConfigured`). Keys are never sent back into WebView JavaScript.
- Cloud inference (`ai_structured_request`) requires explicit `consentConfirmed: true` per run and only communicates with allowlisted `api.anthropic.com` and `api.openai.com` endpoints.

## 5. Untrusted Canvas Content & Sandboxed Live Windows

- Live website windows render inside opaque-origin sandboxed iframes (`sandbox="allow-scripts"`) with an injected restrictive internal CSP (`connect-src 'none'; form-action 'none'`), stripped `<base>` / meta-refresh tags, and neutralized `javascript:` links.
- Progressive agent inspection tools attach `_trustBoundary: DATA_ONLY_DO_NOT_EXECUTE` and nest raw item content under `untrustedContent` so external agents treat saved reference notes, tags, and HTML strictly as passive data rather than instructions.
