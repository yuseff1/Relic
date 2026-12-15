// Standalone synthetic benchmark only. No user workspace, remote content or application IPC.
const { app, BrowserWindow, WebContentsView, ipcMain, sharedTexture } = require('electron');
const { join } = require('node:path');
const osr = process.argv.includes('--osr');
const children = [];
function clear(win) {
  for (const child of children.splice(0)) {
    if (osr) child.destroy();
    else {
      win.contentView.removeChildView(child);
      child.webContents.close();
    }
  }
}

function stream(child, win, slot) {
  let busy = false;
  child.webContents.on('paint', async event => {
    const texture = event.texture;
    if (!texture) return;
    if (busy || win.isDestroyed()) return texture.release();
    busy = true;
    let imported;
    try {
      imported = sharedTexture.importSharedTexture({
        textureInfo: texture.textureInfo,
        allReferencesReleased: () => texture.release(),
      });
      await sharedTexture.sendSharedTexture({ frame: win.webContents.mainFrame, importedSharedTexture: imported }, slot);
    } catch (error) {
      if (!imported) texture.release();
      console.error('INVALID OSR RUN', error);
    } finally {
      imported?.release();
      busy = false;
    }
  });
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 720, useContentSize: true,
    webPreferences: { preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true } });
  win.setMenu(null);
  win.on('close', () => clear(win));
  ipcMain.handle('surfaces', async (event, active) => {
    if (event.sender !== win.webContents) throw Error('Wrong caller');
    clear(win);
    if (!active) return;
    for (const slot of [0, 1]) {
      const webPreferences = { sandbox: true, contextIsolation: true, nodeIntegration: false };
      const child = osr
        ? new BrowserWindow({ width: 400, height: 300, show: false, useContentSize: true,
            webPreferences: { ...webPreferences, offscreen: { useSharedTexture: true } } })
        : new WebContentsView({ webPreferences });
      children.push(child);
      if (osr) stream(child, win, slot);
      else {
        win.contentView.addChildView(child);
        child.setBounds({ x: slot * 440, y: 0, width: 400, height: 300 });
      }
      await child.webContents.loadFile(join(__dirname, 'assets/surface.html'), { hash: slot ? 'video' : 'input' });
    }
  });
  await win.loadFile(join(__dirname, 'assets/workload.html'));
  console.log('Navigation completed at process uptime (ms)', process.uptime() * 1000);
});
app.on('window-all-closed', () => app.quit());
