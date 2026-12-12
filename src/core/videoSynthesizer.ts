/**
 * Renders deterministic high-craft architectural light & kinetic typography frames
 * for the Demo Studio video fixture, plus exact frame extraction from real HTML5 videos.
 */

export function renderSyntheticVideoFrame(
  ctx: CanvasRenderingContext2D,
  timeSec: number,
  durationSec: number,
  width: number,
  height: number,
  preset: 'bauhaus-light' | 'kinetic-grid' = 'bauhaus-light',
): void {
  const t = ((timeSec % durationSec) + durationSec) % durationSec;
  const p = t / durationSec; // 0..1

  ctx.save();
  ctx.fillStyle = '#0D0E10';
  ctx.fillRect(0, 0, width, height);

  if (preset === 'bauhaus-light') {
    // Architectural travertine/concrete architectural light sweep study
    const beamX = width * (0.14 + 0.72 * (0.5 - 0.5 * Math.cos(p * Math.PI * 2)));
    const slant = width * 0.22;

    // Concrete architectural grid ribs
    ctx.strokeStyle = 'rgba(243, 243, 239, 0.06)';
    ctx.lineWidth = Math.max(1, width / 420);
    const cols = 6;
    for (let i = 1; i < cols; i++) {
      const gx = (width / cols) * i;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, height);
      ctx.stroke();
    }

    // Sweeping warm daylight shaft across architectural volume
    const grad = ctx.createLinearGradient(beamX - slant, 0, beamX + slant, height);
    grad.addColorStop(0, 'rgba(244, 198, 118, 0.04)');
    grad.addColorStop(0.45, 'rgba(244, 198, 118, 0.34)');
    grad.addColorStop(0.55, 'rgba(255, 244, 224, 0.44)');
    grad.addColorStop(1, 'rgba(244, 198, 118, 0.02)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(beamX - width * 0.14, 0);
    ctx.lineTo(beamX + width * 0.09, 0);
    ctx.lineTo(beamX + slant + width * 0.12, height);
    ctx.lineTo(beamX + slant - width * 0.16, height);
    ctx.closePath();
    ctx.fill();

    // Sculptural monolith blocks casting soft shifting shadows
    const shift = Math.sin(p * Math.PI * 2) * width * 0.035;
    ctx.fillStyle = '#181A1E';
    ctx.fillRect(width * 0.12, height * 0.26, width * 0.28, height * 0.52);
    ctx.fillStyle = '#23262C';
    ctx.fillRect(width * 0.12, height * 0.26, width * 0.012, height * 0.52);

    // Moving sculptural aperture circle
    const cx = width * (0.64 + Math.cos(p * Math.PI * 2) * 0.07);
    const cy = height * (0.48 + Math.sin(p * Math.PI * 2) * 0.06);
    const r = Math.min(width, height) * 0.21;

    ctx.fillStyle = '#C93C20';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Crisp intersecting architectural dark plane
    ctx.fillStyle = '#101112';
    ctx.fillRect(cx - r * 0.15 + shift, cy - r * 1.15, r * 0.38, r * 2.3);

    // Subtle film-study typography marker inside the frame
    ctx.fillStyle = 'rgba(243, 243, 239, 0.88)';
    const titleSize = Math.max(11, Math.round(width * 0.044));
    ctx.font = `500 ${titleSize}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    ctx.fillText('LIGHT STUDY 04', width * 0.07, height * 0.15);

    ctx.fillStyle = 'rgba(243, 243, 239, 0.5)';
    const subSize = Math.max(9, Math.round(width * 0.022));
    ctx.font = `400 ${subSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const frameNo = String(Math.floor(t * 24) + 1).padStart(3, '0');
    ctx.fillText(`24 FPS  ·  FRAME ${frameNo}`, width * 0.07, height * 0.89);
  }

  ctx.restore();
}

export async function extractSyntheticFrameBlob(
  timeSec: number,
  durationSec: number,
  width = 960,
  height = 540,
  preset: 'bauhaus-light' | 'kinetic-grid' = 'bauhaus-light',
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize frame canvas.');
  renderSyntheticVideoFrame(ctx, timeSec, durationSec, width, height, preset);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not encode extracted frame.'));
      },
      'image/png',
      0.95,
    );
  });
}

export async function extractVideoElementFrameBlob(
  video: HTMLVideoElement,
): Promise<{ blob: Blob; width: number; height: number }> {
  const width = video.videoWidth || 960;
  const height = video.videoHeight || 540;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize video frame canvas.');
  ctx.drawImage(video, 0, 0, width, height);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Could not extract frame from this video.'));
      },
      'image/png',
      0.95,
    );
  });
  return { blob, width, height };
}
