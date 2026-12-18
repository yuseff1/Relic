import { useCallback } from 'react';
import type { ReferenceItem } from '../types/relic';
import type { CanvasEngine } from '../canvas/CanvasEngine';
import type { LibrarySession } from './useLibrarySession';

const loadCaptureOps = () => import('./captureAsyncOps');

function quickCheckUrl(raw: string): string | null {
  const t = raw.trim();
  if (!t) return 'Paste a web address such as are.na/channel.';
  const m = t.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (m && !['http', 'https'].includes(m[1].toLowerCase())) {
    return 'Only http and https links can be saved. Check the address and try again.';
  }
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    if (!u.hostname.includes('.') || u.hostname.startsWith('.') || u.hostname.endsWith('.')) {
      return 'Enter a complete domain such as are.na or example.com.';
    }
    return null;
  } catch {
    return 'Enter a valid web address such as fontsinuse.com or https://are.na.';
  }
}

export function useCaptureActions(
  session: LibrarySession,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
) {
  const handleFetchPreview = useCallback(
    async (item: ReferenceItem): Promise<void> => {
      const ops = await loadCaptureOps();
      await ops.fetchPreviewOp(session, item);
    },
    [session],
  );

  /**
   * INV-006: Zero automatic outbound network calls on URL paste/submit.
   * Validates synchronously and delegates card creation to lazy captureAsyncOps.
   */
  const handleCaptureUrl = useCallback(
    (rawUrl: string, atWorld?: { x: number; y: number }): { ok: boolean; error?: string } => {
      const err = quickCheckUrl(rawUrl);
      if (err) return { ok: false, error: err };
      void loadCaptureOps().then((ops) => ops.captureUrlCardOp(session, engineRef, rawUrl, atWorld));
      return { ok: true };
    },
    [engineRef, session],
  );

  const handleCaptureFiles = useCallback(
    async (fileList: FileList | File[], atWorld?: { x: number; y: number }) => {
      const ops = await loadCaptureOps();
      await ops.captureFilesOp(session, engineRef, fileList, atWorld);
    },
    [engineRef, session],
  );

  const handleCaptureNote = useCallback(
    (title: string, body: string, atWorld?: { x: number; y: number }) => {
      void loadCaptureOps().then((ops) => ops.captureNoteOp(session, engineRef, title, body, atWorld));
    },
    [engineRef, session],
  );

  const handleCaptureTypography = useCallback(
    (
      family: string,
      glyph: string,
      line: string,
      styleVariant: 'sans' | 'serif' | 'mono',
      atWorld?: { x: number; y: number },
    ) => {
      void loadCaptureOps().then((ops) =>
        ops.captureTypographyOp(session, engineRef, family, glyph, line, styleVariant, atWorld),
      );
    },
    [engineRef, session],
  );

  const handleCaptureSmartText = useCallback(
    (rawText: string, atWorld?: { x: number; y: number }) => {
      void loadCaptureOps().then((ops) =>
        ops.captureSmartTextOp(
          session,
          engineRef,
          rawText,
          { handleCaptureUrl, handleCaptureNote, handleCaptureTypography },
          atWorld,
        ),
      );
    },
    [engineRef, handleCaptureNote, handleCaptureTypography, handleCaptureUrl, session],
  );

  const handleExtractFrame = useCallback(
    async (parentVideo: ReferenceItem, blob: Blob, timeSec: number, width: number, height: number) => {
      const ops = await loadCaptureOps();
      await ops.extractFrameOp(session, parentVideo, blob, timeSec, width, height);
    },
    [session],
  );

  const handleQuickExtractFromSelection = useCallback(
    async (videoItem: ReferenceItem) => {
      const ops = await loadCaptureOps();
      await ops.quickExtractFromSelectionOp(session, videoItem);
    },
    [session],
  );

  const runStudioAction = useCallback(
    async (action: import('./captureAsyncOps').StudioAction) => {
      const ops = await loadCaptureOps();
      await ops.dispatchStudioActionOp(session, engineRef, action);
    },
    [engineRef, session],
  );

  return {
    handleCaptureUrl,
    handleFetchPreview,
    handleCaptureFiles,
    handleCaptureNote,
    handleCaptureTypography,
    handleCaptureSmartText,
    handleExtractFrame,
    handleQuickExtractFromSelection,
    runStudioAction,
  };
}
