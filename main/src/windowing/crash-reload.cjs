'use strict';
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');

const RELOAD_GAP_MS = 10 * 1000;

// The main window and the HUD live as long as the app: a crashed page would stay blank until a restart.
// The full address again: reload() after a crash gives a blank page. The gap keeps a page that always crashes from looping.
function reloadOnCrash(win, name, url) {
  let lastAt = -RELOAD_GAP_MS;
  win.webContents.on('render-process-gone', (_e, details) => {
    dlog('janela travou, será recarregada', { janela: name, motivo: String(details?.reason || ''), codigo: details?.exitCode ?? null });
    const wait = Math.max(0, lastAt + RELOAD_GAP_MS - Date.now());
    lastAt = Date.now() + wait;
    setTimeout(() => {
      if (shared.quitting || win.isDestroyed()) return;
      win.loadURL(url()).catch((err) => dlog('janela travada não recarregou', { janela: name, msg: String(err?.message || err) }));
    }, wait);
  });
}

module.exports = { reloadOnCrash, RELOAD_GAP_MS };
