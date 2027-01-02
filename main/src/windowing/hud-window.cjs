'use strict';
const { screen, BrowserWindow, ipcMain } = require('electron');
const { isKeyDown } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { DRAG_MS, PRELOAD } = require('../app/constants.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { hudSize, savedHudWidth, applyZoom, kindZoom } = require('./zoom.cjs');
const layoutWindow = require('./layout-window.cjs');
const overlays = require('./overlays.cjs');
const { createResize } = require('./overlay-resize.cjs');
const { reloadOnCrash } = require('./crash-reload.cjs');
const { gameDisplay } = require('./game-place.cjs');
const { emptyAbove, drawnPart, fitDrawn } = require('./widget-place.cjs');

function defaultHudPosition() {
  const { bounds } = gameDisplay();
  return {
    x: Math.round(bounds.x + (bounds.width - hudSize().width) / 2),
    y: Math.round(bounds.y + bounds.height - hudSize().height),
  };
}

function clampHudX(x, width, near) {
  const area = screen.getDisplayMatching(near).workArea;
  return Math.max(area.x, Math.min(x, area.x + area.width - width));
}

// Design px of the shortest panel and bar.
const HUD_DRAWN = { panel: 125, bar: 103 };

function shortestEmpty(height) {
  const drawn = shared.config?.hud?.layout === 'bar' ? HUD_DRAWN.bar : HUD_DRAWN.panel;
  return Math.max(0, height - Math.round(drawn * kindZoom('hud')));
}

// The whole screen, taskbar included: the HUD may sit over it. The empty part above what is drawn may leave the screen.
function clampHudY(y, height, near, empty) {
  const { bounds } = screen.getDisplayMatching(near);
  return Math.max(bounds.y - empty, Math.min(y, bounds.y + bounds.height - height));
}

// Css px, from the page; null until its first report.
let hudEmpty = null;
// Top where the player left it, and how far below it the window is now so that a tall step fits the screen.
let hudHome = 0;
let hudShift = 0;
// Bottom of the window at that place, when a pull starts.
let homeBottom = 0;

// It sticks to the bottom, so it grows upwards.
const resize = createResize('hud', {
  getWin: () => shared.hudWin,
  sideways: true,
  size: hudSize,
  begin(bounds) {
    homeBottom = hudHome + bounds.height;
    shared.hudWin.setIgnoreMouseEvents(false);
    hudHit = true;
  },
  place(at, _area, from) {
    const size = hudSize();
    const empty = Math.floor((hudEmpty ?? 0) * kindZoom('hud'));
    const near = drawnPart(from, empty);
    const y = fitDrawn(from.y + from.height - size.height, size.height, empty, screen.getDisplayMatching(near).bounds);
    shared.hudWin.setBounds({ x: clampHudX(at.x, size.width, near), y, ...size });
  },
  end() {
    hudShift = shared.hudWin.getPosition()[1] - (homeBottom - hudSize().height);
    saveHudPosition();
  },
});

function saveHudPosition() {
  if (!shared.hudWin) return;
  const [x, y] = shared.hudWin.getPosition();
  hudHome = y - hudShift;
  shared.config.hud = { ...(shared.config.hud || {}), pos: { x, y: hudHome }, posH: hudSize().height, posW: hudSize().width, posV: 3 };
  shared.configStore.write(shared.config);
  fitHud();
}

function fitHud() {
  const win = shared.hudWin;
  if (!win || win.isDestroyed() || shared.dragTimer || resize.isResizing() || hudEmpty === null) return;
  const b = win.getBounds();
  const size = hudSize();
  // Right after a change of layout the page has not told the new one yet.
  const empty = Math.min(Math.floor(hudEmpty * kindZoom('hud')), shortestEmpty(size.height));
  const near = drawnPart(b, empty);
  const y = fitDrawn(hudHome, size.height, empty, screen.getDisplayMatching(near).bounds);
  const x = clampHudX(b.x, size.width, near);
  // Scaled monitors read a position back 1 px off.
  if (y - hudHome === hudShift && Math.abs(x - b.x) <= 1) return;
  hudShift = y - hudHome;
  win.setBounds({ x, y, ...size });
}

// False while the player never moved it: the default place then follows the screen and the size.
const hudPlaced = () => shared.config?.hud?.posV === 3 && !!shared.config.hud.pos;

// Where the HUD opens: the saved place, moved for a new size and kept inside the screens there are now.
function hudStartPosition() {
  let pos = hudPlaced() ? shared.config.hud.pos : defaultHudPosition();
  if (hudPlaced()) {
    const savedH = shared.config.hud.posH || 134;
    if (savedH !== hudSize().height) pos = { x: pos.x, y: pos.y - (hudSize().height - savedH) };
    // Keeps the center when the width changed (new bar width).
    const savedW = savedHudWidth(shared.config.hud);
    if (savedW !== hudSize().width) pos = { x: pos.x + Math.round((savedW - hudSize().width) / 2), y: pos.y };
    const size = hudSize();
    const empty = shortestEmpty(size.height);
    const near = drawnPart({ ...pos, ...size }, empty);
    pos = { x: clampHudX(pos.x, size.width, near), y: clampHudY(pos.y, size.height, near, empty) };
  }
  return pos;
}

// Another resolution or monitor: the saved place stays in the config, so going back to the old screen restores it.
function refitHud() {
  if (!shared.hudWin || shared.hudWin.isDestroyed() || shared.dragTimer) return;
  const pos = hudStartPosition();
  hudHome = pos.y;
  hudShift = 0;
  shared.hudWin.setBounds({ ...pos, ...hudSize() });
  resize.sendSide();
  fitHud();
}

function createHudWindow() {
  const pos = hudStartPosition();
  hudHome = pos.y;
  hudShift = 0;
  shared.hudWin = new BrowserWindow({
    ...hudSize(),
    x: pos.x,
    y: pos.y,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    focusable: false, // clicking the HUD does not take focus from the game
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Not throttled: OBS shows the HUD even while hidden. Turned on again right before each show (overlay-show.cjs), or clicks stop working.
      backgroundThrottling: false,
    },
  });
  shared.hudWin.setAlwaysOnTop(true, 'screen-saver');
  shared.hudWin.setVisibleOnAllWorkspaces(true);
  applyHudLock();
  shared.hudWin.loadURL(overlays.overlayUrl('hud'));
  shared.hudWin.webContents.on('did-finish-load', () => applyZoom(shared.hudWin));
  shared.hudWin.on('closed', () => (shared.hudWin = null));
  reloadOnCrash(shared.hudWin, 'hud', () => overlays.overlayUrl('hud'));
  // The buttons of a crashed page would keep holding clicks over the game.
  shared.hudWin.webContents.on('render-process-gone', () => (hudRects = []));
  shared.hudWin.on('resize', () => {
    if (resize.isResizing()) return;
    const b = shared.hudWin.getBounds();
    if (b.width !== hudSize().width || b.height !== hudSize().height) shared.hudWin.setBounds({ x: b.x, y: b.y, ...hudSize() });
  });
  shared.lastEnvKey = '';
}

function applyHudLock() {
  if (!shared.hudWin) return;
  // Clicks pass through; the mouse is released only over buttons (startHudHitTest).
  // No "forward": forwarding mouse movement through the transparent window made the game stutter.
  shared.hudWin.setIgnoreMouseEvents(true);
  hudHit = false;
  startHudHitTest();
}

let hudRects = [];
let hudHit = false;
let hudHitTimer = null;

function startHudHitTest() {
  if (hudHitTimer) return;
  hudHitTimer = true;
  const loop = () => {
    hudHitNear = false;
    try {
      hudHitTick();
    } finally {
      // 50 ms far away, 10 ms within 200 px: with 100/25 ms a quick flick and click (under ~100 ms) went through to the game.
      // Chosen after the look: the one that finds the mouse near is followed by a fast one.
      setTimeout(loop, hudHitNear ? 10 : 50);
    }
  };
  loop();
}

let hudHitNear = false;

function hudHitTick() {
  if (!shared.hudWin || shared.hudWin.isDestroyed() || shared.dragTimer || resize.isResizing() || !shared.hudWin.isVisible()) return;
  const p = screen.getCursorScreenPoint();
  const b = shared.hudWin.getBounds();
  // The zoom the page really has (button rectangles are in its CSS px).
  const z = shared.hudWin.webContents.getZoomFactor();
  const NEAR = 200;
  // From what is drawn: the empty top of the window reaches the middle of the screen, where the mouse is in most fights.
  const top = b.y + Math.floor((hudEmpty ?? 0) * z);
  if (p.x >= b.x - NEAR && p.x <= b.x + b.width + NEAR && p.y >= top - NEAR && p.y <= b.y + b.height + NEAR) hudHitNear = true;
  if (p.x < b.x - 20 || p.x > b.x + b.width + 20 || p.y < b.y - 20 || p.y > b.y + b.height + 20) {
    if (hudHit && !isKeyDown(0x01)) {
      hudHit = false;
      shared.hudWin.setIgnoreMouseEvents(true);
    }
    return;
  }
  // Released a bit before reaching the button, so the first click is not lost.
  const m = 16;
  const inside = hudRects.some((r) => p.x >= b.x + r.x * z - m && p.x <= b.x + (r.x + r.w) * z + m && p.y >= b.y + r.y * z - m && p.y <= b.y + (r.y + r.h) * z + m);
  // While the button is held it is not released (a click dragged slightly outside still completes).
  if (!inside && hudHit && isKeyDown(0x01)) return;
  if (inside !== hudHit) {
    hudHit = inside;
    shared.hudWin.setIgnoreMouseEvents(!inside);
    if (inside) dlog('hud-mouse', { liberado: true });
  }
}

function registerHudIpc() {
  ipcMain.on('hud:state', (_e, snapshot) => {
    overlays.send(shared.hudWin, 'hud:state', snapshot);
  });
  ipcMain.on('hud:ready', () => {
    resize.sendSide();
    overlays.send(shared.mainWin, 'hud:request-state', null);
  });
  ipcMain.on('hud:command', (_e, cmd) => {
    dlog('hud-clique', { tipo: String(cmd?.type || '') });
    // "View route" opens the area layouts over the game, same as the Alt+L key.
    if (cmd?.type === 'openRoute') return layoutWindow.toggleLayouts();
    overlays.send(shared.mainWin, 'hud:command', cmd);
  });
  ipcMain.on('hud:rects', (_e, rects) => {
    hudRects = (Array.isArray(rects) ? rects : [])
      .slice(0, 20)
      .map((r) => ({ x: Number(r?.x) || 0, y: Number(r?.y) || 0, w: Number(r?.w) || 0, h: Number(r?.h) || 0 }));
    hudEmpty = emptyAbove(hudRects) ?? hudEmpty;
    fitHud();
  });
  ipcMain.on('hud:reset-position', () => {
    shared.config.hud = { ...(shared.config.hud || {}), pos: null };
    shared.configStore.write(shared.config);
    refitHud();
  });
  // px before a press counts as a drag, as in the other overlays.
  const MOVE_THRESHOLD = 4;
  let dragMoved = false;
  function endHudDrag() {
    if (!shared.dragTimer) return;
    clearInterval(shared.dragTimer);
    shared.dragTimer = null;
    // A press that moved nothing is not a place the player chose.
    if (dragMoved) saveHudPosition();
    else fitHud();
    resize.sendSide();
  }
  ipcMain.on('hud:drag-start', () => {
    if (!shared.hudWin) return;
    endHudDrag(); // a stuck drag (button released outside the window) never locks the HUD
    const cur = screen.getCursorScreenPoint();
    const [wx, wy] = shared.hudWin.getPosition();
    const off = { x: cur.x - wx, y: cur.y - wy };
    shared.hudWin.setIgnoreMouseEvents(false);
    hudHit = true;
    let lx = wx;
    let ly = wy;
    dragMoved = false;
    const t0 = Date.now();
    shared.dragTimer = setInterval(() => {
      if (!shared.hudWin) return endHudDrag();
      // The pointerup event may get lost.
      if (Date.now() - t0 > 250 && !isKeyDown(0x01) && !isKeyDown(0x02)) return endHudDrag();
      const p = screen.getCursorScreenPoint();
      if (!dragMoved && Math.hypot(p.x - cur.x, p.y - cur.y) < MOVE_THRESHOLD) return;
      dragMoved = true;
      const x = p.x - off.x;
      const y = p.y - off.y;
      if (x === lx && y === ly) return; // idle: nothing to move
      lx = x;
      ly = y;
      hudShift = 0;
      // setBounds with a fixed size: setPosition on scaled monitors (125%, 150%) makes the window grow.
      shared.hudWin.setBounds({ x, y, ...hudSize() });
    }, DRAG_MS);
  });
  ipcMain.on('hud:drag-end', () => endHudDrag());
}

Object.assign(exports, { createHudWindow, saveHudPosition, applyHudLock, registerHudIpc, clampHudX, refitHud, hudPlaced });
