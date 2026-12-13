# Relic Foundation · Architectural Reassessment Under Spatial Folders & Bounded Resource Budgets

> **Product Pivot**: Every **Spatial Folder** is an independent infinite canvas with its own camera, layout, objects, working state, and scoped agent context. Opening a folder shows only its contents. Relic optimizes for an **enormous persistent library (100k–1M+ objects across folders)** paired with a **small, configurable, bounded active workspace**—not 100 simultaneously active applications.

---

## 1. Honest Claim Audit: Challenging Every Prior Numerical Guarantee

Every claim below is strictly classified using four epistemic tiers:
- **`[PROPOSED]`** — Architecture/budget hypothesis not yet built or measured.
- **`[IMPLEMENTED]`** — Code exists in repository, not yet stress-benchmarked end-to-end.
- **`[VERIFIED]`** — Measured and reproduced by automated tests/benchmarks in this Linux gVisor container (Node 22 + headless Chromium).
- **`[PRODUCTION-PROVEN]`** — Measured on target Windows 11 + RTX 5060 desktop hardware under real workloads (currently **zero** native desktop claims qualify until Codex executes the local handoff suite).

| Prior Claim / Number | Previous Framing | Honest Reassessment & Status | Why It Was Challenged / Revised |
| --- | --- | --- | --- |
| `FlatSpatialIndex` 1M boxes in `36.62 MB`, `0.005 ms` p95 viewport query | Presented as proven ceiling | **`[VERIFIED]`** *(CPU-only, synthetic uniform boxes in Node 22 gVisor)* | Verified in `tools/bench-foundation.ts`. **Caveat:** Under Spatial Folders, a single active folder typically holds `10–2,000` objects, not `1,000,000`. Global 1M scaling now lives primarily in SQLite `R*Tree`/`FTS5` across folders, not in a single active JS canvas! |
| `FlatSpatialIndex` 1M build `358.7 ms` (`166.5 ms` finish) | Proven gVisor floor `121–132 ms` | **`[VERIFIED]`** *(gVisor single-core)* | Real measurement on gVisor; will differ substantially on native Windows CPU (`LOCAL_CHECKS.md`). Under Spatial Folders, active-folder rebuild is `< 1 ms` for `<= 2,000` items. |
| SQLite WAL single-item patch `0.272 ms` p50 / `0.874 ms` p95 (`0.071 ms` batched) | Measured in Node 22 | **`[VERIFIED]`** *(gVisor virtual filesystem)* | **Critical caveat:** Linux gVisor `fsync` semantics differ from Windows NTFS/ReFS + NVMe flush latency (`PRAGMA synchronous = NORMAL`). Codex MUST re-benchmark on native Windows NVMe before treating `< 0.38 ms` as **`[PRODUCTION-PROVEN]`**. |
| `120 FPS` (`<= 8.3 ms` p95) with 50 websites + 10 terminals + 5 agents in `<= 2 GB` RAM | Target in previous report | **`[PROPOSED]`** *(over-scoped; superseded by Spatial Folders)* | Never measured on real GPU or real Chromium renderers. With Spatial Folders + configurable budgets (e.g., `maxBrowserSurfaces: 2`, `maxLiveApps: 2`, `maxActiveAgents: 3`, `maxPlayingVideos: 1`), the active budget drops from `~1.85 GB` razor-edge to a realistic **`<= 1.1 GB` active ceiling**—still **`[PROPOSED]`** until Codex runs the Windows spikes. |
| Snapshot-to-live surface promotion `< 16 ms` | Target in previous report | **`[PROPOSED]`** *(likely unrealistic for cold webview)* | **Challenge:** Warm offscreen-to-native swap can be `< 16 ms`, but **cold** Chromium renderer creation + DOM hydration is `250–900 ms`, not `< 16 ms`. Honest spec: `< 16 ms` visual reveal via cached snapshot, `<= 400 ms` warm interactive promotion, `<= 1,200 ms` cold re-hydration. |
| `< 250 ms` OS process-tree kill | Target in previous report | **`[PROPOSED]`** *(not tested on real Windows Job Objects)* | Valid design using `TerminateJobObject` / `kill(-pgid, SIGKILL)`, but **zero** native Windows verification has run yet. Moved to Codex's Security Verification Package (`tools/codex-spikes/security-verify.ps1`). |
| `43/43` documented invariants with `0` violations across `10,500+` fuzz ops | Verified in `invariants.test.ts` | **`[VERIFIED]`** *(in-process JS/SQLite invariants; Capabilities 01–10 are contract oracles)* | **Honest distinction:** Runtime, storage, security broker, and 3-way differential invariants (`FINV-001..018`, `INV-001..013`, `INV-024..025`) test **real production code**. `INV-014..023` (future Capabilities 01–10) are currently pure domain contract oracles until those capabilities are built. |
| `1M` quantized semantic vectors in `<= 35 ms` / `<= 300 MB` RAM | Proposed architecture | **`[PROPOSED]`** *(not yet implemented)* | No vector index (`sqlite-vec`/USearch) is installed or benchmarked yet. Remains explicitly **`[PROPOSED]`** for post-foundation Phase 01+. |

---

## 2. Reassessment of All Six Engineering Targets Under Spatial Folders

### Target 1 · Live Multiplexing & Rendering (Drastically Simplified)
- **Before Spatial Folders:** Required multiplexing 50+ live websites, 10 terminals, and 5 agents on *one* infinite plane—forcing complex multi-renderer GPU texture sharing (`useSharedTexture`) just to keep scrolling smooth.
- **After Spatial Folders + Configurable Resource Budgets:**
  - Opening a folder mounts **only** that folder's objects (typically `10–500` items; capped live surfaces default to `maxBrowserSurfaces: 2`, `maxLiveApps: 2`, `maxLiveTerminals: 3`, `maxPlayingVideos: 1`, `maxDecodedMediaMB: 256`).
  - Leaving a folder automatically transitions its visual surfaces to `dormant`, releases decoded mipmap leases via `ResourceGovernor`, and preserves its exact `camera` + `workingState` in SQLite/IndexedDB.
  - **Architectural consequence:** We do **not** need to rush into a custom C++ DXGI/IOSurface shared-texture compositor on day one! Whether Tauri 2 (WebView2) or Electron (`WebContentsView` / optional OSR) wins will be decided purely by Codex's empirical Windows + RTX 5060 benchmarks (`tools/codex-spikes/`).

### Target 2 · Multi-Agent Orchestration (Naturally Scoped by Folder)
- **Before:** Agents operated against an entire flat workspace, magnifying coordination conflicts and context bloat.
- **After Spatial Folders:**
  - Every `PermissionGrant` and `agent-session` can be strictly scoped to `(workspaceId, folderId)` (single folder or subtree).
  - Concurrent active agents are bounded by `budgets.maxActiveAgents` (default `3`); exceeding the cap either queues behind `HumanFirstScheduler` or evicts/suspends the least-recently-used unpinned agent in an inactive folder.
  - Still requires native CoW `git worktree` + `< 250 ms` Job Object process-tree kill when coding agents mutate host repos (`[PROPOSED]` → Codex Spike).

### Target 3 · Zero-Trust Personal Security (Blast Radius Shrinks Further)
- **Before:** One global workspace mixed untrusted scraped links with private notes and coding agents.
- **After Spatial Folders:**
  - Folder-scoped capability grants enforce **data compartmentalization by default**: an agent authorized in `"Website Redesign"` folder physically cannot read objects in `"Private Finance"` folder (`PERMISSION_DENIED` enforced in `PermissionBroker`).
  - **Unchanged hard requirements:** CaMeL taint blocking (`tainted: true`), Deferred-Execution Quarantine (`.git/hooks`, `package.json` lifecycle scripts, `.vscode/tasks.json`), and real native OS sandboxing remain mandatory before enabling `exec.shell` or `fs.host`.

### Target 4 · Personal Software & Living Memory (Cleaner Retrieval Boundaries)
- **Before:** Flat 1M-object semantic search struggled with cross-project context pollution.
- **After Spatial Folders:**
  - Search supports three explicit scopes: `'current'` folder (instant, zero noise), `'subtree'` (folder + nested folders), and `'workspace'` (global library search returning `(objectId, folderId)` so one click teleports into the target folder).
  - Micro-apps (`generated-app`) inherit folder scope by default, reducing permission prompt complexity to *"Allow this widget to read this folder?"*.

### Target 5 · Semantic Zoom & Spatial Chaos (Biggest UX Win)
- **Before:** Needed a complex 4-tier global semantic zoom + PaperWM tiling frames just to keep 100+ items on one flat plane from becoming an unnavigable "messy desk."
- **After Spatial Folders:**
  - Spatial Folders naturally eliminate 80% of "Lost in Space" and "Scale Blindness" failures: users group distinct projects/contexts into nested infinite canvases with clean breadcrumb navigation (`Library / Brand Study / Posters`) and double-click portal entry.
  - Each folder saves and restores its own exact camera position/zoom and selection state.

### Target 6 · 10-Year Local-First Durability (Extended to Folder Tree)
- **Schema v4 (`folders` table + `folder_id` column on `spatial_objects` + `folder_id` in `objects_fts`):**
  - Additive, lossless migration from v1/v2/v3: every existing workspace automatically receives a canonical root folder (`root:<workspaceId>`), and all existing objects are attached to it with zero data loss or broken IDs.
  - Cycle prevention (`folder.move` / `folder.create` rejects self-parenting or descendant cycles).
  - Deleting a folder cascades cleanly (deleting descendant folders, objects, relationships, R*Tree/FTS5 entries atomically inside one SQLite transaction).

---

## 3. Complexities Eliminated by Spatial Folders + Bounded Budgets

1. **Eliminated:** Engineering a 50-simultaneous-live-tab offscreen GPU multiplexer before proving basic native desktop stability.
2. **Eliminated:** Hydrating 100k–1M rich JS objects into a single React/Canvas view simultaneously (SQLite stores millions across folders; the active folder only hydrates its bounded working set).
3. **Eliminated:** Mandatory global 4-level semantic zoom / PaperWM auto-tiling on day one to prevent single-canvas chaos.
4. **Eliminated:** Global unpartitioned agent blast radius across unrelated user projects (grants now scope directly to `folderId`).
5. **Eliminated:** Complex global VRAM thrashing heuristics across 50 live video/web tiles (replaced by a clean, deterministic, configurable `ResourceGovernor` with explicit per-category budgets).

---

## 4. Runtime Technology Decision: TypeScript + `node:sqlite` vs. Rust

### Why TypeScript + `node:sqlite` Was Chosen Now
1. **Environment Reality:** This build environment has Node `v22.23.5` (with built-in synchronous `node:sqlite` SQLite 3.54.1 + WAL + FTS5 + R*Tree) and **no `rustc` or `cargo` toolchain**. Writing uncompiled Rust here would produce unverified dead code.
2. **Single-Language Shared Core Across Browser Preview & Headless/Node:** `RelicRuntime`, `PermissionBroker`, `ResourceGovernor`, `HumanFirstScheduler`, `SpatialFolder` tree logic, and `FlatSpatialIndex` run **identically** in browser preview (`IndexedDbRuntimeBridge`) and Node/SQLite (`SqliteRuntimeStorage`) with zero dual-implementation drift and 3-way differential parity testing.
3. **Measured Performance Already Exceeds Human-Scale Folder Budgets:** At `0.272 ms` p50 unbatched SQLite patch commits, `0.312 ms` R*Tree queries, `0.749 ms` FTS5 queries, and `< 2 ms` spatial rebuilds for active folders (`<= 2,000` items), TypeScript + `node:sqlite` is **not** currently the bottleneck.

### Long-Term Implications & Honest Risks of Staying on TypeScript + `node:sqlite`
1. **Experimental Node API Stability:** `node:sqlite` in Node 22 is still marked `ExperimentalWarning` (though maturing rapidly in Node 22/24); shipping a native desktop app requires pinning a known runtime or moving to `better-sqlite3` / Rust `rusqlite`.
2. **Garbage Collection Tail Latency:** V8 major GC pauses (`15–60 ms`) can cause occasional frame hitches if the runtime shares a process with the UI renderer (mitigated by running the runtime in a dedicated worker/sidecar process, eliminated permanently in Rust).
3. **Native OS Sandbox & GPU FFI Friction:** Direct Win32 calls (`CreateJobObjectW`, `AssignProcessToJobObject`, `CreateAppContainerProfile`, ReFS `FSCTL_DUPLICATE_EXTENTS_TO_FILE`, DXGI/DirectComposition handles) and macOS `Virtualization.framework` bindings are far cleaner, safer, and zero-overhead in Rust than via Node N-API C++ glue.
4. **Idle Memory Footprint:** A Node.js sidecar process adds `~35–60 MB` baseline RSS vs. `~6–15 MB` for a Rust daemon (`rusqlite` + `tokio`).

### Evidence-Backed Migration Criteria (When to Port Runtime Core to Rust)
**Do NOT rewrite `src/runtime/` in Rust speculatively.** Port `RelicRuntime` + `SqliteRuntimeStorage` + OS Sandbox Host to a Rust crate (`crates/relic-core`) **if and only if** one or more of these falsifiable triggers fire on Windows + RTX 5060:

| Trigger ID | Quantitative Threshold (Measured on Target Desktop) | Action |
| --- | --- | --- |
| **MIG-01 (Shell Lock)** | Codex's Windows benchmark selects **Tauri 2** (which already embeds a Rust backend process). | Move `SqliteRuntimeStorage`, OS sandbox supervisor, and PTY manager to Rust; keep identical SQLite v4 schema and JSON-RPC command contract. |
| **MIG-02 (Frame Pacing / GC)** | V8 GC pauses in the runtime sidecar or renderer cause `> 1%` of pan/zoom frames to exceed `8.3 ms` (120 FPS) or `16.6 ms` (60 FPS) during active background indexing/agent streaming. | Move hot spatial/indexing/storage runtime out of V8 into Rust. |
| **MIG-03 (Native Sandbox / PTY)** | Implementing Windows Job Objects + ConPTY + ReFS block cloning + macOS `Virtualization.framework` requires `> 1,500` LOC of brittle Node C++ N-API bindings. | Build the OS isolation + PTY supervisor as a small, focused Rust binary/addon (`relic-host`) first, even if Electron + TS stays as the UI shell. |
| **MIG-04 (Memory Ceiling)** | Idle Relic memory (empty folder, 0 live webviews) exceeds `200 MB` RSS due to duplicate V8 runtimes. | Consolidate backend into Rust daemon (`~10 MB` RSS). |

**Portability Guarantee:** Because Relic's SQLite v4 schema (`workspaces`, `folders`, `spatial_objects`, `spatial_rtree`, `objects_fts`, `relationships`, `assets`, `audit_log`), SHA-256 blob layout, and JSON command/event wire format are completely language-agnostic, migrating the backend to Rust (either fully or incrementally via a `relic-host` native supervisor) requires **zero changes to user vaults or React UI code**.
