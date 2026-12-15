const { contextBridge, ipcRenderer, sharedTexture } = require('electron');
contextBridge.exposeInMainWorld('setSurfaces', active => ipcRenderer.invoke('surfaces', active));
sharedTexture?.setSharedTextureReceiver(async ({ importedSharedTexture }, slot) => {
  let frame;
  try {
    const canvas = document.querySelector('#slot' + slot);
    if (!canvas) return;
    frame = importedSharedTexture.getVideoFrame();
    canvas.getContext('2d').drawImage(frame, 0, 0, 400, 300);
    canvas.dataset.frames = String(Number(canvas.dataset.frames || 0) + 1);
  } finally {
    frame?.close();
    importedSharedTexture.release();
  }
});
