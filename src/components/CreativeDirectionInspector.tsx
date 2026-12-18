import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  CreativeDirectionSpec,
  DetailQuality,
  DirectionFormat,
  ReferenceItem,
} from '../types/relic';
import {
  DETAIL_QUALITIES,
  FORMAT_SPECS,
  computeContrastRatio,
} from '../creative/directionModel';
import { drawCreativeDirectionCard } from '../creative/directionRenderer';
import {
  deriveRuleDraftFromDirection,
  type TasteMemoryLedger,
  type TasteScope,
} from '../creative/tasteMemory';
import { CloseIcon, PlusIcon } from '../icons/RelicIcons';
import { Button } from './RelicPrimitives';

const PALETTE_PRESETS = [
  { label: 'Darkroom', background: '#111111', surface: '#191919', ink: '#F2F2F2', muted: '#A3A3A3', accent: '#E8E8E8' },
  { label: 'Concrete', background: '#171716', surface: '#22211F', ink: '#F2F0EC', muted: '#9C9891', accent: '#D6D2C9' },
  { label: 'Warm Paper', background: '#EFECE6', surface: '#E4E0D7', ink: '#141414', muted: '#57534E', accent: '#141414' },
  { label: 'Charcoal', background: '#1E1E1E', surface: '#282828', ink: '#F4F4F4', muted: '#A8A8A8', accent: '#FFFFFF' },
] as const;

const REGION_PRESETS = [
  { label: 'Top header', x: 0.08, y: 0.06, w: 0.84, h: 0.28 },
  { label: 'Center focus', x: 0.16, y: 0.24, w: 0.68, h: 0.52 },
  { label: 'Bottom detail', x: 0.08, y: 0.66, w: 0.84, h: 0.26 },
  { label: 'Full frame', x: 0.04, y: 0.04, w: 0.92, h: 0.92 },
] as const;

export interface CreativeInspectorProps {
  item: ReferenceItem;
  tasteLedger: TasteMemoryLedger | null;
  onFocusItem: (id: string) => void;
  onAddDetailRegion: (
    item: ReferenceItem,
    input: { label: string; quality: DetailQuality; note?: string; x: number; y: number; w: number; h: number },
  ) => Promise<void>;
  onRemoveDetailRegion: (item: ReferenceItem, regionId: string) => Promise<void>;
  onUpdateDirection: (item: ReferenceItem, patch: Partial<CreativeDirectionSpec>) => Promise<void>;
  onFlushEdits?: () => void;
  onAcceptDirection: (item: ReferenceItem) => Promise<void>;
  onRejectDirection: (item: ReferenceItem) => Promise<void>;
  onDuplicateDirection: () => void;
  onExportPng: (item: ReferenceItem) => Promise<void>;
  onCopyCss: (item: ReferenceItem) => Promise<void>;
  onConfirmTasteRule: (item: ReferenceItem, statement: string, scope: TasteScope) => Promise<void>;
  onPromoteSignal: (signalId: string, scope: TasteScope) => Promise<void>;
  onDismissSignal: (signalId: string) => Promise<void>;
  onUpdateTasteRule: (ruleId: string, statement: string) => Promise<void>;
  onDeleteTasteRule: (ruleId: string) => Promise<void>;
}

export function CreativeDirectionInspector(props: CreativeInspectorProps) {
  const { item } = props;
  if (item.creativeDirection) {
    return <DirectionEditorPanel {...props} spec={item.creativeDirection} />;
  }
  return <DetailRegionPanel {...props} />;
}

export default CreativeDirectionInspector;

function DirectionEditorPanel({
  item,
  spec,
  tasteLedger,
  onFocusItem,
  onUpdateDirection,
  onFlushEdits,
  onAcceptDirection,
  onRejectDirection,
  onDuplicateDirection,
  onExportPng,
  onCopyCss,
  onConfirmTasteRule,
  onPromoteSignal,
  onDismissSignal,
  onUpdateTasteRule,
  onDeleteTasteRule,
}: CreativeInspectorProps & { spec: CreativeDirectionSpec }) {
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [ruleScope, setRuleScope] = useState<TasteScope>('folder');
  const [ruleStatement, setRuleStatement] = useState('');
  const [tasteOpen, setTasteOpen] = useState(false);

  const contrastRatio = useMemo(
    () => computeContrastRatio(spec.palette.ink, spec.palette.background),
    [spec.palette.ink, spec.palette.background],
  );

  // Render live Canvas2D preview inside the inspector
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const fmt = FORMAT_SPECS[spec.format];
    const ratio = fmt.exportWidth / fmt.exportHeight;
    const drawW = 300;
    const drawH = Math.round(drawW / ratio);
    canvas.width = drawW * 2;
    canvas.height = drawH * 2;
    ctx.save();
    ctx.scale(2, 2);
    ctx.clearRect(0, 0, drawW, drawH);
    drawCreativeDirectionCard(ctx, spec, { x: 0, y: 0, w: drawW, h: drawH });
    ctx.restore();
  }, [item, spec]);

  useEffect(() => {
    setConfirmOpen(false);
    const draft = deriveRuleDraftFromDirection(item.id, spec);
    setRuleStatement(draft.statement);
  }, [item.id, spec.angle, spec.typography.displayFamily, spec.layout.gridPreset]);

  const statusText =
    spec.status === 'accepted' ? 'Accepted' : spec.status === 'rejected' ? 'Rejected' : 'Editable draft';

  return (
    <div className="mb-4 flex flex-col gap-4" data-testid="creative-direction-inspector">
      {/* Live high-DPI Direction Preview */}
      <div
        className="flex items-center justify-center overflow-hidden rounded-[12px] p-3"
        style={{ backgroundColor: 'var(--relic-media-well)', border: '1px solid var(--relic-hairline)' }}
      >
        <canvas
          ref={previewCanvasRef}
          className="block max-h-[260px] w-auto max-w-full rounded-[6px]"
          aria-label={`Preview of ${spec.angle}`}
        />
      </div>

      {/* Status + Decision Row (one primary action: Accept) */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--relic-text-secondary)' }}>
          <span>{statusText}</span>
          <span className="tabular">
            Contrast {contrastRatio.toFixed(1)}:1 · Restraint {spec.restraintScore}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="filled"
            size="sm"
            data-testid="direction-accept-btn"
            onClick={() => {
              void onAcceptDirection(item);
              setConfirmOpen(true);
            }}
          >
            {spec.status === 'accepted' ? 'Accepted' : 'Accept'}
          </Button>
          <Button
            variant="plain"
            size="sm"
            data-testid="direction-reject-btn"
            onClick={() => void onRejectDirection(item)}
            style={{ color: 'var(--relic-error)' }}
          >
            Reject
          </Button>
          <Button variant="plain" size="sm" onClick={onDuplicateDirection}>
            Duplicate
          </Button>
          <Button variant="plain" size="sm" data-testid="direction-export-png" onClick={() => void onExportPng(item)}>
            Export PNG
          </Button>
          <Button variant="plain" size="sm" data-testid="direction-copy-css" onClick={() => void onCopyCss(item)}>
            Copy CSS
          </Button>
        </div>
      </div>

      {/* Explicit Opt-in Taste Rule Confirmation (never silent) */}
      {confirmOpen && (
        <div
          className="flex flex-col gap-2.5 rounded-[12px] p-3"
          data-testid="confirm-taste-rule-panel"
          style={{ backgroundColor: 'var(--relic-subtle-surface)', border: '1px solid var(--relic-hairline)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium" style={{ color: 'var(--relic-text-primary)' }}>
              Confirm as Taste Rule
            </span>
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              aria-label="Close taste confirmation"
              className="relic-btn flex h-6 w-6 items-center justify-center rounded-full"
              style={{ color: 'var(--relic-text-secondary)' }}
            >
              <CloseIcon size={12} />
            </button>
          </div>
          <label htmlFor="taste-rule-statement" className="sr-only">
            Taste rule statement
          </label>
          <textarea
            id="taste-rule-statement"
            rows={2}
            value={ruleStatement}
            onChange={(e) => setRuleStatement(e.target.value)}
            data-testid="taste-rule-statement-input"
            className="relic-field w-full resize-none px-2.5 py-2 text-[16px] sm:text-[12px] leading-4 outline-none"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Taste rule scope">
              {(['folder', 'workspace'] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  role="radio"
                  aria-checked={ruleScope === sc}
                  onClick={() => setRuleScope(sc)}
                  className="relic-btn rounded-[8px] px-2.5 py-1 text-[12px]"
                  style={{
                    backgroundColor: ruleScope === sc ? 'var(--relic-active-bg)' : 'transparent',
                    color: ruleScope === sc ? 'var(--relic-text-primary)' : 'var(--relic-text-secondary)',
                    border: '1px solid var(--relic-hairline)',
                  }}
                >
                  {sc === 'folder' ? 'This folder' : 'Workspace'}
                </button>
              ))}
            </div>
            <Button
              variant="filled"
              size="sm"
              data-testid="confirm-taste-rule-submit"
              onClick={async () => {
                await onConfirmTasteRule(item, ruleStatement, ruleScope);
                setConfirmOpen(false);
                setTasteOpen(true);
              }}
            >
              Save rule
            </Button>
          </div>
        </div>
      )}

      {/* Editable Copy */}
      <div className="flex flex-col gap-2.5">
        <div>
          <label htmlFor="dir-kicker" className="mb-1 block text-[12px]" style={{ color: 'var(--relic-text-secondary)' }}>
            Kicker
          </label>
          <input
            id="dir-kicker"
            type="text"
            value={spec.kicker}
            onChange={(e) => void onUpdateDirection(item, { kicker: e.target.value })}
            onBlur={() => onFlushEdits?.()}
            className="relic-field h-[34px] w-full px-3 text-[16px] sm:text-[13px] outline-none"
          />
        </div>
        <div>
          <label htmlFor="dir-headline" className="mb-1 block text-[12px]" style={{ color: 'var(--relic-text-secondary)' }}>
            Headline
          </label>
          <input
            id="dir-headline"
            type="text"
            value={spec.headline}
            data-testid="direction-headline-input"
            onChange={(e) => void onUpdateDirection(item, { headline: e.target.value })}
            onBlur={() => onFlushEdits?.()}
            className="relic-field h-[34px] w-full px-3 text-[16px] sm:text-[13px] outline-none"
          />
        </div>
        <div>
          <label htmlFor="dir-subhead" className="mb-1 block text-[12px]" style={{ color: 'var(--relic-text-secondary)' }}>
            Subhead
          </label>
          <textarea
            id="dir-subhead"
            rows={2}
            value={spec.subhead}
            onChange={(e) => void onUpdateDirection(item, { subhead: e.target.value })}
            onBlur={() => onFlushEdits?.()}
            className="relic-field w-full resize-none px-3 py-2 text-[16px] sm:text-[13px] leading-5 outline-none"
          />
        </div>
      </div>

      {/* Format, Typography & Spatial Layout Controls */}
      <div className="flex flex-col gap-3 pt-3" style={{ borderTop: '1px solid var(--relic-hairline)' }}>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="dir-format" className="mb-1 block text-[12px]" style={{ color: 'var(--relic-text-secondary)' }}>
              Format
            </label>
            <select
              id="dir-format"
              value={spec.format}
              onChange={(e) => {
                void onUpdateDirection(item, { format: e.target.value as DirectionFormat });
                onFlushEdits?.();
              }}
              className="relic-field h-[34px] w-full px-2.5 text-[13px] outline-none"
            >
              {(Object.keys(FORMAT_SPECS) as DirectionFormat[]).map((fmtKey) => (
                <option key={fmtKey} value={fmtKey} style={{ backgroundColor: 'var(--relic-control)', color: 'var(--relic-text-primary)' }}>
                  {FORMAT_SPECS[fmtKey].label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="dir-font" className="mb-1 block text-[12px]" style={{ color: 'var(--relic-text-secondary)' }}>
              Display type
            </label>
            <select
              id="dir-font"
              value={spec.typography.displayFamily}
              data-testid="direction-font-select"
              onChange={(e) => {
                void onUpdateDirection(item, {
                  typography: { ...spec.typography, displayFamily: e.target.value as 'sans' | 'serif' | 'mono' },
                });
                onFlushEdits?.();
              }}
              className="relic-field h-[34px] w-full px-2.5 text-[13px] outline-none"
            >
              <option value="sans" style={{ backgroundColor: 'var(--relic-control)', color: 'var(--relic-text-primary)' }}>Sans</option>
              <option value="serif" style={{ backgroundColor: 'var(--relic-control)', color: 'var(--relic-text-primary)' }}>Serif</option>
              <option value="mono" style={{ backgroundColor: 'var(--relic-control)', color: 'var(--relic-text-primary)' }}>Mono</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="dir-grid" className="mb-1 block text-[12px]" style={{ color: 'var(--relic-text-secondary)' }}>
              Composition
            </label>
            <select
              id="dir-grid"
              value={spec.layout.gridPreset}
              onChange={(e) => {
                void onUpdateDirection(item, {
                  layout: {
                    ...spec.layout,
                    gridPreset: e.target.value as CreativeDirectionSpec['layout']['gridPreset'],
                  },
                });
                onFlushEdits?.();
              }}
              className="relic-field h-[34px] w-full px-2.5 text-[13px] outline-none"
            >
              <option value="asymmetric-swiss" style={{ backgroundColor: 'var(--relic-control)', color: 'var(--relic-text-primary)' }}>Swiss grid</option>
              <option value="centered-monolith" style={{ backgroundColor: 'var(--relic-control)', color: 'var(--relic-text-primary)' }}>Monolith</option>
              <option value="split-editorial" style={{ backgroundColor: 'var(--relic-control)', color: 'var(--relic-text-primary)' }}>Split</option>
            </select>
          </div>
          <div>
            <label htmlFor="dir-frame" className="mb-1 block text-[12px]" style={{ color: 'var(--relic-text-secondary)' }}>
              Framing
            </label>
            <select
              id="dir-frame"
              value={spec.layout.frameStyle}
              onChange={(e) => {
                void onUpdateDirection(item, {
                  layout: {
                    ...spec.layout,
                    frameStyle: e.target.value as CreativeDirectionSpec['layout']['frameStyle'],
                  },
                });
                onFlushEdits?.();
              }}
              className="relic-field h-[34px] w-full px-2.5 text-[13px] outline-none"
            >
              <option value="hairline" style={{ backgroundColor: 'var(--relic-control)', color: 'var(--relic-text-primary)' }}>Hairline</option>
              <option value="inset" style={{ backgroundColor: 'var(--relic-control)', color: 'var(--relic-text-primary)' }}>Inset</option>
              <option value="full-bleed" style={{ backgroundColor: 'var(--relic-control)', color: 'var(--relic-text-primary)' }}>Full bleed</option>
            </select>
          </div>
        </div>

        {/* Scale & Palette */}
        <div>
          <div className="mb-1 flex items-center justify-between text-[12px]" style={{ color: 'var(--relic-text-secondary)' }}>
            <label htmlFor="dir-scale">Type scale ratio</label>
            <span className="tabular">{spec.typography.scaleRatio.toFixed(2)}×</span>
          </div>
          <input
            id="dir-scale"
            type="range"
            min={1.4}
            max={3.0}
            step={0.05}
            value={spec.typography.scaleRatio}
            onChange={(e) =>
              void onUpdateDirection(item, {
                typography: { ...spec.typography, scaleRatio: Number(e.target.value) },
              })
            }
            onMouseUp={() => onFlushEdits?.()}
            onKeyUp={() => onFlushEdits?.()}
            className="w-full accent-[var(--relic-accent)]"
          />
        </div>

        <div>
          <span className="mb-1.5 block text-[12px]" style={{ color: 'var(--relic-text-secondary)' }}>
            Ground palette
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {PALETTE_PRESETS.map((preset) => {
              const active = spec.palette.background.toUpperCase() === preset.background;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    void onUpdateDirection(item, {
                      palette: {
                        background: preset.background,
                        surface: preset.surface,
                        ink: preset.ink,
                        muted: preset.muted,
                        accent: preset.accent,
                      },
                    });
                    onFlushEdits?.();
                  }}
                  className="relic-btn flex flex-col items-center gap-1 rounded-[8px] p-1.5 text-[11px]"
                  style={{
                    border: active ? '1px solid var(--relic-text-primary)' : '1px solid var(--relic-hairline)',
                    color: active ? 'var(--relic-text-primary)' : 'var(--relic-text-secondary)',
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="h-4 w-full rounded-[4px]"
                    style={{ backgroundColor: preset.background, border: '1px solid var(--relic-swatch-border)' }}
                  />
                  <span className="truncate">{preset.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Exact Source Attributions */}
      <div className="pt-3" style={{ borderTop: '1px solid var(--relic-hairline)' }} data-testid="direction-attributions">
        <div className="mb-2 flex items-center justify-between text-[12px]" style={{ color: 'var(--relic-text-secondary)' }}>
          <span>Source attribution</span>
          <span className="tabular">{spec.attributions.length} cited</span>
        </div>
        {spec.attributions.length === 0 ? (
          <p className="text-[12px]" style={{ color: 'var(--relic-outline)' }}>
            Generated from prompt alone. Select references on canvas to ground future directions.
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {spec.attributions.map((attr, idx) => (
              <button
                key={`${attr.sourceReferenceId}-${idx}`}
                type="button"
                onClick={() => onFocusItem(attr.sourceReferenceId)}
                className="relic-btn flex w-full flex-col gap-0.5 rounded-[10px] px-2.5 py-2 text-start"
                style={{ backgroundColor: 'var(--relic-subtle-surface)', border: '1px solid var(--relic-hairline)' }}
              >
                <div className="flex w-full items-center justify-between gap-2 text-[12px]">
                  <span className="min-w-0 truncate font-medium" style={{ color: 'var(--relic-text-primary)' }}>
                    {attr.decision}
                  </span>
                  <span className="shrink-0 capitalize text-[11px]" style={{ color: 'var(--relic-outline)' }}>
                    {attr.quality}
                  </span>
                </div>
                <span className="text-[11px] leading-4" style={{ color: 'var(--relic-text-secondary)' }}>
                  {attr.rationale}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Taste Memory Disclosure */}
      <TasteMemorySection
        ledger={tasteLedger}
        open={tasteOpen}
        onToggle={() => setTasteOpen((v) => !v)}
        onPromoteSignal={onPromoteSignal}
        onDismissSignal={onDismissSignal}
        onUpdateTasteRule={onUpdateTasteRule}
        onDeleteTasteRule={onDeleteTasteRule}
      />
    </div>
  );
}

function DetailRegionPanel({
  item,
  tasteLedger,
  onAddDetailRegion,
  onRemoveDetailRegion,
  onPromoteSignal,
  onDismissSignal,
  onUpdateTasteRule,
  onDeleteTasteRule,
}: CreativeInspectorProps) {
  const [quality, setQuality] = useState<DetailQuality>('typography');
  const [label, setLabel] = useState('');
  const [presetIdx, setPresetIdx] = useState(0);
  const [note, setNote] = useState('');
  const [tasteOpen, setTasteOpen] = useState(false);

  const regions = item.detailRegions ?? [];
  const preset = REGION_PRESETS[presetIdx] ?? REGION_PRESETS[0];

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const qualityLabel = DETAIL_QUALITIES.find((q) => q.value === quality)?.label ?? quality;
    await onAddDetailRegion(item, {
      label: label.trim() || `${qualityLabel} · ${preset.label}`,
      quality,
      note: note.trim() || undefined,
      x: preset.x,
      y: preset.y,
      w: preset.w,
      h: preset.h,
    });
    setLabel('');
    setNote('');
  };

  return (
    <div className="mb-4 flex flex-col gap-3 pt-3" style={{ borderTop: '1px solid var(--relic-hairline)' }} data-testid="detail-region-section">
      <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--relic-text-secondary)' }}>
        <span>Marked visual details</span>
        <span className="tabular">{regions.length}</span>
      </div>

      {regions.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {regions.map((reg) => (
            <div
              key={reg.id}
              data-testid="marked-region-row"
              className="flex items-start justify-between gap-2 rounded-[10px] px-2.5 py-2"
              style={{ backgroundColor: 'var(--relic-subtle-surface)', border: '1px solid var(--relic-hairline)' }}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[12px]">
                  <span className="truncate font-medium" style={{ color: 'var(--relic-text-primary)' }}>
                    {reg.label}
                  </span>
                  <span className="shrink-0 capitalize text-[11px]" style={{ color: 'var(--relic-outline)' }}>
                    {reg.quality}
                  </span>
                </div>
                {reg.note && (
                  <p className="mt-0.5 text-[11px] leading-4" style={{ color: 'var(--relic-text-secondary)' }}>
                    {reg.note}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void onRemoveDetailRegion(item, reg.id)}
                aria-label={`Remove marked detail ${reg.label}`}
                className="relic-btn flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                style={{ color: 'var(--relic-outline)' }}
              >
                <CloseIcon size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={handleAdd} className="flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="region-quality" className="mb-1 block text-[11px]" style={{ color: 'var(--relic-outline)' }}>
              Quality
            </label>
            <select
              id="region-quality"
              value={quality}
              data-testid="region-quality-select"
              onChange={(e) => setQuality(e.target.value as DetailQuality)}
              className="relic-field h-[32px] w-full px-2 text-[12px] outline-none"
            >
              {DETAIL_QUALITIES.map((q) => (
                <option key={q.value} value={q.value} style={{ backgroundColor: 'var(--relic-control)', color: 'var(--relic-text-primary)' }}>
                  {q.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="region-area" className="mb-1 block text-[11px]" style={{ color: 'var(--relic-outline)' }}>
              Crop area
            </label>
            <select
              id="region-area"
              value={presetIdx}
              onChange={(e) => setPresetIdx(Number(e.target.value))}
              className="relic-field h-[32px] w-full px-2 text-[12px] outline-none"
            >
              {REGION_PRESETS.map((p, i) => (
                <option key={p.label} value={i} style={{ backgroundColor: 'var(--relic-control)', color: 'var(--relic-text-primary)' }}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="region-label" className="sr-only">
            Detail note
          </label>
          <input
            id="region-label"
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Tight headline tracking, matte shadow"
            data-testid="region-label-input"
            className="relic-field h-[34px] min-w-0 flex-1 px-2.5 text-[16px] sm:text-[12px] outline-none"
          />
          <button
            type="submit"
            aria-label="Mark detail region"
            data-testid="region-add-btn"
            className="relic-btn flex h-[34px] shrink-0 items-center gap-1 rounded-[10px] px-2.5 text-[12px]"
            style={{ backgroundColor: 'var(--relic-active-bg)', color: 'var(--relic-text-primary)' }}
          >
            <PlusIcon size={13} />
            <span>Mark</span>
          </button>
        </div>
      </form>

      <TasteMemorySection
        ledger={tasteLedger}
        open={tasteOpen}
        onToggle={() => setTasteOpen((v) => !v)}
        onPromoteSignal={onPromoteSignal}
        onDismissSignal={onDismissSignal}
        onUpdateTasteRule={onUpdateTasteRule}
        onDeleteTasteRule={onDeleteTasteRule}
      />
    </div>
  );
}

function TasteMemorySection({
  ledger,
  open,
  onToggle,
  onPromoteSignal,
  onDismissSignal,
  onUpdateTasteRule,
  onDeleteTasteRule,
}: {
  ledger: TasteMemoryLedger | null;
  open: boolean;
  onToggle: () => void;
  onPromoteSignal: (signalId: string, scope: TasteScope) => Promise<void>;
  onDismissSignal: (signalId: string) => Promise<void>;
  onUpdateTasteRule: (ruleId: string, statement: string) => Promise<void>;
  onDeleteTasteRule: (ruleId: string) => Promise<void>;
}) {
  const confirmed = ledger?.confirmedRules ?? [];
  const inferred = ledger?.inferredSignals ?? [];

  return (
    <div className="pt-3" style={{ borderTop: '1px solid var(--relic-hairline)' }} data-testid="taste-memory-section">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        data-testid="taste-memory-toggle"
        className="relic-btn flex min-h-[32px] w-full items-center justify-between text-[12px]"
        style={{ color: 'var(--relic-text-secondary)' }}
      >
        <span>Taste memory</span>
        <span className="tabular">
          {confirmed.length} confirmed · {inferred.length} inferred
        </span>
      </button>

      {open && (
        <div className="mt-2.5 flex flex-col gap-3">
          <div>
            <span className="mb-1.5 block text-[11px] uppercase tracking-[0.05em]" style={{ color: 'var(--relic-outline)' }}>
              Confirmed rules (active)
            </span>
            {confirmed.length === 0 ? (
              <p className="text-[12px]" style={{ color: 'var(--relic-outline)' }}>
                No confirmed rules yet. Accept a direction and confirm a rule explicitly.
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {confirmed.map((rule) => (
                  <div
                    key={rule.id}
                    data-testid="confirmed-taste-rule-row"
                    className="flex flex-col gap-1.5 rounded-[10px] p-2.5"
                    style={{ backgroundColor: 'var(--relic-subtle-surface)', border: '1px solid var(--relic-hairline)' }}
                  >
                    <input
                      type="text"
                      aria-label="Edit taste rule"
                      defaultValue={rule.statement}
                      onBlur={(e) => {
                        if (e.target.value.trim() && e.target.value.trim() !== rule.statement) {
                          void onUpdateTasteRule(rule.id, e.target.value.trim());
                        }
                      }}
                      className="w-full bg-transparent text-[12px] outline-none"
                      style={{ color: 'var(--relic-text-primary)' }}
                    />
                    <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--relic-outline)' }}>
                      <span className="capitalize">
                        {rule.scope} · {rule.dimension}
                      </span>
                      <button
                        type="button"
                        onClick={() => void onDeleteTasteRule(rule.id)}
                        className="relic-btn px-1.5 py-0.5 text-[11px]"
                        style={{ color: 'var(--relic-error)' }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {inferred.length > 0 && (
            <div>
              <span className="mb-1.5 block text-[11px] uppercase tracking-[0.05em]" style={{ color: 'var(--relic-outline)' }}>
                Inferred signals (not applied)
              </span>
              <div className="flex flex-col gap-1.5">
                {inferred.slice(-4).reverse().map((sig) => (
                  <div
                    key={sig.id}
                    className="flex flex-col gap-1.5 rounded-[10px] p-2.5"
                    style={{ backgroundColor: 'var(--relic-subtle-surface)', border: '1px solid var(--relic-hairline)' }}
                  >
                    <p className="text-[12px] leading-4" style={{ color: 'var(--relic-text-secondary)' }}>
                      {sig.summary}
                    </p>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span style={{ color: 'var(--relic-outline)' }}>
                        {sig.polarity === 'positive' ? 'Accepted signal' : 'Rejected signal'}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void onPromoteSignal(sig.id, 'folder')}
                          className="relic-btn rounded-[6px] px-2 py-0.5 text-[11px]"
                          style={{ backgroundColor: 'var(--relic-active-bg)', color: 'var(--relic-text-primary)' }}
                        >
                          Confirm rule
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDismissSignal(sig.id)}
                          className="relic-btn px-1.5 py-0.5 text-[11px]"
                          style={{ color: 'var(--relic-outline)' }}
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
