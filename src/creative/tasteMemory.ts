import type { CapabilityPayloadRecord, CreativeDirectionSpec, DetailQuality } from '../types/relic';

export type TasteScope = 'folder' | 'workspace' | 'global';

export interface TasteRule {
  id: string;
  status: 'confirmed';
  scope: TasteScope;
  folderId?: string;
  dimension: DetailQuality;
  statement: string;
  /** Structured constraint applied deterministically during synthesis. */
  constraint: {
    displayFamily?: 'sans' | 'serif' | 'mono';
    gridPreset?: 'asymmetric-swiss' | 'centered-monolith' | 'split-editorial';
    frameStyle?: 'hairline' | 'inset' | 'full-bleed';
    minRestraint?: number;
    preferredBackground?: string;
    preferredAccent?: string;
    minScaleRatio?: number;
    minPaddingRatio?: number;
  };
  provenance: {
    sourceReferenceIds: string[];
    regionIds?: string[];
    createdFromDirectionId?: string;
  };
  createdAt: number;
  updatedAt: number;
}

export interface TasteSignal {
  id: string;
  status: 'inferred';
  polarity: 'positive' | 'negative';
  dimension: DetailQuality;
  summary: string;
  directionId: string;
  folderId?: string;
  sourceReferenceIds: string[];
  suggestedConstraint: TasteRule['constraint'];
  createdAt: number;
}

export interface TasteMemoryLedger {
  schemaVersion: 1;
  workspaceId: string;
  confirmedRules: TasteRule[];
  inferredSignals: TasteSignal[];
  updatedAt: number;
}

export const tasteMemoryPayloadId = (workspaceId: string): string => `taste-memory:${workspaceId}`;

export function createEmptyTasteLedger(workspaceId: string): TasteMemoryLedger {
  return {
    schemaVersion: 1,
    workspaceId,
    confirmedRules: [],
    inferredSignals: [],
    updatedAt: Date.now(),
  };
}

export interface TasteStoragePort {
  getCapabilityPayload<TPayload = unknown>(payloadId: string): Promise<CapabilityPayloadRecord<TPayload> | null>;
  putCapabilityPayload<TPayload = unknown>(record: CapabilityPayloadRecord<TPayload>): Promise<void>;
}

const makeTasteId = (prefix: string) =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? `${prefix}-${crypto.randomUUID().slice(0, 8)}`
    : `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export async function loadTasteLedger(
  storage: TasteStoragePort,
  workspaceId: string,
): Promise<TasteMemoryLedger> {
  const existing = await storage.getCapabilityPayload<TasteMemoryLedger>(tasteMemoryPayloadId(workspaceId));
  if (!existing || !existing.data || existing.data.schemaVersion !== 1) {
    return createEmptyTasteLedger(workspaceId);
  }
  return {
    schemaVersion: 1,
    workspaceId,
    confirmedRules: Array.isArray(existing.data.confirmedRules)
      ? existing.data.confirmedRules.map((r) => ({
          ...r,
          constraint: { ...r.constraint },
          provenance: { ...r.provenance, sourceReferenceIds: [...r.provenance.sourceReferenceIds] },
        }))
      : [],
    inferredSignals: Array.isArray(existing.data.inferredSignals)
      ? existing.data.inferredSignals.map((s) => ({
          ...s,
          sourceReferenceIds: [...s.sourceReferenceIds],
          suggestedConstraint: { ...s.suggestedConstraint },
        }))
      : [],
    updatedAt: existing.data.updatedAt || existing.updatedAt,
  };
}

export async function saveTasteLedger(
  storage: TasteStoragePort,
  ledger: TasteMemoryLedger,
): Promise<TasteMemoryLedger> {
  const now = Date.now();
  const next: TasteMemoryLedger = { ...ledger, updatedAt: now };
  const record: CapabilityPayloadRecord<TasteMemoryLedger> = {
    id: tasteMemoryPayloadId(ledger.workspaceId),
    itemId: '__workspace__',
    workspaceId: ledger.workspaceId,
    capabilityType: 'creative-intelligence',
    schemaVersion: 1,
    data: next,
    createdAt: now,
    updatedAt: now,
  };
  await storage.putCapabilityPayload(record);
  return next;
}

/**
 * Explicitly confirms a user-approved Taste Memory rule.
 * Confirmed rules are NEVER silently created without explicit user action.
 */
export function addConfirmedRule(
  ledger: TasteMemoryLedger,
  input: {
    scope: TasteScope;
    folderId?: string;
    dimension: DetailQuality;
    statement: string;
    constraint: TasteRule['constraint'];
    sourceReferenceIds: string[];
    regionIds?: string[];
    createdFromDirectionId?: string;
  },
): TasteMemoryLedger {
  const now = Date.now();
  const statement = input.statement.trim();
  if (!statement) return ledger;
  const rule: TasteRule = {
    id: makeTasteId('taste'),
    status: 'confirmed',
    scope: input.scope,
    folderId: input.scope === 'folder' ? input.folderId : undefined,
    dimension: input.dimension,
    statement,
    constraint: { ...input.constraint },
    provenance: {
      sourceReferenceIds: [...new Set(input.sourceReferenceIds)],
      regionIds: input.regionIds?.length ? [...new Set(input.regionIds)] : undefined,
      createdFromDirectionId: input.createdFromDirectionId,
    },
    createdAt: now,
    updatedAt: now,
  };
  return {
    ...ledger,
    confirmedRules: [...ledger.confirmedRules, rule],
    updatedAt: now,
  };
}

export function updateConfirmedRule(
  ledger: TasteMemoryLedger,
  ruleId: string,
  patch: Partial<Pick<TasteRule, 'statement' | 'scope' | 'folderId' | 'dimension' | 'constraint'>>,
): TasteMemoryLedger {
  const now = Date.now();
  return {
    ...ledger,
    confirmedRules: ledger.confirmedRules.map((r) =>
      r.id === ruleId
        ? {
            ...r,
            ...patch,
            statement: patch.statement !== undefined ? patch.statement.trim() || r.statement : r.statement,
            constraint: patch.constraint ? { ...r.constraint, ...patch.constraint } : r.constraint,
            updatedAt: now,
          }
        : r,
    ),
    updatedAt: now,
  };
}

export function deleteConfirmedRule(ledger: TasteMemoryLedger, ruleId: string): TasteMemoryLedger {
  return {
    ...ledger,
    confirmedRules: ledger.confirmedRules.filter((r) => r.id !== ruleId),
    updatedAt: Date.now(),
  };
}

/**
 * Records an inferred signal (e.g. from accepting or rejecting a draft).
 * Inferred signals are strictly segregated and NEVER auto-applied to future runs until explicitly promoted.
 */
export function recordInferredSignal(
  ledger: TasteMemoryLedger,
  input: Omit<TasteSignal, 'id' | 'status' | 'createdAt'>,
): TasteMemoryLedger {
  const signal: TasteSignal = {
    ...input,
    id: makeTasteId('sig'),
    status: 'inferred',
    sourceReferenceIds: [...new Set(input.sourceReferenceIds)],
    suggestedConstraint: { ...input.suggestedConstraint },
    createdAt: Date.now(),
  };
  const capped = [...ledger.inferredSignals, signal].slice(-40);
  return { ...ledger, inferredSignals: capped, updatedAt: signal.createdAt };
}

export function promoteSignalToConfirmedRule(
  ledger: TasteMemoryLedger,
  signalId: string,
  scope: TasteScope,
  folderId?: string,
  overrideStatement?: string,
): TasteMemoryLedger {
  const signal = ledger.inferredSignals.find((s) => s.id === signalId);
  if (!signal) return ledger;
  const withRule = addConfirmedRule(ledger, {
    scope,
    folderId: scope === 'folder' ? folderId ?? signal.folderId : undefined,
    dimension: signal.dimension,
    statement: overrideStatement?.trim() || signal.summary,
    constraint: signal.suggestedConstraint,
    sourceReferenceIds: signal.sourceReferenceIds,
    createdFromDirectionId: signal.directionId,
  });
  return {
    ...withRule,
    inferredSignals: withRule.inferredSignals.filter((s) => s.id !== signalId),
  };
}

export function dismissInferredSignal(ledger: TasteMemoryLedger, signalId: string): TasteMemoryLedger {
  return {
    ...ledger,
    inferredSignals: ledger.inferredSignals.filter((s) => s.id !== signalId),
    updatedAt: Date.now(),
  };
}

/**
 * Returns ONLY explicitly confirmed rules applicable to the active folder/workspace.
 * Inferred signals are NEVER returned here.
 */
export function getApplicableConfirmedRules(
  ledger: TasteMemoryLedger,
  folderId?: string,
): TasteRule[] {
  return ledger.confirmedRules.filter((rule) => {
    if (rule.status !== 'confirmed') return false;
    if (rule.scope === 'global' || rule.scope === 'workspace') return true;
    return rule.scope === 'folder' && Boolean(folderId) && rule.folderId === folderId;
  });
}

/** Builds a concrete, editable confirmed-taste proposal from an accepted CreativeDirectionSpec. */
export function deriveRuleDraftFromDirection(
  _directionId: string,
  spec: CreativeDirectionSpec,
): {
  dimension: DetailQuality;
  statement: string;
  constraint: TasteRule['constraint'];
  sourceReferenceIds: string[];
  regionIds: string[];
} {
  const familyLabel =
    spec.typography.displayFamily === 'serif'
      ? 'editorial serif'
      : spec.typography.displayFamily === 'mono'
        ? 'technical monospace'
        : 'Swiss grotesque sans';
  const gridLabel =
    spec.layout.gridPreset === 'centered-monolith'
      ? 'centered architectural framing'
      : spec.layout.gridPreset === 'split-editorial'
        ? 'split editorial rhythm'
        : 'asymmetric Swiss grid';
  const statement = `Prefer ${familyLabel} (${spec.typography.scaleRatio.toFixed(1)}× scale), ${gridLabel}, restraint ≥ ${spec.restraintScore}, ${spec.palette.background} ground`;
  return {
    dimension: spec.attributions[0]?.quality ?? 'restraint',
    statement,
    constraint: {
      displayFamily: spec.typography.displayFamily,
      gridPreset: spec.layout.gridPreset,
      frameStyle: spec.layout.frameStyle,
      minRestraint: spec.restraintScore,
      preferredBackground: spec.palette.background,
      preferredAccent: spec.palette.accent,
      minScaleRatio: spec.typography.scaleRatio,
      minPaddingRatio: spec.layout.paddingRatio,
    },
    sourceReferenceIds: spec.attributions.map((a) => a.sourceReferenceId).filter(Boolean),
    regionIds: spec.attributions.map((a) => a.regionId).filter((id): id is string => Boolean(id)),
  };
}
