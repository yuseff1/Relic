import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { DEFAULT_CAMERA } from '../core/camera';
import { RevisionConflictError } from '../core/storage';
import {
  collectSubtreeFolderIds,
  type RuntimeObjectPatch, type RuntimePatchResult, type RuntimeSearchHit,
  type RuntimeSearchOptions, type RuntimeStoragePort, type StorageIntegrityReport,
} from './storagePort';
import {
  makeRootFolder, rootFolderId,
  type AssetRecord, type AuditEntry, type CapabilityPayloadRecord, type ExecutionLifecycleState,
  type ObjectProvenance, type RelationshipKind, type SearchScope, type SpatialFolder,
  type SpatialFolderWorkingState, type SpatialObject, type SpatialObjectKind,
  type SpatialObjectPayload, type SpatialRelationship, type VisualLifecycleState,
  type Workspace, type WorldRect,
} from './types';

const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
export interface SqliteStorageOptions { dbPath: string; blobDir?: string; }
type Row = Record<string, unknown>;

const rowToWs = (r: Row): Workspace => ({
  id: r.id as string, name: r.name as string, isDemo: r.is_demo === 1 ? true : undefined,
  camera: { x: r.camera_x as number, y: r.camera_y as number, z: r.camera_z as number },
  revision: r.revision as number, createdAt: r.created_at as number, updatedAt: r.updated_at as number,
});

const rowToFolder = (r: Row): SpatialFolder => {
  const parsed = JSON.parse((r.working_state_json as string) || '{}') as Partial<SpatialFolderWorkingState>;
  return {
    id: r.id as string,
    workspaceId: r.workspace_id as string,
    parentFolderId: (r.parent_folder_id as string | null) ?? null,
    name: r.name as string,
    description: (r.description as string | null) ?? undefined,
    camera: { x: r.camera_x as number, y: r.camera_y as number, z: r.camera_z as number },
    workingState: {
      selectedIds: Array.isArray(parsed.selectedIds) ? [...parsed.selectedIds] : [],
      inspectedId: parsed.inspectedId ?? null,
      pinnedObjectIds: Array.isArray(parsed.pinnedObjectIds) ? [...parsed.pinnedObjectIds] : undefined,
      lastVisitedAt: typeof parsed.lastVisitedAt === 'number' ? parsed.lastVisitedAt : (r.updated_at as number),
    },
    revision: r.revision as number,
    createdAt: r.created_at as number,
    updatedAt: r.updated_at as number,
  };
};

const rowToObj = (r: Row): SpatialObject => ({
  id: r.id as string, workspaceId: r.workspace_id as string,
  folderId: (r.folder_id as string) || rootFolderId(r.workspace_id as string),
  kind: r.kind as SpatialObjectKind, title: r.title as string, subtitle: (r.subtitle as string | null) ?? undefined,
  note: r.note as string, tags: JSON.parse(r.tags_json as string) as string[],
  bounds: { x: r.x as number, y: r.y as number, width: r.width as number, height: r.height as number },
  naturalWidth: r.natural_width as number, naturalHeight: r.natural_height as number, zIndex: r.z_index as number,
  parentFrameId: (r.parent_frame_id as string | null) ?? undefined,
  visualState: r.visual_state as VisualLifecycleState, executionState: r.execution_state as ExecutionLifecycleState,
  assetId: (r.asset_id as string | null) ?? undefined, posterAssetId: (r.poster_asset_id as string | null) ?? undefined,
  thumbAssetId: (r.thumb_asset_id as string | null) ?? undefined, fixtureSrc: (r.fixture_src as string | null) ?? undefined,
  provenance: JSON.parse(r.provenance_json as string) as ObjectProvenance,
  payload: JSON.parse(r.payload_json as string) as SpatialObjectPayload,
  revision: r.revision as number, createdAt: r.created_at as number, updatedAt: r.updated_at as number,
  deletedAt: (r.deleted_at as number | null) ?? undefined,
});

const ftsSig = (o: SpatialObject): string =>
  `${o.deletedAt ?? ''}\0${o.folderId ?? ''}\0${o.title}\0${o.note}\0${o.tags.join(' ')}\0${o.kind}\0${o.provenance.domain ?? ''}`;

const sanitizeFtsQuery = (raw: string): string => {
  const toks = raw.trim().split(/\s+/).map((t) => t.replace(/["*^():-]/g, '').trim()).filter(Boolean);
  return toks.length ? toks.map((t) => `"${t}"*`).join(' AND ') : '';
};

interface PreparedStmts {
  getWs: StatementSync; insWs: StatementSync; updWsRev: StatementSync; listWs: StatementSync; upsertWs: StatementSync;
  listFolders: StatementSync; getFolder: StatementSync; upsertFolder: StatementSync; insFolderIgnore: StatementSync;
  listObjAll: StatementSync; listObjFolder: StatementSync; getObj: StatementSync;
  queryViewportAll: StatementSync; queryViewportFolder: StatementSync;
  searchFtsAll: StatementSync; searchFtsFolder: StatementSync; findRtree: StatementSync;
  upsertObj: StatementSync; delObj: StatementSync; upsertRtree: StatementSync; delRtree: StatementSync;
  delFtsByRowid: StatementSync; insFtsWithRowid: StatementSync; delRel: StatementSync; upsertRel: StatementSync;
  listRelAll: StatementSync; listRelByObj: StatementSync; getIdemp: StatementSync; insIdemp: StatementSync;
  insAudit: StatementSync; listAuditAll: StatementSync; listAuditWs: StatementSync; getMeta: StatementSync; setMetaKey: StatementSync;
}

/** Node-only SQLite WAL v4 engine (`node:sqlite`) with Spatial Folders, cached prepared statements, rowid-FTS5, R*Tree, confined vault, and durable group-commit. */
export class SqliteRuntimeStorage implements RuntimeStoragePort {
  readonly backendName = 'sqlite-wal' as const;
  private readonly dbPath: string;
  private readonly blobRoot: string | null;
  private db: DatabaseSync | null = null;
  private stmts: PreparedStmts | null = null;
  private nextRtreeId = 1;
  private readonly rowMeta = new Map<string, { rtreeId: number; textSig: string }>();
  public totalObjectRowsWritten = 0;
  public failBeforeCommit: Error | null = null;

  constructor(options: SqliteStorageOptions) {
    this.dbPath = options.dbPath;
    this.blobRoot = options.blobDir ? resolve(options.blobDir) : null;
  }

  private reqDb(): { db: DatabaseSync; s: PreparedStmts } {
    if (!this.db || !this.stmts) throw new Error('SqliteRuntimeStorage not initialized. Call init() first.');
    return { db: this.db, s: this.stmts };
  }

  async init(): Promise<void> {
    if (this.db) return;
    if (this.dbPath !== ':memory:') mkdirSync(dirname(resolve(this.dbPath)), { recursive: true });
    if (this.blobRoot) mkdirSync(this.blobRoot, { recursive: true });
    const db = new DatabaseSync(this.dbPath);
    this.db = db;
    if (this.dbPath !== ':memory:') { db.exec('PRAGMA journal_mode = WAL; PRAGMA mmap_size = 67108864;'); }
    db.exec(`
      PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA cache_size = -16000; PRAGMA temp_store = MEMORY;
      CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL, description TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0,
        camera_x REAL NOT NULL DEFAULT 0, camera_y REAL NOT NULL DEFAULT 0, camera_z REAL NOT NULL DEFAULT 1,
        revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS folders (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        parent_folder_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
        name TEXT NOT NULL, description TEXT,
        camera_x REAL NOT NULL DEFAULT 0, camera_y REAL NOT NULL DEFAULT 0, camera_z REAL NOT NULL DEFAULT 1,
        working_state_json TEXT NOT NULL DEFAULT '{"selectedIds":[],"inspectedId":null}',
        revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_folders_workspace_parent ON folders(workspace_id, parent_folder_id);
      CREATE TABLE IF NOT EXISTS spatial_objects (
        id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        folder_id TEXT NOT NULL DEFAULT '',
        rtree_rowid INTEGER UNIQUE NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, subtitle TEXT,
        note TEXT NOT NULL DEFAULT '', tags_json TEXT NOT NULL DEFAULT '[]',
        x REAL NOT NULL, y REAL NOT NULL, width REAL NOT NULL CHECK (width > 0), height REAL NOT NULL CHECK (height > 0),
        natural_width REAL NOT NULL DEFAULT 0, natural_height REAL NOT NULL DEFAULT 0, z_index INTEGER NOT NULL DEFAULT 0,
        parent_frame_id TEXT, visual_state TEXT NOT NULL DEFAULT 'dormant', execution_state TEXT NOT NULL DEFAULT 'idle',
        asset_id TEXT, poster_asset_id TEXT, thumb_asset_id TEXT, fixture_src TEXT,
        provenance_json TEXT NOT NULL, payload_json TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_objects_workspace_z ON spatial_objects(workspace_id, z_index) WHERE deleted_at IS NULL;
      CREATE VIRTUAL TABLE IF NOT EXISTS spatial_rtree USING rtree(id, min_x, max_x, min_y, max_y);
      CREATE TABLE IF NOT EXISTS relationships (
        id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        source_id TEXT NOT NULL REFERENCES spatial_objects(id) ON DELETE CASCADE,
        target_id TEXT NOT NULL REFERENCES spatial_objects(id) ON DELETE CASCADE,
        kind TEXT NOT NULL, actor_id TEXT NOT NULL, metadata_json TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL,
        UNIQUE(workspace_id, source_id, target_id, kind)
      );
      CREATE INDEX IF NOT EXISTS idx_relationships_source ON relationships(workspace_id, source_id);
      CREATE INDEX IF NOT EXISTS idx_relationships_target ON relationships(workspace_id, target_id);
      CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY, content_hash TEXT NOT NULL, mime_type TEXT NOT NULL,
        byte_size INTEGER NOT NULL CHECK (byte_size >= 0), width INTEGER NOT NULL DEFAULT 0, height INTEGER NOT NULL DEFAULT 0,
        blob_rel_path TEXT, inline_bytes BLOB, created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_assets_hash ON assets(content_hash);
      CREATE TABLE IF NOT EXISTS idempotency_log (
        workspace_id TEXT NOT NULL, idempotency_key TEXT NOT NULL, command_type TEXT NOT NULL,
        result_json TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (workspace_id, idempotency_key)
      );
      CREATE TABLE IF NOT EXISTS audit_log (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, workspace_id TEXT NOT NULL,
        actor_id TEXT NOT NULL, actor_kind TEXT NOT NULL, command_id TEXT NOT NULL, command_type TEXT NOT NULL,
        decision TEXT NOT NULL CHECK (decision IN ('allowed', 'denied', 'failed', 'cancelled')),
        reason_code TEXT, tainted INTEGER NOT NULL DEFAULT 0, details_json TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS capability_payloads (
        id TEXT PRIMARY KEY, item_id TEXT NOT NULL, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        capability_type TEXT NOT NULL, schema_version INTEGER NOT NULL, data_json TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);

    // A restart must never repeat the v3 backfill across the entire library.
    db.exec('BEGIN IMMEDIATE');
    try {
      // Idempotent v3 -> v4 upgrade: add folder_id column + backfill + ensure v4 FTS5 table with folder_id column.
      const objCols = (db.prepare('PRAGMA table_info(spatial_objects)').all() as Array<{ name: string }>).map((c) => c.name);
      if (!objCols.includes('folder_id')) {
        db.exec("ALTER TABLE spatial_objects ADD COLUMN folder_id TEXT NOT NULL DEFAULT '';");
      }
      if (!db.prepare('SELECT 1 FROM schema_migrations WHERE version = 4').get() || !objCols.includes('folder_id')) {
        db.exec("UPDATE spatial_objects SET folder_id = 'root:' || workspace_id WHERE folder_id = '' OR folder_id IS NULL;");
      }
      db.exec('CREATE INDEX IF NOT EXISTS idx_objects_ws_folder_z ON spatial_objects(workspace_id, folder_id, z_index) WHERE deleted_at IS NULL;');

      const ftsRow = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'objects_fts'").get() as { sql: string } | undefined;
      if (!ftsRow) {
        db.exec("CREATE VIRTUAL TABLE objects_fts USING fts5(object_id UNINDEXED, workspace_id UNINDEXED, folder_id UNINDEXED, title, note, tags, kind, domain, tokenize = 'unicode61');");
      } else if (!ftsRow.sql.includes('folder_id')) {
        db.exec('DROP TABLE objects_fts;');
        db.exec("CREATE VIRTUAL TABLE objects_fts USING fts5(object_id UNINDEXED, workspace_id UNINDEXED, folder_id UNINDEXED, title, note, tags, kind, domain, tokenize = 'unicode61');");
        const allObjs = db.prepare('SELECT * FROM spatial_objects WHERE deleted_at IS NULL').all() as Row[];
        const insFts = db.prepare('INSERT INTO objects_fts (rowid, object_id, workspace_id, folder_id, title, note, tags, kind, domain) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
        for (const r of allObjs) {
          const obj = rowToObj(r);
          insFts.run(r.rtree_rowid as number, obj.id, obj.workspaceId, obj.folderId ?? rootFolderId(obj.workspaceId), obj.title, obj.note, obj.tags.join(' '), obj.kind, obj.provenance.domain ?? '');
        }
      }

      db.prepare('INSERT OR IGNORE INTO schema_migrations (version, applied_at, description) VALUES (?, ?, ?)').run(3, Date.now(), 'Relic Foundation v3');
      db.prepare('INSERT OR IGNORE INTO schema_migrations (version, applied_at, description) VALUES (?, ?, ?)').run(4, Date.now(), 'Relic Foundation v4: Spatial Folders');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      db.close();
      this.db = null;
      throw error;
    }

    this.nextRtreeId = Number((db.prepare('SELECT COALESCE(MAX(rtree_rowid), 0) AS m FROM spatial_objects').get() as { m: number }).m) + 1;
    if (Number((db.prepare('SELECT COUNT(*) AS c FROM workspaces').get() as { c: number }).c) === 0) {
      const now = Date.now();
      db.prepare('INSERT INTO workspaces (id, name, is_demo, camera_x, camera_y, camera_z, revision, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?, 0, ?, ?)').run(
        'library-default', 'Library', DEFAULT_CAMERA.x, DEFAULT_CAMERA.y, DEFAULT_CAMERA.z, now, now,
      );
    }

    // Ensure every workspace has a canonical root folder.
    const insRoot = db.prepare(`INSERT OR IGNORE INTO folders (id, workspace_id, parent_folder_id, name, description, camera_x, camera_y, camera_z, working_state_json, revision, created_at, updated_at)
      VALUES (?, ?, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`);
    for (const r of db.prepare('SELECT * FROM workspaces').all() as Row[]) {
      const ws = rowToWs(r);
      const root = makeRootFolder(ws);
      insRoot.run(root.id, root.workspaceId, root.name, root.camera.x, root.camera.y, root.camera.z, JSON.stringify(root.workingState), root.revision, root.createdAt, root.updatedAt);
    }

    this.stmts = {
      getWs: db.prepare('SELECT * FROM workspaces WHERE id = ?'),
      insWs: db.prepare("INSERT INTO workspaces (id, name, is_demo, camera_x, camera_y, camera_z, revision, created_at, updated_at) VALUES (?, 'Library', 0, ?, ?, ?, ?, ?, ?)"),
      updWsRev: db.prepare('UPDATE workspaces SET revision = ?, updated_at = ? WHERE id = ?'),
      listWs: db.prepare('SELECT * FROM workspaces ORDER BY created_at ASC'),
      upsertWs: db.prepare(`INSERT INTO workspaces (id, name, is_demo, camera_x, camera_y, camera_z, revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name, is_demo=excluded.is_demo, camera_x=excluded.camera_x, camera_y=excluded.camera_y, camera_z=excluded.camera_z, revision=excluded.revision, updated_at=excluded.updated_at`),
      listFolders: db.prepare('SELECT * FROM folders WHERE workspace_id = ? ORDER BY (parent_folder_id IS NOT NULL) ASC, created_at ASC, id ASC'),
      getFolder: db.prepare('SELECT * FROM folders WHERE id = ?'),
      upsertFolder: db.prepare(`INSERT INTO folders (id, workspace_id, parent_folder_id, name, description, camera_x, camera_y, camera_z, working_state_json, revision, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET parent_folder_id=excluded.parent_folder_id, name=excluded.name, description=excluded.description,
        camera_x=excluded.camera_x, camera_y=excluded.camera_y, camera_z=excluded.camera_z, working_state_json=excluded.working_state_json,
        revision=excluded.revision, updated_at=excluded.updated_at`),
      insFolderIgnore: db.prepare(`INSERT OR IGNORE INTO folders (id, workspace_id, parent_folder_id, name, description, camera_x, camera_y, camera_z, working_state_json, revision, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
      listObjAll: db.prepare('SELECT * FROM spatial_objects WHERE workspace_id = ? AND deleted_at IS NULL ORDER BY z_index ASC, id ASC'),
      listObjFolder: db.prepare('SELECT * FROM spatial_objects WHERE workspace_id = ? AND folder_id = ? AND deleted_at IS NULL ORDER BY z_index ASC, id ASC'),
      getObj: db.prepare('SELECT * FROM spatial_objects WHERE id = ? AND deleted_at IS NULL'),
      queryViewportAll: db.prepare(`SELECT o.* FROM spatial_rtree r CROSS JOIN spatial_objects o ON o.rtree_rowid = r.id
        WHERE r.max_x >= ? AND r.min_x <= ? AND r.max_y >= ? AND r.min_y <= ? AND o.workspace_id = ? AND o.deleted_at IS NULL ORDER BY o.z_index ASC, o.id ASC`),
      queryViewportFolder: db.prepare(`SELECT o.* FROM spatial_rtree r CROSS JOIN spatial_objects o ON o.rtree_rowid = r.id
        WHERE r.max_x >= ? AND r.min_x <= ? AND r.max_y >= ? AND r.min_y <= ? AND o.workspace_id = ? AND o.folder_id = ? AND o.deleted_at IS NULL ORDER BY o.z_index ASC, o.id ASC`),
      searchFtsAll: db.prepare(`SELECT object_id, folder_id, -bm25(objects_fts, 0.0, 0.0, 0.0, 3.0, 1.0, 2.0, 1.0, 1.0) AS score
        FROM objects_fts WHERE workspace_id = ? AND objects_fts MATCH ? ORDER BY score DESC, object_id ASC LIMIT ?`),
      searchFtsFolder: db.prepare(`SELECT object_id, folder_id, -bm25(objects_fts, 0.0, 0.0, 0.0, 3.0, 1.0, 2.0, 1.0, 1.0) AS score
        FROM objects_fts WHERE workspace_id = ? AND folder_id = ? AND objects_fts MATCH ? ORDER BY score DESC, object_id ASC LIMIT ?`),
      findRtree: db.prepare('SELECT rtree_rowid FROM spatial_objects WHERE id = ?'),
      upsertObj: db.prepare(`INSERT INTO spatial_objects (
        id, workspace_id, folder_id, rtree_rowid, kind, title, subtitle, note, tags_json, x, y, width, height, natural_width, natural_height, z_index,
        parent_frame_id, visual_state, execution_state, asset_id, poster_asset_id, thumb_asset_id, fixture_src, provenance_json, payload_json,
        revision, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET folder_id=excluded.folder_id, kind=excluded.kind, title=excluded.title, subtitle=excluded.subtitle, note=excluded.note, tags_json=excluded.tags_json,
        x=excluded.x, y=excluded.y, width=excluded.width, height=excluded.height, natural_width=excluded.natural_width, natural_height=excluded.natural_height,
        z_index=excluded.z_index, parent_frame_id=excluded.parent_frame_id, visual_state=excluded.visual_state, execution_state=excluded.execution_state,
        asset_id=excluded.asset_id, poster_asset_id=excluded.poster_asset_id, thumb_asset_id=excluded.thumb_asset_id, fixture_src=excluded.fixture_src,
        provenance_json=excluded.provenance_json, payload_json=excluded.payload_json, revision=excluded.revision, updated_at=excluded.updated_at, deleted_at=excluded.deleted_at`),
      delObj: db.prepare('DELETE FROM spatial_objects WHERE id = ? AND workspace_id = ?'),
      upsertRtree: db.prepare('INSERT OR REPLACE INTO spatial_rtree (id, min_x, max_x, min_y, max_y) VALUES (?, ?, ?, ?, ?)'),
      delRtree: db.prepare('DELETE FROM spatial_rtree WHERE id = ?'),
      delFtsByRowid: db.prepare('DELETE FROM objects_fts WHERE rowid = ?'),
      insFtsWithRowid: db.prepare('INSERT INTO objects_fts (rowid, object_id, workspace_id, folder_id, title, note, tags, kind, domain) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
      delRel: db.prepare('DELETE FROM relationships WHERE id = ? AND workspace_id = ?'),
      upsertRel: db.prepare(`INSERT INTO relationships (id, workspace_id, source_id, target_id, kind, actor_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(workspace_id, source_id, target_id, kind) DO UPDATE SET id=excluded.id, actor_id=excluded.actor_id, metadata_json=excluded.metadata_json, created_at=excluded.created_at`),
      listRelAll: db.prepare('SELECT * FROM relationships WHERE workspace_id = ? ORDER BY created_at ASC, id ASC'),
      listRelByObj: db.prepare('SELECT * FROM relationships WHERE workspace_id = ? AND (source_id = ? OR target_id = ?) ORDER BY created_at ASC, id ASC'),
      getIdemp: db.prepare('SELECT result_json FROM idempotency_log WHERE workspace_id = ? AND idempotency_key = ?'),
      insIdemp: db.prepare('INSERT OR REPLACE INTO idempotency_log (workspace_id, idempotency_key, command_type, result_json, created_at) VALUES (?, ?, ?, ?, ?)'),
      insAudit: db.prepare('INSERT OR IGNORE INTO audit_log (id, workspace_id, actor_id, actor_kind, command_id, command_type, decision, reason_code, tainted, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
      listAuditAll: db.prepare('SELECT * FROM (SELECT * FROM audit_log ORDER BY seq DESC LIMIT ?) ORDER BY seq ASC'),
      listAuditWs: db.prepare('SELECT * FROM (SELECT * FROM audit_log WHERE workspace_id = ? ORDER BY seq DESC LIMIT ?) ORDER BY seq ASC'),
      getMeta: db.prepare('SELECT value FROM meta WHERE key = ?'),
      setMetaKey: db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
    };
  }

  async close(): Promise<void> { if (this.db) { this.db.close(); this.db = null; this.stmts = null; this.rowMeta.clear(); } }

  runInSavepoint<T>(name: string, fn: () => T): T {
    const { db } = this.reqDb();
    const safe = name.replace(/[^a-zA-Z0-9_]/g, '_');
    db.exec(`SAVEPOINT ${safe}`);
    try { const out = fn(); db.exec(`RELEASE SAVEPOINT ${safe}`); return out; }
    catch (err) { try { db.exec(`ROLLBACK TO SAVEPOINT ${safe}; RELEASE SAVEPOINT ${safe};`); } catch { /* ignore */ } this.rowMeta.clear(); throw err; }
  }

  getDiagnostics(): { journalMode: string; dbBytes: number; walBytes: number } {
    const jm = (this.reqDb().db.prepare('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode;
    const sz = (p: string) => { try { return statSync(p).size; } catch { return 0; } };
    return { journalMode: jm, dbBytes: this.dbPath === ':memory:' ? 0 : sz(this.dbPath), walBytes: this.dbPath === ':memory:' ? 0 : sz(`${this.dbPath}-wal`) };
  }

  checkpoint(): void { const { db } = this.reqDb(); if (this.dbPath !== ':memory:') db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); }
  async listWorkspaces(): Promise<Workspace[]> { return (this.reqDb().s.listWs.all() as Row[]).map(rowToWs); }
  async getWorkspace(id: string): Promise<Workspace | null> { const r = this.reqDb().s.getWs.get(id) as Row | undefined; return r ? rowToWs(r) : null; }

  async saveWorkspace(ws: Workspace): Promise<void> {
    const { s } = this.reqDb();
    const cur = s.getWs.get(ws.id) as { revision: number } | undefined;
    s.upsertWs.run(ws.id, ws.name, ws.isDemo ? 1 : 0, ws.camera.x, ws.camera.y, ws.camera.z, Math.max(cur?.revision ?? 0, ws.revision ?? 0), ws.createdAt, ws.updatedAt);
    const root = makeRootFolder(ws);
    s.insFolderIgnore.run(root.id, root.workspaceId, null, root.name, null, root.camera.x, root.camera.y, root.camera.z, JSON.stringify(root.workingState), root.revision, root.createdAt, root.updatedAt);
  }

  async deleteWorkspace(workspaceId: string): Promise<void> {
    const { db, s } = this.reqDb();
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const r of db.prepare('SELECT id, rtree_rowid FROM spatial_objects WHERE workspace_id = ?').all(workspaceId) as Array<{ id: string; rtree_rowid: number }>) {
        s.delRtree.run(r.rtree_rowid); s.delFtsByRowid.run(r.rtree_rowid); this.rowMeta.delete(r.id);
      }
      db.prepare('DELETE FROM idempotency_log WHERE workspace_id = ?').run(workspaceId);
      db.prepare('DELETE FROM meta WHERE key = ?').run(`activeFolderId:${workspaceId}`);
      db.prepare('DELETE FROM workspaces WHERE id = ?').run(workspaceId);
      db.exec('COMMIT');
    } catch (err) { try { db.exec('ROLLBACK'); } catch { /* ignore */ } this.rowMeta.clear(); throw err; }
  }

  async getActiveWorkspaceId(): Promise<string | null> { return (this.reqDb().s.getMeta.get('activeWorkspaceId') as { value: string } | undefined)?.value ?? null; }
  async setActiveWorkspaceId(workspaceId: string): Promise<void> { this.reqDb().s.setMetaKey.run('activeWorkspaceId', workspaceId); }

  async listFolders(workspaceId: string): Promise<SpatialFolder[]> {
    return (this.reqDb().s.listFolders.all(workspaceId) as Row[]).map(rowToFolder);
  }

  async getFolder(folderId: string): Promise<SpatialFolder | null> {
    const r = this.reqDb().s.getFolder.get(folderId) as Row | undefined;
    return r ? rowToFolder(r) : null;
  }

  async saveFolder(folder: SpatialFolder): Promise<void> {
    const { s } = this.reqDb();
    s.upsertFolder.run(
      folder.id, folder.workspaceId, folder.parentFolderId, folder.name, folder.description ?? null,
      folder.camera.x, folder.camera.y, folder.camera.z, JSON.stringify(folder.workingState),
      folder.revision, folder.createdAt, folder.updatedAt,
    );
  }

  async deleteFolder(workspaceId: string, folderId: string): Promise<{ deletedFolderIds: string[]; deletedObjectIds: string[] }> {
    const { db, s } = this.reqDb();
    const allFolders = await this.listFolders(workspaceId);
    if (!allFolders.some((f) => f.id === folderId)) return { deletedFolderIds: [], deletedObjectIds: [] };
    const subtree = collectSubtreeFolderIds(allFolders, folderId);
    const deletedFolderIds = [...subtree];
    const deletedObjectIds: string[] = [];

    db.exec('BEGIN IMMEDIATE');
    try {
      const wsRows = db.prepare('SELECT id, rtree_rowid, folder_id, kind, payload_json FROM spatial_objects WHERE workspace_id = ?').all(workspaceId) as Array<{
        id: string; rtree_rowid: number; folder_id: string; kind: string; payload_json: string;
      }>;
      for (const r of wsRows) {
        let isPortalToDeleted = false;
        if (r.kind === 'folder') {
          try {
            const parsed = JSON.parse(r.payload_json) as { targetFolderId?: string };
            if (parsed.targetFolderId && subtree.has(parsed.targetFolderId)) isPortalToDeleted = true;
          } catch { /* ignore malformed */ }
        }
        if (subtree.has(r.folder_id || rootFolderId(workspaceId)) || isPortalToDeleted) {
          s.delRtree.run(r.rtree_rowid);
          s.delFtsByRowid.run(r.rtree_rowid);
          s.delObj.run(r.id, workspaceId);
          this.rowMeta.delete(r.id);
          deletedObjectIds.push(r.id);
        }
      }
      db.prepare('DELETE FROM folders WHERE id = ? AND workspace_id = ?').run(folderId, workspaceId);
      const active = (s.getMeta.get(`activeFolderId:${workspaceId}`) as { value: string } | undefined)?.value;
      if (active && subtree.has(active)) s.setMetaKey.run(`activeFolderId:${workspaceId}`, rootFolderId(workspaceId));
      db.exec('COMMIT');
      return { deletedFolderIds, deletedObjectIds };
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      this.rowMeta.clear();
      throw err;
    }
  }

  async getActiveFolderId(workspaceId: string): Promise<string | null> {
    return (this.reqDb().s.getMeta.get(`activeFolderId:${workspaceId}`) as { value: string } | undefined)?.value ?? null;
  }

  async setActiveFolderId(workspaceId: string, folderId: string): Promise<void> {
    this.reqDb().s.setMetaKey.run(`activeFolderId:${workspaceId}`, folderId);
  }

  async listObjects(workspaceId: string, folderId?: string): Promise<SpatialObject[]> {
    const { s } = this.reqDb();
    const rows = (folderId ? s.listObjFolder.all(workspaceId, folderId) : s.listObjAll.all(workspaceId)) as Row[];
    return rows.map(rowToObj);
  }

  async getObject(objectId: string): Promise<SpatialObject | null> { const r = this.reqDb().s.getObj.get(objectId) as Row | undefined; return r ? rowToObj(r) : null; }

  async queryViewport(workspaceId: string, rect: WorldRect, folderId?: string): Promise<SpatialObject[]> {
    const { s } = this.reqDb();
    const rows = folderId
      ? (s.queryViewportFolder.all(rect.x, rect.x + rect.width, rect.y, rect.y + rect.height, workspaceId, folderId) as Row[])
      : (s.queryViewportAll.all(rect.x, rect.x + rect.width, rect.y, rect.y + rect.height, workspaceId) as Row[]);
    return rows.map(rowToObj);
  }

  async searchObjects(workspaceId: string, query: string, limit = 50, options?: RuntimeSearchOptions): Promise<RuntimeSearchHit[]> {
    const fts = sanitizeFtsQuery(query);
    if (!fts) return [];
    const { s } = this.reqDb();
    const scope: SearchScope = options?.scope ?? (options?.folderId ? 'current' : 'workspace');
    if (scope === 'current' && options?.folderId) {
      return (s.searchFtsFolder.all(workspaceId, options.folderId, fts, limit) as Array<{ object_id: string; folder_id: string; score: number }>).map((r) => ({
        objectId: r.object_id, folderId: r.folder_id || rootFolderId(workspaceId), score: Number(r.score),
      }));
    }
    if (scope === 'subtree' && options?.folderId) {
      const subtree = collectSubtreeFolderIds(await this.listFolders(workspaceId), options.folderId);
      // Apply scope before LIMIT. A busy sibling can occupy every global top result.
      const rows = this.reqDb().db.prepare(`SELECT object_id, folder_id,
        -bm25(objects_fts, 0.0, 0.0, 0.0, 3.0, 1.0, 2.0, 1.0, 1.0) AS score
        FROM objects_fts WHERE workspace_id = ? AND folder_id IN (SELECT value FROM json_each(?))
        AND objects_fts MATCH ? ORDER BY score DESC, object_id ASC LIMIT ?`)
        .all(workspaceId, JSON.stringify([...subtree]), fts, limit);
      return rows.map(r => ({ objectId: String(r.object_id), folderId: String(r.folder_id), score: Number(r.score) }));
    }
    return (s.searchFtsAll.all(workspaceId, fts, limit) as Array<{ object_id: string; folder_id: string; score: number }>).map((r) => ({
      objectId: r.object_id, folderId: r.folder_id || rootFolderId(workspaceId), score: Number(r.score),
    }));
  }

  private applyPatchInsideTx(s: PreparedStmts, patch: RuntimeObjectPatch, pendingMeta: Map<string, { rtreeId: number; textSig: string } | null>): RuntimePatchResult {
    const wsRow = s.getWs.get(patch.workspaceId) as { revision: number } | undefined;
    const curRev = wsRow ? wsRow.revision : 0;
    if (patch.expectedRevision !== undefined && patch.expectedRevision !== curRev) throw new RevisionConflictError(patch.workspaceId, patch.expectedRevision, curRev);
    const now = Date.now(); const nextRev = curRev + 1; let writtenCount = 1;
    if (!wsRow) {
      s.insWs.run(patch.workspaceId, DEFAULT_CAMERA.x, DEFAULT_CAMERA.y, DEFAULT_CAMERA.z, nextRev, now, now);
      const root = makeRootFolder({ id: patch.workspaceId, name: 'Library', camera: { ...DEFAULT_CAMERA }, revision: nextRev, createdAt: now, updatedAt: now });
      s.insFolderIgnore.run(root.id, root.workspaceId, null, root.name, null, root.camera.x, root.camera.y, root.camera.z, JSON.stringify(root.workingState), root.revision, root.createdAt, root.updatedAt);
    } else s.updWsRev.run(nextRev, now, patch.workspaceId);

    const defaultFolder = rootFolderId(patch.workspaceId);
    for (const id of patch.deleteIds) {
      const cached = pendingMeta.has(id) ? pendingMeta.get(id) : this.rowMeta.get(id);
      const rtreeId = cached ? cached.rtreeId : (s.findRtree.get(id) as { rtree_rowid: number } | undefined)?.rtree_rowid;
      if (rtreeId !== undefined) {
        s.delRtree.run(rtreeId); s.delFtsByRowid.run(rtreeId); s.delObj.run(id, patch.workspaceId);
        pendingMeta.set(id, null); writtenCount += 1; this.totalObjectRowsWritten += 1;
      }
    }
    for (const o of patch.upsert) {
      if (o.workspaceId !== patch.workspaceId) continue;
      const folderId = o.folderId || defaultFolder;
      const cached = pendingMeta.has(o.id) ? pendingMeta.get(o.id) : this.rowMeta.get(o.id);
      const rtreeId = cached ? cached.rtreeId : ((s.findRtree.get(o.id) as { rtree_rowid: number } | undefined)?.rtree_rowid ?? this.nextRtreeId++);
      const prevSig = cached ? cached.textSig : null;
      s.upsertObj.run(
        o.id, o.workspaceId, folderId, rtreeId, o.kind, o.title, o.subtitle ?? null, o.note, JSON.stringify(o.tags),
        o.bounds.x, o.bounds.y, o.bounds.width, o.bounds.height, o.naturalWidth, o.naturalHeight, o.zIndex,
        o.parentFrameId ?? null, o.visualState, o.executionState, o.assetId ?? null, o.posterAssetId ?? null,
        o.thumbAssetId ?? null, o.fixtureSrc ?? null, JSON.stringify(o.provenance), JSON.stringify(o.payload),
        o.revision, o.createdAt, o.updatedAt, o.deletedAt ?? null,
      );
      s.upsertRtree.run(rtreeId, o.bounds.x, o.bounds.x + o.bounds.width, o.bounds.y, o.bounds.y + o.bounds.height);
      const nextSig = ftsSig({ ...o, folderId });
      if (prevSig !== nextSig) {
        s.delFtsByRowid.run(rtreeId);
        if (o.deletedAt === undefined) s.insFtsWithRowid.run(rtreeId, o.id, o.workspaceId, folderId, o.title, o.note, o.tags.join(' '), o.kind, o.provenance.domain ?? '');
      }
      pendingMeta.set(o.id, { rtreeId, textSig: nextSig }); writtenCount += 1; this.totalObjectRowsWritten += 1;
    }
    if (patch.deleteRelationshipIds?.length) for (const relId of patch.deleteRelationshipIds) { s.delRel.run(relId, patch.workspaceId); writtenCount += 1; }
    if (patch.upsertRelationships?.length) {
      for (const rel of patch.upsertRelationships) {
        s.upsertRel.run(rel.id, rel.workspaceId, rel.sourceId, rel.targetId, rel.kind, rel.actorId, JSON.stringify(rel.metadata ?? {}), rel.createdAt);
        writtenCount += 1;
      }
    }
    if (patch.idempotency) s.insIdemp.run(patch.workspaceId, patch.idempotency.key, patch.idempotency.commandType, patch.idempotency.resultJson, now);
    if (patch.auditEntry) this.writeAudit(s, patch.auditEntry);
    return { revision: nextRev, writtenCount };
  }

  async commitPatch(patch: RuntimeObjectPatch): Promise<RuntimePatchResult> { return (await this.commitPatchBatch([patch]))[0]; }

  async commitPatchBatch(patches: readonly RuntimeObjectPatch[]): Promise<RuntimePatchResult[]> {
    if (!patches.length) return [];
    const { db, s } = this.reqDb();
    const pendingMeta = new Map<string, { rtreeId: number; textSig: string } | null>();
    const results: RuntimePatchResult[] = [];
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const patch of patches) results.push(this.applyPatchInsideTx(s, patch, pendingMeta));
      if (this.failBeforeCommit) { const err = this.failBeforeCommit; this.failBeforeCommit = null; throw err; }
      db.exec('COMMIT');
      for (const [id, meta] of pendingMeta) { if (meta) this.rowMeta.set(id, meta); else this.rowMeta.delete(id); }
      return results;
    } catch (err) { try { db.exec('ROLLBACK'); } catch { /* ignore */ } throw err; }
  }

  async listRelationships(workspaceId: string, objectId?: string): Promise<SpatialRelationship[]> {
    const { s } = this.reqDb();
    return ((objectId ? s.listRelByObj.all(workspaceId, objectId, objectId) : s.listRelAll.all(workspaceId)) as Row[]).map((r) => ({
      id: r.id as string, workspaceId: r.workspace_id as string, sourceId: r.source_id as string, targetId: r.target_id as string,
      kind: r.kind as RelationshipKind, actorId: r.actor_id as string, metadata: JSON.parse(r.metadata_json as string) as Record<string, unknown>, createdAt: r.created_at as number,
    }));
  }

  async getIdempotencyResult(workspaceId: string, idempotencyKey: string): Promise<string | null> {
    return (this.reqDb().s.getIdemp.get(workspaceId, idempotencyKey) as { result_json: string } | undefined)?.result_json ?? null;
  }

  resolveConfinedBlobPath(contentHash: string): string {
    if (!this.blobRoot) throw new Error('Blob directory is not configured for this SQLite store.');
    const clean = contentHash.replace(/^sha256-/, '').toLowerCase();
    if (!SHA256_HEX_RE.test(clean)) throw new Error(`Invalid SHA-256 content hash rejected: "${contentHash}".`);
    const target = resolve(this.blobRoot, clean.slice(0, 2), clean);
    const prefix = this.blobRoot.endsWith(sep) ? this.blobRoot : `${this.blobRoot}${sep}`;
    if (!target.startsWith(prefix)) throw new Error('Blob path escaped vault root directory.');
    return target;
  }

  async saveAsset(asset: AssetRecord): Promise<void> {
    const { db } = this.reqDb();
    const bytes = new Uint8Array(await asset.blob.arrayBuffer());
    const declared = asset.contentHash?.replace(/^sha256-/, '').toLowerCase() ?? '';
    if (asset.contentHash && !SHA256_HEX_RE.test(declared)) throw new Error(`Rejected malformed asset contentHash: "${asset.contentHash}".`);
    const finalHex = SHA256_HEX_RE.test(declared) ? declared : createHash('sha256').update(bytes).digest('hex');
    let blobRelPath: string | null = null, inlineBytes: Uint8Array | null = null;
    if (this.blobRoot) {
      const target = this.resolveConfinedBlobPath(finalHex);
      mkdirSync(dirname(target), { recursive: true });
      const tmp = join(dirname(target), `.tmp-${randomUUID()}`);
      writeFileSync(tmp, bytes); renameSync(tmp, target);
      blobRelPath = `${finalHex.slice(0, 2)}/${finalHex}`;
    } else inlineBytes = bytes;
    db.prepare(`INSERT INTO assets (id, content_hash, mime_type, byte_size, width, height, blob_rel_path, inline_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET content_hash=excluded.content_hash, mime_type=excluded.mime_type, byte_size=excluded.byte_size, width=excluded.width, height=excluded.height, blob_rel_path=excluded.blob_rel_path, inline_bytes=excluded.inline_bytes`).run(
      asset.id, `sha256-${finalHex}`, asset.mimeType || 'application/octet-stream', bytes.byteLength, asset.width, asset.height, blobRelPath, inlineBytes, asset.createdAt,
    );
  }

  async getAsset(assetId: string): Promise<AssetRecord | null> {
    const row = this.reqDb().db.prepare('SELECT * FROM assets WHERE id = ?').get(assetId) as Row | undefined;
    if (!row) return null;
    const bytes = row.blob_rel_path && this.blobRoot
      ? new Uint8Array(readFileSync(this.resolveConfinedBlobPath(row.content_hash as string)))
      : row.inline_bytes ? new Uint8Array(row.inline_bytes as Uint8Array) : new Uint8Array(0);
    return {
      id: row.id as string, blob: new Blob([bytes as BlobPart], { type: row.mime_type as string }), mimeType: row.mime_type as string,
      byteSize: row.byte_size as number, contentHash: row.content_hash as string, width: row.width as number, height: row.height as number, createdAt: row.created_at as number,
    };
  }

  async deleteAsset(assetId: string): Promise<void> {
    const { db } = this.reqDb();
    const row = db.prepare('SELECT content_hash, blob_rel_path FROM assets WHERE id = ?').get(assetId) as { content_hash: string; blob_rel_path: string | null } | undefined;
    db.prepare('DELETE FROM assets WHERE id = ?').run(assetId);
    if (row?.blob_rel_path && this.blobRoot) {
      if (Number((db.prepare('SELECT COUNT(*) AS c FROM assets WHERE content_hash = ?').get(row.content_hash) as { c: number }).c) === 0) {
        try { rmSync(this.resolveConfinedBlobPath(row.content_hash), { force: true }); } catch { /* ignore */ }
      }
    }
  }

  async garbageCollectAssets(protectedAssetIds?: ReadonlySet<string>): Promise<{ removedCount: number }> {
    const { db } = this.reqDb();
    const live = new Set<string>(protectedAssetIds ?? []);
    for (const r of db.prepare('SELECT asset_id, poster_asset_id, thumb_asset_id FROM spatial_objects').all() as Array<{ asset_id: string | null; poster_asset_id: string | null; thumb_asset_id: string | null }>) {
      if (r.asset_id) live.add(r.asset_id); if (r.poster_asset_id) live.add(r.poster_asset_id); if (r.thumb_asset_id) live.add(r.thumb_asset_id);
    }
    let removedCount = 0;
    for (const a of db.prepare('SELECT id FROM assets').all() as Array<{ id: string }>) {
      if (!live.has(a.id)) { await this.deleteAsset(a.id); removedCount += 1; }
    }
    return { removedCount };
  }

  async getCapabilityPayload<TPayload = unknown>(payloadId: string): Promise<CapabilityPayloadRecord<TPayload> | null> {
    const r = this.reqDb().db.prepare('SELECT * FROM capability_payloads WHERE id = ?').get(payloadId) as Row | undefined;
    return r ? {
      id: r.id as string, itemId: r.item_id as string, workspaceId: r.workspace_id as string,
      capabilityType: r.capability_type as CapabilityPayloadRecord['capabilityType'],
      schemaVersion: r.schema_version as number, data: JSON.parse(r.data_json as string) as TPayload,
      createdAt: r.created_at as number, updatedAt: r.updated_at as number,
    } : null;
  }

  async putCapabilityPayload<TPayload = unknown>(rec: CapabilityPayloadRecord<TPayload>): Promise<void> {
    this.reqDb().db.prepare(`INSERT INTO capability_payloads (id, item_id, workspace_id, capability_type, schema_version, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET schema_version=excluded.schema_version, data_json=excluded.data_json, updated_at=excluded.updated_at`).run(
      rec.id, rec.itemId, rec.workspaceId, rec.capabilityType, rec.schemaVersion, JSON.stringify(rec.data), rec.createdAt, rec.updatedAt,
    );
  }

  async deleteCapabilityPayload(payloadId: string): Promise<void> { this.reqDb().db.prepare('DELETE FROM capability_payloads WHERE id = ?').run(payloadId); }

  private writeAudit(s: PreparedStmts, e: AuditEntry): void {
    s.insAudit.run(e.id, e.workspaceId, e.actorId, e.actorKind, e.commandId, e.commandType, e.decision, e.reasonCode ?? null, e.tainted ? 1 : 0, JSON.stringify(e.details), e.createdAt);
  }

  async appendAuditEntry(entry: AuditEntry): Promise<void> { this.writeAudit(this.reqDb().s, entry); }

  async listAuditEntries(workspaceId?: string, limit = 100): Promise<AuditEntry[]> {
    const { s } = this.reqDb();
    return ((workspaceId ? s.listAuditWs.all(workspaceId, limit) : s.listAuditAll.all(limit)) as Row[]).map((r) => ({
      id: r.id as string, workspaceId: r.workspace_id as string, actorId: r.actor_id as string, actorKind: r.actor_kind as AuditEntry['actorKind'],
      commandId: r.command_id as string, commandType: r.command_type as string, decision: r.decision as AuditEntry['decision'],
      reasonCode: ((r.reason_code as string | null) ?? undefined) as AuditEntry['reasonCode'], tainted: r.tainted === 1,
      details: JSON.parse(r.details_json as string) as Record<string, unknown>, createdAt: r.created_at as number,
    }));
  }

  async checkIntegrity(): Promise<StorageIntegrityReport> {
    const { db } = this.reqDb();
    const res = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    const fk = db.prepare('PRAGMA foreign_key_check').all();
    return { ok: res.integrity_check === 'ok' && fk.length === 0, backend: 'sqlite-wal', details: `integrity_check=${res.integrity_check}, fk_violations=${fk.length}` };
  }
}
