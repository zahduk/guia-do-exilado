'use strict';
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const { notify } = require('../app/notify.cjs');

const RELOAD_GAP_MS = 10 * 1000;
// A page that lasted this long is working: the next crash is a new problem.
const STABLE_MS = 60 * 1000;
const MAX_CRASHES = 3;

function warnGaveUp() {
  notify({ title: 'Guia do Exilado', body: tr('Uma janela do Guia travou várias vezes. Feche o Guia e abra de novo.', 'A Guide window crashed several times. Close the Guide and open it again.') }, () => undefined);
}

// The main window and the HUD live as long as the app: a crashed page would stay blank until a restart.
// The full address again: reload() after a crash gives a blank page. The gap keeps a page that always crashes from looping.
function reloadOnCrash(win, name, url) {
  let lastAt = -RELOAD_GAP_MS;
  let crashes = 0;
  win.webContents.on('render-process-gone', (_e, details) => {
    if (shared.quitting) return;
    crashes = Date.now() - lastAt > STABLE_MS ? 1 : crashes + 1;
    const giveUp = crashes >= MAX_CRASHES;
    dlog(giveUp ? 'janela travou várias vezes, não recarrega mais' : 'janela travou, será recarregada', { janela: name, motivo: String(details?.reason || ''), codigo: details?.exitCode ?? null });
    if (crashes === MAX_CRASHES) warnGaveUp();
    if (giveUp) return;
    const wait = Math.max(0, lastAt + RELOAD_GAP_MS - Date.now());
    lastAt = Date.now() + wait;
    setTimeout(() => {
      if (shared.quitting || win.isDestroyed()) return;
      win.loadURL(url()).catch((err) => dlog('janela travada não recarregou', { janela: name, msg: String(err?.message || err) }));
    }, wait);
  });
}

// Every other window is made again when it is next asked for: a crashed one kept its ready mark and opened empty from then on.
// The alarm and the note reload like the HUD: a timer brings them back every second, and one that always crashes would loop
// (the cards of the trade requests and of the castles wait before trying again, see their failedAt).
function dropCrashedWindows(app) {
  app.on('browser-window-created', (_e, win) => {
    win.webContents.on('render-process-gone', (_ev, details) => {
      if (shared.quitting || [shared.mainWin, shared.hudWin, ...Object.values(shared.widgetWins)].includes(win)) return;
      // After the window's own handlers, which also stop their timers.
      setImmediate(() => {
        if (win.isDestroyed()) return;
        dlog('janela travou, será recriada', { motivo: String(details?.reason || ''), codigo: details?.exitCode ?? null });
        win.destroy();
      });
    });
  });
}

module.exports = { reloadOnCrash, dropCrashedWindows, RELOAD_GAP_MS };
