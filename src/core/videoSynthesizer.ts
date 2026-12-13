/** Deterministic architectural light frames for Demo Studio video fixture + HTML5 video frame extraction. */

export function renderSyntheticVideoFrame(
  ctx: CanvasRenderingContext2D, timeSec: number, durationSec: number, width: number, height: number,
  preset: 'bauhaus-light' | 'kinetic-grid' = 'bauhaus-light',
): void {
  const t = ((timeSec % durationSec) + durationSec) % durationSec;
  const p = t / durationSec;
  ctx.save();
  ctx.fillStyle = '#0D0E10';
  ctx.fillRect(0, 0, width, height);

  if (preset === 'bauhaus-light') {
    const beamX = width * (0.14 + 0.72 * (0.5 - 0.5 * Math.cos(p * Math.PI * 2)));
    const slant = width * 0.22;
    ctx.strokeStyle = 'rgba(243, 243, 239, 0.06)';
    ctx.lineWidth = Math.max(1, width / 420);
    for (let i = 1; i < 6; i++) { const gx = (width / 6) * i; ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, height); ctx.stroke(); }

    const grad = ctx.createLinearGradient(beamX - slant, 0, beamX + slant, height);
    grad.addColorStop(0, 'rgba(244, 198, 118, 0.04)');
    grad.addColorStop(0.45, 'rgba(244, 198, 118, 0.34)');
    grad.addColorStop(0.55, 'rgba(255, 244, 224, 0.44)');
    grad.addColorStop(1, 'rgba(244, 198, 118, 0.02)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(beamX - width * 0.14, 0); ctx.lineTo(beamX + width * 0.09, 0);
    ctx.lineTo(beamX + slant + width * 0.12, height); ctx.lineTo(beamX + slant - width * 0.16, height);
    ctx.closePath(); ctx.fill();

    const shift = Math.sin(p * Math.PI * 2) * width * 0.035;
    ctx.fillStyle = '#181A1E'; ctx.fillRect(width * 0.12, height * 0.26, width * 0.28, height * 0.52);
    ctx.fillStyle = '#23262C'; ctx.fillRect(width * 0.12, height * 0.26, width * 0.012, height * 0.52);

    const cx = width * (0.64 + Math.cos(p * Math.PI * 2) * 0.07), cy = height * (0.48 + Math.sin(p * Math.PI * 2) * 0.06), r = Math.min(width, height) * 0.21;
    ctx.fillStyle = '#C93C20'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#101112'; ctx.fillRect(cx - r * 0.15 + shift, cy - r * 1.15, r * 0.38, r * 2.3);

    ctx.fillStyle = 'rgba(243, 243, 239, 0.88)';
    ctx.font = `500 ${Math.max(11, Math.round(width * 0.044))}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    ctx.fillText('LIGHT STUDY 04', width * 0.07, height * 0.15);
    ctx.fillStyle = 'rgba(243, 243, 239, 0.5)';
    ctx.font = `400 ${Math.max(9, Math.round(width * 0.022))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillText(`24 FPS  ·  FRAME ${String(Math.floor(t * 24) + 1).padStart(3, '0')}`, width * 0.07, height * 0.89);
  }
  ctx.restore();
}

const canvasToPng = (canvas: HTMLCanvasElement, errMsg: string): Promise<Blob> =>
  new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error(errMsg))), 'image/png', 0.95));

export async function extractSyntheticFrameBlob(timeSec: number, durationSec: number, width = 960, height = 540, preset: 'bauhaus-light' | 'kinetic-grid' = 'bauhaus-light'): Promise<Blob> {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize frame canvas.');
  renderSyntheticVideoFrame(ctx, timeSec, durationSec, width, height, preset);
  return canvasToPng(canvas, 'Could not encode extracted frame.');
}

export async function extractVideoElementFrameBlob(video: HTMLVideoElement): Promise<{ blob: Blob; width: number; height: number }> {
  const width = video.videoWidth || 960, height = video.videoHeight || 540;
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize video frame canvas.');
  ctx.drawImage(video, 0, 0, width, height);
  return { blob: await canvasToPng(canvas, 'Could not extract frame from this video.'), width, height };
}
