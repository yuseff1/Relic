# Windows 11 Local Build & Verification Handoff

Use this runbook on the target Windows 11 machine (with Rust, MSVC Build Tools, WebView2, and Node.js installed for building) to compile `Relic.exe`, run all Rust & Windows desktop parity tests, build the NSIS installer, and verify live external AI agents.

> **Why this runbook exists:** The build container used to author and verify the TypeScript/Web/Browser layers runs Linux x86_64 without `rustc`/`cargo` or Windows WebView2. All TypeScript tests (141/141), production bundle checks (`419,201 B <= 420,000 B`), and Chromium browser E2E checks already passed on Linux. Every command below verifies the compiled Rust + Windows desktop runtime on real hardware.

---

## Step 1 — Generate `src-tauri/Cargo.lock` (Required First Time)

`package.json` passes `--locked` to `cargo` in `desktop:build` and `desktop:test`. Because new Rust dependencies (`tokio`, `axum`, `reqwest`, `futures-util`, `url`, `base64`, `rand`, `keyring`) were added without a local Rust toolchain, generate and commit `src-tauri/Cargo.lock` first:

```powershell
cargo generate-lockfile --manifest-path src-tauri/Cargo.toml
```

---

## Step 2 — Compile & Test Rust Backend Modules

Run all Rust unit tests (`net_guard`, `media_fetch`, `credentials`, `board_store`, `agent_server`, and atomic workspace persistence) plus strict Clippy lints:

```powershell
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

Expected: All Rust tests pass with `0` failures and `0` Clippy warnings.

---

## Step 3 — Run Full JS/TS Verification, Production Build & Desktop Installer

```powershell
npm ci
npm test
node tools/check-relic.mjs
$env:NODE_ENV="production"
npm run build
node --test tools/perf-gate.test.mjs
npm run desktop:build
```

Expected:
- `npm test`: `141/141` pass.
- `tools/perf-gate.test.mjs`: `2/2` pass (`dist/assets/index-*.js <= 420,000 B`).
- `npm run desktop:build`: produces `src-tauri/target/release/Relic.exe` and the NSIS installer under `src-tauri/target/release/bundle/nsis/`.

---

## Step 4 — Run Automated 5-Restart Desktop Persistence & Parity Harness

This harness launches the real compiled `Relic.exe` 5 consecutive times, verifies workspace persistence across restarts, asserts **`desktopParity === true`** (`mcp_runtime_info`, scoped client token create/revoke, `ai_credentials_status`, loopback `capture_url` rejection, `board_publish`/`board_load`, and offline Desktop CAD MCP execution), and verifies zero orphaned processes:

```powershell
powershell -ExecutionPolicy Bypass -File tools/verify-desktop.ps1 -Restarts 5
```

Confirm zero lingering processes after completion:

```powershell
Get-Process Relic -ErrorAction SilentlyContinue
```

Expected: Empty output (zero `Relic.exe` processes remaining).

---

## Step 5 — Install & Verify Standalone NSIS Package (Zero Dev Dependencies)

1. Run the generated NSIS installer from `src-tauri/target/release/bundle/nsis/Relic_*_x64-setup.exe`.
2. Launch installed **Relic** from the Start Menu (with no dev server or terminal running).
3. Verify the runtime discovery file was written without any secrets:

```powershell
Get-Content "$env:APPDATA\studio.relic.desktop\runtime-endpoint.json"
```

Expected JSON fields: `endpoint` (`http://127.0.0.1:43127/api/mcp`), `eventsEndpoint`, `port`, `pid`, `startedAt`, `requiresAuth`, `protocolVersion` — and **no tokens or API keys**.

---

## Step 6 — Verify Interactive Desktop Parity Flows

Inside the installed **Relic** desktop window:

1. **URL & Pinterest Preview Capture:** Paste a real `https://pin.it/...` or `https://www.pinterest.com/pin/...` link directly onto the canvas. Verify the preview resolves image, title, and archive thumbnail via native Rust `capture_url` with no Express server running.
2. **CAD Creation & 3D Viewport:** Press `Cmd/Ctrl+K` or use the canvas menu to create a CAD Studio artifact, orbit/inspect the 3D scene, edit parameters, reload/restart Relic, and verify full persistence.
3. **OS Credential Manager (Cloud AI):** Open the MCP / Agent popover (`Connect`) -> Desktop AI Credentials, save an Anthropic or OpenAI key, restart Relic, confirm it still displays as configured (without ever displaying the raw key), run a prompt in the Prompt Bar, then delete the key and confirm removal from Windows Credential Manager (`cmdkey /list | findstr relic`).
4. **Board Share & Remix:** Publish a board snapshot from the desktop app, confirm it writes atomically under `$env:APPDATA\studio.relic.desktop\boards\`, and load/remix it back onto the canvas.

---

## Step 7 — Live External AI Agent Verification

Open the **Connect** (`MCP`) popover in Relic, open **Agent access & tokens**, issue a scoped `write` token, and test live external agent operations:

### A. Direct Streamable HTTP Smoke Test (PowerShell)

```powershell
$token = "<PASTE_WRITE_TOKEN>"
$headers = @{
  "Content-Type"  = "application/json"
  "Authorization" = "Bearer $token"
}

# 1. List tools (expect 29 tools)
$listBody = '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
(Invoke-RestMethod -Uri "http://127.0.0.1:43127/api/mcp" -Method Post -Headers $headers -Body $listBody).result.tools.Count

# 2. Read compact workspace summary
$sumBody = '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"relic_get_workspace_summary","arguments":{}}}'
Invoke-RestMethod -Uri "http://127.0.0.1:43127/api/mcp" -Method Post -Headers $headers -Body $sumBody

# 3. Create a live CAD artifact on the open canvas
$cadBody = '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"relic_create_cad","arguments":{"title":"Windows Live Agent Monolith","preset":"monolith","x":240,"y":180}}}'
Invoke-RestMethod -Uri "http://127.0.0.1:43127/api/mcp" -Method Post -Headers $headers -Body $cadBody
```

Confirm the new CAD card appears **immediately** on the running Relic canvas, and pressing `Ctrl+Z` reverts it in one step.

### B. Verify Negative Security Checks

```powershell
# Expect 401 when tokens are active and Authorization header is omitted
try {
  Invoke-RestMethod -Uri "http://127.0.0.1:43127/api/mcp" -Method Post -ContentType "application/json" -Body $sumBody
} catch { $_.Exception.Response.StatusCode.value__ }

# Expect 403 for forged cross-origin header
try {
  Invoke-RestMethod -Uri "http://127.0.0.1:43127/api/mcp" -Method Post -Headers @{ "Origin" = "https://evil.example"; "Authorization" = "Bearer $token" } -ContentType "application/json" -Body $sumBody
} catch { $_.Exception.Response.StatusCode.value__ }
```

### C. Native Stdio Bridge Smoke Test (`Relic.exe --mcp-stdio`)

```powershell
$env:RELIC_MCP_TOKEN = $token
'{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' | & "$env:LOCALAPPDATA\Programs\Relic\Relic.exe" --mcp-stdio
```

Expected: Single-line JSON-RPC response containing all 29 tools, then clean exit with zero GUI windows opened.

### D. Real External Agent CLIs (Copy Config Directly From Relic's MCP Popover)

1. **Claude Code:** Copy the `Claude` snippet from Relic's MCP popover and run `claude mcp add ...`, then ask Claude Code to inspect the canvas summary and create a linked moodboard + CAD study.
2. **OpenAI Codex:** Copy the `Codex` TOML snippet into `~/.codex/config.toml` and run a live board inspection + note placement.
3. **Google Antigravity / OpenCode / Cursor / Claude Desktop:** Copy the respective tab snippet from Relic's MCP popover and verify live canvas observation and single-step undo.

---

## Step 8 — Record Native Performance Numbers

Record and append to `docs/desktop/PERFORMANCE.md`:
1. Cold launch time to interactive canvas (ms).
2. Warm launch time to interactive canvas (ms).
3. Idle RAM (`Get-Process Relic, msedgewebview2 | Measure-Object WorkingSet64 -Sum`).
4. Clean shutdown verification (`Get-Process Relic` empty within 2 seconds of closing window).
