'use strict';
/**
 * PoB2 item comparison overlay window (Shift+C): open, position, evaluate via sidecar, and close.
 */
const { BrowserWindow, screen, ipcMain } = require('electron');
const { foregroundInfo, copyItemForCompare, isKeyDown } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { PRELOAD } = require('../app/constants.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { compareWidth, compareZoom, applyZoom } = require('./zoom.cjs');
const obsMirror = require('../server/obs-mirror.cjs');
const clipboardWatch = require('../shortcuts/clipboard-watch.cjs');
const itemWindow = require('./item-window.cjs');
const overlays = require('./overlays.cjs');

const compareState = {
  visible: false,
  pinned: false,
  engaged: false,
  anchor: { x: 0, y: 0 },
  shownAt: 0,
  height: 360,
  pending: null,
  lastKey: 0,
  seq: 0,
  lastPayload: null,
};

let compareWatch = null;
let comparePoll = null;
let compareClickWasDown = false;

function createCompareWindow() {
  shared.compareWin = new BrowserWindow({
    width: compareWidth(),
    height: compareState.height,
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
  shared.compareWin.setAlwaysOnTop(true, 'screen-saver');
  shared.compareWin.loadURL(overlays.overlayUrl('compare', 'compare'));
  shared.compareWin.webContents.on('did-finish-load', () => applyZoom(shared.compareWin));
  shared.compareWin.on('move', () => obsMirror.obsPushOverlay('compare'));
  shared.compareWin.on('closed', () => (shared.compareWin = null));
}

function placeCompareWindow() {
  if (!shared.compareWin || shared.compareWin.isDestroyed()) return;
  const c = compareState.anchor;
  const { bounds } = screen.getDisplayNearestPoint(c);
  const w = compareWidth();
  const h = Math.min(compareState.height, bounds.height - 16);
  let x;
  let y;
  if (shared.config?.pob?.overlayPosition === 'side') {
    const panel = Math.round(bounds.height * (986 / 1600));
    x = c.x - bounds.x > bounds.width / 2 ? bounds.x + bounds.width - panel - w : bounds.x + panel;
    y = bounds.y + 12;
  } else {
    x = c.x + 28;
    if (x + w > bounds.x + bounds.width - 8) x = c.x - w - 28;
    y = c.y - Math.round(h / 3);
  }
  x = Math.max(bounds.x + 8, Math.min(x, bounds.x + bounds.width - w - 8));
  y = Math.max(bounds.y + 8, Math.min(y, bounds.y + bounds.height - h - 8));
  shared.compareWin.setBounds({ x: Math.round(x), y: Math.round(y), width: w, height: h });
}

function resolveActivePobProfile() {
  const pobCfg = shared.config?.pob || {};
  const list = Array.isArray(pobCfg.profiles) ? pobCfg.profiles : [];
  if (!list.length) return null;
  const active = list.find((p) => p && p.id === pobCfg.activeProfileId && p.xmlPath);
  if (active) return active;
  return list.find((p) => p && p.xmlPath) || null;
}

function emitCompareState(payload) {
  compareState.lastPayload = payload;
  overlays.send(shared.compareWin, 'compare:state', payload);
}

async function showCompare(text) {
  if (!shared.compareWin || shared.compareWin.isDestroyed()) createCompareWindow();
  if (!shared.compareWin.__ready) {
    const ok = await overlays.whenOverlayReady(shared.compareWin, 'app-compare-overlay');
    if (!ok || !shared.compareWin || shared.compareWin.isDestroyed()) return;
  }
  itemWindow.hideItem();
  compareState.anchor = screen.getCursorScreenPoint();
  compareState.shownAt = Date.now();
  compareState.visible = true;
  compareState.engaged = false;
  compareClickWasDown = false;
  const mySeq = ++compareState.seq;
  const prof = resolveActivePobProfile();
  const profileName = prof?.name || '';

  emitCompareState({
    status: 'loading',
    raw: text,
    profileName,
    context: prof?.context || 'MAP',
    pinned: compareState.pinned,
    seq: mySeq,
  });
  placeCompareWindow();
  shared.compareWin.showInactive();
  if (shared.obs?.running) obsMirror.obsMirrorTick();
  startCompareWatch();

  if (!prof || !prof.xmlPath) {
    emitCompareState({
      status: 'no-build',
      raw: text,
      profileName: '',
      context: 'MAP',
      pinned: compareState.pinned,
      seq: mySeq,
    });
    return;
  }

  if (!shared.pobWorker) {
    emitCompareState({
      status: 'error',
      raw: text,
      error: 'PoB2 engine is not initialized yet.',
      code: 'WORKER_UNHEALTHY',
      profileName,
      context: prof.context || 'MAP',
      pinned: compareState.pinned,
      seq: mySeq,
    });
    return;
  }

  const res = await shared.pobWorker.evaluateItem({
    itemRaw: text,
    buildPath: prof.xmlPath,
    pobPath: shared.config?.pob?.pobPath || '',
    context: prof.context || 'MAP',
    itemSet: prof.itemSetId || '',
    treeSet: prof.treeSetId || '',
    loadout: prof.loadoutId || '',
  });

  if (compareState.seq !== mySeq || !compareState.visible) return;
  if (res.ok) {
    emitCompareState({
      status: 'ready',
      raw: text,
      data: res.data,
      profileName,
      context: prof.context || 'MAP',
      pinned: compareState.pinned,
      seq: mySeq,
    });
  } else {
    emitCompareState({
      status: 'error',
      raw: text,
      error: res.error,
      code: res.code,
      details: res.details ?? null,
      profileName,
      context: prof.context || 'MAP',
      pinned: compareState.pinned,
      seq: mySeq,
    });
  }
}

function hideCompare() {
  if (!shared.compareWin || !compareState.visible) return;
  compareState.visible = false;
  compareState.pinned = false;
  compareState.engaged = false;
  stopCompareWatch();
  shared.compareWin.hide();
}

function startCompareWatch() {
  if (compareWatch) return;
  compareWatch = setInterval(compareTick, 60);
}

function stopCompareWatch() {
  if (compareWatch) clearInterval(compareWatch);
  compareWatch = null;
}

function compareTick() {
  if (!compareState.visible || !shared.compareWin || shared.compareWin.isDestroyed()) return stopCompareWatch();
  if (compareState.pinned) return;
  const p = screen.getCursorScreenPoint();
  const b = shared.compareWin.getBounds();
  const inside = p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
  const age = Date.now() - compareState.shownAt;
  const click = isKeyDown(0x01);
  if (click && !compareClickWasDown && !inside && age > 450) {
    compareClickWasDown = true;
    return hideCompare();
  }
  compareClickWasDown = click;
  if (inside) {
    compareState.engaged = true;
    return;
  }
  const lostFocus = shared.lastFg.available && !shared.lastFg.poeFocused && !process.env.GDE_SNAPSHOT_DIR;
  if (lostFocus && age > 450) return hideCompare();
  if (age < 700) return;
  if (compareState.engaged) {
    const margin = Math.round(56 * compareZoom());
    const dx = Math.max(b.x - p.x, 0, p.x - (b.x + b.width));
    const dy = Math.max(b.y - p.y, 0, p.y - (b.y + b.height));
    if (Math.hypot(dx, dy) > margin) hideCompare();
  } else {
    if (Math.hypot(p.x - compareState.anchor.x, p.y - compareState.anchor.y) > 220) hideCompare();
  }
}

function startCompareCheck() {
  const now = Date.now();
  if (now - compareState.lastKey < 350 || compareState.pending) return;
  compareState.lastKey = now;
  const fg = foregroundInfo();
  if (!fg.poeFocused) return;
  const accel = shared.config?.hotkeys?.pobCompare || 'Shift+C';
  compareState.pending = { until: now + 1500 };
  copyItemForCompare(accel);
  if (comparePoll) clearInterval(comparePoll);
  comparePoll = setInterval(() => {
    if (!compareState.pending || Date.now() > compareState.pending.until) {
      clearInterval(comparePoll);
      comparePoll = null;
      compareState.pending = null;
      return;
    }
    void clipboardWatch.clipboardTick();
  }, 40);
}

function registerCompareIpc() {
  ipcMain.on('compare:size', (_e, height) => {
    compareState.height = Math.max(80, Math.min(1600, Math.round((Number(height) || 340) * compareZoom())));
    if (compareState.visible) placeCompareWindow();
  });
  ipcMain.on('compare:close', () => hideCompare());
  ipcMain.on('compare:pin', (_e, pinned) => {
    compareState.pinned = !!pinned;
    if (compareState.lastPayload) emitCompareState({ ...compareState.lastPayload, pinned: compareState.pinned });
  });
  ipcMain.on('compare:open-from-item', (_e, text) => void showCompare(String(text ?? '')));
}

function isCompareVisible() {
  return compareState.visible;
}

function hasPendingCompare() {
  return !!compareState.pending;
}

function compareRequested() {
  return !!compareState.pending && Date.now() < compareState.pending.until;
}

function takePendingCompare() {
  const pend = compareState.pending;
  compareState.pending = null;
  return pend;
}

Object.assign(exports, {
  createCompareWindow,
  isCompareVisible,
  hasPendingCompare,
  compareRequested,
  takePendingCompare,
  hideCompare,
  showCompare,
  startCompareCheck,
  registerCompareIpc,
});
