import type {
  CreativeDirectionSpec,
  DetailQuality,
  DetailRegion,
  DirectionAttribution,
  DirectionFormat,
} from '../types/relic';

export const DETAIL_QUALITIES: readonly { value: DetailQuality; label: string }[] = [
  { value: 'typography', label: 'Type scale' },
  { value: 'framing', label: 'Framing' },
  { value: 'restraint', label: 'Restraint' },
  { value: 'palette', label: 'Palette' },
  { value: 'spacing', label: 'Spacing' },
  { value: 'texture', label: 'Texture' },
  { value: 'composition', label: 'Composition' },
];

export const FORMAT_SPECS: Record<
  DirectionFormat,
  { label: string; exportWidth: number; exportHeight: number; canvasWidth: number; canvasHeight: number }
> = {
  'linkedin-portrait': {
    label: 'LinkedIn Portrait (4:5)',
    exportWidth: 1080,
    exportHeight: 1350,
    canvasWidth: 320,
    canvasHeight: 400,
  },
  'linkedin-square': {
    label: 'LinkedIn Square (1:1)',
    exportWidth: 1080,
    exportHeight: 1080,
    canvasWidth: 340,
    canvasHeight: 340,
  },
  'brand-card': {
    label: 'Brand Direction (4:3)',
    exportWidth: 1200,
    exportHeight: 900,
    canvasWidth: 380,
    canvasHeight: 285,
  },
  'web-hero': {
    label: 'Web Hero (16:10)',
    exportWidth: 1440,
    exportHeight: 900,
    canvasWidth: 420,
    canvasHeight: 262,
  },
};

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/** INV-014: Clamp normalized crop region strictly within [0, 1] with non-degenerate minimum size. */
export function clampDetailRegion(
  rect: { x: number; y: number; w: number; h: number },
  minSize = 0.05,
): { x: number; y: number; w: number; h: number } {
  const safeX = Number.isFinite(rect.x) ? Math.max(0, Math.min(1 - minSize, rect.x)) : 0;
  const safeY = Number.isFinite(rect.y) ? Math.max(0, Math.min(1 - minSize, rect.y)) : 0;
  const rawW = Number.isFinite(rect.w) ? rect.w : 0.4;
  const rawH = Number.isFinite(rect.h) ? rect.h : 0.4;
  const w = Math.max(minSize, Math.min(1 - safeX, rawW));
  const h = Math.max(minSize, Math.min(1 - safeY, rawH));
  return {
    x: Number(safeX.toFixed(4)),
    y: Number(safeY.toFixed(4)),
    w: Number(w.toFixed(4)),
    h: Number(h.toFixed(4)),
  };
}

export function createDetailRegion(params: {
  id: string;
  label: string;
  quality: DetailQuality;
  note?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  createdAt?: number;
}): DetailRegion {
  const clamped = clampDetailRegion(params);
  return {
    id: params.id,
    label: params.label.trim() || 'Marked detail',
    quality: params.quality,
    note: params.note?.trim() || undefined,
    ...clamped,
    createdAt: params.createdAt ?? Date.now(),
  };
}

function parseHexRgb(hex: string): [number, number, number] | null {
  if (!HEX_RE.test(hex)) return null;
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function relativeLuminance(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** INV-015: Pre-rounding WCAG 2.2 contrast ratio. */
export function computeContrastRatio(fgHex: string, bgHex: string): number {
  const fg = parseHexRgb(fgHex);
  const bg = parseHexRgb(bgHex);
  if (!fg || !bg) return 1;
  const l1 = relativeLuminance(fg[0], fg[1], fg[2]);
  const l2 = relativeLuminance(bg[0], bg[1], bg[2]);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

export function normalizeHex(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (HEX_RE.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1], g = trimmed[2], b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

const VALID_FORMATS = new Set<DirectionFormat>([
  'linkedin-portrait',
  'linkedin-square',
  'brand-card',
  'web-hero',
]);

const VALID_QUALITIES = new Set<DetailQuality>([
  'typography',
  'framing',
  'restraint',
  'palette',
  'spacing',
  'texture',
  'composition',
]);

export function inferFormatFromPrompt(prompt: string): DirectionFormat {
  const lower = prompt.toLowerCase();
  if (/\b(hero|landing|website|web|desktop|banner|16:10|16:9)\b/.test(lower)) return 'web-hero';
  if (/\b(square|1:1|instagram|carousel)\b/.test(lower)) return 'linkedin-square';
  if (/\b(brand|poster|identity|deck|card|4:3|editorial)\b/.test(lower) && !lower.includes('linkedin')) {
    return 'brand-card';
  }
  return 'linkedin-portrait';
}

export interface DirectionValidationResult {
  ok: true;
  directions: CreativeDirectionSpec[];
}

export interface DirectionValidationError {
  ok: false;
  reason: string;
}

/**
 * Strictly validates structured creative direction output from any provider (local, simulated, or cloud).
 * Rejects malformed payloads cleanly before any canvas state mutation occurs.
 */
export function validateDirectionsPayload(
  raw: unknown,
  options: {
    allowedSourceIds: ReadonlySet<string>;
    providerId: string;
    modelId: string;
    prompt: string;
    appliedTasteRuleIds?: readonly string[];
  },
): DirectionValidationResult | DirectionValidationError {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, reason: 'Provider returned a non-object structured payload.' };
  }
  const obj = raw as { directions?: unknown };
  if (!Array.isArray(obj.directions) || obj.directions.length === 0) {
    return { ok: false, reason: 'Structured payload is missing a non-empty directions array.' };
  }

  const out: CreativeDirectionSpec[] = [];
  const now = Date.now();

  for (let i = 0; i < Math.min(obj.directions.length, 6); i++) {
    const entry = obj.directions[i];
    if (!entry || typeof entry !== 'object') {
      return { ok: false, reason: `Direction #${i + 1} is not an object.` };
    }
    const d = entry as Record<string, unknown>;
    const headline = typeof d.headline === 'string' ? d.headline.trim() : '';
    const angle = typeof d.angle === 'string' ? d.angle.trim() : '';
    if (!headline || !angle) {
      return { ok: false, reason: `Direction #${i + 1} is missing required headline or angle.` };
    }

    const format = VALID_FORMATS.has(d.format as DirectionFormat)
      ? (d.format as DirectionFormat)
      : inferFormatFromPrompt(options.prompt);

    const rawTypo = (d.typography && typeof d.typography === 'object' ? d.typography : {}) as Record<string, unknown>;
    const displayFamily =
      rawTypo.displayFamily === 'serif' || rawTypo.displayFamily === 'mono' ? rawTypo.displayFamily : 'sans';
    const bodyFamily =
      rawTypo.bodyFamily === 'serif' || rawTypo.bodyFamily === 'mono' ? rawTypo.bodyFamily : 'sans';
    const scaleRatio =
      typeof rawTypo.scaleRatio === 'number' && Number.isFinite(rawTypo.scaleRatio)
        ? Math.max(1.2, Math.min(3.2, Number(rawTypo.scaleRatio.toFixed(2))))
        : 2.1;
    const tracking =
      typeof rawTypo.tracking === 'number' && Number.isFinite(rawTypo.tracking)
        ? Math.max(-0.06, Math.min(0.14, Number(rawTypo.tracking.toFixed(3))))
        : -0.02;
    const rawWeight = Number(rawTypo.headlineWeight);
    const headlineWeight: 400 | 500 | 600 | 700 =
      rawWeight === 400 || rawWeight === 500 || rawWeight === 600 || rawWeight === 700 ? rawWeight : 600;

    const rawLayout = (d.layout && typeof d.layout === 'object' ? d.layout : {}) as Record<string, unknown>;
    const gridPreset =
      rawLayout.gridPreset === 'centered-monolith' || rawLayout.gridPreset === 'split-editorial'
        ? rawLayout.gridPreset
        : 'asymmetric-swiss';
    const paddingRatio =
      typeof rawLayout.paddingRatio === 'number' && Number.isFinite(rawLayout.paddingRatio)
        ? Math.max(0.05, Math.min(0.18, Number(rawLayout.paddingRatio.toFixed(3))))
        : 0.09;
    const alignment = rawLayout.alignment === 'center' ? 'center' : 'left';
    const frameStyle =
      rawLayout.frameStyle === 'inset' || rawLayout.frameStyle === 'full-bleed'
        ? rawLayout.frameStyle
        : 'hairline';
    const showGridRules = rawLayout.showGridRules !== false;

    const rawPalette = (d.palette && typeof d.palette === 'object' ? d.palette : {}) as Record<string, unknown>;
    const background = normalizeHex(rawPalette.background, '#141414');
    const surface = normalizeHex(rawPalette.surface, '#1C1C1C');
    let ink = normalizeHex(rawPalette.ink, '#F2F2F2');
    const muted = normalizeHex(rawPalette.muted, '#9A9A9A');
    const accent = normalizeHex(rawPalette.accent, '#E8E8E8');

    // Guarantee accessible ink contrast >= 4.5:1 (INV-015) even if a cloud model suggests low-contrast pairs
    if (computeContrastRatio(ink, background) < 4.5) {
      ink = computeContrastRatio('#F2F2F2', background) >= computeContrastRatio('#121212', background)
        ? '#F2F2F2'
        : '#121212';
    }

    const rawAttrs = Array.isArray(d.attributions) ? d.attributions : [];
    const attributions: DirectionAttribution[] = [];
    for (const a of rawAttrs) {
      if (!a || typeof a !== 'object') continue;
      const ar = a as Record<string, unknown>;
      const sourceReferenceId = typeof ar.sourceReferenceId === 'string' ? ar.sourceReferenceId : '';
      if (options.allowedSourceIds.size > 0 && !options.allowedSourceIds.has(sourceReferenceId)) {
        continue; // Drop hallucinated attributions pointing to non-selected objects
      }
      const quality: DetailQuality = VALID_QUALITIES.has(ar.quality as DetailQuality)
        ? (ar.quality as DetailQuality)
        : 'composition';
      attributions.push({
        decision: typeof ar.decision === 'string' && ar.decision.trim() ? ar.decision.trim() : 'Visual direction',
        quality,
        sourceReferenceId,
        sourceTitle: typeof ar.sourceTitle === 'string' && ar.sourceTitle.trim() ? ar.sourceTitle.trim() : 'Reference',
        regionId: typeof ar.regionId === 'string' && ar.regionId.trim() ? ar.regionId.trim() : undefined,
        rationale: typeof ar.rationale === 'string' && ar.rationale.trim() ? ar.rationale.trim() : 'Derived from selected reference.',
      });
    }

    const restraintScore =
      typeof d.restraintScore === 'number' && Number.isFinite(d.restraintScore)
        ? Math.max(10, Math.min(100, Math.round(d.restraintScore)))
        : 84;

    out.push({
      version: 1,
      status: d.status === 'accepted' || d.status === 'rejected' ? d.status : 'draft',
      format,
      angle: angle.slice(0, 80),
      prompt: options.prompt,
      kicker: (typeof d.kicker === 'string' ? d.kicker.trim() : 'DIRECTION').slice(0, 64),
      headline: headline.slice(0, 140),
      subhead: (typeof d.subhead === 'string' ? d.subhead.trim() : '').slice(0, 240),
      caption: (typeof d.caption === 'string' ? d.caption.trim() : '').slice(0, 140),
      typography: { displayFamily, bodyFamily, scaleRatio, tracking, headlineWeight },
      layout: { gridPreset, paddingRatio, alignment, frameStyle, showGridRules },
      palette: { background, surface, ink, muted, accent },
      restraintScore,
      providerId: options.providerId,
      modelId: options.modelId,
      attributions,
      appliedTasteRuleIds: [...(options.appliedTasteRuleIds ?? [])],
      generatedAt: now,
    });
  }

  return { ok: true, directions: out };
}

/** Exports clean, copy-ready CSS custom properties for any edited CreativeDirectionSpec. */
export function exportDirectionCssTokens(title: string, spec: CreativeDirectionSpec): string {
  const fmt = FORMAT_SPECS[spec.format];
  const fontMap = {
    sans: "'Inter', -apple-system, BlinkMacSystemFont, system-ui, sans-serif",
    serif: "'Newsreader', Georgia, 'Times New Roman', serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
  } as const;
  return [
    `/* Relic Creative Direction · ${title} (${spec.angle}) */`,
    `:root {`,
    `  --direction-width: ${fmt.exportWidth}px;`,
    `  --direction-height: ${fmt.exportHeight}px;`,
    `  --direction-bg: ${spec.palette.background};`,
    `  --direction-surface: ${spec.palette.surface};`,
    `  --direction-ink: ${spec.palette.ink};`,
    `  --direction-muted: ${spec.palette.muted};`,
    `  --direction-accent: ${spec.palette.accent};`,
    `  --direction-font-display: ${fontMap[spec.typography.displayFamily]};`,
    `  --direction-font-body: ${fontMap[spec.typography.bodyFamily]};`,
    `  --direction-scale-ratio: ${spec.typography.scaleRatio};`,
    `  --direction-tracking: ${spec.typography.tracking}em;`,
    `  --direction-headline-weight: ${spec.typography.headlineWeight};`,
    `  --direction-padding-ratio: ${spec.layout.paddingRatio};`,
    `  --direction-grid-preset: "${spec.layout.gridPreset}";`,
    `  --direction-restraint: ${spec.restraintScore};`,
    `}`,
  ].join('\n');
}
