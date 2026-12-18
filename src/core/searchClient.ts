import type { ReferenceItem } from '../types/relic';
import type { LocalSearchIndex } from './searchIndex';
import type { SearchWorkerRequest, SearchWorkerResponse } from './search.worker';

export interface SearchClientResult { isActive: boolean; matchedIds: Set<string> | null; rankedIds: string[]; }

const SLASH_COMMANDS = new Set(['/fit', '/all', '/arrange', '/tidy', '/clear', '/reset']);

/** Off-main-thread search client with O(1) empty-query fast path and lazy synchronous fallback. */
export class WorkerSearchClient {
  private worker: Worker | null = null;
  private fallback: LocalSearchIndex | null = null;
  private fallbackPromise: Promise<LocalSearchIndex> | null = null;
  private lastById = new Map<string, ReferenceItem>();
  private reqSeq = 0;
  private latestReq = 0;
  private pending = new Map<number, (res: SearchClientResult) => void>();
  private onResult?: (res: SearchClientResult) => void;

  constructor(onAsyncResult?: (res: SearchClientResult) => void) {
    this.onResult = onAsyncResult;
    if (typeof Worker !== 'undefined' && typeof window !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./search.worker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (e: MessageEvent<SearchWorkerResponse>) => {
          if (e.data.type !== 'result') return;
          const res: SearchClientResult = { isActive: e.data.isActive, matchedIds: e.data.isActive ? new Set(e.data.matchedIds) : null, rankedIds: e.data.matchedIds };
          this.pending.get(e.data.requestId)?.(res);
          this.pending.delete(e.data.requestId);
          if (e.data.requestId === this.latestReq) this.onResult?.(res);
        };
        this.worker.onerror = () => { this.worker?.terminate(); this.worker = null; void this.ensureFallback(); };
      } catch { this.worker = null; void this.ensureFallback(); }
    } else void this.ensureFallback();
  }

  private ensureFallback(): Promise<LocalSearchIndex> {
    if (this.fallback) return Promise.resolve(this.fallback);
    if (!this.fallbackPromise) {
      this.fallbackPromise = import('./searchIndex').then(({ LocalSearchIndex: Idx }) => {
        const idx = new Idx();
        if (this.lastById.size) idx.rebuild([...this.lastById.values()]);
        this.fallback = idx;
        return idx;
      });
    }
    return this.fallbackPromise;
  }

  syncItems(items: readonly ReferenceItem[]): void {
    const isInitial = !this.lastById.size || !items.length;
    const upsert: ReferenceItem[] = [], deleteIds: string[] = [];
    const nextMap = new Map<string, ReferenceItem>();
    for (const it of items) {
      nextMap.set(it.id, it);
      const prev = this.lastById.get(it.id);
      if (!prev || prev.updatedAt !== it.updatedAt || prev.title !== it.title || prev.note !== it.note || prev.tags !== it.tags) upsert.push(it);
    }
    if (!isInitial) for (const id of this.lastById.keys()) if (!nextMap.has(id)) deleteIds.push(id);
    this.lastById = nextMap;

    if (this.worker) {
      if (isInitial || upsert.length + deleteIds.length > Math.max(256, items.length * 0.5)) {
        this.worker.postMessage({ type: 'rebuild', items: [...items] } satisfies SearchWorkerRequest);
      } else if (upsert.length || deleteIds.length) {
        this.worker.postMessage({ type: 'patch', upsert, deleteIds } satisfies SearchWorkerRequest);
      }
      return;
    }
    if (this.fallback) {
      if (isInitial) this.fallback.rebuild(items);
      else { for (const id of deleteIds) this.fallback.remove(id); for (const it of upsert) this.fallback.upsert(it); }
    } else {
      void this.ensureFallback();
    }
  }

  async query(rawQuery: string): Promise<SearchClientResult> {
    const trimmed = rawQuery.trim();
    if (!trimmed || SLASH_COMMANDS.has(trimmed.toLowerCase())) {
      this.latestReq = ++this.reqSeq;
      const empty: SearchClientResult = { isActive: false, matchedIds: null, rankedIds: [] };
      this.onResult?.(empty);
      return empty;
    }
    const requestId = ++this.reqSeq;
    this.latestReq = requestId;
    if (this.worker) {
      return new Promise((resolve) => {
        this.pending.set(requestId, resolve);
        this.worker!.postMessage({ type: 'query', requestId, rawQuery } satisfies SearchWorkerRequest);
      });
    }
    const idx = await this.ensureFallback();
    const r = idx.query(rawQuery);
    const out: SearchClientResult = { isActive: r.isActive, matchedIds: r.isActive ? new Set(r.matchedIds) : null, rankedIds: r.matchedIds };
    if (requestId === this.latestReq) this.onResult?.(out);
    return out;
  }

  destroy(): void { this.worker?.terminate(); this.worker = null; this.fallback?.clear(); this.pending.clear(); }
}
