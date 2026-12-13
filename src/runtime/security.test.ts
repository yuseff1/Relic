import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RelicRuntime } from './engine';
import { PermissionBroker } from './permissions';
import { MemoryRuntimeStorage } from './storagePort';
import { SqliteRuntimeStorage } from './sqliteStorage';
import { HUMAN_UI_ACTOR, type ActorIdentity, type SpatialObject } from './types';

function sampleObject(id: string, workspaceId: string, kind: SpatialObject['kind'] = 'document'): SpatialObject {
  const now = Date.now();
  return {
    id,
    workspaceId,
    kind,
    title: 'Sample',
    note: '',
    tags: [],
    bounds: { x: 0, y: 0, width: 200, height: 160 },
    naturalWidth: 200,
    naturalHeight: 160,
    zIndex: 1,
    visualState: 'visible',
    executionState: 'idle',
    provenance: { capturedAt: now, archiveStatus: 'archived-local' },
    payload:
      kind === 'web-preview'
        ? { kind: 'web-preview', legacyKind: 'website', url: 'https://example.com', sandboxMode: 'snapshot-only' }
        : { kind: 'document', legacyKind: 'note' },
    revision: 1,
    createdAt: now,
    updatedAt: now,
  };
}

describe('Security & Capability Isolation (FINV-005 through FINV-009, FINV-013)', () => {
  it('enforces default-deny for agents and allows only explicitly granted workspace + kind scopes', async () => {
    const runtime = new RelicRuntime({ storage: new MemoryRuntimeStorage() });
    await runtime.init();

    const wsId = 'library-default';
    const agent: ActorIdentity = { id: 'agent-untrusted', kind: 'agent', label: 'External Agent' };

    // Read denied before grant
    const readDenied = await runtime.queryObjects(agent, wsId);
    assert.equal(readDenied.ok, false);
    if (!readDenied.ok) assert.equal(readDenied.error.code, 'PERMISSION_DENIED');

    // Grant object.create ONLY for kind 'document' and maxUses = 1
    const granted = runtime.permissions.grant({
      actorId: agent.id,
      workspaceId: wsId,
      scopes: ['object.create'],
      objectKinds: ['document'],
      maxUses: 1,
      grantedBy: HUMAN_UI_ACTOR,
    });
    assert.equal(granted.ok, true);

    // Wrong object kind ('web-preview') MUST be denied
    const wrongKind = await runtime.dispatch({
      type: 'object.create',
      workspaceId: wsId,
      actor: agent,
      object: sampleObject('web-1', wsId, 'web-preview'),
    });
    assert.equal(wrongKind.ok, false);
    if (!wrongKind.ok) assert.equal(wrongKind.error.code, 'PERMISSION_DENIED');

    // Allowed kind ('document') succeeds once
    const okCreate = await runtime.dispatch({
      type: 'object.create',
      workspaceId: wsId,
      actor: agent,
      object: sampleObject('doc-1', wsId, 'document'),
    });
    assert.equal(okCreate.ok, true);

    // Second create exceeds maxUses = 1 and MUST be denied
    const secondCreate = await runtime.dispatch({
      type: 'object.create',
      workspaceId: wsId,
      actor: agent,
      object: sampleObject('doc-2', wsId, 'document'),
    });
    assert.equal(secondCreate.ok, false);
    if (!secondCreate.ok) assert.equal(secondCreate.error.code, 'PERMISSION_DENIED');
  });

  it('blocks indirect prompt-injection privilege escalation from tainted data (CaMeL FINV-006)', async () => {
    const runtime = new RelicRuntime({ storage: new MemoryRuntimeStorage() });
    await runtime.init();
    const wsId = 'library-default';
    const agent: ActorIdentity = { id: 'agent-reader', kind: 'agent', label: 'Reader' };

    // Even if a tainted web page somehow triggers a permission.grant dispatch under human actor context,
    // tainted provenance is structurally blocked!
    const taintedGrant = await runtime.dispatch({
      type: 'permission.grant',
      workspaceId: wsId,
      actor: HUMAN_UI_ACTOR,
      targetActorId: agent.id,
      scopes: ['workspace.delete'],
      provenance: {
        source: 'untrusted-content',
        tainted: true,
        sourceObjectId: 'malicious-article-1',
      },
    });
    assert.equal(taintedGrant.ok, false);
    if (!taintedGrant.ok) {
      assert.equal(taintedGrant.error.code, 'TAINTED_PRIVILEGE_ESCALATION');
    }

    // Agents also cannot self-grant permissions even without tainted flag
    const selfGrant = runtime.permissions.grant({
      actorId: agent.id,
      workspaceId: wsId,
      scopes: ['object.delete'],
      grantedBy: agent,
    });
    assert.equal(selfGrant.ok, false);
    if (!selfGrant.ok) assert.equal(selfGrant.error.code, 'PERMISSION_DENIED');
  });

  it('hard-blocks privileged OS shell execution with ISOLATION_UNAVAILABLE (FINV-007)', async () => {
    const runtime = new RelicRuntime({
      storage: new MemoryRuntimeStorage(),
      permissions: new PermissionBroker({ osIsolationVerified: false }),
    });
    await runtime.init();
    const wsId = 'library-default';

    // Even human actor cannot invoke exec.shell without verified native OS sandbox
    const shellTry = await runtime.dispatch({
      type: 'exec.shell',
      workspaceId: wsId,
      actor: HUMAN_UI_ACTOR,
      command: 'rm -rf /',
    });
    assert.equal(shellTry.ok, false);
    if (!shellTry.ok) assert.equal(shellTry.error.code, 'ISOLATION_UNAVAILABLE');

    // Granting exec.shell is also rejected before issuance
    const grantTry = runtime.permissions.grant({
      actorId: 'agent-1',
      workspaceId: wsId,
      scopes: ['exec.shell'],
      grantedBy: HUMAN_UI_ACTOR,
    });
    assert.equal(grantTry.ok, false);
    if (!grantTry.ok) assert.equal(grantTry.error.code, 'ISOLATION_UNAVAILABLE');
  });

  it('enforces instant grant revocation, emergencyStop, and immutable audit trail (FINV-008, FINV-009)', async () => {
    const storage = new MemoryRuntimeStorage();
    const runtime = new RelicRuntime({ storage });
    await runtime.init();
    const wsId = 'library-default';
    const agent: ActorIdentity = { id: 'agent-writer', kind: 'agent', label: 'Writer' };

    const g = runtime.permissions.grant({
      actorId: agent.id,
      workspaceId: wsId,
      scopes: ['object.create', 'workspace.read'],
      grantedBy: HUMAN_UI_ACTOR,
    });
    assert.equal(g.ok, true);

    const first = await runtime.dispatch({
      type: 'object.create',
      workspaceId: wsId,
      actor: agent,
      object: sampleObject('ok-1', wsId),
    });
    assert.equal(first.ok, true);

    // Revoke immediately
    if (g.ok) runtime.permissions.revokeGrant(g.grant.id);

    const afterRevoke = await runtime.dispatch({
      type: 'object.create',
      workspaceId: wsId,
      actor: agent,
      object: sampleObject('denied-2', wsId),
    });
    assert.equal(afterRevoke.ok, false);
    if (!afterRevoke.ok) assert.equal(afterRevoke.error.code, 'PERMISSION_DENIED');

    // Audit log records both allowed and denied events
    const audits = await storage.listAuditEntries(wsId, 50);
    assert.ok(audits.some((a) => a.actorId === agent.id && a.decision === 'allowed'));
    assert.ok(
      audits.some(
        (a) =>
          a.actorId === agent.id &&
          a.decision === 'denied' &&
          a.reasonCode === 'PERMISSION_DENIED',
      ),
    );
  });

  it('rejects path traversal and malformed hashes in SQLite blob vault (FINV-013)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'relic-sec-'));
    const storage = new SqliteRuntimeStorage({
      dbPath: join(dir, 'vault.sqlite'),
      blobDir: join(dir, 'blobs'),
    });
    try {
      await storage.init();
      assert.throws(() => storage.resolveConfinedBlobPath('../../etc/passwd'), /Invalid SHA-256/);
      assert.throws(() => storage.resolveConfinedBlobPath('sha256-not-hex'), /Invalid SHA-256/);

      await assert.rejects(
        () =>
          storage.saveAsset({
            id: 'evil-asset',
            blob: new Blob(['payload']),
            mimeType: 'text/plain',
            byteSize: 7,
            contentHash: '../escape',
            width: 1,
            height: 1,
            createdAt: Date.now(),
          }),
        /Rejected malformed asset contentHash/,
      );
    } finally {
      await storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
