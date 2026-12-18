import { useEffect, useRef, useState } from 'react';
import { Glass } from './RelicPrimitives';
import type { CanvasConnection, ReferenceItem } from '../types/relic';
import type { CanvasContextMenuTarget } from '../canvas/CanvasEngine';
import {
  ArrangeIcon,
  CaptureIcon,
  ConnectLineIcon,
  CubeCadIcon,
  DuplicateIcon,
  ExtractFrameIcon,
  FitIcon,
  InspectIcon,
  NoteIcon,
  PinCommentIcon,
  RedoIcon,
  RelatedIcon,
  TrashIcon,
  UndoIcon,
} from '../icons/RelicIcons';

export interface EditingConnectionLabel {
  connectionId: string;
  screenPos: { x: number; y: number };
}

interface MenuEntry {
  id: string;
  label: string;
  shortcut?: string;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

type MenuRow = MenuEntry | { separator: true; id: string };

export interface CanvasContextMenuProps {
  menu: CanvasContextMenuTarget | null;
  onCloseMenu: () => void;
  selectedItems: ReferenceItem[];
  itemCount: number;
  selectedHasConnections: boolean;
  selectedConnection: CanvasConnection | null;
  selectedConnectionMidpoint: { x: number; y: number } | null;
  editingConnection: EditingConnectionLabel | null;
  connections: CanvasConnection[];
  canUndo: boolean;
  canRedo: boolean;
  onInspect: (id: string) => void;
  onOpenFolder: (folderId: string) => void;
  onStartConnectFrom: (itemId: string) => void;
  onPlacePin: (itemId: string) => void;
  onLinkSelected: () => void;
  onUnlinkSelected: () => void;
  onTidyArrange: () => void;
  onCreateFrame?: () => void;
  onAddFrameAt?: (worldPos: { x: number; y: number }) => void;
  onAlignSelection?: (mode: 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom') => void;
  onDistributeSelection?: (axis: 'horizontal' | 'vertical') => void;
  onExtractPalette?: (item: ReferenceItem) => void;
  onExtractShotStrip?: (item: ReferenceItem) => void;
  onFindSimilar?: (itemId: string) => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onAddNoteAt: (worldPos: { x: number; y: number }) => void;
  onAddCadAt?: (worldPos: { x: number; y: number }) => void;
  onOpenCapture: () => void;
  onSelectAll: () => void;
  onFitAll: () => void;
  onZoomReset: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onStartEditConnectionLabel: (connectionId: string, screenPos: { x: number; y: number }) => void;
  onCommitConnectionLabel: (connectionId: string, label: string) => void;
  onCancelEditConnectionLabel: () => void;
  onToggleConnectionStyle: (connectionId: string) => void;
  onReverseConnection: (connectionId: string) => void;
  onDeleteConnection: (connectionId: string) => void;
}

export function CanvasContextMenu(props: CanvasContextMenuProps) {
  const {
    menu,
    onCloseMenu,
    selectedItems,
    itemCount,
    selectedHasConnections,
    selectedConnection,
    selectedConnectionMidpoint,
    editingConnection,
    connections,
    canUndo,
    canRedo,
    onInspect,
    onOpenFolder,
    onStartConnectFrom,
    onPlacePin,
    onLinkSelected,
    onUnlinkSelected,
    onTidyArrange,
    onCreateFrame,
    onAddFrameAt,
    onAlignSelection,
    onDistributeSelection,
    onExtractPalette,
    onExtractShotStrip,
    onFindSimilar,
    onDuplicateSelected,
    onDeleteSelected,
    onAddNoteAt,
    onAddCadAt,
    onOpenCapture,
    onSelectAll,
    onFitAll,
    onZoomReset,
    onUndo,
    onRedo,
    onStartEditConnectionLabel,
    onCommitConnectionLabel,
    onCancelEditConnectionLabel,
    onToggleConnectionStyle,
    onReverseConnection,
    onDeleteConnection,
  } = props;

  const menuRef = useRef<HTMLDivElement | null>(null);
  const labelInputRef = useRef<HTMLInputElement | null>(null);
  const [labelDraft, setLabelDraft] = useState('');

  // Close context menu on outside pointerdown, wheel, or Escape
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) onCloseMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseMenu();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const btns = Array.from(
          menuRef.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)') ?? [],
        );
        if (!btns.length) return;
        const idx = btns.indexOf(document.activeElement as HTMLButtonElement);
        const next =
          e.key === 'ArrowDown'
            ? btns[(idx + 1 + btns.length) % btns.length]
            : btns[(idx - 1 + btns.length) % btns.length];
        next?.focus();
      }
    };
    const onWheel = () => onCloseMenu();
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('wheel', onWheel, { passive: true });
    requestAnimationFrame(() => {
      menuRef.current?.focus();
    });
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('wheel', onWheel);
    };
  }, [menu, onCloseMenu]);

  // Seed & focus inline label editor when editingConnection opens
  useEffect(() => {
    if (!editingConnection) return;
    const current = connections.find((c) => c.id === editingConnection.connectionId);
    setLabelDraft(current?.label ?? '');
    requestAnimationFrame(() => {
      labelInputRef.current?.focus();
      labelInputRef.current?.select();
    });
  }, [editingConnection, connections]);

  const rows: MenuRow[] = [];
  let headerLabel: string | null = null;

  if (menu) {
    if (menu.kind === 'item' && menu.itemId) {
      const target = selectedItems.find((it) => it.id === menu.itemId) ?? selectedItems[0];
      const isFolder = Boolean(target?.kind === 'folder' && target.folderPortal?.targetFolderId);
      headerLabel = target ? target.title : 'Item';
      rows.push(
        {
          id: 'inspect',
          label: isFolder ? 'Open folder' : 'Inspect',
          shortcut: 'Enter',
          icon: <InspectIcon size={15} />,
          onSelect: () => {
            if (isFolder && target?.folderPortal?.targetFolderId) {
              onOpenFolder(target.folderPortal.targetFolderId);
            } else {
              onInspect(menu.itemId!);
            }
          },
        },
        {
          id: 'link-from',
          label: 'Link to another item…',
          shortcut: 'L',
          icon: <ConnectLineIcon size={15} />,
          onSelect: () => onStartConnectFrom(menu.itemId!),
        },
        {
          id: 'pin',
          label: 'Drop critique pin',
          shortcut: 'C',
          icon: <PinCommentIcon size={15} />,
          onSelect: () => onPlacePin(menu.itemId!),
        },
        {
          id: 'duplicate',
          label: 'Duplicate',
          shortcut: '⌘D',
          icon: <DuplicateIcon size={15} />,
          onSelect: onDuplicateSelected,
        },
      );
      if (target && !target.frame && target.kind !== 'folder') {
        if (target.kind === 'video' && onExtractShotStrip) {
          rows.push({
            id: 'shot-strip',
            label: 'Extract 6-shot strip',
            icon: <ExtractFrameIcon size={15} />,
            onSelect: () => onExtractShotStrip(target),
          });
        }
        if (onExtractPalette && target.typography?.classification !== 'Color swatch') {
          rows.push({
            id: 'extract-palette',
            label: 'Extract color palette',
            onSelect: () => onExtractPalette(target),
          });
        }
        if (onFindSimilar) {
          rows.push({
            id: 'find-similar',
            label: 'Find similar references',
            icon: <RelatedIcon size={15} />,
            onSelect: () => onFindSimilar(target.id),
          });
        }
      }
      if (selectedHasConnections) {
        rows.push({
          id: 'unlink',
          label: 'Unlink lines',
          onSelect: onUnlinkSelected,
        });
      }
      rows.push(
        { separator: true, id: 'sep-del' },
        {
          id: 'delete',
          label: 'Delete',
          shortcut: '⌫',
          icon: <TrashIcon size={15} />,
          danger: true,
          onSelect: onDeleteSelected,
        },
      );
    } else if (menu.kind === 'selection') {
      headerLabel = `${selectedItems.length} selected`;
      if (onCreateFrame) {
        rows.push({
          id: 'frame-sel',
          label: 'Frame selection',
          icon: <ArrangeIcon size={15} />,
          onSelect: onCreateFrame,
        });
      }
      rows.push(
        {
          id: 'link-sel',
          label: 'Link with lines',
          shortcut: 'L',
          icon: <ConnectLineIcon size={15} />,
          onSelect: onLinkSelected,
        },
      );
      if (selectedHasConnections) {
        rows.push({
          id: 'unlink-sel',
          label: 'Unlink lines',
          onSelect: onUnlinkSelected,
        });
      }
      rows.push(
        ...(onAlignSelection
          ? [
              {
                id: 'align-left',
                label: 'Align left edges',
                onSelect: () => onAlignSelection('left'),
              },
              {
                id: 'align-top',
                label: 'Align top edges',
                onSelect: () => onAlignSelection('top'),
              },
            ]
          : []),
        ...(onDistributeSelection && selectedItems.length >= 3
          ? [
              {
                id: 'dist-h',
                label: 'Distribute horizontally',
                onSelect: () => onDistributeSelection('horizontal'),
              },
            ]
          : []),
        {
          id: 'tidy-sel',
          label: 'Tidy grid',
          icon: <ArrangeIcon size={15} />,
          onSelect: onTidyArrange,
        },
        {
          id: 'dup-sel',
          label: 'Duplicate',
          shortcut: '⌘D',
          icon: <DuplicateIcon size={15} />,
          onSelect: onDuplicateSelected,
        },
        { separator: true, id: 'sep-sel-del' },
        {
          id: 'del-sel',
          label: `Delete ${selectedItems.length} items`,
          shortcut: '⌫',
          icon: <TrashIcon size={15} />,
          danger: true,
          onSelect: onDeleteSelected,
        },
      );
    } else if (menu.kind === 'connection' && menu.connectionId) {
      const conn = connections.find((c) => c.id === menu.connectionId);
      headerLabel = conn?.label ? `Line · ${conn.label}` : 'Line';
      rows.push(
        {
          id: 'edit-label',
          label: conn?.label ? 'Edit label…' : 'Add label…',
          icon: <NoteIcon size={15} />,
          onSelect: () =>
            onStartEditConnectionLabel(menu.connectionId!, {
              x: menu.clientX,
              y: menu.clientY,
            }),
        },
        {
          id: 'toggle-style',
          label: conn?.style === 'dashed' ? 'Switch to solid line' : 'Switch to dashed line',
          icon: <ConnectLineIcon size={15} />,
          onSelect: () => onToggleConnectionStyle(menu.connectionId!),
        },
        {
          id: 'reverse',
          label: 'Reverse direction',
          onSelect: () => onReverseConnection(menu.connectionId!),
        },
        { separator: true, id: 'sep-line-del' },
        {
          id: 'delete-line',
          label: 'Delete line',
          shortcut: '⌫',
          icon: <TrashIcon size={15} />,
          danger: true,
          onSelect: () => onDeleteConnection(menu.connectionId!),
        },
      );
    } else {
      rows.push(
        {
          id: 'add-note',
          label: 'Add note here',
          icon: <NoteIcon size={15} />,
          onSelect: () => onAddNoteAt(menu.worldPos),
        },
        ...(onAddFrameAt
          ? [
              {
                id: 'add-frame',
                label: 'Add spatial frame',
                icon: <ArrangeIcon size={15} />,
                onSelect: () => onAddFrameAt(menu.worldPos),
              },
            ]
          : []),
        ...(onAddCadAt
          ? [
              {
                id: 'add-cad',
                label: 'Add 3D CAD studio',
                icon: <CubeCadIcon size={15} />,
                onSelect: () => onAddCadAt(menu.worldPos),
              },
            ]
          : []),
        {
          id: 'save-capture',
          label: 'Save link or file…',
          shortcut: 'N',
          icon: <CaptureIcon size={15} />,
          onSelect: onOpenCapture,
        },
        { separator: true, id: 'sep-view' },
        {
          id: 'select-all',
          label: 'Select all',
          shortcut: '⌘A',
          disabled: itemCount === 0,
          onSelect: onSelectAll,
        },
        {
          id: 'fit-all',
          label: 'Fit all',
          shortcut: '0',
          icon: <FitIcon size={15} />,
          disabled: itemCount === 0,
          onSelect: onFitAll,
        },
        {
          id: 'zoom-100',
          label: 'Zoom to 100%',
          onSelect: onZoomReset,
        },
        { separator: true, id: 'sep-hist' },
        {
          id: 'undo',
          label: 'Undo',
          shortcut: '⌘Z',
          icon: <UndoIcon size={15} />,
          disabled: !canUndo,
          onSelect: onUndo,
        },
        {
          id: 'redo',
          label: 'Redo',
          shortcut: '⇧⌘Z',
          icon: <RedoIcon size={15} />,
          disabled: !canRedo,
          onSelect: onRedo,
        },
      );
    }
  }

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;

  const menuW = 224;
  const estMenuH = rows.length * 34 + (headerLabel ? 28 : 12);
  const menuLeft = menu ? Math.max(12, Math.min(vw - menuW - 12, menu.clientX)) : 0;
  const menuTop = menu ? Math.max(12, Math.min(vh - estMenuH - 12, menu.clientY)) : 0;

  const editW = 240;
  const editLeft = editingConnection
    ? Math.max(16, Math.min(vw - editW - 16, editingConnection.screenPos.x - editW / 2))
    : 0;
  const editTop = editingConnection
    ? Math.max(68, Math.min(vh - 120, editingConnection.screenPos.y - 22))
    : 0;

  const showLineBar = Boolean(selectedConnection && !menu && !editingConnection);
  const lineBarW = 276;
  const lineBarLeft =
    selectedConnectionMidpoint && showLineBar
      ? Math.max(16, Math.min(vw - lineBarW - 16, selectedConnectionMidpoint.x - lineBarW / 2))
      : Math.round((vw - lineBarW) / 2);
  const lineBarTop =
    selectedConnectionMidpoint && showLineBar
      ? Math.max(68, Math.min(vh - 132, selectedConnectionMidpoint.y - 50))
      : vh - 136;

  return (
    <>
      {menu && (
        <div
          ref={menuRef}
          tabIndex={-1}
          role="menu"
          aria-label="Canvas context menu"
          data-testid="canvas-context-menu"
          data-menu-kind={menu.kind}
          style={{ left: menuLeft, top: menuTop, width: menuW, transformOrigin: 'top left' }}
          className="relic-enter fixed z-50 outline-none"
          onContextMenu={(e) => e.preventDefault()}
        >
          <Glass variant="regular" className="relic-glass-card rounded-[14px] p-1.5 text-[var(--relic-text-primary)]">
            {headerLabel && (
              <div
                className="truncate px-2.5 pt-1 pb-1.5 text-[11px] font-medium"
                style={{ color: 'var(--relic-text-secondary)' }}
              >
                {headerLabel}
              </div>
            )}
            <div className="flex flex-col gap-0.5">
              {rows.map((row) =>
                'separator' in row ? (
                  <div
                    key={row.id}
                    role="separator"
                    className="my-1 h-px"
                    style={{ backgroundColor: 'var(--relic-hairline)' }}
                  />
                ) : (
                  <button
                    key={row.id}
                    type="button"
                    role="menuitem"
                    disabled={row.disabled}
                    data-testid={`ctx-${row.id}`}
                    onClick={() => {
                      onCloseMenu();
                      row.onSelect();
                    }}
                    className="relic-btn flex min-h-[32px] w-full items-center justify-between gap-2 rounded-[8px] px-2.5 text-start text-[13px] transition-colors hover:bg-[var(--relic-hover-bg)] focus-visible:bg-[var(--relic-hover-bg)] focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
                    style={{
                      color: row.danger ? 'var(--relic-error)' : 'var(--relic-text-primary)',
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="flex w-4 shrink-0 items-center justify-center"
                        style={{ color: row.danger ? 'var(--relic-error)' : 'var(--relic-text-secondary)' }}
                      >
                        {row.icon ?? null}
                      </span>
                      <span className="truncate">{row.label}</span>
                    </span>
                    {row.shortcut && (
                      <span
                        className="shrink-0 text-[11px] font-medium"
                        style={{ color: 'var(--relic-text-secondary)' }}
                      >
                        {row.shortcut}
                      </span>
                    )}
                  </button>
                ),
              )}
            </div>
          </Glass>
        </div>
      )}

      {showLineBar && selectedConnection && (
        <div
          role="toolbar"
          aria-label="Selected line actions"
          data-testid="line-bar"
          style={{ left: lineBarLeft, top: lineBarTop }}
          className="relic-enter fixed z-40"
        >
          <Glass
            variant="regular"
            style={{ borderRadius: 9999 }}
            className="flex h-[38px] items-center gap-1 px-2 text-[12.5px] font-medium text-[var(--relic-text-primary)]"
          >
            <button
              type="button"
              data-testid="line-bar-label"
              onClick={() =>
                onStartEditConnectionLabel(
                  selectedConnection.id,
                  selectedConnectionMidpoint ?? { x: vw / 2, y: vh / 2 },
                )
              }
              className="relic-btn h-[28px] rounded-full px-2.5 text-[12px]"
              style={{ color: 'var(--relic-text-primary)' }}
            >
              {selectedConnection.label ? 'Edit label' : 'Label'}
            </button>
            <button
              type="button"
              data-testid="line-bar-style"
              onClick={() => onToggleConnectionStyle(selectedConnection.id)}
              className="relic-btn h-[28px] rounded-full px-2.5 text-[12px]"
              style={{ color: 'var(--relic-text-secondary)' }}
            >
              {selectedConnection.style === 'dashed' ? 'Solid' : 'Dashed'}
            </button>
            <button
              type="button"
              data-testid="line-bar-reverse"
              onClick={() => onReverseConnection(selectedConnection.id)}
              className="relic-btn h-[28px] rounded-full px-2.5 text-[12px]"
              style={{ color: 'var(--relic-text-secondary)' }}
            >
              Reverse
            </button>
            <div className="mx-0.5 h-4 w-px" style={{ backgroundColor: 'var(--relic-hairline)' }} />
            <button
              type="button"
              data-testid="line-bar-delete"
              aria-label="Delete line"
              title="Delete line (Backspace)"
              onClick={() => onDeleteConnection(selectedConnection.id)}
              className="relic-btn flex h-[28px] w-[28px] items-center justify-center rounded-full"
              style={{ color: 'var(--relic-error)' }}
            >
              <TrashIcon size={14} />
            </button>
          </Glass>
        </div>
      )}

      {editingConnection && (
        <div
          role="dialog"
          aria-label="Edit line label"
          data-testid="line-label-editor"
          style={{ left: editLeft, top: editTop, width: editW }}
          className="relic-enter fixed z-50"
        >
          <Glass variant="regular" className="relic-glass-card rounded-[12px] p-1.5 text-[var(--relic-text-primary)]">
            <form
              className="flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                onCommitConnectionLabel(editingConnection.connectionId, labelDraft);
              }}
            >
              <label htmlFor="line-label-input" className="sr-only">
                Line label
              </label>
              <input
                id="line-label-input"
                ref={labelInputRef}
                type="text"
                maxLength={48}
                value={labelDraft}
                onChange={(e) => setLabelDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    onCancelEditConnectionLabel();
                  }
                }}
                placeholder="Line label…"
                data-testid="line-label-input"
                className="relic-field h-[30px] min-w-0 flex-1 px-2.5 text-[13px] outline-none"
              />
              <button
                type="submit"
                data-testid="line-label-save"
                className="relic-btn h-[30px] shrink-0 rounded-[8px] px-2.5 text-[12px] font-medium"
                style={{
                  backgroundColor: 'var(--relic-active-bg)',
                  color: 'var(--relic-text-primary)',
                }}
              >
                Save
              </button>
            </form>
          </Glass>
        </div>
      )}
    </>
  );
}

export default CanvasContextMenu;
