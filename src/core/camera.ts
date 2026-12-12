import type { CameraState, ReferenceItem, WorldRect } from '../types/relic';

export const MIN_ZOOM = 0.04;
export const MAX_ZOOM = 12;
export const DEFAULT_CAMERA: CameraState = { x: 0, y: 0, z: 0.9 };

export function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
}

export function worldToScreen(
  wx: number,
  wy: number,
  cam: CameraState,
  vw: number,
  vh: number,
): [number, number] {
  return [(wx - cam.x) * cam.z + vw / 2, (wy - cam.y) * cam.z + vh / 2];
}

export function screenToWorld(
  sx: number,
  sy: number,
  cam: CameraState,
  vw: number,
  vh: number,
): [number, number] {
  return [(sx - vw / 2) / cam.z + cam.x, (sy - vh / 2) / cam.z + cam.y];
}

/**
 * Anchors the world coordinate directly underneath (px, py) while scaling zoom by `factor`.
 */
export function zoomAtPoint(
  cam: CameraState,
  px: number,
  py: number,
  vw: number,
  vh: number,
  factor: number,
): CameraState {
  const nextZ = clampZoom(cam.z * factor);
  const [anchorX, anchorY] = screenToWorld(px, py, cam, vw, vh);
  return {
    x: anchorX - (px - vw / 2) / nextZ,
    y: anchorY - (py - vh / 2) / nextZ,
    z: nextZ,
  };
}

export function computeBounds(items: readonly Pick<ReferenceItem, 'x' | 'y' | 'width' | 'height'>[]): WorldRect | null {
  if (items.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.x < minX) minX = it.x;
    if (it.y < minY) minY = it.y;
    if (it.x + it.width > maxX) maxX = it.x + it.width;
    if (it.y + it.height > maxY) maxY = it.y + it.height;
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

/**
 * Computes a framing camera target that fits the given references with breathing room
 * for corner controls and the bottom prompt bar.
 */
export function computeFitCamera(
  items: readonly Pick<ReferenceItem, 'x' | 'y' | 'width' | 'height'>[],
  vw: number,
  vh: number,
  inspectorWidth = 0,
): CameraState {
  const rect = computeBounds(items);
  if (!rect || vw <= 0 || vh <= 0) {
    return { ...DEFAULT_CAMERA };
  }
  const usableW = Math.max(180, vw - inspectorWidth - 144);
  const usableH = Math.max(180, vh - 196);
  const rawZ = Math.min(usableW / rect.width, usableH / rect.height);
  const z = clampZoom(Math.min(1.5, rawZ));
  const centerX = rect.x + rect.width / 2 + (inspectorWidth > 0 ? inspectorWidth / 2 / z : 0);
  const centerY = rect.y + rect.height / 2 + 12 / z;
  return { x: centerX, y: centerY, z };
}

/**
 * Smooth exponential camera step with logarithmic zoom interpolation (inspired by stackedlol/canvas).
 * Returns true if the camera is still in motion.
 */
export function stepCamera(
  cam: CameraState,
  aim: CameraState,
  dt: number,
  reducedMotion: boolean,
): boolean {
  if (reducedMotion) {
    cam.x = aim.x;
    cam.y = aim.y;
    cam.z = aim.z;
    return false;
  }
  const k = 1 - Math.exp(-dt * 9);
  cam.x += (aim.x - cam.x) * k;
  cam.y += (aim.y - cam.y) * k;
  cam.z = Math.exp(Math.log(cam.z) + (Math.log(aim.z) - Math.log(cam.z)) * k);

  const zDone = Math.abs(aim.z - cam.z) / Math.max(0.0001, aim.z) < 0.001;
  const posDone = Math.hypot(aim.x - cam.x, aim.y - cam.y) * cam.z < 0.35;
  if (zDone && posDone) {
    cam.x = aim.x;
    cam.y = aim.y;
    cam.z = aim.z;
    return false;
  }
  return true;
}

/**
 * Finds the nearest non-overlapping world coordinate around (anchorX, anchorY)
 * using an expanding golden-angle spiral so rapid saves never pile invisibly on top of each other.
 */
export function findOpenPlacement(
  existing: readonly Pick<ReferenceItem, 'x' | 'y' | 'width' | 'height'>[],
  width: number,
  height: number,
  anchorX: number,
  anchorY: number,
  gap = 28,
): { x: number; y: number } {
  const overlaps = (x: number, y: number): boolean => {
    for (let i = 0; i < existing.length; i++) {
      const o = existing[i];
      if (
        x < o.x + o.width + gap &&
        x + width + gap > o.x &&
        y < o.y + o.height + gap &&
        y + height + gap > o.y
      ) {
        return true;
      }
    }
    return false;
  };

  const startX = Math.round(anchorX - width / 2);
  const startY = Math.round(anchorY - height / 2);
  if (!overlaps(startX, startY)) {
    return { x: startX, y: startY };
  }

  const stepR = Math.max(48, Math.min(width, height) * 0.28);
  for (let i = 1; i <= 260; i++) {
    const angle = i * 2.399963229728653; // golden angle
    const radius = stepR * Math.sqrt(i);
    const cx = Math.round(anchorX + Math.cos(angle) * radius * 1.2 - width / 2);
    const cy = Math.round(anchorY + Math.sin(angle) * radius * 0.85 - height / 2);
    if (!overlaps(cx, cy)) {
      return { x: cx, y: cy };
    }
  }

  return { x: startX + 36, y: startY + 36 };
}
