import type { ReferenceItem } from '../types/relic';
import {
  cloneReference,
  cloneReferences,
  collectProtectedAssetIds,
  createHistoryStack,
  diffReferences,
  patchOpsToStorageDelta,
  pushHistoryPatch,
  stepRedo,
  stepUndo,
  type HistoryStack,
} from './history';
import type { VaultPort } from './vault';

export interface WorkspaceSelectionState {
  selectedIds: string[];
  inspectedId: string | null;
}

export interface WorkspaceStoreSnapshot {
  workspaceId: string;
  isDemo: boolean;
  items: ReferenceItem[];
  revision: number;
  history: HistoryStack;
  selection: WorkspaceSelectionState;
}

export interface MutationCommitOptions {
  recordHistory?: boolean;
  nextSelection?: WorkspaceSelectionState;
}

export interface MutationCommitResult {
  ok: boolean;
  items: ReferenceItem[];
  history: HistoryStack;
  selection: WorkspaceSelectionState;
  revision: number;
  error?: Error;
}

export interface UndoRedoResult extends MutationCommitResult {
  changed: boolean;
  label: string | null;
}

export const DEFAULT_EDIT_DEBOUNCE_MS = 350;

export function pruneSelectionAgainstItems(
  selection: WorkspaceSelectionState,
  items: readonly ReferenceItem[],
): WorkspaceSelectionState {
  const existing = new Set(items.map((it) => it.id));
  return {
    selectedIds: selection.selectedIds.filter((id) => existing.has(id)),
    inspectedId: selection.inspectedId && existing.has(selection.inspectedId) ? selection.inspectedId : null,
  };
}

interface PendingEdit {
  workspaceId: string;
  itemId: string;
  label: string;
  baselineItems: ReferenceItem[];
  timer: ReturnType<typeof setTimeout> | null;
}

/** Lean debounced mutation controller delegating patch commits & history atomically (INV-001/002/003/010). */
export class WorkspaceMutationController {
  private readonly storage: Pick<VaultPort, 'commitWorkspacePatch'>;
  private readonly debounceMs: number;
  private state: WorkspaceStoreSnapshot;
  private pendingEdit: PendingEdit | null = null;
  private onStateChange?: (snapshot: WorkspaceStoreSnapshot) => void;
  private onError?: (err: Error) => void;

  constructor(
    storage: Pick<VaultPort, 'commitWorkspacePatch'>,
    initial: { workspaceId: string; isDemo?: boolean; items?: ReferenceItem[]; revision?: number },
    options?: { debounceMs?: number; onStateChange?: (s: WorkspaceStoreSnapshot) => void; onError?: (e: Error) => void },
  ) {
    this.storage = storage;
    this.debounceMs = options?.debounceMs ?? DEFAULT_EDIT_DEBOUNCE_MS;
    this.onStateChange = options?.onStateChange;
    this.onError = options?.onError;
    this.state = {
      workspaceId: initial.workspaceId,
      isDemo: Boolean(initial.isDemo),
      items: initial.items ? cloneReferences(initial.items) : [],
      revision: initial.revision ?? 0,
      history: createHistoryStack(),
      selection: { selectedIds: [], inspectedId: null },
    };
  }

  getSnapshot = () => this.state;
  getProtectedAssetIds = () => collectProtectedAssetIds(this.state.history);

  setSelection(selection: WorkspaceSelectionState): void {
    this.state = { ...this.state, selection: pruneSelectionAgainstItems(selection, this.state.items) };
    this.onStateChange?.(this.state);
  }

  async resetWorkspace(next: { workspaceId: string; isDemo?: boolean; items: ReferenceItem[]; revision?: number }) {
    await this.flushPendingEdit();
    this.state = {
      workspaceId: next.workspaceId,
      isDemo: Boolean(next.isDemo),
      items: cloneReferences(next.items),
      revision: next.revision ?? 0,
      history: createHistoryStack(),
      selection: { selectedIds: [], inspectedId: null },
    };
    this.onStateChange?.(this.state);
  }

  private async persistDelta(ops: ReturnType<typeof diffReferences>['forward'], baseRev: number): Promise<number> {
    if (this.state.isDemo) return baseRev + 1;
    const { upsert, deleteIds } = patchOpsToStorageDelta(ops);
    const res = await this.storage.commitWorkspacePatch({
      workspaceId: this.state.workspaceId,
      expectedRevision: baseRev,
      upsert,
      deleteIds,
    });
    return res.revision;
  }

  async commit(label: string, nextItems: ReferenceItem[], options?: MutationCommitOptions): Promise<MutationCommitResult> {
    await this.flushPendingEdit();
    const prev = this.state;
    const { forward, inverse } = diffReferences(prev.items, nextItems);
    if (forward.length === 0 && inverse.length === 0) {
      if (options?.nextSelection) this.setSelection(options.nextSelection);
      return { ok: true, items: this.state.items, history: this.state.history, selection: this.state.selection, revision: this.state.revision };
    }
    const nextSel = pruneSelectionAgainstItems(options?.nextSelection ?? prev.selection, nextItems);
    this.state = { ...prev, items: nextItems, selection: nextSel };
    this.onStateChange?.(this.state);
    try {
      const revision = await this.persistDelta(forward, prev.revision);
      const history = options?.recordHistory === false ? prev.history : pushHistoryPatch(prev.history, label, forward, inverse, revision);
      this.state = { ...this.state, revision, history };
      this.onStateChange?.(this.state);
      return { ok: true, items: this.state.items, history, selection: this.state.selection, revision };
    } catch (rawErr) {
      const error = rawErr instanceof Error ? rawErr : new Error(String(rawErr));
      this.state = prev;
      this.onStateChange?.(prev);
      this.onError?.(error);
      return { ok: false, items: prev.items, history: prev.history, selection: prev.selection, revision: prev.revision, error };
    }
  }

  stageCoalescedEdit(itemId: string, patch: Partial<ReferenceItem>, label = 'Edit details'): ReferenceItem[] {
    if (this.pendingEdit && (this.pendingEdit.itemId !== itemId || this.pendingEdit.workspaceId !== this.state.workspaceId)) {
      void this.flushPendingEdit();
    }
    this.pendingEdit ??= { workspaceId: this.state.workspaceId, itemId, label, baselineItems: cloneReferences(this.state.items), timer: null };
    const now = Date.now();
    const nextItems = this.state.items.map((it) => (it.id === itemId ? { ...cloneReference(it), ...patch, updatedAt: now } : it));
    this.state = { ...this.state, items: nextItems };
    this.onStateChange?.(this.state);
    if (this.pendingEdit.timer) clearTimeout(this.pendingEdit.timer);
    this.pendingEdit.timer = setTimeout(() => void this.flushPendingEdit(), this.debounceMs);
    return nextItems;
  }

  async flushPendingEdit(): Promise<MutationCommitResult | null> {
    const pending = this.pendingEdit;
    if (!pending) return null;
    this.pendingEdit = null;
    if (pending.timer) clearTimeout(pending.timer);
    if (pending.workspaceId !== this.state.workspaceId) return null;

    const prev = this.state;
    const { forward, inverse } = diffReferences(pending.baselineItems, prev.items);
    if (forward.length === 0 && inverse.length === 0) {
      return { ok: true, items: prev.items, history: prev.history, selection: prev.selection, revision: prev.revision };
    }
    try {
      const revision = await this.persistDelta(forward, prev.revision);
      const history = pushHistoryPatch(prev.history, pending.label, forward, inverse, revision);
      this.state = { ...prev, revision, history };
      this.onStateChange?.(this.state);
      return { ok: true, items: this.state.items, history, selection: this.state.selection, revision };
    } catch (rawErr) {
      const error = rawErr instanceof Error ? rawErr : new Error(String(rawErr));
      this.state = { ...prev, items: pending.baselineItems, selection: pruneSelectionAgainstItems(prev.selection, pending.baselineItems) };
      this.onStateChange?.(this.state);
      this.onError?.(error);
      return { ok: false, items: this.state.items, history: prev.history, selection: this.state.selection, revision: prev.revision, error };
    }
  }

  private async step(dir: 'undo' | 'redo'): Promise<UndoRedoResult> {
    await this.flushPendingEdit();
    const prev = this.state;
    const res = dir === 'undo' ? stepUndo(prev.history, prev.items) : stepRedo(prev.history, prev.items);
    if (!res.restored) {
      return { ok: true, changed: false, label: null, items: prev.items, history: prev.history, selection: prev.selection, revision: prev.revision };
    }
    const nextSel = pruneSelectionAgainstItems(prev.selection, res.restored);
    try {
      const revision = await this.persistDelta(res.ops, prev.revision);
      this.state = { ...prev, items: res.restored, history: res.nextStack, selection: nextSel, revision };
      this.onStateChange?.(this.state);
      return { ok: true, changed: true, label: res.label, items: this.state.items, history: res.nextStack, selection: nextSel, revision };
    } catch (rawErr) {
      const error = rawErr instanceof Error ? rawErr : new Error(String(rawErr));
      this.state = prev;
      this.onStateChange?.(prev);
      this.onError?.(error);
      return { ok: false, changed: false, label: null, items: prev.items, history: prev.history, selection: prev.selection, revision: prev.revision, error };
    }
  }

  undo = () => this.step('undo');
  redo = () => this.step('redo');

  destroy(): void {
    if (this.pendingEdit?.timer) clearTimeout(this.pendingEdit.timer);
    this.pendingEdit = null;
  }
}
