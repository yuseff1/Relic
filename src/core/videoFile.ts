export function measureVideoFile(
  file: Blob,
): Promise<{ width: number; height: number; durationSec: number; posterBlob?: Blob }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const timeout = setTimeout(() => {
      cleanup();
      resolve({ width: 960, height: 540, durationSec: 0 });
    }, 12000);
    const cleanup = () => {
      clearTimeout(timeout);
      URL.revokeObjectURL(url);
    };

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
