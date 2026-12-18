import type { CanvasComment, CanvasConnection, ReferenceItem } from '../types/relic';

export interface SharedBoardSnapshot {
  slug: string;
  title: string;
  theme: 'light' | 'dark';
  items: ReferenceItem[];
  connections: CanvasConnection[];
  comments: CanvasComment[];
  createdAt: number;
}

export const MAX_SHARED_BOARD_ITEMS = 80;
export const MAX_SHARED_BOARD_BYTES = 512 * 1024;

const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,56}$/;

export function isValidBoardSlug(slug: string): boolean {
  return typeof slug === 'string' && SLUG_RE.test(slug);
}

export function makeBoardSlug(title: string, randomSuffix: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || 'relic-board';
  const cleanSuffix = randomSuffix.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'live01';
  return `${base}-${cleanSuffix}`;
}

export function buildShareBoardUrl(origin: string, slug: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/?board=${encodeURIComponent(slug)}`;
}

export function readBoardSlugFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('board')?.trim() ?? '';
    return isValidBoardSlug(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function sanitizeBoardSnapshotForPublish(input: {
  title?: string;
  theme?: 'light' | 'dark';
  items: readonly ReferenceItem[];
  connections: readonly CanvasConnection[];
  comments: readonly CanvasComment[];
}): Omit<SharedBoardSnapshot, 'slug' | 'createdAt'> {
  const title = (input.title ?? '').trim().slice(0, 80) || 'Untitled Relic Board';
  const theme: 'light' | 'dark' = input.theme === 'dark' ? 'dark' : 'light';

  const items: ReferenceItem[] = [];
  for (const raw of input.items.slice(0, MAX_SHARED_BOARD_ITEMS)) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) continue;
    // Drop local IndexedDB assetId pointers that cannot resolve across browsers,
    // while keeping portable thumbnailDataUrl, 3D CAD specs, live HTML windows, sketches, notes, typography.
    const { assetId: _dropAsset, ...portable } = raw;
    items.push({
      ...portable,
      title: String(portable.title || 'Untitled').slice(0, 140),
      note: typeof portable.note === 'string' ? portable.note.slice(0, 3000) : '',
      tags: Array.isArray(portable.tags)
        ? portable.tags.filter((t): t is string => typeof t === 'string').slice(0, 12)
        : [],
    });
  }

  const validIds = new Set(items.map((it) => it.id));

  const connections: CanvasConnection[] = [];
  for (const edge of input.connections.slice(0, 160)) {
    if (
      edge &&
      typeof edge.id === 'string' &&
      validIds.has(edge.sourceId) &&
      validIds.has(edge.targetId)
    ) {
      connections.push({
        id: edge.id,
        workspaceId: edge.workspaceId,
        folderId: edge.folderId,
        sourceId: edge.sourceId,
        targetId: edge.targetId,
        label: edge.label ? String(edge.label).slice(0, 48) : undefined,
        style: edge.style === 'dashed' ? 'dashed' : 'solid',
        arrow: edge.arrow === 'both' || edge.arrow === 'none' ? edge.arrow : 'end',
        createdBy: edge.createdBy,
        createdAt: edge.createdAt || Date.now(),
      });
    }
  }

  const comments: CanvasComment[] = [];
  for (const pin of input.comments.slice(0, 120)) {
    if (pin && typeof pin.id === 'string' && validIds.has(pin.itemId) && typeof pin.body === 'string') {
      comments.push({
        ...pin,
        body: pin.body.slice(0, 500),
      });
    }
  }

  return { title, theme, items, connections, comments };
}
