import { useCallback } from 'react';
import type { AssetRecord, ReferenceItem, ReferenceKind } from '../types/relic';
import { findOpenPlacement } from '../core/camera';
import {
  computeBlobFingerprint,
  findDuplicateReference,
  formatTimecode,
  validateCaptureUrl,
} from '../core/capture';
import { relicStorage } from '../core/storage';
import { extractSyntheticFrameBlob } from '../core/videoSynthesizer';
import type { CanvasEngine } from '../canvas/CanvasEngine';
import { makeId, type LibrarySession } from './useLibrarySession';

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

    const cleanup = () => URL.revokeObjectURL(url);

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

export function useCaptureActions(
  session: LibrarySession,
  engineRef: React.MutableRefObject<CanvasEngine | null>,
) {
  const {
    itemsRef,
    activeWorkspaceRef,
    sessionAssetsRef,
    inspectedId,
    setInspectedId,
    commitMutation,
    focusReference,
    nextZIndex,
    showToast,
  } = session;

  /**
   * INV-006: Explicit opt-in preview fetch invoked ONLY from InspectorSheet ("Fetch preview").
   * Never triggered automatically on URL paste or submit. Recorded cleanly in Undo history.
   */
  const handleFetchPreview = useCallback(
    async (item: ReferenceItem): Promise<void> => {
      const canonicalUrl = item.provenance.sourceUrl;
      if (!canonicalUrl) return;
      const domain = item.provenance.domain || 'source';
      const workspaceId = item.workspaceId;

      try {
        const res = await fetch('/api/capture-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: canonicalUrl }),
        });

        if (!res.ok) {
          showToast(`Could not fetch preview from ${domain}.`, { tone: 'error' });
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
            showToast(`No preview image returned from ${domain}.`);
            return;
          }

          const [dims, fingerprint] = await Promise.all([
            measureImageFile(blob),
            computeBlobFingerprint(blob),
          ]);

          const ws = activeWorkspaceRef.current;
          if (ws.id !== workspaceId) return;
          const current = itemsRef.current.find((it) => it.id === item.id);
          if (!current) return;

          const assetId = makeId('asset');
          const mimeType =
            blob.type || res.headers.get('content-type')?.split(';')[0] || 'image/png';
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
              showToast('Could not save preview locally. Storage quota may be full.', {
                tone: 'error',
                persist: true,
              });
              return;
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

          const nextX = Math.round(current.x + (current.width - display.width) / 2);
          const nextY = Math.round(current.y + (current.height - display.height) / 2);

          const updatedList = itemsRef.current.map((it): ReferenceItem => {
            if (it.id !== item.id) return it;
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
                      publication:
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
                archiveStatus: 'archived-local',
                mimeType,
                byteSize: blob.size,
                contentHash: fingerprint,
              },
              updatedAt: now,
            };
          });

          await commitMutation('Fetch preview', updatedList, {
            recordHistory: true,
            confirmToast: `Archived preview from ${domain}`,
            allowUndoToast: true,
          });
          return;
        }

        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('application/json')) {
          const meta = (await res.json()) as {
            title?: string;
            description?: string;
          };
          if (activeWorkspaceRef.current.id !== workspaceId) return;
          if (!meta.title && !meta.description) {
            showToast(`No preview image found on ${domain}.`);
            return;
          }
          const updatedList = itemsRef.current.map((it): ReferenceItem => {
            if (it.id !== item.id) return it;
            return {
              ...it,
              title: meta.title || it.title,
              article:
                it.kind === 'article'
                  ? {
                      publication:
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
            recordHistory: true,
            confirmToast: `Updated details from ${domain}`,
            allowUndoToast: true,
          });
        }
      } catch {
        showToast(`Could not reach ${domain} while offline or blocked.`, { tone: 'error' });
      }
    },
    [activeWorkspaceRef, commitMutation, itemsRef, sessionAssetsRef, showToast],
  );

  /**
   * INV-006: Zero automatic outbound network calls on URL paste/submit.
   * Saves an honest canonical-link card immediately in IndexedDB.
   */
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
      void commitMutation('Save link', next, {
        confirmToast: `Saved link from ${checked.domain}`,
        allowUndoToast: true,
        nextSelection: { selectedIds: [newItem.id], inspectedId },
      });
      return { ok: true };
    },
    [
      activeWorkspaceRef,
      commitMutation,
      engineRef,
      focusReference,
      inspectedId,
      itemsRef,
      nextZIndex,
      showToast,
    ],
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
                .catch(() => {
                  posterAssetId = undefined;
                });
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

      const msg =
        addedIds.length === 1 ? 'Saved locally' : `Saved ${addedIds.length} references locally`;
      await commitMutation('Import media', working, {
        confirmToast: skippedDuplicates > 0 ? `${msg} (${skippedDuplicates} duplicate skipped)` : msg,
        allowUndoToast: true,
        nextSelection: { selectedIds: addedIds, inspectedId },
      });
    },
    [
      activeWorkspaceRef,
      commitMutation,
      engineRef,
      inspectedId,
      itemsRef,
      nextZIndex,
      sessionAssetsRef,
      showToast,
    ],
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
      void commitMutation('Save note', [...itemsRef.current, ref], {
        confirmToast: 'Note saved',
        allowUndoToast: true,
        nextSelection: { selectedIds: [ref.id], inspectedId },
      });
    },
    [activeWorkspaceRef, commitMutation, engineRef, inspectedId, itemsRef, nextZIndex],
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
      void commitMutation('Add type specimen', [...itemsRef.current, ref], {
        confirmToast: 'Type specimen added',
        allowUndoToast: true,
        nextSelection: { selectedIds: [ref.id], inspectedId },
      });
    },
    [activeWorkspaceRef, commitMutation, engineRef, inspectedId, itemsRef, nextZIndex],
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
      await commitMutation('Extract frame', next, {
        confirmToast: `Extracted frame at ${formatTimecode(timeSec)}`,
        allowUndoToast: true,
        nextSelection: inspectingParent
          ? undefined
          : { selectedIds: [frameItem.id], inspectedId },
      });
    },
    [
      activeWorkspaceRef,
      commitMutation,
      inspectedId,
      itemsRef,
      nextZIndex,
      sessionAssetsRef,
      showToast,
    ],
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
    [handleExtractFrame, setInspectedId],
  );

  return {
    handleCaptureUrl,
    handleFetchPreview,
    handleCaptureFiles,
    handleCaptureNote,
    handleCaptureTypography,
    handleExtractFrame,
    handleQuickExtractFromSelection,
  };
}
