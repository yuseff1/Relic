# Relic — Target System Architecture

**Purpose**: Define the target architecture that fixes Relic's Phase 00 foundational bugs (`CS-01` through `CS-13`) and scales cleanly across all 11 capability briefs (`00–10`) without turning the codebase into a monolithic god-object or breaking browser-preview usability.
**Evidence Standard**: Grounded in live inspection of `src/` (`CURRENT_SYSTEM.md`), primary systems literature (`RESEARCH.md`), and empirical fault/scaling experiments (`exp-00`, `exp-01`, `exp-02`, `exp-03`).

---

## 1. Architectural Diagnosis of the Current System

Relic's current prototype (`src/`) demonstrates clean initial separation between `src/core/`, `src/canvas/`, `src/components/`, and `src/server/`, and runs well at ~10–100 items. However, our audit reproduced five structural bottlenecks that will fracture under real multi-capability usage:

1. **Full-Workspace Rewrite Storage (`CS-02`, `CS-03`)**: `replaceWorkspaceReferences` deletes and re-inserts all `N` rows on every mutation, including every Inspector keystroke (`10,500.7×` write amplification at 10k items, `reproduced here`).
2. **Non-Transactional Optimistic History (`CS-01`, `CS-06`)**: History pushes full-array deep clones (`778.7 MB` at 10k items; `223 ms`/edit + OOM at 100k, `reproduced here`) *before* durable commit and fails to roll back on storage error, allowing Undo → Redo to resurrect failed saves.
3. **Unbounded `O(N)` Main-Thread Loops (`CS-09`)**: `SpatialIndex.rebuild` (`311.5 ms` at 100k), `CanvasEngine.tick()` alpha sweep (`33.6 ms` median / `229.3 ms` p95 at 100k), and `runLocalSearch('')` (`46.3 ms` at 100k) all run synchronously on the UI thread (`reproduced here`).
4. **Monolithic `ReferenceItem` Schema Risk**: Today `ReferenceItem` mixes spatial layout (`x, y, w, h, z`), core metadata (`title, tags, note`), web capture (`url, domain, previewUrl`), media (`assetId, naturalWidth, durationSec`), and typography (`fontFamily, specimenGlyph`) into a single flat interface. Stuffing capabilities `01–10` (embeddings, color palettes, video shot graphs, citations, AST call graphs, MAVT decision matrices, multi-currency ledgers, sandboxed widgets) into one flat `ReferenceItem` will create an unmaintainable god object with catastrophic serialization overhead.
5. **Ambient Network Leakage & Unbounded Blobs (`CS-05`, `CS-07`, `CS-08`)**: Pasting any URL automatically hits `/api/capture-url`; blob fingerprints truncate SHA-256 to 96 bits with a colliding 32-bit FNV fallback; deleted items orphan blobs forever; backup export base64-encodes the entire vault into one JS string.

---

## 2. Core Architectural Principles

1. **Spatial Node vs. Typed Document Separation**: The canvas only needs lightweight spatial nodes (`CanvasNode`: geometry, z-order, frame/group membership, thumbnail handle, summary title/kind). Heavy capability payloads live in normalized typed records loaded on demand.
2. **Single-Writer Revisioned Patch Log**: Every state change is a small, typed, invertible patch (`PatchOp[]`) committed through a serialized per-workspace write queue with monotonic `revision` checking. **Nothing confirms in UI history until storage commits.**
3. **Strict Main-Thread Isolation**: The UI thread owns only camera math, hit-testing on the active viewport, visible draw calls, and lightweight DOM chrome. Storage I/O, hashing, indexing, thumbnail decoding, vector search, PDF/AST parsing, and local AI inference run in dedicated Web Workers (or native sidecar processes on desktop).
4. **Local-First, Zero Ambient Network**: Capturing a URL saves a local canonical link immediately with **zero outbound requests**. Metadata/media hydration is strictly explicit opt-in or rule-approved, and private/localhost/RFC-1918/auth-parameter URLs are blocked by default.
5. **Dual-Runtime Abstraction (`VaultAdapter` + `ComputeAdapter`)**: The browser preview (`IndexedDB` / `OPFS` + Web Workers + Express local helper) and the future Windows desktop runtime (local filesystem vault + SQLite + native FFmpeg / `whisper.cpp` / ONNX Runtime DirectML on RTX 5060) implement the exact same small TypeScript interfaces.

---

## 3. Clean Module Boundaries & Target Layered Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│ 1. PRESENTATION SHELL (Main Thread — React + Minimal 4-Corner HUD)      │
│    AppShell, PromptBar, SavePopover, SelectionBar, InspectorHost        │
│    LiquidGlassCompositor (shared/throttled during pan)                  │
├─────────────────────────────────────────────────────────────────────────┤
│ 2. SPATIAL ENGINE (Main Thread — Viewport-Bounded O(visible))           │
│    CameraController | IncrementalSpatialIndex (R-tree / Flatbush)       │
│    RenderPipeline (Canvas 2D <5k visible → WebGL2/Tile Pyramid >5k)     │
│    ActiveAnimationSet (O(animating), never O(N))                        │
│    ThumbnailLRU (decoded ImageBitmap cache with byte cap & eviction)    │
├─────────────────────────────────────────────────────────────────────────┤
│ 3. STATE & TRANSACTION CORE (Single Source of Truth)                    │
│    WorkspaceStore (revisioned, serialized write queue, optimistic UI    │
│    marked pending until commit)                                         │
│    CommandHistory (inverse PatchOp log — O(changed), never O(N) clone)  │
│    CapabilityRegistry (pluggable renderers, inspectors, /commands)      │
├─────────────────────────────────────────────────────────────────────────┤
│ 4. STORAGE & PERSISTENCE LAYER (Web Worker)                             │
│    Phase 00A: IndexedDB Patch Store + Asset Refcount + Streaming Backup │
│    Phase 00B+: SQLite WASM + OPFS (browser) / Native SQLite + Vault Dir │
│    Content-Addressed Blob Store (full 256-bit SHA-256, chunked stream)  │
├─────────────────────────────────────────────────────────────────────────┤
│ 5. COMPUTE & INDEXING WORKERS (Off-Main-Thread)                         │
│    SearchWorker (FTS5/trigram + typed-array / HNSW vector index)        │
│    MediaWorker (createImageBitmap mipmaps, WebCodecs/FFmpeg frames)     │
│    DomainWorkers (PDF/AST/CSV parsers, MAVT solver, BigInt ledger)      │
│    SandboxHost (opaque-origin iframe + OCAP MessageChannel for Cap 05/10│
├─────────────────────────────────────────────────────────────────────────┤
│ 6. OPTIONAL NETWORK / NATIVE HELPER BOUNDARY                            │
│    Strict Opt-In URL Hydrator (IP-pinned SSRF guard, redirect re-check) │
│    Desktop Sidecar IPC (Windows filesystem watch, FFmpeg, local GPU ML) │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 4. Data Model: Normalized Entity & Capability Architecture

Instead of inflating `ReferenceItem`, Relic separates **five orthogonal primitives**:

### 4.1 `VaultItem` (Core Persistent Record — ~300–500 bytes)
```ts
export interface VaultItem {
  id: string;                 // UUIDv7 / ULID (time-ordered)
  workspaceId: string;
  kind: ItemKind;             // 'image' | 'video' | 'website' | 'article' | 'note' | 'typography' | 'artifact'
  schemaVersion: number;
  revision: number;           // Monotonic per-item revision
  // Spatial placement (indexed in R-tree)
  x: number; y: number; w: number; h: number;
  zIndex: number;             // Or fractional index string for O(1) reorder
  parentFrameId?: string;     // Spatial group / cluster frame
  // Core metadata
  title: string;
  note: string;
  tags: string[];
  // Canonical provenance (never conflated with archived bytes)
  canonicalUrl?: string;
  canonicalDomain?: string;
  sourceProvenance: 'manual' | 'paste' | 'file' | 'clipper' | 'generated';
  // Content-addressed asset references (full 64-hex SHA-256)
  primaryAssetSha256?: string;
  posterAssetSha256?: string; // Fixes CS-04: explicit video/PDF/web poster!
  thumbAssetSha256?: string;  // <=512px WebP/JPEG mipmap for instant paint
  // Optional capability payload pointer
  capabilityType?: CapabilityPayloadType; // 'palette' | 'video-index' | 'research-doc' | 'code-graph' | 'decision-matrix' | 'ledger' | 'widget'
  payloadId?: string;         // Stored in dedicated capability_payloads store/table
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;         // Soft-delete tombstone for undo + deferred blob GC
}
```

### 4.2 `BlobRecord` (Content-Addressed Asset Store)
- **Primary Key**: Full **256-bit SHA-256** (`64` lowercase hex chars). Never truncated to 96 bits (`CS-07`); if `crypto.subtle` is unavailable (non-secure HTTP context), run a pure-JS streaming SHA-256 implementation (`@noble/hashes` or 120-line RFC 6234 pure-TS SHA-256) — **never** a sampled FNV-1a hash.
- **Deduplication & Garbage Collection**: Track `refCount` (or mark-and-sweep from active `VaultItem`s + undo stack tombstones) so deleting items and purging expired tombstones reclaims disk space cleanly without breaking Undo (`CS-08`).
- **Two-Tier Asset Separation**:
  - `canonicalUrl` = live external identity (always preserved verbatim, stripped of tracking params only in display or with original retained).
  - `primaryAssetSha256` = optional locally archived immutable copy (with `archivedAt`, `mimeType`, `byteLength`, `etag`/`contentType`).

### 4.3 `CapabilityPayload` (Domain-Isolated Tables / Stores)
Each higher capability (`01–10`) owns its own versioned payload table/store keyed by `payloadId`, **never bloated into `VaultItem`**:
- **01 Creative Intelligence**: `embeddings` (`itemId`, `modelId`, `dim`, `quantization`, `vector: Float32Array | Int8Array`, `cropBBox`), `color_extracts` (OKLab palette swatches).
- **02 Design Playground**: `design_systems` (DTCG token JSON, OKLCH ramps, contrast audit matrix, typography scales).
- **03 Video Intelligence**: `video_indexes` (VFR PTS timeline, half-open shot intervals `[startUs, endUs)`, keyframe asset hashes, transcript segments with word-level timestamps).
- **04 Content Studio**: `content_drafts` (structured outline/script blocks linked by `VaultItem` citation IDs, export templates).
- **05 Website Studio**: `web_snapshots` (DOM/CSS/asset archive bundle, live preview manifest, sandboxed iframe config).
- **06 Research**: `evidence_claims` (W3C Web Annotation selectors: `TextQuoteSelector` + `PageRect`, claim-to-source provenance graph, verification status).
- **07 Codebase Explorer**: `code_graphs` (file nodes, import/re-export edges, Tarjan SCC cycle groups, symbol index keyed to git commit hash).
- **08 Decisions**: `decision_models` (alternatives, criteria, fixed min/max anchor scales, raw measurements, swing weights, sensitivity snapshots).
- **09 Finance**: `ledger_accounts` & `ledger_entries` (integer minor-unit `BigInt`/string amounts, ISO 4217 currency code, raw CSV import provenance row hash, reconciliation rules).
- **10 Software Generation**: `widget_manifests` (declarative UI spec OR signed bundle hash, explicit OCAP capability grants, schema migration history, execution audit log).

### 4.4 `OpLogEntry` (Durable Patch & Undo/Redo Log)
Replaces full-array cloning (`CS-06`):
```ts
export interface OpLogEntry {
  opId: string;
  workspaceId: string;
  revision: number;           // Target workspace revision after applying forward
  label: string;              // User-facing undo description ("Move 3 items")
  forward: PatchOp[];         // Small delta: insert | delete | updateFields
  inverse: PatchOp[];         // Exact inverse to roll back in O(changed)
  timestamp: number;
}
```
- **Memory footprint**: Moving 1 item = `~240 bytes` instead of `~9.7 MB` at 10k items (**40,000× RAM reduction**, `analytical estimate` vs `exp-01`).
- **Commit ordering (`INV-001`)**: `WorkspaceStore.dispatch(ops)` serializes on a per-workspace promise queue, verifies `currentRevision === expectedRevision`, writes the patch + updated items inside **one atomic storage transaction**, and **only after `tx.oncomplete` resolves** commits the entry to `undoStack` and emits the confirmation toast. On transaction failure, UI reverts cleanly and `undoStack` is untouched.
- **Coalescing**: Continuous edits (dragging an item, typing in Inspector title/note) apply instantaneously to a local ephemeral draft layer and flush **one coalesced transaction** on pointerup or after a `350 ms` typing debounce (or blur/unload flush), eliminating keystroke write storms (`CS-03`).

---

## 5. Storage Evolution Path (Browser Preview → Scale → Native Desktop)

| Stage | Target Scale | Storage Engine | Why / Trigger to Advance |
| --- | --- | --- | --- |
| **Phase 00A (Immediate Fix)** | `1 – 15,000` items | **IndexedDB Patch Store** (`put`/`delete` only dirty IDs + monotonic revision + write queue + streaming NDJSON/ZIP backup + blob GC) | Zero new WASM/COOP-COEP deployment friction in AI Studio iframe; eliminates `10,500×` write amplification (`CS-02`) and history corruption (`CS-01`) immediately. |
| **Phase 00B / Pre-Cap 01** | `15,000 – 250,000` items | **SQLite WASM + OPFS** (`SyncAccessHandle` in dedicated Storage Worker) with `FTS5` + `R*Tree` virtual tables | Enables real SQL queries, FTS5 full-text search, transactional capability tables (`01–09`), and viewport-paged loading without holding 100k JS objects in RAM. Requires verifying COOP/COEP headers vs AI Studio iframe compatibility (fallback: IndexedDB VFS if `SharedArrayBuffer` unavailable). |
| **Desktop Native Vault (Windows PC)** | `250,000 – 1,000,000+` items | **Native SQLite (WAL mode) + Local Vault Directory** (`vault/blobs/<ab>/<sha256>`, `vault/relic.db`, `vault/thumbs/`) via thin native sidecar (Tauri/Rust or Electron/Node-native) | Eliminates browser origin best-effort storage eviction risk (`RESEARCH.md` §1.2), bypasses 4 GB `wasm32` heap cap, enables real filesystem watching (`07`), native FFmpeg (`03`), and RTX 5060 DirectML/CUDA inference (`01`, `03`). |

All three stages sit behind one `VaultPort` interface so UI and capability logic never import IndexedDB or `fs` directly.

---

## 6. Rendering, Liquid Glass & Worker Compute Boundaries

### 6.1 Viewport-Bounded Canvas Engine (`O(visible)`)
- **Incremental Spatial Index**: Replace string-keyed grid `Map<"cx,cy", Set<string>>` (`149 MB` at 100k, `311.5 ms` full rebuild) with an incremental **R-tree (`rbush` or packed static/dynamic hybrid)** updated per dirty item (`O(log N)` insert/remove/move).
- **Active Animation Set**: Replace `CanvasEngine.tick()` full-map iteration (`itemAlpha.forEach` over all `N` items = `33.6 ms` median / `229.3 ms` p95 at 100k) with `activeAnimations: Set<string>`. When idle, `activeAnimations.size === 0` → `0.00 ms` loop cost and **no continuous rAF spin**.
- **Decoded Bitmap Budget**: Maintain an LRU `ImageBitmap` cache capped at `256 MB` decoded pixels (evicting off-screen items first and calling `bitmap.close()` to free GPU/native memory immediately). Always decode `<= 512 px` thumbnails for canvas overview and load full-res bitmaps only when `screenWidth > 480 px` or in Inspector.
- **Renderer Evolution Threshold**:
  - `<= 1,500` visible items: Canvas 2D with thumbnail mipmaps and semantic LOD (`< 24 px` draws swatch/box without text/shadow).
  - `> 1,500` visible items or `> 100k` zoomed-out overview: **WebGL2 instanced textured quads + pre-rendered spatial overview tile pyramid** (keeping Canvas 2D or DOM overlay strictly for crisp crisp text/vectors at reading zoom).

### 6.2 Liquid Glass Performance Containment
- **Bundle Pruning (`CS-10`)**: Stop barrel-importing `src/components/liquid-glass` (currently `1.14 MB`, 38 files pulling unused `glass-popup`, `glass-sweep`, `glass-slide-to-confirm`). Import only the active `GlassLayer` primitive and lazy-load Demo Studio JPEGs (`3.96 MB`) only when `?demo=1` or Demo Studio is selected. Target main JS bundle: **`< 450 kB` raw / `< 140 kB` gzip** (down from `1,038.65 kB` / `316.84 kB`).
- **Compositor Efficiency (`UI-06`)**: Keep the owner's exact Liquid Glass visual design, but stop running 5 independent unthrottled WebGL backdrop readbacks on every pan frame. During active camera motion (`isPanning || isZooming`), throttle backdrop capture or switch to a frozen-backdrop + CSS blur pass, then re-sample crisp refraction on camera settle (`100 ms` idle).

---

## 7. Security, Privacy & Capability Sandbox Boundaries

1. **Network Boundary (Opt-In Only)**:
   - Default URL paste = **zero network calls**.
   - Explicit `"Fetch preview"` / `"Archive page"` goes through `mediaFetcher` with **DNS-resolution IP pinning** (fixing the `CS-11` DNS-rebinding TOCTOU gap), redirect-hop re-validation, strict private-IP blocking (`127.0.0.0/8`, `10.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.168.0.0/16`, `::1`, `fc00::/7`, `fe80::/10`), byte/time caps, and stripping sensitive query tokens (`token`, `key`, `auth`, `sig`, `session`) unless user explicitly overrides.
2. **Untrusted Execution Boundary (Capabilities `05` Website Studio & `10` Software Generation)**:
   - **Invariant**: NEVER combine `allow-scripts` with `allow-same-origin` on a same-origin iframe (`RESEARCH.md` §12.2 — breaks sandbox completely and exposes IndexedDB/OPFS).
   - Sandboxed widgets run in an **opaque-origin `sandbox="allow-scripts"` iframe** (or dedicated isolated origin) communicating strictly over a typed `MessageChannel` implementing **Object-Capability (OCAP)** grants: default `read: none`, `write: none`, `network: none`. Every read/write grant is scoped to explicit item/workspace IDs and revocable by the user.
3. **Indirect Prompt Injection & Data Sanitization (`06` Research, `09` Finance)**:
   - External webpage/PDF text is tagged `untrusted_data` and never concatenated into executable system/tool instructions (`RESEARCH.md` §7.4).
   - CSV exports escape leading `=`, `+`, `-`, `@`, `\t`, `\r` per OWASP CSV Injection rules (`RESEARCH.md` §11.2).

---

## 8. Capability Plug-In Contract (`01–10`)

To prevent `App.tsx` (currently 1,246 lines) from growing to 10,000+ lines across 10 capabilities, every capability registers via a single declarative contract:

```ts
export interface CapabilityModule<TPayload = unknown> {
  id: CapabilityId;
  itemKinds: ItemKind[];
  commands: SlashCommandDef[];                 // Registered into PromptBar (/palette, /decide, ...)
  renderCanvasTile?: (ctx, item, lod) => void; // Pure, synchronous, zero-allocation draw
  InspectorSection?: React.FC<InspectorProps<TPayload>>;
  SelectionActions?: SelectionActionDef[];
  workerEntry?: string;                        // Lazy-loaded worker bundle (zero initial cost!)
  migrations: SchemaMigration[];
}
```
- **Code-splitting guarantee**: Capabilities `01–10` are **lazy-loaded on first use**. Opening Relic's canvas loads only `00-foundation`. Adding Capabilities `01–10` must add **0 kB** to the initial boot chunk.
