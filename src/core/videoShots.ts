import type { VideoShotMarker } from '../types/relic';

export interface VideoPacingAnalysis {
  shotCount: number;
  avgShotSec: number;
  cadence: 'contemplative' | 'measured' | 'kinetic';
  markers: VideoShotMarker[];
  summary: string;
}

/**
 * Computes evenly distributed interior sample timestamps for a video clip,
 * avoiding black fade frames at 0.00s and the final frame.
 */
export function computeShotSampleTimestamps(durationSec: number, count = 6): number[] {
  const safeDuration = Math.max(0.5, Number.isFinite(durationSec) ? durationSec : 8);
  const safeCount = Math.max(2, Math.min(12, Math.round(count)));
  const start = safeDuration * 0.06;
  const end = safeDuration * 0.94;
  if (safeCount === 1) return [Number(((start + end) / 2).toFixed(2))];
  const step = (end - start) / (safeCount - 1);
  const out: number[] = [];
  for (let i = 0; i < safeCount; i += 1) {
    out.push(Number((start + step * i).toFixed(2)));
  }
  return out;
}

/**
 * Computes normalized mean absolute difference (0..1) between two equal-sized RGBA buffers.
 * Used locally to detect scene cuts and measure visual pacing between sampled shots.
 */
export function computeFrameDifference(
  a: Uint8ClampedArray | Uint8Array,
  b: Uint8ClampedArray | Uint8Array,
): number {
  const len = Math.min(a.length, b.length);
  if (len < 4) return 0;
  let sum = 0;
  let samples = 0;
  for (let i = 0; i < len; i += 16) {
    const dr = Math.abs(a[i] - b[i]);
    const dg = Math.abs(a[i + 1] - b[i + 1]);
    const db = Math.abs(a[i + 2] - b[i + 2]);
    sum += (dr + dg + db) / (3 * 255);
    samples += 1;
  }
  return samples > 0 ? Number((sum / samples).toFixed(3)) : 0;
}

/**
 * Analyzes sampled shot timestamps and inter-frame motion/cut deltas into
 * a human- and agent-readable pacing breakdown.
 */
export function analyzeShotPacing(
  durationSec: number,
  timestamps: readonly number[],
  diffs: readonly number[] = [],
  labels?: readonly string[],
): VideoPacingAnalysis {
  const safeDuration = Math.max(0.5, durationSec);
  const count = Math.max(1, timestamps.length);
  const cutThreshold = 0.14;
  let cutTransitions = 1;
  const markers: VideoShotMarker[] = timestamps.map((t, i) => {
    const delta = i === 0 ? 0 : diffs[i - 1] ?? 0.18;
    const isCut = i === 0 || delta >= cutThreshold;
    if (i > 0 && isCut) cutTransitions += 1;
    return {
      timeSec: Number(t.toFixed(2)),
      label: labels?.[i] || `Shot ${String(i + 1).padStart(2, '0')}`,
      changeScore: Number(delta.toFixed(3)),
      isCut,
    };
  });

  const effectiveShots = Math.max(1, cutTransitions);
  const avgShotSec = Number((safeDuration / effectiveShots).toFixed(2));
  const cadence: VideoPacingAnalysis['cadence'] =
    avgShotSec >= 4.0 ? 'contemplative' : avgShotSec >= 1.8 ? 'measured' : 'kinetic';

  const summary = `${count} keyframes · ${effectiveShots} cuts · ${avgShotSec}s ASL (${cadence})`;
  return {
    shotCount: count,
    avgShotSec,
    cadence,
    markers,
    summary,
  };
}

/**
 * Computes clean horizontal storyboard coordinates below a source video card.
 */
export function planShotStripLayout(
  videoRect: { x: number; y: number; width: number; height: number },
  frameWidth: number,
  frameHeight: number,
  count: number,
  gap = 18,
): Array<{ x: number; y: number; width: number; height: number }> {
  const totalW = count * frameWidth + Math.max(0, count - 1) * gap;
  const startX = Math.round(videoRect.x + videoRect.width / 2 - totalW / 2);
  const y = Math.round(videoRect.y + videoRect.height + 52);
  const slots: Array<{ x: number; y: number; width: number; height: number }> = [];
  for (let i = 0; i < count; i += 1) {
    slots.push({
      x: Math.round(startX + i * (frameWidth + gap)),
      y,
      width: frameWidth,
      height: frameHeight,
    });
  }
  return slots;
}
