import { useLayoutEffect, useState } from 'react';
import type { CanvasTheme } from '../canvas/CanvasEngine';
import type { ReferenceItem } from '../types/relic';
import type { SelectionScreenRect } from './CanvasStage';
import { Glass } from './RelicPrimitives';
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassButtonGroupText,
} from './liquid-glass/glass-button-group';
import { notifyGlassBackdropChanged } from './liquid-glass/backdrop-bridge';
import { getRelicGlassOptics, getRelicGlassTint } from './liquid-glass/glass-presets';
import {
  ArrangeIcon,
  ConnectLineIcon,
  DuplicateIcon,
  ExternalLinkIcon,
  ExtractFrameIcon,
  FolderIcon,
  InspectIcon,
  PinCommentIcon,
  RelatedIcon,
  TrashIcon,
} from '../icons/RelicIcons';

export type AlignModeArg = 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom';

interface SelectionBarProps {
  theme: CanvasTheme;
  selectedItems: ReferenceItem[];
  screenRect: SelectionScreenRect | null;
  inspectorOpen: boolean;
  hasConnections?: boolean;
  onInspect: (id: string) => void;
  onOpenFolder?: (folderId: string) => void;
  onExtractVideoFrame: (item: ReferenceItem) => void;
  onExtractShotStrip?: (item: ReferenceItem) => void;
  onExtractPalette?: (item: ReferenceItem) => void;
  onFetchPreview?: (item: ReferenceItem) => void;
  onFindSimilar?: (itemId: string) => void;
  onCreateFrame?: () => void;
  onAlignSelection?: (mode: AlignModeArg) => void;
  onDistributeSelection?: (axis: 'horizontal' | 'vertical') => void;
  onTidySelection: () => void;
  onLinkSelected?: () => void;
  onUnlinkSelected?: () => void;
  onPinItem?: (itemId: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

export function SelectionBar({
  theme,
  selectedItems,
  screenRect,
  inspectorOpen,
  hasConnections = false,
  onInspect,
  onOpenFolder,
  onExtractVideoFrame,
  onExtractShotStrip,
  onExtractPalette,
  onFetchPreview,
  onFindSimilar,
  onCreateFrame,
  onAlignSelection,
  onDistributeSelection,
  onTidySelection,
  onLinkSelected,
  onUnlinkSelected,
  onPinItem,
  onDuplicate,
  onDelete,
}: SelectionBarProps) {
  const [alignOpen, setAlignOpen] = useState(false);
  const single = selectedItems.length === 1 ? selectedItems[0] : null;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;

  const estHalfW = Math.min(vw / 2 - 12, single ? (single.kind === 'video' ? 248 : 220) : 254);
  const centerX = screenRect ? screenRect.x + screenRect.width / 2 : 0;
  const clampedX = Math.max(estHalfW + 12, Math.min(vw - estHalfW - 12, centerX));
  const bottomSafeY = vh - 216;
  const preferTop = screenRect ? screenRect.y - 54 : 0;
  const preferBottom = screenRect ? screenRect.y + screenRect.height + 36 : 0;
  const topY = screenRect
    ? preferTop >= 76 && preferTop <= bottomSafeY
      ? preferTop
      : preferBottom <= bottomSafeY
        ? preferBottom
        : 76
    : 0;
  const visible = selectedItems.length > 0 && Boolean(screenRect) && !inspectorOpen;
  const posX = Math.round(clampedX);
  const posY = Math.round(topY);

  useLayoutEffect(() => {
    if (!visible) {
      setAlignOpen(false);
      return;
    }
    notifyGlassBackdropChanged();
  }, [visible, posX, posY, selectedItems.length]);

  if (!visible) return null;

  const glassTint = getRelicGlassTint(theme);
  const glassOptics = getRelicGlassOptics(theme);
  const canFetchLink = Boolean(
    single &&
      onFetchPreview &&
      single.provenance.sourceUrl &&
      !single.assetId &&
      !single.liveArtifact &&
      !single.cadArtifact,
  );
  const canExtractPal = Boolean(
    single &&
      onExtractPalette &&
      !single.frame &&
      single.kind !== 'folder' &&
      single.typography?.classification !== 'Color swatch',
  );

  return (
    <div
      className="relic-enter fixed z-25 max-w-[calc(100vw-24px)] -translate-x-1/2"
      style={{
        left: `${posX}px`,
        top: `${posY}px`,
        transformOrigin: 'bottom center',
      }}
    >
      <GlassButtonGroup
        aria-label="Selection actions"
        data-testid="selection-bar"
        material="clear"
        size="md"
        tint={glassTint}
        optics={glassOptics}
        className="max-w-[calc(100vw-24px)] text-[var(--relic-text-primary)]"
      >
        {single ? (
          <>
            {single.kind === 'folder' && single.folderPortal?.targetFolderId && onOpenFolder && (
              <GlassButtonGroupItem
                onClick={() => onOpenFolder(single.folderPortal!.targetFolderId)}
                data-testid="selection-open-folder"
                className="!ps-2.5 !pe-3 text-[13px] font-medium text-[var(--relic-text-primary)]"
              >
                <FolderIcon size={16} />
                <span>Open</span>
              </GlassButtonGroupItem>
            )}
            <GlassButtonGroupItem
              onClick={() => onInspect(single.id)}
              data-testid="selection-inspect"
              className="!ps-2.5 !pe-3 text-[13px] font-medium text-[var(--relic-text-primary)]"
            >
              <InspectIcon size={16} active={inspectorOpen} />
              <span>Inspect</span>
            </GlassButtonGroupItem>

            {canFetchLink && (
              <GlassButtonGroupItem
                onClick={() => onFetchPreview!(single)}
                data-testid="selection-fetch-preview"
                title="Fetch webpage preview image, metadata, and colors"
                className="!px-2.5 text-[13px] font-medium text-[var(--relic-text-primary)]"
              >
                <span>Preview</span>
              </GlassButtonGroupItem>
            )}

            {single.kind === 'video' && (
              <>
                <GlassButtonGroupItem
                  onClick={() => onExtractVideoFrame(single)}
                  data-testid="selection-extract-frame"
                  className="!ps-2.5 !pe-3 text-[13px] font-medium text-[var(--relic-text-primary)]"
                >
                  <ExtractFrameIcon size={16} />
                  <span>Frame</span>
                </GlassButtonGroupItem>
                {onExtractShotStrip && (
                  <GlassButtonGroupItem
                    onClick={() => onExtractShotStrip(single)}
                    data-testid="selection-shot-strip"
                    title="Extract a 6-shot storyboard strip and pacing breakdown"
                    className="!px-2.5 text-[13px] font-medium text-[var(--relic-text-primary)]"
                  >
                    <span>Shot strip</span>
                  </GlassButtonGroupItem>
                )}
              </>
            )}

            {canExtractPal && (
              <GlassButtonGroupItem
                onClick={() => onExtractPalette!(single)}
                data-testid="selection-extract-palette"
                title="Extract dominant color palette card onto canvas"
                className="!px-2.5 text-[13px] font-medium text-[var(--relic-text-secondary)] hover:text-[var(--relic-text-primary)]"
              >
                <span>Palette</span>
              </GlassButtonGroupItem>
            )}

            {onFindSimilar && !single.frame && single.kind !== 'folder' && (
              <GlassButtonGroupItem
                onClick={() => onFindSimilar(single.id)}
                data-testid="selection-find-similar"
                title="Find visually and conceptually similar references on this board"
                className="!ps-2 !pe-2.5 text-[13px] font-medium text-[var(--relic-text-secondary)] hover:text-[var(--relic-text-primary)]"
              >
                <RelatedIcon size={15} />
                <span>Similar</span>
              </GlassButtonGroupItem>
            )}

            {onPinItem && single.kind !== 'folder' && !single.frame && (
              <GlassButtonGroupItem
                onClick={() => onPinItem(single.id)}
                data-testid="selection-pin"
                title="Drop spatial critique pin (C)"
                className="!ps-2 !pe-2.5 text-[13px] font-medium text-[var(--relic-text-primary)]"
              >
                <PinCommentIcon size={15} />
                <span>Pin</span>
              </GlassButtonGroupItem>
            )}

            {hasConnections && onUnlinkSelected && (
              <GlassButtonGroupItem
                onClick={onUnlinkSelected}
                data-testid="selection-unlink"
                title="Remove connected lines"
                className="!px-2.5 text-[13px] font-medium text-[var(--relic-text-secondary)] hover:text-[var(--relic-text-primary)]"
              >
                <ConnectLineIcon size={15} />
                <span>Unlink</span>
              </GlassButtonGroupItem>
            )}

            {single.provenance.sourceUrl && (
              <GlassButtonGroupItem asChild>
                <a
                  href={single.provenance.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${single.provenance.domain || 'source link'} in new tab`}
                  title={`Open ${single.provenance.domain || 'source link'}`}
                  className="text-[var(--relic-text-secondary)] hover:text-[var(--relic-text-primary)]"
                >
                  <ExternalLinkIcon size={16} />
                </a>
              </GlassButtonGroupItem>
            )}
          </>
        ) : (
          <>
            <GlassButtonGroupText className="tabular text-[12px] font-medium text-[var(--relic-text-primary)]">
              {selectedItems.length} selected
            </GlassButtonGroupText>
            {onCreateFrame && (
              <GlassButtonGroupItem
                onClick={onCreateFrame}
                data-testid="selection-frame"
                title="Group selected items into a spatial frame"
                className="!px-2.5 text-[13px] font-medium text-[var(--relic-text-primary)]"
              >
                <span>Frame</span>
              </GlassButtonGroupItem>
            )}
            {onLinkSelected && (
              <GlassButtonGroupItem
                onClick={onLinkSelected}
                data-testid="selection-link"
                title="Link selected with directional lines (L)"
                className="!ps-2.5 !pe-3 text-[13px] font-medium text-[var(--relic-text-primary)]"
              >
                <ConnectLineIcon size={15} />
                <span>Link</span>
              </GlassButtonGroupItem>
            )}
            {hasConnections && onUnlinkSelected && (
              <GlassButtonGroupItem
                onClick={onUnlinkSelected}
                data-testid="selection-unlink"
                title="Remove lines touching selected items"
                className="!px-2.5 text-[13px] font-medium text-[var(--relic-text-secondary)] hover:text-[var(--relic-text-primary)]"
              >
                <span>Unlink</span>
              </GlassButtonGroupItem>
            )}
            {onAlignSelection && (
              <GlassButtonGroupItem
                onClick={() => setAlignOpen((v) => !v)}
                data-testid="selection-align-trigger"
                aria-expanded={alignOpen}
                title="Align or distribute selected cards"
                className="!px-2.5 text-[13px] font-medium text-[var(--relic-text-primary)]"
              >
                <span>Align</span>
              </GlassButtonGroupItem>
            )}
            <GlassButtonGroupItem
              onClick={onTidySelection}
              data-testid="selection-tidy"
              className="text-[13px] font-medium text-[var(--relic-text-primary)]"
            >
              <ArrangeIcon size={15} />
              <span>Tidy</span>
            </GlassButtonGroupItem>
          </>
        )}

        <GlassButtonGroupSeparator />

        <GlassButtonGroupItem
          onClick={onDuplicate}
          aria-label="Duplicate selected"
          title="Duplicate (⌘D)"
          className="text-[var(--relic-text-secondary)] hover:text-[var(--relic-text-primary)]"
        >
          <DuplicateIcon size={16} />
        </GlassButtonGroupItem>

        <GlassButtonGroupItem
          onClick={onDelete}
          aria-label="Delete selected"
          title="Delete (Backspace)"
          data-testid="selection-delete"
          className="text-[var(--relic-error)]"
        >
          <TrashIcon size={16} />
        </GlassButtonGroupItem>
      </GlassButtonGroup>

      {alignOpen && !single && onAlignSelection && (
        <div
          data-testid="selection-align-popover"
          className="mt-2 flex justify-center"
        >
          <Glass
            variant="regular"
            className="relic-glass-card flex items-center gap-1 rounded-[12px] p-1.5 text-[11.5px] font-medium text-[var(--relic-text-primary)]"
          >
            {(
              [
                ['left', 'Left'],
                ['center-x', 'Center'],
                ['right', 'Right'],
                ['top', 'Top'],
                ['center-y', 'Middle'],
                ['bottom', 'Bottom'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                data-testid={`align-${mode}`}
                onClick={() => {
                  onAlignSelection(mode);
                  setAlignOpen(false);
                }}
                className="relic-btn rounded-[7px] px-2 py-1 hover:bg-[var(--relic-hover-bg)]"
              >
                {label}
              </button>
            ))}
            {selectedItems.length >= 3 && onDistributeSelection && (
              <>
                <div className="mx-0.5 h-4 w-px" style={{ backgroundColor: 'var(--relic-hairline)' }} />
                <button
                  type="button"
                  data-testid="distribute-horizontal"
                  onClick={() => {
                    onDistributeSelection('horizontal');
                    setAlignOpen(false);
                  }}
                  className="relic-btn rounded-[7px] px-2 py-1 hover:bg-[var(--relic-hover-bg)]"
                >
                  Space H
                </button>
                <button
                  type="button"
                  data-testid="distribute-vertical"
                  onClick={() => {
                    onDistributeSelection('vertical');
                    setAlignOpen(false);
                  }}
                  className="relic-btn rounded-[7px] px-2 py-1 hover:bg-[var(--relic-hover-bg)]"
                >
                  Space V
                </button>
              </>
            )}
          </Glass>
        </div>
      )}
    </div>
  );
}

export default SelectionBar;

