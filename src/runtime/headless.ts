import { RelicRuntime } from './engine';
import { PermissionBroker } from './permissions';
import { SqliteRuntimeStorage } from './sqliteStorage';
import {
  HUMAN_UI_ACTOR,
  rootFolderId,
  type ActorIdentity,
  type CapabilityScope,
  type RuntimeDescriptor,
  type SpatialFolder,
  type SpatialObject,
  type Workspace,
} from './types';
import { DEFAULT_CAMERA } from '../core/camera';

export interface HeadlessWorkflowReport {
  ok: boolean;
  dbPath: string;
  workspaceId: string;
  initialDeniedCode: string;
  shellBlockedCode: string;
  taintedEscalationCode: string;
  createdObjectIds: string[];
  relationshipId: string;
  viewportHitCount: number;
  searchHitIds: string[];
  revisionConflictDetected: boolean;
  idempotentReplayVerified: boolean;
  lifecycleDecoupledVerified: boolean;
  undoRedoVerified: boolean;
  spatialFoldersVerified: boolean;
  scopedSearchVerified: boolean;
  resourceBudgetEvictionVerified: boolean;
  restartedObjectCount: number;
  restartedFolderCount: number;
  restartedRelationshipCount: number;
  auditCount: number;
  integrityOk: boolean;
  descriptorSummary: {
    runtimeVersion: RuntimeDescriptor['runtimeVersion'];
    authorizedCommandCount: number;
    privilegedOsExecutionAvailable: boolean;
  };
}

/** Real headless end-to-end agent workflow over RelicRuntime + SQLite WAL v4 (zero UI, zero LLM). */
export async function runHeadlessAgentWorkflow(options: { dbPath: string; blobDir?: string }): Promise<HeadlessWorkflowReport> {
  const agent: ActorIdentity = { id: 'agent-codex-session-1', kind: 'agent', label: 'Codex Spatial Collaborator' };
  const storage = new SqliteRuntimeStorage({ dbPath: options.dbPath, blobDir: options.blobDir });
  const runtime = new RelicRuntime({
    storage,
    permissions: new PermissionBroker({ osIsolationVerified: false }),
    resourceBudgets: { maxBrowserSurfaces: 1, maxActiveAgents: 2, maxLiveApps: 1 },
    isolationMode: 'node-local-no-os-sandbox',
  });
  await runtime.init();

  const now = Date.now();
  const workspaceId = 'ws-headless-collab';
  const ws: Workspace = { id: workspaceId, name: 'Headless Spatial Studio', camera: { ...DEFAULT_CAMERA }, revision: 0, createdAt: now, updatedAt: now };
  const wsRes = await runtime.dispatch({ type: 'workspace.create', actor: HUMAN_UI_ACTOR, workspace: ws });
  if (!wsRes.ok) throw new Error(`workspace.create failed: ${wsRes.error.message}`);

  const makeObj = (p: Partial<SpatialObject> & Pick<SpatialObject, 'id' | 'kind' | 'title' | 'bounds' | 'payload'>): SpatialObject => ({
    workspaceId, folderId: rootFolderId(workspaceId), note: '', tags: [], naturalWidth: p.bounds.width, naturalHeight: p.bounds.height, zIndex: 1,
    visualState: 'visible', executionState: 'idle', provenance: { capturedAt: now, archiveStatus: 'archived-local' },
    revision: 1, createdAt: now, updatedAt: now, ...p,
  });

  const deniedBeforeGrant = await runtime.dispatch({
    type: 'object.create', workspaceId, actor: agent,
    object: makeObj({ id: 'obj-unauthorized', kind: 'document', title: 'Should Be Denied', bounds: { x: 0, y: 0, width: 320, height: 220 }, payload: { kind: 'document', legacyKind: 'note' } }),
  });
  if (deniedBeforeGrant.ok) throw new Error('Expected default-deny before grant!');

  const scopes: CapabilityScope[] = ['workspace.read', 'workspace.write', 'object.create', 'object.move', 'object.update', 'object.lifecycle', 'relationship.write', 'history.undo'];
  const grantRes = await runtime.dispatch({ type: 'permission.grant', workspaceId, actor: HUMAN_UI_ACTOR, targetActorId: agent.id, scopes });
  if (!grantRes.ok) throw new Error(`permission.grant failed: ${grantRes.error.message}`);

  const descriptor = await runtime.describe(agent, workspaceId);

  const shellRes = await runtime.dispatch({ type: 'exec.shell', workspaceId, actor: agent, command: 'echo should-never-run' });
  if (shellRes.ok) throw new Error('Expected exec.shell to be blocked!');

  const taintedEscRes = await runtime.dispatch({
    type: 'permission.grant', workspaceId, actor: HUMAN_UI_ACTOR, targetActorId: agent.id, scopes: ['workspace.delete'],
    provenance: { source: 'untrusted-content', tainted: true, sourceObjectId: 'scraped-web-page' },
  });
  if (taintedEscRes.ok) throw new Error('Expected tainted privilege escalation to fail!');

  const refObj = makeObj({
    id: 'obj-ref-bauhaus', kind: 'web-preview', title: 'Dieter Rams Design Principles',
    note: 'Monochrome grid restraint and industrial clarity.', tags: ['design', 'monochrome', 'principles'],
    bounds: { x: 100, y: 120, width: 420, height: 300 }, naturalWidth: 1200, naturalHeight: 860, zIndex: 1, visualState: 'preview',
    provenance: { sourceUrl: 'https://vitsoe.com/gb/about/good-design', domain: 'vitsoe.com', capturedAt: now, archiveStatus: 'canonical-link' },
    payload: { kind: 'web-preview', legacyKind: 'website', url: 'https://vitsoe.com/gb/about/good-design', sandboxMode: 'snapshot-only' },
  });
  const sessionObj = makeObj({
    id: 'obj-session-codex', kind: 'agent-session', title: 'Codex Implementation Session',
    note: 'Implementing spatial design system from reference.', tags: ['codex', 'agent', 'implementation'],
    bounds: { x: 600, y: 120, width: 400, height: 280 }, zIndex: 2, executionState: 'running',
    payload: { kind: 'agent-session', provider: 'codex', protocol: 'acp', sessionId: 'sess-001', goal: 'Implement monochrome landing grid' },
  });
  const appObj = makeObj({
    id: 'obj-app-preview', kind: 'generated-app', title: 'Interactive Palette Studio',
    note: 'Sandboxed generated app derived from Dieter Rams reference.', tags: ['generated-app', 'palette', 'monochrome'],
    bounds: { x: 1080, y: 120, width: 440, height: 320 }, zIndex: 3, visualState: 'preview',
    payload: { kind: 'generated-app', entrySpec: 'relic://apps/palette-studio/v1', sandboxOrigin: 'opaque', grantedCapabilities: ['workspace.read'] },
  });

  const c1 = await runtime.dispatch({ type: 'object.create', workspaceId, actor: agent, object: refObj, idempotencyKey: 'create-ref-bauhaus' });
  if (!c1.ok) throw new Error(`Create ref failed: ${c1.error.message}`);
  const c1Replay = await runtime.dispatch({ type: 'object.create', workspaceId, actor: agent, object: refObj, idempotencyKey: 'create-ref-bauhaus' });
  const idempotentReplayVerified = c1Replay.ok && Boolean(c1Replay.idempotentReplay);
  const c2 = await runtime.dispatch({ type: 'object.create', workspaceId, actor: agent, object: sessionObj, idempotencyKey: 'create-session-codex' });
  const c3 = await runtime.dispatch({ type: 'object.create', workspaceId, actor: agent, object: appObj, idempotencyKey: 'create-app-preview' });
  if (!c2.ok || !c3.ok) throw new Error('Failed to create session or app object');

  // Spatial Folder + nested object + scoped search + resource eviction check
  const folderCreate = await runtime.dispatch<{ folder: SpatialFolder; portalObject?: SpatialObject }>({
    type: 'folder.create', workspaceId, actor: HUMAN_UI_ACTOR, name: 'Browser Research',
    camera: { x: 320, y: -140, z: 1.25 }, createPortal: true,
    portalBounds: { x: 100, y: 480, width: 280, height: 188 },
  });
  if (!folderCreate.ok) throw new Error(`folder.create failed: ${folderCreate.error.message}`);
  const subFolderId = folderCreate.data.folder.id;

  const nestedWebObj = makeObj({
    id: 'obj-web-nested', folderId: subFolderId, kind: 'web-preview', title: 'Swiss Grid Archive',
    note: 'Nested folder reference with distinct keyword helveticagrid.', tags: ['swiss', 'monochrome'],
    bounds: { x: 50, y: 50, width: 380, height: 260 }, zIndex: 1, visualState: 'preview',
    payload: { kind: 'web-preview', legacyKind: 'website', url: 'https://typographica.org', sandboxMode: 'snapshot-only' },
  });
  const cNested = await runtime.dispatch({ type: 'object.create', workspaceId, folderId: subFolderId, actor: agent, object: nestedWebObj });
  if (!cNested.ok) throw new Error(`Nested object.create failed: ${cNested.error.message}`);

  // Enforce maxBrowserSurfaces=1: activating nestedWebObj evicts refObj when refObj was interactive
  await runtime.dispatch({ type: 'object.setLifecycle', workspaceId, actor: agent, objectId: refObj.id, visualState: 'interactive' });
  const act2 = await runtime.dispatch<{ evictedLeases: Array<{ objectId: string }> }>({
    type: 'object.setLifecycle', workspaceId, actor: agent, objectId: nestedWebObj.id, visualState: 'interactive',
  });
  const resourceBudgetEvictionVerified = act2.ok && act2.data.evictedLeases.some((l) => l.objectId === refObj.id);

  const enterRes = await runtime.dispatch<{ folder: SpatialFolder; objects: SpatialObject[] }>({
    type: 'folder.enter', workspaceId, folderId: subFolderId, actor: HUMAN_UI_ACTOR,
  });
  const spatialFoldersVerified = enterRes.ok && enterRes.data.objects.length === 1 && enterRes.data.objects[0].id === nestedWebObj.id && enterRes.data.folder.camera.x === 320;

  const searchRootOnly = await runtime.querySearch(agent, workspaceId, 'helveticagrid', 20, { folderId: rootFolderId(workspaceId), scope: 'current' });
  const searchSubtree = await runtime.querySearch(agent, workspaceId, 'helveticagrid', 20, { folderId: rootFolderId(workspaceId), scope: 'subtree' });
  const scopedSearchVerified = searchRootOnly.ok && searchRootOnly.data.length === 0 && searchSubtree.ok && searchSubtree.data.length === 1 && searchSubtree.data[0].folderId === subFolderId;

  const relRes = await runtime.dispatch<{ relationship: { id: string } }>({
    type: 'relationship.create', workspaceId, actor: agent,
    relationship: { workspaceId, sourceId: appObj.id, targetId: refObj.id, kind: 'derived-from', metadata: { viaSessionId: sessionObj.id } },
  });
  if (!relRes.ok) throw new Error(`Relationship create failed: ${relRes.error.message}`);

  const vpRes = await runtime.queryViewport(agent, workspaceId, { x: 0, y: 0, width: 700, height: 500 }, { folderId: rootFolderId(workspaceId) });
  const searchRes = await runtime.querySearch(agent, workspaceId, 'monochrome');
  if (!vpRes.ok || !searchRes.ok) throw new Error('Viewport or FTS5 search query failed');

  const staleMove = await runtime.dispatch({ type: 'object.move', workspaceId, actor: agent, expectedRevision: 1, moves: [{ id: refObj.id, x: 999, y: 999 }] });
  const revisionConflictDetected = !staleMove.ok && staleMove.error.code === 'REVISION_CONFLICT';

  const qBeforeMove = await runtime.queryObjects(agent, workspaceId);
  if (!qBeforeMove.ok) throw new Error('queryObjects failed');
  const moveRes = await runtime.dispatch({ type: 'object.move', workspaceId, actor: agent, expectedRevision: qBeforeMove.data.revision, moves: [{ id: refObj.id, x: 240, y: 180 }] });
  if (!moveRes.ok) throw new Error('Valid move failed');

  const undoRes = await runtime.dispatch({ type: 'history.undo', workspaceId, actor: agent });
  const afterUndo = await runtime.queryObjects(agent, workspaceId);
  const redoRes = await runtime.dispatch({ type: 'history.redo', workspaceId, actor: agent });
  const afterRedo = await runtime.queryObjects(agent, workspaceId);
  const undoRedoVerified = undoRes.ok && redoRes.ok &&
    (afterUndo.ok ? afterUndo.data.objects.find((o) => o.id === refObj.id)?.bounds.x : -1) === 100 &&
    (afterRedo.ok ? afterRedo.data.objects.find((o) => o.id === refObj.id)?.bounds.x : -1) === 240;

  await runtime.dispatch({ type: 'object.setLifecycle', workspaceId, actor: agent, objectId: sessionObj.id, visualState: 'dormant' });
  const afterCull = await runtime.queryObjects(agent, workspaceId);
  const culled = afterCull.ok ? afterCull.data.objects.find((o) => o.id === sessionObj.id) : undefined;
  const lifecycleDecoupledVerified = culled?.visualState === 'dormant' && culled?.executionState === 'running';

  const integrity = await storage.checkIntegrity();
  await storage.close();

  const restarted = new SqliteRuntimeStorage({ dbPath: options.dbPath, blobDir: options.blobDir });
  await restarted.init();
  const restartedObjects = await restarted.listObjects(workspaceId);
  const restartedFolders = await restarted.listFolders(workspaceId);
  const restartedActiveFolder = await restarted.getActiveFolderId(workspaceId);
  const restartedRels = await restarted.listRelationships(workspaceId);
  const restartedAudits = await restarted.listAuditEntries(workspaceId, 500);
  const restartedIntegrity = await restarted.checkIntegrity();
  await restarted.close();

  return {
    ok: !deniedBeforeGrant.ok && !shellRes.ok && !taintedEscRes.ok && idempotentReplayVerified && revisionConflictDetected &&
      undoRedoVerified && lifecycleDecoupledVerified && spatialFoldersVerified && scopedSearchVerified &&
      resourceBudgetEvictionVerified && restartedActiveFolder === subFolderId &&
      restartedObjects.length === 5 && restartedFolders.length === 2 && restartedRels.length === 1 &&
      integrity.ok && restartedIntegrity.ok,
    dbPath: options.dbPath, workspaceId,
    initialDeniedCode: deniedBeforeGrant.error.code, shellBlockedCode: shellRes.error.code, taintedEscalationCode: taintedEscRes.error.code,
    createdObjectIds: [refObj.id, sessionObj.id, appObj.id, nestedWebObj.id], relationshipId: relRes.data.relationship.id,
    viewportHitCount: vpRes.data.length, searchHitIds: searchRes.data.map((h) => h.objectId),
    revisionConflictDetected, idempotentReplayVerified, lifecycleDecoupledVerified, undoRedoVerified,
    spatialFoldersVerified, scopedSearchVerified, resourceBudgetEvictionVerified,
    restartedObjectCount: restartedObjects.length, restartedFolderCount: restartedFolders.length,
    restartedRelationshipCount: restartedRels.length,
    auditCount: restartedAudits.length, integrityOk: integrity.ok && restartedIntegrity.ok,
    descriptorSummary: {
      runtimeVersion: descriptor.runtimeVersion,
      authorizedCommandCount: descriptor.commands.filter((c) => c.authorized).length,
      privilegedOsExecutionAvailable: descriptor.privilegedOsExecutionAvailable,
    },
  };
}
