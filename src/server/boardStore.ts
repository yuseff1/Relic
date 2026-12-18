import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  MAX_SHARED_BOARD_BYTES,
  isValidBoardSlug,
  makeBoardSlug,
  sanitizeBoardSnapshotForPublish,
  type SharedBoardSnapshot,
} from '../core/boardShare.ts';
import { prepareSandboxedHtml } from './mcpServer.ts';
import type { CanvasComment, CanvasConnection, ReferenceItem } from '../types/relic.ts';

const BOARDS_DIR = path.join(os.tmpdir(), 'relic-shared-boards');

async function ensureStoreDir(): Promise<void> {
  await fs.mkdir(BOARDS_DIR, { recursive: true });
}

export async function publishBoardSnapshot(raw: {
  title?: unknown;
  theme?: unknown;
  items?: unknown;
  connections?: unknown;
  comments?: unknown;
}): Promise<{ ok: true; snapshot: SharedBoardSnapshot } | { ok: false; status: number; error: string }> {
  const items = Array.isArray(raw.items) ? (raw.items as ReferenceItem[]) : [];
  if (items.length === 0) {
    return { ok: false, status: 400, error: 'Add at least one item to your canvas before sharing.' };
  }
  const connections = Array.isArray(raw.connections) ? (raw.connections as CanvasConnection[]) : [];
  const comments = Array.isArray(raw.comments) ? (raw.comments as CanvasComment[]) : [];

  const sanitized = sanitizeBoardSnapshotForPublish({
    title: typeof raw.title === 'string' ? raw.title : undefined,
    theme: raw.theme === 'dark' ? 'dark' : 'light',
    items,
    connections,
    comments,
  });

  // Harden any embedded liveArtifact HTML through the same strict CSP sanitizer as MCP
  const hardenedItems: ReferenceItem[] = sanitized.items.map((it) => {
    if (!it.liveArtifact?.html) return it;
    const checked = prepareSandboxedHtml(it.liveArtifact.html);
    if (!checked.ok) return { ...it, liveArtifact: undefined };
    return {
      ...it,
      liveArtifact: {
        ...it.liveArtifact,
        html: checked.html,
        revisions: it.liveArtifact.revisions?.map((rev) => {
          const revCheck = prepareSandboxedHtml(rev.html);
          return revCheck.ok ? { ...rev, html: revCheck.html } : rev;
        }),
      },
    };
  });

  const slug = makeBoardSlug(sanitized.title, crypto.randomBytes(4).toString('hex'));
  const snapshot: SharedBoardSnapshot = {
    slug,
    title: sanitized.title,
    theme: sanitized.theme,
    items: hardenedItems,
    connections: sanitized.connections,
    comments: sanitized.comments,
    createdAt: Date.now(),
  };

  const serialized = JSON.stringify(snapshot);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_SHARED_BOARD_BYTES) {
    return {
      ok: false,
      status: 413,
      error: 'Board snapshot exceeds the 512 KB share limit. Remove large embedded previews and retry.',
    };
  }

  await ensureStoreDir();
  const targetPath = path.join(BOARDS_DIR, `${slug}.json`);
  await fs.writeFile(targetPath, serialized, 'utf8');
  return { ok: true, snapshot };
}

export async function loadBoardSnapshot(slug: string): Promise<SharedBoardSnapshot | null> {
  if (!isValidBoardSlug(slug)) return null;
  const targetPath = path.join(BOARDS_DIR, `${slug}.json`);
  try {
    const raw = await fs.readFile(targetPath, 'utf8');
    const parsed = JSON.parse(raw) as SharedBoardSnapshot;
    if (!parsed || parsed.slug !== slug || !Array.isArray(parsed.items)) return null;
    return parsed;
  } catch {
    return null;
  }
}
