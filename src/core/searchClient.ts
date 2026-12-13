import type { ReferenceItem } from '../types/relic';
import { parseSearchQuery } from './search';
import { LocalSearchIndex } from './searchIndex';
import type { SearchWorkerRequest, SearchWorkerResponse } from './search.worker';

export interface SearchClientResult { isActive: boolean; matchedIds: Set<string> | null; rankedIds: string[]; }

/** Off-main-thread search client with O(1) empty-query fast path and synchronous fallback. */
export class WorkerSearchClient {
  private worker: Worker | null = null;
  private fallback: LocalSearchIndex | null = null;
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
        this.worker.onerror = () => { this.worker?.terminate(); this.worker = null; this.ensureFallback(); };
      } catch { this.worker = null; this.ensureFallback(); }
    } else this.ensureFallback();
  }

  private ensureFallback(): LocalSearchIndex {
    if (!this.fallback) {
      this.fallback = new LocalSearchIndex();
      if (this.lastById.size) this.fallback.rebuild([...this.lastById.values()]);
    }
    return this.fallback;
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
    const idx = this.ensureFallback();
    if (isInitial) idx.rebuild(items);
    else { for (const id of deleteIds) idx.remove(id); for (const it of upsert) idx.upsert(it); }
  }

  query(rawQuery: string): Promise<SearchClientResult> {
    const q = parseSearchQuery(rawQuery);
    const active = q.kinds.length > 0 || q.tags.length > 0 || q.domains.length > 0 || q.archiveFilter !== null || q.terms.length > 0;
    if (!active) {
      this.latestReq = ++this.reqSeq;
      const empty: SearchClientResult = { isActive: false, matchedIds: null, rankedIds: [] };
      this.onResult?.(empty);
      return Promise.resolve(empty);
    }
    const requestId = ++this.reqSeq;
    this.latestReq = requestId;
    if (this.worker) {
      return new Promise((resolve) => {
        this.pending.set(requestId, resolve);
        this.worker!.postMessage({ type: 'query', requestId, rawQuery } satisfies SearchWorkerRequest);
      });
    }
    const r = this.ensureFallback().query(rawQuery);
    const out: SearchClientResult = { isActive: r.isActive, matchedIds: r.isActive ? new Set(r.matchedIds) : null, rankedIds: r.matchedIds };
    this.onResult?.(out);
    return Promise.resolve(out);
  }

  destroy(): void { this.worker?.terminate(); this.worker = null; this.fallback?.clear(); this.pending.clear(); }
}
