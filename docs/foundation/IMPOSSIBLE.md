# Relic Foundation · Honest Ceilings, Environment Blockers & Platform Limits

This record explicitly separates what is **impossible in this container**, what is **fundamentally impossible in software/browsers**, and what requires native OS capabilities.

## 1. Environment Blockers in This Linux gVisor Container

| Item | Reason | Mitigation |
| --- | --- | --- |
| **Rust / Cargo compilation (`rustc`, `cargo`, `clippy`, `tauri` CLI)** | Not installed in the container image. | Zero uncompiled Rust production code written here. Core runtime, SQLite WAL schema, FTS5/R*Tree, permissions, and wire contracts are built and verified in TypeScript + Node 22 `node:sqlite`, ready for 1:1 Rust port (`LOCAL_CHECKS.md`). |
| **Windows WebView2 / HWND Airspace testing** | Linux gVisor has no Windows OS, Win32 `user32.dll`, or Edge WebView2 runtime. | Researched via primary docs, mitigated architecturally via single-focused interactive promotion, and gated by Packet 2 of `LOCAL_CHECKS.md`. |
| **RTX 5060 60/120 FPS GPU profiling** | No physical GPU or display compositor in headless gVisor. | CPU-bound spatial indexing, search, serialization, and SQLite WAL I/O are benchmarked directly at 10k / 100k / 1M objects in `tools/bench-foundation.ts`; GPU frame pacing is batched in `LOCAL_CHECKS.md`. |
| **Git history inspection (`git log`)** | Workspace has no `.git` directory. | Inspected all live source files, `docs/audit/`, `docs/capabilities/`, and `THIRD_PARTY_NOTICES.md` directly. |
| **Real OS Process Sandboxing (AppContainer / Seatbelt / Landlock)** | Cannot verify host Windows/macOS kernel sandboxes inside gVisor. | Privileged `exec.shell` and `fs.host` capabilities are hard-blocked (`ISOLATION_UNAVAILABLE`) in the runtime until native sandbox tests pass. |

## 2. Fundamental Architectural & Physics Limits (Must Be Designed Around, Never Ignored)

1. **An LLM Cannot Be a Security Boundary**:
   - Proven by CaMeL (`arXiv:2503.18813`) and AgentDojo (`arXiv:2406.13352`): no system prompt can reliably block adaptive indirect prompt injection.
   - **Architectural response**: Default-deny capability checks and tainted-data privilege blocks live deterministically in `PermissionBroker` outside any model.
2. **1,000,000 Full Rich JS Objects Cannot Live Simultaneously in a Browser Tab Heap**:
   - Even with compact objects, 1,000,000 full JS objects with strings, notes, tags, and provenance maps exceed 1–2 GB of V8 heap and cause multi-hundred-millisecond GC pauses.
   - **Architectural response**: Separate **Cold Storage + Spatial Index** (SQLite `R*Tree` on disk + compact `Float64Array` SoA bounds in memory = ~32 bytes/object = ~32 MB for 1M bounds!) from **Hot Hydrated Objects** (only the visible viewport + active neighborhood are hydrated into full JS/UI objects). Our benchmark in `PERFORMANCE.md` measures this ceiling directly!
3. **Multiple Live Zoomed OS WebViews Cannot Freely Composite Under HTML/Liquid Glass Overlays**:
   - Native WebView2 HWNDs bypass DOM z-index stacking (airspace problem).
   - **Architectural response**: Unfocused web objects render as static canvas snapshots (`preview`); only a single focused `interactive` surface mounts live, OR Electron OSR shared textures are adopted if multi-live-webview compositing becomes mandatory.
4. **Browser Preview Storage & CORS Limits**:
   - Browser `IndexedDB` cannot run native SQLite WAL files directly on the user's filesystem, and browsers cannot read cross-origin remote media directly without CORS or the local `/api/fetch-media` proxy.
   - **Architectural response**: Browser preview uses `IndexedDbRuntimeBridge` + `/api/fetch-media` while sharing the exact same `RelicRuntime` and `RuntimeStoragePort` contract as the SQLite WAL backend.
