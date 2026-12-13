import type { ReferenceItem, ReferenceKind } from '../types/relic';
import { LocalSearchIndex } from './searchIndex';

export interface ParsedQuery {
  raw: string; command: 'fit' | 'arrange' | 'clear' | null;
  kinds: ReferenceKind[]; tags: string[]; domains: string[];
  archiveFilter: 'archived' | 'linked' | null; terms: string[];
}

export interface SearchResult { query: ParsedQuery; matchedIds: Set<string>; ranked: ReferenceItem[]; isActive: boolean; }

const VALID_KINDS = new Set<ReferenceKind>(['image', 'video', 'website', 'article', 'typography', 'note']);
const KIND_ALIASES: Record<string, ReferenceKind> = {
  img: 'image', images: 'image', photo: 'image', photos: 'image', poster: 'image',
  vid: 'video', videos: 'video', film: 'video',
  web: 'website', site: 'website', websites: 'website', link: 'website', links: 'website',
  essay: 'article', articles: 'article', read: 'article',
  type: 'typography', font: 'typography', fonts: 'typography', notes: 'note', text: 'note',
};

const mapKind = (v: string): ReferenceKind | undefined =>
  VALID_KINDS.has(v as ReferenceKind) ? (v as ReferenceKind) : KIND_ALIASES[v];

export function parseSearchQuery(input: string): ParsedQuery {
  const raw = input.trim();
  const parsed: ParsedQuery = { raw, command: null, kinds: [], tags: [], domains: [], archiveFilter: null, terms: [] };
  if (!raw) return parsed;
  const lower = raw.toLowerCase();
  if (lower === '/fit' || lower === '/all') { parsed.command = 'fit'; return parsed; }
  if (lower === '/arrange' || lower === '/tidy') { parsed.command = 'arrange'; return parsed; }
  if (lower === '/clear' || lower === '/reset') { parsed.command = 'clear'; return parsed; }
  if (lower.startsWith('/')) { const m = mapKind(lower.slice(1)); if (m) { parsed.kinds.push(m); return parsed; } }

  for (const tok of lower.split(/\s+/).filter(Boolean)) {
    if (tok.startsWith('kind:') || tok.startsWith('type:')) { const m = mapKind(tok.slice(tok.indexOf(':') + 1)); if (m) { parsed.kinds.push(m); continue; } }
    if (tok.startsWith('tag:') && tok.length > 4) { parsed.tags.push(tok.slice(4)); continue; }
    if (tok.startsWith('#') && tok.length > 1) { parsed.tags.push(tok.slice(1)); continue; }
    if (tok.startsWith('site:') && tok.length > 5) { parsed.domains.push(tok.slice(5)); continue; }
    if (tok === 'is:archived' || tok === 'is:local') { parsed.archiveFilter = 'archived'; continue; }
    if (tok === 'is:link' || tok === 'is:linked') { parsed.archiveFilter = 'linked'; continue; }
    parsed.terms.push(tok);
  }
  return parsed;
}

/** Deterministic local search delegating to the single LocalSearchIndex implementation. */
export function runLocalSearch(items: readonly ReferenceItem[], rawQuery: string): SearchResult {
  const idx = new LocalSearchIndex();
  idx.rebuild(items);
  const res = idx.query(rawQuery);
  if (!res.isActive) return { query: res.query, matchedIds: new Set(items.map((it) => it.id)), ranked: [...items], isActive: false };
  const byId = new Map(items.map((it) => [it.id, it]));
  const ranked = res.matchedIds.map((id) => byId.get(id)!).filter(Boolean);
  return { query: res.query, matchedIds: new Set(res.matchedIds), ranked, isActive: true };
}
