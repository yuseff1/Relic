# Relic 0.1.7 — Baseline Reality Audit, Production Readiness Matrix & Decision Log

**Audit date:** 2026-12-15 (Container baseline: Node `v22.23.5`, Linux gVisor 4-core / 4 GB RAM, no `rustc`/`cargo`, no Windows WebView2, no RTX 5060)  
**Baseline version:** `0.1.7` (`package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` all aligned at `0.1.7`).

## 1. Verified Baseline Measurements (0.1.7)

| Check | Command | Measured Result | Status |
| --- | --- | --- | --- |
| Icon & design discipline | `node tools/check-relic.mjs` | 0 stock icon packages, all checks passed | PASS |
| Production build | `NODE_ENV=production npm run build` | `dist/assets/index-*.js` = **419,571 B** (limit `420,000 B` — **429 B headroom!**) | PASS (razor-thin) |
| Unit & invariant suite | `npm test` | **71 / 71** tests passed across `core`, `server`, `runtime` | PASS |
| Headless persistence check | `npm run --silent headless` | `ok: true`, `restartedObjectCount: 5`, `restartedFolderCount: 2` | PASS |
| Performance gate | `node --test tools/perf-gate.test.mjs` | **2 / 2** passed (requires `NODE_ENV=production` build) | PASS |
| Atlas prototype eval | `node --import tsx tools/atlas-eval.ts` | `Overall 120/120`, warm RGBA→tree `157.8–183.5 ms` | PASS (experimental only) |

> **Important build environment observation:** Shell environments that pre-set `NODE_ENV=development` cause `vite build` to emit a ~639 kB non-production entry chunk and trip `tools/perf-gate.test.mjs`. Production verification must run with `NODE_ENV=production` (while keeping `package.json` scripts cross-platform for Windows PowerShell).

## 2. Production Readiness Matrix (0.1.7 Baseline vs. Target)

| Area | Implemented at 0.1.7 | Simulated / Partial | Unverified Here (Windows Required) | Missing / Confirmed Defects at 0.1.7 |
| --- | --- | --- | --- | --- |
| **Canvas, pan/zoom, spatial folders** | Canvas2D engine, R-tree (`FlatSpatialIndex`), mipmap LRU cache, folder enter/breadcrumb/search scope | Demo Studio uses bundled fixtures | 120 Hz RTX 5060 GPU frametimes, WebView2 compositor | No visual representation for editable Creative Direction cards or marked detail regions |
| **Capture & asset persistence** | SHA-256 hashing, deduplication, drag/drop, URL SSRF-checked opt-in preview, video poster/frame extraction | IndexedDB preview in browser vs SQLite WAL in Node tests | Multi-GB native Tauri streaming transfer (`src-tauri/src/transfer.rs`) | **Defect T1:** `useCaptureActions.ts` writes assets to IndexedDB *before* committing the reference; failed commits leak orphan blobs, and mid-capture workspace/folder switches can commit stale captures into the wrong workspace/folder |
| **Backup, restore & recovery** | NDJSON v2 streaming export, desktop `validateBackup` + `restoreEmptyLibrary` | Browser `importLibraryStream` lacks full pre-validation | Windows Downloads export & large archive restore | **Defect T2:** NDJSON v2 has no trailing manifest/digest record, so valid-prefix truncation goes silently undetected. **Defect T3:** Browser `importLibraryStream` writes partial chunks before full validation, risking half-restored state on corrupt archives |
| **Runtime, permissions & undo** | `RelicRuntime` serialized queue, `PermissionBroker` default-deny + CaMeL taint blocking, `ResourceGovernor`, 43/43 invariant tests | `IndexedDbRuntimeBridge` keeps relationships/idempotency in memory | OS-level process sandboxing (`exec.shell` intentionally blocked) | **Defect T5:** `IndexedDbRuntimeBridge.idempotency` map is unbounded across long sessions; grouped multi-object agent undo not yet exposed as a first-class workflow |
| **Bottom prompt & AI boundary** | Liquid Glass `PromptBar` + `ModelPicker` + separate retractable `GooeyInput` search | Model list is UI-only (`preview`, `claude-opus`, etc.) | Windows DPAPI / Credential Manager secret storage | **Defect T4:** `PromptBar.tsx` does not wire `onSubmit` at all; zero provider abstraction, zero consent preview, zero usage/cost caps, zero local offline synthesis |
| **Taste memory & context assembly** | `capability_payloads` storage table & lazy `CapabilityRegistry` | Atlas visual clustering prototype (experimental, default-off) | Human blind agreement eval (`>=24/30`) on Atlas & creative directions | Missing detail-region/crop marking, missing confirmed vs. inferred Taste Memory with provenance/edit/delete, missing deterministic context assembler (`>=99%` reduction, `<100 ms` p95 at 100k items) |
| **Creative direction workflow** | None | None | Real-user creative preference evaluation | Missing structured editable creative direction model, deterministic typography/layout Canvas2D + PNG/SVG/CSS renderer, attribution inspection, accept/reject/duplicate/undo loop |

## 3. Architectural Challenge & Core Decisions

1. **Challenge to naive "bundle an LLM SDK + AI chat panel" assumption:**
   - **Decision:** Reject chat sidebars and reject eager bundling. With only **429 bytes** left under the `420,000`-byte production entry ceiling and `useLibrarySession.ts` at **250 / 250 lines**, every new AI, taste, context, and creative direction module MUST live behind dynamic `import()` / `React.lazy` boundaries and dedicated hooks (`useCreativeAgent.ts`).
2. **Challenge to "cloud-only AI" assumption:**
   - **Decision:** Ship a **Local Studio (Offline)** deterministic synthesis engine as the default provider. It analyzes actual selected references (dimensions, aspect ratio, color measurements/palettes, typography specs, marked detail regions, notes, tags, and confirmed Taste Memory preferences) to generate **3 genuinely distinct, editable structured creative directions** with **zero network calls, zero API key, zero cost**. Cloud providers (Anthropic / OpenAI) sit behind an explicit opt-in provider boundary (`/api/ai/structured` on server, zero secrets in browser, mandatory pre-flight consent showing exact byte payload, destination host, and token/cost cap).
3. **Challenge to "raster-only image generation" assumption:**
   - **Decision:** Creative directions are **structured, editable design documents** (`CreativeDirectionSpec`, stored via `capabilityType: 'content-draft'` + lossless persistence across Memory, IndexedDB, SQLite WAL, and NDJSON v2), rendered deterministically at crisp high-DPI via Canvas2D and exportable to **PNG + CSS design tokens**. Typography scale, framing, spacing, restraint, alignment, palette, and copy remain 100% directly editable—not baked into uneditable pixels.
4. **Challenge to silent taste inference:**
   - **Decision:** Strictly separate **`inferred`** signals (captured from accept/reject/edit actions, never silently promoted into defaults) from **`confirmed`** Taste Memory rules (explicitly confirmed by the user, scoped to `folder | workspace | global`, carrying provenance to source references, editable and deletable in one click).
5. **Challenge to Atlas default-on:**
   - **Decision:** Keep Atlas **strictly experimental and off by default** (`NEON_HANDOFF.md` & `IMPOSSIBLE.md`) until it clears `>=24/30` human agreement in the pre-registered blind evaluation protocol.
