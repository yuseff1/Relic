# Performance & Efficiency Report

All metrics below distinguish between **measured Linux CI/container measurements** (reproducible now) and **Windows native runtime measurements** (to be collected on the target Windows 11 machine via `docs/desktop/LOCAL_HANDOFF.md`).

---

## 1. Frontend Entry Bundle Budget (Measured)

Hard gate enforced by `tools/perf-gate.test.mjs`: `dist/assets/index-*.js <= 420,000 bytes`.

| Metric | Baseline (Before Parity Work) | Peak Before Chunk Split | Final (Current) | Budget | Status |
| --- | --- | --- | --- | --- | --- |
| Main entry (`dist/assets/index-*.js`) | `419,460 B` | `422,338 B` | **`419,201 B`** | `<= 420,000 B` | **PASS (-259 B vs baseline)** |
| `src/App.tsx` LOC | 577 | 586 | **`576`** | `<= 600` | **PASS** |
| `src/hooks/useLibrarySession.ts` LOC | 247 | 247 | **`247`** | `<= 250` | **PASS** |
| Perf gate test (`tools/perf-gate.test.mjs`) | 2/2 | 1/2 | **2/2** | 2/2 | **PASS** |

### Why the Bundle Stayed Below Baseline Despite Adding Full Desktop Parity
1. `@tauri-apps/api` is isolated into a lazy `tauri-bridge` chunk in `vite.config.ts` so Web sessions never parse Tauri IPC bindings on initial paint.
2. `src/core/desktopMcpWorker.ts` and `src/server/mcpServer.ts` are dynamically imported only when running in Tauri Desktop mode, keeping the Web entry bundle unaffected.
3. Heavy CAD studio / MCP demo batch flows live in `src/hooks/mcpBatchOps.ts` and are dynamically loaded on user action.

---

## 2. Progressive Context Disclosure — Token & Payload Benchmark (Measured)

Measured via `src/server/agentRuntime.test.ts` on a realistic **1,000-item mixed workspace** (notes, links, typography, CAD artifacts, design cards, and folders) running on Node.js (Linux x86_64 container, warm process).

| Strategy | Calls Made | Total Serialized Payload | Approx. Tokens (~4 chars/token) | Reduction vs Full Dump |
| --- | --- | --- | --- | --- |
| Naive full snapshot (`relic_get_canvas`) | 1 | `585,989 B` | ~146,500 tokens | Baseline |
| Progressive disclosure (`relic_get_workspace_summary` + `relic_query_region` + `relic_get_item_details`) | 3 | **`11,674 B`** (`1,780 B` + `8,021 B` + `1,873 B`) | **~2,918 tokens** | **98.01% smaller** |

---

## 3. MCP Query Latency Under 1,000-Item Load (Measured)

Measured via `src/server/agentRuntime.test.ts` across **200 consecutive mixed queries** (`relic_get_workspace_summary`, `relic_query_region`, `relic_search_items`) on a 1,000-item workspace:

| Percentile | Measured Latency | Target | Status |
| --- | --- | --- | --- |
| p50 | **`0.343 ms`** | `< 5 ms` | **PASS** |
| p95 | **`1.277 ms`** | `< 20 ms` | **PASS** |
| p99 | **`2.727 ms`** | `< 50 ms` | **PASS** |

---

## 4. Canvas Panning & Dragging Isolation

- Panning, zooming, and card dragging run on the renderer's own state and animation frames; MCP snapshot syncing in `useMcpBridge.ts` is debounced (`180 ms` on Desktop, `250 ms` on Web) and only fires on discrete item/folder/connection mutations, never during pointer pan or camera zoom ticks.
- Outbound URL preview fetching (`capture_url`) and cloud AI calls (`ai_structured_request`) execute off the renderer thread inside Rust Tokio worker tasks on Desktop.

---

## 5. Windows Native Runtime Targets (To Measure on Target PC)

Because this Linux container has no `rustc`/`cargo` or Windows WebView2 runtime, the following native metrics are explicitly scheduled in `docs/desktop/LOCAL_HANDOFF.md`:

- **Cold startup to interactive canvas** (first launch after reboot) — target `< 2.5 s` p95.
- **Warm startup to interactive canvas** (subsequent launches) — target `< 1.2 s` p95.
- **Idle RSS memory** (empty board and 200-item board) — record `Relic.exe` + WebView2 subprocess totals.
- **Embedded HTTP server bind latency** (`127.0.0.1:43127` ready in `runtime-endpoint.json`) — target `< 150 ms`.
- **Clean exit latency** (`Relic.exe` process count returns to `0` within `2 s` of window close).
