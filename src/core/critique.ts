import type {
  CanvasComment,
  CanvasCommentSurface3D,
  LiveArtifactMeta,
  LiveArtifactRevision,
  ReferenceItem,
} from '../types/relic';

export const MAX_ARTIFACT_REVISIONS = 12;
export const MAX_COMMENT_BODY_CHARS = 500;
export const MAX_RESOLUTION_NOTE_CHARS = 280;

const PIN_MIN_RATIO = 0.03;
const PIN_MAX_RATIO = 0.97;

export function clampPinRatio(value: number | undefined, fallback = 0.5): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.round(Math.max(PIN_MIN_RATIO, Math.min(PIN_MAX_RATIO, n)) * 1000) / 1000;
}

export function initArtifactRevisions(
  art: LiveArtifactMeta,
  label = 'Initial build',
  now = Date.now(),
): LiveArtifactMeta {
  if (Array.isArray(art.revisions) && art.revisions.length > 0) {
    const active = art.activeVersion ?? art.revisions[art.revisions.length - 1].version;
    return { ...art, activeVersion: active };
  }
  const v1: LiveArtifactRevision = {
    id: `rev-1-${now.toString(36)}`,
    version: 1,
    label: label.trim().slice(0, 80) || 'Initial build',
    html: art.html,
    viewportWidth: art.viewportWidth,
    author: art.agentName,
    createdAt: now,
  };
  return {
    ...art,
    activeVersion: 1,
    revisions: [v1],
  };
}

export function appendArtifactRevision(
  art: LiveArtifactMeta,
  nextHtml: string,
  opts: {
    label?: string;
    author?: string;
    viewportWidth?: number;
    now?: number;
  } = {},
): LiveArtifactMeta {
  const now = opts.now ?? Date.now();
  const base = initArtifactRevisions(art, 'Initial build', Math.max(0, now - 1));
  const existing = base.revisions ?? [];
  const nextVersion = existing.reduce((max, rev) => Math.max(max, rev.version), 0) + 1;
  const cleanLabel = (opts.label ?? '').trim().slice(0, 80) || `Revision ${nextVersion}`;

  const nextRev: LiveArtifactRevision = {
    id: `rev-${nextVersion}-${now.toString(36)}`,
    version: nextVersion,
    label: cleanLabel,
    html: nextHtml,
    viewportWidth: opts.viewportWidth ?? base.viewportWidth,
    author: opts.author ?? base.agentName,
    createdAt: now,
  };

  const combined = [...existing, nextRev];
  const bounded =
    combined.length > MAX_ARTIFACT_REVISIONS
      ? combined.slice(combined.length - MAX_ARTIFACT_REVISIONS)
      : combined;

  return {
    ...base,
    html: nextHtml,
    agentName: opts.author ?? base.agentName,
    viewportWidth: opts.viewportWidth ?? base.viewportWidth,
    activeVersion: nextVersion,
    revisions: bounded,
  };
}

export function switchArtifactVersion(
  art: LiveArtifactMeta,
  version: number,
): LiveArtifactMeta | null {
  const revisions = art.revisions ?? [];
  const target = revisions.find((r) => r.version === version);
  if (!target) return null;
  return {
    ...art,
    html: target.html,
    viewportWidth: target.viewportWidth ?? art.viewportWidth,
    activeVersion: target.version,
  };
}

export function nextCommentNumber(existing: readonly CanvasComment[]): number {
  return existing.reduce((max, c) => Math.max(max, c.number || 0), 0) + 1;
}

export function createCritiquePin(
  existing: readonly CanvasComment[],
  params: {
    id: string;
    workspaceId: string;
    folderId?: string;
    itemId: string;
    rx?: number;
    ry?: number;
    surface3d?: CanvasCommentSurface3D;
    body: string;
    author?: string;
    now?: number;
  },
): CanvasComment | null {
  const cleanBody = params.body.trim().slice(0, MAX_COMMENT_BODY_CHARS);
  if (!cleanBody || !params.itemId) return null;
  const now = params.now ?? Date.now();
  return {
    id: params.id,
    workspaceId: params.workspaceId,
    folderId: params.folderId,
    itemId: params.itemId,
    rx: clampPinRatio(params.rx, 0.5),
    ry: clampPinRatio(params.ry, 0.25),
    ...(params.surface3d ? { surface3d: params.surface3d } : {}),
    number: nextCommentNumber(existing),
    body: cleanBody,
    author: (params.author ?? 'You').trim().slice(0, 60) || 'You',
    status: 'open',
    createdAt: now,
  };
}

export function upsertCritiquePin(
  existing: readonly CanvasComment[],
  incoming: CanvasComment,
): CanvasComment[] {
  const idx = existing.findIndex((c) => c.id === incoming.id);
  if (idx >= 0) {
    const copy = [...existing];
    copy[idx] = { ...existing[idx], ...incoming };
    return copy;
  }
  return [...existing, incoming];
}

export function resolveCritiquePin(
  existing: readonly CanvasComment[],
  commentId: string,
  resolutionNote?: string,
  now = Date.now(),
): { next: CanvasComment[]; resolved: CanvasComment | null } {
  let resolved: CanvasComment | null = null;
  const cleanNote = resolutionNote?.trim().slice(0, MAX_RESOLUTION_NOTE_CHARS) || undefined;
  const next = existing.map((c) => {
    if (c.id !== commentId) return c;
    resolved = {
      ...c,
      status: 'resolved',
      resolutionNote: cleanNote ?? c.resolutionNote,
      resolvedAt: now,
    };
    return resolved;
  });
  return { next, resolved };
}

export function reopenCritiquePin(
  existing: readonly CanvasComment[],
  commentId: string,
): { next: CanvasComment[]; reopened: CanvasComment | null } {
  let reopened: CanvasComment | null = null;
  const next = existing.map((c) => {
    if (c.id !== commentId) return c;
    const { resolvedAt: _removed, ...rest } = c;
    reopened = { ...rest, status: 'open' };
    return reopened;
  });
  return { next, reopened };
}

export function deleteCritiquePin(
  existing: readonly CanvasComment[],
  commentId: string,
): CanvasComment[] {
  return existing.filter((c) => c.id !== commentId);
}

export function pruneOrphanComments(
  existing: readonly CanvasComment[],
  validItemIds: ReadonlySet<string>,
): CanvasComment[] {
  return existing.filter((c) => validItemIds.has(c.itemId));
}

export function formatCritiqueMarkdown(
  comments: readonly CanvasComment[],
  items: readonly Pick<ReferenceItem, 'id' | 'title'>[],
): string {
  const titleById = new Map(items.map((it) => [it.id, it.title]));
  const open = comments.filter((c) => c.status === 'open').sort((a, b) => a.number - b.number);
  const resolved = comments.filter((c) => c.status === 'resolved').sort((a, b) => a.number - b.number);

  const lines: string[] = [
    '# Relic Spatial Critique Pins',
    '',
    `Open pins: ${open.length} | Resolved: ${resolved.length}`,
    '',
  ];

  if (open.length === 0) {
    lines.push('No open spatial critique pins right now.');
  } else {
    lines.push('## Open Pins (Action Required)');
    for (const c of open) {
      const target = titleById.get(c.itemId) ?? c.itemId;
      const pctX = Math.round(c.rx * 100);
      const pctY = Math.round(c.ry * 100);
      const partTag = c.surface3d
        ? ` [3D part: \`${c.surface3d.partId}\` @ (${c.surface3d.point.join(', ')})]`
        : '';
      lines.push(
        `- **#${c.number}** on **${target}** (\`${c.itemId}\` @ ${pctX}%, ${pctY}%)${partTag} — ${c.body} _(pinId: \`${c.id}\`, by ${c.author})_`,
      );
    }
  }

  if (resolved.length > 0) {
    lines.push('', '## Recently Resolved');
    for (const c of resolved.slice(-8)) {
      const target = titleById.get(c.itemId) ?? c.itemId;
      lines.push(
        `- ~~#${c.number}~~ on **${target}**: ${c.body}${c.resolutionNote ? ` → _${c.resolutionNote}_` : ''}`,
      );
    }
  }

  return lines.join('\n');
}

/**
 * Formats a concise, actionable critique packet for a single CAD or live website
 * canvas item so the human can paste it directly into Claude Code, Cursor, or
 * any MCP-connected coding agent.
 */
export function buildAgentCritiquePrompt(
  item: Pick<ReferenceItem, 'id' | 'title' | 'cadArtifact' | 'liveArtifact'>,
  comments: readonly CanvasComment[],
): string {
  const open = comments
    .filter((c) => c.itemId === item.id && c.status === 'open')
    .sort((a, b) => a.number - b.number);

  const isCad = Boolean(item.cadArtifact);
  const version = isCad
    ? item.cadArtifact?.activeVersion ?? 1
    : item.liveArtifact?.activeVersion ?? 1;
  const kindLabel = isCad ? '3D CAD Model' : 'Live Artifact';
  const updateTool = isCad ? 'relic_update_cad' : 'relic_update_item';

  const lines: string[] = [
    `Update Relic ${kindLabel} "${item.title}" (\`itemId: "${item.id}"\`, currently v${version}) based on ${open.length} open spatial critique pin${open.length === 1 ? '' : 's'}:`,
    '',
  ];

  if (open.length === 0) {
    lines.push('- No open pins attached yet. Review current geometry/layout and propose the next revision.');
  } else {
    for (const c of open) {
      const pctX = Math.round(c.rx * 100);
      const pctY = Math.round(c.ry * 100);
      const anchor = c.surface3d
        ? `3D part \`${c.surface3d.partId}\` at [${c.surface3d.point.map((v) => Number(v.toFixed(2))).join(', ')}]`
        : `viewport (${pctX}%, ${pctY}%)`;
      lines.push(`- **#${c.number}** [${anchor}] — ${c.body} _(pinId: \`${c.id}\`)_`);
    }
  }

  lines.push('');
  if (isCad && item.cadArtifact?.params?.length) {
    const paramSummary = item.cadArtifact.params
      .map((p) => `${p.id}=${p.value}${p.unit ?? ''}`)
      .join(', ');
    lines.push(`Current parameters: ${paramSummary}`);
  }
  lines.push(
    `Action via Relic MCP: apply these edits with \`${updateTool}\` (recording a new revision label), then mark each addressed pin resolved using \`relic_resolve_comment\`.`,
  );

  return lines.join('\n');
}

