import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CadLightingPreset,
  CadMaterialKind,
  CadPresetId,
  CameraState,
  CanvasComment,
  CanvasCommentSurface3D,
  CanvasConnection,
} from '../types/relic';
import type { CanvasEngine } from '../canvas/CanvasEngine';
import type { LibrarySession } from './useLibrarySession';
import type { McpActivityEntry } from '../server/mcpServer';
import { desktop } from '../desktop';

type HistEntry = { before: CanvasConnection[]; after: CanvasConnection[]; label: string };
const loadOps = () => import('./mcpBatchOps');

export interface McpBridgeState {
  connections: CanvasConnection[];
  folderConnections: CanvasConnection[];
  folderComments: CanvasComment[];
  selectedConnectionId: string | null;
  draftPin: { itemId: string; rx: number; ry: number; surface3d?: CanvasCommentSurface3D } | null;
  pinTargetItemId: string | null;
  selectedHasConnections: boolean;
  canUndo: boolean;
  canRedo: boolean;
  mcpConnected: boolean;
  mcpEndpoint: string;
  mcpActivity: McpActivityEntry[];
  runningPipeline: boolean;
  setSelectedConnectionId: (id: string | null) => void;
  setPinTargetItemId: (itemId: string | null) => void;
  placePin: (itemId: string, rx?: number, ry?: number, surface3d?: CanvasCommentSurface3D) => void;
  submitDraftPin: (body: string) => void;
  cancelDraftPin: () => void;
  toggleResolveComment: (commentId: string) => void;
  deleteComment: (commentId: string) => void;
  switchArtifactVersion: (itemId: string, version: number) => void;
  updateCadParams: (itemId: string, params: Record<string, number>) => void;
  updateCadLighting: (itemId: string, preset: CadLightingPreset, sectionRatio?: number, sectionAxis?: 'y' | 'x' | 'z') => void;
  updateCadPartMaterial: (itemId: string, partId: string, material: CadMaterialKind) => void;
  seedCadFromCanvas: (itemId: string) => void;
  switchCadVersion: (itemId: string, version: number) => void;
  switchCadPreset: (itemId: string, presetId: CadPresetId) => void;
  captureCadFourView: (itemId: string, blob: Blob, title: string) => void;
  connectTwoItems: (sourceId: string, targetId: string) => void;
  deleteConnection: (connectionId: string) => void;
  reverseConnection: (connectionId: string) => void;
  toggleConnectionStyle: (connectionId: string) => void;
  updateConnectionLabel: (connectionId: string, label: string) => void;
  linkSelectedItems: () => void;
  unlinkSelectedItems: () => void;
  handleUnifiedUndo: () => Promise<void>;
  handleUnifiedRedo: () => Promise<void>;
  runLiveDemoPipeline: () => Promise<boolean>;
  runLiveCadPipeline: () => Promise<boolean>;
  addCadStudioAt: (worldPos: { x: number; y: number }) => Promise<boolean>;
  setConnections: (next: CanvasConnection[]) => void;
  setComments: (next: CanvasComment[]) => void;
}

const EDGE_KEY = 'relic.connections.v1.';
const PIN_KEY = 'relic.comments.v1.';
const loadList = <T,>(k: string, ok: (v: unknown) => v is T): T[] => {
  try {
    const p = JSON.parse(localStorage.getItem(k) || '[]');
    return Array.isArray(p) ? p.filter(ok) : [];
  } catch {
    return [];
  }
};
const isEdge = (v: unknown): v is CanvasConnection => Boolean(v && typeof v === 'object' && 'id' in v && 'sourceId' in v && 'targetId' in v);
const isPin = (v: unknown): v is CanvasComment => Boolean(v && typeof v === 'object' && 'id' in v && 'itemId' in v && 'body' in v);

export function useMcpBridge(
  session: LibrarySession,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
  cameraRef: React.MutableRefObject<CameraState>,
): McpBridgeState {
  const wsId = session.activeWorkspace.id;
  const folderId = session.activeFolderId;
  const [connections, setConnections] = useState<CanvasConnection[]>(() => loadList(EDGE_KEY + wsId, isEdge));
  const [comments, setComments] = useState<CanvasComment[]>(() => loadList(PIN_KEY + wsId, isPin));
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
  const [connHist, setConnHist] = useState<{ past: HistEntry[]; future: HistEntry[] }>({ past: [], future: [] });
  const [draftPin, setDraftPin] = useState<{ itemId: string; rx: number; ry: number; surface3d?: CanvasCommentSurface3D } | null>(null);
  const [pinTargetItemId, setPinTargetItemId] = useState<string | null>(null);
  const [mcpConnected, setMcpConnected] = useState(false);
  const [mcpActivity, setMcpActivity] = useState<McpActivityEntry[]>([]);
  const [runningPipeline, setRunningPipeline] = useState(false);

  const connRef = useRef(connections); connRef.current = connections;
  const histRef = useRef(connHist); histRef.current = connHist;
  const undoOrderRef = useRef<Array<'item' | 'edge'>>([]);
  const redoOrderRef = useRef<Array<'item' | 'edge'>>([]);
  const prevItemPastLenRef = useRef(session.history.past.length);
  const internalStepRef = useRef(false);
  const prunedEdgesRef = useRef<CanvasConnection[]>([]);
  const pinRef = useRef(comments); pinRef.current = comments;
  const draftRef = useRef(draftPin); draftRef.current = draftPin;
  const seenRef = useRef(new Set<string>());
  const sessionRef = useRef(session); sessionRef.current = session;

  // Track exact chronological order between item mutations (whose proxy lacks timestamps) and edge mutations
  useEffect(() => {
    const cur = session.history.past.length;
    const prev = prevItemPastLenRef.current;
    prevItemPastLenRef.current = cur;
    if (internalStepRef.current) { internalStepRef.current = false; return; }
    if (cur > prev) {
      for (let i = 0; i < cur - prev; i++) undoOrderRef.current.push('item');
      redoOrderRef.current = [];
    } else if (cur === 0 && prev > 0) {
      undoOrderRef.current = undoOrderRef.current.filter((k) => k !== 'item');
    }
  }, [session.history.past.length]);

  const commitEdges = useCallback((next: CanvasConnection[], label: string) => {
    const before = connRef.current;
    setConnections(next);
    setConnHist((h) => ({ past: [...h.past.slice(-39), { before, after: next, label }], future: [] }));
    undoOrderRef.current.push('edge');
    redoOrderRef.current = [];
  }, []);

  useEffect(() => {
    setConnections(loadList(EDGE_KEY + wsId, isEdge));
    setComments(loadList(PIN_KEY + wsId, isPin));
    setConnHist({ past: [], future: [] });
    undoOrderRef.current = [];
    redoOrderRef.current = [];
    prunedEdgesRef.current = [];
    setSelectedConnectionId(null);
    setDraftPin(null);
    setPinTargetItemId(null);
  }, [wsId]);

  useEffect(() => { try { localStorage.setItem(EDGE_KEY + wsId, JSON.stringify(connections)); } catch { /* ignore */ } }, [wsId, connections]);
  useEffect(() => { try { localStorage.setItem(PIN_KEY + wsId, JSON.stringify(comments)); } catch { /* ignore */ } }, [wsId, comments]);

  useEffect(() => {
    if (!session.ready) return;
    const ids = new Set(session.items.map((it) => it.id));
    if (connRef.current.length > 0 || prunedEdgesRef.current.length > 0) {
      void loadOps().then(({ reconcileConnectionsOp }) => {
        const { nextConnections, nextPruned } = reconcileConnectionsOp(connRef.current, prunedEdgesRef.current, ids, folderId);
        prunedEdgesRef.current = nextPruned;
        if (nextConnections) setConnections(nextConnections);
      });
    }
    setComments((cur) => {
      const next = cur.filter((c) => (c.folderId && c.folderId !== folderId) || ids.has(c.itemId));
      return next.length === cur.length ? cur : next;
    });
  }, [session.items, session.ready, folderId]);

  const folderConnections = useMemo(() => connections.filter((c) => !c.folderId || c.folderId === folderId), [connections, folderId]);
  const folderComments = useMemo(() => comments.filter((c) => !c.folderId || c.folderId === folderId), [comments, folderId]);
  const selectedHasConnections = useMemo(() => {
    if (!session.selectedIds.length) return false;
    const set = new Set(session.selectedIds);
    return folderConnections.some((c) => set.has(c.sourceId) || set.has(c.targetId));
  }, [folderConnections, session.selectedIds]);

  const actions = useMemo(() => {
    const runOp = <K extends keyof typeof import('./mcpBatchOps')>(
      key: K,
      fn: (op: (typeof import('./mcpBatchOps'))[K]) => void,
    ) => {
      void loadOps().then((m) => fn(m[key]));
    };
    const dispatchEdge = (action: import('./mcpBatchOps').EdgeAction) =>
      runOp('runEdgeActionOp', (op) => {
        const res = op(connRef.current, action, sessionRef.current);
        if (res.next && res.histLabel) commitEdges(res.next, res.histLabel);
        if (res.selectId !== undefined) setSelectedConnectionId(res.selectId);
        if (res.toast) sessionRef.current.showToast(res.toast);
      });
    const stepHist = (dir: 'undo' | 'redo') =>
      loadOps().then(({ stepUnifiedHistoryOp }) =>
        stepUnifiedHistoryOp({
          dir,
          session: sessionRef.current,
          hist: histRef.current,
          undoOrder: undoOrderRef.current,
          redoOrder: redoOrderRef.current,
          setConnections,
          setConnHist,
          setSelectedConnectionId,
          markInternalItemStep: () => {
            internalStepRef.current = true;
          },
        }),
      );
    return {
      placePin: (itemId: string, rx = 0.5, ry = 0.24, surface3d?: CanvasCommentSurface3D) => {
        setPinTargetItemId(null);
        setDraftPin({ itemId, rx, ry, surface3d });
      },
      cancelDraftPin: () => setDraftPin(null),
      submitDraftPin: (body: string) => {
        const d = draftRef.current;
        if (!d) return;
        setDraftPin(null);
        runOp('addCommentOp', (op) => {
          const { next, created } = op(pinRef.current, {
            workspaceId: sessionRef.current.activeWorkspaceRef.current.id,
            folderId: sessionRef.current.activeFolderIdRef.current,
            ...d,
            body,
          });
          if (created) {
            setComments(next);
            sessionRef.current.showToast(`Pinned #${created.number}`);
          }
        });
      },
      toggleResolveComment: (id: string) =>
        runOp('toggleResolveCommentOp', (op) => {
          const { next, status } = op(pinRef.current, id);
          if (status) {
            setComments(next);
            sessionRef.current.showToast(status === 'resolved' ? 'Pin resolved' : 'Pin reopened');
          }
        }),
      deleteComment: (id: string) =>
        runOp('deleteCommentOp', (op) => {
          setComments(op(pinRef.current, id));
          sessionRef.current.showToast('Pin deleted');
        }),
      switchArtifactVersion: (id: string, v: number) =>
        runOp('switchLiveArtifactVersionOp', (op) => void op(sessionRef.current, id, v)),
      updateCadParams: (id: string, p: Record<string, number>) =>
        runOp('updateCadParamsOp', (op) => void op(sessionRef.current, id, p)),
      updateCadLighting: (id: string, p: CadLightingPreset, r?: number, a?: 'y' | 'x' | 'z') =>
        runOp('updateCadLightingOp', (op) => void op(sessionRef.current, id, p, r, a)),
      updateCadPartMaterial: (id: string, partId: string, mat: CadMaterialKind) =>
        runOp('updateCadPartMaterialOp', (op) => void op(sessionRef.current, id, partId, mat)),
      seedCadFromCanvas: (id: string) =>
        runOp('seedCadFromCanvasOp', (op) => void op(sessionRef.current, id)),
      switchCadVersion: (id: string, v: number) =>
        runOp('switchCadVersionOp', (op) => void op(sessionRef.current, id, v)),
      switchCadPreset: (id: string, presetId: CadPresetId) =>
        runOp('switchCadPresetOp', (op) => void op(sessionRef.current, id, presetId)),
      captureCadFourView: (sourceItemId: string, blob: Blob, title: string) =>
        runOp('saveCadFourViewOp', (op) =>
          void op({ session: sessionRef.current, sourceItemId, blob, title, currentConnections: connRef.current, commitEdges }),
        ),
      connectTwoItems: (src: string, dst: string) => dispatchEdge({ kind: 'connect', src, dst }),
      deleteConnection: (id: string) => dispatchEdge({ kind: 'delete', id }),
      reverseConnection: (id: string) => dispatchEdge({ kind: 'reverse', id }),
      toggleConnectionStyle: (id: string) => dispatchEdge({ kind: 'toggleStyle', id }),
      updateConnectionLabel: (id: string, label: string) => dispatchEdge({ kind: 'label', id, label }),
      linkSelectedItems: () => dispatchEdge({ kind: 'linkSelected' }),
      unlinkSelectedItems: () => dispatchEdge({ kind: 'unlinkSelected' }),
      handleUnifiedUndo: () => stepHist('undo'),
      handleUnifiedRedo: () => stepHist('redo'),
      addCadStudioAt: async (worldPos: { x: number; y: number }) => {
        const res = await (await import('../core/mcpCadDemo')).createStandaloneCadStudio(worldPos);
        if (!res.ok) sessionRef.current.showToast(res.summary, { tone: 'error' });
        return res.ok;
      },
    };
  }, [commitEdges]);

  useEffect(() => {
    if (desktop) return;
    let dispose: (() => void) | undefined;
    let cancelled = false;
    void loadOps().then(({ startMcpEventStream }) => {
      if (cancelled) return;
      dispose = startMcpEventStream({
        seenEvents: seenRef.current, getSession: () => sessionRef.current, getEngine: () => engineRef.current,
        getConnections: () => connRef.current, setConnections, getComments: () => pinRef.current, setComments,
        setConnected: setMcpConnected, onActivity: setMcpActivity,
      });
    });
    return () => { cancelled = true; dispose?.(); };
  }, [engineRef]);

  useEffect(() => {
    if (desktop || !session.ready) return;
    const t = setTimeout(() => {
      void loadOps().then(({ pushMcpSyncSnapshot }) => pushMcpSyncSnapshot({
        workspaceId: wsId, workspaceName: session.activeWorkspace.name, folderId,
        folderName: session.folderPath[session.folderPath.length - 1]?.name ?? session.activeWorkspace.name,
        camera: cameraRef.current, items: session.items, selectedIds: session.selectedIds,
        connections: folderConnections, comments: folderComments,
      }));
    }, 180);
    return () => clearTimeout(t);
  }, [cameraRef, folderComments, folderConnections, folderId, session.activeWorkspace.name, session.folderPath, session.items, session.ready, session.selectedIds, wsId]);

  const runMcpDemo = useCallback(async (kind: 'web' | 'cad') => {
    if (runningPipeline) return false;
    setRunningPipeline(true);
    try {
      const res = kind === 'web'
        ? await (await import('../core/mcpDemoPipeline')).executeLiveMcpPipeline(cameraRef.current)
        : await (await import('../core/mcpCadDemo')).executeLiveCadPipeline(cameraRef.current);
      if (!res.ok) { sessionRef.current.showToast(('summary' in res ? res.summary : res.error) || 'MCP call failed', { tone: 'error' }); return false; }
      return true;
    } catch (err) {
      sessionRef.current.showToast(err instanceof Error ? err.message : 'MCP unreachable', { tone: 'error' });
      return false;
    } finally { setRunningPipeline(false); }
  }, [cameraRef, runningPipeline]);
  const runLiveDemoPipeline = useCallback(() => runMcpDemo('web'), [runMcpDemo]);
  const runLiveCadPipeline = useCallback(() => runMcpDemo('cad'), [runMcpDemo]);

  const mcpEndpoint = typeof window !== 'undefined' ? `${window.location.origin}/api/mcp` : 'http://localhost:3000/api/mcp';
  return {
    connections, folderConnections, folderComments, selectedConnectionId, draftPin, pinTargetItemId, selectedHasConnections,
    canUndo: session.history.past.length > 0 || connHist.past.length > 0,
    canRedo: session.history.future.length > 0 || connHist.future.length > 0,
    mcpConnected, mcpEndpoint, mcpActivity, runningPipeline, setSelectedConnectionId, setPinTargetItemId,
    ...actions,
    runLiveDemoPipeline,
    runLiveCadPipeline,
    setConnections,
    setComments,
  };
}

