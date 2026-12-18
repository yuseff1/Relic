/**
 * Lightweight in-memory cache of live 3D CAD studio render snapshots.
 * Populated automatically by CadViewportController after rendering a model so
 * CanvasEngine always renders a crisp 3D studio preview when zoomed out or loading
 * (never a generic fallback box).
 */

const posterImages = new Map<string, HTMLImageElement>();
const listeners = new Set<() => void>();

export function setCadPosterDataUrl(itemId: string, dataUrl: string): void {
  if (typeof Image === 'undefined' || !dataUrl) return;
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    posterImages.set(itemId, img);
    for (const fn of listeners) fn();
  };
  img.src = dataUrl;
}

export function getCadPosterImage(itemId: string): HTMLImageElement | null {
  const img = posterImages.get(itemId);
  return img && img.complete && img.naturalWidth > 0 ? img : null;
}

export function subscribeCadPosters(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
