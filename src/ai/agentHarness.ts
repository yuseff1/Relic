import {
  HUMAN_UI_ACTOR,
  makeRuntimeId,
  referenceItemToSpatialObject,
  spatialObjectToReferenceItem,
  type ActorIdentity,
  type CapabilityScope,
  type SpatialObject,
} from '../runtime/types';
import type { RelicRuntime } from '../runtime/engine';
import type { ReferenceItem } from '../types/relic';
import { assembleCreativeContext, type CreativeContextPacket } from '../creative/contextBuilder';
import { FORMAT_SPECS } from '../creative/directionModel';
import type { TasteMemoryLedger } from '../creative/tasteMemory';
import { createProviderForModel } from './providers';
import {
  ProviderError,
  type AgentStepEvent,
  type InferenceProvider,
  type InferenceUsage,
  type ProviderId,
} from './types';

export const CREATIVE_AGENT_ACTOR: ActorIdentity = {
  id: 'agent-creative-director',
  kind: 'agent',
  label: 'Creative Director',
};

export interface ActiveContextSnapshot {
  workspaceId: string;
  folderId: string;
  selectionKey: string;
}

export interface CreativeAgentRunParams {
  runtime: RelicRuntime;
  workspaceId: string;
  folderId: string;
  prompt: string;
  selectedIds: readonly string[];
  modelId: string;
  consentGranted: boolean;
  budgetLimitUsd?: number;
  tasteLedger?: TasteMemoryLedger | null;
  providerOverride?: InferenceProvider;
  signal?: AbortSignal;
  timeoutMs?: number;
  maxRetries?: number;
  /** Optional live snapshot getter to prevent stale commits if the user switched folders/workspaces/selection mid-run. */
  getCurrentContext?: () => ActiveContextSnapshot;
  onProgress?: (event: AgentStepEvent) => void;
}

export interface CreativeAgentRunSuccess {
  ok: true;
  createdItems: ReferenceItem[];
  updatedFolderItems: ReferenceItem[];
  contextPacket: CreativeContextPacket;
  providerId: ProviderId;
  modelId: string;
  usage: InferenceUsage;
  offline: boolean;
  revision?: number;
}

export interface CreativeAgentRunFailure {
  ok: false;
  code: string;
  message: string;
  cancelled?: boolean;
  staleContext?: boolean;
  providerId?: ProviderId;
}

export type CreativeAgentRunResult = CreativeAgentRunSuccess | CreativeAgentRunFailure;

export function buildSelectionKey(selectedIds: readonly string[]): string {
  return [...selectedIds].sort().join('|');
}

function computePlacementAnchor(
  folderItems: readonly ReferenceItem[],
  selectedItems: readonly ReferenceItem[],
): { startX: number; startY: number; baseZ: number } {
  const baseZ = folderItems.reduce((acc, it) => Math.max(acc, it.zIndex || 0), 0) + 1;
  if (folderItems.length === 0) {
    return { startX: 120, startY: 120, baseZ };
  }
  // Always place generated cards cleanly to the right of ALL existing items in the folder
  // so they never collide with or occlude unselected references on the canvas.
  let maxRight = -Infinity;
  for (const item of folderItems) {
    maxRight = Math.max(maxRight, item.x + item.width);
  }
  const yPool = selectedItems.length > 0 ? selectedItems : folderItems;
  let minTop = Infinity;
  for (const item of yPool) {
    minTop = Math.min(minTop, item.y);
  }
  return {
    startX: Math.round(maxRight + 88),
    startY: Math.round(Number.isFinite(minTop) ? minTop : 120),
    baseZ,
  };
}

/**
 * Scoped agent execution harness over RelicRuntime.dispatch().
 * - Grants temporary, revocable, folder-scoped capabilities (no exec.shell / fs.host / workspace.delete / permission.grant)
 * - Revokes the temporary grant deterministically in `finally`
 * - Enforces CaMeL separation (untrusted reference data is marked tainted and cannot widen privileges)
 * - Guards against cancellation and stale workspace/folder/selection commits
 * - Commits all generated Creative Direction cards in ONE atomic, single-step Undo entry
 */
export async function runCreativeDirectionAgent(
  params: CreativeAgentRunParams,
): Promise<CreativeAgentRunResult> {
  const prompt = params.prompt.trim();
  if (!prompt) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Describe the direction you want before running.',
    };
  }

  const initialSelectionKey = buildSelectionKey(params.selectedIds);
  const emit = (step: AgentStepEvent['step'], message: string, progress: number) => {
    params.onProgress?.({ step, message, progress, timestamp: Date.now() });
  };

  const isContextStale = (): boolean => {
    if (!params.getCurrentContext) return false;
    const live = params.getCurrentContext();
    return (
      live.workspaceId !== params.workspaceId ||
      live.folderId !== params.folderId ||
      live.selectionKey !== initialSelectionKey
    );
  };

  if (params.signal?.aborted) {
    emit('cancelled', 'Cancelled before starting.', 0);
    return { ok: false, code: 'CANCELLED', message: 'Creative direction run was cancelled.', cancelled: true };
  }

  // Temporary folder-scoped capability grant issued by HUMAN_UI_ACTOR (never by untrusted content)
  const requiredScopes: CapabilityScope[] = ['workspace.read', 'workspace.write', 'relationship.write'];
  const grantRes = await params.runtime.dispatch<{ id: string }>({
    type: 'permission.grant',
    workspaceId: params.workspaceId,
    folderId: params.folderId,
    targetActorId: CREATIVE_AGENT_ACTOR.id,
    scopes: requiredScopes,
    expiresAt: Date.now() + 120_000,
    maxUses: 16,
    actor: HUMAN_UI_ACTOR,
    provenance: { source: 'ui', tainted: false, reason: 'User invoked Creative Direction prompt' },
  });

  if (!grantRes.ok) {
    emit('failed', grantRes.error.message, 0);
    return { ok: false, code: grantRes.error.code, message: grantRes.error.message };
  }

  const grantId = grantRes.data.id;

  try {
    emit('read-selection', 'Reading selected references and folder scope…', 0.15);

    const [folderSpatialObjects, allWorkspaceObjects] = await Promise.all([
      params.runtime.storage.listObjects(params.workspaceId, params.folderId),
      params.runtime.storage.listObjects(params.workspaceId),
    ]);

    if (params.signal?.aborted) {
      emit('cancelled', 'Cancelled while reading selection.', 0.15);
      return { ok: false, code: 'CANCELLED', message: 'Creative direction run was cancelled.', cancelled: true };
    }
    if (isContextStale()) {
      emit('cancelled', 'Skipped commit because active workspace, folder, or selection changed.', 0.15);
      return {
        ok: false,
        code: 'STALE_CONTEXT',
        message: 'Workspace, folder, or selection changed during generation; nothing was written.',
        staleContext: true,
      };
    }

    const folderItems = folderSpatialObjects.map(spatialObjectToReferenceItem);
    const selectedIdSet = new Set(params.selectedIds);
    const selectedItems = selectedIdSet.size > 0
      ? folderItems.filter((it) => selectedIdSet.has(it.id) && it.kind !== 'folder' && !it.creativeDirection)
      : folderItems.filter((it) => it.kind !== 'folder' && !it.creativeDirection).slice(0, 6);

    emit('measure-context', 'Measuring selected references and confirmed taste rules…', 0.35);

    const contextPacket = assembleCreativeContext({
      workspaceId: params.workspaceId,
      folderId: params.folderId,
      prompt,
      selectedItems,
      librarySize: allWorkspaceObjects.length,
      tasteLedger: params.tasteLedger ?? null,
      requestedCount: 3,
    });

    const { model, provider } = params.providerOverride
      ? {
          model: { id: params.modelId, providerId: params.providerOverride.id },
          provider: params.providerOverride,
        }
      : createProviderForModel(params.modelId);

    const result = await provider.generateDirections({
      modelId: model.id,
      contextPacket,
      consentGranted: params.consentGranted,
      budgetLimitUsd: params.budgetLimitUsd ?? 0.05,
      timeoutMs: params.timeoutMs,
      maxRetries: params.maxRetries,
      signal: params.signal,
      onProgress: params.onProgress,
    });

    emit('validate-output', 'Verifying structured directions and attribution bounds…', 0.8);

    // Re-check cancellation and stale context immediately before committing anything to canvas/storage
    if (params.signal?.aborted) {
      emit('cancelled', 'Cancelled before committing to canvas.', 0.8);
      return {
        ok: false,
        code: 'CANCELLED',
        message: 'Creative direction run was cancelled before saving.',
        cancelled: true,
        providerId: result.providerId,
      };
    }
    if (isContextStale()) {
      emit('cancelled', 'Skipped commit because workspace, folder, or selection changed.', 0.8);
      return {
        ok: false,
        code: 'STALE_CONTEXT',
        message: 'Workspace, folder, or selection changed before commit; canvas left untouched.',
        staleContext: true,
        providerId: result.providerId,
      };
    }

    // Re-read the latest folder objects right before commit so concurrent non-conflicting changes are preserved
    const latestFolderObjects = await params.runtime.storage.listObjects(params.workspaceId, params.folderId);
    const latestFolderItems = latestFolderObjects.map(spatialObjectToReferenceItem);
    const anchor = computePlacementAnchor(latestFolderItems, selectedItems);
    const now = Date.now();

    let cursorX = anchor.startX;
    const createdItems: ReferenceItem[] = result.directions.map((spec, idx) => {
      const fmt = FORMAT_SPECS[spec.format];
      const item: ReferenceItem = {
        id: makeRuntimeId('dir'),
        workspaceId: params.workspaceId,
        folderId: params.folderId,
        kind: 'note',
        capabilityType: 'content-draft',
        title: spec.angle,
        subtitle: `${fmt.label} · ${spec.providerId === 'local-deterministic' ? 'Local' : spec.modelId}`,
        note: `${spec.headline}\n\n${spec.subhead}`,
        tags: ['direction', spec.format, spec.layout.gridPreset],
        x: cursorX,
        y: anchor.startY,
        width: fmt.canvasWidth,
        height: fmt.canvasHeight,
        naturalWidth: fmt.exportWidth,
        naturalHeight: fmt.exportHeight,
        zIndex: anchor.baseZ + idx,
        provenance: {
          archiveStatus: 'archived-local',
          capturedAt: now,
        },
        creativeDirection: spec,
        createdAt: now + idx,
        updatedAt: now + idx,
      };
      cursorX += fmt.canvasWidth + 32;
      return item;
    });

    const createdSpatialObjects: SpatialObject[] = createdItems.map((item) => {
      const sp = referenceItemToSpatialObject(item, CREATIVE_AGENT_ACTOR.id);
      return {
        ...sp,
        provenance: {
          ...sp.provenance,
          actorId: CREATIVE_AGENT_ACTOR.id,
          actorKind: 'agent',
          tainted: false,
        },
      };
    });

    emit('commit-canvas', `Placing ${createdItems.length} editable directions on canvas…`, 0.92);

    // Single atomic grouped Undo entry via object.replaceAll scoped strictly to params.folderId
    const replaceRes = await params.runtime.dispatch<{ upsertedCount: number; deletedCount: number }>({
      type: 'object.replaceAll',
      workspaceId: params.workspaceId,
      folderId: params.folderId,
      objects: [...latestFolderObjects, ...createdSpatialObjects],
      actor: CREATIVE_AGENT_ACTOR,
      provenance: { source: 'agent', tainted: false, reason: 'Commit validated creative direction drafts' },
      recordHistory: true,
      label: 'Generate creative directions',
    });

    if (!replaceRes.ok) {
      emit('failed', replaceRes.error.message, 0.92);
      return {
        ok: false,
        code: replaceRes.error.code,
        message: replaceRes.error.message,
        providerId: result.providerId,
      };
    }

    // Record directed provenance edges (non-history so single Undo cleanly undoes the entire batch)
    for (const dirItem of createdItems) {
      const seenSources = new Set<string>();
      for (const attr of dirItem.creativeDirection?.attributions ?? []) {
        if (!attr.sourceReferenceId || seenSources.has(attr.sourceReferenceId)) continue;
        seenSources.add(attr.sourceReferenceId);
        await params.runtime.dispatch({
          type: 'relationship.create',
          workspaceId: params.workspaceId,
          relationship: {
            workspaceId: params.workspaceId,
            sourceId: dirItem.id,
            targetId: attr.sourceReferenceId,
            kind: 'derived-from',
            metadata: {
              quality: attr.quality,
              regionId: attr.regionId,
              decision: attr.decision,
            },
          },
          actor: CREATIVE_AGENT_ACTOR,
          provenance: { source: 'agent', tainted: false, reason: 'Record direction provenance' },
          recordHistory: false,
        });
      }
    }

    // Read back committed folder state from storage to confirm persistence after commit
    const committedObjects = await params.runtime.storage.listObjects(params.workspaceId, params.folderId);
    const updatedFolderItems = committedObjects.map(spatialObjectToReferenceItem);
    emit('done', `Created ${createdItems.length} editable directions.`, 1);

    return {
      ok: true,
      createdItems,
      updatedFolderItems,
      contextPacket,
      providerId: result.providerId,
      modelId: result.modelId,
      usage: result.usage,
      offline: result.offline,
      revision: replaceRes.revision,
    };
  } catch (err) {
    if (err instanceof ProviderError) {
      const cancelled = err.code === 'CANCELLED';
      emit(cancelled ? 'cancelled' : 'failed', err.message, 0);
      return {
        ok: false,
        code: err.code,
        message: err.message,
        cancelled,
        providerId: err.providerId,
      };
    }
    const message = err instanceof Error ? err.message : 'Creative direction generation failed.';
    emit('failed', message, 0);
    return { ok: false, code: 'UNKNOWN_ERROR', message };
  } finally {
    // Always revoke the temporary grant so the agent retains zero ambient privileges after the run
    params.runtime.permissions.revokeGrant(grantId);
  }
}
