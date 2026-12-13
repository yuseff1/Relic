import type { CameraState, ReferenceItem, SpatialFolder, Workspace } from '../types/relic';
import { DEFAULT_CAMERA, findOpenPlacement } from '../core/camera';
import { cloneReferences } from '../core/history';
import { relicStorage } from '../core/storage';
import type { RelicRuntime } from '../runtime/engine';
import {
  HUMAN_UI_ACTOR,
  referenceItemToSpatialObject,
  rootFolderId,
  spatialObjectToReferenceItem,
  type SpatialObject,
} from '../runtime/types';

export const DEMO_WORKSPACE_ID = 'demo-studio-fixtures';

export const makeDemoWorkspace = (): Workspace => ({
  id: DEMO_WORKSPACE_ID,
  name: 'Demo Studio',
  isDemo: true,
  camera: { x: 40, y: 10, z: 0.72 },
  revision: 0,
  createdAt: 1735689600000,
  updatedAt: 1735689600000,
});

export const makeId = (prefix: string) =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? `${prefix}-${crypto.randomUUID().slice(0, 8)}`
    : `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export async function bootstrapDemoRuntime(
  existingRuntime: RelicRuntime | null,
  cachedFixtures: ReferenceItem[] | null,
  demoWorkspace: Workspace,
): Promise<{ runtime: RelicRuntime; fixtures: ReferenceItem[]; folders: SpatialFolder[]; rootId: string }> {
  const [{ loadDemoFixtures }, { MemoryRuntimeStorage }, { RelicRuntime: RuntimeCtor }] = await Promise.all([
    import('../fixtures/demoStudio'),
    import('../runtime/storagePort'),
    import('../runtime/engine'),
  ]);
  const fixtures = cachedFixtures ?? (await loadDemoFixtures());
  const runtime = existingRuntime ?? new RuntimeCtor({ storage: new MemoryRuntimeStorage(), isolationMode: 'browser-preview' });
  await runtime.init();
  await runtime.dispatch({ type: 'workspace.create', actor: HUMAN_UI_ACTOR, workspace: demoWorkspace, provenance: { source: 'ui' } });
  const rootId = rootFolderId(DEMO_WORKSPACE_ID);
  await runtime.dispatch({
    type: 'object.replaceAll',
    workspaceId: DEMO_WORKSPACE_ID,
    folderId: rootId,
    actor: HUMAN_UI_ACTOR,
    objects: fixtures.map((f) => referenceItemToSpatialObject(f)),
    recordHistory: false,
    provenance: { source: 'ui' },
  });
  runtime.clearWorkspaceHistory(DEMO_WORKSPACE_ID);
  const folders = await runtime.storage.listFolders(DEMO_WORKSPACE_ID);
  return { runtime, fixtures: cloneReferences(fixtures), folders, rootId };
}

export async function loadPersistentWorkspaceState(rt: RelicRuntime, workspaceId: string, fallbackCamera?: CameraState) {
  const wsFolders = await rt.storage.listFolders(workspaceId);
  const savedFolderId = await rt.storage.getActiveFolderId(workspaceId);
  const targetFolder = (savedFolderId && wsFolders.find((f) => f.id === savedFolderId)) || wsFolders.find((f) => f.parentFolderId === null) || wsFolders[0];
  const targetFolderId = targetFolder?.id ?? rootFolderId(workspaceId);
  const q = await rt.queryObjects(HUMAN_UI_ACTOR, workspaceId, { folderId: targetFolderId });
  const items = q.ok ? q.data.objects.map(spatialObjectToReferenceItem) : [];
  const camera = targetFolder?.camera ?? fallbackCamera ?? { ...DEFAULT_CAMERA };
  return { folders: wsFolders, activeFolderId: targetFolderId, items, camera };
}

export async function enterFolderSession(params: {
  rt: RelicRuntime;
  workspaceId: string;
  targetFolderId: string;
  leavingFolderId: string;
  leavingCamera: CameraState;
  selectedIds: string[];
  inspectedId: string | null;
}) {
  const res = await params.rt.dispatch<{ folder: SpatialFolder; path: SpatialFolder[]; objects: SpatialObject[] }>({
    type: 'folder.enter',
    workspaceId: params.workspaceId,
    folderId: params.targetFolderId,
    actor: HUMAN_UI_ACTOR,
    provenance: { source: 'ui' },
    saveLeavingState:
      params.leavingFolderId && params.leavingFolderId !== params.targetFolderId
        ? { folderId: params.leavingFolderId, camera: { ...params.leavingCamera }, workingState: { selectedIds: params.selectedIds, inspectedId: params.inspectedId } }
        : undefined,
  });
  if (!res.ok) return res;
  const folders = await params.rt.storage.listFolders(params.workspaceId);
  const items = res.data.objects.map(spatialObjectToReferenceItem);
  return { ok: true as const, folder: res.data.folder, folders, items };
}

export async function createFolderSession(params: {
  rt: RelicRuntime;
  workspaceId: string;
  parentFolderId: string;
  existingItems: readonly ReferenceItem[];
  name: string;
  description?: string;
  anchor: { x: number; y: number };
}) {
  const width = 280;
  const height = 188;
  const pos = findOpenPlacement(params.existingItems, width, height, params.anchor.x, params.anchor.y);
  const res = await params.rt.dispatch<{ folder: SpatialFolder; portalObject?: SpatialObject }>({
    type: 'folder.create',
    workspaceId: params.workspaceId,
    parentFolderId: params.parentFolderId,
    name: params.name,
    description: params.description,
    createPortal: true,
    portalBounds: { x: pos.x, y: pos.y, width, height },
    actor: HUMAN_UI_ACTOR,
    provenance: { source: 'ui' },
  });
  if (!res.ok) return res;
  const [folders, q] = await Promise.all([
    params.rt.storage.listFolders(params.workspaceId),
    params.rt.queryObjects(HUMAN_UI_ACTOR, params.workspaceId, { folderId: params.parentFolderId }),
  ]);
  const items = q.ok ? q.data.objects.map(spatialObjectToReferenceItem) : null;
  return { ok: true as const, folders, items, portalObjectId: res.data.portalObject?.id };
}

export async function downloadLibraryBackup(): Promise<number> {
  const { blob, referenceCount } = await relicStorage.exportLibraryBlob();
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), {
    href: url,
    download: `relic-library-${new Date().toISOString().slice(0, 10)}.ndjson`,
  });
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return referenceCount;
}

export async function deleteFolderPortalsSession(
  rt: RelicRuntime,
  workspaceId: string,
  activeFolderId: string,
  portals: readonly ReferenceItem[],
) {
  for (const p of portals) {
    if (p.folderPortal?.targetFolderId) {
      await rt.dispatch({
        type: 'folder.delete',
        workspaceId,
        folderId: p.folderPortal.targetFolderId,
        actor: HUMAN_UI_ACTOR,
        provenance: { source: 'ui' },
      });
    }
  }
  const [folders, q] = await Promise.all([
    rt.storage.listFolders(workspaceId),
    rt.queryObjects(HUMAN_UI_ACTOR, workspaceId, { folderId: activeFolderId }),
  ]);
  return { folders, items: q.ok ? q.data.objects.map(spatialObjectToReferenceItem) : null };
}

export function buildDuplicateItems(allItems: readonly ReferenceItem[], selectedIds: readonly string[], startZ: number): ReferenceItem[] {
  const sel = allItems.filter((it) => selectedIds.includes(it.id) && it.kind !== 'folder');
  const now = Date.now();
  let z = startZ;
  return sel.map((it) => ({ ...cloneReferences([it])[0], id: makeId('ref'), x: it.x + 32, y: it.y + 32, zIndex: z++, createdAt: now, updatedAt: now }));
}

export async function createWorkspaceSession(rt: RelicRuntime, name: string): Promise<Workspace | null> {
  const now = Date.now();
  const ws: Workspace = { id: makeId('ws'), name, camera: { ...DEFAULT_CAMERA }, revision: 0, createdAt: now, updatedAt: now };
  const res = await rt.dispatch({ type: 'workspace.create', actor: HUMAN_UI_ACTOR, workspace: ws, provenance: { source: 'ui' } });
  return res.ok ? ws : null;
}


