import { renderSyntheticVideoFrame } from './videoSynthesizer';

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
