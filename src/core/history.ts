import type { ReferenceItem } from '../types/relic';

export interface HistoryEntry {
  label: string;
  before: ReferenceItem[];
  after: ReferenceItem[];
  timestamp: number;
}

export interface HistoryStack {
  past: HistoryEntry[];
  future: HistoryEntry[];
}

export const MAX_HISTORY_ENTRIES = 80;

export function createHistoryStack(): HistoryStack {
  return { past: [], future: [] };
}

export function cloneReferences(items: readonly ReferenceItem[]): ReferenceItem[] {
  return items.map((item) => ({
    ...item,
    tags: [...item.tags],
    provenance: { ...item.provenance },
    typography: item.typography ? { ...item.typography } : undefined,
    article: item.article ? { ...item.article } : undefined,
    video: item.video ? { ...item.video } : undefined,
  }));
}

export function pushHistory(
  stack: HistoryStack,
  label: string,
  before: readonly ReferenceItem[],
  after: readonly ReferenceItem[],
): HistoryStack {
  const entry: HistoryEntry = {
    label,
    before: cloneReferences(before),
    after: cloneReferences(after),
    timestamp: Date.now(),
  };
  const nextPast = [...stack.past, entry];
  if (nextPast.length > MAX_HISTORY_ENTRIES) {
    nextPast.shift();
  }
  return {
    past: nextPast,
    future: [],
  };
}

export function stepUndo(stack: HistoryStack): {
  nextStack: HistoryStack;
  restored: ReferenceItem[] | null;
  label: string | null;
} {
  if (stack.past.length === 0) {
    return { nextStack: stack, restored: null, label: null };
  }
  const last = stack.past[stack.past.length - 1];
  return {
    nextStack: {
      past: stack.past.slice(0, -1),
      future: [last, ...stack.future],
    },
    restored: cloneReferences(last.before),
    label: last.label,
  };
}

export function stepRedo(stack: HistoryStack): {
  nextStack: HistoryStack;
  restored: ReferenceItem[] | null;
  label: string | null;
} {
  if (stack.future.length === 0) {
    return { nextStack: stack, restored: null, label: null };
  }
  const [next, ...rest] = stack.future;
  return {
    nextStack: {
      past: [...stack.past, next],
      future: rest,
    },
    restored: cloneReferences(next.after),
    label: next.label,
  };
}
