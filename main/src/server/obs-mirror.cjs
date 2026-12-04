'use strict';
/**
 * What OBS needs to redraw the overlays (server in obs-server.cjs).
 */
const { screen, ipcMain } = require('electron');
const { isKeyDown } = require('../app/win32.cjs');
const { ObsServer } = require('./obs-server.cjs');
const shared = require('../app/shared.cjs');
const { DRAG_MS, RENDERER_DIR } = require('../app/constants.cjs');
const { dlog } = require('../app/debug-log.cjs');
const overlays = require('../windowing/overlays.cjs');

/** Turns the OBS server on/off according to Settings → Streaming (OBS). */
function syncObsServer(prev) {
  const c = shared.config?.obs;
  const want = !!(c?.enabled && c?.key);
  const port = Number(c?.port) || 47631;
  if (!shared.obs) return;
  if (!want) {
    shared.obs.stop();
    stopObsMirror();
    return;
  }
  if (!shared.obs.running || shared.obs.port !== port || prev?.obs?.key !== c.key || shared.obs.error) shared.obs.start(port);
  startObsMirror();
}

/*
 * OBS mirror: every 200 ms checks which overlays are visible and where (HUD, timer, notes, popups,
 * macros). The content is drawn by OBS itself from the same data: no image is generated.
 */
let obsTimer = null;

const obsPrev = new Map();
let obsAppView = false;
const obsPushAt = {};

/** Overlay window being dragged/resized: OBS follows the position right away (~60 times a second), not every 200 ms. */
function obsPushOverlay(name) {
  if (!shared.obs?.running || !shared.obs.hasClients) return;
  const ent = OBS_OVERLAYS.find((o) => o[0] === name);
  const win = ent && ent[1]();
  if (!win || win.isDestroyed() || (name === 'main' && !obsAppView) || (REC_WINS.includes(name) && !obsRecGot[name])) return;
  const now = Date.now();
  if (now - (obsPushAt[name] || 0) < DRAG_MS) return;
  obsPushAt[name] = now;
  const d = screen.getPrimaryDisplay().bounds;
  const b = win.getBounds();
  const rect = { x: b.x - d.x, y: b.y - d.y, w: b.width, h: b.height };
  const zoom = win.webContents.getZoomFactor();
  shared.obs.setLayer(name, null, rect, ent[2], { live: true, zoom, route: ent[3] });
  obsPrev.set(name, JSON.stringify(rect) + '|' + zoom);
}

const obsPushMain = () => obsPushOverlay('main');

/** Windows cursor over the mirrored app: real mouse position (not the recorded one), sent only while the app is open. */
let obsCursorTimer = null;

let obsCursorLast = '';

function obsCursorTick() {
  if (!shared.obs?.running || !shared.obs.hasClients || !obsAppView || !shared.mainWin || shared.mainWin.isDestroyed()) return;
  const p = screen.getCursorScreenPoint();
  const b = shared.mainWin.getBounds();
  const inside = p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
  const down = inside && isKeyDown(0x01);
  const fx = Math.round(((p.x - b.x) / b.width) * 10000) / 10000;
  const fy = Math.round(((p.y - b.y) / b.height) * 10000) / 10000;
  const key = inside + '|' + fx + '|' + fy + '|' + down;
  if (key === obsCursorLast) return;
  obsCursorLast = key;
  shared.obs.publishCursor({ i: inside, x: fx, y: fy, d: down });
}

function obsCursor(on) {
  if (on && !obsCursorTimer) obsCursorTimer = setInterval(obsCursorTick, DRAG_MS);
  else if (!on && obsCursorTimer) {
    clearInterval(obsCursorTimer);
    obsCursorTimer = null;
    obsCursorLast = '';
  }
}

/** Overlays mirrored in OBS: [name, window, layer, page route that OBS draws]. The main app is NOT mirrored. */
const OBS_OVERLAYS = [
  ['hud', () => shared.hudWin, 1, 'hud'],
  ['alarm', () => shared.widgetWins.alarm, 3, 'widget/alarm'],
  ['note', () => shared.widgetWins.note, 3, 'widget/note'],
  ['item', () => shared.itemWin, 4, 'item'],
  ['compare', () => shared.compareWin, 4, 'compare'],
  ['macros', () => shared.macroWin, 5, 'macros'],
  ['regex', () => shared.regexWin, 6, 'regex-quick'],
  ['main', () => shared.mainWin, 2, 'app'],
  // Price check and listing preview: recorded windows (rrweb), like the open app, because they have their own state (search, filters).
  ['price', () => shared.priceWin, 7, 'app'],
  ['pricetip', () => shared.priceTipWin, 8, 'app'],
];

/** Recorded windows (besides the app): on only while visible and with OBS connected; "got" = the 1st full frame arrived. */
const REC_WINS = ['price', 'pricetip'];

const obsRec = { price: false, pricetip: false };
const obsRecGot = { price: false, pricetip: false };
const recWin = (name) => (name === 'main' ? shared.mainWin : name === 'price' ? shared.priceWin : shared.priceTipWin);

function recName(wc) {
  for (const n of ['main', ...REC_WINS]) {
    const w = recWin(n);
    if (w && !w.isDestroyed() && w.webContents === wc) return n;
  }
  return '';
}

function setObsRec(name, on) {
  if (obsRec[name] === on) return;
  obsRec[name] = on;
  if (!on) obsRecGot[name] = false;
  const w = recWin(name);
  if (w && !w.isDestroyed()) overlays.send(w, 'obs:app-view', on);
}

function startObs() {
  // OBS Browser Source: local server on 127.0.0.1 only, off by default.
  shared.obs = new ObsServer(() => shared.config, dlog);
  shared.obs.rendererDir = RENDERER_DIR;
  // New OBS client while the app is open: ask for a full frame of the page (later events are only changes).
  shared.obs.onConnect = () => {
    if (obsAppView) overlays.send(shared.mainWin, 'obs:app-snapshot', null);
    for (const n of REC_WINS) if (obsRec[n]) overlays.send(recWin(n), 'obs:app-snapshot', null);
  };
  syncObsServer(null);
}

function startObsMirror() {
  if (!obsTimer) obsTimer = setInterval(obsMirrorTick, 200);
}

function stopObsMirror() {
  obsCursor(false);
  for (const n of REC_WINS) setObsRec(n, false);
  if (obsAppView) {
    obsAppView = false;
    overlays.send(shared.mainWin, 'obs:app-view', false);
  }
  if (obsTimer) clearInterval(obsTimer);
  obsTimer = null;
  obsPrev.clear();
}

/** Only position, size and visibility: OBS draws each overlay's content itself (no image capture). */
function obsMirrorTick() {
  if (!shared.obs?.running) return;
  try {
    const d = screen.getPrimaryDisplay().bounds;
    if (shared.obs.hasClients) shared.obs.setScreen(d.width, d.height);
    // The big app only shows in OBS when it is open over the game (ESC); then the window records its own DOM.
    const appWanted = !!shared.obs.hasClients && shared.overGame && !!shared.mainWin && !shared.mainWin.isDestroyed() && shared.mainWin.isVisible() && !shared.mainWin.isMinimized();
    if (appWanted !== obsAppView) {
      obsAppView = appWanted;
      obsCursor(appWanted);
      dlog('obs-app', { ligado: appWanted });
      overlays.send(shared.mainWin, 'obs:app-view', appWanted);
    }
    for (const [name, get, z, route] of OBS_OVERLAYS) {
      const win = get();
      const shown = !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && !(name === 'main' && !shared.overGame);
      if (REC_WINS.includes(name)) setObsRec(name, shown && !!shared.obs.hasClients);
      if (!shown) {
        shared.obs.hideLayer(name);
        obsPrev.delete(name);
        continue;
      }
      if (!shared.obs.hasClients) continue;
      // Only shows after the first new frame (otherwise the previous check flashes for an instant).
      if (REC_WINS.includes(name) && !obsRecGot[name]) continue;
      const b = win.getBounds();
      const rect = { x: b.x - d.x, y: b.y - d.y, w: b.width, h: b.height };
      const zoom = win.webContents.getZoomFactor();
      const key = JSON.stringify(rect) + '|' + zoom;
      if (obsPrev.get(name) === key) continue;
      shared.obs.setLayer(name, null, rect, z, { live: true, zoom, route });
      obsPrev.set(name, key);
    }
  } catch (err) {
    dlog('obs-mirror', { error: String(err?.message || err).slice(0, 120) });
  }
}

function registerObsIpc() {
  ipcMain.on('obs:app-event', (_e, payload) => {
    if (!shared.obs?.running || !payload || typeof payload !== 'object') return;
    const name = recName(_e.sender);
    if (!name || (name !== 'main' && !obsRec[name])) return;
    if (name !== 'main' && payload.event?.type === 2) obsRecGot[name] = true;
    shared.obs.publishApp(name, String(payload.base || ''), payload.event);
  });
  ipcMain.handle('obs:status', () => ({ running: !!shared.obs?.running, port: shared.obs?.port || 0, error: shared.obs?.error || '' }));
}

Object.assign(exports, { obsPushMain, obsPushOverlay, obsMirrorTick, startObs, stopObsMirror, syncObsServer, registerObsIpc });
