export function measureImageFile(file: Blob): Promise<{ width: number; height: number }> {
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

export async function measureVideoFile(file: Blob) {
  return (await import('./videoFile')).measureVideoFile(file);
}

export function fitDisplayDimensions(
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
