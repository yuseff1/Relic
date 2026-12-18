import type {
  CadLightingPreset,
  CadMaterialKind,
  CadPresetId,
  CanvasComment,
  CanvasCommentSurface3D,
  CanvasConnection,
  ReferenceItem,
} from '../types/relic';
import type { CanvasEngine } from '../canvas/CanvasEngine';
import type { LibrarySession } from './useLibrarySession';
import type { McpCanvasBatchEvent } from '../server/mcpServer';
import {
  buildSelectionConnections,
  pruneOrphanConnections,
  removeConnectionsForIds,
  reverseConnection,
  toggleConnectionStyle,
  updateConnectionLabel,
  upsertConnection,
} from '../core/connections';
import {
  createCritiquePin,
  deleteCritiquePin,
  pruneOrphanComments,
  reopenCritiquePin,
  resolveCritiquePin,
  switchArtifactVersion,
  upsertCritiquePin,
} from '../core/critique';
import {
  CAD_PRESET_LIST,
  createCadPresetSpec,
  seedCadFromReferences,
  switchCadVersion,
  updateCadParamValues,
  updateCadPartMaterial,
} from '../core/cad';
import { relicStorage } from '../core/storage';

const makeLocalId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export function computeLinkedConnections(
  existing: readonly CanvasConnection[],
  selected: readonly ReferenceItem[],
  workspaceId: string,
  folderId: string,
): { next: CanvasConnection[]; addedCount: number } {
  const created = buildSelectionConnections(selected, workspaceId, folderId, makeLocalId);
  if (created.length === 0) return { next: [...existing], addedCount: 0 };
  let next = [...existing];
  for (const edge of created) {
    next = upsertConnection(next, edge);
  }
  return { next, addedCount: created.length };
}

export function computeUnlinkedConnections(
  existing: readonly CanvasConnection[],
  selectedIds: readonly string[],
): { next: CanvasConnection[]; removedCount: number } {
  const next = removeConnectionsForIds(existing, new Set(selectedIds));
  return { next, removedCount: existing.length - next.length };
}

export function connectTwoItemsOp(
  existing: readonly CanvasConnection[],
  sourceId: string,
  targetId: string,
  workspaceId: string,
  folderId: string,
): { next: CanvasConnection[]; created: CanvasConnection | null } {
  if (!sourceId || !targetId || sourceId === targetId) return { next: [...existing], created: null };
  const duplicate = existing.find((c) => c.sourceId === sourceId && c.targetId === targetId);
  if (duplicate) return { next: [...existing], created: duplicate };
  const edge: CanvasConnection = {
    id: makeLocalId('line'),
    workspaceId,
    folderId,
    sourceId,
    targetId,
    style: 'solid',
    arrow: 'end',
    createdAt: Date.now(),
  };
  return { next: upsertConnection(existing, edge), created: edge };
}

export function deleteConnectionByIdOp(
  existing: readonly CanvasConnection[],
  connectionId: string,
): { next: CanvasConnection[]; removed: boolean } {
  const next = existing.filter((c) => c.id !== connectionId);
  return { next, removed: next.length !== existing.length };
}

export function reverseConnectionByIdOp(
  existing: readonly CanvasConnection[],
  connectionId: string,
): { next: CanvasConnection[]; changed: boolean } {
  const next = reverseConnection(existing, connectionId);
  return { next, changed: existing.some((c) => c.id === connectionId) };
}

export function toggleConnectionStyleByIdOp(
  existing: readonly CanvasConnection[],
  connectionId: string,
): { next: CanvasConnection[]; style: 'solid' | 'dashed' | null } {
  const target = existing.find((c) => c.id === connectionId);
  if (!target) return { next: [...existing], style: null };
  const nextStyle = target.style === 'dashed' ? 'solid' : 'dashed';
  return { next: toggleConnectionStyle(existing, connectionId), style: nextStyle };
}

export function updateConnectionLabelByIdOp(
  existing: readonly CanvasConnection[],
  connectionId: string,
  label: string,
): { next: CanvasConnection[]; changed: boolean } {
  const exists = existing.some((c) => c.id === connectionId);
  return { next: exists ? updateConnectionLabel(existing, connectionId, label) : [...existing], changed: exists };
}

export type EdgeAction =
  | { kind: 'connect'; src: string; dst: string }
  | { kind: 'delete'; id: string }
  | { kind: 'reverse'; id: string }
  | { kind: 'toggleStyle'; id: string }
  | { kind: 'label'; id: string; label: string }
  | { kind: 'linkSelected' }
  | { kind: 'unlinkSelected' };

export function runEdgeActionOp(
  existing: readonly CanvasConnection[],
  action: EdgeAction,
  session: LibrarySession,
): { next?: CanvasConnection[]; histLabel?: string; toast?: string; selectId?: string | null } {
  const wsId = session.activeWorkspaceRef.current.id;
  const fid = session.activeFolderIdRef.current;
  switch (action.kind) {
    case 'connect': {
      const { next, created } = connectTwoItemsOp(existing, action.src, action.dst, wsId, fid);
      if (!created) return {};
      return next.length !== existing.length
        ? { next, histLabel: 'Connected items', toast: 'Connected with line', selectId: created.id }
        : { selectId: created.id };
    }
    case 'delete': {
      const { next, removed } = deleteConnectionByIdOp(existing, action.id);
      return removed ? { next, histLabel: 'Deleted line', toast: 'Line deleted', selectId: null } : {};
    }
    case 'reverse': {
      const { next, changed } = reverseConnectionByIdOp(existing, action.id);
      return changed ? { next, histLabel: 'Reversed line', toast: 'Reversed line direction' } : {};
    }
    case 'toggleStyle': {
      const { next, style } = toggleConnectionStyleByIdOp(existing, action.id);
      return style ? { next, histLabel: `Switched line to ${style}` } : {};
    }
    case 'label': {
      const { next, changed } = updateConnectionLabelByIdOp(existing, action.id, action.label);
      return changed ? { next, histLabel: 'Updated line label' } : {};
    }
    case 'linkSelected': {
      const sel = session.selectedItems;
      if (sel.length < 2) return { toast: 'Select at least 2 items to link with lines' };
      const { next, addedCount } = computeLinkedConnections(existing, sel, wsId, fid);
      return addedCount
        ? { next, histLabel: addedCount === 1 ? 'Linked 1 line' : `Linked ${addedCount} lines`, toast: addedCount === 1 ? 'Linked with 1 line' : `Linked with ${addedCount} lines` }
        : {};
    }
    case 'unlinkSelected': {
      if (!session.selectedIds.length) return {};
      const { next, removedCount } = computeUnlinkedConnections(existing, session.selectedIds);
      return removedCount > 0
        ? { next, histLabel: removedCount === 1 ? 'Unlinked 1 line' : `Unlinked ${removedCount} lines`, toast: removedCount === 1 ? 'Removed 1 line' : `Removed ${removedCount} lines` }
        : {};
    }
  }
}

export function addCommentOp(
  existing: readonly CanvasComment[],
  params: {
    workspaceId: string;
    folderId: string;
    itemId: string;
    rx: number;
    ry: number;
    surface3d?: CanvasCommentSurface3D;
    body: string;
  },
): { next: CanvasComment[]; created: CanvasComment | null } {
  const created = createCritiquePin(existing, {
    id: makeLocalId('pin'),
    workspaceId: params.workspaceId,
    folderId: params.folderId,
    itemId: params.itemId,
    rx: params.rx,
    ry: params.ry,
    surface3d: params.surface3d,
    body: params.body,
    author: 'You',
  });
  if (!created) return { next: [...existing], created: null };
  return { next: upsertCritiquePin(existing, created), created };
}

export function toggleResolveCommentOp(
  existing: readonly CanvasComment[],
  commentId: string,
): { next: CanvasComment[]; status: 'open' | 'resolved' | null } {
  const target = existing.find((c) => c.id === commentId);
  if (!target) return { next: [...existing], status: null };
  if (target.status === 'resolved') {
    const { next } = reopenCritiquePin(existing, commentId);
    return { next, status: 'open' };
  }
  const { next } = resolveCritiquePin(existing, commentId);
  return { next, status: 'resolved' };
}

export function deleteCommentOp(
  existing: readonly CanvasComment[],
  commentId: string,
): CanvasComment[] {
  return deleteCritiquePin(existing, commentId);
}

export async function switchLiveArtifactVersionOp(
  session: LibrarySession,
  itemId: string,
  version: number,
): Promise<boolean> {
  const current = session.itemsRef.current;
  const target = current.find((it) => it.id === itemId);
  if (!target?.liveArtifact) return false;
  const nextArt = switchArtifactVersion(target.liveArtifact, version);
  if (!nextArt) return false;
  const nextItems = current.map((it) =>
    it.id === itemId ? { ...it, liveArtifact: nextArt, updatedAt: Date.now() } : it,
  );
  await session.commitMutation(`Switched “${target.title}” to v${version}`, nextItems, {
    confirmToast: `${target.title} · v${version}`,
    allowUndoToast: false,
  });
  return true;
}

export async function updateCadParamsOp(
  session: LibrarySession,
  itemId: string,
  params: Record<string, number>,
): Promise<void> {
  const current = session.itemsRef.current;
  const target = current.find((it) => it.id === itemId);
  if (!target?.cadArtifact) return;
  const nextCad = updateCadParamValues(target.cadArtifact, params);
  const b = nextCad.telemetry?.bounds;
  const subtitle = b
    ? `${b.width}×${b.depth}×${b.height}m · ${nextCad.telemetry?.partCount} parts`
    : target.subtitle;
  const nextItems = current.map((it) =>
    it.id === itemId ? { ...it, cadArtifact: nextCad, subtitle, updatedAt: Date.now() } : it,
  );
  await session.commitMutation(`Adjusted 3D parameters on “${target.title}”`, nextItems, {
    allowUndoToast: false,
  });
}

export async function updateCadLightingOp(
  session: LibrarySession,
  itemId: string,
  preset: CadLightingPreset,
  sectionRatio?: number,
  sectionAxis?: 'y' | 'x' | 'z',
): Promise<void> {
  const current = session.itemsRef.current;
  const target = current.find((it) => it.id === itemId);
  if (!target?.cadArtifact) return;
  const nextCad = {
    ...target.cadArtifact,
    lightingPreset: preset,
    ...(typeof sectionRatio === 'number' ? { sectionRatio } : {}),
    ...(sectionAxis ? { sectionAxis } : {}),
  };
  const nextItems = current.map((it) =>
    it.id === itemId ? { ...it, cadArtifact: nextCad, updatedAt: Date.now() } : it,
  );
  await session.commitMutation(`Updated 3D lighting on “${target.title}”`, nextItems, {
    allowUndoToast: false,
  });
}

export async function updateCadPartMaterialOp(
  session: LibrarySession,
  itemId: string,
  partId: string,
  material: CadMaterialKind,
): Promise<void> {
  const current = session.itemsRef.current;
  const target = current.find((it) => it.id === itemId);
  if (!target?.cadArtifact) return;
  const nextCad = updateCadPartMaterial(target.cadArtifact, partId, material);
  const nextItems = current.map((it) =>
    it.id === itemId ? { ...it, cadArtifact: nextCad, updatedAt: Date.now() } : it,
  );
  await session.commitMutation(`Applied ${material} to ${partId}`, nextItems, {
    confirmToast: `${partId} → ${material}`,
    allowUndoToast: true,
  });
}

export async function seedCadFromCanvasOp(
  session: LibrarySession,
  itemId: string,
): Promise<void> {
  const current = session.itemsRef.current;
  const target = current.find((it) => it.id === itemId);
  if (!target?.cadArtifact) return;
  const selectedRefs = session.selectedItems.filter((it) => !it.cadArtifact && it.kind !== 'folder');
  const refs = selectedRefs.length > 0 ? selectedRefs : current.filter((it) => !it.cadArtifact && it.kind !== 'folder');
  if (refs.length === 0) {
    session.showToast('Add a sketch, palette, or note to seed from');
    return;
  }
  const seeded = seedCadFromReferences(refs, Date.now());
  const b = seeded.cad.telemetry?.bounds;
  const subtitle = b
    ? `${b.width}×${b.depth}×${b.height}m · ${seeded.cad.telemetry?.partCount} parts`
    : target.subtitle;
  const nextItems = current.map((it) =>
    it.id === itemId
      ? { ...it, title: seeded.title, subtitle, cadArtifact: seeded.cad, updatedAt: Date.now() }
      : it,
  );
  await session.commitMutation(`Seeded 3D CAD from ${seeded.sourceIds.length} canvas refs`, nextItems, {
    confirmToast: `Seeded ${seeded.presetId} from ${seeded.sourceIds.length} refs`,
    allowUndoToast: true,
  });
}

export async function switchCadVersionOp(
  session: LibrarySession,
  itemId: string,
  version: number,
): Promise<void> {
  const current = session.itemsRef.current;
  const target = current.find((it) => it.id === itemId);
  if (!target?.cadArtifact) return;
  const nextCad = switchCadVersion(target.cadArtifact, version);
  const b = nextCad.telemetry?.bounds;
  const subtitle = b
    ? `${b.width}×${b.depth}×${b.height}m · ${nextCad.telemetry?.partCount} parts`
    : target.subtitle;
  const nextItems = current.map((it) =>
    it.id === itemId ? { ...it, cadArtifact: nextCad, subtitle, updatedAt: Date.now() } : it,
  );
  await session.commitMutation(`Switched “${target.title}” to v${version}`, nextItems, {
    confirmToast: `${target.title} · v${version}`,
    allowUndoToast: false,
  });
}

export async function switchCadPresetOp(
  session: LibrarySession,
  itemId: string,
  presetId: CadPresetId,
): Promise<void> {
  const current = session.itemsRef.current;
  const target = current.find((it) => it.id === itemId);
  if (!target?.cadArtifact) return;
  const presetMeta = CAD_PRESET_LIST.find((p) => p.id === presetId);
  const nextCad = createCadPresetSpec(presetId, Date.now());
  const b = nextCad.telemetry?.bounds;
  const subtitle = b
    ? `${b.width}×${b.depth}×${b.height}m · ${nextCad.telemetry?.partCount} parts`
    : target.subtitle;
  const nextTitle = presetMeta?.title ?? target.title;
  const nextItems = current.map((it) =>
    it.id === itemId
      ? { ...it, title: nextTitle, subtitle, cadArtifact: nextCad, updatedAt: Date.now() }
      : it,
  );
  await session.commitMutation(`Switched 3D study to ${presetMeta?.label ?? presetId}`, nextItems, {
    confirmToast: `Loaded ${presetMeta?.label ?? presetId}`,
    allowUndoToast: true,
  });
}

export async function saveCadFourViewOp(params: {
  session: LibrarySession;
  sourceItemId: string;
  blob: Blob;
  title: string;
  currentConnections: readonly CanvasConnection[];
  commitEdges: (next: CanvasConnection[], label: string) => void;
}): Promise<void> {
  const { session, sourceItemId, blob, title, currentConnections, commitEdges } = params;
  const current = session.itemsRef.current;
  const src = current.find((it) => it.id === sourceItemId);
  if (!src) return;
  const ws = session.activeWorkspaceRef.current;
  const wsId = ws.id;
  const folderId = session.activeFolderIdRef.current;
  const now = Date.now();
  const assetId = makeLocalId('asset');
  session.sessionAssetsRef.current.set(assetId, blob);
  if (!ws.isDemo) {
    await relicStorage
      .saveAsset({
        id: assetId,
        blob,
        mimeType: 'image/png',
        byteSize: blob.size,
        contentHash: `cad4v-${now}-${blob.size}`,
        width: 1024,
        height: 768,
        createdAt: now,
      })
      .catch(() => {});
  }
  const maxZ = current.reduce((m, it) => Math.max(m, it.zIndex), 0);
  const sheetItem: ReferenceItem = {
    id: makeLocalId('cad4v'),
    workspaceId: wsId,
    folderId,
    kind: 'image',
    title,
    subtitle: src.subtitle,
    note: `4-view orthographic & perspective sheet rendered from ${src.title}.`,
    tags: ['3d-cad', '4-view', 'orthographic'],
    x: Math.round(src.x + src.width + 64),
    y: Math.round(src.y + 36),
    width: 440,
    height: 330,
    naturalWidth: 1024,
    naturalHeight: 768,
    zIndex: maxZ + 1,
    assetId,
    provenance: {
      author: 'Relic 3D CAD',
      platform: 'Relic 3D CAD Studio',
      capturedAt: now,
      archiveStatus: 'archived-local',
      mimeType: 'image/png',
      byteSize: blob.size,
    },
    createdAt: now,
    updatedAt: now,
  };
  await session.commitMutation(`Saved 4-view sheet “${title}”`, [...current, sheetItem], {
    confirmToast: 'Saved 4-view orthographic sheet',
    allowUndoToast: true,
  });
  const edge: CanvasConnection = {
    id: makeLocalId('line'),
    workspaceId: wsId,
    folderId,
    sourceId: src.id,
    targetId: sheetItem.id,
    label: '4-view',
    style: 'dashed',
    arrow: 'end',
    createdAt: now,
  };
  commitEdges(upsertConnection(currentConnections, edge), 'Linked 4-view sheet');
}

export async function applyMcpBatchOp(params: {
  batch: McpCanvasBatchEvent;
  session: LibrarySession;
  engine: CanvasEngine | null;
  currentConnections: readonly CanvasConnection[];
  setConnections: (next: CanvasConnection[]) => void;
  currentComments: readonly CanvasComment[];
  setComments: (next: CanvasComment[]) => void;
}): Promise<void> {
  const {
    batch,
    session,
    engine,
    currentConnections,
    setConnections,
    currentComments,
    setComments,
  } = params;
  const curFolderId = session.activeFolderIdRef.current;
  const wsId = session.activeWorkspaceRef.current.id;
  let nextItems: ReferenceItem[] = [...session.itemsRef.current];
  let itemsChanged = false;
  let nextEdges: CanvasConnection[] = [...currentConnections];
  let edgesChanged = false;
  let nextComments: CanvasComment[] = [...currentComments];
  let commentsChanged = false;
  let focusIds: string[] | null = null;
  const newIds: string[] = [];

  for (const op of batch.ops) {
    switch (op.type) {
      case 'upsert-items': {
        const byId = new Map(nextItems.map((it) => [it.id, it]));
        for (const incoming of op.items) {
          const stamped: ReferenceItem = { ...incoming, folderId: curFolderId };
          if (!byId.has(stamped.id)) newIds.push(stamped.id);
          byId.set(stamped.id, stamped);
        }
        nextItems = Array.from(byId.values());
        itemsChanged = true;
        break;
      }
      case 'patch-item': {
        let hit = false;
        nextItems = nextItems.map((it) => {
          if (it.id !== op.id) return it;
          hit = true;
          return { ...it, ...op.patch, id: it.id, updatedAt: Date.now() };
        });
        if (hit) itemsChanged = true;
        break;
      }
      case 'delete-items': {
        const drop = new Set(op.ids);
        const filtered = nextItems.filter((it) => !drop.has(it.id));
        if (filtered.length !== nextItems.length) {
          nextItems = filtered;
          itemsChanged = true;
        }
        const prunedEdges = removeConnectionsForIds(nextEdges, drop);
        if (prunedEdges.length !== nextEdges.length) {
          nextEdges = prunedEdges;
          edgesChanged = true;
        }
        const remainingIds = new Set(nextItems.map((it) => it.id));
        const prunedComments = pruneOrphanComments(nextComments, remainingIds);
        if (prunedComments.length !== nextComments.length) {
          nextComments = prunedComments;
          commentsChanged = true;
        }
        break;
      }
      case 'upsert-connections': {
        for (const edge of op.connections) {
          nextEdges = upsertConnection(nextEdges, {
            ...edge,
            workspaceId: wsId,
            folderId: curFolderId,
          });
        }
        edgesChanged = true;
        break;
      }
      case 'delete-connections': {
        const dropIds = new Set(op.ids ?? []);
        nextEdges = nextEdges.filter((edge) => {
          if (dropIds.size > 0 && dropIds.has(edge.id)) return false;
          if (op.sourceId && op.targetId) {
            return !(edge.sourceId === op.sourceId && edge.targetId === op.targetId);
          }
          return true;
        });
        edgesChanged = true;
        break;
      }
      case 'upsert-comments': {
        for (const comment of op.comments) {
          nextComments = upsertCritiquePin(nextComments, {
            ...comment,
            workspaceId: wsId,
            folderId: curFolderId,
          });
        }
        commentsChanged = true;
        break;
      }
      case 'delete-comments': {
        const dropIds = new Set(op.ids);
        const kept = nextComments.filter((c) => !dropIds.has(c.id));
        if (kept.length !== nextComments.length) {
          nextComments = kept;
          commentsChanged = true;
        }
        break;
      }
      case 'focus-camera': {
        focusIds = op.itemIds && op.itemIds.length > 0 ? op.itemIds : [];
        break;
      }
    }
  }

  if (itemsChanged) {
    await session.commitMutation(`Agent: ${batch.summary}`, nextItems, {
      confirmToast: batch.summary,
      allowUndoToast: true,
    });
  }
  if (edgesChanged) {
    const valid = new Set(nextItems.map((it) => it.id));
    const otherFolder = nextEdges.filter((e) => e.folderId && e.folderId !== curFolderId);
    const curFolder = pruneOrphanConnections(
      nextEdges.filter((e) => !e.folderId || e.folderId === curFolderId),
      valid,
    );
    setConnections([...otherFolder, ...curFolder]);
  }
  if (commentsChanged) {
    const valid = new Set(nextItems.map((it) => it.id));
    const otherFolder = nextComments.filter((c) => c.folderId && c.folderId !== curFolderId);
    const curFolder = pruneOrphanComments(
      nextComments.filter((c) => !c.folderId || c.folderId === curFolderId),
      valid,
    );
    setComments([...otherFolder, ...curFolder]);
  }
  if (!itemsChanged && (edgesChanged || commentsChanged)) {
    session.showToast(batch.summary);
  }

  if (focusIds !== null) {
    const targets = focusIds.length > 0 ? nextItems.filter((it) => focusIds!.includes(it.id)) : nextItems;
    if (targets.length > 0) {
      requestAnimationFrame(() => engine?.fitItems(targets, session.inspectedId ? 420 : 0, true));
    }
  } else if (newIds.length > 0 && nextItems.length <= 16) {
    const created = nextItems.filter((it) => newIds.includes(it.id));
    if (created.length > 0) {
      requestAnimationFrame(() => engine?.fitItems(created, session.inspectedId ? 420 : 0, true));
    }
  }
}

export function startMcpEventStream(opts: {
  seenEvents: Set<string>;
  getSession: () => LibrarySession;
  getEngine: () => CanvasEngine | null;
  getConnections: () => CanvasConnection[];
  setConnections: (next: CanvasConnection[]) => void;
  getComments: () => CanvasComment[];
  setComments: (next: CanvasComment[]) => void;
  setConnected: (connected: boolean) => void;
  onActivity: (updater: (prev: Array<{ id: string; tool: string; agent: string; summary: string; timestamp: number; ok: boolean }>) => Array<{ id: string; tool: string; agent: string; summary: string; timestamp: number; ok: boolean }>) => void;
  onEndpoint?: (endpoint: string) => void;
}): () => void {
  if (typeof window === 'undefined') return () => {};
  let closed = false;
  let applyQueue: Promise<void> = Promise.resolve();
  let pendingCount = 0;
  let queuedConnections: CanvasConnection[] | null = null;
  let queuedComments: CanvasComment[] | null = null;
  let lastSeenSeq = 0;

  const enqueueBatch = (batch: McpCanvasBatchEvent) => {
    if (!batch?.eventId || opts.seenEvents.has(batch.eventId)) return;
    opts.seenEvents.add(batch.eventId);
    if (typeof batch.seq === 'number' && batch.seq > lastSeenSeq) {
      lastSeenSeq = batch.seq;
    }
    if (opts.seenEvents.size > 400) {
      const oldest = opts.seenEvents.values().next().value;
      if (oldest) opts.seenEvents.delete(oldest);
    }
    pendingCount += 1;
    applyQueue = applyQueue
      .then(async () => {
        if (closed) return;
        await applyMcpBatchOp({
          batch,
          session: opts.getSession(),
          engine: opts.getEngine(),
          currentConnections: queuedConnections ?? opts.getConnections(),
          setConnections: (next) => {
            queuedConnections = next;
            opts.setConnections(next);
          },
          currentComments: queuedComments ?? opts.getComments(),
          setComments: (next) => {
            queuedComments = next;
            opts.setComments(next);
          },
        });
      })
      .catch(() => {})
      .finally(() => {
        pendingCount = Math.max(0, pendingCount - 1);
        if (pendingCount === 0) {
          queuedConnections = null;
          queuedComments = null;
        }
      });
    opts.onActivity((prev) =>
      [
        {
          id: batch.eventId,
          tool: 'mcp',
          agent: batch.agent || 'agent',
          summary: batch.summary,
          timestamp: batch.timestamp || Date.now(),
          ok: true,
        },
        ...prev.filter((entry) => entry.id !== batch.eventId),
      ].slice(0, 12),
    );
  };

  const isDesktop = '__TAURI_INTERNALS__' in window;
  if (isDesktop) {
    let disposeDesktop: (() => void) | null = null;
    void Promise.all([
      import('../core/desktopMcpWorker'),
      import('../core/backendTransport'),
    ]).then(async ([worker, transport]) => {
      if (closed) return;
      disposeDesktop = await worker.startDesktopMcpBridge({
        onBatch: enqueueBatch,
        onActivity: (entries) => opts.onActivity(() => entries),
        onConnected: opts.setConnected,
      });
      try {
        const info = await transport.getMcpRuntimeInfo();
        if (!closed && info.endpoint) opts.onEndpoint?.(info.endpoint);
      } catch {
        // fallback endpoint remains active
      }
    });
    return () => {
      closed = true;
      disposeDesktop?.();
    };
  }

  if (typeof EventSource === 'undefined') return () => {};
  let source: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    if (closed) return;
    const url = lastSeenSeq > 0 ? `/api/mcp/events?sinceSeq=${lastSeenSeq}` : '/api/mcp/events';
    source = new EventSource(url);
    source.addEventListener('connected', (evt) => {
      opts.setConnected(true);
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as {
          latestSeq?: number;
          activity?: Array<{ id: string; tool: string; agent: string; summary: string; timestamp: number; ok: boolean }>;
        };
        if (typeof payload.latestSeq === 'number' && payload.latestSeq > lastSeenSeq) {
          lastSeenSeq = payload.latestSeq;
        }
        if (Array.isArray(payload.activity)) {
          const list = payload.activity.slice(0, 12);
          opts.onActivity(() => list);
        }
      } catch {
        // ignore
      }
    });
    source.addEventListener('canvas', (evt) => {
      try {
        const batch = JSON.parse((evt as MessageEvent).data) as McpCanvasBatchEvent;
        enqueueBatch(batch);
      } catch {
        // ignore
      }
    });
    source.onerror = () => {
      opts.setConnected(false);
      source?.close();
      source = null;
      if (!closed) retryTimer = setTimeout(connect, 2500);
    };
  };

  connect();
  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    source?.close();
  };
}

export function pushMcpSyncSnapshot(payload: Record<string, unknown>): void {
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    void import('../core/desktopMcpWorker').then(({ syncDesktopMcpSnapshot }) => {
      syncDesktopMcpSnapshot(payload);
    });
    return;
  }
  void fetch('/api/mcp/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

export function reconcileConnectionsOp(
  prev: readonly CanvasConnection[],
  pruned: readonly CanvasConnection[],
  itemIds: ReadonlySet<string>,
  folderId: string,
): { nextConnections: CanvasConnection[] | null; nextPruned: CanvasConnection[] } {
  const dropped: CanvasConnection[] = [];
  const kept = prev.filter((c) => {
    const ok = (c.folderId && c.folderId !== folderId) || (itemIds.has(c.sourceId) && itemIds.has(c.targetId));
    if (!ok) dropped.push(c);
    return ok;
  });
  if (dropped.length > 0) {
    const droppedIds = new Set(dropped.map((d) => d.id));
    return {
      nextConnections: kept,
      nextPruned: [...dropped, ...pruned.filter((e) => !droppedIds.has(e.id))].slice(0, 40),
    };
  }
  if (pruned.length > 0) {
    const have = new Set(prev.map((c) => c.id));
    const restored: CanvasConnection[] = [];
    const rest: CanvasConnection[] = [];
    for (const e of pruned) {
      if ((!e.folderId || e.folderId === folderId) && itemIds.has(e.sourceId) && itemIds.has(e.targetId) && !have.has(e.id)) {
        restored.push(e);
      } else {
        rest.push(e);
      }
    }
    if (restored.length > 0) {
      return { nextConnections: [...prev, ...restored], nextPruned: rest };
    }
  }
  return { nextConnections: null, nextPruned: [...pruned] };
}

export async function stepUnifiedHistoryOp(params: {
  dir: 'undo' | 'redo';
  session: LibrarySession;
  hist: { past: Array<{ before: CanvasConnection[]; after: CanvasConnection[]; label: string }>; future: Array<{ before: CanvasConnection[]; after: CanvasConnection[]; label: string }> };
  undoOrder: Array<'item' | 'edge'>;
  redoOrder: Array<'item' | 'edge'>;
  setConnections: (next: CanvasConnection[]) => void;
  setConnHist: (updater: (h: { past: Array<{ before: CanvasConnection[]; after: CanvasConnection[]; label: string }>; future: Array<{ before: CanvasConnection[]; after: CanvasConnection[]; label: string }> }) => { past: Array<{ before: CanvasConnection[]; after: CanvasConnection[]; label: string }>; future: Array<{ before: CanvasConnection[]; after: CanvasConnection[]; label: string }> }) => void;
  setSelectedConnectionId: (id: string | null) => void;
  markInternalItemStep: () => void;
}): Promise<void> {
  const { dir, session, hist, undoOrder, redoOrder, setConnections, setConnHist, setSelectedConnectionId, markInternalItemStep } = params;
  const isUndo = dir === 'undo';
  const hasEdge = isUndo ? hist.past.length > 0 : hist.future.length > 0;
  const hasItem = isUndo ? session.history.past.length > 0 : session.history.future.length > 0;
  if (!hasEdge && !hasItem) return;
  const fromOrder = isUndo ? undoOrder : redoOrder;
  const toOrder = isUndo ? redoOrder : undoOrder;
  let pick = fromOrder.pop();
  if (pick === 'edge' && !hasEdge) pick = 'item';
  if (pick === 'item' && !hasItem) pick = 'edge';
  if (!pick) pick = hasEdge ? 'edge' : 'item';
  toOrder.push(pick);
  if (pick === 'edge') {
    if (isUndo) {
      const entry = hist.past[hist.past.length - 1];
      setConnections(entry.before);
      setConnHist((h) => ({ past: h.past.slice(0, -1), future: [entry, ...h.future] }));
      setSelectedConnectionId(null);
      session.showToast(`Undid ${entry.label.toLowerCase()}`);
    } else {
      const entry = hist.future[0];
      setConnections(entry.after);
      setConnHist((h) => ({ past: [...h.past, entry], future: h.future.slice(1) }));
      session.showToast(`Redid ${entry.label.toLowerCase()}`);
    }
    return;
  }
  markInternalItemStep();
  if (isUndo) await session.handleUndo();
  else await session.handleRedo();
}

export async function addCadStudioAtOp(
  session: LibrarySession,
  worldPos: { x: number; y: number },
): Promise<boolean> {
  const res = await (await import('../core/mcpCadDemo')).createStandaloneCadStudio(worldPos);
  if (!res.ok) session.showToast(res.summary, { tone: 'error' });
  return res.ok;
}

export async function runMcpDemoOp(
  session: LibrarySession,
  camera: import('../types/relic').CameraState,
  kind: 'web' | 'cad',
): Promise<boolean> {
  try {
    const res =
      kind === 'web'
        ? await (await import('../core/mcpDemoPipeline')).executeLiveMcpPipeline(camera)
        : await (await import('../core/mcpCadDemo')).executeLiveCadPipeline(camera);
    if (!res.ok) {
      session.showToast(('summary' in res ? res.summary : res.error) || 'MCP call failed', { tone: 'error' });
      return false;
    }
    return true;
  } catch (err) {
    session.showToast(err instanceof Error ? err.message : 'MCP unreachable', { tone: 'error' });
    return false;
  }
}

