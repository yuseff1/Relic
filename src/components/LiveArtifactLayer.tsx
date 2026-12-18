import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { CameraState, CanvasComment, ReferenceItem } from '../types/relic';
import { worldToScreen } from '../core/camera';
import { buildAgentCritiquePrompt } from '../core/critique';
import type { CanvasTheme } from '../canvas/CanvasEngine';
import { CloseIcon, CopyIcon, ExternalLinkIcon, InspectIcon, PinCommentIcon } from '../icons/RelicIcons';

export interface LiveArtifactLayerHandle {
  syncTransform: (
    cam: CameraState,
    vw: number,
    vh: number,
    dragPositions: ReadonlyMap<string, { x: number; y: number }>,
    mode: 'idle' | 'pan' | 'drag' | 'marquee',
  ) => void;
}

interface LiveArtifactLayerProps {
  layerRef: React.RefObject<LiveArtifactLayerHandle | null>;
  theme: CanvasTheme;
  items: ReferenceItem[];
  selectedIds: string[];
  onSelect: (ids: string[]) => void;
  onInspect: (id: string) => void;
  initialCamera: CameraState;
  pinTargetItemId?: string | null;
  onTogglePinMode?: (itemId: string | null) => void;
  onPlacePin?: (itemId: string, rx: number, ry: number) => void;
  onSwitchVersion?: (itemId: string, version: number) => void;
  comments?: CanvasComment[];
  onNotice?: (message: string) => void;
}

const CHROME_HEIGHT = 30;
const MIN_LIVE_ZOOM = 0.24;

export function LiveArtifactLayer({
  layerRef,
  theme,
  items,
  selectedIds,
  onSelect,
  onInspect,
  initialCamera,
  pinTargetItemId = null,
  onTogglePinMode,
  onPlacePin,
  onSwitchVersion,
  comments = [],
  onNotice,
}: LiveArtifactLayerProps) {
  const liveItems = items.filter((it) => Boolean(it.liveArtifact));
  const nodeMapRef = useRef(new Map<string, HTMLDivElement>());
  const iframeMapRef = useRef(new Map<string, HTMLIFrameElement>());
  const lastCamRef = useRef<{ cam: CameraState; vw: number; vh: number }>({
    cam: initialCamera,
    vw: typeof window !== 'undefined' ? window.innerWidth : 1440,
    vh: typeof window !== 'undefined' ? window.innerHeight : 900,
  });
  const [interactiveId, setInteractiveId] = useState<string | null>(null);
  const [fullscreenItemId, setFullscreenItemId] = useState<string | null>(null);
  const itemsRef = useRef(liveItems);
  itemsRef.current = liveItems;
  const interactiveIdRef = useRef(interactiveId);
  interactiveIdRef.current = interactiveId;
  const pinTargetRef = useRef(pinTargetItemId);
  pinTargetRef.current = pinTargetItemId;

  const fullscreenItem = fullscreenItemId
    ? liveItems.find((it) => it.id === fullscreenItemId) ?? null
    : null;

  const applyFrame = useCallback(
    (
      cam: CameraState,
      vw: number,
      vh: number,
      dragPositions: ReadonlyMap<string, { x: number; y: number }>,
      mode: 'idle' | 'pan' | 'drag' | 'marquee',
    ) => {
      lastCamRef.current = { cam, vw, vh };
      const showLive = cam.z >= MIN_LIVE_ZOOM;
      const list = itemsRef.current;

      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        const el = nodeMapRef.current.get(it.id);
        if (!el) continue;
        const pos = dragPositions.get(it.id) ?? { x: it.x, y: it.y };
        const [sx, sy] = worldToScreen(pos.x, pos.y, cam, vw, vh);
        const sw = it.width * cam.z;
        const sh = it.height * cam.z;

        const offscreen = !showLive || sx > vw + 40 || sy > vh + 40 || sx + sw < -40 || sy + sh < -40;
        if (offscreen) {
          el.style.visibility = 'hidden';
          el.style.pointerEvents = 'none';
          continue;
        }

        el.style.visibility = 'visible';
        el.style.transform = `translate3d(${sx}px, ${sy}px, 0) scale(${cam.z})`;
        // Outer wrapper stays pointer-events: none so dragging/zooming over a live window hits CanvasEngine directly
        el.style.pointerEvents = 'none';

        const iframe = iframeMapRef.current.get(it.id);
        if (iframe) {
          const allowInteract =
            mode === 'idle' && interactiveIdRef.current === it.id && pinTargetRef.current !== it.id;
          iframe.style.pointerEvents = allowInteract ? 'auto' : 'none';
        }
      }
    },
    [],
  );

  useImperativeHandle(layerRef, () => ({ syncTransform: applyFrame }), [applyFrame]);

  useEffect(() => {
    const { cam, vw, vh } = lastCamRef.current;
    applyFrame(cam, vw, vh, new Map(), 'idle');
  }, [liveItems, interactiveId, pinTargetItemId, applyFrame]);

  useEffect(() => {
    if (!fullscreenItemId && !pinTargetItemId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (fullscreenItemId) setFullscreenItemId(null);
        else if (pinTargetItemId) onTogglePinMode?.(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreenItemId, pinTargetItemId, onTogglePinMode]);

  if (liveItems.length === 0 && !fullscreenItem) return null;

  const isDark = theme === 'dark';

  const renderVersionStrip = (item: ReferenceItem, compact: boolean) => {
    const art = item.liveArtifact;
    if (!art) return null;
    const revisions = art.revisions ?? [];
    const activeVersion = art.activeVersion ?? (revisions[revisions.length - 1]?.version || 1);

    if (revisions.length <= 1) {
      return (
        <span
          className="tabular shrink-0 rounded-[4px] px-1 text-[10px] font-medium"
          style={{
            color: isDark ? '#8C8C8C' : '#737373',
            backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)',
          }}
          title={revisions[0]?.label ? `v1 · ${revisions[0].label}` : 'Version 1'}
        >
          v{activeVersion}
        </span>
      );
    }

    const visibleRevs = compact && revisions.length > 5 ? revisions.slice(-5) : revisions;

    return (
      <div
        role="group"
        aria-label={`Version history for ${item.title}`}
        className="flex shrink-0 items-center rounded-[5px] p-[1.5px]"
        style={{
          backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)',
        }}
      >
        {visibleRevs.map((rev) => {
          const isActive = rev.version === activeVersion;
          return (
            <button
              key={rev.id}
              type="button"
              data-testid={`live-version-${item.id}-${rev.version}`}
              aria-pressed={isActive}
              title={`v${rev.version} · ${rev.label}`}
              onClick={() => onSwitchVersion?.(item.id, rev.version)}
              className="tabular h-[17px] rounded-[4px] px-1.5 text-[10px] font-medium transition-colors"
              style={{
                backgroundColor: isActive
                  ? isDark
                    ? '#F2F2F2'
                    : '#171717'
                  : 'transparent',
                color: isActive
                  ? isDark
                    ? '#111111'
                    : '#FFFFFF'
                  : isDark
                    ? '#A8A8A8'
                    : '#5C5C5C',
              }}
            >
              v{rev.version}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <>
      <div
        className="pointer-events-none fixed inset-0 z-10 overflow-hidden"
        aria-label="Live interactive canvas windows"
        data-testid="live-artifact-layer"
      >
        {liveItems.map((item) => {
          const art = item.liveArtifact!;
          const isSelected = selectedIds.includes(item.id);
          const isPinning = pinTargetItemId === item.id;
          const isInteractive = interactiveId === item.id && !isPinning;
          const bodyH = Math.max(80, item.height - CHROME_HEIGHT);
          const innerW = art.viewportWidth ?? 1180;
          const scale = item.width / innerW;
          const innerH = Math.max(240, Math.round(bodyH / scale));

          return (
            <div
              key={item.id}
              ref={(el) => {
                if (el) nodeMapRef.current.set(item.id, el);
                else nodeMapRef.current.delete(item.id);
              }}
              data-testid={`live-window-${item.id}`}
              data-live-window="true"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: `${item.width}px`,
                height: `${item.height}px`,
                transformOrigin: '0 0',
                willChange: 'transform',
                pointerEvents: 'none',
                borderRadius: '16px',
                overflow: 'hidden',
                border:
                  isSelected || isPinning
                    ? `1.5px solid ${isDark ? '#F2F2F2' : '#171717'}`
                    : `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)'}`,
                backgroundColor: isDark ? '#181818' : '#FFFFFF',
                boxShadow:
                  isInteractive || isPinning
                    ? isDark
                      ? '0 22px 54px rgba(0,0,0,0.62)'
                      : '0 20px 48px rgba(0,0,0,0.14)'
                    : 'var(--relic-card-shadow)',
              }}
            >
              {/* Monochrome minimalist window bar: title passes drag through to canvas, controls accept clicks */}
              <div
                className="flex items-center justify-between gap-2 px-2.5 select-none"
                style={{
                  height: `${CHROME_HEIGHT}px`,
                  backgroundColor: isDark ? '#181818' : '#F6F6F5',
                  borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'}`,
                  pointerEvents: 'none',
                }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="truncate text-[11.5px] font-medium"
                    style={{ color: isDark ? '#F2F2F2' : '#171717' }}
                  >
                    {item.title}
                  </span>
                  <span
                    className="hidden shrink-0 text-[10.5px] sm:inline"
                    style={{ color: isDark ? '#8C8C8C' : '#737373' }}
                  >
                    {art.windowLabel || 'Live window'}
                  </span>
                </div>

                <div
                  className="flex shrink-0 items-center gap-1"
                  style={{ pointerEvents: 'auto' }}
                >
                  {renderVersionStrip(item, true)}

                  {(() => {
                    const openPins = comments.filter(
                      (c) => c.itemId === item.id && c.status === 'open',
                    );
                    if (openPins.length === 0) return null;
                    return (
                      <button
                        type="button"
                        data-testid={`live-copy-agent-pins-${item.id}`}
                        onClick={() => {
                          const packet = buildAgentCritiquePrompt(item, openPins);
                          void navigator.clipboard?.writeText(packet).catch(() => {});
                          onNotice?.(
                            `Copied agent prompt (${openPins.length} open pin${openPins.length === 1 ? '' : 's'})`,
                          );
                        }}
                        className="tabular inline-flex h-[20px] items-center gap-1 rounded-[5px] px-1.5 text-[10px] font-medium transition-colors"
                        style={{
                          backgroundColor: isDark ? '#F2F2F2' : '#171717',
                          color: isDark ? '#111111' : '#FFFFFF',
                        }}
                        title="Copy open critique pins for your coding agent"
                      >
                        <CopyIcon size={10} />
                        <span>Agent ({openPins.length})</span>
                      </button>
                    );
                  })()}

                  {onTogglePinMode && (
                    <button
                      type="button"
                      data-testid={`live-window-pin-${item.id}`}
                      onClick={() => {
                        if (isPinning) {
                          onTogglePinMode(null);
                        } else {
                          setInteractiveId(null);
                          onTogglePinMode(item.id);
                          onSelect([item.id]);
                        }
                      }}
                      className="inline-flex h-[20px] items-center gap-1 rounded-[5px] px-1.5 text-[10.5px] font-medium transition-colors"
                      style={{
                        backgroundColor: isPinning
                          ? isDark
                            ? '#F2F2F2'
                            : '#171717'
                          : isDark
                            ? 'rgba(255,255,255,0.08)'
                            : 'rgba(0,0,0,0.06)',
                        color: isPinning
                          ? isDark
                            ? '#111111'
                            : '#FFFFFF'
                          : isDark
                            ? '#D4D4D4'
                            : '#3F3F46',
                      }}
                      aria-pressed={isPinning}
                      title={isPinning ? 'Cancel pin placement (Esc)' : 'Click anywhere on window to drop a critique pin'}
                    >
                      <PinCommentIcon size={11} active={isPinning} />
                      <span>{isPinning ? 'Pinning' : 'Pin'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid={`live-window-interact-${item.id}`}
                    onClick={() => {
                      if (isPinning) onTogglePinMode?.(null);
                      setInteractiveId((cur) => (cur === item.id ? null : item.id));
                      onSelect([item.id]);
                    }}
                    className="h-[20px] rounded-[5px] px-2 text-[10.5px] font-medium transition-colors"
                    style={{
                      backgroundColor: isInteractive
                        ? isDark
                          ? '#F2F2F2'
                          : '#171717'
                        : isDark
                          ? 'rgba(255,255,255,0.08)'
                          : 'rgba(0,0,0,0.06)',
                      color: isInteractive
                        ? isDark
                          ? '#111111'
                          : '#FFFFFF'
                        : isDark
                          ? '#D4D4D4'
                          : '#3F3F46',
                    }}
                    aria-pressed={isInteractive}
                    title={isInteractive ? 'Return to canvas pan mode' : 'Interact inside live website'}
                  >
                    {isInteractive ? 'Interacting' : 'Interact'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFullscreenItemId(item.id)}
                    aria-label={`Expand ${item.title}`}
                    title="Expand fullscreen"
                    className="flex h-[20px] w-[20px] items-center justify-center rounded-[5px] transition-colors"
                    style={{ color: isDark ? '#A8A8A8' : '#5C5C5C' }}
                  >
                    <ExternalLinkIcon size={12} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onInspect(item.id)}
                    aria-label={`Inspect ${item.title}`}
                    title="Inspect details"
                    className="flex h-[20px] w-[20px] items-center justify-center rounded-[5px] transition-colors"
                    style={{ color: isDark ? '#A8A8A8' : '#5C5C5C' }}
                  >
                    <InspectIcon size={12} />
                  </button>
                </div>
              </div>

              {/* Scaled strictly-sandboxed live iframe body */}
              <div
                className="relative overflow-hidden"
                style={{
                  width: `${item.width}px`,
                  height: `${bodyH}px`,
                  pointerEvents: isInteractive || isPinning ? 'auto' : 'none',
                }}
              >
                <iframe
                  ref={(el) => {
                    if (el) iframeMapRef.current.set(item.id, el);
                    else iframeMapRef.current.delete(item.id);
                  }}
                  title={item.title}
                  sandbox="allow-scripts"
                  referrerPolicy="no-referrer"
                  srcDoc={art.html}
                  style={{
                    width: `${innerW}px`,
                    height: `${innerH}px`,
                    border: 0,
                    transform: `scale(${scale})`,
                    transformOrigin: '0 0',
                    backgroundColor: '#FFFFFF',
                    pointerEvents: isInteractive ? 'auto' : 'none',
                  }}
                />

                {/* Crosshair click-capture overlay when dropping a spatial critique pin */}
                {isPinning && onPlacePin && (
                  <div
                    role="button"
                    tabIndex={0}
                    data-testid={`live-pin-overlay-${item.id}`}
                    aria-label={`Click on ${item.title} to place a critique pin`}
                    className="absolute inset-0 flex items-end justify-center p-3"
                    style={{
                      cursor: 'crosshair',
                      backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(17,17,17,0.03)',
                      pointerEvents: 'auto',
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      const outerRect = nodeMapRef.current.get(item.id)?.getBoundingClientRect();
                      if (!outerRect || outerRect.width <= 0 || outerRect.height <= 0) return;
                      const rx = (e.clientX - outerRect.left) / outerRect.width;
                      const ry = (e.clientY - outerRect.top) / outerRect.height;
                      onPlacePin(item.id, rx, ry);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onPlacePin(item.id, 0.5, 0.35);
                      } else if (e.key === 'Escape') {
                        onTogglePinMode?.(null);
                      }
                    }}
                  >
                    <span
                      className="pointer-events-none rounded-[6px] px-2.5 py-1 text-[11px] font-medium"
                      style={{
                        backgroundColor: isDark ? 'rgba(18,18,18,0.92)' : 'rgba(23,23,23,0.90)',
                        color: '#F5F5F5',
                        border: '1px solid rgba(255,255,255,0.14)',
                      }}
                    >
                      Click anywhere to drop a pin · Esc to cancel
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Fullscreen interactive preview modal for live website windows */}
      {fullscreenItem?.liveArtifact && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Fullscreen preview: ${fullscreenItem.title}`}
          className="fixed inset-0 z-50 flex flex-col p-4 sm:p-6"
          style={{ backgroundColor: isDark ? 'rgba(10,10,10,0.88)' : 'rgba(248,248,247,0.92)' }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setFullscreenItemId(null);
          }}
        >
          <div
            className="mx-auto flex h-full w-full max-w-[1380px] flex-col overflow-hidden rounded-[16px]"
            style={{
              backgroundColor: isDark ? '#141414' : '#FFFFFF',
              border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.10)'}`,
            }}
          >
            <div
              className="flex h-[44px] shrink-0 items-center justify-between gap-3 px-4"
              style={{
                borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'}`,
                backgroundColor: isDark ? '#181818' : '#FAFAFA',
              }}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className="truncate text-[13px] font-medium"
                  style={{ color: isDark ? '#F2F2F2' : '#171717' }}
                >
                  {fullscreenItem.title}
                </span>
                <span className="shrink-0 text-[12px]" style={{ color: isDark ? '#8C8C8C' : '#737373' }}>
                  {fullscreenItem.liveArtifact.windowLabel || 'Sandboxed live window'}
                </span>
                {renderVersionStrip(fullscreenItem, false)}
              </div>
              <button
                type="button"
                onClick={() => setFullscreenItemId(null)}
                aria-label="Close fullscreen preview"
                className="relic-btn flex h-8 w-8 items-center justify-center rounded-full"
                style={{ color: isDark ? '#A8A8A8' : '#5C5C5C' }}
              >
                <CloseIcon size={16} />
              </button>
            </div>
            <iframe
              title={`${fullscreenItem.title} fullscreen`}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              srcDoc={fullscreenItem.liveArtifact.html}
              className="h-full w-full flex-1 border-0 bg-white"
            />
          </div>
        </div>
      )}
    </>
  );
}

export default LiveArtifactLayer;
