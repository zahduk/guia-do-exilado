'use strict';
// The size and place the player left the main window with. In a file of its own: the page writes state.json whole.
const { app, screen } = require('electron');
const { dlog } = require('../app/debug-log.cjs');
const { JsonStore } = require('../host-files/store.cjs');

const DEFAULT_SIZE = { width: 1320, height: 820 };
const MIN_SIZE = { width: 1200, height: 680 };
const SAVE_MS = 500;
// What must be on a screen for the mouse to reach the title bar.
const TITLE_PX = 40;
const GRAB = { width: 120, height: 20 };

let store = null;
let last = '';

function open() {
  store ||= new JsonStore(app.getPath('userData'), 'main-window', (p) => dlog('janela: problema no arquivo do tamanho', { kind: p.kind }));
  return store;
}

const overlap = (a, aSize, b, bSize) => Math.min(a + aSize, b + bSize) - Math.max(a, b);

// Null when that monitor is gone: the window opens in the middle of the main one. A smaller resolution shrinks it to the screen.
function usable(saved) {
  const b = saved?.bounds;
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isSafeInteger) || b.width < MIN_SIZE.width || b.height < MIN_SIZE.height) return null;
  const area = screen.getDisplayMatching(b).workArea;
  if (overlap(b.x, b.width, area.x, area.width) < GRAB.width || overlap(b.y, TITLE_PX, area.y, area.height) < GRAB.height) return null;
  const width = Math.max(MIN_SIZE.width, Math.min(b.width, area.width));
  const height = Math.max(MIN_SIZE.height, Math.min(b.height, area.height));
  return { x: width < b.width ? area.x : b.x, y: height < b.height ? area.y : b.y, width, height };
}

function savedPlace() {
  const saved = open().read();
  return { bounds: usable(saved), maximized: saved?.maximized === true };
}

// `pending`: opened behind the game, still waiting to be maximised.
function savePlace(win, pending = false) {
  if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) return;
  const { x, y, width, height } = win.getNormalBounds();
  const place = { bounds: { x, y, width, height }, maximized: win.isMaximized() || pending };
  const text = JSON.stringify(place);
  if (text === last) return;
  if (open().write(place)) last = text;
}

function watchPlace(win, pending) {
  let timer = null;
  const now = () => {
    clearTimeout(timer);
    savePlace(win, pending());
  };
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(now, SAVE_MS);
  };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) win.on(ev, soon);
  win.on('close', now);
  win.on('closed', () => clearTimeout(timer));
}

Object.assign(exports, { DEFAULT_SIZE, MIN_SIZE, savedPlace, savePlace, watchPlace });
