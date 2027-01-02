'use strict';
// Nothing is read from the screen and no key is sent: the player compares the drawings with the minimap.
const { BrowserWindow, screen, ipcMain } = require('electron');
const { foregroundInfo } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { PRELOAD } = require('../app/constants.cjs');
const { applyZoom } = require('./zoom.cjs');
const overlays = require('./overlays.cjs');
const overlayExclusive = require('./overlay-exclusive.cjs');
const overlayDrag = require('./overlay-drag.cjs');
const { createOverlayCard } = require('./overlay-card.cjs');
const { uiWorkArea } = require('./game-place.cjs');

// Content size in page pixels; the window is this times the zoom.
const layoutState = { visible: false, booting: false, width: 370, height: 440 };
const MIN_SIZE = 60;
const MAX_SIZE = 1800;
const EDGE = 24;

function createLayoutWindow() {
  overlayDrag.unpin('layouts'); // a pin saved by an older version or a previous session does not carry over
  shared.layoutWin = new BrowserWindow({
    width: layoutState.width,
    height: layoutState.height,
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
  shared.layoutWin.setAlwaysOnTop(true, 'screen-saver');
  // Own origin: Chromium zoom is per origin.
  shared.layoutWin.loadURL(overlays.overlayUrl('layouts', 'layouts'));
  shared.layoutWin.webContents.on('did-finish-load', () => applyZoom(shared.layoutWin));
  shared.layoutWin.on('closed', () => {
    shared.layoutWin = null;
    layoutState.visible = false;
  });
}

const { windowSize, place: placeLayoutWindow, resize, drag, setPageSize } = createOverlayCard('layouts', {
  getWin: () => shared.layoutWin,
  state: layoutState,
  min: MIN_SIZE,
  max: MAX_SIZE,
  firstPlace: ({ width, height }) => {
    const ui = uiWorkArea(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()));
    shared.layoutWin.setBounds(overlayDrag.clampToScreen(ui.x + ui.width - width - EDGE, ui.y + EDGE * 4, width, height));
  },
});

function currentArea() {
  const a = shared.game?.area;
  return a ? { areaId: a.areaId, seed: a.seed || '' } : null;
}

async function openLayouts() {
  // The HUD button reaches here too, even with the Alt+L key turned off.
  if (shared.config?.layouts?.enabled === false) return dlog('layouts: não abriu', { motivo: 'desligado' });
  if (layoutState.booting) return dlog('layouts: tecla ignorada', { motivo: 'abrindo' });
  if (!foregroundInfo().poeFocused) return dlog('layouts: tecla ignorada', { motivo: 'jogo sem foco' });
  if (!shared.layoutWin || !shared.layoutWin.__ready) {
    layoutState.booting = true;
    let ok = false;
    try {
      if (!shared.layoutWin) createLayoutWindow();
      ok = await overlays.whenOverlayReady(shared.layoutWin, '.zl');
    } finally {
      layoutState.booting = false;
    }
    if (!ok || !shared.layoutWin || !foregroundInfo().poeFocused) return dlog('layouts: janela não abriu', { pronto: ok });
    if (shared.config?.layouts?.enabled === false) return dlog('layouts: janela não abriu', { motivo: 'desligado' });
  }
  overlayExclusive.closeOthers('layouts');
  overlays.send(shared.layoutWin, 'layouts:show', currentArea());
  placeLayoutWindow();
  resize.sendSide();
  shared.layoutWin.showInactive();
  layoutState.visible = true;
  dlog('layouts: aberto', { area: currentArea()?.areaId || '-' });
}

function closeLayouts() {
  if (!layoutState.visible) return;
  layoutState.visible = false;
  drag.cancel();
  shared.layoutWin?.hide();
  overlayDrag.unpin('layouts');
}

function toggleLayouts() {
  if (layoutState.visible) return closeLayouts();
  openLayouts().catch((err) => dlog('layouts: erro', { msg: err.message }));
}

function onAreaChanged() {
  if (layoutState.visible) overlays.send(shared.layoutWin, 'layouts:area', currentArea());
}

// Pinned: only × or the key close it.
function isLayoutsPinned() {
  return overlayDrag.isPinnedCfg('layouts');
}

function registerLayoutIpc() {
  ipcMain.on('layouts:close', () => closeLayouts());
  ipcMain.on('layouts:size', (_e, width, height) => setPageSize(width, height));
  ipcMain.on('layouts:drag-start', () => drag.start());
  ipcMain.on('layouts:drag-end', () => drag.end());
  ipcMain.on('layouts:pin', (_e, on) => overlayDrag.setPinned('layouts', on));
  ipcMain.on('layouts:reset-position', () => {
    overlayDrag.resetPos('layouts');
    if (!layoutState.visible) return;
    placeLayoutWindow();
    resize.sendSide();
  });
}

function resizeLayoutWindow() {
  if (!shared.layoutWin || shared.layoutWin.isDestroyed()) return;
  applyZoom(shared.layoutWin);
  // Without a saved place it would follow the mouse to another monitor.
  if (layoutState.visible && overlayDrag.savedPos('layouts') && !drag.isDragging()) return placeLayoutWindow();
  const b = shared.layoutWin.getBounds();
  const { width, height } = windowSize();
  shared.layoutWin.setBounds(overlayDrag.clampToScreen(b.x, b.y, width, height));
}

function isLayoutsOpen() {
  return layoutState.visible;
}

overlayExclusive.registerOverlay('layouts', { isOpen: isLayoutsOpen, close: closeLayouts, isPinned: isLayoutsPinned });

Object.assign(exports, { toggleLayouts, closeLayouts, onAreaChanged, isLayoutsOpen, isLayoutsPinned, resizeLayoutWindow, registerLayoutIpc });
