import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from 'glisse';
import type {
  AssetRecord,
  CameraState,
  ReferenceItem,
  ReferenceKind,
  ToastNotice,
  Workspace,
} from './types/relic';
import {
  DEFAULT_CAMERA,
  findOpenPlacement,
} from './core/camera';
import {
  computeBlobFingerprint,
  computeTidyArrangement,
  extractImageUrlFromHtml,
  findDuplicateReference,
  formatTimecode,
  validateCaptureUrl,
} from './core/capture';
import {
  cloneReferences,
  createHistoryStack,
  pushHistory,
  stepRedo,
  stepUndo,
  type HistoryStack,
} from './core/history';
import { runLocalSearch } from './core/search';
import {
  DEFAULT_WORKSPACE_ID,
  createCameraSaveDebouncer,
  relicStorage,
  type LibraryExportPayload,
} from './core/storage';
import { extractSyntheticFrameBlob } from './core/videoSynthesizer';
import {
  DEMO_WORKSPACE_ID,
  createDemoFixtures,
  createDemoWorkspace,
} from './fixtures/demoStudio';
import type { CanvasEngine } from './canvas/CanvasEngine';
import { CanvasStage, type SelectionScreenRect } from './components/CanvasStage';
import { CornerControls } from './components/CornerControls';
import { PromptBar } from './components/PromptBar';
import { SelectionBar } from './components/SelectionBar';
import { InspectorSheet } from './components/InspectorSheet';
import { ToastRegion } from './components/ToastRegion';

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function measureImageFile(file: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || 800;
      const height = img.naturalHeight || 600;
      URL.revokeObjectURL(url);
      resolve({ width, height });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ width: 800, height: 600 });
    };
    img.src = url;
  });
}

function measureVideoFile(
  file: Blob,
): Promise<{ width: number; height: number; durationSec: number; posterBlob?: Blob }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      URL.revokeObjectURL(url);
    };

    video.onloadeddata = () => {
      const width = video.videoWidth || 960;
      const height = video.videoHeight || 540;
      const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 8;

      const seekTarget = Math.min(0.5, durationSec * 0.15);
      video.onseeked = () => {
        try {
          const c = document.createElement('canvas');
          c.width = Math.min(width, 640);
          c.height = Math.round((c.width * height) / width);
          const ctx = c.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, c.width, c.height);
            c.toBlob(
              (posterBlob) => {
                cleanup();
                resolve({ width, height, durationSec, posterBlob: posterBlob || undefined });
              },
              'image/jpeg',
              0.85,
            );
            return;
          }
        } catch {
          // Fall through without poster
        }
        cleanup();
        resolve({ width, height, durationSec });
      };
      video.currentTime = seekTarget;
    };

    video.onerror = () => {
      cleanup();
      resolve({ width: 960, height: 540, durationSec: 8 });
    };

    video.src = url;
  });
}

function fitDisplayDimensions(
  naturalWidth: number,
  naturalHeight: number,
  maxSide = 360,
): { width: number; height: number } {
  const safeW = Math.max(1, naturalWidth);
  const safeH = Math.max(1, naturalHeight);
  const ratio = safeW / safeH;
  if (ratio >= 1) {
    const width = Math.min(maxSide, Math.max(220, Math.round(safeW * 0.4)));
    return { width, height: Math.max(120, Math.round(width / ratio)) };
  }
  const height = Math.min(maxSide, Math.max(220, Math.round(safeH * 0.4)));
  return { width: Math.max(120, Math.round(height * ratio)), height };
}

export function App() {
  const demoWorkspace = useMemo(() => createDemoWorkspace(), []);
  const demoItemsRef = useRef<ReferenceItem[]>(createDemoFixtures());
  const sessionAssetsRef = useRef<Map<string, Blob>>(new Map());

  const [ready, setReady] = useState(false);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(DEFAULT_WORKSPACE_ID);
  const [items, setItems] = useState<ReferenceItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [selectionRect, setSelectionRect] = useState<SelectionScreenRect | null>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(Math.round(DEFAULT_CAMERA.z * 100));
  const [searchQuery, setSearchQuery] = useState('');
  const [captureOpen, setCaptureOpen] = useState(false);
  const [history, setHistory] = useState<HistoryStack>(createHistoryStack);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const engineRef = useRef<CanvasEngine | null>(null);
  const cameraRef = useRef<CameraState>({ ...DEFAULT_CAMERA });
  const promptInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const itemsRef = useRef<ReferenceItem[]>(items);
  itemsRef.current = items;
  const historyRef = useRef<HistoryStack>(history);
  historyRef.current = history;

  const activeWorkspace = useMemo<Workspace>(() => {
    if (activeWorkspaceId === DEMO_WORKSPACE_ID) return demoWorkspace;
    return (
      workspaces.find((w) => w.id === activeWorkspaceId) ||
      workspaces[0] || {
        id: DEFAULT_WORKSPACE_ID,
        name: 'Library',
        camera: { ...DEFAULT_CAMERA },
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }
    );
  }, [activeWorkspaceId, workspaces, demoWorkspace]);

  const activeWorkspaceRef = useRef(activeWorkspace);
  activeWorkspaceRef.current = activeWorkspace;

  const showToast = useCallback(
    (
      message: string,
      options?: {
        tone?: 'neutral' | 'error';
        actionLabel?: string;
        onAction?: () => void;
        persist?: boolean;
      },
    ) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      const tone = options?.tone ?? 'neutral';
      const persist = options?.persist ?? (tone === 'error' || Boolean(options?.actionLabel));
      const next: ToastNotice = {
        id: makeId('toast'),
        message,
        tone,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
        persist,
      };
      setToast(next);
      // WCAG 2.2.2: keep error toasts and action-bearing toasts visible until dismissed, auto-clear quiet confirmations
      if (!persist) {
        toastTimerRef.current = setTimeout(() => {
          setToast((cur) => (cur?.id === next.id ? null : cur));
        }, 3600);
      }
    },
    [],
  );

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast(null);
  }, []);

  const resolveAssetBlob = useCallback(async (assetId: string): Promise<Blob | null> => {
    const inMem = sessionAssetsRef.current.get(assetId);
    if (inMem) return inMem;
    try {
      const record = await relicStorage.getAsset(assetId);
      if (record?.blob) {
        sessionAssetsRef.current.set(assetId, record.blob);
        return record.blob;
      }
    } catch {
      return null;
    }
    return null;
  }, []);

  const persistCameraDebounced = useMemo(
    () =>
      createCameraSaveDebouncer((workspaceId: string, camera: CameraState) => {
        if (workspaceId === DEMO_WORKSPACE_ID) return;
        setWorkspaces((prev) => {
          const target = prev.find((w) => w.id === workspaceId);
          if (!target) return prev;
          const updated: Workspace = { ...target, camera, updatedAt: Date.now() };
          relicStorage.saveWorkspace(updated).catch(() => {});
          return prev.map((w) => (w.id === workspaceId ? updated : w));
        });
      }, 280),
    [],
  );

  const loadWorkspace = useCallback(
    async (workspaceId: string, wsList?: Workspace[]) => {
      setSelectedIds([]);
      setInspectedId(null);
      setSelectionRect(null);
      setSearchQuery('');
      const emptyHistory = createHistoryStack();
      historyRef.current = emptyHistory;
      setHistory(emptyHistory);
      setActiveWorkspaceId(workspaceId);

      if (workspaceId === DEMO_WORKSPACE_ID) {
        const demoItems = cloneReferences(demoItemsRef.current);
        setItems(demoItems);
        cameraRef.current = { ...demoWorkspace.camera };
        requestAnimationFrame(() => {
          engineRef.current?.fitItems(demoItems, 0, false);
        });
        return;
      }

      const list = wsList ?? workspaces;
      const ws = list.find((w) => w.id === workspaceId) ?? list[0];
      const loadedItems = await relicStorage.listReferences(workspaceId);
      setItems(loadedItems);
      const cam = ws?.camera ?? { ...DEFAULT_CAMERA };
      cameraRef.current = { ...cam };
      engineRef.current?.setCamera(cam, false);
      setZoomPercent(Math.round(cam.z * 100));
      relicStorage.setActiveWorkspaceId(workspaceId).catch(() => {});
    },
    [demoWorkspace, workspaces],
  );

  // Initial local storage boot
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await relicStorage.init();
        const wsList = await relicStorage.listWorkspaces();
        const savedId = await relicStorage.getActiveWorkspaceId();
        if (cancelled) return;

        setWorkspaces(wsList);

        const params = new URLSearchParams(window.location.search);
        const startInDemo = params.get('demo') === '1' || params.get('workspace') === 'demo';
        const initialId = startInDemo
          ? DEMO_WORKSPACE_ID
          : savedId && wsList.some((w) => w.id === savedId)
            ? savedId
            : wsList[0]?.id || DEFAULT_WORKSPACE_ID;

        await loadWorkspace(initialId, wsList);
        if (!cancelled) setReady(true);
      } catch (err) {
        if (!cancelled) {
          setReady(true);
          showToast(
            err instanceof Error
              ? err.message
              : 'Could not open local browser storage. Changes will not persist after reload.',
            { tone: 'error', persist: true },
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Commits a reference list mutation with Undo history and durable IndexedDB persistence.
   * Only confirms persistence after storage completes.
   */
  const commitMutation = useCallback(
    async (
      label: string,
      nextItems: ReferenceItem[],
      options?: { recordHistory?: boolean; confirmToast?: string; allowUndoToast?: boolean },
    ): Promise<boolean> => {
      const before = itemsRef.current;
      const ws = activeWorkspaceRef.current;

      setItems(nextItems);
      if (ws.isDemo) {
        demoItemsRef.current = cloneReferences(nextItems);
      }

      if (options?.recordHistory !== false) {
        const nextHistory = pushHistory(historyRef.current, label, before, nextItems);
        historyRef.current = nextHistory;
        setHistory(nextHistory);
      }

      if (!ws.isDemo) {
        try {
          await relicStorage.replaceWorkspaceReferences(ws.id, nextItems);
        } catch (err) {
          // Roll back in-memory state if storage commit failed so UI stays honest
          setItems(before);
          showToast(
            err instanceof Error
              ? `Could not save locally: ${err.message}`
              : 'Could not save locally. Check browser storage space and try again.',
            { tone: 'error', persist: true },
          );
          return false;
        }
      }

      if (options?.confirmToast) {
        showToast(options.confirmToast, {
          actionLabel: options.allowUndoToast ? 'Undo' : undefined,
          onAction: options.allowUndoToast ? () => void handleUndoRef.current() : undefined,
          persist: Boolean(options.allowUndoToast),
        });
      }
      return true;
    },
    [showToast],
  );

  const handleUndo = useCallback(async () => {
    const res = stepUndo(historyRef.current);
    if (!res.restored) return;

    historyRef.current = res.nextStack;
    setHistory(res.nextStack);

    const next = res.restored;
    setItems(next);
    setSelectedIds((prev) => prev.filter((id) => next.some((it) => it.id === id)));
    setInspectedId((prev) => (prev && next.some((it) => it.id === prev) ? prev : null));

    const ws = activeWorkspaceRef.current;
    if (ws.isDemo) {
      demoItemsRef.current = cloneReferences(next);
    } else {
      try {
        await relicStorage.replaceWorkspaceReferences(ws.id, next);
      } catch {
        showToast('Could not persist undo to local storage.', { tone: 'error', persist: true });
        return;
      }
    }
    if (res.label) {
      showToast(`Undid ${res.label.toLowerCase()}`);
    }
  }, [showToast]);

  const handleUndoRef = useRef(handleUndo);
  handleUndoRef.current = handleUndo;

  const handleRedo = useCallback(async () => {
    const res = stepRedo(historyRef.current);
    if (!res.restored) return;

    historyRef.current = res.nextStack;
    setHistory(res.nextStack);

    const next = res.restored;
    setItems(next);
    const ws = activeWorkspaceRef.current;
    if (ws.isDemo) {
      demoItemsRef.current = cloneReferences(next);
    } else {
      try {
        await relicStorage.replaceWorkspaceReferences(ws.id, next);
      } catch {
        showToast('Could not persist redo to local storage.', { tone: 'error', persist: true });
        return;
      }
    }
    if (res.label) {
      showToast(`Redid ${res.label.toLowerCase()}`);
    }
  }, [showToast]);

  // Search evaluation
  const searchResult = useMemo(
    () => runLocalSearch(items, searchQuery),
    [items, searchQuery],
  );

  const searchMatchIds = searchResult.isActive ? searchResult.matchedIds : null;

  const selectedItems = useMemo(
    () => items.filter((it) => selectedIds.includes(it.id)),
    [items, selectedIds],
  );

  const inspectedItem = useMemo(
    () => (inspectedId ? items.find((it) => it.id === inspectedId) || null : null),
    [items, inspectedId],
  );

  const nextZIndex = useCallback((list: readonly ReferenceItem[]) => {
    let max = 0;
    for (let i = 0; i < list.length; i++) {
      if (list[i].zIndex > max) max = list[i].zIndex;
    }
    return max + 1;
  }, []);

  const focusReference = useCallback((id: string) => {
    const target = itemsRef.current.find((it) => it.id === id);
    if (!target) return;
    setSelectedIds([target.id]);
    engineRef.current?.fitItems([target], inspectedId ? 420 : 0, true);
  }, [inspectedId]);

  const hydrateUrlReference = useCallback(
    async (
      itemId: string,
      workspaceId: string,
      canonicalUrl: string,
      domain: string,
      expectedImage: boolean,
    ) => {
      try {
        const res = await fetch('/api/capture-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: canonicalUrl }),
        });

        if (!res.ok) {
          if (expectedImage && activeWorkspaceRef.current.id === workspaceId) {
            showToast(`Saved link from ${domain} — image could not be fetched directly.`);
          }
          return;
        }

        const resolution = res.headers.get('x-relic-resolution');
        const decodeHeader = (name: string): string | undefined => {
          const val = res.headers.get(name);
          if (!val) return undefined;
          try {
            return decodeURIComponent(val);
          } catch {
            return val;
          }
        };

        if (resolution === 'image' || resolution === 'webpage-preview') {
          const blob = await res.blob();
          if (!blob || blob.size === 0) return;

          const [dims, fingerprint] = await Promise.all([
            measureImageFile(blob),
            computeBlobFingerprint(blob),
          ]);

          // Abort cleanly if user switched workspace or deleted/undid the item while fetching
          const ws = activeWorkspaceRef.current;
          if (ws.id !== workspaceId) return;
          const current = itemsRef.current.find((it) => it.id === itemId);
          if (!current) return;

          const assetId = makeId('asset');
          const mimeType = blob.type || res.headers.get('content-type')?.split(';')[0] || 'image/png';
          const now = Date.now();

          sessionAssetsRef.current.set(assetId, blob);
          if (!ws.isDemo) {
            try {
              await relicStorage.saveAsset({
                id: assetId,
                blob,
                mimeType,
                byteSize: blob.size,
                contentHash: fingerprint,
                width: dims.width,
                height: dims.height,
                createdAt: now,
              });
            } catch {
              // Keep in-session preview if IndexedDB quota is tight
            }
          }

          const isDirectImage = resolution === 'image';
          const fetchedTitle = decodeHeader('x-relic-title');
          const fetchedDesc = decodeHeader('x-relic-description');
          const finalUrl = decodeHeader('x-relic-final-url') || canonicalUrl;

          const display = isDirectImage
            ? fitDisplayDimensions(dims.width, dims.height, 360)
            : (() => {
                const media = fitDisplayDimensions(dims.width, dims.height, 380);
                return { width: media.width, height: media.height + 24 };
              })();

          // Keep center anchored so resizing feels calm and spatial
          const nextX = Math.round(current.x + (current.width - display.width) / 2);
          const nextY = Math.round(current.y + (current.height - display.height) / 2);

          const updatedList = itemsRef.current.map((it): ReferenceItem => {
            if (it.id !== itemId) return it;
            const nextKind: ReferenceKind = isDirectImage ? 'image' : it.kind;
            return {
              ...it,
              kind: nextKind,
              title: fetchedTitle && !isDirectImage ? fetchedTitle : it.title,
              assetId,
              x: nextX,
              y: nextY,
              width: display.width,
              height: display.height,
              naturalWidth: dims.width,
              naturalHeight: dims.height,
              article:
                nextKind === 'article'
                  ? {
                      publication: it.article?.publication || it.provenance.platform || it.provenance.domain || 'Web',
                      excerpt: fetchedDesc || it.article?.excerpt || finalUrl,
                    }
                  : it.article,
              provenance: {
                ...it.provenance,
                sourceUrl: finalUrl,
                archiveStatus: isDirectImage ? 'archived-local' : 'canonical-link',
                mimeType,
                byteSize: blob.size,
                contentHash: fingerprint,
              },
              updatedAt: now,
            };
          });

          await commitMutation('Archive remote image', updatedList, {
            recordHistory: false,
            confirmToast: isDirectImage ? `Archived image from ${domain}` : undefined,
          });
          return;
        }

        // Metadata-only JSON response for HTML pages without a fetchable preview image
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('application/json')) {
          const meta = (await res.json()) as {
            resolution?: string;
            title?: string;
            description?: string;
            finalUrl?: string;
          };
          if (activeWorkspaceRef.current.id !== workspaceId) return;
          const current = itemsRef.current.find((it) => it.id === itemId);
          if (!current || (!meta.title && !meta.description)) return;

          const updatedList = itemsRef.current.map((it): ReferenceItem => {
            if (it.id !== itemId) return it;
            return {
              ...it,
              title: meta.title || it.title,
              article:
                it.kind === 'article'
                  ? {
                      publication: it.article?.publication || it.provenance.platform || it.provenance.domain || 'Web',
                      excerpt: meta.description || it.article?.excerpt || it.provenance.sourceUrl || '',
                    }
                  : it.article,
              updatedAt: Date.now(),
            };
          });
          await commitMutation('Update link metadata', updatedList, { recordHistory: false });
        }
      } catch {
        if (expectedImage && activeWorkspaceRef.current.id === workspaceId) {
          showToast(`Saved link from ${domain} — offline or unreachable image.`);
        }
      }
    },
    [commitMutation, showToast],
  );

  const handleCaptureUrl = useCallback(
    (rawUrl: string, atWorld?: { x: number; y: number }): { ok: boolean; error?: string } => {
      const checked = validateCaptureUrl(rawUrl);
      if (!checked.ok) {
        return { ok: false, error: checked.reason };
      }

      const existing = findDuplicateReference(itemsRef.current, {
        canonicalUrl: checked.canonicalUrl,
      });
      if (existing) {
        showToast(`“${existing.title}” is already in this workspace.`, {
          actionLabel: 'Focus existing',
          onAction: () => focusReference(existing.id),
          persist: true,
        });
        return { ok: true };
      }

      const anchor = atWorld ?? engineRef.current?.getViewportCenterWorld() ?? { x: 0, y: 0 };
      const kind: ReferenceKind = checked.inferredKind;
      const dims =
        kind === 'article'
          ? { width: 420, height: 196 }
          : kind === 'typography'
            ? { width: 290, height: 180 }
            : kind === 'image'
              ? { width: 320, height: 240 }
              : { width: 380, height: 244 };

      const pos = findOpenPlacement(itemsRef.current, dims.width, dims.height, anchor.x, anchor.y);
      const now = Date.now();
      const ws = activeWorkspaceRef.current;

      const newItem: ReferenceItem = {
        id: makeId('ref'),
        workspaceId: ws.id,
        kind,
        title: checked.pathTitle,
        subtitle: checked.platform !== checked.domain ? checked.platform : undefined,
        note: '',
        tags: [checked.platform.toLowerCase().replace(/\s+/g, '-')],
        x: pos.x,
        y: pos.y,
        width: dims.width,
        height: dims.height,
        naturalWidth: dims.width * 2,
        naturalHeight: dims.height * 2,
        zIndex: nextZIndex(itemsRef.current),
        provenance: {
          sourceUrl: checked.canonicalUrl,
          domain: checked.domain,
          platform: checked.platform,
          capturedAt: now,
          archiveStatus: 'canonical-link',
        },
        article:
          kind === 'article'
            ? {
                publication: checked.platform,
                excerpt: checked.canonicalUrl,
              }
            : undefined,
        typography:
          kind === 'typography'
            ? {
                family: checked.pathTitle,
                foundry: checked.domain,
                specimenGlyph: 'Aa',
                specimenLine: checked.canonicalUrl,
                weights: 'Web reference',
                classification: 'Saved link',
                styleVariant: 'sans',
              }
            : undefined,
        createdAt: now,
        updatedAt: now,
      };

      const next = [...itemsRef.current, newItem];
      setSelectedIds([newItem.id]);
      void commitMutation('Save link', next, {
        confirmToast:
          kind === 'image'
            ? `Fetching image from ${checked.domain}…`
            : `Saved link from ${checked.domain}`,
        allowUndoToast: true,
      }).then((saved) => {
        if (saved) {
          void hydrateUrlReference(
            newItem.id,
            ws.id,
            checked.canonicalUrl,
            checked.domain,
            kind === 'image',
          );
        }
      });
      return { ok: true };
    },
    [commitMutation, focusReference, hydrateUrlReference, nextZIndex, showToast],
  );

  const handleCaptureFiles = useCallback(
    async (fileList: FileList | File[], atWorld?: { x: number; y: number }) => {
      const files = Array.from(fileList).filter(
        (f) => f.type.startsWith('image/') || f.type.startsWith('video/'),
      );
      if (files.length === 0) {
        showToast('Unsupported file format. Drop an image or video file instead.', {
          tone: 'error',
        });
        return;
      }

      const ws = activeWorkspaceRef.current;
      const anchor = atWorld ?? engineRef.current?.getViewportCenterWorld() ?? { x: 0, y: 0 };
      const working = [...itemsRef.current];
      const addedIds: string[] = [];
      let skippedDuplicates = 0;

      for (const file of files) {
        const fingerprint = await computeBlobFingerprint(file);
        const dup = findDuplicateReference(working, { contentHash: fingerprint });
        if (dup) {
          skippedDuplicates++;
          continue;
        }

        const isVideo = file.type.startsWith('video/');
        const now = Date.now();
        const assetId = makeId('asset');

        if (isVideo) {
          const meta = await measureVideoFile(file);
          const display = fitDisplayDimensions(meta.width, meta.height, 420);
          const pos = findOpenPlacement(working, display.width, display.height, anchor.x, anchor.y);

          const assetRecord: AssetRecord = {
            id: assetId,
            blob: file,
            mimeType: file.type || 'video/mp4',
            byteSize: file.size,
            contentHash: fingerprint,
            width: meta.width,
            height: meta.height,
            createdAt: now,
          };

          sessionAssetsRef.current.set(assetId, file);
          if (!ws.isDemo) {
            try {
              await relicStorage.saveAsset(assetRecord);
            } catch {
              showToast('Could not archive video locally. Storage quota may be full.', {
                tone: 'error',
                persist: true,
              });
              return;
            }
          }

          let posterAssetId: string | undefined;
          if (meta.posterBlob) {
            posterAssetId = makeId('poster');
            sessionAssetsRef.current.set(posterAssetId, meta.posterBlob);
            if (!ws.isDemo) {
              await relicStorage
                .saveAsset({
                  id: posterAssetId,
                  blob: meta.posterBlob,
                  mimeType: 'image/jpeg',
                  byteSize: meta.posterBlob.size,
                  contentHash: `${fingerprint}-poster`,
                  width: meta.width,
                  height: meta.height,
                  createdAt: now,
                })
                .catch(() => {});
            }
          }

          const ref: ReferenceItem = {
            id: makeId('ref'),
            workspaceId: ws.id,
            kind: 'video',
            title: file.name.replace(/\.[a-z0-9]{2,5}$/i, '') || 'Saved video',
            note: '',
            tags: ['video'],
            x: pos.x,
            y: pos.y,
            width: display.width,
            height: display.height,
            naturalWidth: meta.width,
            naturalHeight: meta.height,
            zIndex: nextZIndex(working),
            assetId,
            video: {
              durationSec: meta.durationSec,
              fps: 24,
              currentPreviewSec: 0,
            },
            provenance: {
              capturedAt: now,
              archiveStatus: 'archived-local',
              originalFilename: file.name,
              mimeType: file.type,
              byteSize: file.size,
              contentHash: fingerprint,
            },
            createdAt: now,
            updatedAt: now,
          };
          working.push(ref);
          addedIds.push(ref.id);
        } else {
          const dims = await measureImageFile(file);
          const display = fitDisplayDimensions(dims.width, dims.height, 360);
          const pos = findOpenPlacement(working, display.width, display.height, anchor.x, anchor.y);

          const assetRecord: AssetRecord = {
            id: assetId,
            blob: file,
            mimeType: file.type || 'image/png',
            byteSize: file.size,
            contentHash: fingerprint,
            width: dims.width,
            height: dims.height,
            createdAt: now,
          };

          sessionAssetsRef.current.set(assetId, file);
          if (!ws.isDemo) {
            try {
              await relicStorage.saveAsset(assetRecord);
            } catch {
              showToast('Could not archive file locally. Storage quota may be full.', {
                tone: 'error',
                persist: true,
              });
              return;
            }
          }

          const ref: ReferenceItem = {
            id: makeId('ref'),
            workspaceId: ws.id,
            kind: 'image',
            title: file.name.replace(/\.[a-z0-9]{2,5}$/i, '') || 'Saved image',
            note: '',
            tags: [],
            x: pos.x,
            y: pos.y,
            width: display.width,
            height: display.height,
            naturalWidth: dims.width,
            naturalHeight: dims.height,
            zIndex: nextZIndex(working),
            assetId,
            provenance: {
              capturedAt: now,
              archiveStatus: 'archived-local',
              originalFilename: file.name,
              mimeType: file.type,
              byteSize: file.size,
              contentHash: fingerprint,
            },
            createdAt: now,
            updatedAt: now,
          };
          working.push(ref);
          addedIds.push(ref.id);
        }
      }

      if (addedIds.length === 0) {
        if (skippedDuplicates > 0) {
          showToast('This file is already saved in the current workspace.');
        }
        return;
      }

      setSelectedIds(addedIds);
      const msg =
        addedIds.length === 1
          ? 'Saved locally'
          : `Saved ${addedIds.length} references locally`;
      await commitMutation('Import media', working, {
        confirmToast: skippedDuplicates > 0 ? `${msg} (${skippedDuplicates} duplicate skipped)` : msg,
        allowUndoToast: true,
      });
    },
    [commitMutation, nextZIndex, showToast],
  );

  const handleCaptureNote = useCallback(
    (title: string, body: string, atWorld?: { x: number; y: number }) => {
      const anchor = atWorld ?? engineRef.current?.getViewportCenterWorld() ?? { x: 0, y: 0 };
      const width = 290;
      const height = Math.max(150, Math.min(280, 100 + Math.ceil(body.length / 36) * 20));
      const pos = findOpenPlacement(itemsRef.current, width, height, anchor.x, anchor.y);
      const now = Date.now();
      const ws = activeWorkspaceRef.current;

      const ref: ReferenceItem = {
        id: makeId('ref'),
        workspaceId: ws.id,
        kind: 'note',
        title,
        note: body,
        tags: ['note'],
        x: pos.x,
        y: pos.y,
        width,
        height,
        naturalWidth: width * 2,
        naturalHeight: height * 2,
        zIndex: nextZIndex(itemsRef.current),
        provenance: {
          capturedAt: now,
          archiveStatus: 'archived-local',
        },
        createdAt: now,
        updatedAt: now,
      };
      setSelectedIds([ref.id]);
      void commitMutation('Save note', [...itemsRef.current, ref], {
        confirmToast: 'Note saved',
        allowUndoToast: true,
      });
    },
    [commitMutation, nextZIndex],
  );

  const handleCaptureTypography = useCallback(
    (family: string, glyph: string, line: string, styleVariant: 'sans' | 'serif' | 'mono') => {
      const anchor = engineRef.current?.getViewportCenterWorld() ?? { x: 0, y: 0 };
      const width = 290;
      const height = 180;
      const pos = findOpenPlacement(itemsRef.current, width, height, anchor.x, anchor.y);
      const now = Date.now();
      const ws = activeWorkspaceRef.current;

      const ref: ReferenceItem = {
        id: makeId('ref'),
        workspaceId: ws.id,
        kind: 'typography',
        title: family,
        subtitle: `${styleVariant} specimen`,
        note: '',
        tags: ['typography', styleVariant],
        x: pos.x,
        y: pos.y,
        width,
        height,
        naturalWidth: width * 2,
        naturalHeight: height * 2,
        zIndex: nextZIndex(itemsRef.current),
        typography: {
          family,
          specimenGlyph: glyph,
          specimenLine: line,
          weights: '400 Regular · 500 Medium',
          classification: styleVariant,
          styleVariant,
        },
        provenance: {
          capturedAt: now,
          archiveStatus: 'archived-local',
        },
        createdAt: now,
        updatedAt: now,
      };
      setSelectedIds([ref.id]);
      void commitMutation('Add type specimen', [...itemsRef.current, ref], {
        confirmToast: 'Type specimen added',
        allowUndoToast: true,
      });
    },
    [commitMutation, nextZIndex],
  );

  const handleExtractFrame = useCallback(
    async (
      parentVideo: ReferenceItem,
      blob: Blob,
      timeSec: number,
      width: number,
      height: number,
    ) => {
      const ws = activeWorkspaceRef.current;
      const now = Date.now();
      const assetId = makeId('frame');
      const fingerprint = await computeBlobFingerprint(blob);

      sessionAssetsRef.current.set(assetId, blob);
      if (!ws.isDemo) {
        try {
          await relicStorage.saveAsset({
            id: assetId,
            blob,
            mimeType: blob.type || 'image/png',
            byteSize: blob.size,
            contentHash: fingerprint,
            width,
            height,
            createdAt: now,
          });
        } catch {
          showToast('Could not archive extracted frame locally.', { tone: 'error', persist: true });
          return;
        }
      }

      const display = fitDisplayDimensions(width, height, 300);
      const inspectingParent = inspectedId === parentVideo.id;
      const preferredX = inspectingParent
        ? parentVideo.x - display.width / 2 - 28
        : parentVideo.x + parentVideo.width + display.width / 2 + 28;
      const pos = findOpenPlacement(
        itemsRef.current,
        display.width,
        display.height,
        preferredX,
        parentVideo.y + parentVideo.height / 2,
      );

      const frameItem: ReferenceItem = {
        id: makeId('ref'),
        workspaceId: ws.id,
        kind: 'image',
        title: `${parentVideo.title} · ${formatTimecode(timeSec)}`,
        subtitle: `Extracted frame from ${parentVideo.title}`,
        note: '',
        tags: [...new Set([...parentVideo.tags.filter((t) => t !== 'video'), 'frame'])],
        x: pos.x,
        y: pos.y,
        width: display.width,
        height: display.height,
        naturalWidth: width,
        naturalHeight: height,
        zIndex: nextZIndex(itemsRef.current),
        assetId,
        sourceVideoId: parentVideo.id,
        sourceTimestampSec: timeSec,
        provenance: {
          author: parentVideo.provenance.author,
          sourceUrl: parentVideo.provenance.sourceUrl,
          domain: parentVideo.provenance.domain,
          capturedAt: now,
          archiveStatus: 'archived-local',
          mimeType: 'image/png',
          byteSize: blob.size,
          contentHash: fingerprint,
        },
        createdAt: now,
        updatedAt: now,
      };

      const next = [...itemsRef.current, frameItem];
      if (!inspectingParent) {
        setSelectedIds([frameItem.id]);
      }
      await commitMutation('Extract frame', next, {
        confirmToast: `Extracted frame at ${formatTimecode(timeSec)}`,
        allowUndoToast: true,
      });
    },
    [commitMutation, inspectedId, nextZIndex, showToast],
  );

  const handleQuickExtractFromSelection = useCallback(
    async (videoItem: ReferenceItem) => {
      if (videoItem.video?.syntheticPreset) {
        const sec = videoItem.video.currentPreviewSec ?? 2.6;
        const blob = await extractSyntheticFrameBlob(
          sec,
          videoItem.video.durationSec,
          960,
          540,
          videoItem.video.syntheticPreset,
        );
        await handleExtractFrame(videoItem, blob, sec, 960, 540);
      } else {
        setInspectedId(videoItem.id);
      }
    },
    [handleExtractFrame],
  );

  const handleMoveCommit = useCallback(
    (moves: Map<string, { x: number; y: number }>) => {
      const now = Date.now();
      let topZ = nextZIndex(itemsRef.current);
      const next = itemsRef.current.map((it) => {
        const moved = moves.get(it.id);
        if (!moved) return it;
        return { ...it, x: moved.x, y: moved.y, zIndex: topZ++, updatedAt: now };
      });
      void commitMutation('Move reference', next);
    },
    [commitMutation, nextZIndex],
  );

  const handleUpdateItem = useCallback(
    (id: string, patch: Partial<ReferenceItem>) => {
      const now = Date.now();
      const next = itemsRef.current.map((it) =>
        it.id === id ? { ...it, ...patch, updatedAt: now } : it,
      );
      // Edit metadata directly without flooding undo stack per keystroke; still commits durably
      void commitMutation('Edit details', next, { recordHistory: false });
    },
    [commitMutation],
  );

  const handleDeleteIds = useCallback(
    (ids: readonly string[]) => {
      if (ids.length === 0) return;
      const toDrop = new Set(ids);
      const next = itemsRef.current.filter((it) => !toDrop.has(it.id));
      setSelectedIds((prev) => prev.filter((id) => !toDrop.has(id)));
      setInspectedId((prev) => (prev && toDrop.has(prev) ? null : prev));
      const label = ids.length === 1 ? 'Delete reference' : `Delete ${ids.length} references`;
      void commitMutation(label, next, {
        confirmToast: ids.length === 1 ? 'Reference removed' : `Removed ${ids.length} references`,
        allowUndoToast: true,
      });
    },
    [commitMutation],
  );

  const handleDuplicateSelected = useCallback(() => {
    const selected = itemsRef.current.filter((it) => selectedIds.includes(it.id));
    if (selected.length === 0) return;
    const now = Date.now();
    let z = nextZIndex(itemsRef.current);
    const copies = selected.map((it) => ({
      ...cloneReferences([it])[0],
      id: makeId('ref'),
      x: it.x + 32,
      y: it.y + 32,
      zIndex: z++,
      createdAt: now,
      updatedAt: now,
    }));
    const next = [...itemsRef.current, ...copies];
    setSelectedIds(copies.map((c) => c.id));
    void commitMutation('Duplicate', next, {
      confirmToast: copies.length === 1 ? 'Duplicated reference' : `Duplicated ${copies.length} references`,
      allowUndoToast: true,
    });
  }, [commitMutation, nextZIndex, selectedIds]);

  const handleTidyArrange = useCallback(() => {
    const targets =
      selectedIds.length >= 2
        ? itemsRef.current.filter((it) => selectedIds.includes(it.id))
        : itemsRef.current;
    if (targets.length < 2) return;

    const layout = computeTidyArrangement(targets, 32);
    const now = Date.now();
    const next = itemsRef.current.map((it) => {
      const pos = layout.get(it.id);
      return pos ? { ...it, x: pos.x, y: pos.y, updatedAt: now } : it;
    });
    void commitMutation('Tidy layout', next, {
      confirmToast: 'Layout tidied',
      allowUndoToast: true,
    });
    requestAnimationFrame(() => {
      engineRef.current?.fitItems(
        next.filter((it) => layout.has(it.id)),
        inspectedId ? 420 : 0,
        true,
      );
    });
  }, [commitMutation, inspectedId, selectedIds]);

  const handlePromptSubmit = useCallback(
    (raw: string) => {
      const { query, ranked, isActive } = runLocalSearch(itemsRef.current, raw);
      if (query.command === 'fit') {
        setSearchQuery('');
        engineRef.current?.fitItems(itemsRef.current, inspectedId ? 420 : 0, true);
        promptInputRef.current?.blur();
        return;
      }
      if (query.command === 'arrange') {
        setSearchQuery('');
        handleTidyArrange();
        promptInputRef.current?.blur();
        return;
      }
      if (query.command === 'clear') {
        setSearchQuery('');
        promptInputRef.current?.blur();
        return;
      }
      if (isActive && ranked.length > 0) {
        engineRef.current?.fitItems(ranked, inspectedId ? 420 : 0, true);
        if (ranked.length === 1) {
          setSelectedIds([ranked[0].id]);
        }
        promptInputRef.current?.blur();
      }
    },
    [handleTidyArrange, inspectedId],
  );

  const handleCreateWorkspace = useCallback(
    async (name: string) => {
      const now = Date.now();
      const ws: Workspace = {
        id: makeId('ws'),
        name,
        camera: { ...DEFAULT_CAMERA },
        createdAt: now,
        updatedAt: now,
      };
      try {
        await relicStorage.saveWorkspace(ws);
        const nextList = [...workspaces, ws];
        setWorkspaces(nextList);
        await loadWorkspace(ws.id, nextList);
        showToast(`Created workspace “${name}”`);
      } catch {
        showToast('Could not create workspace locally.', { tone: 'error', persist: true });
      }
    },
    [loadWorkspace, showToast, workspaces],
  );

  const handleExportLibrary = useCallback(async () => {
    try {
      const snapshot = await relicStorage.exportLibrarySnapshot();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `relic-library-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`Exported ${snapshot.references.length} library references`);
    } catch {
      showToast('Could not export library backup.', { tone: 'error', persist: true });
    }
  }, [showToast]);

  const handleImportLibrary = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const payload = JSON.parse(text) as LibraryExportPayload;
        const summary = await relicStorage.importLibrarySnapshot(payload);
        const wsList = await relicStorage.listWorkspaces();
        setWorkspaces(wsList);
        const targetWs = wsList[0]?.id || DEFAULT_WORKSPACE_ID;
        await loadWorkspace(targetWs, wsList);
        showToast(`Restored ${summary.itemCount} references across ${summary.workspaceCount} workspaces`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Backup file could not be read.',
          { tone: 'error', persist: true },
        );
      }
    },
    [loadWorkspace, showToast],
  );

  // Global clipboard paste capture (one deliberate action: Cmd/Ctrl+V)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      const dt = e.clipboardData;
      if (!dt) return;

      const mediaFiles: File[] = [];
      for (const item of Array.from(dt.items)) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f && (f.type.startsWith('image/') || f.type.startsWith('video/'))) {
            mediaFiles.push(f);
          }
        }
      }
      if (mediaFiles.length > 0) {
        e.preventDefault();
        void handleCaptureFiles(mediaFiles);
        return;
      }

      const text = dt.getData('text/plain')?.trim() || '';
      const htmlImgUrl = extractImageUrlFromHtml(dt.getData('text/html'));

      if (text) {
        const asUrl = validateCaptureUrl(text);
        if (asUrl.ok) {
          e.preventDefault();
          handleCaptureUrl(text);
          return;
        }
      }

      if (htmlImgUrl) {
        e.preventDefault();
        handleCaptureUrl(htmlImgUrl);
        return;
      }

      if (!text) return;
      e.preventDefault();
      const lines = text.split(/\r?\n/).filter(Boolean);
      const title = (lines[0] || text).slice(0, 72);
      const body = lines.length > 1 ? lines.slice(1).join('\n') : text.length > 72 ? text : '';
      handleCaptureNote(title, body);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleCaptureFiles, handleCaptureNote, handleCaptureUrl]);

  // Global keyboard shortcuts (zero artificial animation delay on keyboard actions per emil-design-eng)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === 'z') {
        if (inField) return;
        e.preventDefault();
        if (e.shiftKey) void handleRedo();
        else void handleUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y' && !inField) {
        e.preventDefault();
        void handleRedo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd' && !inField && selectedIds.length > 0) {
        e.preventDefault();
        handleDuplicateSelected();
        return;
      }
      if (mod && e.key.toLowerCase() === 'a' && !inField) {
        e.preventDefault();
        setSelectedIds(itemsRef.current.map((it) => it.id));
        return;
      }

      if (inField) return;

      if (e.key === 'Escape') {
        if (engineRef.current?.cancelActiveDrag()) return;
        if (inspectedId) {
          setInspectedId(null);
        } else if (searchQuery) {
          setSearchQuery('');
        } else if (selectedIds.length > 0) {
          setSelectedIds([]);
        }
        return;
      }

      if ((e.key === 'Backspace' || e.key === 'Delete') && selectedIds.length > 0) {
        e.preventDefault();
        handleDeleteIds(selectedIds);
        return;
      }

      if (e.key === 'Enter' && selectedIds.length === 1) {
        e.preventDefault();
        setInspectedId(selectedIds[0]);
        return;
      }

      if (e.key.toLowerCase() === 'n' && !mod) {
        e.preventDefault();
        setCaptureOpen((v) => !v);
        return;
      }

      if ((e.key === '0' || e.key.toLowerCase() === 'f') && !mod) {
        e.preventDefault();
        engineRef.current?.fitItems(itemsRef.current, inspectedId ? 420 : 0, true);
        return;
      }

      if ((e.key === '=' || e.key === '+') && !mod) {
        e.preventDefault();
        engineRef.current?.zoomBy(1.35, false);
        return;
      }

      if (e.key === '-' && !mod) {
        e.preventDefault();
        engineRef.current?.zoomBy(1 / 1.35, false);
        return;
      }

      // Keyboard nudging (single-pointer / keyboard move alternative per WCAG 2.5.7)
      if (
        selectedIds.length > 0 &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 40 : 8;
        const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
        const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
        const moves = new Map<string, { x: number; y: number }>();
        for (const id of selectedIds) {
          const it = itemsRef.current.find((r) => r.id === id);
          if (it) moves.set(id, { x: it.x + dx, y: it.y + dy });
        }
        handleMoveCommit(moves);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleDeleteIds,
    handleDuplicateSelected,
    handleMoveCommit,
    handleRedo,
    handleUndo,
    inspectedId,
    searchQuery,
    selectedIds,
  ]);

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

  // Refresh refracted canvas pixels behind floating Liquid Glass controls after workspace/item updates
  useEffect(() => {
    const timer = setTimeout(scheduleGlassRefresh, 90);
    return () => clearTimeout(timer);
  }, [items, activeWorkspace.id, scheduleGlassRefresh]);

  const handleCameraChange = useCallback(
    (cam: CameraState, settled: boolean) => {
      const pct = Math.round(cam.z * 100);
      setZoomPercent((prev) => (prev === pct ? prev : pct));
      if (settled) {
        scheduleGlassRefresh();
        if (!activeWorkspaceRef.current.isDemo) {
          persistCameraDebounced(activeWorkspaceRef.current.id, cam);
        }
      }
    },
    [persistCameraDebounced, scheduleGlassRefresh],
  );

  const isEmpty = ready && items.length === 0;

  return (
    <main
      className="relative h-dvh w-full overflow-hidden"
      style={{ backgroundColor: 'var(--relic-canvas)' }}
      data-workspace={activeWorkspace.id}
      data-item-count={items.length}
    >
      {/* Full-viewport infinite dark canvas */}
      <CanvasStage
        items={items}
        selectedIds={selectedIds}
        searchMatchIds={searchMatchIds}
        cameraRef={cameraRef}
        engineRef={engineRef}
        onSelect={setSelectedIds}
        onInspect={(id) => {
          setSelectedIds([id]);
          setInspectedId(id);
        }}
        onMoveCommit={handleMoveCommit}
        onCameraChange={handleCameraChange}
        onSelectionScreenRect={setSelectionRect}
        onDropFiles={(files, worldPos) => void handleCaptureFiles(files, worldPos)}
        onDropUrl={(url, worldPos) => {
          const res = handleCaptureUrl(url, worldPos);
          if (!res.ok) {
            handleCaptureNote(url.slice(0, 72), url.length > 72 ? url : '', worldPos);
          }
        }}
        resolveAssetBlob={resolveAssetBlob}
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
            Paste a link or drop a file
          </p>
          <div className="pointer-events-auto mt-3">
            <Button
              variant="glass"
              size="md"
              onClick={() => setCaptureOpen(true)}
            >
              Save a link or file
            </Button>
          </div>
        </div>
      )}

      {/* Four-corner floating controls */}
      <CornerControls
        workspaces={workspaces}
        activeWorkspace={activeWorkspace}
        demoWorkspace={demoWorkspace}
        itemCount={items.length}
        zoomPercent={zoomPercent}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        hasSelection={selectedIds.length > 0}
        captureOpen={captureOpen}
        onCaptureOpenChange={setCaptureOpen}
        onSelectWorkspace={(id) => void loadWorkspace(id)}
        onCreateWorkspace={(name) => void handleCreateWorkspace(name)}
        onUndo={() => void handleUndo()}
        onRedo={() => void handleRedo()}
        onTidyArrange={handleTidyArrange}
        onZoomIn={() => engineRef.current?.zoomBy(1.35, false)}
        onZoomOut={() => engineRef.current?.zoomBy(1 / 1.35, false)}
        onZoomReset={() => {
          const c = engineRef.current?.getCamera() ?? DEFAULT_CAMERA;
          engineRef.current?.setCamera({ x: c.x, y: c.y, z: 1 }, true);
        }}
        onZoomFit={() => engineRef.current?.fitItems(items, inspectedId ? 420 : 0, true)}
        onCaptureUrl={(url) => handleCaptureUrl(url)}
        onCaptureFiles={(files) => void handleCaptureFiles(files)}
        onCaptureNote={(title, body) => handleCaptureNote(title, body)}
        onCaptureTypography={handleCaptureTypography}
        onExportLibrary={() => void handleExportLibrary()}
        onImportLibrary={(file) => void handleImportLibrary(file)}
      />

      {/* Centered bottom prompt bar */}
      <PromptBar
        query={searchQuery}
        onQueryChange={setSearchQuery}
        onSubmit={handlePromptSubmit}
        onClear={() => setSearchQuery('')}
        matchCount={searchResult.ranked.length}
        totalCount={items.length}
        isSearchActive={searchResult.isActive}
        inputRef={promptInputRef}
      />

      {/* Floating contextual selection bar */}
      <SelectionBar
        selectedItems={selectedItems}
        screenRect={selectionRect}
        inspectorOpen={Boolean(inspectedItem)}
        onInspect={(id) => setInspectedId(id)}
        onExtractVideoFrame={(item) => void handleQuickExtractFromSelection(item)}
        onTidySelection={handleTidyArrange}
        onDuplicate={handleDuplicateSelected}
        onDelete={() => handleDeleteIds(selectedIds)}
      />

      {/* Contextual Inspector sheet (only mounted when inspecting) */}
      <InspectorSheet
        item={inspectedItem}
        allItems={items}
        resolveAssetBlob={resolveAssetBlob}
        onClose={() => setInspectedId(null)}
        onUpdate={handleUpdateItem}
        onDelete={(id) => handleDeleteIds([id])}
        onExtractFrame={(parent, blob, sec, w, h) =>
          void handleExtractFrame(parent, blob, sec, w, h)
        }
        onFocusItem={(id) => {
          focusReference(id);
          setInspectedId(id);
        }}
      />

      {/* Accessible status & undo toast region */}
      <ToastRegion toast={toast} onDismiss={dismissToast} />
    </main>
  );
}

export default App;
