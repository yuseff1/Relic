import type { CameraState, ReferenceItem, SpatialFolder, Workspace } from '../types/relic';
import { DEFAULT_CAMERA, findOpenPlacement } from '../core/camera';
import { cloneReferences } from '../core/history';
import { RelicRuntime } from '../runtime/engine';
import {
  HUMAN_UI_ACTOR,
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

export async function groupItemsIntoFolderSession(params: {
  rt: RelicRuntime;
  workspaceId: string;
  parentFolderId: string;
  existingItems: readonly ReferenceItem[];
  targetIds: readonly string[];
  name: string;
}) {
  const targetSet = new Set(params.targetIds);
  const targets = params.existingItems.filter((it) => targetSet.has(it.id) && it.kind !== 'folder');
  if (targets.length < 2) return { ok: false as const, error: { message: 'Select at least two references to group.' } };

  let cx = 0;
  let cy = 0;
  for (const it of targets) {
    cx += it.x + it.width / 2;
    cy += it.y + it.height / 2;
  }
  cx /= targets.length;
  cy /= targets.length;

  const remaining = params.existingItems.filter((it) => !targetSet.has(it.id));
  const width = 280;
  const height = 188;
  const pos = findOpenPlacement(remaining, width, height, cx, cy);

  const created = await params.rt.dispatch<{ folder: SpatialFolder; portalObject?: SpatialObject }>({
    type: 'folder.create',
    workspaceId: params.workspaceId,
    parentFolderId: params.parentFolderId,
    name: params.name,
    createPortal: true,
    portalBounds: { x: pos.x, y: pos.y, width, height },
    actor: HUMAN_UI_ACTOR,
    provenance: { source: 'ui' },
  });
  if (!created.ok) return created;

  const targetFolderId = created.data.folder.id;
  for (const it of targets) {
    await params.rt.dispatch({
      type: 'object.update',
      workspaceId: params.workspaceId,
      folderId: params.parentFolderId,
      objectId: it.id,
      patch: {
        folderId: targetFolderId,
        bounds: { x: Math.round(it.x - cx), y: Math.round(it.y - cy), width: it.width, height: it.height },
      },
      recordHistory: false,
      label: `Move into ${params.name}`,
      actor: HUMAN_UI_ACTOR,
      provenance: { source: 'ui' },
    });
  }

  const [folders, q] = await Promise.all([
    params.rt.storage.listFolders(params.workspaceId),
    params.rt.queryObjects(HUMAN_UI_ACTOR, params.workspaceId, { folderId: params.parentFolderId }),
  ]);
  const items = q.ok ? q.data.objects.map(spatialObjectToReferenceItem) : null;
  return {
    ok: true as const,
    folders,
    items,
    folderId: targetFolderId,
    portalObjectId: created.data.portalObject?.id,
    movedCount: targets.length,
  };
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

export const nextZIndex = (list: readonly ReferenceItem[]) =>
  list.reduce((max, item) => Math.max(max, item.zIndex), 0) + 1;

export async function moveSession(
  moves: Map<string, { x: number; y: number }>,
  itemsRef: React.MutableRefObject<ReferenceItem[]>,
  activeWorkspaceRef: React.MutableRefObject<Workspace>,
  activeFolderIdRef: React.MutableRefObject<string>,
  getRt: (id: string) => RelicRuntime,
  setItems: (items: ReferenceItem[]) => void,
  demoItemsRef: React.MutableRefObject<ReferenceItem[] | null>,
  syncHist: (id: string) => void,
  showToast: (message: string, opts: { tone: 'error'; persist: true }) => void,
) {
  const wsId = activeWorkspaceRef.current.id, fid = activeFolderIdRef.current;
  let z = nextZIndex(itemsRef.current);
  const patch = new Map<string, { x: number; y: number; zIndex: number }>();
  for (const item of itemsRef.current) {
    const pos = moves.get(item.id);
    if (pos) patch.set(item.id, { ...pos, zIndex: z++ });
  }
  if (!patch.size) return false;
  // The runtime serializes patches per workspace. A rapid second drag must
  // never replace the whole folder with a snapshot from before the first.
  const res = await getRt(wsId).dispatch({
    type: 'object.move', workspaceId: wsId, folderId: fid, actor: HUMAN_UI_ACTOR,
    moves: Array.from(patch, ([id, pos]) => ({ id, ...pos })),
    label: 'Move reference', provenance: { source: 'ui' },
  });
  if (!res.ok) {
    showToast(`Could not save move: ${res.error.message}`, { tone: 'error', persist: true });
    return false;
  }
  if (wsId !== activeWorkspaceRef.current.id || fid !== activeFolderIdRef.current) return true;
  const updatedAt = Date.now();
  const next = itemsRef.current.map(item => {
    const pos = patch.get(item.id);
    return pos ? { ...item, ...pos, updatedAt } : item;
  });
  itemsRef.current = next;
  setItems(next);
  if (wsId === DEMO_WORKSPACE_ID && fid === rootFolderId(wsId)) demoItemsRef.current = cloneReferences(next);
  syncHist(wsId);
  return true;
}
