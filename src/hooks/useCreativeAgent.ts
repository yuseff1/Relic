import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasEngine } from '../canvas/CanvasEngine';
import type { CreativeDirectionSpec, DetailQuality, ReferenceItem } from '../types/relic';
import type { ConsentPreview } from '../ai/types';
import type { TasteMemoryLedger, TasteScope } from '../creative/tasteMemory';
import type { LibrarySession } from './useLibrarySession';

export interface PendingCloudConsent {
  prompt: string;
  modelId: string;
  preview: ConsentPreview;
}

const loadOps = () => import('./creativeOps');

export function useCreativeAgent(
  session: LibrarySession,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
) {
  const [modelId, setModelId] = useState('local-studio');
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [pendingConsent, setPendingConsent] = useState<PendingCloudConsent | null>(null);
  const [tasteLedger, setTasteLedger] = useState<TasteMemoryLedger | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const ctxRef = useRef({ session, engineRef, tasteLedger });
  ctxRef.current = { session, engineRef, tasteLedger };

  useEffect(() => {
    if (!session.items.some((it) => Boolean(it.creativeDirection))) return;
    void loadOps().then((ops) => {
      ops.ensureCreativeDirectionRendererRegistered();
      engineRef.current?.requestRedraw();
    });
  }, [session.items, engineRef]);

  useEffect(() => {
    let active = true;
    const wsId = session.activeWorkspace.id;
    void loadOps().then(async (ops) => {
      try {
        const ledger = await ops.loadTasteLedger(session.runtime.storage, wsId);
        if (active) setTasteLedger(ledger);
      } catch {
        if (active) setTasteLedger(ops.createEmptyTasteLedger(wsId));
      }
    });
    return () => { active = false; };
  }, [session.activeWorkspace.id, session.runtime.storage]);

  useEffect(() => { setPendingConsent(null); }, [session.activeWorkspace.id, session.activeFolderId]);

  const executeRun = useCallback(async (prompt: string, targetModelId: string, consentGranted: boolean) => {
    const cleaned = prompt.trim();
    if (!cleaned || loading) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPendingConsent(null);
    setLoading(true);
    setStatusMessage('Preparing selected references…');
    try {
      const { session: s, engineRef: eng, tasteLedger: ledger } = ctxRef.current;
      const ops = await loadOps();
      await ops.runPromptOp({
        session: s,
        engineRef: eng,
        prompt: cleaned,
        targetModelId,
        consentGranted,
        selectedIds: [...s.selectedIds],
        getSelectedIds: () => ctxRef.current.session.selectedIds,
        tasteLedger: ledger,
        signal: controller.signal,
        onStatus: setStatusMessage,
      });
    } catch (err) {
      ctxRef.current.session.showToast(
        err instanceof Error ? err.message : 'Unable to generate creative directions.',
        { tone: 'error', persist: true },
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setLoading(false);
      setStatusMessage(null);
    }
  }, [loading]);

  const submitPrompt = useCallback(async (prompt: string, overrideModelId?: string) => {
    const cleaned = prompt.trim();
    if (!cleaned) return;
    const { session: s, tasteLedger: ledger } = ctxRef.current;
    const ops = await loadOps();
    const prep = ops.prepareConsentOrOffline({
      session: s,
      prompt: cleaned,
      modelId: overrideModelId || modelId,
      selectedIds: s.selectedIds,
      tasteLedger: ledger,
    });
    if (!prep.requiresConsent) {
      await executeRun(cleaned, prep.modelId, false);
      return;
    }
    setPendingConsent({ prompt: cleaned, modelId: prep.modelId, preview: prep.preview });
  }, [executeRun, modelId]);

  const confirmCloudConsent = useCallback(() => {
    if (pendingConsent) void executeRun(pendingConsent.prompt, pendingConsent.modelId, true);
  }, [executeRun, pendingConsent]);

  const cancelCloudConsent = useCallback(() => setPendingConsent(null), []);
  const stopRun = useCallback(() => abortRef.current?.abort(), []);

  const actions = useMemo(() => ({
    addDetailRegion: async (item: ReferenceItem, input: { label: string; quality: DetailQuality; note?: string; x: number; y: number; w: number; h: number }) =>
      (await loadOps()).addDetailRegionOp(ctxRef.current.session, ctxRef.current.engineRef, item, input),
    removeDetailRegion: async (item: ReferenceItem, regionId: string) =>
      (await loadOps()).removeDetailRegionOp(ctxRef.current.session, ctxRef.current.engineRef, item, regionId),
    updateDirectionSpec: async (item: ReferenceItem, patch: Partial<CreativeDirectionSpec>) =>
      (await loadOps()).updateDirectionSpecOp(ctxRef.current.session, ctxRef.current.engineRef, item, patch),
    acceptDirection: async (item: ReferenceItem) =>
      setTasteLedger(await (await loadOps()).acceptDirectionOp(ctxRef.current.session, ctxRef.current.engineRef, item, ctxRef.current.tasteLedger)),
    rejectDirection: async (item: ReferenceItem) =>
      setTasteLedger(await (await loadOps()).rejectDirectionOp(ctxRef.current.session, item, ctxRef.current.tasteLedger)),
    confirmTasteRuleFromDirection: async (item: ReferenceItem, statement: string, scope: TasteScope) =>
      setTasteLedger(await (await loadOps()).confirmTasteRuleOp(ctxRef.current.session, item, statement, scope, ctxRef.current.tasteLedger)),
    promoteInferredSignal: async (signalId: string, scope: TasteScope) =>
      setTasteLedger(await (await loadOps()).mutateTasteLedgerOp(ctxRef.current.session, ctxRef.current.tasteLedger, { kind: 'promote', signalId, scope })),
    dismissInferredSignal: async (signalId: string) =>
      setTasteLedger(await (await loadOps()).mutateTasteLedgerOp(ctxRef.current.session, ctxRef.current.tasteLedger, { kind: 'dismiss', signalId })),
    updateTasteRule: async (ruleId: string, statement: string) =>
      setTasteLedger(await (await loadOps()).mutateTasteLedgerOp(ctxRef.current.session, ctxRef.current.tasteLedger, { kind: 'update', ruleId, statement })),
    deleteTasteRule: async (ruleId: string) =>
      setTasteLedger(await (await loadOps()).mutateTasteLedgerOp(ctxRef.current.session, ctxRef.current.tasteLedger, { kind: 'delete', ruleId })),
    exportDirectionPng: async (item: ReferenceItem) =>
      (await loadOps()).exportDirectionPngOp(ctxRef.current.session, item),
    copyDirectionCss: async (item: ReferenceItem) =>
      (await loadOps()).copyDirectionCssOp(ctxRef.current.session, item),
  }), []);

  return {
    modelId, setModelId, loading, statusMessage, pendingConsent, tasteLedger,
    submitPrompt, confirmCloudConsent, cancelCloudConsent, stopRun,
    ...actions,
  };
}
