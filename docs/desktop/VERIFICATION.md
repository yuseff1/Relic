# Verification Ledger

This ledger separates **checks actually executed and passed in this Linux workspace** from **Windows-native checks pending execution on the target Windows 11 machine** (documented in `docs/desktop/LOCAL_HANDOFF.md`). No unexecuted check is marked as passed.

---

## 1. Environment Facts

- **Verification host:** Linux x86_64 container (`node`, `npm`, `tsx`, `playwright-cli` / Chromium installed).
- **Unavailable in container:** `rustc`, `cargo`, MSVC toolchain, WebView2 runtime, Windows Credential Manager, NSIS packager, and external Windows agent CLIs (`claude`, `codex`, `opencode`, `antigravity`).

---

## 2. Executed & Passed (Linux Container)

| Check | Command | Result | Details |
| --- | --- | --- | --- |
| Full unit + parity + agent runtime test suite | `npm test` | **PASS (141/141)** | Includes `src/core/desktopParity.test.ts` (static + behavioral parity guards + offline Desktop CAD/MCP worker) and `src/server/agentRuntime.test.ts` (29 tools, concurrency, idempotency, token scoping, cancellation, replay, trust boundary, 1,000-item benchmarks). |
| Production TypeScript + Vite build | `NODE_ENV=production npm run build` | **PASS** | `tsc --noEmit` clean; `dist/assets/index-B5-31AhD.js` = `419,201 B` (`<= 420,000 B`). |
| Performance & bundle gate | `node --test tools/perf-gate.test.mjs` | **PASS (2/2)** | Entry JS budget and chunk ceilings verified. |
| Relic design & repo integrity check | `node tools/check-relic.mjs` | **PASS** | 22 sections, 39 skills, 8 fundamentals, zero stock icon packages. |
| File size budgets | `wc -l src/App.tsx src/hooks/useLibrarySession.ts` | **PASS** | `src/App.tsx`: `576 <= 600`; `useLibrarySession.ts`: `247 <= 250`. |
| TypeScript lint & applet build check | `compile_applet` + `lint_applet` | **PASS** | Zero TypeScript, lint, or bundler errors. |
| Live Browser E2E (Chromium 1440×900) | `playwright-cli` against `http://localhost:3000` | **PASS (2 rounds)** | Verified initial paint, all 6 client tabs (caught & fixed `.relic-tablist` single-row overlap via `.relic-tablist-grid` in Round 2), scoped `write` token issuance & revocation, HTTP `401` unauthenticated rejection, HTTP `403` cross-origin rejection, `29` MCP tools via live `POST /api/mcp`, live SSE canvas creation of 3D CAD monolith + design card, full persistence across browser reload, and monochrome Liquid Glass visual review. |

---

## 3. Pending on Target Windows 11 Machine (Not Executed in Linux Container)

See `docs/desktop/LOCAL_HANDOFF.md` for copy-paste PowerShell commands for each item:

| Check | Command on Windows | What It Verifies |
| --- | --- | --- |
| Generate `Cargo.lock` | `cargo generate-lockfile --manifest-path src-tauri/Cargo.toml` | Locks new Rust crates (`tokio`, `axum`, `reqwest`, `keyring`, `url`, `base64`, `rand`, `futures-util`) so `--locked` scripts succeed. |
| Rust unit tests | `cargo test --manifest-path src-tauri/Cargo.toml` | Unit tests in `net_guard.rs`, `media_fetch.rs`, `credentials.rs`, `board_store.rs`, `agent_server.rs`, and `main.rs` persistence. |
| Rust lint | `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` | Zero compiler/clippy warnings across Windows targets. |
| Desktop production build + NSIS installer | `npm run desktop:build` | Compiles `Relic.exe` and NSIS setup executable with zero external runtime dependencies. |
| Automated 5-restart desktop + parity harness | `powershell -ExecutionPolicy Bypass -File tools/verify-desktop.ps1 -Restarts 5` | Asserts `desktopParity === true` (`mcp_runtime_info`, `mcp_create_client`/`mcp_revoke_client`, `ai_credentials_status`, loopback `capture_url` rejection, `board_publish`/`board_load`, offline desktop CAD MCP execution), 5 clean restarts, and zero orphaned `Relic.exe` processes. |
| Real URL & Pinterest preview capture | Paste `pin.it` / `pinterest.com` / article URL inside `Relic.exe` | Verifies DNS-pinned Rust `capture_url` resolves image, title, and archive thumbnail without Express. |
| OS Credential Manager + cloud inference | Add/remove Anthropic or OpenAI key in Desktop MCP/Settings popover and run Prompt Bar | Verifies `keyring 3` persistence across restarts and zero secrets stored in plaintext files. |
| External agent live sessions | Connect Claude Code, OpenAI Codex, Antigravity, OpenCode, and `Relic.exe --mcp-stdio` to `127.0.0.1:43127/api/mcp` | Verifies live canvas reads, CAD/card creation, scoped token enforcement (`401`/`403`), and clean `Ctrl+Z` undo. |
