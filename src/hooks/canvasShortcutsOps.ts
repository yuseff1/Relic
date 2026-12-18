import type { CanvasEngine } from '../canvas/CanvasEngine';
import type { LibrarySession } from './useLibrarySession';
import type { CanvasShortcutExtras, CaptureShortcutHandlers } from './useCanvasShortcuts';

export interface ShortcutRuntimeCtx {
  session: LibrarySession;
  capture: CaptureShortcutHandlers;
  engineRef: React.MutableRefObject<CanvasEngine | null>;
  setCaptureOpen: React.Dispatch<React.SetStateAction<boolean>>;
  getPasteWorldPos?: () => { x: number; y: number } | undefined;
  extras?: CanvasShortcutExtras;
}

export function attachCanvasShortcutListeners(getCtx: () => ShortcutRuntimeCtx): () => void {
  const onPaste = (e: ClipboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    ) {
      return;
    }

    const dt = e.clipboardData;
    if (!dt) return;
    const { capture, getPasteWorldPos } = getCtx();
    const atWorld = getPasteWorldPos?.();

    const mediaFiles: File[] = [];
    for (const item of Array.from(dt.items)) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f && (f.type.startsWith('image/') || f.type.startsWith('video/'))) {
          mediaFiles.push(f);
        }
      }
    }
    if (mediaFiles.length > 0) {
      e.preventDefault();
      void capture.handleCaptureFiles(mediaFiles, atWorld);
      return;
    }

    const text = dt.getData('text/plain')?.trim() || '';
    if (text) {
      e.preventDefault();
      capture.handleCaptureSmartText(text, atWorld);
      return;
    }

    const html = dt.getData('text/html');
    if (html) {
      e.preventDefault();
      void import('../core/capture').then(({ extractImageUrlFromHtml }) => {
        const url = extractImageUrlFromHtml(html);
        if (url) capture.handleCaptureUrl(url, atWorld);
      });
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const { session, engineRef, setCaptureOpen, extras } = getCtx();
    const {
      itemsRef,
      selectedIds,
      inspectedId,
      searchQuery,
      folderPath,
      enterFolder,
      navigateUp,
      setSelectedIds,
      setInspectedId,
      setSearchQuery,
      handleUndo,
      handleRedo,
      handleDuplicateSelected,
      handleDeleteIds,
      handleMoveCommit,
    } = session;

    const target = e.target as HTMLElement | null;
    const inField =
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();

    if (mod && (key === 'z' || e.code === 'KeyZ')) {
      if (inField) return;
      e.preventDefault();
      if (e.shiftKey) void (extras?.onRedo ? extras.onRedo() : handleRedo());
      else void (extras?.onUndo ? extras.onUndo() : handleUndo());
      return;
    }
    if (mod && (key === 'y' || e.code === 'KeyY') && !inField) {
      e.preventDefault();
      void (extras?.onRedo ? extras.onRedo() : handleRedo());
      return;
    }
    if (mod && key === 'd' && !inField && selectedIds.length > 0) {
      e.preventDefault();
      handleDuplicateSelected();
      return;
    }
    if (mod && key === 'a' && !inField) {
      e.preventDefault();
      extras?.onClearConnectionSelection?.();
      setSelectedIds(itemsRef.current.map((it) => it.id));
      return;
    }

    if (inField) {
      if (e.key === 'Escape' && inspectedId) {
        e.preventDefault();
        setInspectedId(null);
      }
      return;
    }

    if (e.key === 'Escape') {
      if (extras?.onCloseContextMenu?.()) return;
      if (engineRef.current?.cancelConnectMode()) return;
      if (engineRef.current?.cancelActiveDrag()) return;
      if (extras?.selectedConnectionId) {
        extras.onClearConnectionSelection?.();
        return;
      }
      if (inspectedId) {
        setInspectedId(null);
      } else if (searchQuery) {
        setSearchQuery('');
      } else if (selectedIds.length > 0) {
        setSelectedIds([]);
      }
      return;
    }

    if (e.altKey && e.key === 'ArrowUp' && folderPath.length > 1) {
      e.preventDefault();
      navigateUp();
      return;
    }

    if (e.key === 'Backspace' || e.key === 'Delete') {
      if (selectedIds.length > 0) {
        e.preventDefault();
        handleDeleteIds(selectedIds);
        return;
      }
      if (extras?.selectedConnectionId && extras.onDeleteConnection) {
        e.preventDefault();
        extras.onDeleteConnection(extras.selectedConnectionId);
        return;
      }
    }

    if (e.key === 'Backspace' && selectedIds.length === 0 && folderPath.length > 1) {
      e.preventDefault();
      navigateUp();
      return;
    }

    if (e.key === 'Enter' && selectedIds.length === 1) {
      e.preventDefault();
      const selected = itemsRef.current.find((r) => r.id === selectedIds[0]);
      if (selected?.kind === 'folder' && selected.folderPortal?.targetFolderId) {
        void enterFolder(selected.folderPortal.targetFolderId);
      } else {
        setInspectedId(selectedIds[0]);
      }
      return;
    }

    if (key === 'n' && !mod) {
      e.preventDefault();
      setCaptureOpen((v) => !v);
      return;
    }

    if (key === 'l' && !mod) {
      if (selectedIds.length >= 2 && extras?.onLinkSelected) {
        e.preventDefault();
        extras.onLinkSelected();
        return;
      }
      if (selectedIds.length === 1 && extras?.onStartConnectFrom) {
        e.preventDefault();
        extras.onStartConnectFrom(selectedIds[0]);
        return;
      }
    }

    if (key === 'c' && !mod && selectedIds.length === 1 && extras?.onPinSelected) {
      e.preventDefault();
      extras.onPinSelected(selectedIds[0]);
      return;
    }

    if ((e.key === '0' || key === 'f') && !mod) {
      e.preventDefault();
      engineRef.current?.fitItems(itemsRef.current, inspectedId ? 420 : 0, true);
      return;
    }

    if ((e.key === '=' || e.key === '+') && !mod) {
      e.preventDefault();
      engineRef.current?.zoomBy(1.35, false);
      return;
    }

    if (e.key === '-' && !mod) {
      e.preventDefault();
      engineRef.current?.zoomBy(1 / 1.35, false);
      return;
    }

    if (
      selectedIds.length > 0 &&
      (e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight')
    ) {
      e.preventDefault();
      const step = e.shiftKey ? 40 : 8;
      const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
      const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
      const moves = new Map<string, { x: number; y: number }>();
      for (const id of selectedIds) {
        const it = itemsRef.current.find((r) => r.id === id);
        if (it) moves.set(id, { x: it.x + dx, y: it.y + dy });
      }
      handleMoveCommit(moves);
    }
  };

  window.addEventListener('paste', onPaste);
  window.addEventListener('keydown', onKeyDown);
  return () => {
    window.removeEventListener('paste', onPaste);
    window.removeEventListener('keydown', onKeyDown);
  };
}
