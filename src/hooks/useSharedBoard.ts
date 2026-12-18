import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { CanvasEngine, CanvasTheme } from '../canvas/CanvasEngine';
import type { SharedBoardSnapshot } from '../core/boardShare';
import type { LibrarySession } from './useLibrarySession';
import type { useMcpBridge } from './useMcpBridge';

type McpBridge = ReturnType<typeof useMcpBridge>;

export function useSharedBoard(
  session: LibrarySession,
  mcp: McpBridge,
  engineRef: RefObject<CanvasEngine | null>,
  theme: CanvasTheme,
  setTheme: (next: CanvasTheme) => void,
  desktop: boolean,
) {
  const [sharedBoard, setSharedBoard] = useState<SharedBoardSnapshot | null>(null);
  const [remixing, setRemixing] = useState(false);

  useEffect(() => {
    if (desktop || !session.ready || !window.location.search.includes('board=')) return;
    void import('./boardShareOps').then(async ({ maybeLoadBoardFromUrlOp }) => {
      const board = await maybeLoadBoardFromUrlOp();
      if (!board) {
        session.showToast('Shared board link not found', { tone: 'error' });
        return;
      }
      setSharedBoard(board);
      setTheme(board.theme);
      requestAnimationFrame(() => engineRef.current?.fitItems(board.items, 0, true));
    });
  }, [desktop, engineRef, session, setTheme]);

  const remix = useCallback(() => {
    if (!sharedBoard || remixing) return;
    setRemixing(true);
    void import('./boardShareOps')
      .then(({ remixSharedBoardOp }) =>
        remixSharedBoardOp({
          board: sharedBoard,
          session,
          engine: engineRef.current,
          currentConnections: mcp.connections,
          setConnections: mcp.setConnections,
          currentComments: mcp.folderComments,
          setComments: mcp.setComments,
        }),
      )
      .finally(() => {
        setRemixing(false);
        setSharedBoard(null);
      });
  }, [engineRef, mcp, remixing, session, sharedBoard]);

  const exit = useCallback(() => {
    setSharedBoard(null);
    void import('./boardShareOps').then(({ clearBoardUrlParam }) => clearBoardUrlParam());
    requestAnimationFrame(() => engineRef.current?.fitItems(session.items, 0, true));
  }, [engineRef, session.items]);

  const shareProps =
    desktop || sharedBoard
      ? undefined
      : {
          defaultTitle:
            session.folderPath.length > 1
              ? session.folderPath[session.folderPath.length - 1]?.name ?? session.activeWorkspace.name
              : session.activeWorkspace.name,
          cadCount: session.items.filter((it) => Boolean(it.cadArtifact)).length,
          connectionCount: mcp.folderConnections.length,
          onPublish: async (title: string) => {
            const { publishCurrentBoardOp } = await import('./boardShareOps');
            return publishCurrentBoardOp({
              title,
              theme,
              items: session.items,
              connections: mcp.folderConnections,
              comments: mcp.folderComments,
            });
          },
          onPreviewShared: (snap: SharedBoardSnapshot) => {
            setSharedBoard(snap);
            void import('./boardShareOps').then(({ setBoardUrlParam }) => setBoardUrlParam(snap.slug));
            requestAnimationFrame(() => engineRef.current?.fitItems(snap.items, 0, true));
          },
        };

  return { sharedBoard, remixing, remix, exit, shareProps };
}
