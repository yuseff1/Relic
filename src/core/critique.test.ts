import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { LiveArtifactMeta } from '../types/relic';
import {
  MAX_ARTIFACT_REVISIONS,
  appendArtifactRevision,
  clampPinRatio,
  createCritiquePin,
  deleteCritiquePin,
  formatCritiqueMarkdown,
  initArtifactRevisions,
  pruneOrphanComments,
  reopenCritiquePin,
  resolveCritiquePin,
  switchArtifactVersion,
  upsertCritiquePin,
} from './critique';

describe('live artifact version history', () => {
  const baseArt: LiveArtifactMeta = {
    html: '<h1>v1</h1>',
    windowLabel: 'Product window',
    viewportWidth: 1180,
    viewportHeight: 800,
    agentName: 'claude-code',
  };

  it('initializes v1 when revisions are absent', () => {
    const initialized = initArtifactRevisions(baseArt, 'First draft', 1000);
    assert.equal(initialized.activeVersion, 1);
    assert.equal(initialized.revisions?.length, 1);
    assert.equal(initialized.revisions?.[0].version, 1);
    assert.equal(initialized.revisions?.[0].html, '<h1>v1</h1>');
    assert.equal(initialized.revisions?.[0].label, 'First draft');
  });

  it('appends v2 and v3 cleanly and switches between versions without losing history', () => {
    const v2 = appendArtifactRevision(baseArt, '<h1>v2 dark</h1>', {
      label: 'Obsidian hero',
      author: 'cursor',
      now: 2000,
    });
    assert.equal(v2.activeVersion, 2);
    assert.equal(v2.html, '<h1>v2 dark</h1>');
    assert.equal(v2.revisions?.length, 2);
    assert.equal(v2.revisions?.[1].label, 'Obsidian hero');

    const v3 = appendArtifactRevision(v2, '<h1>v3 final</h1>', { now: 3000 });
    assert.equal(v3.activeVersion, 3);
    assert.equal(v3.revisions?.length, 3);

    const backToV1 = switchArtifactVersion(v3, 1);
    assert.ok(backToV1);
    assert.equal(backToV1.activeVersion, 1);
    assert.equal(backToV1.html, '<h1>v1</h1>');
    assert.equal(backToV1.revisions?.length, 3);

    assert.equal(switchArtifactVersion(v3, 99), null);
  });

  it('caps revisions at MAX_ARTIFACT_REVISIONS while preserving monotonic version numbers', () => {
    let cur = initArtifactRevisions(baseArt, 'v1', 1000);
    for (let i = 2; i <= MAX_ARTIFACT_REVISIONS + 5; i++) {
      cur = appendArtifactRevision(cur, `<h1>v${i}</h1>`, { label: `Build ${i}`, now: 1000 + i });
    }
    assert.equal(cur.revisions?.length, MAX_ARTIFACT_REVISIONS);
    assert.equal(cur.activeVersion, MAX_ARTIFACT_REVISIONS + 5);
    assert.equal(cur.revisions?.[0].version, 6);
    assert.equal(cur.revisions?.[cur.revisions.length - 1].version, MAX_ARTIFACT_REVISIONS + 5);
  });
});

describe('spatial critique pins', () => {
  it('clamps normalized coordinates and assigns sequential numbers', () => {
    assert.equal(clampPinRatio(-0.5), 0.03);
    assert.equal(clampPinRatio(1.4), 0.97);
    assert.equal(clampPinRatio(0.4234), 0.423);

    const pin1 = createCritiquePin([], {
      id: 'pin-1',
      workspaceId: 'ws-1',
      folderId: 'root:ws-1',
      itemId: 'web-1',
      rx: 0.25,
      ry: 0.12,
      body: '  Tighten hero headline tracking  ',
      now: 100,
    });
    assert.ok(pin1);
    assert.equal(pin1.number, 1);
    assert.equal(pin1.body, 'Tighten hero headline tracking');
    assert.equal(pin1.status, 'open');

    const pin2 = createCritiquePin([pin1], {
      id: 'pin-2',
      workspaceId: 'ws-1',
      itemId: 'web-1',
      rx: 0.8,
      ry: 0.6,
      body: 'Swap CTA button to obsidian monochrome',
      now: 200,
    });
    assert.ok(pin2);
    assert.equal(pin2.number, 2);

    // Rejects empty body
    assert.equal(
      createCritiquePin([pin1], { id: 'pin-3', workspaceId: 'ws-1', itemId: 'web-1', body: '   ' }),
      null,
    );
  });

  it('supports upsert, resolve with note, reopen, delete, and orphan pruning', () => {
    const p1 = createCritiquePin([], {
      id: 'pin-1',
      workspaceId: 'ws-1',
      itemId: 'web-1',
      body: 'Fix header contrast',
    })!;
    const p2 = createCritiquePin([p1], {
      id: 'pin-2',
      workspaceId: 'ws-1',
      itemId: 'card-1',
      body: 'Use tabular numerals',
    })!;

    let list = upsertCritiquePin([p1], p2);
    assert.equal(list.length, 2);

    const { next: afterResolve, resolved } = resolveCritiquePin(list, 'pin-1', 'Updated in v2', 500);
    assert.equal(resolved?.status, 'resolved');
    assert.equal(resolved?.resolutionNote, 'Updated in v2');
    assert.equal(resolved?.resolvedAt, 500);

    const { next: afterReopen, reopened } = reopenCritiquePin(afterResolve, 'pin-1');
    assert.equal(reopened?.status, 'open');
    assert.equal(reopened?.resolvedAt, undefined);

    const pruned = pruneOrphanComments(afterReopen, new Set(['web-1']));
    assert.deepEqual(
      pruned.map((p) => p.id),
      ['pin-1'],
    );

    const deleted = deleteCritiquePin(pruned, 'pin-1');
    assert.equal(deleted.length, 0);
  });

  it('formats crisp markdown for relic://canvas/comments', () => {
    const p1 = createCritiquePin([], {
      id: 'pin-1',
      workspaceId: 'ws-1',
      itemId: 'web-1',
      rx: 0.42,
      ry: 0.18,
      body: 'Make headline tighter',
    })!;
    const p2 = {
      ...createCritiquePin([p1], {
        id: 'pin-2',
        workspaceId: 'ws-1',
        itemId: 'web-1',
        rx: 0.7,
        ry: 0.8,
        body: 'Increase footer padding',
      })!,
      status: 'resolved' as const,
      resolutionNote: 'Shipped in v2',
    };

    const md = formatCritiqueMarkdown([p1, p2], [{ id: 'web-1', title: 'Landing Page' }]);
    assert.match(md, /Open pins: 1 \| Resolved: 1/);
    assert.match(md, /#1\*\* on \*\*Landing Page\*\* \(`web-1` @ 42%, 18%\)/);
    assert.match(md, /Make headline tighter/);
    assert.match(md, /Shipped in v2/);
  });
});
