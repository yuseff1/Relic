export type ResourceCategory =
  | 'live-app'
  | 'browser-surface'
  | 'active-agent'
  | 'live-terminal'
  | 'playing-video'
  | 'decoded-media';

export interface ResourceBudgetConfig {
  maxLiveApps: number;
  maxBrowserSurfaces: number;
  maxActiveAgents: number;
  maxLiveTerminals: number;
  maxPlayingVideos: number;
  maxDecodedMediaMB: number;
  maxConcurrentBackgroundJobs: number;
  maxQueuedBackgroundJobs: number;
}

export const DEFAULT_RESOURCE_BUDGETS: Readonly<ResourceBudgetConfig> = {
  maxLiveApps: 2,
  maxBrowserSurfaces: 2,
  maxActiveAgents: 3,
  maxLiveTerminals: 3,
  maxPlayingVideos: 1,
  maxDecodedMediaMB: 256,
  maxConcurrentBackgroundJobs: 2,
  maxQueuedBackgroundJobs: 16,
};

export interface ResourceLease {
  objectId: string;
  workspaceId: string;
  folderId: string;
  category: ResourceCategory;
  bytes: number;
  pinned: boolean;
  acquiredAt: number;
  lastUsedAt: number;
}

export interface ResourceUsageSnapshot {
  budgets: ResourceBudgetConfig;
  counts: Record<Exclude<ResourceCategory, 'decoded-media'>, number>;
  decodedMediaBytes: number;
  decodedMediaMB: number;
  activeLeases: ResourceLease[];
}

export type AcquireLeaseResult =
  | { ok: true; lease: ResourceLease; evicted: ResourceLease[] }
  | { ok: false; reason: string; category: ResourceCategory; limit: number };

const clampInt = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : fallback;
  return Math.max(min, Math.min(max, n));
};

export function normalizeResourceBudgets(input?: Partial<ResourceBudgetConfig>, base: ResourceBudgetConfig = DEFAULT_RESOURCE_BUDGETS): ResourceBudgetConfig {
  return {
    maxLiveApps: clampInt(input?.maxLiveApps, base.maxLiveApps, 0, 32),
    maxBrowserSurfaces: clampInt(input?.maxBrowserSurfaces, base.maxBrowserSurfaces, 0, 32),
    maxActiveAgents: clampInt(input?.maxActiveAgents, base.maxActiveAgents, 0, 32),
    maxLiveTerminals: clampInt(input?.maxLiveTerminals, base.maxLiveTerminals, 0, 32),
    maxPlayingVideos: clampInt(input?.maxPlayingVideos, base.maxPlayingVideos, 0, 16),
    maxDecodedMediaMB: clampInt(input?.maxDecodedMediaMB, base.maxDecodedMediaMB, 16, 4096),
    maxConcurrentBackgroundJobs: clampInt(input?.maxConcurrentBackgroundJobs, base.maxConcurrentBackgroundJobs, 1, 16),
    maxQueuedBackgroundJobs: clampInt(input?.maxQueuedBackgroundJobs, base.maxQueuedBackgroundJobs, 1, 256),
  };
}

const leaseKey = (category: ResourceCategory, objectId: string) => `${category}:${objectId}`;

/**
 * Deterministic, configurable resource budget governor.
 * Enforces bounded active applications, browser surfaces, agents, terminals,
 * video playback, and decoded media bytes across Spatial Folders.
 * Eviction prefers inactive folders first, then LRU unpinned items in the active folder.
 */
export class ResourceGovernor {
  private budgets: ResourceBudgetConfig;
  private readonly leases = new Map<string, ResourceLease>();
  private readonly activeFolderByWorkspace = new Map<string, string>();
  private readonly nowFn: () => number;

  constructor(initialBudgets?: Partial<ResourceBudgetConfig>, nowFn: () => number = () => Date.now()) {
    this.budgets = normalizeResourceBudgets(initialBudgets);
    this.nowFn = nowFn;
  }

  getBudgets = (): ResourceBudgetConfig => ({ ...this.budgets });

  setActiveFolder(workspaceId: string, folderId: string): ResourceLease[] {
    const prev = this.activeFolderByWorkspace.get(workspaceId);
    this.activeFolderByWorkspace.set(workspaceId, folderId);
    if (!prev || prev === folderId) return [];
    // Immediately demote unpinned visual/playback leases from the leaving folder so the active canvas stays lean.
    const evicted: ResourceLease[] = [];
    for (const [k, lease] of this.leases) {
      if (lease.workspaceId !== workspaceId || lease.folderId !== prev || lease.pinned) continue;
      if (lease.category === 'browser-surface' || lease.category === 'playing-video' || lease.category === 'decoded-media' || lease.category === 'live-app') {
        this.leases.delete(k);
        evicted.push({ ...lease });
      }
    }
    return evicted;
  }

  updateBudgets(patch: Partial<ResourceBudgetConfig>): { budgets: ResourceBudgetConfig; evicted: ResourceLease[] } {
    this.budgets = normalizeResourceBudgets(patch, this.budgets);
    const evicted: ResourceLease[] = [];
    const categories: ResourceCategory[] = ['live-app', 'browser-surface', 'active-agent', 'live-terminal', 'playing-video', 'decoded-media'];
    for (const cat of categories) {
      evicted.push(...this.evictToFit(cat, 0));
    }
    return { budgets: this.getBudgets(), evicted };
  }

  limitFor(category: ResourceCategory): number {
    switch (category) {
      case 'live-app': return this.budgets.maxLiveApps;
      case 'browser-surface': return this.budgets.maxBrowserSurfaces;
      case 'active-agent': return this.budgets.maxActiveAgents;
      case 'live-terminal': return this.budgets.maxLiveTerminals;
      case 'playing-video': return this.budgets.maxPlayingVideos;
      case 'decoded-media': return this.budgets.maxDecodedMediaMB * 1024 * 1024;
    }
  }

  acquire(params: {
    objectId: string;
    workspaceId: string;
    folderId: string;
    category: ResourceCategory;
    bytes?: number;
    pinned?: boolean;
  }): AcquireLeaseResult {
    const now = this.nowFn();
    const key = leaseKey(params.category, params.objectId);
    const bytes = params.category === 'decoded-media' ? Math.max(0, Math.floor(params.bytes ?? 0)) : 0;
    const existing = this.leases.get(key);
    const limit = this.limitFor(params.category);

    if (params.category === 'decoded-media') {
      if (bytes > limit) {
        return { ok: false, reason: `Decoded media (${Math.ceil(bytes / (1024 * 1024))} MB) exceeds configured maxDecodedMediaMB (${this.budgets.maxDecodedMediaMB} MB).`, category: params.category, limit };
      }
    } else if (limit <= 0) {
      return { ok: false, reason: `Budget for "${params.category}" is set to 0.`, category: params.category, limit };
    }

    if (existing) {
      const deltaBytes = bytes - existing.bytes;
      const evicted = deltaBytes > 0 ? this.evictToFit(params.category, deltaBytes, key) : [];
      if (params.category === 'decoded-media' && this.currentUsage(params.category) + deltaBytes > limit) {
        return { ok: false, reason: `Insufficient unpinned decoded media budget for "${params.objectId}".`, category: params.category, limit };
      }
      existing.bytes = bytes;
      existing.folderId = params.folderId;
      existing.pinned = params.pinned ?? existing.pinned;
      existing.lastUsedAt = now;
      return { ok: true, lease: { ...existing }, evicted };
    }

    const needed = params.category === 'decoded-media' ? bytes : 1;
    const evicted = this.evictToFit(params.category, needed);
    if (this.currentUsage(params.category) + needed > limit) {
      return {
        ok: false,
        reason: `Resource budget exhausted for "${params.category}" (cap=${params.category === 'decoded-media' ? `${this.budgets.maxDecodedMediaMB}MB` : limit}; remaining leases are pinned).`,
        category: params.category,
        limit,
      };
    }

    const lease: ResourceLease = {
      objectId: params.objectId,
      workspaceId: params.workspaceId,
      folderId: params.folderId,
      category: params.category,
      bytes,
      pinned: Boolean(params.pinned),
      acquiredAt: now,
      lastUsedAt: now,
    };
    this.leases.set(key, lease);
    return { ok: true, lease: { ...lease }, evicted };
  }

  touch(objectId: string, category?: ResourceCategory): void {
    const now = this.nowFn();
    for (const lease of this.leases.values()) {
      if (lease.objectId === objectId && (!category || lease.category === category)) lease.lastUsedAt = now;
    }
  }

  release(objectId: string, category?: ResourceCategory): number {
    let released = 0;
    for (const [k, lease] of this.leases) {
      if (lease.objectId === objectId && (!category || lease.category === category)) {
        this.leases.delete(k);
        released += 1;
      }
    }
    return released;
  }

  releaseFolder(workspaceId: string, folderId: string): ResourceLease[] {
    const removed: ResourceLease[] = [];
    for (const [k, lease] of this.leases) {
      if (lease.workspaceId === workspaceId && lease.folderId === folderId) {
        this.leases.delete(k);
        removed.push({ ...lease });
      }
    }
    return removed;
  }

  getSnapshot(): ResourceUsageSnapshot {
    const counts: Record<Exclude<ResourceCategory, 'decoded-media'>, number> = {
      'live-app': 0, 'browser-surface': 0, 'active-agent': 0, 'live-terminal': 0, 'playing-video': 0,
    };
    let decodedMediaBytes = 0;
    const activeLeases: ResourceLease[] = [];
    for (const lease of this.leases.values()) {
      activeLeases.push({ ...lease });
      if (lease.category === 'decoded-media') decodedMediaBytes += lease.bytes;
      else counts[lease.category] += 1;
    }
    return {
      budgets: this.getBudgets(),
      counts,
      decodedMediaBytes,
      decodedMediaMB: Number((decodedMediaBytes / (1024 * 1024)).toFixed(2)),
      activeLeases,
    };
  }

  private currentUsage(category: ResourceCategory): number {
    let sum = 0;
    for (const lease of this.leases.values()) {
      if (lease.category !== category) continue;
      sum += category === 'decoded-media' ? lease.bytes : 1;
    }
    return sum;
  }

  private evictToFit(category: ResourceCategory, needed: number, protectKey?: string): ResourceLease[] {
    const limit = this.limitFor(category);
    let usage = this.currentUsage(category);
    if (usage + needed <= limit) return [];

    // Prefer evicting leases in INACTIVE folders first, then oldest lastUsedAt in the active folder.
    const candidates: Array<{ key: string; lease: ResourceLease; isInactiveFolder: boolean }> = [];
    for (const [key, lease] of this.leases) {
      if (lease.category !== category || lease.pinned || key === protectKey) continue;
      const activeFolder = this.activeFolderByWorkspace.get(lease.workspaceId);
      const isInactiveFolder = Boolean(activeFolder && lease.folderId !== activeFolder);
      candidates.push({ key, lease, isInactiveFolder });
    }
    candidates.sort((a, b) => {
      if (a.isInactiveFolder !== b.isInactiveFolder) return a.isInactiveFolder ? -1 : 1;
      return a.lease.lastUsedAt - b.lease.lastUsedAt || a.lease.acquiredAt - b.lease.acquiredAt || a.key.localeCompare(b.key);
    });

    const evicted: ResourceLease[] = [];
    for (const c of candidates) {
      if (usage + needed <= limit) break;
      this.leases.delete(c.key);
      usage -= category === 'decoded-media' ? c.lease.bytes : 1;
      evicted.push({ ...c.lease });
    }
    return evicted;
  }
}

export type SchedulerLane = 'human-interactive' | 'visible-decode' | 'agent-event' | 'background-index' | 'maintenance-gc';
export type HumanInteractionKind = 'pan' | 'zoom' | 'drag' | 'typing';

const LANE_PRIORITY: Record<SchedulerLane, number> = {
  'human-interactive': 0,
  'visible-decode': 1,
  'agent-event': 2,
  'background-index': 3,
  'maintenance-gc': 4,
};

export interface ScheduledTask {
  id: string;
  lane: SchedulerLane;
  label: string;
  enqueuedAt: number;
  estimatedMs: number;
  run: () => void | Promise<void>;
}

export interface SchedulerStats {
  humanInteracting: boolean;
  activeInteractions: HumanInteractionKind[];
  queuedCount: number;
  executedByLane: Record<SchedulerLane, number>;
  humanPreemptions: number;
  deferredSlices: number;
}

/**
 * Human-First Priority Scheduler:
 * Guarantees human canvas pan/zoom/drag/typing NEVER queues behind background indexing,
 * media decoding, agent event bursts, or maintenance GC.
 */
export class HumanFirstScheduler {
  private readonly activeInteractions = new Set<HumanInteractionKind>();
  private lastHumanEndMs = -Infinity;
  private readonly settleWindowMs: number;
  private readonly nowFn: () => number;
  private readonly queue: ScheduledTask[] = [];
  private seq = 0;
  private humanPreemptions = 0;
  private deferredSlices = 0;
  private readonly executedByLane: Record<SchedulerLane, number> = {
    'human-interactive': 0, 'visible-decode': 0, 'agent-event': 0, 'background-index': 0, 'maintenance-gc': 0,
  };

  constructor(options: { settleWindowMs?: number; nowFn?: () => number } = {}) {
    this.settleWindowMs = Math.max(0, options.settleWindowMs ?? 120);
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  beginHumanInteraction(kind: HumanInteractionKind): void {
    const wasIdle = this.activeInteractions.size === 0;
    this.activeInteractions.add(kind);
    if (wasIdle && this.queue.length > 0) this.humanPreemptions += 1;
  }

  endHumanInteraction(kind?: HumanInteractionKind): void {
    if (kind) this.activeInteractions.delete(kind);
    else this.activeInteractions.clear();
    if (this.activeInteractions.size === 0) this.lastHumanEndMs = this.nowFn();
  }

  isHumanInteracting(now = this.nowFn()): boolean {
    if (this.activeInteractions.size > 0) return true;
    return now - this.lastHumanEndMs < this.settleWindowMs;
  }

  schedule(params: { lane: SchedulerLane; label: string; estimatedMs?: number; run: () => void | Promise<void> }): { id: string; executedImmediately: boolean } {
    const id = `sched-${++this.seq}`;
    if (params.lane === 'human-interactive') {
      this.executedByLane['human-interactive'] += 1;
      void params.run();
      return { id, executedImmediately: true };
    }
    this.queue.push({
      id,
      lane: params.lane,
      label: params.label,
      enqueuedAt: this.nowFn(),
      estimatedMs: Math.max(0.1, params.estimatedMs ?? 1),
      run: params.run,
    });
    this.queue.sort((a, b) => LANE_PRIORITY[a.lane] - LANE_PRIORITY[b.lane] || a.enqueuedAt - b.enqueuedAt);
    return { id, executedImmediately: false };
  }

  /**
   * Executes queued non-human tasks within a strict frame time slice (`budgetMs`).
   * Yields immediately with zero work if human interaction is active or still settling.
   */
  async drainIdleSlice(budgetMs = 4): Promise<{ executedIds: string[]; deferred: boolean }> {
    const now = this.nowFn();
    if (this.isHumanInteracting(now)) {
      if (this.queue.length > 0) this.deferredSlices += 1;
      return { executedIds: [], deferred: true };
    }
    const executedIds: string[] = [];
    let spentMs = 0;
    while (this.queue.length > 0) {
      if (this.isHumanInteracting(this.nowFn())) {
        this.deferredSlices += 1;
        return { executedIds, deferred: true };
      }
      const next = this.queue[0];
      if (executedIds.length > 0 && spentMs + next.estimatedMs > budgetMs) break;
      this.queue.shift();
      const t0 = this.nowFn();
      await next.run();
      const elapsed = Math.max(next.estimatedMs, this.nowFn() - t0);
      spentMs += elapsed;
      this.executedByLane[next.lane] += 1;
      executedIds.push(next.id);
    }
    return { executedIds, deferred: false };
  }

  clearQueued(lane?: SchedulerLane): number {
    if (!lane) { const n = this.queue.length; this.queue.length = 0; return n; }
    let removed = 0;
    for (let i = this.queue.length - 1; i >= 0; i--) {
      if (this.queue[i].lane === lane) { this.queue.splice(i, 1); removed += 1; }
    }
    return removed;
  }

  getStats(): SchedulerStats {
    return {
      humanInteracting: this.isHumanInteracting(),
      activeInteractions: [...this.activeInteractions],
      queuedCount: this.queue.length,
      executedByLane: { ...this.executedByLane },
      humanPreemptions: this.humanPreemptions,
      deferredSlices: this.deferredSlices,
    };
  }
}
