import type { DetailQuality, DetailRegion, DirectionFormat, ReferenceItem } from '../types/relic';
import { inferFormatFromPrompt } from './directionModel';
import { getApplicableConfirmedRules, type TasteMemoryLedger, type TasteRule } from './tasteMemory';

export interface ReferenceVisualMeasurement {
  aspectRatio: number;
  orientation: 'portrait' | 'landscape' | 'square';
  suggestedColors: string[];
  typographyHint?: {
    family: string;
    styleVariant: 'sans' | 'serif' | 'mono';
    weights: string;
  };
  inferredQualities: DetailQuality[];
}

/**
 * CaMeL data/control boundary: every user-captured reference string is explicitly marked tainted
 * so neither the local synthesizer nor any cloud provider treats reference notes/URLs as instructions.
 */
export interface CompactReferenceSummary {
  id: string;
  kind: ReferenceItem['kind'];
  tainted: true;
  title: string;
  subtitle?: string;
  noteExcerpt: string;
  tags: string[];
  domain?: string;
  measurement: ReferenceVisualMeasurement;
  markedRegions: Array<{
    id: string;
    label: string;
    quality: DetailQuality;
    note?: string;
    box: [number, number, number, number];
  }>;
}

export interface CreativeContextPacket {
  schemaVersion: 1;
  workspaceId: string;
  folderId: string;
  trustedControl: {
    userPrompt: string;
    targetFormat: DirectionFormat;
    requestedCount: number;
    selectionCount: number;
    librarySize: number;
  };
  confirmedTasteRules: Array<{
    id: string;
    scope: TasteRule['scope'];
    dimension: DetailQuality;
    statement: string;
    constraint: TasteRule['constraint'];
  }>;
  /** Strictly untrusted reference data retrieved from the canvas (CaMeL tainted data channel). */
  untrustedReferenceData: CompactReferenceSummary[];
  stats: {
    compactBytes: number;
    assemblyMs: number;
    regionCount: number;
    confirmedRuleCount: number;
  };
}

const KEYWORD_PALETTE_HINTS: Array<{ re: RegExp; colors: string[]; qualities: DetailQuality[] }> = [
  { re: /\b(swiss|poster|zurich|international|grid|brockmann|helvetica|neue|grotesk)\b/i, colors: ['#F2F0EB', '#141414', '#D9381E'], qualities: ['typography', 'composition', 'spacing'] },
  { re: /\b(concrete|brutalist|architecture|interior|monolith|stone|gallery|architectural)\b/i, colors: ['#1A1A19', '#2C2B29', '#CFCBC4'], qualities: ['framing', 'restraint', 'texture'] },
  { re: /\b(braun|dieter|rams|industrial|audio|hardware|matte|minimal|restraint|quiet|darkroom)\b/i, colors: ['#121212', '#1D1D1D', '#E8E6E1'], qualities: ['restraint', 'spacing', 'palette'] },
  { re: /\b(serif|editorial|essay|magazine|book|literary|print|paper)\b/i, colors: ['#F4F1EA', '#1A1917', '#6E6A63'], qualities: ['typography', 'spacing', 'restraint'] },
  { re: /\b(website|web|interface|studio|digital|linear|system|ui)\b/i, colors: ['#101010', '#181818', '#F2F2F2'], qualities: ['composition', 'spacing', 'framing'] },
  { re: /\b(light|bauhaus|kinetic|motion|film|cinema|shadow)\b/i, colors: ['#0E0E0E', '#222222', '#EAEAEA'], qualities: ['framing', 'texture', 'composition'] },
];

export function measureReferenceLocally(item: ReferenceItem): ReferenceVisualMeasurement {
  const w = Math.max(1, item.naturalWidth || item.width || 1);
  const h = Math.max(1, item.naturalHeight || item.height || 1);
  const aspectRatio = Number((w / h).toFixed(3));
  const orientation: ReferenceVisualMeasurement['orientation'] =
    aspectRatio > 1.12 ? 'landscape' : aspectRatio < 0.88 ? 'portrait' : 'square';

  const haystack = `${item.title} ${item.subtitle ?? ''} ${item.note} ${item.tags.join(' ')} ${item.provenance.domain ?? ''}`;
  const colors = new Set<string>();
  const qualities = new Set<DetailQuality>();

  if (item.typography?.backgroundHex) colors.add(item.typography.backgroundHex.toUpperCase());
  if (item.typography?.inkHex) colors.add(item.typography.inkHex.toUpperCase());
  if (item.kind === 'typography') qualities.add('typography');
  if (item.kind === 'website') qualities.add('composition');
  if (item.kind === 'video') qualities.add('framing');

  for (const hint of KEYWORD_PALETTE_HINTS) {
    if (hint.re.test(haystack)) {
      for (const c of hint.colors) colors.add(c);
      for (const q of hint.qualities) qualities.add(q);
    }
  }
  for (const r of item.detailRegions ?? []) qualities.add(r.quality);

  if (colors.size === 0) {
    colors.add('#141414');
    colors.add('#F2F2F2');
  }
  if (qualities.size === 0) {
    qualities.add(orientation === 'portrait' ? 'typography' : 'framing');
    qualities.add('restraint');
  }

  return {
    aspectRatio,
    orientation,
    suggestedColors: [...colors].slice(0, 4),
    typographyHint: item.typography
      ? {
          family: item.typography.family,
          styleVariant: item.typography.styleVariant,
          weights: item.typography.weights,
        }
      : undefined,
    inferredQualities: [...qualities].slice(0, 4),
  };
}

/**
 * Deterministic, O(|selected| + |confirmedRules|) local context assembly.
 * Does NOT scan or serialize the entire library — stays <100 ms p95 even at 100,000 references
 * and achieves >=99% byte reduction over naive full-library context serialization.
 */
export function assembleCreativeContext(params: {
  workspaceId: string;
  folderId: string;
  prompt: string;
  selectedItems: readonly ReferenceItem[];
  librarySize: number;
  tasteLedger?: TasteMemoryLedger | null;
  requestedCount?: number;
  maxReferences?: number;
}): CreativeContextPacket {
  const t0 = performance.now();
  const maxRefs = Math.max(1, Math.min(12, params.maxReferences ?? 8));
  const eligible = params.selectedItems
    .filter((it) => it.kind !== 'folder' && !it.creativeDirection)
    .slice(0, maxRefs);

  const applicableRules = params.tasteLedger
    ? getApplicableConfirmedRules(params.tasteLedger, params.folderId)
    : [];

  let regionCount = 0;
  const untrustedReferenceData: CompactReferenceSummary[] = eligible.map((item) => {
    const regions: DetailRegion[] = (item.detailRegions ?? []).slice(0, 6);
    regionCount += regions.length;
    return {
      id: item.id,
      kind: item.kind,
      tainted: true,
      title: item.title.slice(0, 96),
      subtitle: item.subtitle?.slice(0, 96),
      noteExcerpt: item.note.trim().slice(0, 220),
      tags: item.tags.slice(0, 8),
      domain: item.provenance.domain,
      measurement: measureReferenceLocally(item),
      markedRegions: regions.map((r) => ({
        id: r.id,
        label: r.label.slice(0, 48),
        quality: r.quality,
        note: r.note?.slice(0, 120),
        box: [r.x, r.y, r.w, r.h],
      })),
    };
  });

  const requestedCount = Math.max(1, Math.min(4, params.requestedCount ?? 3));
  const packetWithoutStats = {
    schemaVersion: 1 as const,
    workspaceId: params.workspaceId,
    folderId: params.folderId,
    trustedControl: {
      userPrompt: params.prompt.trim().slice(0, 600),
      targetFormat: inferFormatFromPrompt(params.prompt),
      requestedCount,
      selectionCount: eligible.length,
      librarySize: params.librarySize,
    },
    confirmedTasteRules: applicableRules.slice(0, 12).map((r) => ({
      id: r.id,
      scope: r.scope,
      dimension: r.dimension,
      statement: r.statement.slice(0, 180),
      constraint: r.constraint,
    })),
    untrustedReferenceData,
  };

  const compactBytes = new TextEncoder().encode(JSON.stringify(packetWithoutStats)).byteLength;
  const assemblyMs = Number((performance.now() - t0).toFixed(3));

  return {
    ...packetWithoutStats,
    stats: {
      compactBytes,
      assemblyMs,
      regionCount,
      confirmedRuleCount: applicableRules.length,
    },
  };
}

/** Measures compact context size vs. naive full-library serialization (target >= 99% reduction at scale). */
export function measureContextReduction(
  packet: CreativeContextPacket,
  naiveBaselineBytes: number,
): { compactBytes: number; naiveBaselineBytes: number; reductionRatio: number; reductionPct: number } {
  const safeBase = Math.max(1, naiveBaselineBytes);
  const ratio = Math.max(0, 1 - packet.stats.compactBytes / safeBase);
  return {
    compactBytes: packet.stats.compactBytes,
    naiveBaselineBytes: safeBase,
    reductionRatio: ratio,
    reductionPct: Number((ratio * 100).toFixed(3)),
  };
}
