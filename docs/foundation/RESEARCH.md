# Relic Foundation · Primary-Source Research

All consequential architectural decisions in Relic's foundation are grounded in primary technical documentation, papers, specifications, and implementation evidence reviewed during this assignment. Where primary sources or host environments were unavailable, those gaps are recorded explicitly rather than filled from memory.

---

## Domain A · AI Agents, Harnesses & Structured Integration

### Primary Sources Consulted
- **Anthropic — *Effective Harnesses for Long-Running Agents*** (2025): Demonstrated why single-context agents fail across multi-session builds (premature completion claims, lost invariants, unverified "done" states). Prescribed an explicit separation between initializer setup and incremental execution, structured JSON acceptance criteria (`default: fail`), deterministic verification gates (unit tests + real browser automation), and durable progress logs.
- **OpenAI — Harness Engineering & Prompt Injection Resistance** (2025–2026): Framed reliability as `Agent = Model + Harness` — context compaction and rehydration, progressive tool disclosure (avoiding giant unindexed tool lists), and deterministic external verification outside the model. Documented architectural defenses against indirect prompt injection including *Plan-then-Execute*, *Dual-LLM*, and the *Rule of Two* (never combine untrusted input, sensitive data access, and external side effects without a deterministic gate).
- **ETH Zurich / Google DeepMind — CaMeL: *Defeating Prompt Injections by Design*** (`arXiv:2503.18813`): Proved that prompt-level guardrails cannot reliably defend against adaptive indirect prompt injection. Proposed separating **control flow** (privileged planner) from **data flow** (quarantined parser) and attaching explicit **capability / provenance metadata** to every piece of data so untrusted content cannot trigger privileged tool calls.
- **ETH Zurich / Invariant Labs — AgentDojo** (`arXiv:2406.13352`): Dynamic benchmark demonstrating high prompt-injection attack success rates against LLM agents when security checks rely on model compliance rather than deterministic runtime policy enforcement.
- **Google DeepMind — *Lessons from Defending Gemini Against Indirect Prompt Injections*** (2025): Showed that defense-in-depth requires isolating untrusted tool outputs, verifying user intent on state-changing actions, and enforcing policy boundaries outside the LLM.
- **Structured Agent Integration Protocols**:
  - **OpenCode (`anomalyco/opencode`)**: Exposes `opencode acp` speaking the **Agent Client Protocol (ACP)** over JSON-RPC stdio — structured session lifecycle, tool streaming, permissions, and cancellation without UI scraping.
  - **OpenAI Codex (`openai/codex`)**: Exposes `codex app-server` (structured JSON-RPC over stdio), adapted to ACP via `@agentclientprotocol/codex-acp`.
  - **Claude Code (`@anthropic-ai/claude-code` & `@anthropic-ai/sandbox-runtime`)**: Supports structured `--output-format stream-json`, MCP tool servers (`.mcp.json`), and OS-level process/filesystem/network sandboxing (`srt`).

### Architectural Takeaways & Rejected Approaches
- **Rejected**: Driving Relic via screenshot-and-click GUI automation for routine agent work. Every target agent runtime (Claude Code, Codex, OpenCode) speaks structured JSON-RPC / MCP / ACP.
- **Adopted**: Relic exposes a deterministic, self-describing programmatic command/query/event runtime (`RelicRuntime.describe()`, `dispatch()`, `query()`, `subscribe()`, `cancel()`) with explicit capability enforcement and data-taint boundaries outside any LLM.

---

## Domain B · Security, Isolation & Sandboxing

### Primary Sources Consulted
- **Model Context Protocol (MCP) Specification — Security Best Practices**: Highlights the **Confused Deputy** problem when a privileged local server executes tool calls influenced by untrusted data, requiring explicit user consent, narrow capability scopes, and strict origin/session verification.
- **Capability-Based Security (Object-Capability Model)**: Authority is represented by unforgeable, least-privilege, revocable grants tied to explicit scopes (`workspace.write`, `object.create`, `network.fetch`, etc.) rather than ambient process authority.
- **WebAssembly Component Model & WASI Preview 2 (`wasmtime`, WIT)**: Replaces coarse POSIX authority with WIT-typed capability handles passed explicitly into guests, plus fuel/epoch CPU interruption and bounded linear memory — ideal for future user-generated compute plugins.
- **Browser Sandbox Iframes (`HTML Living Standard`)**: Combining `sandbox="allow-scripts allow-same-origin"` allows a framed document to remove its own `sandbox` attribute and escape isolation. Generated apps rendered in webviews/iframes MUST use opaque origins (`sandbox="allow-scripts"` without `allow-same-origin`, or isolated dedicated origins) and communicate solely over a typed `postMessage` capability bridge.
- **OS-Level Process Sandboxing**: macOS Seatbelt (`sandbox-exec` / App Sandbox), Linux `bubblewrap`/Landlock/seccomp, and Windows Job Objects + AppContainer (required before enabling local terminal or shell execution on desktop).

### Counter-Evidence & Failure Modes
- Relying on regex blocklists or LLM system prompts to prevent shell/filesystem exfiltration fails reliably under indirect prompt injection (AgentDojo, CaMeL).
- Therefore, **privileged OS execution (`exec.shell`, arbitrary host FS) MUST remain disabled by default (`ISOLATION_UNAVAILABLE`)** in the browser/preview runtime and require verified OS sandboxing + explicit revocable user grant on native desktop.

---

## Domain C · Rust & Systems Engineering

### Primary Sources Consulted
- **Tokio Async Runtime & Channels Documentation**:
  - Unbounded channels (`mpsc::unbounded_channel`) silently turn slow consumers into OOM crashes under event bursts (e.g., rapid canvas pan + agent log spam). Always use **bounded channels** (`mpsc::channel(capacity)`) with explicit backpressure or drop/coalesce policies.
  - **Cancellation Safety**: In `tokio::select!`, `Receiver::recv` is cancellation-safe, whereas `Sender::send` on a bounded channel is **not** (a dropped future after permit acquisition or partial state change corrupts invariants); `reserve()` + `send()` or explicit state machines + RAII `Drop` guards are required.
- **`rusqlite` & `rstar` Crates**: `rusqlite` supports WAL mode, prepared statement caching, `BEGIN IMMEDIATE` write serialization, and bundled SQLite with FTS5 + R*Tree. `rstar` provides pure-Rust STR bulk-loaded R*-trees matching our spatial indexing design.

### Environment Honesty Note
`rustc` and `cargo` are **not installed** in this Linux gVisor container. Rather than writing uncompiled Rust code that cannot be checked or tested here, our TypeScript runtime strictly models Rust's ownership boundaries, explicit state machines, bounded queues, and wire-compatible JSON-RPC/SQLite schemas so the core ports 1:1 to Rust on the Windows development workstation (`LOCAL_CHECKS.md`).

---

## Domain D · Native Application Architecture (Critical Hypothesis Challenge)

Our initial hypothesis favored **Rust + Tauri 2 + SQLite + Tokio + React/TS**. We deliberately searched for counter-evidence across four credible architectures:

| Criterion | **Zed GPUI** (100% Rust GPU) | **Rune (`anomalyco/rune`)** (Rust `wgpu` agent-first) | **Tauri 2** (Rust Core + OS WebView2/WKWebView) | **Electron** (Chromium + Node + Rust N-API/sidecar) |
| --- | --- | --- | --- | --- |
| **Idle RAM** | ~25–60 MB | ~20–50 MB | ~35–70 MB | ~120–220 MB |
| **Native Webviews (YouTube, Live Sites, Generated Web Apps)** | **None** (major blocker) | **None** (major blocker) | Native OS child webviews (WebView2 / WKWebView) | `WebContentsView` + **Offscreen Rendering (OSR)** |
| **Liquid Glass + React UI Reuse** | Full rewrite from scratch | Full rewrite from scratch | **100% preserved** | **100% preserved** |
| **Embedded Webview Z-Order / Airspace Problem** | N/A (cannot embed web) | N/A (cannot embed web) | **HIGH RISK**: Native WebView2 HWNDs punch through HTML/Canvas/Liquid Glass overlays | Moderate in `WebContentsView`; **SOLVED in OSR** (GPU shared texture composited into canvas) |
| **Cross-Platform Rendering Parity** | High (custom shaders) | High (`wgpu`) | Divergent (WebView2 Edge vs WebKit macOS/Linux) | Identical Chromium Blink + WebGL2 |
| **Agent-First Headless Testing** | Custom | **Best-in-class** (`--snap`, `--tree` AccessKit, `--script`, virtual clock) | Must build in Core Runtime | Must build in Core Runtime |

### Key Finding That Revised Our Initial Assumption
1. **Zed GPUI & Rune are rejected as the primary UI shell** because Relic's expanded vision explicitly requires live web previews, YouTube embeds, and generated interactive web apps alongside our existing React + Liquid Glass UI. However, we **adopt Rune's core architectural insight**: deterministic headless runtime inspection (`describe()` / structured object tree / scripted command execution) independent of the GUI!
2. **Tauri 2's WebView2 HWND Airspace problem is a real architectural trap**: Placing multiple live OS child webviews on a zoomable infinite canvas causes native HWNDs on Windows to sit *above* HTML/Canvas/Liquid Glass overlays and clip/trap pointer events.
3. **Mitigation Strategy (ADR F-02)**:
   - Keep **one primary canvas shell** + **object lifecycle promotion**: `dormant` and `preview` web objects render as lightweight captured thumbnails/snapshots inside the infinite canvas (zero HWND airspace glitches, zero background Chromium memory explosion). Only the single active focused `interactive` web object mounts a live view (either an isolated sandboxed frame, a bounded HUD-aware child view, or an offscreen-composited texture).
   - Keep **Tauri 2 + Rust Core** as the *provisional* native desktop target behind a strict IPC/Storage boundary, **contingent on passing the Windows WebView2 Liquid Glass + airspace verification spike** in `LOCAL_CHECKS.md`. If WebView2 airspace or shader parity fails that spike, the same Rust core + SQLite vault + React UI switches cleanly to **Electron (with `useSharedTexture` OSR)** without rewriting a single line of domain logic.

---

## Domain E · Spatial Computing & High-Density Rendering

### Primary Sources & Architectural Evidence
- Infinite canvas engines (Figma, tldraw, Excalidraw) decouple **world-space geometry** from **DOM/GPU widget mounting**: at 10k–1M objects, DOM nodes cannot scale 1:1 with objects. Only visible viewport objects (`O(visible)`, typically 20–200) are rendered, and only `<= 1–3` focused objects mount interactive heavy surfaces (video decoders, iframes, PTYs).
- **Decoupled Execution vs. Rendering Lifecycles**: Culling an off-screen `agent-session` or `terminal` from the renderer MUST NOT terminate its running process/job! Visual state (`dormant | preview | visible | interactive`) and execution state (`idle | running | suspended | failed`) must be orthogonal.
- **Memory & Spatial Indexing Ceiling at 1,000,000 Objects**: Object-heavy JavaScript R-trees allocate millions of V8 heap objects (causing high GC pause times and >1 GB RAM at 1M items). Flat typed-array Structure-of-Arrays (`Float64Array` bounds + packed flat BVH/R-tree) and SQLite R*Tree viewport paging dramatically reduce memory and keep viewport queries sub-millisecond. We benchmark both directly in `tools/bench-foundation.ts` and record real numbers in `PERFORMANCE.md`.

---

## Domain F · Local-First Storage & Crash Safety

### Primary Sources Consulted
- **SQLite Official Documentation — *Write-Ahead Logging (WAL)*, *Atomic Commit*, *FTS5*, *R*Tree Module***:
  - WAL appends modified pages sequentially to `-wal` with checksummed frames and a commit marker, avoiding double-writes of rollback journals and allowing concurrent readers alongside a single serialized writer (`BEGIN IMMEDIATE` + `PRAGMA busy_timeout`).
  - Crash recovery replays committed WAL frames up to the last valid checksummed commit; incomplete transactions are discarded atomically.
  - Both `FTS5` (BM25 full-text ranking) and `R*Tree` (multi-dimensional spatial bounding boxes) are native virtual tables participating atomically inside SQLite transactions.
  - Verified directly in this environment: Node v22.23.5 bundles **SQLite 3.54.1** with **`ENABLE_FTS5`**, **`ENABLE_RTREE`**, **`ENABLE_DBSTAT_VTAB`**, and WAL enabled.
- **Browser Storage (IndexedDB vs OPFS `SyncAccessHandle`)**:
  - IndexedDB works universally on the main thread and across browser preview iframes without requiring `Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy` headers (which break cross-origin media/embeds).
  - OPFS `SyncAccessHandle` requires a dedicated Web Worker (and SharedArrayBuffer/COOP+COEP for synchronous main-thread bridges). Therefore, keeping **IndexedDB patch transactions** for the browser preview while proving **real WAL SQLite** via the shared `RuntimeStoragePort` contract for server/headless/desktop gives full portability without breaking preview embeds.

---

## Domain G · Efficient Local Intelligence

### Primary Sources Consulted
- **SQLite FTS5 BM25 + Reciprocal Rank Fusion (RRF)**: Combining lexical BM25 (`FTS5`), compact visual hashes (`dHash`/`pHash` 64-bit Hamming distance for near-duplicate images), and optional dense vector search (`sqlite-vec`) via RRF (`score = sum(1 / (60 + rank_i))`) provides high-precision hybrid search fully offline in one SQLite file with zero API calls.
- **Selective Inference**: Never invoke an LLM for spatial geometry, keyword/tag lookup, duplicate detection, metadata persistence, or undo/redo. Reserve LLM calls strictly for high-leverage user-initiated reasoning tasks with explicit context budgets.

---

## Third-Party Dependency & License Audit (Important Finding)

Inspecting `package.json` and `THIRD_PARTY_NOTICES.md` revealed an important distribution constraint carried over from earlier UI work:
- **Permissive (MIT / Apache-2.0)**: `react`, `react-dom`, `express`, `motion`, `clsx`, `tailwind-merge`, `@floating-ui/dom`, `glisse`, `@lobehub/icons-static-svg`, `@ui-sdk/*`, and `beUI` vendored components.
- **RESTRICTIVE LICENSES REQUIRING REMEDIATION BEFORE COMMERCIAL DISTRIBUTION**:
  1. `src/components/ui/model-picker.tsx` — sourced from **Rare UI** under **MIT + Commons Clause** (`THIRD_PARTY_RARE_UI_LICENSE.txt`), which prohibits selling the software or offering it as a commercial product/service.
  2. `src/components/ui/gooey-input.tsx` — sourced from **Aceternity UI** under a custom non-redistribution license.

**Action**: Per preservation rules, we keep both components untouched during this foundation phase so existing UI fidelity is 100% preserved, and record an explicit clean-room replacement item in `MIGRATION.md` and `DECISIONS.md` (`ADR F-12`) prior to any public/commercial release.

---

## Inaccessible Sources & Environment Gaps Log

- **Native Rust/Cargo ecosystem compilation (`rusqlite`, `rstar`, `tauri` v2, `wasmtime`)**: Not executable inside this gVisor container (`rustc` and `cargo` absent). Verified via official documentation and mapped to the Windows + Codex verification packet in `LOCAL_CHECKS.md`.
- **Direct WebView2 / Windows HWND / RTX 5060 GPU profiling**: Not available in Linux gVisor (no GPU, no Windows). Explicitly scheduled in `LOCAL_CHECKS.md` and documented in `IMPOSSIBLE.md`.
- **No `.git` directory in workspace**: Historical commit log inspection via `git log` was unavailable; current source tree and `docs/audit/` were inspected directly instead.
