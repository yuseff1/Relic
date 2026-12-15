import { useEffect, useRef, useState } from 'react';
import { Glass } from './RelicPrimitives';
import type { CameraState, ReferenceItem } from '../types/relic';
import { CanvasEngine } from '../canvas/CanvasEngine';
import { extractFirstUrlFromUriList, extractImageUrlFromHtml } from '../core/capture';

export interface SelectionScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface CanvasStageProps {
  items: ReferenceItem[];
  selectedIds: string[];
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
  onDropFiles: (files: FileList, worldPos: { x: number; y: number }) => void;
  onDropUrl: (url: string, worldPos: { x: number; y: number }) => void;
  resolveAssetBlob: (assetId: string) => Promise<Blob | null>;
}

export function CanvasStage({
  items,
  selectedIds,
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
  onDropFiles,
  onDropUrl,
  resolveAssetBlob,
}: CanvasStageProps) {
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragDepthRef = useRef(0);

  // Store latest callbacks in refs so the imperative CanvasEngine mounts once cleanly
  const callbacksRef = useRef({
    onSelect,
    onInspect,
    onOpenFolder,
    onMoveCommit,
    onCameraChange,
    onSelectionScreenRect,
    onInteractionChange,
  });
  callbacksRef.current = {
    onSelect,
    onInspect,
    onOpenFolder,
    onMoveCommit,
    onCameraChange,
    onSelectionScreenRect,
    onInteractionChange,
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
      },
      resolveAssetBlob,
    );

    engineRef.current = engine;
    engine.setCamera(cameraRef.current, false);

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [cameraRef, engineRef, resolveAssetBlob]);

  useEffect(() => {
    engineRef.current?.setItems(items);
  }, [items, engineRef]);

  useEffect(() => {
    engineRef.current?.setSelectedIds(selectedIds);
  }, [selectedIds, engineRef]);

  useEffect(() => {
    engineRef.current?.setSearchMatchIds(searchMatchIds);
  }, [searchMatchIds, engineRef]);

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
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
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

    const htmlImgUrl = extractImageUrlFromHtml(e.dataTransfer.getData('text/html'));
    const uriListUrl = extractFirstUrlFromUriList(e.dataTransfer.getData('text/uri-list'));
    const plainText = e.dataTransfer.getData('text/plain')?.trim() || '';
    const droppedUrl = htmlImgUrl || uriListUrl || plainText;
    if (droppedUrl) {
      onDropUrl(droppedUrl, worldPos);
    }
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
            backgroundColor: 'rgba(16, 16, 16, 0.68)',
          }}
        >
          <Glass
            variant="regular"
            style={{ borderRadius: 9999 }}
            className="px-5 py-2.5 text-[14px] font-medium text-[#EEEEEE]"
          >
            Drop to save on canvas
          </Glass>
        </div>
      )}
    </div>
  );
}
