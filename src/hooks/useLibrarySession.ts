import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CameraState, ReferenceItem, SpatialFolder, ToastNotice, Workspace } from '../types/relic';
import { DEFAULT_CAMERA } from '../core/camera';
import { cloneReferences, createHistoryStack, type HistoryStack } from '../core/history';
import { WorkerSearchClient, type SearchClientResult } from '../core/searchClient';
import { DEFAULT_WORKSPACE_ID, createCameraSaveDebouncer, relicStorage } from '../core/storage';
import type { WorkspaceSelectionState } from '../core/workspaceStore';
import type { CanvasEngine } from '../canvas/CanvasEngine';
import { RelicRuntime } from '../runtime/engine';
import { IndexedDbRuntimeBridge } from '../runtime/indexedDbBridge';
import { resolveFolderPath } from '../runtime/storagePort';
import { HUMAN_UI_ACTOR, referenceItemToSpatialObject, rootFolderId, spatialObjectToReferenceItem, type SpatialObject } from '../runtime/types';
import {
  DEMO_WORKSPACE_ID, buildDuplicateItems, createFolderSession, createWorkspaceSession, deleteFolderPortalsSession,
  enterFolderSession, groupItemsIntoFolderSession, loadPersistentWorkspaceState, makeDemoWorkspace, makeId, moveSession, nextZIndex,
} from './sessionOps';
export { makeId };
type ToastOpts = { tone?: 'neutral' | 'error'; actionLabel?: string; onAction?: () => void; persist?: boolean };
type CommitOpts = { recordHistory?: boolean; confirmToast?: string; allowUndoToast?: boolean; nextSelection?: WorkspaceSelectionState };
const EMPTY_ENTRY = { opId: '', label: '', timestamp: 0, forward: [], inverse: [] };
const historyProxy = (u: number, r: number): HistoryStack => ({ past: Array(u).fill(EMPTY_ENTRY), future: Array(r).fill(EMPTY_ENTRY) });

export function useLibrarySession(engineRef: React.MutableRefObject<CanvasEngine | null>, cameraRef: React.MutableRefObject<CameraState>, onZoomChange: (pct: number) => void, onClearSelectionRect: () => void) {
  const demoWorkspace = useMemo(makeDemoWorkspace, []);
  const demoItemsRef = useRef<ReferenceItem[] | null>(null);
  const sessionAssetsRef = useRef(new Map<string, Blob>());
  const runtimeRef = useRef<RelicRuntime | null>(null);
  const demoRuntimeRef = useRef<RelicRuntime | null>(null);
  runtimeRef.current ??= new RelicRuntime({ storage: new IndexedDbRuntimeBridge(relicStorage), isolationMode: 'browser-preview' });
  const [ready, setReady] = useState(false);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState(DEFAULT_WORKSPACE_ID);
  const [folders, setFolders] = useState<SpatialFolder[]>([]);
  const [activeFolderId, setActiveFolderId] = useState(rootFolderId(DEFAULT_WORKSPACE_ID));
  const [items, setItems] = useState<ReferenceItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryStack>(createHistoryStack);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchState, setSearchState] = useState<SearchClientResult>({ isActive: false, matchedIds: null, rankedIds: [] });
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDirtyRef = useRef(false);
  const itemsRef = useRef(items); itemsRef.current = items;
  const activeFolderIdRef = useRef(activeFolderId); activeFolderIdRef.current = activeFolderId;
  const activeWorkspace = useMemo<Workspace>(() =>
    activeWorkspaceId === DEMO_WORKSPACE_ID ? demoWorkspace
      : workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0] || { id: DEFAULT_WORKSPACE_ID, name: 'Library', camera: { ...DEFAULT_CAMERA }, revision: 0, createdAt: Date.now(), updatedAt: Date.now() },
    [activeWorkspaceId, workspaces, demoWorkspace]);
  const activeWorkspaceRef = useRef(activeWorkspace); activeWorkspaceRef.current = activeWorkspace;
  const folderPath = useMemo(() => resolveFolderPath(folders, activeFolderId), [folders, activeFolderId]);
  const getRt = useCallback((wsId = activeWorkspaceRef.current.id) => (wsId === DEMO_WORKSPACE_ID ? demoRuntimeRef.current! : runtimeRef.current!), []);
  const syncHist = useCallback((wsId = activeWorkspaceRef.current.id) => { const s = getRt(wsId).getHistorySummary(wsId); setHistory(historyProxy(s.undoCount, s.redoCount)); }, [getRt]);
  const showToast = useCallback((message: string, opts?: ToastOpts) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    const tone = opts?.tone ?? 'neutral', persist = opts?.persist ?? (tone === 'error' || Boolean(opts?.actionLabel));
    const next: ToastNotice = { id: makeId('toast'), message, tone, actionLabel: opts?.actionLabel, onAction: opts?.onAction, persist };
    setToast(next);
    if (!persist) toastTimerRef.current = setTimeout(() => setToast((c) => (c?.id === next.id ? null : c)), 3600);
  }, []);
  const dismissToast = useCallback(() => { if (toastTimerRef.current) clearTimeout(toastTimerRef.current); setToast(null); }, []);
  const showToastRef = useRef(showToast); showToastRef.current = showToast;
  const searchClientRef = useRef<WorkerSearchClient | null>(null);
  useEffect(() => { const c = new WorkerSearchClient(setSearchState); searchClientRef.current = c; return () => { c.destroy(); searchClientRef.current = null; }; }, []);
  useEffect(() => { searchClientRef.current?.syncItems(items); }, [items]);
  useEffect(() => { void searchClientRef.current?.query(searchQuery); }, [items, searchQuery]);
  const resolveAssetBlob = useCallback(async (assetId: string) => {
    const hit = sessionAssetsRef.current.get(assetId);
    if (hit) return hit;
    try { const rec = await relicStorage.getAsset(assetId); if (rec?.blob) { sessionAssetsRef.current.set(assetId, rec.blob); return rec.blob; } } catch { /* ignore */ }
    return null;
  }, []);
  const persistCameraDebounced = useMemo(() => createCameraSaveDebouncer((workspaceId: string, camera: CameraState) => {
    if (workspaceId === DEMO_WORKSPACE_ID) return;
    const fid = activeFolderIdRef.current || rootFolderId(workspaceId);
    setFolders((prev) => prev.map((f) => (f.id === fid ? { ...f, camera, updatedAt: Date.now() } : f)));
    if (fid === rootFolderId(workspaceId)) setWorkspaces((prev) => prev.map((w) => (w.id === workspaceId ? { ...w, camera, updatedAt: Date.now() } : w)));
    void runtimeRef.current?.dispatch({ type: 'folder.updateState', workspaceId, folderId: fid, camera, actor: HUMAN_UI_ACTOR, provenance: { source: 'ui' } });
  }, 280), []);
  const flushRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    const flush = () => void flushRef.current(), onVis = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('beforeunload', flush); document.addEventListener('visibilitychange', onVis);
    return () => { window.removeEventListener('beforeunload', flush); document.removeEventListener('visibilitychange', onVis); if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current); };
  }, []);

  const loadWorkspace = useCallback(async (workspaceId: string, wsList?: Workspace[]) => {
    await flushRef.current();
    onClearSelectionRect(); setSearchQuery(''); setSelectedIds([]); setInspectedId(null); setActiveWorkspaceId(workspaceId);
    if (workspaceId === DEMO_WORKSPACE_ID) {
      const { bootstrapDemoRuntime } = await import('../fixtures/demoStudio');
      const demo = await bootstrapDemoRuntime(demoRuntimeRef.current, demoItemsRef.current, demoWorkspace);
      demoRuntimeRef.current = demo.runtime; demoItemsRef.current = demo.fixtures;
      setFolders(demo.folders); setActiveFolderId(demo.rootId); activeFolderIdRef.current = demo.rootId;
      itemsRef.current = demo.fixtures; setItems(demo.fixtures); syncHist(DEMO_WORKSPACE_ID); cameraRef.current = { ...demoWorkspace.camera };
      requestAnimationFrame(() => engineRef.current?.fitItems(demo.fixtures, 0, false)); return;
    }
    const ws = (wsList ?? workspaces).find((w) => w.id === workspaceId) ?? (wsList ?? workspaces)[0];
    const st = await loadPersistentWorkspaceState(runtimeRef.current!, workspaceId, ws?.camera);
    setFolders(st.folders); setActiveFolderId(st.activeFolderId); activeFolderIdRef.current = st.activeFolderId;
    itemsRef.current = st.items; setItems(st.items); syncHist(workspaceId);
    cameraRef.current = { ...st.camera }; engineRef.current?.setCamera(st.camera, false); onZoomChange(Math.round(st.camera.z * 100));
    relicStorage.setActiveWorkspaceId(workspaceId).catch(() => {});
  }, [cameraRef, demoWorkspace, engineRef, onClearSelectionRect, onZoomChange, syncHist, workspaces]);
  const enterFolder = useCallback(async (targetFolderId: string, focusObjectId?: string) => {
    await flushRef.current();
    const wsId = activeWorkspaceRef.current.id;
    const res = await enterFolderSession({ rt: getRt(wsId), workspaceId: wsId, targetFolderId, leavingFolderId: activeFolderIdRef.current, leavingCamera: cameraRef.current, selectedIds, inspectedId });
    if (!res.ok) { showToastRef.current(res.error.message, { tone: 'error' }); return; }
    onClearSelectionRect(); setSearchQuery(''); setFolders(res.folders); setActiveFolderId(targetFolderId); activeFolderIdRef.current = targetFolderId;
    itemsRef.current = res.items; setItems(res.items); setInspectedId(null);
    setSelectedIds(focusObjectId ? [focusObjectId] : res.folder.workingState.selectedIds.filter((id) => res.items.some((it) => it.id === id)));
    const cam = res.folder.camera ?? { ...DEFAULT_CAMERA }; cameraRef.current = { ...cam };
    engineRef.current?.setCamera(cam, false); onZoomChange(Math.round(cam.z * 100));
    if (focusObjectId) { const hit = res.items.find((it) => it.id === focusObjectId); if (hit) requestAnimationFrame(() => engineRef.current?.fitItems([hit], 0, true)); }
  }, [cameraRef, engineRef, getRt, inspectedId, onClearSelectionRect, onZoomChange, selectedIds]);
  const navigateUp = useCallback(() => { if (folderPath.length > 1) void enterFolder(folderPath[folderPath.length - 2].id); }, [enterFolder, folderPath]);
  const createFolder = useCallback(async (rawName: string, description?: string, atWorld?: { x: number; y: number }) => {
    const name = rawName.trim(); if (!name) return; await flushRef.current(); const wsId = activeWorkspaceRef.current.id;
    const res = await createFolderSession({ rt: getRt(wsId), workspaceId: wsId, parentFolderId: activeFolderIdRef.current, existingItems: itemsRef.current, name, description, anchor: atWorld ?? engineRef.current?.getViewportCenterWorld() ?? { x: 0, y: 0 } });
    if (!res.ok) { showToastRef.current(res.error.message, { tone: 'error', persist: true }); return; }
    setFolders(res.folders); if (res.items) { itemsRef.current = res.items; setItems(res.items); }
    if (res.portalObjectId) setSelectedIds([res.portalObjectId]); showToast(`Created folder “${name}”`);
  }, [engineRef, getRt, showToast]);
  const groupSelectionIntoFolder = useCallback(async (rawName: string) => {
    const name = rawName.trim() || 'Collection'; await flushRef.current(); const wsId = activeWorkspaceRef.current.id;
    const res = await groupItemsIntoFolderSession({ rt: getRt(wsId), workspaceId: wsId, parentFolderId: activeFolderIdRef.current, existingItems: itemsRef.current, targetIds: selectedIds, name });
    if (!res.ok) { showToastRef.current(res.error.message, { tone: 'error' }); return; }
    setFolders(res.folders); if (res.items) { itemsRef.current = res.items; setItems(res.items); }
    setInspectedId(null); setSelectedIds(res.portalObjectId ? [res.portalObjectId] : []);
    showToast(`Grouped ${res.movedCount} into “${name}”`, { actionLabel: 'Open', onAction: () => void enterFolder(res.folderId) });
  }, [enterFolder, getRt, selectedIds, showToast]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await runtimeRef.current!.init();
        const wsList = await runtimeRef.current!.storage.listWorkspaces(), savedId = await runtimeRef.current!.storage.getActiveWorkspaceId();
        if (cancelled) return;
        setWorkspaces(wsList);
        const p = new URLSearchParams(window.location.search);
        const initId = (p.get('demo') === '1' || p.get('workspace') === 'demo') ? DEMO_WORKSPACE_ID : savedId && wsList.some((w) => w.id === savedId) ? savedId : wsList[0]?.id || DEFAULT_WORKSPACE_ID;
        await loadWorkspace(initId, wsList);
        if (!cancelled) setReady(true);
        setTimeout(() => { if (!cancelled) relicStorage.garbageCollectAssets(runtimeRef.current?.getProtectedAssetIds()).catch(() => {}); }, 4000);
      } catch (err) { if (!cancelled) { setReady(true); showToast(err instanceof Error ? err.message : 'Could not open local browser storage.', { tone: 'error', persist: true }); } }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const undoRef = useRef<() => Promise<void>>(async () => {});
  const commitMutation = useCallback(async (label: string, nextItems: ReferenceItem[], opts?: CommitOpts) => {
    const wsId = activeWorkspaceRef.current.id, fid = activeFolderIdRef.current || rootFolderId(wsId), stamped = nextItems.map((it) => ({ ...it, folderId: fid }));
    const res = await getRt(wsId).dispatch({ type: 'object.replaceAll', workspaceId: wsId, folderId: fid, actor: HUMAN_UI_ACTOR, objects: stamped.map((it) => referenceItemToSpatialObject(it)), recordHistory: opts?.recordHistory, label, provenance: { source: 'ui' } });
    if (!res.ok) { showToastRef.current(res.error.message ? `Could not save locally: ${res.error.message}` : 'Could not save locally.', { tone: 'error', persist: true }); return false; }
    const cloned = cloneReferences(stamped); itemsRef.current = cloned; setItems(cloned);
    if (wsId === DEMO_WORKSPACE_ID && fid === rootFolderId(wsId)) demoItemsRef.current = cloneReferences(cloned);
    if (opts?.nextSelection) { setSelectedIds(opts.nextSelection.selectedIds); setInspectedId(opts.nextSelection.inspectedId); }
    syncHist(wsId);
    if (opts?.confirmToast) showToast(opts.confirmToast, { actionLabel: opts.allowUndoToast ? 'Undo' : undefined, onAction: opts.allowUndoToast ? () => void undoRef.current() : undefined, persist: Boolean(opts.allowUndoToast) });
    return true;
  }, [getRt, showToast, syncHist]);
  const flushPendingEdits = useCallback(async () => {
    if (pendingTimerRef.current) { clearTimeout(pendingTimerRef.current); pendingTimerRef.current = null; }
    if (!pendingDirtyRef.current) return;
    pendingDirtyRef.current = false; await commitMutation('Edit details', itemsRef.current);
  }, [commitMutation]);
  flushRef.current = flushPendingEdits;
  const stageMetadataEdit = useCallback((id: string, patch: Partial<ReferenceItem>) => {
    const next = itemsRef.current.map((it) => (it.id === id ? { ...it, ...patch, updatedAt: Date.now() } : it));
    itemsRef.current = next; setItems(next); pendingDirtyRef.current = true;
    if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
    pendingTimerRef.current = setTimeout(() => { pendingTimerRef.current = null; void flushRef.current(); }, 380);
  }, []);
  const stepHistory = useCallback(async (dir: 'undo' | 'redo') => {
    await flushRef.current();
    const wsId = activeWorkspaceRef.current.id, fid = activeFolderIdRef.current || rootFolderId(wsId);
    const res = await getRt(wsId).dispatch<{ changed: boolean; label?: string; objects?: SpatialObject[] }>({ type: dir === 'undo' ? 'history.undo' : 'history.redo', workspaceId: wsId, folderId: fid, actor: HUMAN_UI_ACTOR, provenance: { source: 'ui' } });
    if (!res.ok || !res.data.changed || !res.data.objects) return;
    const nextRefs = res.data.objects.map(spatialObjectToReferenceItem), valid = new Set(nextRefs.map((r) => r.id));
    itemsRef.current = nextRefs; setItems(nextRefs); setSelectedIds((p) => p.filter((id) => valid.has(id))); setInspectedId((p) => (p && valid.has(p) ? p : null));
    if (wsId === DEMO_WORKSPACE_ID && fid === rootFolderId(wsId)) demoItemsRef.current = cloneReferences(nextRefs);
    syncHist(wsId); if (res.data.label) showToast(`${dir === 'undo' ? 'Undid' : 'Redid'} ${res.data.label.toLowerCase()}`);
  }, [getRt, showToast, syncHist]);
  const handleUndo = useCallback(() => stepHistory('undo'), [stepHistory]), handleRedo = useCallback(() => stepHistory('redo'), [stepHistory]);
  undoRef.current = handleUndo;

  const focusReference = useCallback((id: string) => { const t = itemsRef.current.find((it) => it.id === id); if (t) { setSelectedIds([t.id]); engineRef.current?.fitItems([t], inspectedId ? 420 : 0, true); } }, [engineRef, inspectedId]);
  const handleMoveCommit = useCallback((moves: Map<string, { x: number; y: number }>) =>
    moveSession(moves, itemsRef, activeWorkspaceRef, activeFolderIdRef, getRt, setItems, demoItemsRef, syncHist, showToastRef.current),
  [getRt, syncHist]);
  const handleDeleteIds = useCallback((ids: readonly string[]) => {
    if (!ids.length) return;
    const drop = new Set(ids), portals = itemsRef.current.filter((it) => drop.has(it.id) && it.kind === 'folder' && it.folderPortal?.targetFolderId);
    const nextSelection = { selectedIds: selectedIds.filter((id) => !drop.has(id)), inspectedId: inspectedId && drop.has(inspectedId) ? null : inspectedId };
    if (portals.length) { void deleteFolderPortalsSession(getRt(), activeWorkspaceRef.current.id, activeFolderIdRef.current, portals).then(({ folders: wf, items: nx }) => { setFolders(wf); void commitMutation('Delete selection', (nx ?? itemsRef.current).filter((it) => !drop.has(it.id)), { confirmToast: 'Removed selection', nextSelection }); }); return; }
    void commitMutation(ids.length === 1 ? 'Delete reference' : `Delete ${ids.length} references`, itemsRef.current.filter((it) => !drop.has(it.id)), { confirmToast: ids.length === 1 ? 'Reference removed' : `Removed ${ids.length} references`, allowUndoToast: true, nextSelection });
  }, [commitMutation, getRt, inspectedId, selectedIds]);
  const handleDuplicateSelected = useCallback(() => {
    const copies = buildDuplicateItems(itemsRef.current, selectedIds, nextZIndex(itemsRef.current)); if (!copies.length) return;
    void commitMutation('Duplicate', [...itemsRef.current, ...copies], { confirmToast: copies.length === 1 ? 'Duplicated reference' : `Duplicated ${copies.length} references`, allowUndoToast: true, nextSelection: { selectedIds: copies.map((c) => c.id), inspectedId } });
  }, [commitMutation, inspectedId, selectedIds]);
  const handleTidyArrange = useCallback(() => {
    const targets = selectedIds.length >= 2 ? itemsRef.current.filter((it) => selectedIds.includes(it.id)) : itemsRef.current; if (targets.length < 2) return;
    void import('../core/capture').then(({ computeTidyArrangement }) => {
      const layout = computeTidyArrangement(targets, 32), now = Date.now(), next = itemsRef.current.map((it) => { const p = layout.get(it.id); return p ? { ...it, x: p.x, y: p.y, updatedAt: now } : it; });
      void commitMutation('Tidy layout', next, { confirmToast: 'Layout tidied', allowUndoToast: true });
      requestAnimationFrame(() => engineRef.current?.fitItems(next.filter((it) => layout.has(it.id)), inspectedId ? 420 : 0, true));
    });
  }, [commitMutation, engineRef, inspectedId, selectedIds]);
  const handlePromptSubmit = useCallback((raw: string, inputRef: React.RefObject<HTMLInputElement | null>) => {
    const lc = raw.trim().toLowerCase(), cmd = lc === '/fit' || lc === '/all' ? 'fit' : lc === '/arrange' || lc === '/tidy' ? 'arrange' : lc === '/clear' || lc === '/reset' ? 'clear' : null;
    if (cmd) { setSearchQuery(''); if (cmd === 'fit') engineRef.current?.fitItems(itemsRef.current, inspectedId ? 420 : 0, true); else if (cmd === 'arrange') handleTidyArrange(); inputRef.current?.blur(); return; }
    void searchClientRef.current?.query(raw).then(async (res) => {
      if (res.isActive && res.rankedIds.length) {
        const byId = new Map(itemsRef.current.map((it) => [it.id, it])), ranked = res.rankedIds.map((id) => byId.get(id)).filter((it): it is ReferenceItem => Boolean(it));
        if (ranked.length) { engineRef.current?.fitItems(ranked, inspectedId ? 420 : 0, true); if (ranked.length === 1) setSelectedIds([ranked[0].id]); }
      } else if (raw.trim()) {
        const wsId = activeWorkspaceRef.current.id, hits = await getRt(wsId).querySearch(HUMAN_UI_ACTOR, wsId, raw.trim(), 5, { scope: 'workspace' });
        if (hits.ok && hits.data.length && hits.data[0].folderId !== activeFolderIdRef.current) await enterFolder(hits.data[0].folderId, hits.data[0].objectId);
      }
      inputRef.current?.blur();
    });
  }, [engineRef, enterFolder, getRt, handleTidyArrange, inspectedId]);
  const handleCreateWorkspace = useCallback(async (name: string) => {
    const ws = await createWorkspaceSession(runtimeRef.current!, name);
    if (!ws) { showToast('Could not create workspace locally.', { tone: 'error', persist: true }); return; }
    const nextList = [...workspaces, ws]; setWorkspaces(nextList); await loadWorkspace(ws.id, nextList); showToast(`Created workspace “${name}”`);
  }, [loadWorkspace, showToast, workspaces]);
  const handleExportLibrary = useCallback(async () => { try { await flushRef.current(); showToast(await import('./libraryBackup').then(m => m.downloadLibraryBackup())); } catch { showToast('Could not export library backup.', { tone: 'error', persist: true }); } }, [showToast]);
  const handleImportLibrary = useCallback(async (file: File) => {
    try {
      await flushRef.current();
      const {summary, wsList} = await import('./libraryBackup').then(m => m.importLibraryBackup(file));
      setWorkspaces(wsList);
      await loadWorkspace(wsList[0]?.id || DEFAULT_WORKSPACE_ID, wsList);
      showToast(`Restored ${summary.itemCount} references across ${summary.workspaceCount} workspaces`);
    } catch (err) { showToast(err instanceof Error ? err.message : 'Backup file could not be read.', { tone: 'error', persist: true }); }
  }, [loadWorkspace, showToast]);
  const selectedItems = useMemo(() => items.filter((it) => selectedIds.includes(it.id)), [items, selectedIds]);
  const inspectedItem = useMemo(() => (inspectedId ? items.find((it) => it.id === inspectedId) || null : null), [items, inspectedId]);
  return { ready, runtime: (activeWorkspaceId === DEMO_WORKSPACE_ID && demoRuntimeRef.current) || runtimeRef.current!, workspaces, activeWorkspace, demoWorkspace, folders, activeFolderId, activeFolderIdRef, folderPath, items, itemsRef, setItems, syncHist, activeWorkspaceRef, sessionAssetsRef, selectedIds, inspectedId, selectedItems, inspectedItem, history, toast, searchQuery, searchState, setSearchQuery, setSelectedIds, setInspectedId, showToast, dismissToast, resolveAssetBlob, loadWorkspace, enterFolder, navigateUp, createFolder, groupSelectionIntoFolder, commitMutation, stageMetadataEdit, flushPendingEdits, handleUndo, handleRedo, handleMoveCommit, handleDeleteIds, handleDuplicateSelected, handleTidyArrange, handleCreateWorkspace, handleExportLibrary, handleImportLibrary, handlePromptSubmit, focusReference, persistCameraDebounced, nextZIndex };
}
export type LibrarySession = ReturnType<typeof useLibrarySession>;
