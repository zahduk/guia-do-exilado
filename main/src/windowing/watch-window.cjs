'use strict';
// Trade watch card over the game: buttons only, it never takes keyboard focus and does not close other overlays.
const { BrowserWindow, ipcMain } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { PRELOAD } = require('../app/constants.cjs');
const { applyZoom, kindZoom } = require('./zoom.cjs');
const { placeOnGame } = require('./game-place.cjs');
const overlays = require('./overlays.cjs');
const overlayDrag = require('./overlay-drag.cjs');
const overlayExclusive = require('./overlay-exclusive.cjs');

const KIND = 'tradeWatch';
const WIDTH = 400;
const MIN_H = 80;
// Three listings with one item tooltip open.
const MAX_H = 900;

let height = 170;
let shown = false;
// The player's watches on the card, opened by its hotkey; the card stays while it is open, even with no listing.
let panel = false;
let lastCard = { rows: [], more: 0, ding: false, sound: false, volume: 0 };
let onClose = () => {};

function createWatchWindow() {
  shared.watchWin = new BrowserWindow({
    width: WIDTH,
    height,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    backgroundColor: '#00000000',
    // The alert sound plays before the player ever clicks this window.
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true, autoplayPolicy: 'no-user-gesture-required' },
  });
  shared.watchWin.setAlwaysOnTop(true, 'screen-saver');
  // Own origin: Chromium zoom is per origin.
  shared.watchWin.loadURL(overlays.overlayUrl('watch-card', 'watch'));
  shared.watchWin.webContents.on('did-finish-load', () => applyZoom(shared.watchWin));
  shared.watchWin.on('closed', () => {
    shared.watchWin = null;
    shown = false;
  });
}

function windowSize() {
  const z = kindZoom(KIND);
  return { width: Math.round(WIDTH * z), height: Math.round(height * z) };
}

function place() {
  const size = windowSize();
  const saved = overlayDrag.savedPos(KIND);
  if (saved) return shared.watchWin.setBounds(overlayDrag.clampToScreen(saved.x, saved.y, size.width, size.height));
  placeOnGame(shared.watchWin, { fx: 0.99, fy: 0.3, anchor: 'top-right', ...size });
}

const drag = overlayDrag.createWindowDrag({ getWin: () => shared.watchWin, onMoved: (b) => overlayDrag.savePos(KIND, b) });

// payload: { rows, more, ding, sound, volume }; empty rows hide the card unless the watch list is open.
async function showWatchCard(payload) {
  lastCard = payload;
  if (!payload.rows.length && !panel) return hideWatchCard();
  if (!shared.watchWin || !shared.watchWin.__ready) {
    if (!shared.watchWin) createWatchWindow();
    const ok = await overlays.whenOverlayReady(shared.watchWin, '.wc');
    if (!ok || !shared.watchWin) return dlog('vigia: card não abriu');
  }
  overlays.send(shared.watchWin, 'watch:card', { ...payload, panel });
  if (!shown) {
    place();
    shared.watchWin.showInactive();
    shown = true;
  }
}

function hideWatchCard() {
  panel = false;
  if (!shown || !shared.watchWin || shared.watchWin.isDestroyed()) return;
  drag.cancel();
  shared.watchWin.hide();
  shown = false;
}

function openWatchPanel() {
  panel = true;
  dlog('vigia: lista aberta pela tecla');
  return showWatchCard({ ...lastCard, ding: false });
}

// Closes the list only: listings still worth acting on keep the card open.
function closeWatchPanel() {
  if (!panel) return;
  panel = false;
  void showWatchCard({ ...lastCard, ding: false }).catch((err) => dlog('vigia: card falhou', { msg: err.message }));
}

function toggleWatchPanel() {
  if (panel) return closeWatchPanel();
  openWatchPanel().catch((err) => dlog('vigia: lista falhou', { msg: err.message }));
}

function registerWatchWindowIpc(handlers) {
  onClose = handlers.onClose;
  ipcMain.on('watch:card-close', () => {
    hideWatchCard();
    onClose();
  });
  ipcMain.on('watch:card-drag-start', () => drag.start());
  ipcMain.on('watch:card-drag-end', () => drag.end());
  ipcMain.on('watch:card-size', (_e, h) => {
    height = Math.max(MIN_H, Math.min(MAX_H, Math.round(Number(h) || height)));
    if (!shared.watchWin || shared.watchWin.isDestroyed() || drag.isDragging()) return;
    const b = shared.watchWin.getBounds();
    const size = windowSize();
    shared.watchWin.setBounds(shown ? overlayDrag.clampToScreen(b.x + b.width - size.width, b.y, size.width, size.height) : { x: b.x, y: b.y, ...size });
  });
}

// Esc closes the list like the other key-opened panels; it never takes the keyboard, so nothing else needs closing.
overlayExclusive.registerOverlay('tradeWatch', { isOpen: () => panel, close: closeWatchPanel });

Object.assign(exports, { showWatchCard, hideWatchCard, toggleWatchPanel, registerWatchWindowIpc });
