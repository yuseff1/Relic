import { useEffect } from 'react';
import { extractImageUrlFromHtml, validateCaptureUrl } from '../core/capture';
import type { CanvasEngine } from '../canvas/CanvasEngine';
import type { LibrarySession } from './useLibrarySession';

interface CaptureShortcutHandlers {
  handleCaptureUrl: (rawUrl: string) => { ok: boolean; error?: string };
  handleCaptureFiles: (files: FileList | File[]) => Promise<void>;
  handleCaptureNote: (title: string, body: string) => void;
}

export function useCanvasShortcuts(
  session: LibrarySession,
  capture: CaptureShortcutHandlers,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
  setCaptureOpen: React.Dispatch<React.SetStateAction<boolean>>,
): void {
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

  const { handleCaptureFiles, handleCaptureNote, handleCaptureUrl } = capture;

  // Global clipboard paste capture (one deliberate action: Cmd/Ctrl+V)
  useEffect(() => {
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
        void handleCaptureFiles(mediaFiles);
        return;
      }

      const text = dt.getData('text/plain')?.trim() || '';
      const htmlImgUrl = extractImageUrlFromHtml(dt.getData('text/html'));

      if (text) {
        const asUrl = validateCaptureUrl(text);
        if (asUrl.ok) {
          e.preventDefault();
          handleCaptureUrl(text);
          return;
        }
      }

      if (htmlImgUrl) {
        e.preventDefault();
        handleCaptureUrl(htmlImgUrl);
        return;
      }

      if (!text) return;
      e.preventDefault();
      const lines = text.split(/\r?\n/).filter(Boolean);
      const title = (lines[0] || text).slice(0, 72);
      const body = lines.length > 1 ? lines.slice(1).join('\n') : text.length > 72 ? text : '';
      handleCaptureNote(title, body);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleCaptureFiles, handleCaptureNote, handleCaptureUrl]);

  // Global keyboard shortcuts (zero artificial delay on keyboard actions)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === 'z') {
        if (inField) return;
        e.preventDefault();
        if (e.shiftKey) void handleRedo();
        else void handleUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y' && !inField) {
        e.preventDefault();
        void handleRedo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd' && !inField && selectedIds.length > 0) {
        e.preventDefault();
        handleDuplicateSelected();
        return;
      }
      if (mod && e.key.toLowerCase() === 'a' && !inField) {
        e.preventDefault();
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
        if (engineRef.current?.cancelActiveDrag()) return;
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

      if ((e.key === 'Backspace' || e.key === 'Delete') && selectedIds.length > 0) {
        e.preventDefault();
        handleDeleteIds(selectedIds);
        return;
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

      if (e.key.toLowerCase() === 'n' && !mod) {
        e.preventDefault();
        setCaptureOpen((v) => !v);
        return;
      }

      if ((e.key === '0' || e.key.toLowerCase() === 'f') && !mod) {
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

      // Keyboard nudging (single-pointer / keyboard move alternative per WCAG 2.5.7)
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

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    engineRef,
    enterFolder,
    folderPath.length,
    handleDeleteIds,
    handleDuplicateSelected,
    handleMoveCommit,
    handleRedo,
    handleUndo,
    inspectedId,
    itemsRef,
    navigateUp,
    searchQuery,
    selectedIds,
    setCaptureOpen,
    setInspectedId,
    setSearchQuery,
    setSelectedIds,
  ]);
}
