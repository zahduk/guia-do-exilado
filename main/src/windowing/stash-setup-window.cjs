'use strict';
// "Set up stashes" card over the game. Never takes focus and shows only while PoE2 is in front.
const { BrowserWindow, ipcMain } = require('electron');
const { foregroundInfo } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { PRELOAD } = require('../app/constants.cjs');
const { applyZoom, kindZoom } = require('./zoom.cjs');
const { placeOnGame } = require('./game-place.cjs');
const overlays = require('./overlays.cjs');
const overlayDrag = require('./overlay-drag.cjs');

const READY_SELECTOR = '.setup-card';
// Right of the stash panel, at the height of its tabs.
const PLACE_XH = 0.629;
const PLACE_FY = 0.164;
const MIN_SIZE = 80;
const MAX_SIZE = 1200;
// After a failed start the focus poll would retry (and log) every tick.
const RETRY_MS = 30_000;
// `pos`: where the player dragged it, until the app closes.
const card = { payload: null, visible: false, booting: false, failedAt: 0, width: 412, height: 230, pos: null };

const alive = () => !!shared.setupWin && !shared.setupWin.isDestroyed();

function createWindow() {
  const win = new BrowserWindow({
    width: card.width,
    height: card.height,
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
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  shared.setupWin = win;
  win.setAlwaysOnTop(true, 'screen-saver');
  // Own origin: Chromium zoom is per origin.
  win.loadURL(overlays.overlayUrl('stash-setup-card', 'setup'));
  win.webContents.on('did-finish-load', () => {
    applyZoom(win);
    send();
  });
  win.webContents.on('render-process-gone', () => (card.failedAt = Date.now()));
  win.on('closed', () => {
    shared.setupWin = null;
    card.visible = false;
  });
}

function send() {
  if (card.payload) overlays.send(shared.setupWin, 'stash-setup:card', card.payload);
}

function windowSize() {
  const z = kindZoom('setup');
  return { width: Math.round(card.width * z), height: Math.round(card.height * z) };
}

function place() {
  const size = windowSize();
  if (card.pos) return shared.setupWin.setBounds(overlayDrag.clampToScreen(card.pos.x, card.pos.y, size.width, size.height));
  placeOnGame(shared.setupWin, { fx: PLACE_XH, perHeight: true, fy: PLACE_FY, anchor: 'top-left', ...size });
}

const drag = overlayDrag.createWindowDrag({ getWin: () => shared.setupWin, onMoved: (b) => (card.pos = { x: b.x, y: b.y }) });

async function show() {
  if (card.booting || Date.now() - card.failedAt < RETRY_MS) return;
  if (!shared.setupWin?.__ready) {
    card.booting = true;
    let ok = false;
    try {
      if (!shared.setupWin) createWindow();
      ok = await overlays.whenOverlayReady(shared.setupWin, READY_SELECTOR);
    } finally {
      card.booting = false;
    }
    if (!ok || !alive()) {
      card.failedAt = Date.now();
      return dlog('configurar baús: card não abriu', { pronto: ok });
    }
  }
  if (!card.payload || !foregroundInfo().poeFocused || card.visible) return;
  send();
  place();
  shared.setupWin.showInactive();
  card.visible = true;
}

function hide() {
  if (!card.visible) return;
  card.visible = false;
  drag.cancel();
  if (alive()) shared.setupWin.hide();
}

// Called on every focus poll and on every change: shows or hides the card to match.
function setSetupGameFocus(focused = !!foregroundInfo().poeFocused) {
  if (!focused || !card.payload) return hide();
  if (!card.visible) void show().catch((err) => dlog('configurar baús: card falhou', { msg: err.message }));
}

// null = nothing to show.
function updateSetupCard(payload) {
  // A new opening tries again even after a failed start.
  if (payload && !card.payload) card.failedAt = 0;
  card.payload = payload;
  if (card.visible) send();
  setSetupGameFocus();
}

function resizeSetupWindow() {
  if (!alive()) return;
  applyZoom(shared.setupWin);
  if (card.visible) place();
}

const fromCard = (e) => alive() && e.sender === shared.setupWin.webContents;
const fromMain = (e) => !!shared.mainWin && !shared.mainWin.isDestroyed() && e.sender === shared.mainWin.webContents;
const clampSize = (v, old) => Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(Number(v) || old)));

function registerSetupWindowIpc({ onAct }) {
  ipcMain.on('stash-setup:act', (e, action) => (fromCard(e) || fromMain(e)) && onAct(String(action)));
  ipcMain.on('stash-setup:drag-start', (e) => fromCard(e) && drag.start());
  ipcMain.on('stash-setup:drag-end', (e) => fromCard(e) && drag.end());
  ipcMain.on('stash-setup:size', (e, width, height) => {
    if (!fromCard(e)) return;
    card.width = clampSize(width, card.width);
    card.height = clampSize(height, card.height);
    if (card.visible && !drag.isDragging()) place();
  });
}

Object.assign(exports, { updateSetupCard, setSetupGameFocus, resizeSetupWindow, registerSetupWindowIpc });
