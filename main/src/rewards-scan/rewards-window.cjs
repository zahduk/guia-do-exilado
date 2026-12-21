'use strict';
// Covers the game window and never takes the mouse: labels drawn where the scan found each reward. Esc or losing the game closes it.
const { BrowserWindow, screen } = require('electron');
const shared = require('../app/shared.cjs');
const { PRELOAD } = require('../app/constants.cjs');
const { applyZoom } = require('../windowing/zoom.cjs');
const { gameBounds } = require('../windowing/game-place.cjs');
const overlays = require('../windowing/overlays.cjs');
const overlayExclusive = require('../windowing/overlay-exclusive.cjs');

// A rare overlay: freed a while after it closes (each window is a Chromium process).
const IDLE_DESTROY_MS = 120_000;

const state = { win: null, visible: false, booting: false, idleTimer: null };

function createWindow() {
  const win = new BrowserWindow({
    width: 800,
    height: 600,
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
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  // Own origin: Chromium zoom is per origin.
  win.loadURL(overlays.overlayUrl('rewards', 'rewards'));
  win.webContents.on('did-finish-load', () => applyZoom(win));
  win.on('closed', () => {
    if (state.win === win) state.win = null;
    state.visible = false;
  });
  state.win = win;
  return win;
}

async function readyWindow() {
  clearTimeout(state.idleTimer);
  if (state.win && state.win.__ready && !state.win.isDestroyed()) return state.win;
  if (state.booting) return null;
  state.booting = true;
  try {
    const win = state.win && !state.win.isDestroyed() ? state.win : createWindow();
    return (await overlays.whenOverlayReady(win, '.rs')) ? win : null;
  } finally {
    state.booting = false;
  }
}

function area() {
  const g = gameBounds();
  return g || screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds;
}

async function showRewards(payload) {
  const win = await readyWindow();
  if (!win) return false;
  overlayExclusive.closeOthers('rewards');
  win.setBounds(area());
  overlays.send(win, 'rscan:show', payload);
  win.showInactive();
  state.visible = true;
  return true;
}

// Loads the page off screen while the picture is taken, so the progress pill can show right after.
async function warmRewards() {
  return !!(await readyWindow());
}

// Hidden before a capture so the old labels are not read back.
function hideRewards() {
  if (!state.visible) return;
  state.visible = false;
  if (state.win && !state.win.isDestroyed()) state.win.hide();
  clearTimeout(state.idleTimer);
  state.idleTimer = setTimeout(() => {
    if (!state.visible && state.win && !state.win.isDestroyed()) state.win.destroy();
  }, IDLE_DESTROY_MS);
}

const isRewardsOpen = () => state.visible;

overlayExclusive.registerOverlay('rewards', { isOpen: isRewardsOpen, close: hideRewards });

module.exports = { showRewards, hideRewards, isRewardsOpen, warmRewards };
