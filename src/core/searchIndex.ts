import type { ReferenceItem, ReferenceKind } from '../types/relic';
import { parseSearchQuery, type ParsedQuery } from './search';

export interface IndexedDoc {
  id: string; kind: ReferenceKind; archiveStatus: string; updatedAt: number;
  title: string; subtitle: string; note: string; tags: string[]; domain: string;
  sourceUrl: string; author: string; filename: string; extra: string; combined: string;
}

export interface SearchEngineQueryResult { query: ParsedQuery; isActive: boolean; matchedIds: string[]; }

function buildDoc(it: ReferenceItem): IndexedDoc {
  const title = it.title.toLowerCase(), subtitle = (it.subtitle || '').toLowerCase(), note = it.note.toLowerCase();
  const tags = it.tags.map((t) => t.toLowerCase()), domain = (it.provenance.domain || '').toLowerCase();
  const sourceUrl = (it.provenance.sourceUrl || '').toLowerCase(), author = (it.provenance.author || '').toLowerCase();
  const filename = (it.provenance.originalFilename || '').toLowerCase();
  const extra = [it.typography?.family, it.typography?.foundry, it.typography?.classification, it.article?.publication, it.article?.excerpt].filter(Boolean).join(' ').toLowerCase();
  const combined = `${title} ${tags.join(' ')} ${it.kind} ${subtitle} ${domain} ${sourceUrl} ${author} ${filename} ${note} ${extra}`;
  return { id: it.id, kind: it.kind, archiveStatus: it.provenance.archiveStatus, updatedAt: it.updatedAt, title, subtitle, note, tags, domain, sourceUrl, author, filename, extra, combined };
}

function extractTrigrams(text: string): Set<string> {
  const grams = new Set<string>();
  const cleaned = text.replace(/\s+/g, ' ').trim();
  for (let i = 0; i <= cleaned.length - 3; i++) grams.add(cleaned.slice(i, i + 3));
  return grams;
}

/** Incremental trigram + kind inverted search index (Phase 00B / INV-011). */
export class LocalSearchIndex {
  private readonly docs = new Map<string, IndexedDoc>();
  private readonly trigrams = new Map<string, Set<string>>();
  private readonly byKind = new Map<ReferenceKind, Set<string>>();

  get size(): number { return this.docs.size; }
  clear(): void { this.docs.clear(); this.trigrams.clear(); this.byKind.clear(); }
  rebuild(items: readonly ReferenceItem[]): void { this.clear(); for (const it of items) this.upsert(it); }

  upsert(item: ReferenceItem): void {
    if (this.docs.has(item.id)) this.remove(item.id);
    const doc = buildDoc(item);
    this.docs.set(item.id, doc);
    let kb = this.byKind.get(doc.kind);
    if (!kb) { kb = new Set(); this.byKind.set(doc.kind, kb); }
    kb.add(doc.id);
    const grams = extractTrigrams(doc.combined);
    for (const g of grams) {
      let post = this.trigrams.get(g);
      if (!post) { post = new Set(); this.trigrams.set(g, post); }
      post.add(doc.id);
    }
  }

  remove(id: string): void {
    const doc = this.docs.get(id);
    if (!doc) return;
    this.docs.delete(id);
    this.byKind.get(doc.kind)?.delete(id);
    // Recompute only on removal instead of retaining a second set per document.
    for (const gram of extractTrigrams(doc.combined)) {
      const posting = this.trigrams.get(gram);
      if (posting?.delete(id) && !posting.size) this.trigrams.delete(gram);
    }
  }

  query(rawQuery: string): SearchEngineQueryResult {
    if (!rawQuery || !rawQuery.trim()) {
      return { query: { raw: rawQuery, terms: [], kinds: [], tags: [], domains: [], archiveFilter: null, command: null }, isActive: false, matchedIds: [] };
    }
    const parsed = parseSearchQuery(rawQuery);
    const isActive = parsed.kinds.length > 0 || parsed.tags.length > 0 || parsed.domains.length > 0 || parsed.archiveFilter !== null || parsed.terms.length > 0;
    if (!isActive) return { query: parsed, isActive: false, matchedIds: [] };

    // Scoring checks every field. Scan just the smallest posting, keeping the
    // first on ties so equal scores and timestamps retain their prior order.
    let candidates: ReadonlySet<string> | undefined;
    if (parsed.kinds.length) {
      if (parsed.kinds.length === 1) candidates = this.byKind.get(parsed.kinds[0]);
      else {
        const union = new Set<string>();
        for (const kind of parsed.kinds) for (const id of this.byKind.get(kind) ?? []) union.add(id);
        candidates = union;
      }
      if (!candidates?.size) return { query: parsed, isActive: true, matchedIds: [] };
    }

    for (const term of [...parsed.terms, ...parsed.tags, ...parsed.domains]) {
      if (term.length < 3) continue;
      for (const gram of extractTrigrams(term)) {
        const post = this.trigrams.get(gram);
        if (!post?.size) return { query: parsed, isActive: true, matchedIds: [] };
        if (!candidates || post.size < candidates.size) candidates = post;
      }
    }

    const scored: Array<{ id: string; score: number; updatedAt: number }> = [];
    for (const id of candidates ?? this.docs.keys()) {
      const doc = this.docs.get(id);
      if (!doc) continue;
      if (parsed.kinds.length && !parsed.kinds.includes(doc.kind)) continue;
      if (parsed.archiveFilter === 'archived' && doc.archiveStatus !== 'archived-local') continue;
      if (parsed.archiveFilter === 'linked' && doc.archiveStatus !== 'canonical-link') continue;
      if (parsed.tags.length && !parsed.tags.every((qt) => doc.tags.some((t) => t.includes(qt)))) continue;
      if (parsed.domains.length && !parsed.domains.every((qd) => doc.domain.includes(qd))) continue;
      if (!parsed.terms.length) { scored.push({ id: doc.id, score: 10, updatedAt: doc.updatedAt }); continue; }
      let total = 0, ok = true;
      for (const term of parsed.terms) {
        let s = 0;
        if (doc.title.includes(term)) s += doc.title.startsWith(term) ? 14 : 10;
        if (doc.tags.some((t) => t.includes(term))) s += 9;
        if (doc.kind.includes(term)) s += 6;
        if (doc.subtitle.includes(term)) s += 6;
        if (doc.domain.includes(term) || doc.sourceUrl.includes(term)) s += 5;
        if (doc.author.includes(term) || doc.filename.includes(term)) s += 5;
        if (doc.note.includes(term)) s += 4;
        if (doc.extra.includes(term)) s += 4;
        if (!s) { ok = false; break; }
        total += s;
      }
      if (ok) scored.push({ id: doc.id, score: total, updatedAt: doc.updatedAt });
    }
    scored.sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt);
    return { query: parsed, isActive: true, matchedIds: scored.map((s) => s.id) };
  }
}
