# Relic Foundation · Architecture Decision Records (ADRs)

Each consequential decision records the problem, requirements, alternatives examined, primary evidence, tradeoffs/counter-evidence, and explicit conditions that trigger reconsideration.

---

## ADR F-01: Single Authoritative Runtime Shared by UI and Headless Agents

- **Problem**: Previously, workspace mutations lived inside a React-coupled hook (`useLibrarySession.ts` + `WorkspaceMutationController`) with no programmatic API, no actor identity, no permissions, and no event bus. Adding agents on top of UI callbacks would split business rules into two divergent paths.
- **Requirements**: Human UI and headless/agent clients must execute identical validation, permissions, transactional persistence, revision checks, and undo/redo history.
- **Alternatives**: (1) Keep UI-first React hooks and add an agent REST bridge that manipulates React state; (2) Separate headless engine + UI controller synced over storage polling; (3) Single headless-first `RelicRuntime` in `src/runtime/` consumed directly by both `useLibrarySession` and `tools/relic-headless.ts`.
- **Decision**: Choose **(3) Single `RelicRuntime`**.
- **Tradeoffs**: Adds an explicit command/event abstraction layer over raw array mutations. Eliminates dual-path drift and makes every interaction testable without a browser.
- **Reconsider When**: Multi-process desktop architecture moves `RelicRuntime` into a Rust daemon; at that point the React UI consumes the exact same command/query/event contract over IPC/JSON-RPC.

---

## ADR F-02: Provisional Tauri 2 + Rust Core, Contingent on Windows WebView2 Airspace Spike

- **Problem**: Relic needs low RAM (~40–80 MB idle), fast cold start, native OS sandboxing, full React + Liquid Glass reuse, AND embedded live websites / YouTube / generated interactive web apps.
- **Alternatives**:
  1. **Zed GPUI / Rune (`wgpu`)**: Best RAM/FPS, but **no native webviews** and requires rewriting Liquid Glass + React from scratch. Rejected for UI shell; Rune's deterministic headless inspection pattern is adopted into `RelicRuntime`.
  2. **Tauri 2 (Rust + OS WebView2/WKWebView)**: Low RAM, strong Rust core + Capabilities ACL, 100% React reuse, **but** native child HWNDs suffer from Windows airspace clipping over HTML/Canvas HUD overlays and cross-OS WebView divergence.
  3. **Electron (`WebContentsView` / Offscreen Rendering `useSharedTexture`)**: Consistent Blink/WebGL2 and OSR eliminates HWND airspace, **but** higher idle RAM (~120–220 MB) and larger installers.
- **Decision**: Keep **Tauri 2 + Rust Core** as provisional desktop target using **single-focused interactive promotion** (dormant/preview web objects render as canvas snapshots, avoiding multi-HWND stacking). **Do not lock Tauri 2 until the Windows WebView2 spike in `LOCAL_CHECKS.md` passes.**
- **Reconsider When**: WebView2 breaks Liquid Glass shaders, drops below 60 FPS on RTX 5060, or users require >= 3 simultaneously interactive zoomed webviews composited underneath floating Liquid Glass HUDs — in which case switch shell to Electron OSR while keeping the Rust/SQLite core intact.

---

## ADR F-03: Dual-Backend `RuntimeStoragePort` (IndexedDB Preview + Real SQLite WAL)

- **Problem**: Browser preview inside AI Studio requires zero-config browser persistence (`IndexedDB`), whereas production desktop and headless agent workflows require ACID crash safety, WAL concurrency, `FTS5` BM25, `R*Tree` spatial queries, and filesystem content-addressed blobs (`SQLite`).
- **Alternatives**: (1) IndexedDB-only; (2) Browser SQLite-Wasm over OPFS (requires COOP/COEP headers that break cross-origin media embeds in preview iframes); (3) Shared `RuntimeStoragePort` contract implemented by both `IndexedDbRuntimeBridge` (browser) and `SqliteRuntimeStorage` (`node:sqlite` WAL + FTS5 + R*Tree + SHA-256 blob dir).
- **Decision**: Choose **(3) Dual-Backend `RuntimeStoragePort`** with differential parity tests proving identical semantics and byte-compatible NDJSON migration across both backends.
- **Tradeoffs**: Maintaining two storage adapters requires a strict contract test suite (`sqlite.test.ts` + `runtime.test.ts`). Worth it because it preserves browser preview seamlessly while proving real SQLite durability today.
- **Reconsider When**: Browser preview is retired or OPFS `opfs-sahpool` works without breaking cross-origin embeds.

---

## ADR F-04: Spatial Object Envelope + Discriminated Typed Kind Payloads (No God-Object)

- **Problem**: `ReferenceItem` previously accrued optional type-specific fields (`typography?`, `article?`, `video?`). Adding `terminal`, `agent-session`, `web-preview`, and `generated-app` directly onto one flat struct would create an unmaintainable god-object where heavy execution metadata bloats spatial pan/zoom reads.
- **Decision**: Introduce `SpatialObject` consisting of a compact, uniform **Core Envelope** (`id`, `workspaceId`, `kind`, `title`, `bounds`, `zIndex`, `visualState`, `executionState`, `revision`, `provenance`, `tags`, `assetRefs`) plus a **discriminated typed `payload`** (`kind: 'reference' | 'media' | 'document' | 'web-preview' | 'terminal' | 'agent-session' | 'generated-app'`), with lossless bidirectional adapters to existing `ReferenceItem` records so zero existing UI components break.
- **Tradeoffs**: Slight translation overhead at the legacy UI boundary until all canvas renderers adopt `SpatialObject` natively.
- **Reconsider When**: All UI components migrate natively to `SpatialObject` (Phase 01+), allowing legacy optional fields on `ReferenceItem` to be retired after v3 migration.

---

## ADR F-05: Default-Deny Capability-Based Permissions Enforced Outside Any LLM

- **Problem**: Prompt-level rules cannot prevent indirect prompt injection or confused-deputy privilege escalation (proven by CaMeL `arXiv:2503.18813` and AgentDojo `arXiv:2406.13352`).
- **Decision**: All non-human actors start with **zero permissions**. Every command checks `PermissionBroker` deterministically in runtime code before execution. Grants are scoped (workspace, object kind, capability), time/use-bounded, immediately revocable, and recorded in an immutable `AuditLog`. Untrusted content sources (`tainted: true`) are structurally forbidden from minting or escalating grants. Privileged OS/shell capabilities (`exec.shell`, `fs.host`) return `ISOLATION_UNAVAILABLE` until native OS sandboxing is verified.
- **Reconsider When**: Never weaken default-deny. Extend with OS sandbox handles (Seatbelt/AppContainer/Landlock) and WASI Preview 2 component isolation in native builds.

---

## ADR F-06: Decoupled Visual vs. Execution Lifecycles

- **Problem**: Virtualizing an infinite canvas unmounts off-screen visual items. If object execution (a running Codex/Claude Code session, build terminal, or background indexer) is tied to React mount/unmount or viewport visibility, panning away kills user work.
- **Decision**: Separate `visualState` (`dormant | preview | visible | interactive`) from `executionState` (`idle | running | suspended | failed`). Viewport culling only mutates `visualState`; `executionState` is controlled exclusively by explicit lifecycle commands, bounded job budgets, or emergency cancellation.
- **Reconsider When**: Memory pressure on low-RAM hosts requires automatic suspension of idle background sessions — even then, suspend only via explicit checkpointable state transitions, never silent termination.

---

## ADR F-07: Flat TypedArray SoA Spatial Index Alongside Incremental R-Tree

- **Problem**: JavaScript object-per-item R-trees (`SpatialIndex`) work well up to ~100k items, but at 1,000,000 spatial objects V8 object headers and GC tracing become a major RAM and latency bottleneck.
- **Decision**: Prototype and benchmark `FlatSpatialIndex` (contiguous `Float64Array` bounds + packed STR flat BVH in `src/runtime/spatialSoa.ts`) directly against `SpatialIndex` at 10k, 100k, and 1M objects, and combine with SQLite `R*Tree` viewport paging for cold workspaces > 100k objects.
- **Reconsider When**: Core spatial engine moves to Rust `rstar` + SQLite `R*Tree`, where native contiguous structs achieve even tighter cache locality.

---

## ADR F-08: Explicit Typed Spatial Relationships (Directed Provenance Graph)

- **Problem**: Collaborative human-agent workflows ("understand these 4 references, implement this website, have another agent review it") require durable, queryable provenance edges between objects, not just visual proximity on a canvas.
- **Decision**: Add first-class `SpatialRelationship` records (`id`, `workspaceId`, `sourceId`, `targetId`, `kind`: `'references' | 'derived-from' | 'inspired-by' | 'implements' | 'reviews' | 'contains' | 'depends-on'`, `actor`, `createdAt`, `metadata`) persisted atomically alongside objects in both IndexedDB/memory and SQLite (with foreign-key cascade cleanup on object deletion).
- **Reconsider When**: Graph traversal depth exceeds local workspace scale (add recursive CTE / indexed adjacency caches).

---

## ADR F-09: Structured Agent Integration (ACP / MCP) Instead of GUI Scraping

- **Decision**: Model `RelicRuntime` commands, `describe()` capability discovery, and `EventBus` streams directly after ACP/MCP structured JSON-RPC semantics so Claude Code, Codex, and OpenCode attach as first-class structured participants without pixel scraping.
- **Reconsider When**: An external desktop app with no structured API must be observed (treat that as an isolated visual capture source, never the primary runtime interface).

---

## ADR F-10: No Uncompiled Rust Production Code in Linux gVisor Container

- **Problem**: `rustc` and `cargo` are not installed in this container. Writing large uncompiled Rust crates here violates engineering honesty and creates unverified dead code.
- **Decision**: Implement and fully verify the complete runtime, SQLite WAL storage, FTS5/R*Tree indexing, permission broker, headless CLI, tests, and 1M-object benchmarks in TypeScript + Node 22 `node:sqlite`, designed with Rust-compatible ownership and SQL schemas. Provide exact Cargo/Rust/Tauri verification steps in `LOCAL_CHECKS.md` for the Windows workstation.
- **Reconsider When**: Running directly on a host with `rustc`, `cargo`, and native desktop SDKs installed.

---

## ADR F-11: Local-First Hybrid Retrieval (FTS5 BM25 + Perceptual Hash + Selective Inference)

- **Decision**: Use SQLite `FTS5` BM25 (and Web Worker search in browser) for deterministic instant retrieval, reserving dense embeddings (`sqlite-vec`) and perceptual hashes (`dHash`) for optional local indexing, and never requiring an LLM call for core search or canvas workflows.
- **Reconsider When**: Users opt into local semantic search models on native desktop GPUs (e.g., RTX 5060 via ONNX/llama.cpp behind a bounded background job).

---

## ADR F-12: Third-Party UI License Remediation Before Commercial Distribution

- **Problem**: `src/components/ui/model-picker.tsx` (Rare UI — MIT + Commons Clause) and `src/components/ui/gooey-input.tsx` (Aceternity UI License) restrict commercial redistribution.
- **Decision**: Preserve both components untouched during this foundation phase to obey the strict visual preservation mandate. Before any commercial or public redistribution of Relic, replace both files with clean-room MIT-licensed Relic implementations matching identical visual specs and motion curves (`MIGRATION.md`).
- **Reconsider When**: Commercial license agreements are purchased directly from the respective authors, or clean-room replacements are merged.
