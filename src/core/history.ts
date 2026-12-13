import type { ReferenceItem } from '../types/relic';

export type ReferencePatchOp =
  | { type: 'insert'; item: ReferenceItem }
  | { type: 'delete'; id: string }
  | { type: 'replace'; item: ReferenceItem };

export interface HistoryEntry {
  opId: string;
  label: string;
  forward: ReferencePatchOp[];
  inverse: ReferencePatchOp[];
  revision?: number;
  timestamp: number;
  before?: ReferenceItem[];
  after?: ReferenceItem[];
}

export interface HistoryStack {
  past: HistoryEntry[];
  future: HistoryEntry[];
}

export const MAX_HISTORY_ENTRIES = 80;

let opCounter = 0;
const nextOpId = () => `op-${Date.now().toString(36)}-${++opCounter}`;

export const createHistoryStack = (): HistoryStack => ({ past: [], future: [] });

export const cloneReference = (item: ReferenceItem): ReferenceItem => ({
  ...item,
  tags: [...item.tags],
  provenance: { ...item.provenance },
  typography: item.typography ? { ...item.typography } : undefined,
  article: item.article ? { ...item.article } : undefined,
  video: item.video ? { ...item.video } : undefined,
});

export const cloneReferences = (items: readonly ReferenceItem[]): ReferenceItem[] => items.map(cloneReference);

const eqRec = (a?: object, b?: object): boolean => {
  if (a === b) return true;
  if (!a || !b) return false;
  const ar = a as Record<string, unknown>;
  const br = b as Record<string, unknown>;
  const ka = Object.keys(ar);
  if (ka.length !== Object.keys(br).length) return false;
  for (let i = 0; i < ka.length; i++) if (ar[ka[i]] !== br[ka[i]]) return false;
  return true;
};

export function referencesEqual(a: ReferenceItem, b: ReferenceItem): boolean {
  if (a === b) return true;
  if (
    a.id !== b.id || a.workspaceId !== b.workspaceId || a.kind !== b.kind || a.title !== b.title ||
    a.subtitle !== b.subtitle || a.note !== b.note || a.x !== b.x || a.y !== b.y ||
    a.width !== b.width || a.height !== b.height || a.naturalWidth !== b.naturalWidth ||
    a.naturalHeight !== b.naturalHeight || a.zIndex !== b.zIndex || a.assetId !== b.assetId ||
    a.posterAssetId !== b.posterAssetId || a.thumbAssetId !== b.thumbAssetId ||
    a.parentFrameId !== b.parentFrameId || a.fixtureSrc !== b.fixtureSrc ||
    a.sourceVideoId !== b.sourceVideoId || a.sourceTimestampSec !== b.sourceTimestampSec ||
    a.capabilityType !== b.capabilityType || a.payloadId !== b.payloadId || a.revision !== b.revision ||
    a.createdAt !== b.createdAt || a.updatedAt !== b.updatedAt || a.deletedAt !== b.deletedAt ||
    a.tags.length !== b.tags.length
  ) return false;
  for (let i = 0; i < a.tags.length; i++) if (a.tags[i] !== b.tags[i]) return false;
  return eqRec(a.provenance, b.provenance) && eqRec(a.typography, b.typography) && eqRec(a.article, b.article) && eqRec(a.video, b.video);
}

export function diffReferences(before: readonly ReferenceItem[], after: readonly ReferenceItem[]) {
  const bMap = new Map(before.map((r) => [r.id, r]));
  const aMap = new Map(after.map((r) => [r.id, r]));
  const forward: ReferencePatchOp[] = [];
  const inverse: ReferencePatchOp[] = [];
  for (const prev of before) {
    if (!aMap.has(prev.id)) {
      forward.push({ type: 'delete', id: prev.id });
      inverse.push({ type: 'insert', item: cloneReference(prev) });
    }
  }
  for (const next of after) {
    const prev = bMap.get(next.id);
    if (!prev) {
      forward.push({ type: 'insert', item: cloneReference(next) });
      inverse.push({ type: 'delete', id: next.id });
    } else if (!referencesEqual(prev, next)) {
      forward.push({ type: 'replace', item: cloneReference(next) });
      inverse.push({ type: 'replace', item: cloneReference(prev) });
    }
  }
  return { forward, inverse };
}

export function applyPatchOps(current: readonly ReferenceItem[], ops: readonly ReferencePatchOp[]): ReferenceItem[] {
  if (ops.length === 0) return [...current];
  const del = new Set<string>();
  const rep = new Map<string, ReferenceItem>();
  const ins: ReferenceItem[] = [];
  for (const op of ops) {
    if (op.type === 'delete') { del.add(op.id); rep.delete(op.id); }
    else if (op.type === 'replace') rep.set(op.item.id, cloneReference(op.item));
    else ins.push(cloneReference(op.item));
  }
  const next: ReferenceItem[] = [];
  const seen = new Set<string>();
  for (const it of current) {
    if (del.has(it.id)) continue;
    next.push(rep.get(it.id) ?? it);
    seen.add(it.id);
  }
  for (const it of ins) if (!seen.has(it.id)) { next.push(it); seen.add(it.id); }
  for (const [id, it] of rep) if (!seen.has(id)) { next.push(it); seen.add(id); }
  next.sort((a, b) => a.zIndex - b.zIndex);
  return next;
}

export function patchOpsToStorageDelta(ops: readonly ReferencePatchOp[]) {
  const upsert: ReferenceItem[] = [];
  const deleteIds: string[] = [];
  for (const op of ops) {
    if (op.type === 'delete') deleteIds.push(op.id);
    else upsert.push(op.item);
  }
  return { upsert, deleteIds };
}

export function pushHistoryPatch(
  stack: HistoryStack,
  label: string,
  forward: ReferencePatchOp[],
  inverse: ReferencePatchOp[],
  revision?: number,
  snapshotFallback?: { before: ReferenceItem[]; after: ReferenceItem[] },
): HistoryStack {
  if (forward.length === 0 && inverse.length === 0) return stack;
  const entry: HistoryEntry = { opId: nextOpId(), label, forward, inverse, revision, timestamp: Date.now(), ...snapshotFallback };
  const past = [...stack.past, entry];
  if (past.length > MAX_HISTORY_ENTRIES) past.shift();
  return { past, future: [] };
}

export function pushHistory(
  stack: HistoryStack,
  label: string,
  before: readonly ReferenceItem[],
  after: readonly ReferenceItem[],
  revision?: number,
): HistoryStack {
  const { forward, inverse } = diffReferences(before, after);
  const fallback = before.length <= 16 && after.length <= 16 ? { before: cloneReferences(before), after: cloneReferences(after) } : undefined;
  return pushHistoryPatch(stack, label, forward, inverse, revision, fallback);
}

function stepHistory(stack: HistoryStack, dir: 'undo' | 'redo', currentItems?: readonly ReferenceItem[]) {
  const isUndo = dir === 'undo';
  const source = isUndo ? stack.past : stack.future;
  if (source.length === 0) return { nextStack: stack, restored: null, ops: [] as ReferencePatchOp[], label: null };
  const entry = isUndo ? source[source.length - 1] : source[0];
  const ops = isUndo ? entry.inverse : entry.forward;
  const fallback = isUndo ? entry.before : entry.after;
  const restored = currentItems ? applyPatchOps(currentItems, ops) : fallback ? cloneReferences(fallback) : applyPatchOps([], ops);
  const nextStack: HistoryStack = isUndo
    ? { past: stack.past.slice(0, -1), future: [entry, ...stack.future] }
    : { past: [...stack.past, entry], future: stack.future.slice(1) };
  return { nextStack, restored, ops, label: entry.label };
}

export const stepUndo = (stack: HistoryStack, currentItems?: readonly ReferenceItem[]) => stepHistory(stack, 'undo', currentItems);
export const stepRedo = (stack: HistoryStack, currentItems?: readonly ReferenceItem[]) => stepHistory(stack, 'redo', currentItems);

export function collectProtectedAssetIds(stack: HistoryStack): Set<string> {
  const ids = new Set<string>();
  const scan = (ops: readonly ReferencePatchOp[]) => {
    for (const op of ops) {
      if (op.type !== 'delete') {
        if (op.item.assetId) ids.add(op.item.assetId);
        if (op.item.posterAssetId) ids.add(op.item.posterAssetId);
        if (op.item.thumbAssetId) ids.add(op.item.thumbAssetId);
      }
    }
  };
  for (const e of [...stack.past, ...stack.future]) { scan(e.forward); scan(e.inverse); }
  return ids;
}
