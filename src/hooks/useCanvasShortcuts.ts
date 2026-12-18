import { useEffect, useRef } from 'react';
import type { CanvasEngine } from '../canvas/CanvasEngine';
import type { LibrarySession } from './useLibrarySession';

export interface CaptureShortcutHandlers {
  handleCaptureUrl: (rawUrl: string, atWorld?: { x: number; y: number }) => { ok: boolean; error?: string };
  handleCaptureFiles: (files: FileList | File[], atWorld?: { x: number; y: number }) => Promise<void>;
  handleCaptureSmartText: (rawText: string, atWorld?: { x: number; y: number }) => void;
}

export interface CanvasShortcutExtras {
  selectedConnectionId?: string | null;
  onClearConnectionSelection?: () => void;
  onDeleteConnection?: (id: string) => void;
  onLinkSelected?: () => void;
  onStartConnectFrom?: (itemId: string) => void;
  onPinSelected?: (itemId: string) => void;
  onUndo?: () => void | Promise<void>;
  onRedo?: () => void | Promise<void>;
  onCloseContextMenu?: () => boolean;
}

export function useCanvasShortcuts(
  session: LibrarySession,
  capture: CaptureShortcutHandlers,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
  setCaptureOpen: React.Dispatch<React.SetStateAction<boolean>>,
  getPasteWorldPos?: () => { x: number; y: number } | undefined,
  extras?: CanvasShortcutExtras,
): void {
  const ctxRef = useRef({ session, capture, engineRef, setCaptureOpen, getPasteWorldPos, extras });
  ctxRef.current = { session, capture, engineRef, setCaptureOpen, getPasteWorldPos, extras };

  useEffect(() => {
    let active = true;
    let dispose: (() => void) | undefined;
    void import('./canvasShortcutsOps').then(({ attachCanvasShortcutListeners }) => {
      if (!active) return;
      dispose = attachCanvasShortcutListeners(() => ctxRef.current);
    });
    return () => {
      active = false;
      dispose?.();
    };
  }, []);
}
