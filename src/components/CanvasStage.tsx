import { useEffect, useRef, useState } from 'react';
import { Glass } from './RelicPrimitives';
import type { CameraState, CanvasConnection, ReferenceItem } from '../types/relic';
import {
  CanvasEngine,
  type CanvasContextMenuTarget,
  type CanvasEngineCallbacks,
  type CanvasTheme,
} from '../canvas/CanvasEngine';

export interface SelectionScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface CanvasStageProps {
  theme: CanvasTheme;
  items: ReferenceItem[];
  connections?: CanvasConnection[];
  selectedIds: string[];
  selectedConnectionId?: string | null;
  searchMatchIds: Set<string> | null;
  cameraRef: React.MutableRefObject<CameraState>;
  engineRef: React.MutableRefObject<CanvasEngine | null>;
  onSelect: (ids: string[]) => void;
  onInspect: (id: string) => void;
  onOpenFolder?: (folderId: string) => void;
  onMoveCommit: (moves: Map<string, { x: number; y: number }>) => Promise<boolean>;
  onCameraChange: (cam: CameraState, settled: boolean) => void;
  onSelectionScreenRect: (rect: SelectionScreenRect | null) => void;
  onInteractionChange?: (kind: 'pan' | 'zoom' | 'drag' | null) => void;
  onFrameTransform?: CanvasEngineCallbacks['onFrameTransform'];
  onConnectItems?: (sourceId: string, targetId: string) => void;
  onSelectConnection?: (connectionId: string | null) => void;
  onEditConnectionLabel?: (connectionId: string, screenPos: { x: number; y: number }) => void;
  onContextMenu?: (target: CanvasContextMenuTarget) => void;
  onDropFiles: (files: FileList, worldPos: { x: number; y: number }) => void;
  onDropUrl: (url: string, worldPos: { x: number; y: number }) => void;
  resolveAssetBlob: (assetId: string) => Promise<Blob | null>;
}

const EMPTY_CONNECTIONS: CanvasConnection[] = [];

export function CanvasStage({
  theme,
  items,
  connections = EMPTY_CONNECTIONS,
  selectedIds,
  selectedConnectionId = null,
  searchMatchIds,
  cameraRef,
  engineRef,
  onSelect,
  onInspect,
  onOpenFolder,
  onMoveCommit,
  onCameraChange,
  onSelectionScreenRect,
  onInteractionChange,
  onFrameTransform,
  onConnectItems,
  onSelectConnection,
  onEditConnectionLabel,
  onContextMenu,
  onDropFiles,
  onDropUrl,
  resolveAssetBlob,
}: CanvasStageProps) {
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragDepthRef = useRef(0);

  const callbacksRef = useRef({
    onSelect,
    onInspect,
    onOpenFolder,
    onMoveCommit,
    onCameraChange,
    onSelectionScreenRect,
    onInteractionChange,
    onFrameTransform,
    onConnectItems,
    onSelectConnection,
    onEditConnectionLabel,
    onContextMenu,
  });
  callbacksRef.current = {
    onSelect,
    onInspect,
    onOpenFolder,
    onMoveCommit,
    onCameraChange,
    onSelectionScreenRect,
    onInteractionChange,
    onFrameTransform,
    onConnectItems,
    onSelectConnection,
    onEditConnectionLabel,
    onContextMenu,
  };

  useEffect(() => {
    const el = canvasElRef.current;
    if (!el) return;

    const engine = new CanvasEngine(
      el,
      {
        onSelect: (ids) => callbacksRef.current.onSelect(ids),
        onInspect: (id) => callbacksRef.current.onInspect(id),
        onOpenFolder: (folderId) => callbacksRef.current.onOpenFolder?.(folderId),
        onMoveCommit: (moves) => callbacksRef.current.onMoveCommit(moves),
        onCameraChange: (cam, settled) => {
          cameraRef.current = cam;
          callbacksRef.current.onCameraChange(cam, settled);
        },
        onSelectionScreenRect: (rect) => callbacksRef.current.onSelectionScreenRect(rect),
        onInteractionChange: (kind) => callbacksRef.current.onInteractionChange?.(kind),
        onFrameTransform: (cam, vw, vh, dragPositions, mode) =>
          callbacksRef.current.onFrameTransform?.(cam, vw, vh, dragPositions, mode),
        onConnectItems: (s, t) => callbacksRef.current.onConnectItems?.(s, t),
        onSelectConnection: (id) => callbacksRef.current.onSelectConnection?.(id),
        onEditConnectionLabel: (id, pos) => callbacksRef.current.onEditConnectionLabel?.(id, pos),
        onContextMenu: (target) => callbacksRef.current.onContextMenu?.(target),
      },
      resolveAssetBlob,
    );

    engineRef.current = engine;
    engine.setTheme(theme);
    engine.setCamera(cameraRef.current, false);

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [cameraRef, engineRef, resolveAssetBlob]);

  useEffect(() => { engineRef.current?.setTheme(theme); }, [theme, engineRef]);
  useEffect(() => { engineRef.current?.setItems(items); }, [items, engineRef]);
  useEffect(() => { engineRef.current?.setConnections(connections); }, [connections, engineRef]);
  useEffect(() => { engineRef.current?.setSelectedIds(selectedIds); }, [selectedIds, engineRef]);
  useEffect(() => { engineRef.current?.setSelectedConnectionId(selectedConnectionId); }, [selectedConnectionId, engineRef]);
  useEffect(() => { engineRef.current?.setSearchMatchIds(searchMatchIds); }, [searchMatchIds, engineRef]);

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragOver(false);

    const worldPos = engineRef.current
      ? engineRef.current.screenPointToWorld(e.clientX, e.clientY)
      : { x: 0, y: 0 };

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onDropFiles(e.dataTransfer.files, worldPos);
      return;
    }

    const html = e.dataTransfer.getData('text/html');
    const uriList = e.dataTransfer.getData('text/uri-list');
    const plainText = e.dataTransfer.getData('text/plain')?.trim() || '';
    if (!html && !uriList) {
      if (plainText) onDropUrl(plainText, worldPos);
      return;
    }
    void import('../core/capture').then(({ extractFirstUrlFromUriList, extractImageUrlFromHtml }) => {
      const droppedUrl = extractImageUrlFromHtml(html) || extractFirstUrlFromUriList(uriList) || plainText;
      if (droppedUrl) onDropUrl(droppedUrl, worldPos);
    });
  };

  return (
    <div
      className="fixed inset-0 h-full w-full select-none"
      style={{ touchAction: 'none' }}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      data-testid="canvas-stage"
    >
      <canvas
        ref={canvasElRef}
        tabIndex={0}
        role="region"
        data-glisse-backdrop=""
        className="block h-full w-full outline-none"
        aria-label="Relic infinite reference canvas"
        data-testid="relic-canvas"
      />

      {isDragOver && (
        <div
          className="pointer-events-none fixed inset-4 z-40 flex items-center justify-center rounded-2xl border border-dashed"
          style={{
            borderColor: 'var(--relic-accent)',
            backgroundColor: 'var(--relic-drop-backdrop)',
          }}
        >
          <Glass
            variant="regular"
            style={{ borderRadius: 9999 }}
            className="px-5 py-2.5 text-[14px] font-medium text-[var(--relic-text-primary)]"
          >
            Drop to save on canvas
          </Glass>
        </div>
      )}
    </div>
  );
}
