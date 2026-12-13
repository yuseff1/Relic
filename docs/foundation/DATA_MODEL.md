# Relic Foundation · Core Data Model & SQLite Schema

Every core domain concept has explicit ownership, mutation authority, read/write profile, persistence semantics, versioning, concurrency handling, and recovery guarantees.

## 1. Entity Ownership & Lifecycle Matrix

| Entity | Owning Module | Mutation Authority | Read / Write Frequency | Persistence & Versioning | Concurrency & Failure Semantics |
| --- | --- | --- | --- | --- | --- |
| **Workspace** | `RelicRuntime` | `RuntimeCommand` via per-workspace queue | Low write / High read (camera + revision) | IndexedDB `workspaces` / SQLite `workspaces`; monotonic `revision` (`INTEGER >= 0`) | Optimistic concurrency (`expectedRevision`) + serialized queue; atomic rollback on failure. |
| **SpatialObject** | `RelicRuntime` | `object.create`, `object.move`, `object.update`, `object.delete`, `object.lifecycle` | High read (viewport culling) / Burst write (drag, agent batch) | IndexedDB `references` (lossless adapter) / SQLite `spatial_objects` + `spatial_rtree` + `objects_fts`; per-object `revision` | Patch-only `O(changed)` commit; single-item drag never rewrites untouched rows; rollback on storage throw. |
| **Asset** | `RuntimeStoragePort` | Content-addressed put (`sha256-<64hex>`) + mark-and-sweep GC | High read (thumbnails/media) / Append-mostly write | IndexedDB `assets` / SQLite `assets` + disk `blobs/<2hex>/<64hex>` (atomic temp+rename) | Immutable by content hash; GC never deletes assets referenced by active Undo/Redo history. |
| **SpatialRelationship** | `RelicRuntime` | `relationship.create`, `relationship.delete` | Medium read / Low write | IndexedDB / SQLite `relationships` (`FOREIGN KEY ... ON DELETE CASCADE`) | Atomic inside workspace transaction; deduplicated by `(workspaceId, sourceId, targetId, kind)`. |
| **PermissionGrant** | `PermissionBroker` | Human / System policy commands only (**never** untrusted data or self-escalation) | Very high read (every command) / Low write | In-memory + SQLite `permission_grants` (optional persistence) | Synchronous deterministic check before command execution; instant revocation & emergency stop. |
| **AuditEntry** | `PermissionBroker` | Append-only on every allowed, denied, or cancelled action | Low read / Every command write | Bounded ring in memory + append-only SQLite `audit_log` | Never deleted by agents; records `actor`, `commandType`, `decision`, `reasonCode`, `provenance`, `timestamp`. |
| **IdempotencyRecord** | `RuntimeStoragePort` | Written atomically in the same transaction as the command mutation | Medium read / Every command write | SQLite `idempotency_log` / memory map | Replaying the same `(workspaceId, idempotencyKey)` returns cached `resultJson` with zero duplicate side effects. |
| **BackgroundJob** | `RelicRuntime` | `job.enqueue`, `job.cancel`, `runtime.emergencyStop` | Medium read / Medium write | Ephemeral execution record + checkpoint metadata on target `SpatialObject` | Bounded queue depth (`maxQueuedJobs`); AbortController cancellation; never survives crash as zombie. |

---

## 2. Core Spatial Object Envelope + Typed Payloads (No God-Object)

```ts
export type SpatialObjectKind =
  | 'reference'       // images, visual inspiration, typography specimens
  | 'media'           // video, audio, frame captures
  | 'document'        // articles, notes, specs, briefs
  | 'web-preview'     // canonical URLs, YouTube, live local/remote sites
  | 'terminal'        // interactive PTY sessions (isolated on native)
  | 'agent-session'   // Claude Code, Codex, OpenCode structured sessions
  | 'generated-app';  // user-generated sandboxed interactive apps

export type VisualLifecycleState = 'dormant' | 'preview' | 'visible' | 'interactive';
export type ExecutionLifecycleState = 'idle' | 'running' | 'suspended' | 'failed';

export interface SpatialBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpatialObjectEnvelope {
  id: string;
  workspaceId: string;
  kind: SpatialObjectKind;
  title: string;
  subtitle?: string;
  note: string;
  tags: string[];
  bounds: SpatialBounds;
  naturalWidth: number;
  naturalHeight: number;
  zIndex: number;
  parentFrameId?: string;
  visualState: VisualLifecycleState;
  executionState: ExecutionLifecycleState;
  assetId?: string;
  posterAssetId?: string;
  thumbAssetId?: string;
  fixtureSrc?: string;
  provenance: ObjectProvenance;
  payload: SpatialObjectPayload; // Discriminated union keyed by `kind`
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}
```

### Lossless Bridge to Legacy `ReferenceItem`
Existing UI components (`CanvasEngine`, `InspectorPanel`, `SavePopover`, `DemoStudio`) consume `ReferenceItem` (`kind: 'image' | 'video' | 'website' | 'article' | 'typography' | 'note'`). Our runtime provides pure, lossless `referenceItemToSpatialObject()` and `spatialObjectToReferenceItem()` codecs preserving 100% of fields (`typography`, `article`, `video`, `capabilityType`, `payloadId`, `sourceVideoId`, `sourceTimestampSec`, `fixtureSrc`) with zero data loss across round-trips.

---

## 3. Authoritative SQLite WAL Schema (v3 — Executed Directly on `node:sqlite`)

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at INTEGER NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  is_demo INTEGER NOT NULL DEFAULT 0,
  camera_x REAL NOT NULL DEFAULT 0,
  camera_y REAL NOT NULL DEFAULT 0,
  camera_z REAL NOT NULL DEFAULT 1,
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS spatial_objects (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  rtree_rowid INTEGER UNIQUE NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  note TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  x REAL NOT NULL,
  y REAL NOT NULL,
  width REAL NOT NULL CHECK (width > 0),
  height REAL NOT NULL CHECK (height > 0),
  natural_width REAL NOT NULL DEFAULT 0,
  natural_height REAL NOT NULL DEFAULT 0,
  z_index INTEGER NOT NULL DEFAULT 0,
  parent_frame_id TEXT,
  visual_state TEXT NOT NULL DEFAULT 'dormant',
  execution_state TEXT NOT NULL DEFAULT 'idle',
  asset_id TEXT,
  poster_asset_id TEXT,
  thumb_asset_id TEXT,
  fixture_src TEXT,
  provenance_json TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_objects_workspace_z
  ON spatial_objects(workspace_id, z_index) WHERE deleted_at IS NULL;

-- Native SQLite R*Tree for sub-millisecond viewport queries across 100k-1M objects
CREATE VIRTUAL TABLE IF NOT EXISTS spatial_rtree USING rtree(
  id, min_x, max_x, min_y, max_y
);

-- Native SQLite FTS5 for BM25 full-text lexical retrieval
CREATE VIRTUAL TABLE IF NOT EXISTS objects_fts USING fts5(
  object_id UNINDEXED,
  workspace_id UNINDEXED,
  title,
  note,
  tags,
  kind,
  domain,
  tokenize = 'unicode61'
);

CREATE TABLE IF NOT EXISTS relationships (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES spatial_objects(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES spatial_objects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  UNIQUE(workspace_id, source_id, target_id, kind)
);

CREATE INDEX IF NOT EXISTS idx_relationships_source ON relationships(workspace_id, source_id);
CREATE INDEX IF NOT EXISTS idx_relationships_target ON relationships(workspace_id, target_id);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size >= 0),
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  blob_rel_path TEXT,
  inline_bytes BLOB,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_assets_hash ON assets(content_hash);

CREATE TABLE IF NOT EXISTS idempotency_log (
  workspace_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  command_type TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS audit_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT UNIQUE NOT NULL,
  workspace_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  command_id TEXT NOT NULL,
  command_type TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('allowed', 'denied', 'failed', 'cancelled')),
  reason_code TEXT,
  tainted INTEGER NOT NULL DEFAULT 0,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS capability_payloads (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  capability_type TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  data_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
```

## 4. Partial Execution & Crash Recovery Guarantees

- **Single-transaction atomicity**: Every mutating command (`object.create`, `object.move`, `object.update`, `object.delete`, `relationship.create`, `batch.patch`) runs inside `BEGIN IMMEDIATE ... COMMIT`, updating `spatial_objects`, `spatial_rtree`, `objects_fts`, `workspaces.revision`, `idempotency_log`, and `audit_log` atomically.
- **Interrupted commit**: If power fails or an exception throws mid-transaction, SQLite WAL rolls back the uncommitted frames automatically and IndexedDB aborts the transaction; `RelicRuntime` leaves in-memory state and Undo history untouched.
- **Content-addressed blobs**: Written first to `.tmp-<uuid>`, flushed, and atomically renamed to `blobs/<hash[0..2]>/<hash>` before the SQLite metadata row commits, preventing torn reads.
