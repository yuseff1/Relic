import { decodeNdjsonAssetRecord, type LibraryExportPayload, type NdjsonBackupRecord } from '../core/storage';
import type { RuntimeStoragePort } from './storagePort';
import {
  referenceItemToSpatialObject,
  validateSpatialBounds,
  type AssetRecord,
  type CapabilityPayloadRecord,
  type ReferenceItem,
  type SpatialFolder,
  type SpatialObject,
  type Workspace,
} from './types';

export interface MigrationValidationResult {
  valid: boolean;
  sourceVersion: 1 | 2;
  errors: string[];
  workspaces: Workspace[];
  folders: SpatialFolder[];
  objects: SpatialObject[];
  assets: AssetRecord[];
  capabilityPayloads: CapabilityPayloadRecord[];
}

export interface MigrationExecutionReport {
  ok: boolean;
  sourceVersion: 1 | 2;
  workspaceCount: number;
  folderCount: number;
  objectCount: number;
  assetCount: number;
  rolledBack: boolean;
  error?: string;
}

/** Pure pre-validation of legacy v1 JSON snapshots or v2 NDJSON streams (with optional Spatial Folders) before writing (FINV-015). */
export function validateLegacyBackup(input: LibraryExportPayload | string): MigrationValidationResult {
  const errors: string[] = [];
  const workspaces: Workspace[] = [];
  const folders: SpatialFolder[] = [];
  const rawRefs: ReferenceItem[] = [];
  const assets: AssetRecord[] = [];
  const capabilityPayloads: CapabilityPayloadRecord[] = [];
  let sourceVersion: 1 | 2 = 2;

  if (typeof input === 'string') {
    const lines = input.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return { valid: false, sourceVersion: 2, errors: ['Backup stream is empty.'], workspaces, folders, objects: [], assets, capabilityPayloads };
    let sawHeader = false;
    let manifestRequired = false;
    let manifest: Extract<NdjsonBackupRecord, { type: 'manifest' }> | null = null;
    lines.forEach((line, i) => {
      if (manifest) { errors.push(`Unexpected trailing record after manifest on line ${i + 1}.`); return; }
      let parsed: NdjsonBackupRecord;
      try { parsed = JSON.parse(line) as NdjsonBackupRecord; } catch { errors.push(`Corrupt JSON on line ${i + 1}.`); return; }
      if (parsed.type === 'header') {
        sawHeader = true;
        manifestRequired = Boolean(parsed.manifestRequired);
        if (parsed.schemaVersion !== 2) errors.push(`Unsupported NDJSON schemaVersion ${String(parsed.schemaVersion)}.`);
      } else if (parsed.type === 'manifest') {
        if (parsed.schemaVersion !== 2) errors.push(`Unsupported manifest schemaVersion on line ${i + 1}.`);
        else manifest = parsed;
      } else if (parsed.type === 'workspace') {
        if (!parsed.workspace?.id) errors.push(`Workspace missing id on line ${i + 1}.`);
        else if (!parsed.workspace.isDemo) workspaces.push(parsed.workspace);
      } else if (parsed.type === 'folder') {
        if (!parsed.folder?.id || !parsed.folder?.workspaceId) errors.push(`Folder missing id or workspaceId on line ${i + 1}.`);
        else folders.push(parsed.folder);
      } else if (parsed.type === 'reference') {
        if (!parsed.reference?.id || !parsed.reference?.workspaceId) errors.push(`Reference missing id or workspaceId on line ${i + 1}.`);
        else rawRefs.push(parsed.reference);
      } else if (parsed.type === 'asset') {
        try { assets.push(decodeNdjsonAssetRecord(parsed)); } catch { errors.push(`Corrupt asset encoding on line ${i + 1}.`); }
      } else if (parsed.type === 'capability-payload') {
        capabilityPayloads.push(parsed.record);
      } else {
        errors.push(`Unknown backup record type on line ${i + 1}.`);
      }
    });
    if (!sawHeader) errors.push('NDJSON backup is missing schema v2 header record.');
    if (manifestRequired && !manifest) errors.push('NDJSON backup is truncated: missing required trailing manifest record.');
    if (manifest) {
      const m = manifest as Extract<NdjsonBackupRecord, { type: 'manifest' }>;
      if (
        m.workspaceCount !== workspaces.length
        || m.folderCount !== folders.length
        || m.referenceCount !== rawRefs.length
        || m.capabilityPayloadCount !== capabilityPayloads.length
        || m.assetCount !== assets.length
      ) {
        errors.push('NDJSON backup manifest counts do not match parsed records.');
      }
    }
  } else {
    sourceVersion = 1;
    if (!input || input.schemaVersion !== 1 || !Array.isArray(input.workspaces) || !Array.isArray(input.references)) {
      errors.push('Legacy v1 snapshot failed structural validation.');
    } else {
      for (const ws of input.workspaces) { if (!ws.id) errors.push('Workspace missing id.'); else if (!ws.isDemo) workspaces.push(ws); }
      for (const ref of input.references) { if (!ref.id || !ref.workspaceId) errors.push(`Reference "${ref.id}" missing required fields.`); else rawRefs.push(ref); }
    }
  }

  const wsIds = new Set(workspaces.map((w) => w.id));
  const validFolders = folders.filter((f) => {
    if (!wsIds.has(f.workspaceId)) { errors.push(`Orphan folder "${f.id}" points to missing workspace "${f.workspaceId}".`); return false; }
    return true;
  });
  const objects: SpatialObject[] = [];
  for (const ref of rawRefs) {
    if (!wsIds.has(ref.workspaceId)) { errors.push(`Orphan reference "${ref.id}" points to missing workspace "${ref.workspaceId}".`); continue; }
    const obj = referenceItemToSpatialObject(ref);
    const boundsErr = validateSpatialBounds(obj.bounds);
    if (boundsErr) { errors.push(`Reference "${ref.id}": ${boundsErr}`); continue; }
    objects.push(obj);
  }
  return { valid: errors.length === 0, sourceVersion, errors, workspaces, folders: validFolders, objects, assets, capabilityPayloads };
}

/** Validated, reversible migration into a RuntimeStoragePort (including Spatial Folders) with post-check parity and rollback (FINV-015). */
export async function migrateBackupIntoStorage(
  storage: RuntimeStoragePort,
  input: LibraryExportPayload | string,
  options?: { interruptAfterWorkspace?: boolean },
): Promise<MigrationExecutionReport> {
  const v = validateLegacyBackup(input);
  if (!v.valid) {
    return { ok: false, sourceVersion: v.sourceVersion, workspaceCount: 0, folderCount: 0, objectCount: 0, assetCount: 0, rolledBack: true, error: v.errors.join(' ') };
  }

  const priorWs = await storage.listWorkspaces();
  const priorObjs = new Map<string, SpatialObject[]>();
  const priorFolders = new Map<string, SpatialFolder[]>();
  for (const ws of priorWs) {
    priorObjs.set(ws.id, await storage.listObjects(ws.id));
    priorFolders.set(ws.id, await storage.listFolders(ws.id));
  }
  const priorIds = new Set(priorWs.map((w) => w.id));

  const rollback = async () => {
    for (const ws of await storage.listWorkspaces()) { if (!priorIds.has(ws.id)) await storage.deleteWorkspace(ws.id); }
    for (const ws of priorWs) {
      await storage.saveWorkspace(ws);
      for (const f of priorFolders.get(ws.id) ?? []) await storage.saveFolder(f);
      const cur = await storage.listObjects(ws.id);
      const prev = priorObjs.get(ws.id) ?? [];
      const keep = new Set(prev.map((o) => o.id));
      const deleteIds = cur.filter((o) => !keep.has(o.id)).map((o) => o.id);
      if (deleteIds.length || prev.length) await storage.commitPatch({ workspaceId: ws.id, upsert: prev, deleteIds });
    }
  };

  try {
    for (const asset of v.assets) await storage.saveAsset(asset);
    let savedFolders = 0;
    for (const ws of v.workspaces) {
      await storage.saveWorkspace(ws);
      if (options?.interruptAfterWorkspace) throw new Error('Simulated mid-migration interruption after workspace write.');
      const wsFolders = v.folders.filter((f) => f.workspaceId === ws.id);
      // Save parents before children so foreign key parent_folder_id always succeeds.
      const savedIds = new Set((await storage.listFolders(ws.id)).map((f) => f.id));
      const pending = [...wsFolders];
      let guard = pending.length * pending.length + 1;
      while (pending.length && guard-- > 0) {
        const next = pending.shift()!;
        if (!next.parentFolderId || savedIds.has(next.parentFolderId)) {
          await storage.saveFolder(next);
          savedIds.add(next.id);
          savedFolders += 1;
        } else {
          pending.push(next);
        }
      }
      const wsObjects = v.objects.filter((o) => o.workspaceId === ws.id);
      if (wsObjects.length) await storage.commitPatch({ workspaceId: ws.id, upsert: wsObjects, deleteIds: [] });
    }
    for (const payload of v.capabilityPayloads) await storage.putCapabilityPayload(payload);

    let persisted = 0;
    for (const ws of v.workspaces) {
      const loadedIds = new Set((await storage.listObjects(ws.id)).map((o) => o.id));
      for (const exp of v.objects.filter((o) => o.workspaceId === ws.id)) {
        if (!loadedIds.has(exp.id)) throw new Error(`Post-migration parity check failed: missing object "${exp.id}".`);
        persisted += 1;
      }
    }
    const integrity = await storage.checkIntegrity();
    if (!integrity.ok) throw new Error(`Post-migration storage integrity check failed: ${integrity.details}`);
    return { ok: true, sourceVersion: v.sourceVersion, workspaceCount: v.workspaces.length, folderCount: savedFolders, objectCount: persisted, assetCount: v.assets.length, rolledBack: false };
  } catch (err) {
    await rollback();
    return {
      ok: false, sourceVersion: v.sourceVersion, workspaceCount: 0, folderCount: 0, objectCount: 0, assetCount: 0, rolledBack: true,
      error: err instanceof Error ? err.message : 'Migration failed and rolled back cleanly.',
    };
  }
}
