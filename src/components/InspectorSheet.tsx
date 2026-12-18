import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Glass } from './RelicPrimitives';
import type { CanvasConnection, CreativeDirectionSpec, DetailQuality, ReferenceItem, SpatialFrameTint } from '../types/relic';
import type { TasteMemoryLedger, TasteScope } from '../creative/tasteMemory';
import { formatByteSize, formatTimecode } from '../core/capture';
import {
  extractSyntheticFrameBlob,
  extractVideoElementFrameBlob,
} from '../core/extractFrame';
import { computeLocalTasteProfile, findSimilarItems, getItemHexPalette } from '../core/tasteEngine';
import { renderSyntheticVideoFrame } from '../core/videoSynthesizer';
import { RangeSlider } from './liquid-glass/controls/RangeSlider';
import {
  CloseIcon,
  ExternalLinkIcon,
  ExtractFrameIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RelatedIcon,
  StepBackIcon,
  StepForwardIcon,
  TrashIcon,
} from '../icons/RelicIcons';

const LazyCreativeDirectionInspector = lazy(() => import('./CreativeDirectionInspector'));

export interface InspectorCreativeHandlers {
  tasteLedger: TasteMemoryLedger | null;
  onAddDetailRegion: (
    item: ReferenceItem,
    input: { label: string; quality: DetailQuality; note?: string; x: number; y: number; w: number; h: number },
  ) => Promise<void>;
  onRemoveDetailRegion: (item: ReferenceItem, regionId: string) => Promise<void>;
  onUpdateDirection: (item: ReferenceItem, patch: Partial<CreativeDirectionSpec>) => Promise<void>;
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

interface InspectorSheetProps {
  theme?: 'light' | 'dark';
  item: ReferenceItem | null;
  allItems: ReferenceItem[];
  connections?: readonly CanvasConnection[];
  resolveAssetBlob: (assetId: string) => Promise<Blob | null>;
  onClose: () => void;
  onUpdate: (id: string, patch: Partial<ReferenceItem>) => void;
  onFlushEdits?: () => void;
  onDelete: (id: string) => void;
  onExtractFrame: (parentVideo: ReferenceItem, blob: Blob, timeSec: number, width: number, height: number) => void;
  onExtractShotStrip?: (parentVideo: ReferenceItem) => Promise<void>;
  onExtractPalette?: (sourceItem: ReferenceItem) => Promise<void>;
  onFetchPreview?: (item: ReferenceItem) => Promise<void>;
  onFocusItem: (id: string) => void;
  creative?: InspectorCreativeHandlers;
}

export function InspectorSheet({
  theme = 'light',
  item,
  allItems,
  connections = [],
  resolveAssetBlob,
  onClose,
  onUpdate,
  onFlushEdits,
  onDelete,
  onExtractFrame,
  onExtractShotStrip,
  onExtractPalette,
  onFetchPreview,
  onFocusItem,
  creative,
}: InspectorSheetProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [extracting, setExtracting] = useState(false);
  const [extractingStrip, setExtractingStrip] = useState(false);
  const [fetchingPreview, setFetchingPreview] = useState(false);
  const [tasteCopied, setTasteCopied] = useState(false);
  const [canScrollMore, setCanScrollMore] = useState(false);

  const syntheticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  // Resolve local IndexedDB asset URL for full-res inspection
  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setBlobUrl(null);

    if (item?.assetId) {
      resolveAssetBlob(item.assetId).then((blob) => {
        if (!active || !blob) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobUrl(createdUrl);
      });
    }

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [item?.id, item?.assetId, resolveAssetBlob]);

  // Reset playback and scroll state when switching inspected item
  useEffect(() => {
    setIsPlaying(false);
    setTagDraft('');
    setPlayheadSec(item?.video?.currentPreviewSec ?? 0);
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  }, [item?.id, item?.video?.currentPreviewSec]);

  const restoreFocusOnClose = useCallback(() => {
    const prev = previousFocusRef.current;
    previousFocusRef.current = null;
    requestAnimationFrame(() => {
      if (prev && prev.isConnected && prev !== document.body && !sheetRef.current?.contains(prev)) {
        prev.focus({ preventScroll: true });
        return;
      }
      const inspectBtn = document.querySelector<HTMLElement>('[data-testid="selection-inspect"]');
      if (inspectBtn) {
        inspectBtn.focus({ preventScroll: true });
        return;
      }
      const canvasEl = document.querySelector<HTMLElement>('[data-testid="relic-canvas"]');
      canvasEl?.focus({ preventScroll: true });
    });
  }, []);

  // Capture invoking element on open and restore deterministic focus on close (UI-04, never BODY)
  useEffect(() => {
    if (item && !wasOpenRef.current) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      wasOpenRef.current = true;
      sheetRef.current?.focus({ preventScroll: true });
    } else if (!item && wasOpenRef.current) {
      wasOpenRef.current = false;
      restoreFocusOnClose();
    }
  }, [item, restoreFocusOnClose]);

  useEffect(() => {
    return () => {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        restoreFocusOnClose();
      }
    };
  }, [restoreFocusOnClose]);

  // Track bottom overflow for subtle scroll-fade cue (UI-09)
  const syncScrollCue = useCallback(() => {
    const el = scrollBodyRef.current;
    if (!el) {
      setCanScrollMore(false);
      return;
    }
    setCanScrollMore(el.scrollHeight - el.scrollTop - el.clientHeight > 10);
  }, []);

  useEffect(() => {
    const el = scrollBodyRef.current;
    if (!item || !el) {
      setCanScrollMore(false);
      return;
    }
    syncScrollCue();
    const ro = new ResizeObserver(syncScrollCue);
    ro.observe(el);
    return () => ro.disconnect();
  }, [item?.id, item?.tags.length, item?.note.length, syncScrollCue]);

  // Synthetic video playback & canvas rendering loop
  useEffect(() => {
    if (!item || item.kind !== 'video' || !item.video?.syntheticPreset) return;
    const canvas = syntheticCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const duration = item.video.durationSec;
    const preset = item.video.syntheticPreset;

    renderSyntheticVideoFrame(ctx, playheadSec, duration, canvas.width, canvas.height, preset);

    if (!isPlaying) return;

    let raf = 0;
    let last = performance.now();
    let localTime = playheadSec;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      localTime = (localTime + dt) % duration;
      renderSyntheticVideoFrame(ctx, localTime, duration, canvas.width, canvas.height, preset);
      setPlayheadSec(localTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [item, isPlaying, playheadSec]);

  // Filmstrip preview canvases for synthetic video
  const filmstripStops = useMemo(() => {
    if (!item || item.kind !== 'video' || !item.video) return [];
    const d = item.video.durationSec;
    return [0.08, 0.28, 0.5, 0.72, 0.92].map((f) => Number((f * d).toFixed(2)));
  }, [item]);

  const relatedItems = useMemo(() => {
    if (!item) return [];
    return allItems.filter(
      (other) =>
        other.id !== item.id &&
        (other.sourceVideoId === item.id ||
          other.id === item.sourceVideoId ||
          (item.tags.length > 0 && other.tags.some((t) => item.tags.includes(t)))),
    ).slice(0, 6);
  }, [item, allItems]);

  if (!item) return null;

  const mediaSrc = item.fixtureSrc || blobUrl;
  const duration = item.video?.durationSec ?? 8;
  const fps = item.video?.fps ?? 24;
  const frameStep = 1 / fps;

  const togglePlay = () => {
    if (item.video?.syntheticPreset) {
      setIsPlaying((p) => !p);
    } else if (videoElRef.current) {
      if (videoElRef.current.paused) {
        videoElRef.current.play().catch(() => {});
        setIsPlaying(true);
      } else {
        videoElRef.current.pause();
        setIsPlaying(false);
      }
    }
  };

  const seekTo = (nextSec: number) => {
    const clamped = Math.max(0, Math.min(duration, nextSec));
    setPlayheadSec(clamped);
    if (videoElRef.current && !item.video?.syntheticPreset) {
      videoElRef.current.currentTime = clamped;
    }
  };

  const handleExtractFrame = async () => {
    if (extracting) return;
    setExtracting(true);
    try {
      if (item.video?.syntheticPreset) {
        const blob = await extractSyntheticFrameBlob(
          playheadSec,
          duration,
          960,
          540,
          item.video.syntheticPreset,
        );
        onExtractFrame(item, blob, playheadSec, 960, 540);
      } else if (videoElRef.current) {
        const { blob, width, height } = await extractVideoElementFrameBlob(videoElRef.current);
        onExtractFrame(item, blob, videoElRef.current.currentTime || playheadSec, width, height);
      }
    } finally {
      setExtracting(false);
    }
  };

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tagDraft.trim().toLowerCase().replace(/^#/, '');
    if (!cleaned || item.tags.includes(cleaned)) {
      setTagDraft('');
      return;
    }
    onUpdate(item.id, { tags: [...item.tags, cleaned] });
    setTagDraft('');
  };

  const archiveLabel =
    item.provenance.archiveStatus === 'archived-local'
      ? 'Archived locally'
      : item.provenance.archiveStatus === 'canonical-link'
        ? 'Saved link (external)'
        : 'Demo fixture';

  const captureDate = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(item.provenance.capturedAt);

  return (
    <aside
      ref={sheetRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="false"
      aria-label={`Inspect ${item.title}`}
      data-testid="inspector-sheet"
      style={{
        top: 'calc(var(--edge-inset) + 52px + env(safe-area-inset-top, 0px))',
        right: 'calc(var(--edge-inset) + env(safe-area-inset-right, 0px))',
        bottom: 'calc(var(--edge-inset) + 58px + env(safe-area-inset-bottom, 0px))',
        transformOrigin: 'right center',
      }}
      className="relic-enter fixed z-30 flex w-[min(352px,calc(100vw-32px))] flex-col outline-none"
    >
      <Glass
        variant="regular"
        className="relic-glass-card relic-inspector-card relative flex h-full w-full flex-col overflow-hidden text-[var(--relic-text-primary)]"
      >
        {/* Top bar */}
        <div
          className="flex h-[50px] shrink-0 items-center justify-between gap-2 px-4"
          style={{ borderBottom: '1px solid var(--relic-hairline)' }}
        >
          <div className="min-w-0 flex-1 text-[12px]" style={{ color: 'var(--relic-text-secondary)' }}>
            <span className="capitalize">
              {item.creativeDirection ? 'Direction' : item.kind === 'note' && item.assetId ? 'File' : item.kind}
            </span>
            <span aria-hidden="true"> · </span>
            <span>{item.creativeDirection ? (item.creativeDirection.providerId === 'local-deterministic' ? 'Local studio' : item.creativeDirection.modelId) : archiveLabel}</span>
          </div>
          <div className="flex items-center gap-1">
            {item.provenance.sourceUrl && (
              <a
                href={item.provenance.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open original source"
                title="Open original source"
                className="relic-btn flex h-8 w-8 items-center justify-center rounded-full"
                style={{ color: 'var(--relic-text-secondary)' }}
              >
                <ExternalLinkIcon size={16} />
              </a>
            )}
            <button
              type="button"
              onClick={() => onDelete(item.id)}
              aria-label={`Delete ${item.title}`}
              title="Delete reference"
              className="relic-btn flex h-8 w-8 items-center justify-center rounded-full"
              style={{ color: 'var(--relic-error)' }}
            >
              <TrashIcon size={16} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              title="Close (Esc)"
              data-testid="inspector-close"
              className="relic-btn flex h-8 w-8 items-center justify-center rounded-full"
              style={{ color: 'var(--relic-text-secondary)' }}
            >
              <CloseIcon size={16} />
            </button>
          </div>
        </div>

        {/* Scrollable interior */}
        <div
          ref={scrollBodyRef}
          onScroll={syncScrollCue}
          className="relic-scroll flex-1 overflow-y-auto px-4 pt-4 pb-6"
        >
          {/* Creative Direction Editor (lazy-loaded when inspecting a direction draft) */}
          {item.creativeDirection && creative && (
            <Suspense fallback={null}>
              <LazyCreativeDirectionInspector
                item={item}
                onFocusItem={onFocusItem}
                onFlushEdits={onFlushEdits}
                {...creative}
              />
            </Suspense>
          )}

          {/* Media Stage */}
          {item.creativeDirection ? null : item.kind === 'video' ? (
            <div className="mb-4 flex flex-col gap-3">
              <div
                className="relative aspect-video w-full overflow-hidden rounded-[12px]"
                style={{
                  backgroundColor: 'var(--relic-media-well)',
                  outline: '1px solid var(--relic-image-outline)',
                  outlineOffset: '-1px',
                }}
              >
                {item.video?.syntheticPreset ? (
                  <canvas
                    ref={syntheticCanvasRef}
                    width={640}
                    height={360}
                    className="block h-full w-full object-contain"
                  />
                ) : mediaSrc ? (
                  <video
                    ref={videoElRef}
                    src={mediaSrc}
                    playsInline
                    muted
                    loop
                    onTimeUpdate={(e) => setPlayheadSec(e.currentTarget.currentTime)}
                    className="block h-full w-full object-contain"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-[13px]" style={{ color: 'var(--relic-text-secondary)' }}>
                    Saved video link — local playback unavailable
                  </div>
                )}
              </div>

              {/* Liquid Glass Refractive Scrubber & Transport */}
              {(item.video?.syntheticPreset || mediaSrc) && (
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1" aria-label="Timeline position">
                      <RangeSlider
                        label=""
                        showValue={false}
                        theme={theme}
                        color={theme === 'dark' ? '#E8E8E8' : '#171717'}
                        size="sm"
                        lensScale={0.76}
                        min={0}
                        max={duration}
                        step={0.04}
                        value={playheadSec}
                        onChange={(nextVal) => {
                          setIsPlaying(false);
                          seekTo(nextVal);
                        }}
                      />
                    </div>
                    <span
                      className="tabular shrink-0 text-[12px]"
                      style={{ color: 'var(--relic-text-secondary)' }}
                      data-testid="video-timecode"
                    >
                      {formatTimecode(playheadSec)} / {formatTimecode(duration)}
                    </span>
                  </div>

                  {/* Clickable Filmstrip for synthetic video */}
                  {item.video?.syntheticPreset && (
                    <div className="grid grid-cols-5 gap-1.5" aria-label="Video filmstrip frames">
                      {filmstripStops.map((sec) => (
                        <FilmstripCell
                          key={sec}
                          sec={sec}
                          duration={duration}
                          preset={item.video!.syntheticPreset!}
                          active={Math.abs(playheadSec - sec) < 0.45}
                          onPick={() => {
                            setIsPlaying(false);
                            seekTo(sec);
                          }}
                        />
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          seekTo(playheadSec - frameStep);
                        }}
                        aria-label="Previous frame"
                        title="Step back 1 frame"
                        className="relic-btn flex h-8 w-8 items-center justify-center rounded-full"
                        style={{ color: 'var(--relic-text-secondary)' }}
                      >
                        <StepBackIcon size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={togglePlay}
                        aria-label={isPlaying ? 'Pause video' : 'Play video'}
                        className="relic-btn flex h-8 w-8 items-center justify-center rounded-full"
                        style={{
                          backgroundColor: 'var(--relic-active-bg)',
                          color: 'var(--relic-text-primary)',
                        }}
                      >
                        {isPlaying ? (
                          <PauseIcon size={16} />
                        ) : (
                          <span className="translate-x-[1.5px]">
                            <PlayIcon size={16} active />
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          seekTo(playheadSec + frameStep);
                        }}
                        aria-label="Next frame"
                        title="Step forward 1 frame"
                        className="relic-btn flex h-8 w-8 items-center justify-center rounded-full"
                        style={{ color: 'var(--relic-text-secondary)' }}
                      >
                        <StepForwardIcon size={16} />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {onExtractShotStrip && (
                        <Button
                          size="sm"
                          variant="plain"
                          loading={extractingStrip}
                          onClick={async () => {
                            if (extractingStrip) return;
                            setExtractingStrip(true);
                            try {
                              await onExtractShotStrip(item);
                            } finally {
                              setExtractingStrip(false);
                            }
                          }}
                          data-testid="inspector-shot-strip"
                        >
                          {extractingStrip ? 'Sampling…' : '6-Shot strip'}
                        </Button>
                      )}
                      <Button
                        variant="filled"
                        loading={extracting}
                        icon={<ExtractFrameIcon size={15} />}
                        onClick={handleExtractFrame}
                        className="relic-card-cta"
                        data-testid="inspector-extract-frame"
                      >
                        {extracting ? 'Extracting…' : 'Extract frame'}
                      </Button>
                    </div>
                  </div>
                  {item.video?.shotMarkers && item.video.shotMarkers.length > 0 && (
                    <div
                      data-testid="inspector-shot-pacing"
                      className="rounded-[10px] p-2.5"
                      style={{
                        backgroundColor: 'var(--relic-subtle-surface)',
                        border: '1px solid var(--relic-hairline)',
                      }}
                    >
                      <div className="mb-1.5 flex items-center justify-between text-[11px]">
                        <span className="font-medium" style={{ color: 'var(--relic-text-primary)' }}>
                          Shot pacing · {item.video.pacingLabel || 'measured'}
                        </span>
                        {item.video.avgShotSec && (
                          <span className="tabular font-mono" style={{ color: 'var(--relic-text-secondary)' }}>
                            {item.video.avgShotSec}s ASL
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {item.video.shotMarkers.map((m, idx) => (
                          <button
                            key={`${m.timeSec}-${idx}`}
                            type="button"
                            onClick={() => {
                              setPlayheadSec(m.timeSec);
                              if (videoElRef.current) videoElRef.current.currentTime = m.timeSec;
                            }}
                            className="tabular rounded-[6px] px-2 py-0.5 font-mono text-[10.5px] transition-colors hover:bg-[var(--relic-hover-bg)]"
                            style={{
                              border: '1px solid var(--relic-hairline-strong)',
                              color: 'var(--relic-text-secondary)',
                            }}
                          >
                            {m.label} · {formatTimecode(m.timeSec)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (item.kind === 'image' || (item.kind === 'website' && mediaSrc)) && mediaSrc ? (
            <div
              className="mb-4 flex max-h-[260px] w-full items-center justify-center overflow-hidden rounded-[12px]"
              style={{ backgroundColor: 'var(--relic-media-well)' }}
            >
              <img
                src={mediaSrc}
                alt={item.title}
                referrerPolicy="no-referrer"
                className="max-h-[260px] w-auto object-contain"
                style={{
                  outline: '1px solid var(--relic-image-outline)',
                  outlineOffset: '-1px',
                }}
              />
            </div>
          ) : item.kind === 'typography' && item.typography ? (
            <div
              className="mb-4 rounded-[12px] p-5"
              style={{
                backgroundColor: 'var(--relic-field-bg)',
                outline: '1px solid var(--relic-image-outline)',
                outlineOffset: '-1px',
              }}
            >
              <div
                className="text-[52px] leading-none"
                style={{
                  fontFamily:
                    item.typography.styleVariant === 'serif'
                      ? 'var(--font-serif)'
                      : item.typography.styleVariant === 'mono'
                        ? 'var(--font-mono)'
                        : 'var(--font-sans)',
                  color: 'var(--relic-text-primary)',
                }}
              >
                {item.typography.specimenGlyph}
              </div>
              <p className="mt-3 text-[14px]" style={{ color: 'var(--relic-text-secondary)' }}>
                {item.typography.specimenLine}
              </p>
              <div className="mt-2 text-[12px]" style={{ color: 'var(--relic-outline)' }}>
                {item.typography.family} · {item.typography.weights}
              </div>
            </div>
          ) : null}

          {/* Editable Title */}
          <div className="mb-3">
            <label htmlFor="inspector-title" className="sr-only">
              Reference title
            </label>
            <input
              id="inspector-title"
              aria-label="Reference title"
              type="text"
              value={item.title}
              onChange={(e) =>
                onUpdate(
                  item.id,
                  item.frame
                    ? { title: e.target.value, frame: { ...item.frame, label: e.target.value } }
                    : { title: e.target.value },
                )
              }
              onBlur={() => onFlushEdits?.()}
              data-testid="inspector-title-input"
              className="w-full rounded-[8px] bg-transparent px-1.5 py-1 -mx-1.5 text-[17px] font-medium leading-6 outline-none focus:bg-[var(--relic-hover-bg)]"
              style={{ color: 'var(--relic-text-primary)' }}
            />
            {item.subtitle && (
              <p className="mt-0.5 text-[13px]" style={{ color: 'var(--relic-text-secondary)' }}>
                {item.subtitle}
              </p>
            )}
            {item.frame && (
              <div className="mt-2.5 flex items-center gap-1.5" data-testid="inspector-frame-tints">
                <span className="text-[11px]" style={{ color: 'var(--relic-text-secondary)' }}>
                  Tint
                </span>
                {(['neutral', 'warm', 'sand', 'cool', 'slate'] as SpatialFrameTint[]).map((tint) => {
                  const active = (item.frame?.tint || 'neutral') === tint;
                  const swatch =
                    tint === 'warm'
                      ? '#B5926C'
                      : tint === 'sand'
                        ? '#BCA584'
                        : tint === 'cool'
                          ? '#6E8CA8'
                          : tint === 'slate'
                            ? '#545C68'
                            : '#8A8A8A';
                  return (
                    <button
                      key={tint}
                      type="button"
                      data-testid={`frame-tint-${tint}`}
                      onClick={() => onUpdate(item.id, { frame: { ...item.frame!, tint } })}
                      className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] capitalize"
                      style={{
                        border: active ? '1px solid var(--relic-accent)' : '1px solid var(--relic-hairline-strong)',
                        backgroundColor: active ? 'var(--relic-active-bg)' : 'transparent',
                        color: 'var(--relic-text-primary)',
                      }}
                    >
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: swatch }} />
                      {tint}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {blobUrl && item.provenance.originalFilename && (
            <a href={blobUrl} download={item.provenance.originalFilename}
              className="mb-3 inline-flex min-h-8 items-center text-[13px] text-[var(--relic-text-primary)] underline underline-offset-4">
              Download original
            </a>
          )}
          {/* Clean unboxed provenance metadata (zero pills) */}
          <div
            className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-4"
            style={{ color: 'var(--relic-outline)' }}
          >
            <span>{captureDate}</span>
            {item.provenance.domain && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate max-w-[180px]">{item.provenance.domain}</span>
              </>
            )}
            {item.naturalWidth > 0 && item.kind !== 'note' && item.kind !== 'article' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular">
                  {item.naturalWidth}×{item.naturalHeight}
                </span>
              </>
            )}
            {item.provenance.byteSize && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular">{formatByteSize(item.provenance.byteSize)}</span>
              </>
            )}
            {item.sourceTimestampSec !== undefined && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular">Frame {formatTimecode(item.sourceTimestampSec)}</span>
              </>
            )}
          </div>

          {/* Opt-in Preview Fetch for external canonical links (INV-006: zero automatic network calls) */}
          {item.provenance.archiveStatus === 'canonical-link' &&
            item.provenance.sourceUrl &&
            onFetchPreview && (
              <div className="mb-4 flex items-center justify-between gap-3 rounded-[12px] px-3 py-2.5" style={{ backgroundColor: 'var(--relic-subtle-surface)', border: '1px solid var(--relic-hairline)' }}>
                <span className="text-[12px] leading-4" style={{ color: 'var(--relic-text-secondary)' }}>
                  Saved locally as a link. Fetch preview image only if you want one.
                </span>
                <Button
                  size="sm"
                  variant="plain"
                  loading={fetchingPreview}
                  data-testid="inspector-fetch-preview"
                  onClick={async () => {
                    if (fetchingPreview) return;
                    setFetchingPreview(true);
                    try {
                      await onFetchPreview(item);
                    } finally {
                      setFetchingPreview(false);
                    }
                  }}
                >
                  {fetchingPreview ? 'Fetching…' : 'Fetch preview'}
                </Button>
              </div>
            )}

          {/* Notes */}
          <div className="mb-4">
            <label
              htmlFor="inspector-note"
              className="mb-1.5 block text-[12px]"
              style={{ color: 'var(--relic-text-secondary)' }}
            >
              Notes
            </label>
            <textarea
              id="inspector-note"
              rows={4}
              value={item.note}
              onChange={(e) => onUpdate(item.id, { note: e.target.value })}
              onBlur={() => onFlushEdits?.()}
              placeholder="Record why you saved this — typography, light, pacing, structure…"
              data-testid="inspector-note-input"
              className="relic-field relic-scroll w-full resize-none px-3 py-2 text-[16px] sm:text-[13px] leading-5 outline-none"
            />
          </div>

          {/* Tags */}
          <div className="mb-4">
            <label
              htmlFor="inspector-tag-input"
              className="mb-1.5 block text-[12px]"
              style={{ color: 'var(--relic-text-secondary)' }}
            >
              Tags
            </label>
            <div className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[13px]">
              {item.tags.length === 0 ? (
                <span className="text-[12px]" style={{ color: 'var(--relic-outline)' }}>
                  No tags yet
                </span>
              ) : (
                item.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1"
                    style={{ color: 'var(--relic-text-secondary)' }}
                  >
                    <span>#{tag}</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdate(item.id, { tags: item.tags.filter((t) => t !== tag) })
                      }
                      aria-label={`Remove tag ${tag}`}
                      className="relic-btn flex h-5 w-5 items-center justify-center rounded-full"
                      style={{ color: 'var(--relic-outline)' }}
                    >
                      <CloseIcon size={12} />
                    </button>
                  </span>
                ))
              )}
            </div>
            <form onSubmit={handleAddTag} className="flex items-center gap-2">
              <input
                id="inspector-tag-input"
                type="text"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                placeholder="Add a tag"
                data-testid="inspector-tag-input"
                className="relic-field h-[34px] min-w-0 flex-1 px-3 text-[16px] sm:text-[13px] outline-none"
              />
              <button
                type="submit"
                aria-label="Add tag"
                className="relic-btn flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[12px]"
                style={{
                  backgroundColor: 'var(--relic-active-bg)',
                  color: 'var(--relic-text-primary)',
                }}
              >
                <PlusIcon size={15} />
              </button>
            </form>
          </div>

          {/* Marked Visual Detail Regions & Taste Memory for non-direction references */}
          {!item.creativeDirection && item.kind !== 'folder' && creative && (
            <Suspense fallback={null}>
              <LazyCreativeDirectionInspector
                item={item}
                onFocusItem={onFocusItem}
                onFlushEdits={onFlushEdits}
                {...creative}
              />
            </Suspense>
          )}

          {/* Extracted Color Palette Swatches */}
          {!item.frame && item.kind !== 'folder' && (() => {
            const hexes = getItemHexPalette(item);
            if (hexes.length === 0 && !onExtractPalette) return null;
            return (
              <div className="mb-4 pt-3" style={{ borderTop: '1px solid var(--relic-hairline)' }}>
                <div className="mb-2 flex items-center justify-between text-[12px]">
                  <span style={{ color: 'var(--relic-text-secondary)' }}>Color palette</span>
                  {onExtractPalette && item.typography?.classification !== 'Color swatch' && (
                    <button
                      type="button"
                      data-testid="inspector-extract-palette"
                      onClick={() => void onExtractPalette(item)}
                      className="text-[11.5px] font-medium underline-offset-4 hover:underline"
                      style={{ color: 'var(--relic-text-primary)' }}
                    >
                      Drop palette card
                    </button>
                  )}
                </div>
                {hexes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5" data-testid="inspector-palette-swatches">
                    {hexes.slice(0, 6).map((hex) => (
                      <span
                        key={hex}
                        className="inline-flex items-center gap-1.5 rounded-[8px] px-2 py-1 font-mono text-[10.5px]"
                        style={{
                          backgroundColor: 'var(--relic-subtle-surface)',
                          border: '1px solid var(--relic-hairline)',
                          color: 'var(--relic-text-secondary)',
                        }}
                      >
                        <span
                          className="h-3 w-3 rounded-[4px]"
                          style={{ backgroundColor: hex, border: '1px solid rgba(128,128,128,0.25)' }}
                        />
                        {hex}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Visually & Creatively Similar (Local Taste Similarity Engine) */}
          {(() => {
            const similar = findSimilarItems(item.id, allItems, connections, 4);
            const fallback = similar.length > 0 ? [] : relatedItems;
            if (similar.length === 0 && fallback.length === 0) return null;
            return (
              <div className="mb-4 pt-3" style={{ borderTop: '1px solid var(--relic-hairline)' }} data-testid="inspector-similar-section">
                <div
                  className="mb-2 flex items-center gap-1.5 text-[12px]"
                  style={{ color: 'var(--relic-text-secondary)' }}
                >
                  <RelatedIcon size={15} />
                  <span>{similar.length > 0 ? 'Similar on this board' : 'Related on canvas'}</span>
                </div>
                <div className="flex flex-col gap-1">
                  {similar.length > 0
                    ? similar.map((m) => (
                        <button
                          key={m.item.id}
                          type="button"
                          onClick={() => onFocusItem(m.item.id)}
                          className="relic-btn flex min-h-[34px] w-full items-center justify-between gap-2 rounded-[10px] px-2.5 text-start text-[12.5px]"
                          style={{ color: 'var(--relic-text-primary)' }}
                        >
                          <span className="min-w-0 truncate">{m.item.title}</span>
                          <span className="shrink-0 text-[10.5px]" style={{ color: 'var(--relic-outline)' }}>
                            {m.reasons[0] || m.item.kind}
                          </span>
                        </button>
                      ))
                    : fallback.map((rel) => (
                        <button
                          key={rel.id}
                          type="button"
                          onClick={() => onFocusItem(rel.id)}
                          className="relic-btn flex min-h-[34px] w-full items-center justify-between gap-2 rounded-[10px] px-2.5 text-start text-[13px]"
                          style={{ color: 'var(--relic-text-primary)' }}
                        >
                          <span className="min-w-0 truncate">{rel.title}</span>
                          <span className="shrink-0 text-[11px]" style={{ color: 'var(--relic-outline)' }}>
                            {rel.sourceVideoId === item.id
                              ? 'Extracted frame'
                              : rel.id === item.sourceVideoId
                                ? 'Source video'
                                : rel.kind}
                          </span>
                        </button>
                      ))}
                </div>
              </div>
            );
          })()}

          {/* Local Board Taste DNA (100% offline, zero AI cost) */}
          {(() => {
            const profile = computeLocalTasteProfile(allItems, connections);
            if (profile.itemCount < 2) return null;
            return (
              <div
                data-testid="inspector-taste-dna"
                className="rounded-[12px] p-3"
                style={{
                  backgroundColor: 'var(--relic-subtle-surface)',
                  border: '1px solid var(--relic-hairline)',
                }}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold" style={{ color: 'var(--relic-text-primary)' }}>
                    Board Taste DNA
                  </span>
                  <button
                    type="button"
                    data-testid="inspector-copy-taste-brief"
                    onClick={() => {
                      void navigator.clipboard?.writeText(profile.brief).catch(() => {});
                      setTasteCopied(true);
                      setTimeout(() => setTasteCopied(false), 1800);
                    }}
                    className="text-[11px] font-medium underline-offset-4 hover:underline"
                    style={{ color: 'var(--relic-text-secondary)' }}
                  >
                    {tasteCopied ? 'Copied' : 'Copy brief'}
                  </button>
                </div>
                {profile.paletteDna.length > 0 && (
                  <div className="mb-2 flex h-5 overflow-hidden rounded-[7px]" style={{ border: '1px solid var(--relic-hairline)' }}>
                    {profile.paletteDna.slice(0, 6).map((sw) => (
                      <div key={sw.hex} title={`${sw.hex} (${sw.count})`} className="flex-1" style={{ backgroundColor: sw.hex }} />
                    ))}
                  </div>
                )}
                <p className="text-[11.5px] leading-4" style={{ color: 'var(--relic-text-secondary)' }}>
                  {profile.brief}
                </p>
              </div>
            );
          })()}
        </div>
        {canScrollMore && <div className="relic-scroll-fade" aria-hidden="true" />}
      </Glass>
    </aside>
  );
}

export default InspectorSheet;

function FilmstripCell({
  sec,
  duration,
  preset,
  active,
  onPick,
}: {
  sec: number;
  duration: number;
  preset: 'bauhaus-light' | 'kinetic-grid';
  active: boolean;
  onPick: () => void;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    renderSyntheticVideoFrame(ctx, sec, duration, c.width, c.height, preset);
  }, [sec, duration, preset]);

  return (
    <button
      type="button"
      onClick={onPick}
      aria-label={`Jump to ${formatTimecode(sec)}`}
      className="relic-btn relative aspect-video overflow-hidden rounded-[6px]"
      style={{
        outline: active ? '1.5px solid var(--relic-accent)' : '1px solid var(--relic-image-outline)',
        outlineOffset: '-1px',
      }}
    >
      <canvas ref={ref} width={112} height={63} className="block h-full w-full object-cover" />
    </button>
  );
}
