'use strict';
const { BrowserWindow, app } = require('electron');
const { openExternalHttps } = require('../app/security.cjs');
const { foregroundInfo } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { PRELOAD } = require('../app/constants.cjs');
const { appZoom } = require('./zoom.cjs');
const gameFocus = require('../shortcuts/game-focus.cjs');
const overlays = require('./overlays.cjs');
const { reloadOnCrash } = require('./crash-reload.cjs');
const splashWindow = require('./splash-window.cjs');
const { DEFAULT_SIZE, MIN_SIZE, savedPlace, savePlace, watchPlace } = require('./main-place.cjs');

// Maximising brings a window to the front, so one that opened behind the game waits for the player to come to it.
let maximizeLater = false;

function maximizeIfLeftSo() {
  if (!maximizeLater) return;
  maximizeLater = false;
  shared.mainWin.maximize();
}

function showMainOverGame() {
  if (!shared.mainWin) return;
  gameFocus.rememberGame();
  shared.overGame = true;
  overGameAt = Date.now();
  shared.mainWin.setAlwaysOnTop(true, 'screen-saver');
  if (shared.mainWin.isMinimized()) shared.mainWin.restore();
  maximizeIfLeftSo();
  shared.mainWin.show();
  shared.mainWin.focus();
  shared.mainWin.moveTop();
}

function showMain() {
  if (!shared.mainWin) return;
  gameFocus.rememberGame();
  if (shared.mainWin.isMinimized()) shared.mainWin.restore();
  maximizeIfLeftSo();
  shared.mainWin.show();
  shared.mainWin.focus();
}

function hideMain() {
  if (!shared.mainWin || shared.mainWin.isDestroyed()) return;
  shared.overGame = false;
  shared.keyCapture = false;
  if (!process.env.GDE_SNAPSHOT_DIR) savePlace(shared.mainWin, maximizeLater);
  // Focus goes back first, while the Guide is still in front (Windows refuses it more often once hidden).
  gameFocus.giveBackToGame();
  shared.mainWin.setAlwaysOnTop(false);
  shared.mainWin.hide();
}

let overGameAt = 0;
let blurAt = 0;

// True when the player saw the Guide in front until just now: clicking the tray icon already takes the focus from it.
const CLICK_BLUR_MS = 300;
function mainWasInFront() {
  const win = shared.mainWin;
  return !!win && win.isVisible() && !win.isMinimized() && (win.isFocused() || Date.now() - blurAt < CLICK_BLUR_MS);
}

// Height of the app's top bar in CSS px (shell.component.scss .toprow); the window buttons match it at any interface scale.
const TOPBAR_PX = 52;
const titleBarHeight = () => Math.round(TOPBAR_PX * appZoom());

function syncTitleBar() {
  const win = shared.mainWin;
  if (!win || win.isDestroyed()) return;
  try {
    win.setTitleBarOverlay({ height: titleBarHeight() });
  } catch (err) {
    dlog('janela: botões da barra não ajustaram', { msg: String(err?.message || err).slice(0, 120) });
  }
}

function createMainWindow() {
  // Pictures of the screens always come in the default size.
  const place = process.env.GDE_SNAPSHOT_DIR ? { bounds: null, maximized: false } : savedPlace();
  shared.mainWin = new BrowserWindow({
    ...(place.bounds ?? DEFAULT_SIZE),
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    show: false,
    backgroundColor: '#181613',
    title: 'Guia do Exilado',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#c9a27a', height: titleBarHeight() },
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false, // the timer runs in this window
    },
  });
  // Again: on a monitor with another scale, Windows creates it with the scale of the main one.
  if (place.bounds) shared.mainWin.setBounds(place.bounds);
  maximizeLater = place.maximized;
  if (!process.env.GDE_SNAPSHOT_DIR) watchPlace(shared.mainWin, () => maximizeLater);
  splashWindow.endOnClick(shared.mainWin.webContents);
  shared.mainWin.loadURL(overlays.rendererUrl('campanha'));
  // Old zoom stored in the profile: the main window stays at 100%.
  shared.mainWin.webContents.on('did-finish-load', () => {
    shared.mainWin?.webContents.setZoomFactor(appZoom());
    syncTitleBar();
    splashWindow.finishSplash();
  });
  // Chromium keeps the zoom by address, and the router's own address still has the one from an earlier run.
  shared.mainWin.webContents.on('did-navigate-in-page', (_e, _url, isMainFrame) => {
    const { webContents } = shared.mainWin ?? {};
    if (isMainFrame && webContents && webContents.getZoomFactor() !== appZoom()) webContents.setZoomFactor(appZoom());
  });
  shared.mainWin.once('ready-to-show', () => {
    if (shared.config?.window?.startMinimized === true && !process.env.GDE_SNAPSHOT_DIR) return;
    if (foregroundInfo().poeFocused) return shared.mainWin.showInactive();
    maximizeIfLeftSo();
    shared.mainWin.show();
  });
  // A reload or a crashed page never sends the field's blur.
  const dropKeyCapture = () => (shared.keyCapture = false);
  shared.mainWin.webContents.on('did-start-navigation', (e) => {
    if (e.isMainFrame && !e.isSameDocument) dropKeyCapture();
  });
  shared.mainWin.webContents.on('render-process-gone', dropKeyCapture);
  reloadOnCrash(shared.mainWin, 'principal', () => overlays.rendererUrl('campanha'));
  shared.mainWin.webContents.on('before-input-event', (ev, input) => {
    if (input.key !== 'Escape' || input.type !== 'keyDown' || !shared.overGame) return;
    // Ignores the ESC still held since opening (and its auto-repeat).
    if (shared.escHeld || shared.keyCapture || input.isAutoRepeat || Date.now() - overGameAt < 400) return;
    ev.preventDefault();
    hideMain();
  });
  shared.mainWin.on('close', (ev) => {
    if (shared.quitting || process.env.GDE_SNAPSHOT_DIR) return;
    ev.preventDefault();
    hideMain();
  });
  shared.mainWin.on('minimize', () => gameFocus.giveBackToGame());
  shared.mainWin.on('focus', () => {
    gameFocus.noteMainFocused();
    maximizeIfLeftSo();
  });
  shared.mainWin.on('blur', () => {
    blurAt = Date.now();
    if (!shared.overGame) return;
    // Right after opening (ESC still held) the game may pull focus back: take it again.
    if (shared.escHeld || Date.now() - overGameAt < 800) {
      setTimeout(() => {
        if (shared.overGame && shared.mainWin && !shared.mainWin.isFocused()) shared.mainWin.focus();
      }, 30);
      return;
    }
    shared.overGame = false;
    shared.mainWin.setAlwaysOnTop(false);
    gameFocus.forgetGame();
    setTimeout(() => {
      if (!shared.overGame && foregroundInfo().poeFocused) shared.mainWin?.hide();
    }, 50);
  });
  shared.mainWin.on('closed', () => {
    shared.mainWin = null;
    app.quit();
  });
  shared.mainWin.webContents.setWindowOpenHandler(({ url }) => {
    openExternalHttps(url);
    return { action: 'deny' };
  });
}

Object.assign(exports, { showMainOverGame, showMain, hideMain, mainWasInFront, createMainWindow, syncTitleBar });
