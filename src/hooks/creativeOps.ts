import type { CanvasEngine } from '../canvas/CanvasEngine';
import type { CreativeDirectionSpec, DetailQuality, ReferenceItem } from '../types/relic';
import type { ConsentPreview } from '../ai/types';
import type { TasteMemoryLedger, TasteScope } from '../creative/tasteMemory';
import type { LibrarySession } from './useLibrarySession';
import { buildSelectionKey, runCreativeDirectionAgent } from '../ai/agentHarness';
import { createProviderForModel } from '../ai/providers';
import { assembleCreativeContext } from '../creative/contextBuilder';
import {
  FORMAT_SPECS,
  createDetailRegion,
  exportDirectionCssTokens,
} from '../creative/directionModel';
import {
  ensureCreativeDirectionRendererRegistered,
  exportDirectionToPngBlob,
} from '../creative/directionRenderer';
import {
  addConfirmedRule,
  createEmptyTasteLedger,
  deleteConfirmedRule,
  deriveRuleDraftFromDirection,
  dismissInferredSignal,
  loadTasteLedger,
  promoteSignalToConfirmedRule,
  recordInferredSignal,
  saveTasteLedger,
  updateConfirmedRule,
} from '../creative/tasteMemory';

export { ensureCreativeDirectionRendererRegistered, loadTasteLedger, createEmptyTasteLedger };

export async function runPromptOp(params: {
  session: LibrarySession;
  engineRef: React.MutableRefObject<CanvasEngine | null>;
  prompt: string;
  targetModelId: string;
  consentGranted: boolean;
  selectedIds: string[];
  getSelectedIds: () => string[];
  tasteLedger: TasteMemoryLedger | null;
  signal: AbortSignal;
  onStatus: (msg: string) => void;
}): Promise<void> {
  ensureCreativeDirectionRendererRegistered();
  const { session, engineRef } = params;
  const wsId = session.activeWorkspaceRef.current.id;
  const folderId = session.activeFolderIdRef.current;

  const result = await runCreativeDirectionAgent({
    runtime: session.runtime,
    workspaceId: wsId,
    folderId,
    prompt: params.prompt,
    selectedIds: params.selectedIds,
    modelId: params.targetModelId,
    consentGranted: params.consentGranted,
    budgetLimitUsd: 0.05,
    tasteLedger: params.tasteLedger,
    signal: params.signal,
    getCurrentContext: () => ({
      workspaceId: session.activeWorkspaceRef.current.id,
      folderId: session.activeFolderIdRef.current,
      selectionKey: buildSelectionKey(params.getSelectedIds()),
    }),
    onProgress: (evt) => params.onStatus(evt.message),
  });

  if (!result.ok) {
    if (result.cancelled) {
      session.showToast('Direction run cancelled');
    } else {
      session.showToast(result.message, { tone: 'error', persist: true });
    }
    return;
  }

  session.itemsRef.current = result.updatedFolderItems;
  session.setItems(result.updatedFolderItems);
  session.syncHist(wsId);
  const createdIds = result.createdItems.map((it) => it.id);
  session.setSelectedIds(createdIds);
  if (createdIds[0]) session.setInspectedId(createdIds[0]);
  engineRef.current?.requestRedraw();
  if (result.createdItems.length > 0) {
    engineRef.current?.fitItems(result.createdItems, 380, true);
  }
  session.showToast(`Created ${result.createdItems.length} editable directions`, {
    actionLabel: 'Undo',
    onAction: () => void session.handleUndo(),
    persist: true,
  });
}

export function prepareConsentOrOffline(params: {
  session: LibrarySession;
  prompt: string;
  modelId: string;
  selectedIds: string[];
  tasteLedger: TasteMemoryLedger | null;
}): { requiresConsent: false; modelId: string } | { requiresConsent: true; modelId: string; preview: ConsentPreview } {
  const { model, provider } = createProviderForModel(params.modelId);
  if (!provider.requiresNetwork) {
    return { requiresConsent: false, modelId: model.id };
  }
  const folderItems = params.session.itemsRef.current;
  const selSet = new Set(params.selectedIds);
  const selectedItems = selSet.size > 0
    ? folderItems.filter((it) => selSet.has(it.id) && it.kind !== 'folder' && !it.creativeDirection)
    : folderItems.filter((it) => it.kind !== 'folder' && !it.creativeDirection).slice(0, 6);
  const packet = assembleCreativeContext({
    workspaceId: params.session.activeWorkspaceRef.current.id,
    folderId: params.session.activeFolderIdRef.current,
    prompt: params.prompt,
    selectedItems,
    librarySize: folderItems.length,
    tasteLedger: params.tasteLedger,
    requestedCount: 3,
  });
  return {
    requiresConsent: true,
    modelId: model.id,
    preview: provider.estimateConsent({
      modelId: model.id,
      modelLabel: model.label,
      contextPacket: packet,
      budgetLimitUsd: 0.05,
    }),
  };
}

export async function addDetailRegionOp(
  session: LibrarySession,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
  item: ReferenceItem,
  input: { label: string; quality: DetailQuality; note?: string; x: number; y: number; w: number; h: number },
): Promise<void> {
  const region = createDetailRegion({
    id: `reg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    ...input,
  });
  session.stageMetadataEdit(item.id, { detailRegions: [...(item.detailRegions ?? []), region] });
  await session.flushPendingEdits();
  engineRef.current?.requestRedraw();
  session.showToast(`Marked ${region.label}`);
}

export async function removeDetailRegionOp(
  session: LibrarySession,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
  item: ReferenceItem,
  regionId: string,
): Promise<void> {
  session.stageMetadataEdit(item.id, {
    detailRegions: (item.detailRegions ?? []).filter((r) => r.id !== regionId),
  });
  await session.flushPendingEdits();
  engineRef.current?.requestRedraw();
}

export function updateDirectionSpecOp(
  session: LibrarySession,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
  item: ReferenceItem,
  patch: Partial<CreativeDirectionSpec>,
): void {
  if (!item.creativeDirection) return;
  const nextSpec: CreativeDirectionSpec = {
    ...item.creativeDirection,
    ...patch,
    typography: patch.typography
      ? { ...item.creativeDirection.typography, ...patch.typography }
      : item.creativeDirection.typography,
    layout: patch.layout
      ? { ...item.creativeDirection.layout, ...patch.layout }
      : item.creativeDirection.layout,
    palette: patch.palette
      ? { ...item.creativeDirection.palette, ...patch.palette }
      : item.creativeDirection.palette,
  };
  const fmt = FORMAT_SPECS[nextSpec.format];
  session.stageMetadataEdit(item.id, {
    title: nextSpec.angle,
    note: `${nextSpec.headline}\n\n${nextSpec.subhead}`,
    width: fmt.canvasWidth,
    height: fmt.canvasHeight,
    naturalWidth: fmt.exportWidth,
    naturalHeight: fmt.exportHeight,
    creativeDirection: nextSpec,
  });
  engineRef.current?.requestRedraw();
}

export async function acceptDirectionOp(
  session: LibrarySession,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
  item: ReferenceItem,
  tasteLedger: TasteMemoryLedger | null,
): Promise<TasteMemoryLedger | null> {
  if (!item.creativeDirection) return tasteLedger;
  updateDirectionSpecOp(session, engineRef, item, { status: 'accepted' });
  await session.flushPendingEdits();
  const current = tasteLedger ?? createEmptyTasteLedger(session.activeWorkspaceRef.current.id);
  const draft = deriveRuleDraftFromDirection(item.id, item.creativeDirection);
  const next = recordInferredSignal(current, {
    polarity: 'positive',
    dimension: draft.dimension,
    summary: draft.statement,
    directionId: item.id,
    folderId: session.activeFolderIdRef.current,
    sourceReferenceIds: draft.sourceReferenceIds,
    suggestedConstraint: draft.constraint,
  });
  const saved = await saveTasteLedger(session.runtime.storage, next);
  session.showToast('Direction accepted. Confirm as a Taste Rule if you want Relic to remember it.');
  return saved;
}

export async function rejectDirectionOp(
  session: LibrarySession,
  item: ReferenceItem,
  tasteLedger: TasteMemoryLedger | null,
): Promise<TasteMemoryLedger | null> {
  if (!item.creativeDirection) return tasteLedger;
  const current = tasteLedger ?? createEmptyTasteLedger(session.activeWorkspaceRef.current.id);
  const next = recordInferredSignal(current, {
    polarity: 'negative',
    dimension: item.creativeDirection.attributions[0]?.quality ?? 'restraint',
    summary: `Rejected ${item.creativeDirection.angle} (${item.creativeDirection.layout.gridPreset})`,
    directionId: item.id,
    folderId: session.activeFolderIdRef.current,
    sourceReferenceIds: item.creativeDirection.attributions.map((a) => a.sourceReferenceId).filter(Boolean),
    suggestedConstraint: {},
  });
  const saved = await saveTasteLedger(session.runtime.storage, next);
  session.handleDeleteIds([item.id]);
  return saved;
}

export async function confirmTasteRuleOp(
  session: LibrarySession,
  item: ReferenceItem,
  statement: string,
  scope: TasteScope,
  tasteLedger: TasteMemoryLedger | null,
): Promise<TasteMemoryLedger | null> {
  if (!item.creativeDirection) return tasteLedger;
  const current = tasteLedger ?? createEmptyTasteLedger(session.activeWorkspaceRef.current.id);
  const draft = deriveRuleDraftFromDirection(item.id, item.creativeDirection);
  const next = addConfirmedRule(current, {
    scope,
    folderId: scope === 'folder' ? session.activeFolderIdRef.current : undefined,
    dimension: draft.dimension,
    statement: statement.trim() || draft.statement,
    constraint: draft.constraint,
    sourceReferenceIds: draft.sourceReferenceIds,
    regionIds: draft.regionIds,
    createdFromDirectionId: item.id,
  });
  const saved = await saveTasteLedger(session.runtime.storage, next);
  session.showToast('Confirmed Taste Rule saved');
  return saved;
}

export async function mutateTasteLedgerOp(
  session: LibrarySession,
  tasteLedger: TasteMemoryLedger | null,
  action:
    | { kind: 'promote'; signalId: string; scope: TasteScope }
    | { kind: 'dismiss'; signalId: string }
    | { kind: 'update'; ruleId: string; statement: string }
    | { kind: 'delete'; ruleId: string },
): Promise<TasteMemoryLedger | null> {
  if (!tasteLedger) return null;
  let next: TasteMemoryLedger;
  let toastMsg: string | null = null;
  if (action.kind === 'promote') {
    next = promoteSignalToConfirmedRule(
      tasteLedger,
      action.signalId,
      action.scope,
      action.scope === 'folder' ? session.activeFolderIdRef.current : undefined,
    );
    toastMsg = 'Promoted signal to confirmed Taste Rule';
  } else if (action.kind === 'dismiss') {
    next = dismissInferredSignal(tasteLedger, action.signalId);
  } else if (action.kind === 'update') {
    next = updateConfirmedRule(tasteLedger, action.ruleId, { statement: action.statement });
  } else {
    next = deleteConfirmedRule(tasteLedger, action.ruleId);
    toastMsg = 'Removed Taste Rule';
  }
  const saved = await saveTasteLedger(session.runtime.storage, next);
  if (toastMsg) session.showToast(toastMsg);
  return saved;
}

export async function exportDirectionPngOp(session: LibrarySession, item: ReferenceItem): Promise<void> {
  if (!item.creativeDirection) return;
  const blob = await exportDirectionToPngBlob(item.creativeDirection);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'relic-direction'}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  session.showToast('Exported high-DPI PNG');
}

export async function copyDirectionCssOp(session: LibrarySession, item: ReferenceItem): Promise<void> {
  if (!item.creativeDirection) return;
  const css = exportDirectionCssTokens(item.title, item.creativeDirection);
  try {
    await navigator.clipboard.writeText(css);
    session.showToast('Copied CSS design tokens');
  } catch {
    session.showToast('Clipboard blocked. Select and copy manually.', { tone: 'error', persist: true });
  }
}
