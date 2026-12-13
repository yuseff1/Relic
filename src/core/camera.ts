import type { CameraState, ReferenceItem, WorldRect } from '../types/relic';

export const MIN_ZOOM = 0.04;
export const MAX_ZOOM = 12;
export const DEFAULT_CAMERA: CameraState = { x: 0, y: 0, z: 0.9 };

export const clampZoom = (z: number): number => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
export const worldToScreen = (wx: number, wy: number, cam: CameraState, vw: number, vh: number): [number, number] => [(wx - cam.x) * cam.z + vw / 2, (wy - cam.y) * cam.z + vh / 2];
export const screenToWorld = (sx: number, sy: number, cam: CameraState, vw: number, vh: number): [number, number] => [(sx - vw / 2) / cam.z + cam.x, (sy - vh / 2) / cam.z + cam.y];

export function zoomAtPoint(cam: CameraState, px: number, py: number, vw: number, vh: number, factor: number): CameraState {
  const nextZ = clampZoom(cam.z * factor);
  const [ax, ay] = screenToWorld(px, py, cam, vw, vh);
  return { x: ax - (px - vw / 2) / nextZ, y: ay - (py - vh / 2) / nextZ, z: nextZ };
}

export function computeBounds(items: readonly Pick<ReferenceItem, 'x' | 'y' | 'width' | 'height'>[]): WorldRect | null {
  if (!items.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const it of items) {
    if (it.x < minX) minX = it.x; if (it.y < minY) minY = it.y;
    if (it.x + it.width > maxX) maxX = it.x + it.width;
    if (it.y + it.height > maxY) maxY = it.y + it.height;
  }
  return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
}

export function computeFitCamera(items: readonly Pick<ReferenceItem, 'x' | 'y' | 'width' | 'height'>[], vw: number, vh: number, inspectorWidth = 0): CameraState {
  const rect = computeBounds(items);
  if (!rect || vw <= 0 || vh <= 0) return { ...DEFAULT_CAMERA };
  const compact = vw < 768 || vh < 560;
  const topSafe = compact ? 68 : 88, bottomSafe = compact ? 184 : 204, sideSafe = compact ? 36 : 72;
  const usableW = Math.max(140, vw - inspectorWidth - sideSafe * 2);
  const usableH = Math.max(140, vh - topSafe - bottomSafe);
  const z = clampZoom(Math.min(1.5, Math.min(usableW / rect.width, usableH / rect.height)));
  return {
    x: rect.x + rect.width / 2 + (inspectorWidth > 0 ? inspectorWidth / 2 / z : 0),
    y: rect.y + rect.height / 2 + (bottomSafe - topSafe) / 2 / z,
    z,
  };
}

export function stepCamera(cam: CameraState, aim: CameraState, dt: number, reducedMotion: boolean): boolean {
  if (reducedMotion) { cam.x = aim.x; cam.y = aim.y; cam.z = aim.z; return false; }
  const k = 1 - Math.exp(-dt * 9);
  cam.x += (aim.x - cam.x) * k;
  cam.y += (aim.y - cam.y) * k;
  cam.z = Math.exp(Math.log(cam.z) + (Math.log(aim.z) - Math.log(cam.z)) * k);
  if (Math.abs(aim.z - cam.z) / Math.max(0.0001, aim.z) < 0.001 && Math.hypot(aim.x - cam.x, aim.y - cam.y) * cam.z < 0.35) {
    cam.x = aim.x; cam.y = aim.y; cam.z = aim.z; return false;
  }
  return true;
}

export function findOpenPlacement(
  existing: readonly Pick<ReferenceItem, 'x' | 'y' | 'width' | 'height'>[],
  width: number, height: number, anchorX: number, anchorY: number, gap = 28,
): { x: number; y: number } {
  const overlaps = (x: number, y: number) => existing.some((o) => x < o.x + o.width + gap && x + width + gap > o.x && y < o.y + o.height + gap && y + height + gap > o.y);
  const sx = Math.round(anchorX - width / 2), sy = Math.round(anchorY - height / 2);
  if (!overlaps(sx, sy)) return { x: sx, y: sy };
  const stepR = Math.max(48, Math.min(width, height) * 0.28);
  for (let i = 1; i <= 260; i++) {
    const a = i * 2.399963229728653, r = stepR * Math.sqrt(i);
    const cx = Math.round(anchorX + Math.cos(a) * r * 1.2 - width / 2);
    const cy = Math.round(anchorY + Math.sin(a) * r * 0.85 - height / 2);
    if (!overlaps(cx, cy)) return { x: cx, y: cy };
  }
  return { x: sx + 36, y: sy + 36 };
}
