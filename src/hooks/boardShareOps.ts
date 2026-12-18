import {
  buildShareBoardUrl,
  readBoardSlugFromSearch,
  sanitizeBoardSnapshotForPublish,
  type SharedBoardSnapshot,
} from '../core/boardShare';
import type { CanvasComment, CanvasConnection, ReferenceItem } from '../types/relic';
import type { LibrarySession } from './useLibrarySession';
import type { CanvasEngine } from '../canvas/CanvasEngine';

export async function publishCurrentBoardOp(params: {
  title: string;
  theme: 'light' | 'dark';
  items: readonly ReferenceItem[];
  connections: readonly CanvasConnection[];
  comments: readonly CanvasComment[];
}): Promise<{ ok: true; slug: string; url: string; snapshot: SharedBoardSnapshot } | { ok: false; error: string }> {
  const clean = sanitizeBoardSnapshotForPublish(params);
  if (clean.items.length === 0) {
    return { ok: false, error: 'Add at least one item to your canvas before publishing.' };
  }
  try {
    const res = await fetch('/api/boards/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(clean),
    });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      slug?: string;
      snapshot?: SharedBoardSnapshot;
      error?: string;
    } | null;
    if (!res.ok || !json?.ok || !json.slug || !json.snapshot) {
      return { ok: false, error: json?.error || `Failed to publish board (HTTP ${res.status}).` };
    }
    const url = buildShareBoardUrl(window.location.origin, json.slug);
    return { ok: true, slug: json.slug, url, snapshot: json.snapshot };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error publishing board.' };
  }
}

export async function fetchSharedBoardOp(slug: string): Promise<SharedBoardSnapshot | null> {
  try {
    const res = await fetch(`/api/boards/${encodeURIComponent(slug)}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as { ok?: boolean; board?: SharedBoardSnapshot } | null;
    return json?.ok && json.board ? json.board : null;
  } catch {
    return null;
  }
}

export async function maybeLoadBoardFromUrlOp(): Promise<SharedBoardSnapshot | null> {
  if (typeof window === 'undefined') return null;
  const slug = readBoardSlugFromSearch(window.location.search);
  if (!slug) return null;
  return fetchSharedBoardOp(slug);
}

export function clearBoardUrlParam(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (url.searchParams.has('board')) {
    url.searchParams.delete('board');
    window.history.replaceState({}, '', url.pathname + (url.search ? url.search : '') + url.hash);
  }
}

export function setBoardUrlParam(slug: string): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.set('board', slug);
  window.history.pushState({}, '', url.pathname + url.search + url.hash);
}

export async function remixSharedBoardOp(params: {
  board: SharedBoardSnapshot;
  session: LibrarySession;
  engine: CanvasEngine | null;
  currentConnections: readonly CanvasConnection[];
  setConnections: (next: CanvasConnection[]) => void;
  currentComments: readonly CanvasComment[];
  setComments: (next: CanvasComment[]) => void;
}): Promise<void> {
  const { board, session, engine, currentConnections, setConnections, currentComments, setComments } = params;
  const wsId = session.activeWorkspaceRef.current.id;
  const folderId = session.activeFolderIdRef.current;
  const now = Date.now();
  const existing = session.itemsRef.current;
  const maxZ = existing.reduce((m, it) => Math.max(m, it.zIndex || 0), 0);

  // Offset remixed items cleanly to the right if the user's workspace already has items
  const offsetX =
    existing.length > 0
      ? Math.round(Math.max(...existing.map((it) => it.x + it.width)) + 120) -
        Math.min(...board.items.map((it) => it.x))
      : 0;

  const idMap = new Map<string, string>();
  const clonedItems: ReferenceItem[] = board.items.map((it, idx) => {
    const newId = `remix-${now.toString(36)}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
    idMap.set(it.id, newId);
    return {
      ...it,
      id: newId,
      workspaceId: wsId,
      folderId,
      x: Math.round(it.x + offsetX),
      zIndex: maxZ + idx + 1,
      createdAt: now,
      updatedAt: now,
    };
  });

  const clonedEdges: CanvasConnection[] = [];
  for (let i = 0; i < board.connections.length; i += 1) {
    const e = board.connections[i];
    const src = idMap.get(e.sourceId);
    const dst = idMap.get(e.targetId);
    if (!src || !dst) continue;
    clonedEdges.push({
      ...e,
      id: `rline-${now.toString(36)}-${i}`,
      workspaceId: wsId,
      folderId,
      sourceId: src,
      targetId: dst,
      createdAt: now,
    });
  }

  const clonedPins: CanvasComment[] = [];
  for (let i = 0; i < board.comments.length; i += 1) {
    const c = board.comments[i];
    const target = idMap.get(c.itemId);
    if (!target) continue;
    clonedPins.push({
      ...c,
      id: `rpin-${now.toString(36)}-${i}`,
      workspaceId: wsId,
      folderId,
      itemId: target,
      createdAt: now,
    });
  }

  await session.commitMutation(`Remixed “${board.title}”`, [...existing, ...clonedItems], {
    confirmToast: `Remixed “${board.title}” into your canvas`,
    allowUndoToast: true,
  });
  if (clonedEdges.length > 0) setConnections([...currentConnections, ...clonedEdges]);
  if (clonedPins.length > 0) setComments([...currentComments, ...clonedPins]);

  clearBoardUrlParam();
  requestAnimationFrame(() => engine?.fitItems(clonedItems, 0, true));
}
