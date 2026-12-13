# Relic Foundation · System Architecture

## Architectural Thesis

Relic's core architectural principle is **one authoritative, deterministic, headless-capable domain runtime** shared identically by:
1. **The Human Interactive UI** (existing React + Liquid Glass + 2D Canvas Engine), and
2. **Structured AI Agents & Automation** (headless CLI, JSON-RPC / ACP / MCP adapters).

Neither the UI nor an AI agent ever mutates storage directly or bypasses permissions. Every state change enters through typed, validated, idempotent, revocable **Commands** on `RelicRuntime`, commits atomically to `RuntimeStoragePort` before mutating in-memory history, and emits typed **Events** to all subscribers.

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                           CLIENTS / SURFACES                               │
│  ┌────────────────────────────────┐    ┌────────────────────────────────┐  │
│  │  React UI + Liquid Glass HUD   │    │  Headless CLI / ACP / MCP      │  │
│  │  (Human Actor: Interactive)    │    │  (Claude Code / Codex / OpenCode)│ │
│  └───────────────┬────────────────┘    └───────────────┬────────────────┘  │
└──────────────────┼─────────────────────────────────────┼───────────────────┘
                   │   Same Typed Commands / Queries     │
                   ▼                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                         RELIC FOUNDATION RUNTIME                           │
│                          (src/runtime/engine.ts)                           │
│                                                                            │
│  ┌─────────────────────┐  ┌─────────────────────┐  ┌────────────────────┐  │
│  │ PermissionBroker    │  │ Serialized Command  │  │ Lifecycle Manager  │  │
│  │ - Default-deny ACL  │  │ Queue (per-ws)      │  │ - Visual state:    │  │
│  │ - CaMeL taint guard │  │ - Idempotency dedup │  │   dormant/preview/ │  │
│  │ - Revocation & kill │  │ - Revision check    │  │   visible/interact │  │
│  │ - Immutable Audit   │  │ - Commit-before-hist│  │ - Exec state:      │  │
│  └─────────────────────┘  └─────────────────────┘  │   idle/background/ │  │
│                                                    │   suspended/failed │  │
│  ┌─────────────────────┐  ┌─────────────────────┐  └────────────────────┘  │
│  │ Bounded Job Runner  │  │ Spatial + Search    │  ┌────────────────────┐  │
│  │ - Max queue depth   │  │ - Flat SoA R-tree   │  │ Capability         │  │
│  │ - AbortController   │  │ - FTS5 / Worker     │  │ Discovery          │  │
│  │ - Emergency Stop    │  │ - O(visible) cull   │  │ describe() schemas │  │
│  └─────────────────────┘  └─────────────────────┘  └────────────────────┘  │
│                                  │                                         │
│                                  ▼                                         │
│                        Observable EventBus                                 │
└──────────────────────────────────┬─────────────────────────────────────────┘
                                   │ RuntimeStoragePort (Single Contract)
              ┌────────────────────┴────────────────────┐
              ▼                                         ▼
┌──────────────────────────────┐         ┌──────────────────────────────────┐
│ Browser Preview Backend      │         │ Server / Headless / Desktop      │
│ IndexedDB Patch Adapter      │         │ SQLite WAL Adapter (node:sqlite) │
│ (src/runtime/indexedDbBridge)│         │ (src/runtime/sqliteStorage.ts)   │
│ - Preserves existing DB      │         │ - WAL + foreign_keys=ON          │
│ - O(changed) patch commits   │         │ - SQLite R*Tree + FTS5 BM25      │
│ - Streaming NDJSON backup    │         │ - Content-addressed SHA-256 blobs│
└──────────────────────────────┘         └──────────────────────────────────┘
```

## Layer Responsibilities & Strict Ownership

| Layer | Directory | Owns | Must NEVER Own |
| --- | --- | --- | --- |
| **Domain Runtime** | `src/runtime/` | Workspaces, SpatialObject envelopes, Relationships, Commands, Revisions, Permissions, Audit Log, Lifecycles, Bounded Jobs, EventBus, `describe()`. | DOM APIs, React state, WebView APIs, LLM API keys, raw SQL strings (outside storage adapter). |
| **Storage Adapters** | `src/runtime/sqliteStorage.ts`, `src/runtime/indexedDbBridge.ts`, `src/core/storage.ts` | Atomic persistence, WAL durability, content-addressed SHA-256 blobs, R*Tree / FTS5 indices, schema migrations, NDJSON streaming. | UI selection state, permission policy decisions, rendering logic. |
| **Spatial & Media Engine** | `src/canvas/`, `src/core/spatialIndex.ts`, `src/runtime/spatialSoa.ts`, `src/core/thumbnailCache.ts` | Camera math, 60/120 FPS rendering, viewport culling, mipmap LRU decoding, hit testing. | Persistence transactions, agent permissions, business validation. |
| **UI Presentation** | `src/components/`, `src/hooks/useLibrarySession.ts`, `src/App.tsx` | Liquid Glass HUD, PromptBar, ModelPicker, Inspector, keyboard shortcuts, dispatching human commands to `RelicRuntime`. | Direct IndexedDB writes, business logic duplicated from runtime. |
| **Headless / Agent Surface** | `src/runtime/headless.ts`, `tools/relic-headless.ts` | Programmatic SDK, JSON command/query dispatch, capability discovery, deterministic session replay. | Bypassing `PermissionBroker` or mutating storage outside `RelicRuntime`. |
| **Local Proxy Server** | `server.ts`, `src/server/mediaFetcher.ts` | Safe local URL fetching with IP pinning, size caps, and dev/prod static serving. | Cloud database, telemetry, unauthenticated shell execution. |

## Solving the Embedded WebView & Interactive Object Problem

A naive architecture that mounts live OS WebViews or iframes for every `web-preview`, `terminal`, or `generated-app` object on an infinite canvas fails in two ways:
1. **Memory & CPU explosion**: 20 live Chromium/WebView2 renderers consume 2–4 GB RAM and drop canvas pan/zoom below 30 FPS.
2. **Windows HWND Airspace corruption**: In Tauri 2 (WebView2) and legacy Electron `BrowserView`, native child HWNDs paint *above* HTML/Canvas/Liquid Glass HUD overlays and cannot be clipped cleanly by a zoomable canvas.

Relic resolves this with **Explicit Orthogonal Lifecycles**:

- **Visual Representation State** (`visualState`):
  - `dormant` — Far outside viewport. Only lightweight geometry + metadata reside in memory (or paged from SQLite R*Tree). Zero decoded textures, zero DOM nodes.
  - `preview` — Near or inside viewport at low zoom, or unfocused. Rendered onto the canvas via cached static snapshot/poster mipmap (zero live iframe/WebView).
  - `visible` — Inside viewport at legible zoom. High-res canvas rendering; still zero native HWND airspace intrusion.
  - `interactive` — Explicitly focused by the user (at most `N <= 1` native webview or bounded interactive surface at a time). Mounts an isolated interactive surface whose bounds respect HUD safe areas (or composites via offscreen texture in Electron OSR if chosen).
- **Execution State** (`executionState`):
  - `idle` — Static reference, document, or unstarted object.
  - `running` — Active background process, agent session, or bounded job. **Crucially, panning away transitions `visualState` from `visible` → `dormant` WITHOUT stopping `executionState = running`!**
  - `suspended` — Intentionally paused or memory-reclaimed with serializable checkpoint state.
  - `failed` — Terminated with structured error code and recovery hint.

## Desktop Shell Strategy (Provisional Tauri 2 + Escape Hatch)

- **Provisional Native Target**: **Rust Core (`rusqlite` WAL + `tokio` + `rstar`) + Tauri 2** for low idle RAM (~40 MB), single binary distribution, and built-in Rust Capabilities ACL.
- **Mandatory Gate (`LOCAL_CHECKS.md`)**: Before locking Tauri 2, run the Windows + RTX 5060 verification spike checking: (1) Liquid Glass WebGL2 shader fidelity inside WebView2, (2) 60/120 FPS pan/zoom frame pacing, and (3) single-focused interactive webview bounds without HUD airspace corruption.
- **Clean Escape Hatch**: Because 100% of domain logic, permissions, storage, and agent protocols live behind the runtime boundary (independent of Tauri), switching the shell to **Electron with Offscreen Rendering (`useSharedTexture: true`)** requires zero changes to the domain model, SQLite schema, or React canvas UI.

## Structured Agent Integration (No Pixel-Scraping)

Rather than forcing agents to inspect screenshots and synthesize mouse clicks, Relic speaks structured commands and emits structured events compatible with **ACP (Agent Client Protocol)** and **MCP (Model Context Protocol)**:
- Agents call `runtime.describe(actor)` to discover allowed commands, JSON parameter schemas, active workspace summary, and error recovery hints.
- Agents submit typed commands with mandatory `idempotencyKey`, `expectedRevision` (for optimistic concurrency), and `provenance` metadata.
- Human and multiple concurrent agents share the same per-workspace serialized command queue: stale writes receive a structured `REVISION_CONFLICT` with the latest revision and recovery guidance instead of silently overwriting human work.
- All agent actions are recorded in an immutable, inspectable `AuditLog` and can be undone via standard history or halted immediately via `runtime.emergencyStop()`.
