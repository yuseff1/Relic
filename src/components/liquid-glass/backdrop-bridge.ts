/**
 * Zero-dependency backdrop canvas bridge between CanvasEngine and GlassLayer.
 * Keeping this in its own tiny module allows CanvasEngine to register the live
 * canvas backdrop without pulling the WebGL Liquid Glass engine into the initial
 * boot chunk (INV-024).
 */
export type BackdropRect = { x0: number; y0: number; x1: number; y1: number };

export const liveBackdropState = {
  canvas: null as HTMLCanvasElement | null,
  rect: { left: 0, top: 0, width: 0, height: 0 },
  version: 0,
  syncFlushes: 0,
  listeners: new Set<(rects?: readonly BackdropRect[]) => void>(),
  flush: null as (() => void) | null,
};

export function registerGlassBackdropCanvas(canvas: HTMLCanvasElement | null) {
  liveBackdropState.canvas = canvas;
  if (canvas) {
    const r = canvas.getBoundingClientRect();
    liveBackdropState.rect = { left: r.left, top: r.top, width: r.width, height: r.height };
  } else {
    liveBackdropState.rect = { left: 0, top: 0, width: 0, height: 0 };
  }
}

export function registerGlassBackdropFlush(fn: (() => void) | null) {
  liveBackdropState.flush = fn;
}

export function notifyGlassBackdropChanged(occupiedRects?: readonly BackdropRect[]) {
  const canvas = liveBackdropState.canvas;
  if (!canvas) return;
  liveBackdropState.version += 1;
  if (canvas.clientWidth > 0 && canvas.clientHeight > 0) {
    liveBackdropState.rect.left = 0;
    liveBackdropState.rect.top = 0;
    liveBackdropState.rect.width = canvas.clientWidth;
    liveBackdropState.rect.height = canvas.clientHeight;
  }
  for (const notify of liveBackdropState.listeners) notify(occupiedRects);
  if (liveBackdropState.flush) {
    liveBackdropState.flush();
  }
}
