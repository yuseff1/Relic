# Relic Foundation · Implementation Plan

This roadmap prioritizes foundational correctness, storage durability, security boundaries, and headless programmability ahead of feature breadth.

## Phase F0 · Verified Foundation Runtime (Executed in This Assignment)
1. **Domain Types & Codecs (`src/runtime/types.ts`)**: `SpatialObject` envelope + discriminated typed payloads (`reference`, `media`, `document`, `web-preview`, `terminal`, `agent-session`, `generated-app`), orthogonal `visualState` & `executionState`, `SpatialRelationship`, `ActorIdentity`, `RuntimeCommand`, `RuntimeResult` (with recovery hints), `RuntimeEvent`, `RuntimeDescriptor`, and lossless `ReferenceItem` bridge.
2. **Permission Broker & Audit Log (`src/runtime/permissions.ts`)**: Default-deny capability security outside the LLM, scoped revocable grants, CaMeL tainted-data escalation guard, `ISOLATION_UNAVAILABLE` hard gate for OS execution, emergency kill-switch, immutable audit trail.
3. **Storage Port & Memory/IndexedDB Adapters (`src/runtime/storagePort.ts`, `src/runtime/indexedDbBridge.ts`)**: Unified `RuntimeStoragePort` contract + fault-injectable `MemoryRuntimeStorage` + lossless `IndexedDbRuntimeBridge` preserving existing user libraries.
4. **Real SQLite WAL Storage Adapter (`src/runtime/sqliteStorage.ts`)**: Node 22 built-in `node:sqlite` (SQLite 3.54.1) with WAL mode, `PRAGMA foreign_keys=ON`, native `spatial_rtree` + `objects_fts` (FTS5 BM25), content-addressed SHA-256 blob vault with path confinement, atomic `BEGIN IMMEDIATE` single-record patch commits, idempotency ledger, and `PRAGMA integrity_check`.
5. **Safe Reversible Migration (`src/runtime/migration.ts`)**: Pre-validated, transactional v1/v2→v3 migration with post-check parity and rollback on interruption.
6. **Relic Runtime Engine (`src/runtime/engine.ts`)**: Serialized per-workspace command queue, idempotent command replay, optimistic revision preconditions, commit-before-history Undo/Redo, decoupled lifecycle manager, bounded background job runner (`AbortController` + backpressure), observable EventBus, and `describe()` capability discovery.
7. **Flat TypedArray SoA Spatial Index (`src/runtime/spatialSoa.ts`)**: Contiguous `Float64Array` packed STR spatial index benchmarked head-to-head against `SpatialIndex` and SQLite `R*Tree` at 10k, 100k, and 1,000,000 objects.
8. **Shared UI & Headless Wiring**:
   - Wire `src/hooks/useLibrarySession.ts` onto `RelicRuntime` (human actor over `IndexedDbRuntimeBridge`) with zero UI redesign and zero bundle regression.
   - Ship `src/runtime/headless.ts` + `tools/relic-headless.ts` exercising the complete programmatic agent workflow end-to-end against SQLite WAL on disk.
9. **Full Verification Suite & Benchmarks**: `runtime.test.ts`, `security.test.ts`, `sqlite.test.ts`, `tools/bench-foundation.ts`, and live `playwright-cli` browser verification.

## Phase F1 · Native Desktop Shell & Hardware Gate (Windows + RTX 5060 via `LOCAL_CHECKS.md`)
1. Port `src/runtime/sqliteStorage.ts` schema 1:1 into a Rust core crate (`rusqlite` WAL + `rstar` + `tokio` bounded channels + JSON-RPC/ACP server).
2. Run the **Tauri 2 WebView2 Liquid Glass + HWND Airspace Spike** on Windows 11 + RTX 5060.
   - If WebView2 passes shader fidelity, 60/120 FPS pacing, and single-focused interactive bounds without HUD clipping → lock Tauri 2.
   - If WebView2 airspace or shader parity fails → mount the exact same Rust core + React UI inside Electron OSR (`useSharedTexture: true`).
3. Verify native OS process sandboxing (Windows AppContainer / Job Objects, macOS Seatbelt, Linux Landlock/bwrap) before lifting `ISOLATION_UNAVAILABLE` for `terminal` and local agent subprocesses.

## Phase F2 · Structured Agent Adapters (ACP / MCP)
1. Attach **OpenCode (`opencode acp`)**, **OpenAI Codex (`codex app-server` / `codex-acp`)**, and **Claude Code (`stream-json` + MCP)** to `RelicRuntime` over stdio JSON-RPC.
2. Render `agent-session` canvas cards showing live progress, granted scopes, audit trace, and one-click Pause / Revoke / Emergency Stop / Undo controls.

## Phase F3 · Interactive Spatial Objects & Personal Software
1. Single-focused `web-preview` and YouTube playback with snapshot fallback when unfocused.
2. Sandboxed `generated-app` host (opaque origin + typed `postMessage` capability bridge + WASI Preview 2 compute plugins).
3. Clean-room MIT replacement of Rare UI `model-picker.tsx` and Aceternity UI `gooey-input.tsx` prior to public/commercial release.
