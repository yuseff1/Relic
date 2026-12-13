# Relic Foundation · Migration, Rollback & License Remediation

## 1. Schema Evolution Path (v1 → v2 → v3)

| Version | Format / Storage | Key Additions | Compatibility |
| --- | --- | --- | --- |
| **v1** | IndexedDB `relic-library-v1` (v1) + JSON snapshot export | Workspaces, `ReferenceItem` (flat), inline data-URL assets | Read-supported via `importLibraryStream` and `migrateLegacyPayload`. |
| **v2** | IndexedDB `relic-library-v1` (v2) + streaming NDJSON v2 | Monotonic `workspace.revision`, `capability_payloads`, SHA-256 content hashes, patch commits | Fully preserved in browser preview; zero destructive schema change. |
| **v3 (Foundation Runtime)** | SQLite WAL (`spatial_objects`, `spatial_rtree`, `objects_fts`, `relationships`, `assets`, `idempotency_log`, `audit_log`, `schema_migrations`) + NDJSON v3 superset | `SpatialObject` envelope + discriminated typed `payload`, orthogonal `visualState` & `executionState`, typed `relationships`, idempotency ledger, audit log | Backward-compatible with all v1 JSON and v2 NDJSON backups; existing IndexedDB v2 data loads transparently through `IndexedDbRuntimeBridge`. |

## 2. Safe Migration Procedure (Validated, Transactional, Reversible)

Every migration (`migrateIntoStorage` in `src/runtime/migration.ts`) follows four mandatory phases:

1. **Pre-Validation (Zero Writes)**:
   - Parse and validate schema version, workspace IDs, item geometry (`width > 0`, `height > 0`, finite coordinates), asset hashes (`64-hex` or computed SHA-256), and referential integrity (every item belongs to a valid workspace).
   - Reject invalid or corrupted inputs *before* opening a write transaction.
2. **Pre-Migration Checkpoint / Snapshot**:
   - On SQLite, capture a clean WAL checkpoint and pre-migration snapshot/savepoint (`SAVEPOINT relic_migration`) so any mid-flight error or interruption reverts the entire database atomically.
3. **Atomic Transactional Apply**:
   - Upgrade legacy `ReferenceItem` records losslessly into `SpatialObject` envelopes via `referenceItemToSpatialObject()`, populate `spatial_rtree` and `objects_fts`, import content-addressed assets, and record the version in `schema_migrations`.
4. **Post-Migration Parity Check**:
   - Verify exact workspace count, object count, asset count, SHA-256 byte equality, and `PRAGMA integrity_check === 'ok'`.
   - If any post-check fails, issue `ROLLBACK TO SAVEPOINT relic_migration` and surface a structured recovery error.

## 3. Rollback Plan

- **Browser Preview**: Because `IndexedDbRuntimeBridge` reads and writes the existing IndexedDB v2 object stores (`workspaces`, `references`, `assets`, `capability_payloads`) without destructive schema alteration, reverting to an earlier build continues reading the exact same IndexedDB library seamlessly.
- **SQLite Vault**: Before executing a future v3→v4 migration on desktop, `DatabaseSync.backup()` (or Rust `rusqlite::backup`) writes a point-in-time `.bak.sqlite` copy; rolling back is a single atomic file swap + WAL cleanup.

## 4. Third-Party License Remediation Plan (Pre-Commercial Distribution)

Per the dependency audit in `RESEARCH.md` and `THIRD_PARTY_NOTICES.md`, two vendored UI components currently carry restrictive licenses:
1. `src/components/ui/model-picker.tsx` — Rare UI (MIT + **Commons Clause**).
2. `src/components/ui/gooey-input.tsx` — Aceternity UI License.

**Remediation Plan (Deferred to Post-Foundation UI Pass to Respect Strict Zero-Redesign Mandate)**:
- Before any commercial or public distribution of Relic, implement clean-room MIT-licensed replacements for `ModelPicker` and `GooeyInput` inside `src/components/ui/` preserving exact visual appearance, continuous radii, keyboard navigation, and Liquid Glass compatibility, then remove the two restrictive license notices from `THIRD_PARTY_NOTICES.md`.
