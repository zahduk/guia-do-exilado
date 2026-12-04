'use strict';
/**
 * General messages from the interface: settings, state, clipboard, exported files, links, live badge and updates.
 */
const path = require('node:path');
const { app, ipcMain, clipboard, shell } = require('electron');
const fs = require('node:fs');
const shared = require('./shared.cjs');
const { tr } = require('./lang.cjs');
const { applyZoom, hudSize, appZoom } = require('../windowing/zoom.cjs');
const logSession = require('../host-files/log-session.cjs');
const obsMirror = require('../server/obs-mirror.cjs');
const clipboardWatch = require('../shortcuts/clipboard-watch.cjs');
const gameFocus = require('../shortcuts/game-focus.cjs');
const hotkeys = require('../shortcuts/hotkeys.cjs');
const hudWindow = require('../windowing/hud-window.cjs');
const overlays = require('../windowing/overlays.cjs');
const trayMenu = require('../windowing/tray.cjs');

function exportsDir() {
  return path.join(app.getPath('documents'), 'Guia do Exilado');
}

function registerAppIpc() {
  ipcMain.handle('config:get', () => shared.config);
  ipcMain.handle('config:set', (e, next) => {
    const prev = shared.config;
    // Only accepts a plain object (a null or a string coming from a UI bug must not wipe the settings).
    if (!next || typeof next !== 'object' || Array.isArray(next)) return false;
    // The HUD position is saved here (when the drag ends) and the UI does not receive this change: without this, the next setting changed
    // in the UI restored the old position and the HUD jumped back on the next launch.
    if (prev?.hud?.pos && next.hud && typeof next.hud === 'object') {
      next.hud = { ...next.hud, pos: prev.hud.pos, posH: prev.hud.posH, posV: prev.hud.posV };
    }
    shared.config = next;
    // A failed write is reported to the player by the store; the app keeps working with the new settings.
    shared.configStore.write(shared.config);
    if (prev?.ui?.lang !== shared.config?.ui?.lang) trayMenu.applyLang();
    if (prev?.log?.file !== shared.config?.log?.file || prev?.log?.character !== shared.config?.log?.character) logSession.startWatcher();
    if (JSON.stringify(prev?.hotkeys) !== JSON.stringify(shared.config?.hotkeys) || prev?.itemInfo?.omnikey !== shared.config?.itemInfo?.omnikey || prev?.price?.enabled !== shared.config?.price?.enabled || prev?.pob?.enabled !== shared.config?.pob?.enabled) hotkeys.registerHotkeys();
    clipboardWatch.startClipboardWatch();
    if (prev?.hud?.scale !== shared.config?.hud?.scale) {
      for (const w of overlays.overlayWindows()) applyZoom(w);
      if (shared.hudWin) {
        const b = shared.hudWin.getBounds();
        const size = hudSize();
        shared.hudWin.setBounds({ x: b.x, y: b.y + b.height - size.height, ...size });
        hudWindow.saveHudPosition();
      }
    }
    obsMirror.syncObsServer(prev);
    if (prev?.ui?.appScale !== shared.config?.ui?.appScale && shared.mainWin && !shared.mainWin.isDestroyed()) shared.mainWin.webContents.setZoomFactor(appZoom());
    hudWindow.applyHudLock();
    shared.lastEnvKey = '';
    gameFocus.pollEnv();
    overlays.broadcastConfig(e.sender);
    return true;
  });
  ipcMain.handle('state:get', () => shared.stateStore.read());
  ipcMain.handle('state:set', (_e, data) => {
    return shared.stateStore.write(data);
  });
  ipcMain.handle('clipboard:write', async (_e, text) => {
    await clipboard.writeText(String(text ?? ''));
    return true;
  });
  ipcMain.handle('csv:save', (_e, { fileName, content }) => {
    const dir = exportsDir();
    fs.mkdirSync(dir, { recursive: true });
    let safe = String(fileName || 'campanhas-poe2.csv').replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '');
    if (!safe || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(safe)) safe = 'campanhas-poe2.csv';
    const file = path.join(dir, safe);
    if (path.dirname(file) !== dir) throw new Error(tr('Nome de arquivo inválido', 'Invalid file name'));
    fs.writeFileSync(file, '\ufeff' + String(content ?? ''), 'utf8'); // BOM so Excel opens it as UTF-8
    return file;
  });
  ipcMain.handle('shell:openExports', () => {
    fs.mkdirSync(exportsDir(), { recursive: true });
    return shell.openPath(exportsDir());
  });
  ipcMain.handle('shell:openExternal', (_e, url) => {
    if (typeof url === 'string' && /^https:\/\//.test(url)) shell.openExternal(url);
    return true;
  });
  ipcMain.handle('channel:get', () => shared.channel?.status ?? null);
  ipcMain.handle('channel:refresh', () => shared.channel?.check());
  ipcMain.handle('update:get', () => shared.updater?.status ?? null);
  ipcMain.handle('update:check', () => shared.updater?.check());
  ipcMain.handle('update:install', () => shared.updater?.install());
}

Object.assign(exports, { registerAppIpc });
