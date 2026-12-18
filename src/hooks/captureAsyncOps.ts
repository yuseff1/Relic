import type { AssetRecord, ReferenceItem, ReferenceKind, SpatialFrameTint } from '../types/relic';
import { findOpenPlacement } from '../core/camera';
import {
  computeBlobFingerprint,
  findDuplicateReference,
  formatTimecode,
  validateCaptureUrl,
} from '../core/capture';
import { classifyCapturedText } from '../core/anticipate';
import {
  extractDominantColorsFromBlob,
  normalizeHex,
} from '../core/colorPalette';
import {
  alignItems,
  buildSpatialFrameItem,
  computeFrameBoundsForItems,
  distributeItems,
  isSpatialFrame,
  tidyItemsGrid,
  type AlignMode,
  type DistributeAxis,
} from '../core/spatialFrames';
import {
  analyzeShotPacing,
  computeFrameDifference,
  computeShotSampleTimestamps,
  planShotStripLayout,
} from '../core/videoShots';
import { findSimilarItems, getItemHexPalette } from '../core/tasteEngine';
import { fitDisplayDimensions, measureImageFile, measureVideoFile } from '../core/mediaFile';
import { relicStorage } from '../core/storage';
import type { CanvasEngine } from '../canvas/CanvasEngine';
import { makeId, type LibrarySession } from './useLibrarySession';

async function rollbackAssets(session: LibrarySession, assetIds: readonly string[], isDemo: boolean) {
  for (const id of assetIds) {
    session.sessionAssetsRef.current.delete(id);
    if (!isDemo) {
      await relicStorage.deleteAsset(id).catch(() => {});
    }
  }
}

export async function fetchPreviewOp(
  session: LibrarySession,
  item: ReferenceItem,
  opts?: { silentOnFailure?: boolean; recordHistory?: boolean },
): Promise<void> {
  const { activeFolderIdRef, activeWorkspaceRef, commitMutation, itemsRef, sessionAssetsRef, showToast } = session;
  const canonicalUrl = item.provenance.sourceUrl;
  if (!canonicalUrl) return;
  const domain = item.provenance.domain || 'source';
  const workspaceId = item.workspaceId;
  const folderId = activeFolderIdRef.current;
  const silent = Boolean(opts?.silentOnFailure);
  const recordHistory = opts?.recordHistory ?? true;

  try {
    const res = await fetch('/api/capture-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: canonicalUrl }),
    });

    if (!res.ok) {
      if (!silent) showToast(`Could not fetch preview from ${domain}.`, { tone: 'error' });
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
      if (!blob || blob.size === 0) {
        if (!silent) showToast(`No preview image returned from ${domain}.`);
        return;
      }

      const [dims, fingerprint, extractedHexes] = await Promise.all([
        measureImageFile(blob),
        computeBlobFingerprint(blob),
        extractDominantColorsFromBlob(blob, 5),
      ]);

      const ws = activeWorkspaceRef.current;
      if (ws.id !== workspaceId || activeFolderIdRef.current !== folderId) return;
      const current = itemsRef.current.find((it) => it.id === item.id);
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
          sessionAssetsRef.current.delete(assetId);
          showToast('Could not save preview locally. Storage quota may be full.', {
            tone: 'error',
            persist: true,
          });
          return;
        }
      }

      if (activeWorkspaceRef.current.id !== workspaceId || activeFolderIdRef.current !== folderId) {
        await rollbackAssets(session, [assetId], Boolean(ws.isDemo));
        return;
      }

      const isDirectImage = resolution === 'image';
      const fetchedTitle = decodeHeader('x-relic-title');
      const fetchedDesc = decodeHeader('x-relic-description');
      const fetchedSiteName = decodeHeader('x-relic-site-name');
      const fetchedAuthor = decodeHeader('x-relic-author');
      const fetchedThemeColor = decodeHeader('x-relic-theme-color');
      const finalUrl = decodeHeader('x-relic-final-url') || canonicalUrl;
      const mergedHexes = Array.from(
        new Set([
          ...(fetchedThemeColor ? [normalizeHex(fetchedThemeColor)].filter((x): x is string => Boolean(x)) : []),
          ...extractedHexes,
        ]),
      ).slice(0, 6);

      const renderAsPureImage = isDirectImage || current.kind === 'image';
      const display = renderAsPureImage
        ? fitDisplayDimensions(dims.width, dims.height, 360)
        : (() => {
            const media = fitDisplayDimensions(dims.width, dims.height, 380);
            return { width: media.width, height: media.height + 24 };
          })();

      const nextX = Math.round(current.x + (current.width - display.width) / 2);
      const nextY = Math.round(current.y + (current.height - display.height) / 2);

      const updatedList = itemsRef.current.map((it): ReferenceItem => {
        if (it.id !== item.id) return it;
        const nextKind: ReferenceKind = renderAsPureImage ? 'image' : it.kind;
        return {
          ...it,
          kind: nextKind,
          title: fetchedTitle && !isDirectImage ? fetchedTitle : it.title,
          subtitle: fetchedDesc || it.subtitle,
          assetId,
          paletteHexes: mergedHexes.length > 0 ? mergedHexes : it.paletteHexes,
          x: nextX,
          y: nextY,
          width: display.width,
          height: display.height,
          naturalWidth: dims.width,
          naturalHeight: dims.height,
          article:
            nextKind === 'article'
              ? {
                  publication:
                    fetchedSiteName ||
                    it.article?.publication ||
                    it.provenance.platform ||
                    it.provenance.domain ||
                    'Web',
                  excerpt: fetchedDesc || it.article?.excerpt || finalUrl,
                }
              : it.article,
          provenance: {
            ...it.provenance,
            sourceUrl: finalUrl,
            author: fetchedAuthor || it.provenance.author,
            platform: fetchedSiteName || it.provenance.platform,
            archiveStatus: 'archived-local',
            mimeType,
            byteSize: blob.size,
            contentHash: fingerprint,
          },
          updatedAt: now,
        };
      });

      const ok = await commitMutation('Fetch preview', updatedList, {
        recordHistory,
        confirmToast: `Archived image from ${fetchedSiteName || current.provenance.platform || domain}`,
        allowUndoToast: recordHistory,
      });
      if (!ok) await rollbackAssets(session, [assetId], Boolean(ws.isDemo));
      return;
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/json')) {
      const meta = (await res.json()) as {
        title?: string;
        description?: string;
        siteName?: string;
        author?: string;
        themeColor?: string;
      };
      if (activeWorkspaceRef.current.id !== workspaceId || activeFolderIdRef.current !== folderId) return;
      if (!meta.title && !meta.description && !meta.themeColor) {
        if (!silent) showToast(`No preview image found on ${domain}.`);
        return;
      }
      const themeHex = meta.themeColor ? normalizeHex(meta.themeColor) : null;
      const updatedList = itemsRef.current.map((it): ReferenceItem => {
        if (it.id !== item.id) return it;
        return {
          ...it,
          title: meta.title || it.title,
          subtitle: meta.description || it.subtitle,
          paletteHexes: themeHex
            ? Array.from(new Set([themeHex, ...(it.paletteHexes ?? [])])).slice(0, 6)
            : it.paletteHexes,
          provenance: {
            ...it.provenance,
            author: meta.author || it.provenance.author,
            platform: meta.siteName || it.provenance.platform,
          },
          article:
            it.kind === 'article'
              ? {
                  publication:
                    meta.siteName ||
                    it.article?.publication ||
                    it.provenance.platform ||
                    it.provenance.domain ||
                    'Web',
                  excerpt:
                    meta.description || it.article?.excerpt || it.provenance.sourceUrl || '',
                }
              : it.article,
          updatedAt: Date.now(),
        };
      });
      await commitMutation('Update link metadata', updatedList, {
        recordHistory,
        confirmToast: silent ? undefined : `Updated details from ${domain}`,
        allowUndoToast: recordHistory,
      });
    }
  } catch {
    if (!silent) showToast(`Could not reach ${domain} while offline or blocked.`, { tone: 'error' });
  }
}

export async function captureFilesOp(
  session: LibrarySession,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
  fileList: FileList | File[],
  atWorld?: { x: number; y: number },
): Promise<void> {
  const { activeFolderIdRef, activeWorkspaceRef, commitMutation, inspectedId, itemsRef, nextZIndex, sessionAssetsRef, showToast } = session;
  const files = Array.from(fileList).filter(
    (f) => f.type.startsWith('image/') || f.type.startsWith('video/'),
  );
  if (files.length === 0) {
    showToast('Unsupported file format. Drop an image or video file instead.', { tone: 'error' });
    return;
  }

  const ws = activeWorkspaceRef.current;
  const folderId = activeFolderIdRef.current;
  const anchor = atWorld ?? engineRef.current?.getViewportCenterWorld() ?? { x: 0, y: 0 };
  const working = [...itemsRef.current];
  const addedIds: string[] = [];
  const savedAssetIds: string[] = [];
  let skippedDuplicates = 0;

  for (const file of files) {
    if (activeWorkspaceRef.current.id !== ws.id || activeFolderIdRef.current !== folderId) {
      await rollbackAssets(session, savedAssetIds, Boolean(ws.isDemo));
      return;
    }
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
      if (activeWorkspaceRef.current.id !== ws.id || activeFolderIdRef.current !== folderId) {
        await rollbackAssets(session, savedAssetIds, Boolean(ws.isDemo));
        return;
      }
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
          sessionAssetsRef.current.delete(assetId);
          await rollbackAssets(session, savedAssetIds, Boolean(ws.isDemo));
          showToast('Could not archive video locally. Storage quota may be full.', {
            tone: 'error',
            persist: true,
          });
          return;
        }
      }
      savedAssetIds.push(assetId);

      let posterAssetId: string | undefined;
      if (meta.posterBlob) {
        posterAssetId = makeId('poster');
        const posterHash = await computeBlobFingerprint(meta.posterBlob);
        sessionAssetsRef.current.set(posterAssetId, meta.posterBlob);
        if (!ws.isDemo) {
          await relicStorage
            .saveAsset({
              id: posterAssetId,
              blob: meta.posterBlob,
              mimeType: 'image/jpeg',
              byteSize: meta.posterBlob.size,
              contentHash: posterHash,
              width: meta.width,
              height: meta.height,
              createdAt: now,
            })
            .then(() => {
              if (posterAssetId) savedAssetIds.push(posterAssetId);
            })
            .catch(() => {
              if (posterAssetId) sessionAssetsRef.current.delete(posterAssetId);
              posterAssetId = undefined;
            });
        } else {
          savedAssetIds.push(posterAssetId);
        }
      }

      const ref: ReferenceItem = {
        id: makeId('ref'),
        workspaceId: ws.id,
        folderId,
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
        posterAssetId,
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
      const [dims, extractedHexes] = await Promise.all([
        measureImageFile(file),
        extractDominantColorsFromBlob(file, 5),
      ]);
      if (activeWorkspaceRef.current.id !== ws.id || activeFolderIdRef.current !== folderId) {
        await rollbackAssets(session, savedAssetIds, Boolean(ws.isDemo));
        return;
      }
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
          sessionAssetsRef.current.delete(assetId);
          await rollbackAssets(session, savedAssetIds, Boolean(ws.isDemo));
          showToast('Could not archive file locally. Storage quota may be full.', {
            tone: 'error',
            persist: true,
          });
          return;
        }
      }
      savedAssetIds.push(assetId);

      const ref: ReferenceItem = {
        id: makeId('ref'),
        workspaceId: ws.id,
        folderId,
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
        paletteHexes: extractedHexes.length > 0 ? extractedHexes : undefined,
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

  if (activeWorkspaceRef.current.id !== ws.id || activeFolderIdRef.current !== folderId) {
    await rollbackAssets(session, savedAssetIds, Boolean(ws.isDemo));
    return;
  }

  const msg = addedIds.length === 1 ? 'Saved locally' : `Saved ${addedIds.length} references locally`;
  const ok = await commitMutation('Import media', working, {
    confirmToast: skippedDuplicates > 0 ? `${msg} (${skippedDuplicates} duplicate skipped)` : msg,
    allowUndoToast: true,
    nextSelection: { selectedIds: addedIds, inspectedId },
  });
  if (!ok) await rollbackAssets(session, savedAssetIds, Boolean(ws.isDemo));
}

export async function extractFrameOp(
  session: LibrarySession,
  parentVideo: ReferenceItem,
  blob: Blob,
  timeSec: number,
  width: number,
  height: number,
): Promise<void> {
  const { activeFolderIdRef, activeWorkspaceRef, commitMutation, inspectedId, itemsRef, nextZIndex, sessionAssetsRef, showToast } = session;
  const ws = activeWorkspaceRef.current;
  const folderId = activeFolderIdRef.current;
  const now = Date.now();
  const assetId = makeId('frame');
  const fingerprint = await computeBlobFingerprint(blob);

  if (activeWorkspaceRef.current.id !== ws.id || activeFolderIdRef.current !== folderId) {
    return;
  }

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
      sessionAssetsRef.current.delete(assetId);
      showToast('Could not archive extracted frame locally.', { tone: 'error', persist: true });
      return;
    }
  }

  if (activeWorkspaceRef.current.id !== ws.id || activeFolderIdRef.current !== folderId) {
    await rollbackAssets(session, [assetId], Boolean(ws.isDemo));
    return;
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
    folderId,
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
  const ok = await commitMutation('Extract frame', next, {
    confirmToast: `Extracted frame at ${formatTimecode(timeSec)}`,
    allowUndoToast: true,
    nextSelection: inspectingParent ? undefined : { selectedIds: [frameItem.id], inspectedId },
  });
  if (!ok) await rollbackAssets(session, [assetId], Boolean(ws.isDemo));
}

export async function captureSmartTextOp(
  session: LibrarySession,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
  rawText: string,
  handlers: {
    handleCaptureUrl: (rawUrl: string, atWorld?: { x: number; y: number }) => { ok: boolean; error?: string };
    handleCaptureNote: (title: string, body: string, atWorld?: { x: number; y: number }) => void;
    handleCaptureTypography: (
      family: string,
      glyph: string,
      line: string,
      styleVariant: 'sans' | 'serif' | 'mono',
      atWorld?: { x: number; y: number },
    ) => void;
  },
  atWorld?: { x: number; y: number },
): Promise<void> {
  const intent = classifyCapturedText(rawText);
  if (intent.kind === 'url') {
    handlers.handleCaptureUrl(intent.url, atWorld);
    return;
  }
  if (intent.kind === 'typography') {
    handlers.handleCaptureTypography(intent.family, intent.glyph, intent.specimenLine, intent.styleVariant, atWorld);
    return;
  }
  if (intent.kind === 'note') {
    handlers.handleCaptureNote(intent.title, intent.body, atWorld);
    return;
  }

  const { activeWorkspaceRef, commitMutation, inspectedId, itemsRef, nextZIndex, showToast } = session;
  const anchor = atWorld ?? engineRef.current?.getViewportCenterWorld() ?? { x: 0, y: 0 };
  const now = Date.now();
  const ws = activeWorkspaceRef.current;

  if (intent.kind === 'palette') {
    const width = intent.colors.length >= 2 ? 300 : 220;
    const height = 176;
    const pos = findOpenPlacement(itemsRef.current, width, height, anchor.x, anchor.y);
    const ref: ReferenceItem = {
      id: makeId('ref'),
      workspaceId: ws.id,
      kind: 'typography',
      title: intent.title,
      subtitle: intent.colors.join(' · '),
      note: intent.colors.join('\n'),
      tags: ['palette', 'color', ...intent.colors.map((c) => c.toLowerCase())],
      x: pos.x,
      y: pos.y,
      width,
      height,
      naturalWidth: width * 2,
      naturalHeight: height * 2,
      zIndex: nextZIndex(itemsRef.current),
      typography: {
        family: intent.title,
        specimenGlyph: intent.primaryHex,
        specimenLine: intent.colors.join(' · '),
        weights: intent.colors.length === 1 ? 'Single swatch' : `${intent.colors.length} swatches`,
        classification: 'Color swatch',
        styleVariant: 'mono',
        backgroundHex: intent.primaryHex,
        inkHex: intent.inkHex,
      },
      provenance: { capturedAt: now, archiveStatus: 'archived-local' },
      createdAt: now,
      updatedAt: now,
    };
    await commitMutation('Save color swatch', [...itemsRef.current, ref], {
      confirmToast: intent.colors.length === 1 ? `Saved swatch ${intent.primaryHex}` : `Saved ${intent.colors.length}-color palette`,
      allowUndoToast: true,
      nextSelection: { selectedIds: [ref.id], inspectedId },
    });
    return;
  }

  // Multi-URL batch paste
  const working = [...itemsRef.current];
  const created: ReferenceItem[] = [];
  let z = nextZIndex(working);
  for (const rawUrl of intent.urls) {
    const checked = validateCaptureUrl(rawUrl);
    if (!checked.ok || findDuplicateReference(working, { canonicalUrl: checked.canonicalUrl })) continue;
    const kind: ReferenceKind = checked.inferredKind;
    const dims =
      kind === 'article' ? { width: 420, height: 196 }
        : kind === 'typography' ? { width: 290, height: 180 }
          : kind === 'image' ? { width: 320, height: 240 }
            : { width: 380, height: 244 };
    const pos = findOpenPlacement(working, dims.width, dims.height, anchor.x + created.length * 32, anchor.y);
    const item: ReferenceItem = {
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
      zIndex: z++,
      provenance: {
        sourceUrl: checked.canonicalUrl,
        domain: checked.domain,
        platform: checked.platform,
        capturedAt: now,
        archiveStatus: 'canonical-link',
      },
      article: kind === 'article' ? { publication: checked.platform, excerpt: checked.canonicalUrl } : undefined,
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
    working.push(item);
    created.push(item);
  }
  if (!created.length) {
    showToast('Those links are already in this workspace.');
    return;
  }
  const ok = await commitMutation(`Save ${created.length} links`, working, {
    confirmToast: `Saved ${created.length} links`,
    allowUndoToast: true,
    nextSelection: { selectedIds: created.map((c) => c.id), inspectedId },
  });
  if (ok) {
    for (const item of created) {
      if (item.kind === 'image' && item.provenance.sourceUrl) {
        void fetchPreviewOp(session, item, { silentOnFailure: true, recordHistory: false });
      }
    }
  }
}

export function captureUrlCardOp(
  session: LibrarySession,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
  rawUrl: string,
  atWorld?: { x: number; y: number },
): void {
  const { itemsRef, activeWorkspaceRef, inspectedId, commitMutation, focusReference, nextZIndex, showToast } = session;
  const checked = validateCaptureUrl(rawUrl);
  if (!checked.ok) return;
  const existing = findDuplicateReference(itemsRef.current, { canonicalUrl: checked.canonicalUrl });
  if (existing) {
    showToast(`“${existing.title}” is already in this workspace.`, {
      actionLabel: 'Focus existing',
      onAction: () => focusReference(existing.id),
      persist: true,
    });
    return;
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
  const newItem: ReferenceItem = {
    id: makeId('ref'),
    workspaceId: activeWorkspaceRef.current.id,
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
    article: kind === 'article' ? { publication: checked.platform, excerpt: checked.canonicalUrl } : undefined,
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
  void commitMutation('Save link', [...itemsRef.current, newItem], {
    confirmToast: kind === 'image' ? `Fetching image from ${checked.platform}…` : `Saved link from ${checked.domain}`,
    allowUndoToast: true,
    nextSelection: { selectedIds: [newItem.id], inspectedId },
  }).then((ok) => {
    if (ok && kind === 'image') {
      void fetchPreviewOp(session, newItem, { silentOnFailure: true, recordHistory: false });
    }
  });
}

export function captureNoteOp(
  session: LibrarySession,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
  title: string,
  body: string,
  atWorld?: { x: number; y: number },
): void {
  const { itemsRef, activeWorkspaceRef, inspectedId, commitMutation, nextZIndex } = session;
  const anchor = atWorld ?? engineRef.current?.getViewportCenterWorld() ?? { x: 0, y: 0 };
  const width = 290;
  const height = Math.max(150, Math.min(280, 100 + Math.ceil(body.length / 36) * 20));
  const pos = findOpenPlacement(itemsRef.current, width, height, anchor.x, anchor.y);
  const now = Date.now();
  const ref: ReferenceItem = {
    id: makeId('ref'),
    workspaceId: activeWorkspaceRef.current.id,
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
    provenance: { capturedAt: now, archiveStatus: 'archived-local' },
    createdAt: now,
    updatedAt: now,
  };
  void commitMutation('Save note', [...itemsRef.current, ref], {
    confirmToast: 'Note saved',
    allowUndoToast: true,
    nextSelection: { selectedIds: [ref.id], inspectedId },
  });
}

export function captureTypographyOp(
  session: LibrarySession,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
  family: string,
  glyph: string,
  line: string,
  styleVariant: 'sans' | 'serif' | 'mono',
  atWorld?: { x: number; y: number },
): void {
  const { itemsRef, activeWorkspaceRef, inspectedId, commitMutation, nextZIndex } = session;
  const anchor = atWorld ?? engineRef.current?.getViewportCenterWorld() ?? { x: 0, y: 0 };
  const width = 290;
  const height = 180;
  const pos = findOpenPlacement(itemsRef.current, width, height, anchor.x, anchor.y);
  const now = Date.now();
  const ref: ReferenceItem = {
    id: makeId('ref'),
    workspaceId: activeWorkspaceRef.current.id,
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
    provenance: { capturedAt: now, archiveStatus: 'archived-local' },
    createdAt: now,
    updatedAt: now,
  };
  void commitMutation('Add type specimen', [...itemsRef.current, ref], {
    confirmToast: `Added ${family} specimen`,
    allowUndoToast: true,
    nextSelection: { selectedIds: [ref.id], inspectedId },
  });
}

export async function quickExtractFromSelectionOp(
  session: LibrarySession,
  videoItem: ReferenceItem,
): Promise<void> {
  if (videoItem.video?.syntheticPreset) {
    const sec = videoItem.video.currentPreviewSec ?? 2.6;
    const { extractSyntheticFrameBlob } = await import('../core/extractFrame');
    const blob = await extractSyntheticFrameBlob(
      sec,
      videoItem.video.durationSec,
      960,
      540,
      videoItem.video.syntheticPreset,
    );
    await extractFrameOp(session, videoItem, blob, sec, 960, 540);
  } else {
    session.setInspectedId(videoItem.id);
  }
}

export function dispatchAnticipatedActionOp(
  action: import('../core/anticipate').AnticipatedAction,
  deps: {
    session: LibrarySession;
    creative: {
      submitPrompt: (prompt: string) => Promise<void>;
      acceptDirection: (item: ReferenceItem) => Promise<void>;
      rejectDirection: (item: ReferenceItem) => Promise<void>;
      exportDirectionPng: (item: ReferenceItem) => Promise<void>;
      copyDirectionCss: (item: ReferenceItem) => Promise<void>;
    };
    capture: {
      handleQuickExtractFromSelection: (item: ReferenceItem) => Promise<void>;
      handleFetchPreview: (item: ReferenceItem) => Promise<void>;
    };
  },
): void {
  const { session, creative, capture } = deps;
  const target = action.itemId ? session.itemsRef.current.find((it) => it.id === action.itemId) : undefined;
  switch (action.kind) {
    case 'prompt':
      if (action.prompt) void creative.submitPrompt(action.prompt);
      break;
    case 'group-folder':
      if (action.folderName) void session.groupSelectionIntoFolder(action.folderName);
      break;
    case 'accept-direction':
      if (target) void creative.acceptDirection(target);
      break;
    case 'reject-direction':
      if (target) void creative.rejectDirection(target);
      break;
    case 'export-png':
      if (target) void creative.exportDirectionPng(target);
      break;
    case 'copy-css':
      if (target) void creative.copyDirectionCss(target);
      break;
    case 'extract-frame':
      if (target) void capture.handleQuickExtractFromSelection(target);
      break;
    case 'fetch-preview':
      if (target) void capture.handleFetchPreview(target);
      break;
    case 'open-folder':
      if (action.folderId) void session.enterFolder(action.folderId);
      break;
    case 'inspect':
      if (action.itemId) session.setInspectedId(action.itemId);
      break;
  }
}

export async function extractPaletteCardOp(
  session: LibrarySession,
  sourceItem: ReferenceItem,
  onConnectPair?: (sourceId: string, targetId: string, label: string) => void,
): Promise<void> {
  const { activeFolderIdRef, activeWorkspaceRef, commitMutation, itemsRef, nextZIndex, resolveAssetBlob, showToast } = session;
  let hexes = getItemHexPalette(sourceItem);

  if (hexes.length < 2 && (sourceItem.assetId || sourceItem.posterAssetId || sourceItem.fixtureSrc)) {
    let blob: Blob | null = null;
    if (sourceItem.assetId) blob = await resolveAssetBlob(sourceItem.assetId);
    else if (sourceItem.posterAssetId) blob = await resolveAssetBlob(sourceItem.posterAssetId);
    else if (sourceItem.fixtureSrc) {
      const r = await fetch(sourceItem.fixtureSrc).catch(() => null);
      if (r?.ok) blob = await r.blob();
    }
    if (blob && blob.type.startsWith('image/')) {
      hexes = await extractDominantColorsFromBlob(blob, 5);
    }
  }

  if (hexes.length === 0) {
    showToast('No extractable colors found on this reference.');
    return;
  }

  const ws = activeWorkspaceRef.current;
  const folderId = activeFolderIdRef.current;
  const now = Date.now();
  const width = 272;
  const height = 148;
  const pos = findOpenPlacement(
    itemsRef.current,
    width,
    height,
    sourceItem.x + sourceItem.width + width / 2 + 32,
    sourceItem.y + height / 2,
  );

  const palId = makeId('ref');
  const palCard: ReferenceItem = {
    id: palId,
    workspaceId: ws.id,
    folderId,
    kind: 'typography',
    title: `${sourceItem.title} Palette`,
    subtitle: hexes.slice(0, 5).join(' · '),
    note: hexes.join(' '),
    tags: ['palette', ...sourceItem.tags.filter((t) => t !== 'palette').slice(0, 2)],
    x: pos.x,
    y: pos.y,
    width,
    height,
    naturalWidth: width * 2,
    naturalHeight: height * 2,
    zIndex: nextZIndex(itemsRef.current),
    paletteHexes: hexes.slice(0, 6),
    typography: {
      family: `${sourceItem.title} Palette`,
      specimenGlyph: 'Aa',
      specimenLine: hexes.slice(0, 5).join(' · '),
      weights: hexes.slice(0, 5).join(' · '),
      classification: 'Color swatch',
      styleVariant: 'sans',
      backgroundHex: hexes[0],
      inkHex: hexes[hexes.length - 1],
    },
    provenance: {
      sourceUrl: sourceItem.provenance.sourceUrl,
      domain: sourceItem.provenance.domain,
      capturedAt: now,
      archiveStatus: 'archived-local',
    },
    createdAt: now,
    updatedAt: now,
  };

  const next = itemsRef.current.map((it) =>
    it.id === sourceItem.id ? { ...it, paletteHexes: hexes.slice(0, 6), updatedAt: now } : it,
  );
  next.push(palCard);

  const ok = await commitMutation('Extract palette', next, {
    confirmToast: `Extracted ${hexes.length}-color palette`,
    allowUndoToast: true,
    nextSelection: { selectedIds: [palId], inspectedId: session.inspectedId },
  });
  if (ok && onConnectPair) {
    onConnectPair(sourceItem.id, palId, 'palette');
  }
}

export async function extractVideoShotStripOp(
  session: LibrarySession,
  videoItem: ReferenceItem,
  shotCount = 6,
  onConnectPair?: (sourceId: string, targetId: string, label: string) => void,
): Promise<void> {
  const { activeFolderIdRef, activeWorkspaceRef, commitMutation, itemsRef, nextZIndex, resolveAssetBlob, sessionAssetsRef, showToast } = session;
  if (videoItem.kind !== 'video') return;
  const ws = activeWorkspaceRef.current;
  const folderId = activeFolderIdRef.current;
  const durationSec = videoItem.video?.durationSec || 8;
  const timestamps = computeShotSampleTimestamps(durationSec, shotCount);

  const blobs: Array<{ blob: Blob; timeSec: number; width: number; height: number; rgba?: Uint8ClampedArray }> = [];

  if (videoItem.video?.syntheticPreset) {
    const { extractSyntheticFrameBlob } = await import('../core/extractFrame');
    const { renderSyntheticVideoFrame } = await import('../core/videoSynthesizer');
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 64;
    probeCanvas.height = 36;
    const probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });

    for (const sec of timestamps) {
      const blob = await extractSyntheticFrameBlob(sec, durationSec, 640, 360, videoItem.video.syntheticPreset);
      let rgba: Uint8ClampedArray | undefined;
      if (probeCtx) {
        renderSyntheticVideoFrame(probeCtx, sec, durationSec, 64, 36, videoItem.video.syntheticPreset);
        rgba = probeCtx.getImageData(0, 0, 64, 36).data;
      }
      blobs.push({ blob, timeSec: sec, width: 640, height: 360, rgba });
    }
  } else if (videoItem.assetId) {
    const videoBlob = await resolveAssetBlob(videoItem.assetId);
    if (!videoBlob) {
      showToast('Video source is not available locally.', { tone: 'error' });
      return;
    }
    const url = URL.createObjectURL(videoBlob);
    try {
      const videoEl = document.createElement('video');
      videoEl.muted = true;
      videoEl.playsInline = true;
      videoEl.preload = 'auto';
      videoEl.src = url;
      await new Promise<void>((res, rej) => {
        videoEl.onloadedmetadata = () => res();
        videoEl.onerror = () => rej(new Error('Could not decode video'));
      });
      const vw = videoEl.videoWidth || 640;
      const vh = videoEl.videoHeight || 360;
      const capCanvas = document.createElement('canvas');
      capCanvas.width = vw;
      capCanvas.height = vh;
      const capCtx = capCanvas.getContext('2d');
      const probeCanvas = document.createElement('canvas');
      probeCanvas.width = 64;
      probeCanvas.height = 36;
      const probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });

      for (const sec of timestamps) {
        await new Promise<void>((res) => {
          const onSeeked = () => {
            videoEl.removeEventListener('seeked', onSeeked);
            res();
          };
          videoEl.addEventListener('seeked', onSeeked);
          videoEl.currentTime = Math.min(Math.max(0.05, sec), Math.max(0.1, (videoEl.duration || durationSec) - 0.05));
        });
        if (!capCtx) continue;
        capCtx.drawImage(videoEl, 0, 0, vw, vh);
        const blob = await new Promise<Blob | null>((res) => capCanvas.toBlob((b) => res(b), 'image/jpeg', 0.88));
        if (!blob) continue;
        let rgba: Uint8ClampedArray | undefined;
        if (probeCtx) {
          probeCtx.drawImage(videoEl, 0, 0, 64, 36);
          rgba = probeCtx.getImageData(0, 0, 64, 36).data;
        }
        blobs.push({ blob, timeSec: sec, width: vw, height: vh, rgba });
      }
    } catch {
      showToast('Could not sample frames from this video file.', { tone: 'error' });
      return;
    } finally {
      URL.revokeObjectURL(url);
    }
  } else {
    showToast('No local video stream available for shot extraction.', { tone: 'error' });
    return;
  }

  if (blobs.length === 0) return;

  const diffs: number[] = [];
  for (let i = 1; i < blobs.length; i += 1) {
    const prev = blobs[i - 1].rgba;
    const curr = blobs[i].rgba;
    diffs.push(prev && curr ? computeFrameDifference(prev, curr) : 0.18);
  }
  const pacing = analyzeShotPacing(durationSec, blobs.map((b) => b.timeSec), diffs);

  const display = fitDisplayDimensions(blobs[0].width, blobs[0].height, 210);
  const rawSlots = planShotStripLayout(videoItem, display.width, display.height, blobs.length, 16);
  const stripMinX = Math.min(...rawSlots.map((s) => s.x)) - 28;
  const stripMinY = Math.min(...rawSlots.map((s) => s.y)) - 42;
  const stripMaxX = Math.max(...rawSlots.map((s) => s.x + s.width)) + 28;
  const stripMaxY = Math.max(...rawSlots.map((s) => s.y + s.height)) + 28;
  const otherItems = itemsRef.current.filter((it) => it.id !== videoItem.id && !isSpatialFrame(it));
  const collides = otherItems.some(
    (it) =>
      it.x < stripMaxX &&
      it.x + it.width > stripMinX &&
      it.y < stripMaxY &&
      it.y + it.height > stripMinY,
  );
  const shiftY = collides
    ? Math.max(...itemsRef.current.map((it) => it.y + it.height)) + 88 - rawSlots[0].y
    : 0;
  const slots = shiftY > 0
    ? rawSlots.map((s) => ({ ...s, y: Math.round(s.y + shiftY) }))
    : rawSlots;
  const now = Date.now();
  const savedAssetIds: string[] = [];
  const createdFrames: ReferenceItem[] = [];
  let z = nextZIndex(itemsRef.current);

  for (let i = 0; i < blobs.length; i += 1) {
    const entry = blobs[i];
    const slot = slots[i];
    const assetId = makeId('shot');
    const [fingerprint, hexes] = await Promise.all([
      computeBlobFingerprint(entry.blob),
      extractDominantColorsFromBlob(entry.blob, 4),
    ]);
    sessionAssetsRef.current.set(assetId, entry.blob);
    if (!ws.isDemo) {
      try {
        await relicStorage.saveAsset({
          id: assetId,
          blob: entry.blob,
          mimeType: entry.blob.type || 'image/png',
          byteSize: entry.blob.size,
          contentHash: fingerprint,
          width: entry.width,
          height: entry.height,
          createdAt: now,
        });
      } catch {
        await rollbackAssets(session, savedAssetIds, Boolean(ws.isDemo));
        showToast('Could not archive shot strip locally.', { tone: 'error', persist: true });
        return;
      }
    }
    savedAssetIds.push(assetId);
    const marker = pacing.markers[i];
    createdFrames.push({
      id: makeId('ref'),
      workspaceId: ws.id,
      folderId,
      kind: 'image',
      title: `${marker?.label ?? `Shot ${i + 1}`} · ${formatTimecode(entry.timeSec)}`,
      subtitle: `${videoItem.title} (${pacing.cadence})`,
      note: marker?.isCut ? `Scene cut detected at ${formatTimecode(entry.timeSec)}` : '',
      tags: ['shot', 'frame', pacing.cadence],
      x: slot.x,
      y: slot.y,
      width: slot.width,
      height: slot.height,
      naturalWidth: entry.width,
      naturalHeight: entry.height,
      zIndex: z++,
      assetId,
      paletteHexes: hexes.length > 0 ? hexes : undefined,
      sourceVideoId: videoItem.id,
      sourceTimestampSec: entry.timeSec,
      provenance: {
        author: videoItem.provenance.author,
        sourceUrl: videoItem.provenance.sourceUrl,
        domain: videoItem.provenance.domain,
        capturedAt: now,
        archiveStatus: 'archived-local',
        mimeType: entry.blob.type || 'image/png',
        byteSize: entry.blob.size,
        contentHash: fingerprint,
      },
      createdAt: now,
      updatedAt: now,
    });
  }

  const frameBounds = computeFrameBoundsForItems(createdFrames, 24, 38);
  const minZ = itemsRef.current.reduce((m, it) => Math.min(m, it.zIndex), 0);
  const stripFrame = buildSpatialFrameItem({
    id: makeId('frame'),
    workspaceId: ws.id,
    folderId,
    label: `${videoItem.title} — ${pacing.summary}`,
    ...frameBounds,
    tint: 'slate',
    minZIndex: minZ,
    now,
  });

  const next = itemsRef.current.map((it) =>
    it.id === videoItem.id
      ? {
          ...it,
          video: {
            ...(it.video ?? { durationSec }),
            shotMarkers: pacing.markers,
            avgShotSec: pacing.avgShotSec,
            pacingLabel: pacing.cadence,
          },
          updatedAt: now,
        }
      : it,
  );
  next.push(stripFrame, ...createdFrames);

  const ok = await commitMutation('Extract video shot strip', next, {
    confirmToast: `Extracted ${pacing.summary}`,
    allowUndoToast: true,
    nextSelection: { selectedIds: createdFrames.map((f) => f.id), inspectedId: session.inspectedId },
  });
  if (!ok) {
    await rollbackAssets(session, savedAssetIds, Boolean(ws.isDemo));
    return;
  }
  if (onConnectPair && createdFrames[0]) {
    onConnectPair(videoItem.id, createdFrames[0].id, 'shots');
  }
}

export function createFrameFromSelectionOp(
  session: LibrarySession,
  label?: string,
  tint: SpatialFrameTint = 'neutral',
): void {
  const { activeFolderIdRef, activeWorkspaceRef, commitMutation, itemsRef, selectedIds } = session;
  const sel = new Set(selectedIds);
  const targets = itemsRef.current.filter((it) => sel.has(it.id) && !isSpatialFrame(it));
  if (targets.length === 0) return;

  const bounds = computeFrameBoundsForItems(targets, 36, 42);
  const minZ = itemsRef.current.reduce((m, it) => Math.min(m, it.zIndex), 0);
  const frameCount = itemsRef.current.filter(isSpatialFrame).length;
  const frame = buildSpatialFrameItem({
    id: makeId('frame'),
    workspaceId: activeWorkspaceRef.current.id,
    folderId: activeFolderIdRef.current,
    label: label?.trim() || `Section ${frameCount + 1}`,
    ...bounds,
    tint,
    minZIndex: minZ,
  });

  void commitMutation('Create spatial frame', [...itemsRef.current, frame], {
    confirmToast: `Grouped ${targets.length} items into “${frame.title}”`,
    allowUndoToast: true,
    nextSelection: { selectedIds: [frame.id], inspectedId: null },
  });
}

export function createEmptyFrameAtOp(
  session: LibrarySession,
  worldPos: { x: number; y: number },
  label?: string,
): void {
  const { activeFolderIdRef, activeWorkspaceRef, commitMutation, itemsRef } = session;
  const minZ = itemsRef.current.reduce((m, it) => Math.min(m, it.zIndex), 0);
  const frameCount = itemsRef.current.filter(isSpatialFrame).length;
  const frame = buildSpatialFrameItem({
    id: makeId('frame'),
    workspaceId: activeWorkspaceRef.current.id,
    folderId: activeFolderIdRef.current,
    label: label?.trim() || `Section ${frameCount + 1}`,
    x: worldPos.x - 240,
    y: worldPos.y - 160,
    width: 520,
    height: 360,
    tint: 'neutral',
    minZIndex: minZ,
  });

  void commitMutation('Add spatial frame', [...itemsRef.current, frame], {
    confirmToast: `Added frame “${frame.title}”`,
    allowUndoToast: true,
    nextSelection: { selectedIds: [frame.id], inspectedId: null },
  });
}

export function alignSelectedOp(session: LibrarySession, mode: AlignMode): void {
  const next = alignItems(session.itemsRef.current, session.selectedIds, mode);
  void session.commitMutation(`Align ${mode}`, next, {
    confirmToast: `Aligned ${session.selectedIds.length} items`,
    allowUndoToast: true,
  });
}

export function distributeSelectedOp(session: LibrarySession, axis: DistributeAxis): void {
  if (session.selectedIds.length < 3) {
    session.showToast('Select 3 or more items to distribute evenly.');
    return;
  }
  const next = distributeItems(session.itemsRef.current, session.selectedIds, axis);
  void session.commitMutation(`Distribute ${axis}`, next, {
    confirmToast: `Distributed ${session.selectedIds.length} items ${axis === 'horizontal' ? 'horizontally' : 'vertically'}`,
    allowUndoToast: true,
  });
}

export function tidySelectedGridOp(session: LibrarySession): void {
  const next = tidyItemsGrid(session.itemsRef.current, session.selectedIds, 24);
  void session.commitMutation('Tidy grid', next, {
    confirmToast: `Tidied ${session.selectedIds.length} items into grid`,
    allowUndoToast: true,
  });
}

export function findSimilarFocusOp(
  session: LibrarySession,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
  targetId: string,
  connections: readonly import('../types/relic').CanvasConnection[],
): void {
  const matches = findSimilarItems(targetId, session.itemsRef.current, connections, 5);
  if (matches.length === 0) {
    session.showToast('No close visual or palette matches on this board yet.');
    return;
  }
  const matchedIds = [targetId, ...matches.map((m) => m.item.id)];
  session.setSelectedIds(matchedIds);
  const matchedItems = session.itemsRef.current.filter((it) => matchedIds.includes(it.id));
  engineRef.current?.fitItems(matchedItems, 0, true);
  const topReason = matches[0].reasons[0] || 'matching traits';
  session.showToast(`Found ${matches.length} similar references (${topReason})`);
}

export type StudioAction =
  | { kind: 'extract-palette'; item: ReferenceItem; onConnect?: (a: string, b: string, label: string) => void }
  | { kind: 'extract-shot-strip'; item: ReferenceItem; count?: number; onConnect?: (a: string, b: string, label: string) => void }
  | { kind: 'frame-selection'; label?: string }
  | { kind: 'add-frame-at'; worldPos: { x: number; y: number } }
  | { kind: 'align'; mode: AlignMode }
  | { kind: 'distribute'; axis: DistributeAxis }
  | { kind: 'tidy-grid' }
  | { kind: 'find-similar'; itemId: string; connections: readonly import('../types/relic').CanvasConnection[] };

export async function dispatchStudioActionOp(
  session: LibrarySession,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
  action: StudioAction,
): Promise<void> {
  if (action.kind === 'extract-palette') await extractPaletteCardOp(session, action.item, action.onConnect);
  else if (action.kind === 'extract-shot-strip') await extractVideoShotStripOp(session, action.item, action.count ?? 6, action.onConnect);
  else if (action.kind === 'frame-selection') createFrameFromSelectionOp(session, action.label);
  else if (action.kind === 'add-frame-at') createEmptyFrameAtOp(session, action.worldPos);
  else if (action.kind === 'align') alignSelectedOp(session, action.mode);
  else if (action.kind === 'distribute') distributeSelectedOp(session, action.axis);
  else if (action.kind === 'tidy-grid') tidySelectedGridOp(session);
  else if (action.kind === 'find-similar') findSimilarFocusOp(session, engineRef, action.itemId, action.connections);
}




