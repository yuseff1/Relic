import type { ReferenceItem } from '../types/relic';
import type { SelectionScreenRect } from './CanvasStage';
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassButtonGroupText,
} from './liquid-glass/glass-button-group';
import {
  ArrangeIcon,
  DuplicateIcon,
  ExternalLinkIcon,
  ExtractFrameIcon,
  FolderIcon,
  InspectIcon,
  TrashIcon,
} from '../icons/RelicIcons';

interface SelectionBarProps {
  selectedItems: ReferenceItem[];
  screenRect: SelectionScreenRect | null;
  inspectorOpen: boolean;
  onInspect: (id: string) => void;
  onOpenFolder?: (folderId: string) => void;
  onExtractVideoFrame: (item: ReferenceItem) => void;
  onTidySelection: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

export function SelectionBar({
  selectedItems,
  screenRect,
  inspectorOpen,
  onInspect,
  onOpenFolder,
  onExtractVideoFrame,
  onTidySelection,
  onDuplicate,
  onDelete,
}: SelectionBarProps) {
  if (selectedItems.length === 0 || !screenRect || inspectorOpen) return null;

  const single = selectedItems.length === 1 ? selectedItems[0] : null;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;

  const estHalfW = Math.min(vw / 2 - 12, single?.kind === 'video' ? 186 : 148);
  const centerX = screenRect.x + screenRect.width / 2;
  const clampedX = Math.max(estHalfW + 12, Math.min(vw - estHalfW - 12, centerX));
  // Prefer floating cleanly above selection; if selection is near top edge, place below hover caption (+36px, UI-01)
  const preferTop = screenRect.y - 54;
  const topY =
    preferTop >= 76
      ? preferTop
      : Math.min(vh - 168, screenRect.y + screenRect.height + 36);

  return (
    <div
      className="relic-enter fixed z-25 max-w-[calc(100vw-24px)] -translate-x-1/2"
      style={{
        left: `${Math.round(clampedX)}px`,
        top: `${Math.round(topY)}px`,
        transformOrigin: 'bottom center',
      }}
    >
      <GlassButtonGroup
        aria-label="Selection actions"
        data-testid="selection-bar"
        material="clear"
        size="md"
        tint={0.72}
        className="max-w-[calc(100vw-24px)] text-[#EEEEEE]"
      >
        {single ? (
          <>
            {single.kind === 'folder' && single.folderPortal?.targetFolderId && onOpenFolder && (
              <GlassButtonGroupItem
                onClick={() => onOpenFolder(single.folderPortal!.targetFolderId)}
                data-testid="selection-open-folder"
                className="!ps-2.5 !pe-3 text-[13px] font-medium text-[#FFFFFF]"
              >
                <FolderIcon size={16} />
                <span>Open</span>
              </GlassButtonGroupItem>
            )}
            <GlassButtonGroupItem
              onClick={() => onInspect(single.id)}
              data-testid="selection-inspect"
              className="!ps-2.5 !pe-3 text-[13px] font-medium text-[#F2F2F2]"
            >
              <InspectIcon size={16} active={inspectorOpen} />
              <span>Inspect</span>
            </GlassButtonGroupItem>

            {single.kind === 'video' && (
              <GlassButtonGroupItem
                onClick={() => onExtractVideoFrame(single)}
                data-testid="selection-extract-frame"
                className="!ps-2.5 !pe-3 text-[13px] font-medium text-[#FFFFFF]"
              >
                <ExtractFrameIcon size={16} />
                <span>Extract frame</span>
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
                  className="text-[#B5B5B5] hover:text-[#EEEEEE]"
                >
                  <ExternalLinkIcon size={16} />
                </a>
              </GlassButtonGroupItem>
            )}
          </>
        ) : (
          <>
            <GlassButtonGroupText className="tabular text-[12px] font-medium text-[#EEEEEE]">
              {selectedItems.length} selected
            </GlassButtonGroupText>
            <GlassButtonGroupItem
              onClick={onTidySelection}
              className="text-[13px] font-medium text-[#EEEEEE]"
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
          className="text-[#B5B5B5] hover:text-[#EEEEEE]"
        >
          <DuplicateIcon size={16} />
        </GlassButtonGroupItem>

        <GlassButtonGroupItem
          onClick={onDelete}
          aria-label="Delete selected"
          title="Delete (Backspace)"
          data-testid="selection-delete"
          className="text-[#FF6467]"
        >
          <TrashIcon size={16} />
        </GlassButtonGroupItem>
      </GlassButtonGroup>
    </div>
  );
}

export default SelectionBar;
