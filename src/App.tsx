import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Button } from './components/RelicPrimitives';
import type { CameraState } from './types/relic';
import { DEFAULT_CAMERA } from './core/camera';
import type { CanvasEngine } from './canvas/CanvasEngine';
import { CanvasStage, type SelectionScreenRect } from './components/CanvasStage';
import { ToastRegion } from './components/ToastRegion';
import { useLibrarySession } from './hooks/useLibrarySession';
import { useCaptureActions } from './hooks/useCaptureActions';
import { useCanvasShortcuts } from './hooks/useCanvasShortcuts';

const LazyCornerControls = lazy(() => import('./components/CornerControls'));
const LazySelectionBar = lazy(() => import('./components/SelectionBar'));
const LazyInspectorSheet = lazy(() => import('./components/InspectorSheet'));
const LazyPromptBar = lazy(() => import('./components/PromptBar'));

import { desktop } from './desktop';

export function App() {
  const [selectionRect, setSelectionRect] = useState<SelectionScreenRect | null>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(Math.round(DEFAULT_CAMERA.z * 100));
  const [captureOpen, setCaptureOpen] = useState(false);

  const engineRef = useRef<CanvasEngine | null>(null);
  const cameraRef = useRef<CameraState>({ ...DEFAULT_CAMERA });
  const promptInputRef = useRef<HTMLInputElement | null>(null);
  const clearSelectionRect = useCallback(() => setSelectionRect(null), []);

  const session = useLibrarySession(engineRef, cameraRef, setZoomPercent, clearSelectionRect);
  const capture = useCaptureActions(session, engineRef);
  useCanvasShortcuts(session, capture, engineRef, setCaptureOpen);

  const refreshGlassRef = useRef<number | null>(null);
  const scheduleGlassRefresh = useCallback(() => {
    if (typeof document === 'undefined') return;
    if (refreshGlassRef.current !== null) cancelAnimationFrame(refreshGlassRef.current);
    refreshGlassRef.current = requestAnimationFrame(() => {
      refreshGlassRef.current = null;
      document.querySelectorAll('[data-glass-host]').forEach((el) => {
        el.dispatchEvent(new Event('glass-measure'));
      });
    });
  }, []);

  useEffect(() => {
    const timer = setTimeout(scheduleGlassRefresh, 90);
    return () => clearTimeout(timer);
  }, [session.items, session.activeWorkspace.id, scheduleGlassRefresh]);

  const handleCameraChange = useCallback(
    (cam: CameraState, settled: boolean) => {
      const pct = Math.round(cam.z * 100);
      setZoomPercent((prev) => (prev === pct ? prev : pct));
      if (settled) {
        scheduleGlassRefresh();
        if (!session.activeWorkspaceRef.current.isDemo) {
          session.persistCameraDebounced(session.activeWorkspaceRef.current.id, cam);
        }
      }
    },
    [scheduleGlassRefresh, session],
  );

  const handleInteractionChange = useCallback(
    (kind: 'pan' | 'zoom' | 'drag' | null) => {
      if (kind) session.runtime.scheduler.beginHumanInteraction(kind);
      else {
        session.runtime.scheduler.endHumanInteraction();
        session.runtime.resumeDeferredJobs();
      }
    },
    [session.runtime],
  );

  const verificationStarted = useRef(false);
  useEffect(() => {
    if (!session.ready || !desktop || !('__RELIC_VERIFY__' in window) || verificationStarted.current) return;
    verificationStarted.current = true;
    void import('./desktopVerification').then(m => m.verify(session, capture));
  }, [session, capture]);

  const isEmpty = session.ready && session.items.length === 0;
  const isNestedFolder = session.folderPath.length > 1;

  return (
    <main
      className="relative h-dvh w-full overflow-hidden"
      style={{ backgroundColor: 'var(--relic-canvas)' }}
      data-workspace={session.activeWorkspace.id}
      data-folder={session.activeFolderId}
      data-item-count={session.items.length}
    >
      {/* Full-viewport infinite dark canvas */}
      <CanvasStage
        items={session.items}
        selectedIds={session.selectedIds}
        searchMatchIds={session.searchState.matchedIds}
        cameraRef={cameraRef}
        engineRef={engineRef}
        onSelect={session.setSelectedIds}
        onInspect={(id) => {
          session.setSelectedIds([id]);
          session.setInspectedId(id);
        }}
        onOpenFolder={(folderId) => void session.enterFolder(folderId)}
        onMoveCommit={session.handleMoveCommit}
        onCameraChange={handleCameraChange}
        onSelectionScreenRect={setSelectionRect}
        onInteractionChange={handleInteractionChange}
        onDropFiles={(files, worldPos) => void capture.handleCaptureFiles(files, worldPos)}
        onDropUrl={(url, worldPos) => {
          const res = capture.handleCaptureUrl(url, worldPos);
          if (!res.ok) {
            capture.handleCaptureNote(url.slice(0, 72), url.length > 72 ? url : '', worldPos);
          }
        }}
        resolveAssetBlob={session.resolveAssetBlob}
      />

      {/* Quiet Empty State — disappears the instant the first reference arrives (DESIGN.md) */}
      {isEmpty && (
        <div
          className="pointer-events-none fixed inset-0 z-10 flex flex-col items-center justify-center px-6 text-center"
          data-testid="empty-state"
        >
          <p
            className="text-[15px] font-medium leading-6"
            style={{ color: 'var(--relic-text-primary)' }}
          >
            {isNestedFolder ? 'This folder is empty' : 'Paste a link or drop a file'}
          </p>
          <div className="pointer-events-auto mt-3">
            <Button variant="glass" size="md" onClick={() => setCaptureOpen(true)}>
              Save a link or file
            </Button>
          </div>
        </div>
      )}

      {/* Four-corner floating controls (code-split Liquid Glass HUD) */}
      <Suspense fallback={null}>
        <LazyCornerControls
          folderSession={session}
          folderCamera={cameraRef}
          workspaces={session.workspaces}
          activeWorkspace={session.activeWorkspace}
          demoWorkspace={session.demoWorkspace}
          folderPath={session.folderPath}
          itemCount={session.items.length}
          zoomPercent={zoomPercent}
          canUndo={session.history.past.length > 0}
          canRedo={session.history.future.length > 0}
          hasSelection={session.selectedIds.length > 0}
          captureOpen={captureOpen}
          onCaptureOpenChange={setCaptureOpen}
          onSelectWorkspace={(id) => void session.loadWorkspace(id)}
          onCreateWorkspace={(name) => void session.handleCreateWorkspace(name)}
          onNavigateUp={session.navigateUp}
          onCreateFolder={(name, desc) => void session.createFolder(name, desc)}
          onUndo={() => void session.handleUndo()}
          onRedo={() => void session.handleRedo()}
          onTidyArrange={session.handleTidyArrange}
          onZoomIn={() => engineRef.current?.zoomBy(1.35, false)}
          onZoomOut={() => engineRef.current?.zoomBy(1 / 1.35, false)}
          onZoomReset={() => {
            const c = engineRef.current?.getCamera() ?? DEFAULT_CAMERA;
            engineRef.current?.setCamera({ x: c.x, y: c.y, z: 1 }, true);
          }}
          onZoomFit={() =>
            engineRef.current?.fitItems(session.items, session.inspectedId ? 420 : 0, true)
          }
          onCaptureUrl={(url) => capture.handleCaptureUrl(url)}
          onCaptureFiles={(files) => void capture.handleCaptureFiles(files)}
          onCaptureNote={(title, body) => capture.handleCaptureNote(title, body)}
          onCaptureTypography={capture.handleCaptureTypography}
          onExportLibrary={() => void session.handleExportLibrary()}
          onImportLibrary={(file) => void session.handleImportLibrary(file)}
        />
      </Suspense>

      {/* Centered bottom prompt bar (code-split to keep initial boot lean) */}
      <Suspense fallback={null}>
        <LazyPromptBar
          query={session.searchQuery}
          onQueryChange={session.setSearchQuery}
          onSubmit={(raw) => session.handlePromptSubmit(raw, promptInputRef)}
          onClear={() => session.setSearchQuery('')}
          matchCount={session.searchState.rankedIds.length}
          totalCount={session.items.length}
          isSearchActive={session.searchState.isActive}
          inputRef={promptInputRef}
        />
      </Suspense>

      {/* Floating contextual selection bar */}
      {session.selectedItems.length > 0 && (
        <Suspense fallback={null}>
          <LazySelectionBar
            selectedItems={session.selectedItems}
            screenRect={selectionRect}
            inspectorOpen={Boolean(session.inspectedItem)}
            onInspect={(id) => session.setInspectedId(id)}
            onOpenFolder={(folderId) => void session.enterFolder(folderId)}
            onExtractVideoFrame={(item) => void capture.handleQuickExtractFromSelection(item)}
            onTidySelection={session.handleTidyArrange}
            onDuplicate={session.handleDuplicateSelected}
            onDelete={() => session.handleDeleteIds(session.selectedIds)}
          />
        </Suspense>
      )}

      {/* Lazy-loaded Contextual Inspector sheet */}
      {session.inspectedItem && (
        <Suspense fallback={null}>
          <LazyInspectorSheet
            item={session.inspectedItem}
            allItems={session.items}
            resolveAssetBlob={session.resolveAssetBlob}
            onClose={() => {
              void session.flushPendingEdits();
              session.setInspectedId(null);
            }}
            onUpdate={session.stageMetadataEdit}
            onFlushEdits={() => void session.flushPendingEdits()}
            onDelete={(id) => session.handleDeleteIds([id])}
            onExtractFrame={(parent, blob, sec, w, h) =>
              void capture.handleExtractFrame(parent, blob, sec, w, h)
            }
            onFetchPreview={desktop ? undefined : capture.handleFetchPreview}
            onFocusItem={(id) => {
              session.focusReference(id);
              session.setInspectedId(id);
            }}
          />
        </Suspense>
      )}

      {/* Accessible status & undo toast region */}
      <ToastRegion toast={session.toast} onDismiss={session.dismissToast} />
    </main>
  );
}

export default App;
