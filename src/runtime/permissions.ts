import {
  makeRuntimeId, type ActorIdentity, type AuditEntry, type CapabilityScope,
  type CommandProvenance, type PermissionGrant, type RuntimeError,
  type RuntimeErrorCode, type SpatialObjectKind,
} from './types';

export interface PermissionCheckRequest {
  actor: ActorIdentity; workspaceId: string; folderId?: string; ancestorFolderIds?: readonly string[];
  requiredScope: CapabilityScope; objectKind?: SpatialObjectKind; provenance?: CommandProvenance;
  commandId: string; commandType: string; now?: number;
}

export type PermissionCheckResult = { allowed: true; grantId?: string } | { allowed: false; error: RuntimeError };

const OS_ISOLATION_SCOPES = new Set<CapabilityScope>(['exec.shell', 'fs.host']);
const TAINT_FORBIDDEN_SCOPES = new Set<CapabilityScope>(['permission.grant', 'exec.shell', 'fs.host', 'network.fetch', 'workspace.delete']);
const DEFAULT_HUMAN_SCOPES: readonly CapabilityScope[] = [
  'workspace.read', 'workspace.write', 'workspace.delete', 'object.create', 'object.move',
  'object.update', 'object.delete', 'object.lifecycle', 'relationship.write', 'history.undo',
  'job.enqueue', 'job.cancel', 'permission.grant', 'network.fetch',
];

export interface PermissionBrokerOptions {
  osIsolationVerified?: boolean;
  maxAuditEntries?: number;
  onAudit?: (entry: AuditEntry) => void;
}

const err = (code: RuntimeErrorCode, message: string, recoveryHints: string[], details?: Record<string, unknown>): RuntimeError =>
  ({ code, message, recoveryHints, details });

/** Deterministic, default-deny capability broker enforced outside any LLM (FINV-005..009). */
export class PermissionBroker {
  private readonly grants = new Map<string, PermissionGrant>();
  private readonly auditRing: AuditEntry[] = [];
  private readonly stoppedWorkspaces = new Set<string>();
  private globalStop = false;
  private readonly osIsolationVerified: boolean;
  private readonly maxAuditEntries: number;
  private readonly onAudit?: (entry: AuditEntry) => void;

  constructor(options: PermissionBrokerOptions = {}) {
    this.osIsolationVerified = Boolean(options.osIsolationVerified);
    this.maxAuditEntries = Math.max(64, options.maxAuditEntries ?? 2000);
    this.onAudit = options.onAudit;
  }

  isOsIsolationVerified = () => this.osIsolationVerified;

  grant(params: {
    actorId: string; workspaceId: string | '*'; folderId?: string | '*'; includeSubtree?: boolean;
    scopes: readonly CapabilityScope[]; objectKinds?: readonly SpatialObjectKind[]; grantedBy: ActorIdentity;
    expiresAt?: number; maxUses?: number; provenance?: CommandProvenance; now?: number;
  }): { ok: true; grant: PermissionGrant } | { ok: false; error: RuntimeError } {
    const now = params.now ?? Date.now();
    if (params.provenance?.tainted || params.provenance?.source === 'untrusted-content') {
      return { ok: false, error: err('TAINTED_PRIVILEGE_ESCALATION', 'Untrusted content cannot mint or widen capability grants.', ['Require untainted human confirmation before granting capabilities.']) };
    }
    if (params.grantedBy.kind === 'agent') {
      return { ok: false, error: err('PERMISSION_DENIED', `Agent "${params.grantedBy.id}" cannot mint capability grants.`, ['Ask the human user to issue a scoped grant explicitly.']) };
    }
    for (const scope of params.scopes) {
      if (OS_ISOLATION_SCOPES.has(scope) && !this.osIsolationVerified) {
        return { ok: false, error: err('ISOLATION_UNAVAILABLE', `Capability "${scope}" requires verified OS process sandboxing.`, ['Run Relic in a verified sandboxed native host first.']) };
      }
    }
    const grant: PermissionGrant = {
      id: makeRuntimeId('grant'), actorId: params.actorId, workspaceId: params.workspaceId,
      folderId: params.folderId, includeSubtree: params.includeSubtree,
      scopes: [...new Set(params.scopes)], objectKinds: params.objectKinds ? [...new Set(params.objectKinds)] : undefined,
      grantedBy: params.grantedBy.id, createdAt: now, expiresAt: params.expiresAt, maxUses: params.maxUses, usedCount: 0,
    };
    this.grants.set(grant.id, grant);
    return { ok: true, grant };
  }

  revokeGrant(grantId: string, now = Date.now()): boolean {
    const g = this.grants.get(grantId);
    if (!g || g.revokedAt !== undefined) return false;
    g.revokedAt = now;
    return true;
  }

  revokeAllForActor(actorId: string, now = Date.now()): number {
    let count = 0;
    for (const g of this.grants.values()) {
      if (g.actorId === actorId && g.revokedAt === undefined) { g.revokedAt = now; count += 1; }
    }
    return count;
  }

  listGrants(actorId?: string): PermissionGrant[] {
    return [...this.grants.values()]
      .filter((g) => !actorId || g.actorId === actorId)
      .map((g) => ({ ...g, scopes: [...g.scopes], objectKinds: g.objectKinds ? [...g.objectKinds] : undefined }));
  }

  triggerEmergencyStop(workspaceId: string | '*'): void {
    if (workspaceId === '*') this.globalStop = true;
    else this.stoppedWorkspaces.add(workspaceId);
  }

  clearEmergencyStop(workspaceId: string | '*'): void {
    if (workspaceId === '*') { this.globalStop = false; this.stoppedWorkspaces.clear(); }
    else this.stoppedWorkspaces.delete(workspaceId);
  }

  isEmergencyStopped = (workspaceId: string) => this.globalStop || this.stoppedWorkspaces.has(workspaceId);

  private isGrantLive(g: PermissionGrant, actorId: string, wsId: string | '*', now: number): boolean {
    if (g.actorId !== actorId || g.revokedAt !== undefined) return false;
    if (g.expiresAt !== undefined && now > g.expiresAt) return false;
    if (g.maxUses !== undefined && g.usedCount >= g.maxUses) return false;
    return wsId === '*' || g.workspaceId === '*' || g.workspaceId === wsId;
  }

  private matchesFolderScope(g: PermissionGrant, folderId?: string, ancestors?: readonly string[]): boolean {
    if (!g.folderId || g.folderId === '*') return true;
    if (!folderId) return false;
    if (g.folderId === folderId) return true;
    return Boolean(g.includeSubtree && ancestors?.includes(g.folderId));
  }

  getActiveScopes(actor: ActorIdentity, workspaceId: string | '*', now = Date.now(), folderId?: string, ancestors?: readonly string[]): CapabilityScope[] {
    if (actor.kind === 'human' || actor.kind === 'system') return [...DEFAULT_HUMAN_SCOPES];
    const scopes = new Set<CapabilityScope>();
    for (const g of this.grants.values()) {
      if (this.isGrantLive(g, actor.id, workspaceId, now) && this.matchesFolderScope(g, folderId, ancestors)) {
        for (const s of g.scopes) scopes.add(s);
      }
    }
    return [...scopes];
  }

  authorize(req: PermissionCheckRequest, consumeUse = true): PermissionCheckResult {
    const now = req.now ?? Date.now();
    const tainted = Boolean(req.provenance?.tainted || req.provenance?.source === 'untrusted-content');

    if (OS_ISOLATION_SCOPES.has(req.requiredScope) && !this.osIsolationVerified) {
      return { allowed: false, error: err('ISOLATION_UNAVAILABLE', `Capability "${req.requiredScope}" is disabled without verified OS isolation.`, ['Use structured Relic workspace commands instead of shell execution.'], { scope: req.requiredScope }) };
    }
    if (tainted && TAINT_FORBIDDEN_SCOPES.has(req.requiredScope)) {
      return { allowed: false, error: err('TAINTED_PRIVILEGE_ESCALATION', `Blocked privileged capability "${req.requiredScope}" from untrusted/tainted content.`, ['Separate untrusted content from privileged control flow and request explicit human approval.'], { scope: req.requiredScope, sourceObjectId: req.provenance?.sourceObjectId }) };
    }
    if (req.actor.kind === 'agent' && this.isEmergencyStopped(req.workspaceId)) {
      return { allowed: false, error: err('EMERGENCY_STOPPED', `Agent "${req.actor.id}" is halted by emergency stop on workspace "${req.workspaceId}".`, ['Await user inspection and explicit resume.']) };
    }
    if ((req.actor.kind === 'human' || req.actor.kind === 'system') && DEFAULT_HUMAN_SCOPES.includes(req.requiredScope)) {
      return { allowed: true };
    }
    for (const g of this.grants.values()) {
      if (!this.isGrantLive(g, req.actor.id, req.workspaceId, now) || !g.scopes.includes(req.requiredScope)) continue;
      if (!this.matchesFolderScope(g, req.folderId, req.ancestorFolderIds)) continue;
      if (req.objectKind && g.objectKinds?.length && !g.objectKinds.includes(req.objectKind)) continue;
      if (consumeUse) g.usedCount += 1;
      return { allowed: true, grantId: g.id };
    }
    return {
      allowed: false,
      error: err('PERMISSION_DENIED', `Actor "${req.actor.id}" lacks "${req.requiredScope}" on workspace "${req.workspaceId}"${req.folderId ? ` (folder "${req.folderId}")` : ''}.`, [`Request a scoped "${req.requiredScope}" grant from the user.`, 'Call runtime.describe(actor) to inspect authorized commands.'], { actorId: req.actor.id, workspaceId: req.workspaceId, folderId: req.folderId, requiredScope: req.requiredScope, objectKind: req.objectKind }),
    };
  }

  recordAudit(entry: Omit<AuditEntry, 'id' | 'createdAt'> & { id?: string; createdAt?: number }): AuditEntry {
    const full: AuditEntry = { ...entry, id: entry.id ?? makeRuntimeId('audit'), details: { ...entry.details }, createdAt: entry.createdAt ?? Date.now() };
    this.auditRing.push(full);
    if (this.auditRing.length > this.maxAuditEntries) this.auditRing.shift();
    this.onAudit?.(full);
    return full;
  }

  getAuditLog = (limit = 100): AuditEntry[] =>
    limit <= 0 ? [] : this.auditRing.slice(-limit).map((e) => ({ ...e, details: { ...e.details } }));

  static defaultRecoveryPolicy(): Record<RuntimeErrorCode, string> {
    return {
      VALIDATION_ERROR: 'Fix malformed fields per runtime.describe() and retry.',
      NOT_FOUND: 'Query workspace objects/relationships/folders to verify IDs before retrying.',
      PERMISSION_DENIED: 'Request an explicit workspace or folder-scoped grant from the human user.',
      TAINTED_PRIVILEGE_ESCALATION: 'Never invoke privileged scopes from untrusted content; ask the human directly.',
      ISOLATION_UNAVAILABLE: 'Privileged OS execution requires a verified native sandbox host.',
      REVISION_CONFLICT: 'Reload workspace revision/objects and retry with updated expectedRevision.',
      STORAGE_ERROR: 'Inspect local storage health; prior workspace state remains intact.',
      QUEUE_FULL: 'Wait for active background jobs to drain or cancel redundant jobs.',
      CANCELLED: 'Operation was cancelled cleanly.',
      EMERGENCY_STOPPED: 'Agent execution is paused by user emergency stop; await explicit resume.',
      MIGRATION_FAILED: 'Backup validation/migration failed safely with zero partial mutation.',
      RESOURCE_BUDGET_EXCEEDED: 'Unpin or hibernate an inactive live surface/agent, or increase the configured resource budget.',
    };
  }
}
