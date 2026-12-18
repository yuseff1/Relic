import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { CameraState, CanvasComment, CanvasCommentSurface3D, ReferenceItem } from '../types/relic';
import { worldToScreen } from '../core/camera';
import type { CanvasTheme } from '../canvas/CanvasEngine';
import { Button, Glass } from './RelicPrimitives';
import { CheckIcon, CloseIcon, TrashIcon } from '../icons/RelicIcons';

export interface CritiquePinLayerHandle {
  syncTransform: (
    cam: CameraState,
    vw: number,
    vh: number,
    dragPositions: ReadonlyMap<string, { x: number; y: number }>,
    mode: 'idle' | 'pan' | 'drag' | 'marquee',
  ) => void;
}

export interface DraftPinState {
  itemId: string;
  rx: number;
  ry: number;
  surface3d?: CanvasCommentSurface3D;
}

interface CritiquePinLayerProps {
  layerRef: React.RefObject<CritiquePinLayerHandle | null>;
  theme: CanvasTheme;
  items: ReferenceItem[];
  comments: CanvasComment[];
  draftPin: DraftPinState | null;
  initialCamera: CameraState;
  onSubmitDraft: (body: string) => void;
  onCancelDraft: () => void;
  onToggleResolve: (commentId: string) => void;
  onDeleteComment: (commentId: string) => void;
}

const MIN_PIN_ZOOM = 0.22;

function clampPopoverPos(sx: number, sy: number, vw: number, vh: number, cardW = 280, cardH = 196) {
  const preferRight = sx + 18;
  const left =
    preferRight + cardW <= vw - 16
      ? Math.max(16, preferRight)
      : Math.max(16, Math.min(vw - cardW - 16, sx - cardW - 18));
  const top = Math.max(64, Math.min(vh - cardH - 96, sy - 20));
  return { left: Math.round(left), top: Math.round(top) };
}

export function CritiquePinLayer({
  layerRef,
  theme,
  items,
  comments,
  draftPin,
  initialCamera,
  onSubmitDraft,
  onCancelDraft,
  onToggleResolve,
  onDeleteComment,
}: CritiquePinLayerProps) {
  const [openPinId, setOpenPinId] = useState<string | null>(null);
  const [draftBody, setDraftBody] = useState('');
  const [popoverCoords, setPopoverCoords] = useState<{ sx: number; sy: number; vw: number; vh: number } | null>(null);

  const pinNodesRef = useRef(new Map<string, HTMLButtonElement>());
  const draftNodeRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const lastCamRef = useRef<{
    cam: CameraState;
    vw: number;
    vh: number;
    dragPositions: ReadonlyMap<string, { x: number; y: number }>;
  }>({
    cam: initialCamera,
    vw: typeof window !== 'undefined' ? window.innerWidth : 1440,
    vh: typeof window !== 'undefined' ? window.innerHeight : 900,
    dragPositions: new Map(),
  });

  const itemsMapRef = useRef(new Map<string, ReferenceItem>());
  itemsMapRef.current = new Map(items.map((it) => [it.id, it]));
  const commentsRef = useRef(comments);
  commentsRef.current = comments;
  const draftRef = useRef(draftPin);
  draftRef.current = draftPin;
  const openPinIdRef = useRef(openPinId);
  openPinIdRef.current = openPinId;

  const computeAnchorScreen = useCallback(
    (
      itemId: string,
      rx: number,
      ry: number,
      cam: CameraState,
      vw: number,
      vh: number,
      dragPositions: ReadonlyMap<string, { x: number; y: number }>,
    ): [number, number] | null => {
      const item = itemsMapRef.current.get(itemId);
      if (!item) return null;
      const pos = dragPositions.get(itemId) ?? { x: item.x, y: item.y };
      return worldToScreen(pos.x + rx * item.width, pos.y + ry * item.height, cam, vw, vh);
    },
    [],
  );

  const applyFrame = useCallback(
    (
      cam: CameraState,
      vw: number,
      vh: number,
      dragPositions: ReadonlyMap<string, { x: number; y: number }>,
    ) => {
      lastCamRef.current = { cam, vw, vh, dragPositions };
      const show = cam.z >= MIN_PIN_ZOOM;
      const list = commentsRef.current;

      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const el = pinNodesRef.current.get(c.id);
        if (!el) continue;
        const pt = computeAnchorScreen(c.itemId, c.rx, c.ry, cam, vw, vh, dragPositions);
        if (!show || !pt || pt[0] < -32 || pt[1] < -32 || pt[0] > vw + 32 || pt[1] > vh + 32) {
          el.style.visibility = 'hidden';
          continue;
        }
        el.style.visibility = 'visible';
        el.style.transform = `translate3d(${Math.round(pt[0])}px, ${Math.round(pt[1])}px, 0) translate(-50%, -50%)`;
      }

      const d = draftRef.current;
      if (d && draftNodeRef.current) {
        const pt = computeAnchorScreen(d.itemId, d.rx, d.ry, cam, vw, vh, dragPositions);
        if (pt) {
          draftNodeRef.current.style.visibility = 'visible';
          draftNodeRef.current.style.transform = `translate3d(${Math.round(pt[0])}px, ${Math.round(pt[1])}px, 0) translate(-50%, -50%)`;
          setPopoverCoords((prev) =>
            prev && Math.abs(prev.sx - pt[0]) < 1 && Math.abs(prev.sy - pt[1]) < 1
              ? prev
              : { sx: pt[0], sy: pt[1], vw, vh },
          );
        }
      } else if (openPinIdRef.current) {
        const active = list.find((c) => c.id === openPinIdRef.current);
        if (active) {
          const pt = computeAnchorScreen(active.itemId, active.rx, active.ry, cam, vw, vh, dragPositions);
          if (pt) {
            setPopoverCoords((prev) =>
              prev && Math.abs(prev.sx - pt[0]) < 1 && Math.abs(prev.sy - pt[1]) < 1
                ? prev
                : { sx: pt[0], sy: pt[1], vw, vh },
            );
          }
        }
      }
    },
    [computeAnchorScreen],
  );

  useImperativeHandle(layerRef, () => ({ syncTransform: applyFrame }), [applyFrame]);

  useEffect(() => {
    if (draftPin) {
      setOpenPinId(null);
      setDraftBody('');
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [draftPin]);

  useEffect(() => {
    if (openPinId && !comments.some((c) => c.id === openPinId)) {
      setOpenPinId(null);
    }
  }, [comments, openPinId]);

  useEffect(() => {
    const { cam, vw, vh, dragPositions } = lastCamRef.current;
    applyFrame(cam, vw, vh, dragPositions);
  }, [items, comments, draftPin, openPinId, applyFrame]);

  // Close open pin popover on outside click or Escape
  useEffect(() => {
    if (!openPinId && !draftPin) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (target.closest('[data-critique-pin="true"]')) return;
      if (draftPin) onCancelDraft();
      else setOpenPinId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (draftPin) onCancelDraft();
        else setOpenPinId(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openPinId, draftPin, onCancelDraft]);

  if (comments.length === 0 && !draftPin) return null;

  const isDark = theme === 'dark';
  const activeComment = openPinId ? comments.find((c) => c.id === openPinId) ?? null : null;
  const activeTargetItem = activeComment ? itemsMapRef.current.get(activeComment.itemId) : null;
  const draftTargetItem = draftPin ? itemsMapRef.current.get(draftPin.itemId) : null;

  const handleSubmit = () => {
    const clean = draftBody.trim();
    if (!clean) return;
    onSubmitDraft(clean);
    setDraftBody('');
  };

  const popPos = popoverCoords
    ? clampPopoverPos(popoverCoords.sx, popoverCoords.sy, popoverCoords.vw, popoverCoords.vh)
    : { left: 24, top: 84 };

  return (
    <div
      className="pointer-events-none fixed inset-0 z-20 overflow-hidden"
      aria-label="Spatial critique pins"
      data-testid="critique-pin-layer"
    >
      {/* Existing numbered spatial critique pins */}
      {comments.map((c) => {
        const item = itemsMapRef.current.get(c.itemId);
        if (!item) return null;
        const isResolved = c.status === 'resolved';
        const isOpen = openPinId === c.id;

        const bg = isResolved
          ? isDark
            ? 'rgba(28,28,28,0.88)'
            : 'rgba(246,246,245,0.92)'
          : isDark
            ? '#F5F5F5'
            : '#111111';
        const fg = isResolved
          ? isDark
            ? '#A3A3A3'
            : '#525252'
          : isDark
            ? '#111111'
            : '#FFFFFF';
        const ring = isResolved
          ? isDark
            ? 'rgba(255,255,255,0.24)'
            : 'rgba(0,0,0,0.22)'
          : isDark
            ? '#141414'
            : '#FFFFFF';

        return (
          <button
            key={c.id}
            ref={(el) => {
              if (el) pinNodesRef.current.set(c.id, el);
              else pinNodesRef.current.delete(c.id);
            }}
            type="button"
            data-critique-pin="true"
            data-testid={`critique-pin-${c.id}`}
            data-pin-number={c.number}
            data-pin-status={c.status}
            aria-expanded={isOpen}
            aria-label={`Pin #${c.number} on ${item.title} (${c.status}): ${c.body}`}
            title={`#${c.number} · ${c.body}`}
            onClick={(e) => {
              e.stopPropagation();
              if (draftPin) onCancelDraft();
              setOpenPinId((cur) => (cur === c.id ? null : c.id));
            }}
            className="tabular pointer-events-auto absolute top-0 left-0 flex h-[24px] w-[24px] items-center justify-center rounded-full rounded-bl-[4px] text-[11px] font-semibold transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{
              backgroundColor: bg,
              color: fg,
              border: `1.5px solid ${isOpen ? (isDark ? '#FFFFFF' : '#111111') : ring}`,
              boxShadow: '0 3px 10px rgba(0,0,0,0.28)',
              opacity: isResolved && !isOpen ? 0.78 : 1,
              willChange: 'transform',
            }}
          >
            {isResolved ? <CheckIcon size={12} /> : c.number}
          </button>
        );
      })}

      {/* Active draft pin marker */}
      {draftPin && draftTargetItem && (
        <div
          ref={draftNodeRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 flex h-[24px] w-[24px] items-center justify-center rounded-full rounded-bl-[4px] text-[12px] font-semibold"
          style={{
            backgroundColor: isDark ? '#F5F5F5' : '#111111',
            color: isDark ? '#111111' : '#FFFFFF',
            border: `1.5px solid ${isDark ? '#141414' : '#FFFFFF'}`,
            boxShadow: '0 4px 14px rgba(0,0,0,0.34)',
          }}
        >
          +
        </div>
      )}

      {/* Draft pin composer popover */}
      {draftPin && draftTargetItem && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={`New critique pin on ${draftTargetItem.title}`}
          data-testid="pin-composer"
          className="relic-enter pointer-events-auto fixed z-30 w-[280px]"
          style={{ left: `${popPos.left}px`, top: `${popPos.top}px` }}
        >
          <Glass variant="regular" className="relic-glass-card p-3 text-[var(--relic-text-primary)]">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="truncate text-[12px] font-medium" style={{ color: 'var(--relic-text-primary)' }}>
                Pin · {draftTargetItem.title}
              </span>
              <button
                type="button"
                onClick={onCancelDraft}
                aria-label="Cancel pin"
                className="relic-btn flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                style={{ color: 'var(--relic-text-secondary)' }}
              >
                <CloseIcon size={13} />
              </button>
            </div>
            {draftPin.surface3d && (
              <div
                data-testid="pin-3d-part-tag"
                className="mb-2 truncate rounded-[6px] px-2 py-1 font-mono text-[10.5px]"
                style={{
                  backgroundColor: 'var(--relic-active-bg)',
                  color: 'var(--relic-text-primary)',
                  border: '1px solid var(--relic-hairline)',
                }}
              >
                3D part: {draftPin.surface3d.partId} ({draftPin.surface3d.point.join(', ')})
              </div>
            )}
            <label htmlFor="critique-pin-textarea" className="sr-only">
              Critique note
            </label>
            <textarea
              id="critique-pin-textarea"
              ref={inputRef}
              rows={3}
              maxLength={500}
              value={draftBody}
              onChange={(e) => setDraftBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onCancelDraft();
                }
              }}
              placeholder="Tell your agent what to refine here…"
              data-testid="pin-input"
              className="relic-field relic-scroll w-full resize-none px-2.5 py-2 text-[13px] leading-5 outline-none"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="tabular text-[11px]" style={{ color: 'var(--relic-text-secondary)' }}>
                {Math.round(draftPin.rx * 100)}%, {Math.round(draftPin.ry * 100)}%
              </span>
              <Button
                type="button"
                variant="filled"
                disabled={!draftBody.trim()}
                onClick={handleSubmit}
                data-testid="pin-submit"
                className="relic-card-cta !h-[28px] !px-3 !text-[12px]"
              >
                Post pin
              </Button>
            </div>
          </Glass>
        </div>
      )}

      {/* Existing pin details popover */}
      {activeComment && activeTargetItem && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={`Critique pin #${activeComment.number}`}
          data-testid="pin-popover"
          className="relic-enter pointer-events-auto fixed z-30 w-[280px]"
          style={{ left: `${popPos.left}px`, top: `${popPos.top}px` }}
        >
          <Glass variant="regular" className="relic-glass-card p-3 text-[var(--relic-text-primary)]">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className="tabular text-[12px] font-semibold"
                  style={{ color: 'var(--relic-text-primary)' }}
                >
                  #{activeComment.number}
                </span>
                <span
                  className="truncate text-[12px]"
                  style={{ color: 'var(--relic-text-secondary)' }}
                >
                  {activeTargetItem.title}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setOpenPinId(null)}
                aria-label="Close pin details"
                className="relic-btn flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                style={{ color: 'var(--relic-text-secondary)' }}
              >
                <CloseIcon size={13} />
              </button>
            </div>

            {activeComment.surface3d && (
              <div
                data-testid="pin-popover-3d-part"
                className="mb-1.5 truncate rounded-[6px] px-2 py-1 font-mono text-[10.5px]"
                style={{
                  backgroundColor: 'var(--relic-active-bg)',
                  color: 'var(--relic-text-secondary)',
                  border: '1px solid var(--relic-hairline)',
                }}
              >
                3D part: {activeComment.surface3d.partId}
              </div>
            )}
            <p
              className="whitespace-pre-wrap break-words text-[13px] leading-5"
              style={{ color: 'var(--relic-text-primary)' }}
            >
              {activeComment.body}
            </p>

            {activeComment.resolutionNote && (
              <div
                className="mt-2 rounded-[8px] px-2.5 py-1.5 text-[12px] leading-4"
                style={{
                  backgroundColor: 'var(--relic-active-bg)',
                  color: 'var(--relic-text-primary)',
                  border: '1px solid var(--relic-hairline)',
                }}
              >
                <span style={{ color: 'var(--relic-text-secondary)' }}>Resolved: </span>
                {activeComment.resolutionNote}
              </div>
            )}

            <div className="mt-2.5 flex items-center justify-between gap-2 pt-2" style={{ borderTop: '1px solid var(--relic-hairline)' }}>
              <span className="tabular text-[11px]" style={{ color: 'var(--relic-text-secondary)' }}>
                {activeComment.author} · {Math.round(activeComment.rx * 100)}%, {Math.round(activeComment.ry * 100)}%
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="pin-toggle-resolve"
                  onClick={() => onToggleResolve(activeComment.id)}
                  className="relic-btn inline-flex h-[26px] items-center gap-1 rounded-[8px] px-2 text-[11.5px] font-medium"
                  style={{
                    backgroundColor: 'var(--relic-active-bg)',
                    color: 'var(--relic-text-primary)',
                  }}
                >
                  <CheckIcon size={12} />
                  <span>{activeComment.status === 'resolved' ? 'Reopen' : 'Resolve'}</span>
                </button>
                <button
                  type="button"
                  data-testid="pin-delete"
                  onClick={() => {
                    onDeleteComment(activeComment.id);
                    setOpenPinId(null);
                  }}
                  aria-label={`Delete pin #${activeComment.number}`}
                  title="Delete pin"
                  className="relic-btn flex h-[26px] w-[26px] items-center justify-center rounded-[8px]"
                  style={{ color: 'var(--relic-error)' }}
                >
                  <TrashIcon size={13} />
                </button>
              </div>
            </div>
          </Glass>
        </div>
      )}
    </div>
  );
}

export default CritiquePinLayer;
