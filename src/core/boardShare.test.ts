import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildShareBoardUrl,
  isValidBoardSlug,
  makeBoardSlug,
  readBoardSlugFromSearch,
  sanitizeBoardSnapshotForPublish,
} from './boardShare';
import type { CanvasComment, CanvasConnection, ReferenceItem } from '../types/relic';

const sampleItem = (id: string): ReferenceItem => ({
  id,
  workspaceId: 'ws-1',
  folderId: 'root:ws-1',
  kind: 'note',
  title: `Card ${id}`,
  note: 'Architectural material study',
  tags: ['architecture'],
  x: 0,
  y: 0,
  width: 300,
  height: 200,
  naturalWidth: 600,
  naturalHeight: 400,
  zIndex: 1,
  assetId: 'local-indexeddb-blob-id',
  provenance: { capturedAt: 1700000000000, archiveStatus: 'archived-local' },
  createdAt: 1700000000000,
  updatedAt: 1700000000000,
});

describe('shareable interactive board helpers', () => {
  it('generates and validates clean URL-safe slugs without path traversal', () => {
    const slug = makeBoardSlug('Arrakis Citadel — Monolith Study!', 'k4m9x2');
    assert.equal(slug, 'arrakis-citadel-monolith-study-k4m9x2');
    assert.equal(isValidBoardSlug(slug), true);
    assert.equal(isValidBoardSlug('../etc/passwd'), false);
    assert.equal(isValidBoardSlug('a'), false);
    assert.equal(buildShareBoardUrl('http://localhost:3000/', slug), `http://localhost:3000/?board=${slug}`);
    assert.equal(readBoardSlugFromSearch(`?board=${slug}`), slug);
    assert.equal(readBoardSlugFromSearch('?board=../bad'), null);
  });

  it('sanitizes items, strips non-portable local assetIds, and prunes orphan connections & pins', () => {
    const items = [sampleItem('a'), sampleItem('b')];
    const connections: CanvasConnection[] = [
      {
        id: 'e1',
        workspaceId: 'ws-1',
        sourceId: 'a',
        targetId: 'b',
        label: 'materials',
        style: 'solid',
        arrow: 'end',
        createdAt: 1,
      },
      {
        id: 'e-orphan',
        workspaceId: 'ws-1',
        sourceId: 'a',
        targetId: 'missing-id',
        style: 'dashed',
        arrow: 'end',
        createdAt: 2,
      },
    ];
    const comments: CanvasComment[] = [
      {
        id: 'p1',
        workspaceId: 'ws-1',
        itemId: 'a',
        rx: 0.5,
        ry: 0.5,
        number: 1,
        body: 'Recess lintel',
        author: 'You',
        status: 'open',
        createdAt: 1,
      },
      {
        id: 'p-orphan',
        workspaceId: 'ws-1',
        itemId: 'missing-id',
        rx: 0.5,
        ry: 0.5,
        number: 2,
        body: 'Should be pruned',
        author: 'You',
        status: 'open',
        createdAt: 2,
      },
    ];

    const clean = sanitizeBoardSnapshotForPublish({
      title: 'Arrakis Study',
      theme: 'dark',
      items,
      connections,
      comments,
    });

    assert.equal(clean.title, 'Arrakis Study');
    assert.equal(clean.theme, 'dark');
    assert.equal(clean.items.length, 2);
    assert.equal(clean.items[0].assetId, undefined);
    assert.equal(clean.connections.length, 1);
    assert.equal(clean.connections[0].id, 'e1');
    assert.equal(clean.comments.length, 1);
    assert.equal(clean.comments[0].id, 'p1');
  });
});
