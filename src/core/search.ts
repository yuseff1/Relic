import type { ReferenceItem, ReferenceKind } from '../types/relic';

export interface ParsedQuery {
  raw: string;
  command: 'fit' | 'arrange' | 'clear' | null;
  kinds: ReferenceKind[];
  tags: string[];
  domains: string[];
  archiveFilter: 'archived' | 'linked' | null;
  terms: string[];
}

const VALID_KINDS = new Set<ReferenceKind>([
  'image',
  'video',
  'website',
  'article',
  'typography',
  'note',
]);

const KIND_ALIASES: Record<string, ReferenceKind> = {
  img: 'image',
  images: 'image',
  photo: 'image',
  photos: 'image',
  poster: 'image',
  vid: 'video',
  videos: 'video',
  film: 'video',
  web: 'website',
  site: 'website',
  websites: 'website',
  link: 'website',
  links: 'website',
  essay: 'article',
  articles: 'article',
  read: 'article',
  type: 'typography',
  font: 'typography',
  fonts: 'typography',
  notes: 'note',
  text: 'note',
};

export function parseSearchQuery(input: string): ParsedQuery {
  const raw = input.trim();
  const parsed: ParsedQuery = {
    raw,
    command: null,
    kinds: [],
    tags: [],
    domains: [],
    archiveFilter: null,
    terms: [],
  };

  if (!raw) return parsed;

  const lower = raw.toLowerCase();
  if (lower === '/fit' || lower === '/all') {
    parsed.command = 'fit';
    return parsed;
  }
  if (lower === '/arrange' || lower === '/tidy') {
    parsed.command = 'arrange';
    return parsed;
  }
  if (lower === '/clear' || lower === '/reset') {
    parsed.command = 'clear';
    return parsed;
  }

  // Shortcut slash kind filters like /video, /image, /typography
  if (lower.startsWith('/')) {
    const candidate = lower.slice(1);
    const mapped = VALID_KINDS.has(candidate as ReferenceKind)
      ? (candidate as ReferenceKind)
      : KIND_ALIASES[candidate];
    if (mapped) {
      parsed.kinds.push(mapped);
      return parsed;
    }
  }

  const tokens = lower.split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    if (token.startsWith('kind:') || token.startsWith('type:')) {
      const val = token.slice(token.indexOf(':') + 1);
      const mapped = VALID_KINDS.has(val as ReferenceKind)
        ? (val as ReferenceKind)
        : KIND_ALIASES[val];
      if (mapped) {
        parsed.kinds.push(mapped);
        continue;
      }
    }
    if (token.startsWith('tag:') && token.length > 4) {
      parsed.tags.push(token.slice(4));
      continue;
    }
    if (token.startsWith('#') && token.length > 1) {
      parsed.tags.push(token.slice(1));
      continue;
    }
    if (token.startsWith('site:') && token.length > 5) {
      parsed.domains.push(token.slice(5));
      continue;
    }
    if (token === 'is:archived' || token === 'is:local') {
      parsed.archiveFilter = 'archived';
      continue;
    }
    if (token === 'is:link' || token === 'is:linked') {
      parsed.archiveFilter = 'linked';
      continue;
    }
    parsed.terms.push(token);
  }

  return parsed;
}

export interface SearchResult {
  query: ParsedQuery;
  matchedIds: Set<string>;
  ranked: ReferenceItem[];
  isActive: boolean;
}

/**
 * Deterministic, zero-AI local search across title, tags, notes, source domain,
 * author, typography metadata, article excerpts, and media kind.
 */
export function runLocalSearch(items: readonly ReferenceItem[], rawQuery: string): SearchResult {
  const query = parseSearchQuery(rawQuery);
  const isActive =
    query.kinds.length > 0 ||
    query.tags.length > 0 ||
    query.domains.length > 0 ||
    query.archiveFilter !== null ||
    query.terms.length > 0;

  if (!isActive) {
    return {
      query,
      matchedIds: new Set(items.map((it) => it.id)),
      ranked: [...items],
      isActive: false,
    };
  }

  const scored: Array<{ item: ReferenceItem; score: number }> = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];

    if (query.kinds.length > 0 && !query.kinds.includes(it.kind)) {
      continue;
    }

    if (query.archiveFilter === 'archived' && it.provenance.archiveStatus !== 'archived-local') {
      continue;
    }
    if (query.archiveFilter === 'linked' && it.provenance.archiveStatus !== 'canonical-link') {
      continue;
    }

    const lowerTags = it.tags.map((t) => t.toLowerCase());
    if (
      query.tags.length > 0 &&
      !query.tags.every((qt) => lowerTags.some((t) => t.includes(qt)))
    ) {
      continue;
    }

    const domain = (it.provenance.domain || '').toLowerCase();
    if (query.domains.length > 0 && !query.domains.every((qd) => domain.includes(qd))) {
      continue;
    }

    if (query.terms.length === 0) {
      scored.push({ item: it, score: 10 });
      continue;
    }

    const title = it.title.toLowerCase();
    const subtitle = (it.subtitle || '').toLowerCase();
    const note = it.note.toLowerCase();
    const author = (it.provenance.author || '').toLowerCase();
    const sourceUrl = (it.provenance.sourceUrl || '').toLowerCase();
    const filename = (it.provenance.originalFilename || '').toLowerCase();
    const extra = [
      it.typography?.family,
      it.typography?.foundry,
      it.typography?.classification,
      it.article?.publication,
      it.article?.excerpt,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    let totalScore = 0;
    let allMatched = true;

    for (const term of query.terms) {
      let termScore = 0;
      if (title.includes(term)) termScore += title.startsWith(term) ? 14 : 10;
      if (lowerTags.some((t) => t.includes(term))) termScore += 9;
      if (it.kind.includes(term)) termScore += 6;
      if (subtitle.includes(term)) termScore += 6;
      if (domain.includes(term) || sourceUrl.includes(term)) termScore += 5;
      if (author.includes(term) || filename.includes(term)) termScore += 5;
      if (note.includes(term)) termScore += 4;
      if (extra.includes(term)) termScore += 4;

      if (termScore === 0) {
        allMatched = false;
        break;
      }
      totalScore += termScore;
    }

    if (allMatched) {
      scored.push({ item: it, score: totalScore });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.item.updatedAt - a.item.updatedAt);

  const ranked = scored.map((entry) => entry.item);
  return {
    query,
    matchedIds: new Set(ranked.map((it) => it.id)),
    ranked,
    isActive: true,
  };
}
