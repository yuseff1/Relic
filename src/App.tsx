import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Button } from './components/RelicPrimitives';
import type { CameraState } from './types/relic';
import { DEFAULT_CAMERA } from './core/camera';
import type { AnticipatedAction } from './core/anticipate';
import type { CanvasContextMenuTarget, CanvasEngine, CanvasTheme } from './canvas/CanvasEngine';
import { CanvasStage, type SelectionScreenRect } from './components/CanvasStage';
import { useLibrarySession } from './hooks/useLibrarySession';
import { useCaptureActions } from './hooks/useCaptureActions';
import { useCanvasShortcuts } from './hooks/useCanvasShortcuts';
import { useCreativeAgent } from './hooks/useCreativeAgent';
import { useMcpBridge } from './hooks/useMcpBridge';
import type { LiveArtifactLayerHandle } from './components/LiveArtifactLayer';
import type { CadArtifactLayerHandle } from './components/CadArtifactLayer';
import type { CritiquePinLayerHandle } from './components/CritiquePinLayer';
import type { EditingConnectionLabel } from './components/CanvasContextMenu';
import { useSharedBoard } from './hooks/useSharedBoard';

const LazyCornerControls = lazy(() => import('./components/CornerControls'));
const LazySelectionBar = lazy(() => import('./components/SelectionBar'));
const LazyInspectorSheet = lazy(() => import('./components/InspectorSheet'));
const LazyPromptBar = lazy(() => import('./components/PromptBar'));
const LazyToastRegion = lazy(() => import('./components/ToastRegion'));
const LazyLiveArtifactLayer = lazy(() => import('./components/LiveArtifactLayer'));
const LazyCadArtifactLayer = lazy(() => import('./components/CadArtifactLayer'));
const LazyCritiquePinLayer = lazy(() => import('./components/CritiquePinLayer'));
const LazyCanvasContextMenu = lazy(() => import('./components/CanvasContextMenu'));
const LazySharedBoardBanner = lazy(() => import('./components/SharedBoardBanner'));

import { desktop } from './desktop';

export function App() {
  const [theme, setTheme] = useState<CanvasTheme>(() =>
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark'
      ? 'dark'
      : 'light',
  );
  const [selectionRect, setSelectionRect] = useState<SelectionScreenRect | null>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(Math.round(DEFAULT_CAMERA.z * 100));
  const [captureOpen, setCaptureOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<CanvasContextMenuTarget | null>(null);
  const [editingConnection, setEditingConnection] = useState<EditingConnectionLabel | null>(null);
  const [lineBarPos, setLineBarPos] = useState<{ x: number; y: number } | null>(null);

  const engineRef = useRef<CanvasEngine | null>(null);
  const liveLayerRef = useRef<LiveArtifactLayerHandle | null>(null);
  const cadLayerRef = useRef<CadArtifactLayerHandle | null>(null);
  const pinLayerRef = useRef<CritiquePinLayerHandle | null>(null);
  const cameraRef = useRef<CameraState>({ ...DEFAULT_CAMERA });
  const promptInputRef = useRef<HTMLInputElement | null>(null);
  const lastPointerScreenRef = useRef<{ x: number; y: number } | null>(null);
  const clearSelectionRect = useCallback(() => setSelectionRect(null), []);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'CANVAS') {
        lastPointerScreenRef.current = { x: e.clientX, y: e.clientY };
      }
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, []);

  const getPasteWorldPos = useCallback(() => {
    const pt = lastPointerScreenRef.current;
    if (!pt || !engineRef.current) return undefined;
    return engineRef.current.screenPointToWorld(pt.x, pt.y);
  }, []);

  const session = useLibrarySession(engineRef, cameraRef, setZoomPercent, clearSelectionRect);
  const capture = useCaptureActions(session, engineRef);
  const creative = useCreativeAgent(session, engineRef);
  const mcp = useMcpBridge(session, engineRef, cameraRef);
  const share = useSharedBoard(session, mcp, engineRef, theme, setTheme, Boolean(desktop));
  const sharedBoard = share.sharedBoard;
  const startConnectFrom = useCallback((itemId: string) => {
    engineRef.current?.startConnectFrom(itemId);
    session.showToast('Click another item to link, or press Esc');
  }, [session]);
  useCanvasShortcuts(session, capture, engineRef, setCaptureOpen, getPasteWorldPos, {
    selectedConnectionId: mcp.selectedConnectionId,
    onClearConnectionSelection: () => mcp.setSelectedConnectionId(null),
    onDeleteConnection: mcp.deleteConnection,
    onLinkSelected: mcp.linkSelectedItems,
    onStartConnectFrom: startConnectFrom,
    onPinSelected: mcp.placePin,
    onUndo: mcp.handleUnifiedUndo,
    onRedo: mcp.handleUnifiedRedo,
    onCloseContextMenu: () => {
      if (editingConnection) { setEditingConnection(null); return true; }
      if (contextMenu) { setContextMenu(null); return true; }
      return false;
    },
  });

  const handleFrameTransform = useCallback(
    (
      cam: CameraState,
      vw: number,
      vh: number,
      dragPositions: ReadonlyMap<string, { x: number; y: number }>,
      mode: 'idle' | 'pan' | 'drag' | 'marquee',
    ) => {
      liveLayerRef.current?.syncTransform(cam, vw, vh, dragPositions, mode);
      cadLayerRef.current?.syncTransform(cam, vw, vh, dragPositions, mode);
      pinLayerRef.current?.syncTransform(cam, vw, vh, dragPositions, mode);
    },
    [],
  );

  const handleAnticipatedAction = useCallback(
    (action: AnticipatedAction) => {
      void import('./hooks/captureAsyncOps').then(({ dispatchAnticipatedActionOp }) =>
        dispatchAnticipatedActionOp(action, { session, creative, capture }),
      );
    },
    [capture, creative, session],
  );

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
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'dark');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#101010' : '#FCFCFC');
    try {
      window.localStorage.setItem('relic.theme', theme);
    } catch {
      // ignore storage errors
    }
    const timer = setTimeout(scheduleGlassRefresh, 60);
    return () => clearTimeout(timer);
  }, [theme, scheduleGlassRefresh]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  useEffect(() => {
    const timer = setTimeout(scheduleGlassRefresh, 90);
    return () => clearTimeout(timer);
  }, [session.items, session.activeWorkspace.id, scheduleGlassRefresh]);

  const selectedConnIdRef = useRef(mcp.selectedConnectionId);
  selectedConnIdRef.current = mcp.selectedConnectionId;

  useEffect(() => {
    setLineBarPos(
      mcp.selectedConnectionId
        ? engineRef.current?.getConnectionMidpoint(mcp.selectedConnectionId) ?? null
        : null,
    );
  }, [mcp.selectedConnectionId, mcp.folderConnections, session.items]);

  const handleCameraChange = useCallback(
    (cam: CameraState, settled: boolean) => {
      const pct = Math.round(cam.z * 100);
      setZoomPercent((prev) => (prev === pct ? prev : pct));
      if (selectedConnIdRef.current) {
        setLineBarPos(engineRef.current?.getConnectionMidpoint(selectedConnIdRef.current) ?? null);
      }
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

  const activeItems = sharedBoard ? sharedBoard.items : session.items;
  const activeConnections = sharedBoard ? sharedBoard.connections : mcp.folderConnections;
  const activeComments = sharedBoard ? sharedBoard.comments : mcp.folderComments;
  const isEmpty = !sharedBoard && session.ready && session.items.length === 0;
  const isNestedFolder = session.folderPath.length > 1;

  return (
    <main
      className="relative h-dvh w-full overflow-hidden"
      style={{ backgroundColor: 'var(--relic-canvas)' }}
      data-workspace={session.activeWorkspace.id}
      data-folder={session.activeFolderId}
      data-item-count={session.items.length}
    >
      {/* Full-viewport infinite canvas */}
      <CanvasStage
        theme={theme}
        items={activeItems}
        connections={activeConnections}
        selectedIds={session.selectedIds}
        selectedConnectionId={mcp.selectedConnectionId}
        searchMatchIds={session.searchState.matchedIds}
        cameraRef={cameraRef}
        engineRef={engineRef}
        onSelect={session.setSelectedIds}
        onInspect={(id) => {
          session.setSelectedIds([id]);
          if (!sharedBoard) session.setInspectedId(id);
        }}
        onOpenFolder={(folderId) => { if (!sharedBoard) void session.enterFolder(folderId); }}
        onMoveCommit={sharedBoard ? async () => false : session.handleMoveCommit}
        onCameraChange={handleCameraChange}
        onSelectionScreenRect={setSelectionRect}
        onInteractionChange={handleInteractionChange}
        onFrameTransform={handleFrameTransform}
        onConnectItems={sharedBoard ? () => {} : mcp.connectTwoItems}
        onSelectConnection={(id) => {
          mcp.setSelectedConnectionId(id);
          if (!id) setEditingConnection(null);
        }}
        onEditConnectionLabel={(connectionId, screenPos) => { if (!sharedBoard) setEditingConnection({ connectionId, screenPos }); }}
        onContextMenu={(target) => {
          if (sharedBoard) return;
          setEditingConnection(null);
          setContextMenu(target);
        }}
        onDropFiles={(files, worldPos) => { if (!sharedBoard) void capture.handleCaptureFiles(files, worldPos); }}
        onDropUrl={(text, worldPos) => { if (!sharedBoard) capture.handleCaptureSmartText(text, worldPos); }}
        resolveAssetBlob={session.resolveAssetBlob}
      />

      {sharedBoard && (
        <Suspense fallback={null}>
          <LazySharedBoardBanner
            board={sharedBoard}
            remixing={share.remixing}
            onRemix={share.remix}
            onExit={share.exit}
          />
        </Suspense>
      )}

      {/* Live interactive sandboxed website windows locked 1:1 to canvas transforms */}
      {activeItems.some((it) => Boolean(it.liveArtifact)) && (
        <Suspense fallback={null}>
          <LazyLiveArtifactLayer
            layerRef={liveLayerRef}
            theme={theme}
            items={activeItems}
            selectedIds={session.selectedIds}
            onSelect={session.setSelectedIds}
            onInspect={(id) => {
              session.setSelectedIds([id]);
              if (!sharedBoard) session.setInspectedId(id);
            }}
            initialCamera={cameraRef.current}
            pinTargetItemId={sharedBoard ? null : mcp.pinTargetItemId}
            onTogglePinMode={sharedBoard ? undefined : mcp.setPinTargetItemId}
            onPlacePin={sharedBoard ? undefined : mcp.placePin}
            onSwitchVersion={sharedBoard ? undefined : mcp.switchArtifactVersion}
            comments={activeComments}
            onNotice={(msg) => session.showToast(msg)}
          />
        </Suspense>
      )}

      {/* Lazy-loaded parametric 3D CAD studio windows locked 1:1 to canvas transforms */}
      {activeItems.some((it) => Boolean(it.cadArtifact)) && (
        <Suspense fallback={null}>
          <LazyCadArtifactLayer
            layerRef={cadLayerRef}
            theme={theme}
            items={activeItems}
            selectedIds={session.selectedIds}
            initialCamera={cameraRef.current}
            pinTargetItemId={sharedBoard ? null : mcp.pinTargetItemId}
            onSelect={session.setSelectedIds}
            onInspect={(id) => {
              session.setSelectedIds([id]);
              if (!sharedBoard) session.setInspectedId(id);
            }}
            onTogglePinMode={sharedBoard ? () => {} : mcp.setPinTargetItemId}
            onPlacePin={sharedBoard ? () => {} : mcp.placePin}
            onUpdateCadParams={mcp.updateCadParams}
            onUpdateCadLighting={mcp.updateCadLighting}
            onUpdateCadPartMaterial={sharedBoard ? undefined : mcp.updateCadPartMaterial}
            onSeedCadFromCanvas={sharedBoard ? undefined : mcp.seedCadFromCanvas}
            onSwitchCadVersion={mcp.switchCadVersion}
            onSwitchCadPreset={sharedBoard ? undefined : mcp.switchCadPreset}
            onCaptureFourView={mcp.captureCadFourView}
            comments={activeComments}
            onNotice={(msg) => session.showToast(msg)}
          />
        </Suspense>
      )}

      {/* Spatial critique pins & draft composer locked 1:1 to canvas transforms */}
      {(activeComments.length > 0 || Boolean(mcp.draftPin)) && (
        <Suspense fallback={null}>
          <LazyCritiquePinLayer
            layerRef={pinLayerRef}
            theme={theme}
            items={activeItems}
            comments={activeComments}
            draftPin={sharedBoard ? null : mcp.draftPin}
            initialCamera={cameraRef.current}
            onSubmitDraft={mcp.submitDraftPin}
            onCancelDraft={mcp.cancelDraftPin}
            onToggleResolve={sharedBoard ? () => {} : mcp.toggleResolveComment}
            onDeleteComment={sharedBoard ? () => {} : mcp.deleteComment}
          />
        </Suspense>
      )}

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
          theme={theme}
          onToggleTheme={toggleTheme}
          folderSession={session}
          folderCamera={cameraRef}
          workspaces={session.workspaces}
          activeWorkspace={session.activeWorkspace}
          demoWorkspace={session.demoWorkspace}
          folderPath={session.folderPath}
          itemCount={session.items.length}
          zoomPercent={zoomPercent}
          canUndo={mcp.canUndo}
          canRedo={mcp.canRedo}
          hasSelection={session.selectedIds.length > 0}
          captureOpen={captureOpen}
          onCaptureOpenChange={setCaptureOpen}
          onSelectWorkspace={(id) => void session.loadWorkspace(id)}
          onCreateWorkspace={(name) => void session.handleCreateWorkspace(name)}
          onNavigateUp={session.navigateUp}
          onCreateFolder={(name, desc) => void session.createFolder(name, desc)}
          onUndo={() => void mcp.handleUnifiedUndo()}
          onRedo={() => void mcp.handleUnifiedRedo()}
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
          mcp={
            desktop
              ? undefined
              : {
                  endpoint: mcp.mcpEndpoint,
                  connected: mcp.mcpConnected,
                  activity: mcp.mcpActivity,
                  runningPipeline: mcp.runningPipeline,
                  onRunPipeline: mcp.runLiveDemoPipeline,
                  onRunCadPipeline: mcp.runLiveCadPipeline,
                }
          }
          share={share.shareProps}
        />
      </Suspense>

      {/* Centered bottom wide prompt bar (Indent.com-inspired) */}
      <Suspense fallback={null}>
        <LazyPromptBar
          theme={theme}
          inspectorOpen={Boolean(session.inspectedItem)}
          contextLabel={
            session.folderPath.length > 1
              ? session.folderPath[session.folderPath.length - 1]?.name ?? session.activeWorkspace.name
              : session.activeWorkspace.name
          }
          onOpenCapture={() => setCaptureOpen(true)}
          query={session.searchQuery}
          onQueryChange={session.setSearchQuery}
          onSubmit={(raw) => session.handlePromptSubmit(raw, promptInputRef)}
          onClear={() => session.setSearchQuery('')}
          matchCount={session.searchState.rankedIds.length}
          totalCount={session.items.length}
          isSearchActive={session.searchState.isActive}
          inputRef={promptInputRef}
          selectedCount={session.selectedItems.filter((it) => it.kind !== 'folder' && !it.creativeDirection).length}
          creativeModelId={creative.modelId}
          onCreativeModelChange={creative.setModelId}
          creativeLoading={creative.loading}
          creativeStatus={creative.statusMessage}
          pendingConsent={creative.pendingConsent}
          onCreativeSubmit={(prompt, mId) => void creative.submitPrompt(prompt, mId)}
          onCreativeStop={creative.stopRun}
          onConfirmCloudConsent={creative.confirmCloudConsent}
          onCancelCloudConsent={creative.cancelCloudConsent}
          selectedItems={session.selectedItems}
          allowFetchPreview={!desktop}
          onAnticipatedAction={handleAnticipatedAction}
        />
      </Suspense>

      {/* Floating contextual selection bar */}
      {session.selectedItems.length > 0 && (
        <Suspense fallback={null}>
          <LazySelectionBar
            theme={theme}
            selectedItems={session.selectedItems}
            screenRect={selectionRect}
            inspectorOpen={Boolean(session.inspectedItem)}
            hasConnections={mcp.selectedHasConnections}
            onInspect={(id) => session.setInspectedId(id)}
            onOpenFolder={(folderId) => void session.enterFolder(folderId)}
            onExtractVideoFrame={(item) => void capture.handleQuickExtractFromSelection(item)}
            onExtractShotStrip={(item) => void capture.runStudioAction({ kind: 'extract-shot-strip', item, onConnect: mcp.connectTwoItems })}
            onExtractPalette={(item) => void capture.runStudioAction({ kind: 'extract-palette', item, onConnect: mcp.connectTwoItems })}
            onFetchPreview={desktop ? undefined : (item) => void capture.handleFetchPreview(item)}
            onFindSimilar={(itemId) => void capture.runStudioAction({ kind: 'find-similar', itemId, connections: mcp.folderConnections })}
            onCreateFrame={() => void capture.runStudioAction({ kind: 'frame-selection' })}
            onAlignSelection={(mode) => void capture.runStudioAction({ kind: 'align', mode })}
            onDistributeSelection={(axis) => void capture.runStudioAction({ kind: 'distribute', axis })}
            onTidySelection={() => void capture.runStudioAction({ kind: 'tidy-grid' })}
            onLinkSelected={mcp.linkSelectedItems}
            onUnlinkSelected={mcp.unlinkSelectedItems}
            onPinItem={(id) => mcp.placePin(id)}
            onDuplicate={session.handleDuplicateSelected}
            onDelete={() => session.handleDeleteIds(session.selectedIds)}
          />
        </Suspense>
      )}

      {/* Lazy-loaded Contextual Inspector sheet */}
      {session.inspectedItem && (
        <Suspense fallback={null}>
          <LazyInspectorSheet
            theme={theme}
            item={session.inspectedItem}
            allItems={session.items}
            connections={mcp.folderConnections}
            resolveAssetBlob={session.resolveAssetBlob}
            onClose={() => {
              void session.flushPendingEdits();
              session.setInspectedId(null);
            }}
            onUpdate={session.stageMetadataEdit}
            onFlushEdits={() => void session.flushPendingEdits()}
            onDelete={(id) => session.handleDeleteIds([id])}
            onExtractFrame={(parent, blob, sec, w, h) => void capture.handleExtractFrame(parent, blob, sec, w, h)}
            onExtractShotStrip={(parent) => capture.runStudioAction({ kind: 'extract-shot-strip', item: parent, onConnect: mcp.connectTwoItems })}
            onExtractPalette={(src) => capture.runStudioAction({ kind: 'extract-palette', item: src, onConnect: mcp.connectTwoItems })}
            onFetchPreview={desktop ? undefined : capture.handleFetchPreview}
            onFocusItem={(id) => { session.focusReference(id); session.setInspectedId(id); }}
            creative={{
              tasteLedger: creative.tasteLedger,
              onAddDetailRegion: creative.addDetailRegion,
              onRemoveDetailRegion: creative.removeDetailRegion,
              onUpdateDirection: creative.updateDirectionSpec,
              onAcceptDirection: creative.acceptDirection,
              onRejectDirection: creative.rejectDirection,
              onDuplicateDirection: session.handleDuplicateSelected,
              onExportPng: creative.exportDirectionPng,
              onCopyCss: creative.copyDirectionCss,
              onConfirmTasteRule: creative.confirmTasteRuleFromDirection,
              onPromoteSignal: creative.promoteInferredSignal,
              onDismissSignal: creative.dismissInferredSignal,
              onUpdateTasteRule: creative.updateTasteRule,
              onDeleteTasteRule: creative.deleteTasteRule,
            }}
          />
        </Suspense>
      )}

      {/* Right-click context menu, floating line action bar, and inline line label editor */}
      {(contextMenu || mcp.selectedConnectionId || editingConnection) && (
        <Suspense fallback={null}>
          <LazyCanvasContextMenu
            menu={contextMenu}
            onCloseMenu={() => setContextMenu(null)}
            selectedItems={session.selectedItems}
            itemCount={session.items.length}
            selectedHasConnections={mcp.selectedHasConnections}
            selectedConnection={mcp.selectedConnectionId ? mcp.folderConnections.find((c) => c.id === mcp.selectedConnectionId) ?? null : null}
            selectedConnectionMidpoint={lineBarPos}
            editingConnection={editingConnection}
            connections={mcp.folderConnections}
            canUndo={mcp.canUndo}
            canRedo={mcp.canRedo}
            onInspect={(id) => session.setInspectedId(id)}
            onOpenFolder={(folderId) => void session.enterFolder(folderId)}
            onStartConnectFrom={startConnectFrom}
            onPlacePin={(id) => mcp.placePin(id)}
            onLinkSelected={mcp.linkSelectedItems}
            onUnlinkSelected={mcp.unlinkSelectedItems}
            onTidyArrange={() => void capture.runStudioAction({ kind: 'tidy-grid' })}
            onCreateFrame={() => void capture.runStudioAction({ kind: 'frame-selection' })}
            onAddFrameAt={(worldPos) => void capture.runStudioAction({ kind: 'add-frame-at', worldPos })}
            onAlignSelection={(mode) => void capture.runStudioAction({ kind: 'align', mode })}
            onDistributeSelection={(axis) => void capture.runStudioAction({ kind: 'distribute', axis })}
            onExtractPalette={(item) => void capture.runStudioAction({ kind: 'extract-palette', item, onConnect: mcp.connectTwoItems })}
            onExtractShotStrip={(item) => void capture.runStudioAction({ kind: 'extract-shot-strip', item, onConnect: mcp.connectTwoItems })}
            onFindSimilar={(itemId) => void capture.runStudioAction({ kind: 'find-similar', itemId, connections: mcp.folderConnections })}
            onDuplicateSelected={session.handleDuplicateSelected}
            onDeleteSelected={() => session.handleDeleteIds(session.selectedIds)}
            onAddNoteAt={(worldPos) => capture.handleCaptureNote('Untitled note', '', worldPos)}
            onAddCadAt={desktop ? undefined : (worldPos) => void mcp.addCadStudioAt(worldPos)}
            onOpenCapture={() => setCaptureOpen(true)}
            onSelectAll={() => { mcp.setSelectedConnectionId(null); session.setSelectedIds(session.items.map((it) => it.id)); }}
            onFitAll={() => engineRef.current?.fitItems(session.items, session.inspectedId ? 420 : 0, true)}
            onZoomReset={() => { const c = engineRef.current?.getCamera() ?? DEFAULT_CAMERA; engineRef.current?.setCamera({ x: c.x, y: c.y, z: 1 }, true); }}
            onUndo={() => void mcp.handleUnifiedUndo()}
            onRedo={() => void mcp.handleUnifiedRedo()}
            onStartEditConnectionLabel={(connectionId, screenPos) => setEditingConnection({ connectionId, screenPos })}
            onCommitConnectionLabel={(connectionId, label) => { mcp.updateConnectionLabel(connectionId, label); setEditingConnection(null); }}
            onCancelEditConnectionLabel={() => setEditingConnection(null)}
            onToggleConnectionStyle={mcp.toggleConnectionStyle}
            onReverseConnection={mcp.reverseConnection}
            onDeleteConnection={mcp.deleteConnection}
          />
        </Suspense>
      )}

      {/* Accessible status & undo toast region */}
      {session.toast ? (
        <Suspense fallback={null}>
          <LazyToastRegion toast={session.toast} onDismiss={session.dismissToast} />
        </Suspense>
      ) : (
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only" />
      )}
    </main>
  );
}

export default App;
