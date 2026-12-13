import type { ReferenceItem } from '../types/relic';
import { LocalSearchIndex } from './searchIndex';

export type SearchWorkerRequest =
  | { type: 'rebuild'; items: ReferenceItem[] }
  | { type: 'patch'; upsert: ReferenceItem[]; deleteIds: string[] }
  | { type: 'query'; requestId: number; rawQuery: string };

export type SearchWorkerResponse = {
  type: 'result';
  requestId: number;
  isActive: boolean;
  matchedIds: string[];
};

const index = new LocalSearchIndex();

self.onmessage = (event: MessageEvent<SearchWorkerRequest>) => {
  const msg = event.data;
  if (msg.type === 'rebuild') {
    index.rebuild(msg.items);
    return;
  }
  if (msg.type === 'patch') {
    for (let i = 0; i < msg.deleteIds.length; i++) {
      index.remove(msg.deleteIds[i]);
    }
    for (let i = 0; i < msg.upsert.length; i++) {
      index.upsert(msg.upsert[i]);
    }
    return;
  }
  if (msg.type === 'query') {
    const res = index.query(msg.rawQuery);
    const reply: SearchWorkerResponse = {
      type: 'result',
      requestId: msg.requestId,
      isActive: res.isActive,
      matchedIds: res.matchedIds,
    };
    self.postMessage(reply);
  }
};
