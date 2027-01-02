'use strict';
// The corner that changes an overlay's size. Its page only says the corner was pressed: the mouse is followed here, so a quick
// pull out of the window, or a release the page never saw, cannot leave the size stuck to the mouse.
const { ipcMain, screen } = require('electron');
const { isKeyDown } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { DRAG_MS } = require('../app/constants.cjs');
const { SIZE_MIN, SIZE_MAX, overlaySize, applyZoom } = require('./zoom.cjs');
const overlays = require('./overlays.cjs');
const overlayDrag = require('./overlay-drag.cjs');

const VK_LBUTTON = 0x01;
const VK_RBUTTON = 0x02;
// The press may not show up at once. Once it was seen, letting go ends it right away.
const PRESS_GRACE_MS = 150;
// Longer than the 60 ms between two looks at the clicks outside a card.
const JUST_RESIZED_MS = 150;
const MOVE_THRESHOLD = 3;
// With less room than this share of its width on the right, the corner goes to the left side.
const ROOM_TO_GROW = 0.35;

const resizers = new Map();
let active = null;
let last = { kind: '', at: 0 };

// Both buttons: with the mouse set for the left hand, Windows reports the main one as the right.
const buttonHeld = () => isKeyDown(VK_LBUTTON) || isKeyDown(VK_RBUTTON);

const usable = (win) => !!win && !win.isDestroyed();

function setSize(kind, value) {
  const hud = shared.config.hud || {};
  shared.config.hud = { ...hud, sizes: { ...(hud.sizes || {}), [kind]: value } };
}

function saveConfig() {
  shared.configStore.write(shared.config);
  overlays.broadcastConfig();
}

// The height of the screen is the limit of a card that does not scroll: its corner would be cut too.
// Never under the size it has now: a card already taller than the screen would shrink when pulled to grow.
function largest(kind, spec, area) {
  const now = overlaySize(kind);
  return spec.fits ? Math.min(SIZE_MAX, Math.max(now, (area.height / spec.size().height) * now)) : SIZE_MAX;
}

function sizeFor(job, cursor) {
  const { from, bounds, size, left, spec } = job;
  const dx = (cursor.x - from.x) * (left ? -1 : 1);
  const dy = cursor.y - from.y;
  const { width: w, height: h } = bounds;
  const grown = spec.sideways ? dx / w : (dx * w + dy * h) / (w * w + h * h);
  return Math.max(SIZE_MIN, Math.round(Math.min(job.max, size * (1 + grown)) * 1000) / 1000);
}

// The corner across from the one being pulled stays where it is.
function place({ spec, bounds, left, area }) {
  const { width } = spec.size();
  spec.place({ x: left ? bounds.x + bounds.width - width : bounds.x, y: bounds.y }, area, bounds);
}

function apply(job, value) {
  if (value === overlaySize(job.kind)) return;
  job.changed = true;
  setSize(job.kind, value);
  applyZoom(job.win);
  place(job);
  overlays.send(job.win, 'overlay:resizing', value);
}

function finish() {
  if (!active) return;
  const job = active;
  clearInterval(job.timer);
  active = null;
  last = { kind: job.kind, at: Date.now() };
  shared.resizing = false;
  if (usable(job.win)) {
    overlays.send(job.win, 'overlay:resizing', null);
    if (job.changed) job.spec.end?.(job.win.getBounds());
  }
  if (job.changed) saveConfig();
}

function begin({ kind, spec, win }, from) {
  finish();
  const bounds = win.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  active = { kind, spec, win, from, bounds, area, size: overlaySize(kind), max: largest(kind, spec, area), left: leftSide(spec, win), changed: false, timer: null };
  shared.resizing = true;
  spec.begin?.(bounds);
  return active;
}

function start(target, x, y) {
  const b = target.win.getBounds();
  const zoom = target.win.webContents.getZoomFactor();
  const cursor = screen.getCursorScreenPoint();
  // Where the corner was pressed: on a quick pull the mouse is already somewhere else.
  const pressed = Number.isFinite(x) && Number.isFinite(y) ? { x: b.x + x * zoom, y: b.y + y * zoom } : cursor;
  const job = begin(target, pressed);
  const t0 = Date.now();
  let seen = false;
  let moved = false;
  job.timer = setInterval(() => {
    if (!usable(job.win) || !job.win.isVisible()) return finish();
    const held = buttonHeld();
    if (!held && (seen || Date.now() - t0 > PRESS_GRACE_MS)) return finish();
    seen = seen || held;
    const p = screen.getCursorScreenPoint();
    moved = moved || Math.hypot(p.x - pressed.x, p.y - pressed.y) >= MOVE_THRESHOLD;
    if (moved && held) apply(job, sizeFor(job, p));
  }, DRAG_MS);
}

function reset(target) {
  const job = begin(target, screen.getCursorScreenPoint());
  apply(job, 1);
  finish();
}

function leftSide(spec, win) {
  if (spec.left) return spec.left();
  return !!sides.get(win.webContents);
}

const sides = new WeakMap();

// Only when it opens or is moved: a corner that changes side right after a pull would be confusing.
function sendSide(win) {
  if (!usable(win)) return;
  const b = win.getBounds();
  const { workArea } = screen.getDisplayMatching(b);
  const right = workArea.x + workArea.width - (b.x + b.width);
  const left = right < b.width * ROOM_TO_GROW && b.x - workArea.x > right;
  sides.set(win.webContents, left);
  overlays.send(win, 'overlay:side', left);
}

// `kind`: the size it changes. `size()`: the window's size now. `place(at, area, bounds)`: puts the window there.
// `begin` and `end` get the window's bounds. `sideways`: only the width counts (a wide and low window).
// `fits`: the whole window has to fit the height of the screen.
function createResize(kind, spec) {
  resizers.set(kind, spec);
  return {
    isResizing: () => active?.kind === kind,
    // Its clicks say nothing about closing the card.
    usingMouse: () => active?.kind === kind || (last.kind === kind && Date.now() - last.at < JUST_RESIZED_MS),
    // The page changed its own size meanwhile. True when the window was placed here.
    refit: () => active?.kind === kind && (place(active), true),
    sendSide: () => {
      if (active?.kind !== kind) sendSide(spec.getWin());
    },
  };
}

// The overlays that keep the place of their top left corner. `scrolls`: what does not fit scrolls inside.
function createCardResize(kind, { getWin, size, onResized, scrolls = false }) {
  const put = (at, area) => {
    const { width, height } = size();
    getWin().setBounds(overlayDrag.clampToArea(area, at.x, at.y, width, height));
  };
  return createResize(kind, { getWin, size, place: put, end: onResized, fits: !scrolls });
}

function targetOf(e) {
  for (const [kind, spec] of resizers) {
    const win = spec.getWin();
    if (usable(win) && win.webContents === e.sender && win.isVisible()) return { kind, spec, win };
  }
  return null;
}

function registerResizeIpc() {
  ipcMain.on('overlay:resize-start', (e, x, y) => {
    const target = targetOf(e);
    if (target) start(target, x, y);
  });
  // The corner may be drawn after the side was sent.
  ipcMain.on('overlay:side-ask', (e) => {
    if (sides.has(e.sender)) e.sender.send('overlay:side', sides.get(e.sender));
  });
  ipcMain.on('overlay:resize-reset', (e) => {
    const target = targetOf(e);
    if (target) reset(target);
  });
}

Object.assign(exports, { createResize, createCardResize, registerResizeIpc });
