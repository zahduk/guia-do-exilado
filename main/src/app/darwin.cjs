'use strict';

const ffi = require('./darwin-ffi.cjs');
const keys = require('./darwin-keys.cjs');

const NATIVE_RE = /pathofexile|grindinggear/i;
const WINE_RE = /wine|crossover|whisky|cxoffice|gameportingtoolkit/i;
const GAME_RE = /path of exile 2/i;
const POE1_RE = /^path of exile\s*$/i;
const BROWSER_RE = /safari|chrome|firefox|chromium|edge|opera|brave|arc|browser/i;

let extraTitle = '';

function norm(s) {
  return String(s == null ? '' : s).trim();
}

function toBuffer(h) {
  if (Buffer.isBuffer(h)) return h;
  if (h instanceof Uint8Array) return Buffer.from(h);
  if (ArrayBuffer.isView(h)) return Buffer.from(h.buffer, h.byteOffset, h.byteLength);
  return Buffer.alloc(0);
}

function windows() {
  try {
    const list = ffi.listWindows();
    return Array.isArray(list) ? list.map(windowInfo) : [];
  } catch (e) {
    return [];
  }
}

function windowInfo(w) {
  w = w || {};
  return {
    pid: Number(w.pid) || 0,
    windowNumber: Number(w.windowNumber) || 0,
    title: norm(w.title || w.name),
    ownerName: norm(w.ownerName || w.owner),
    bundleId: norm(w.bundleId || w.bundleID),
    exePath: norm(w.exePath || w.path),
    className: norm(w.className || w.role),
    layer: Number(w.layer) || 0,
    bounds: w.bounds || w.frame || null,
  };
}

function isBrowser(text) {
  return BROWSER_RE.test(text);
}

function isPoE1(text) {
  return POE1_RE.test(text) && !/2/.test(text);
}

function setExtraTitle(text) {
  extraTitle = norm(text);
  return extraTitle;
}

function matchGameWindow(d) {
  const w = windowInfo(d);
  const title = w.title;
  const exe = w.exePath;
  const owner = w.ownerName;
  const bundle = w.bundleId;

  if (!title && !owner && !bundle && !exe) return false;
  if (isBrowser(title) || isBrowser(exe) || isBrowser(owner) || isBrowser(bundle)) return false;
  if (isPoE1(title) || isPoE1(exe)) return false;

  if (NATIVE_RE.test(owner) || NATIVE_RE.test(bundle)) return true;

  if (WINE_RE.test(owner) || WINE_RE.test(bundle)) {
    if (GAME_RE.test(title) || GAME_RE.test(exe)) return true;
    if (extraTitle && (title === extraTitle || exe === extraTitle ||
        norm(exe).endsWith('/' + extraTitle))) return true;
    return false;
  }

  if (/^path of exile 2\b/i.test(title) && title.length <= 60) return true;

  return !!extraTitle && (title === extraTitle || exe === extraTitle ||
    norm(exe).endsWith('/' + extraTitle));
}

function foregroundHandle() {
  if (!ffi.load()) return null;
  const app = ffi.frontmostApp();
  if (!app || !app.pid) return null;
  const w = windows().find((x) => x.pid === app.pid && x.layer === 0);
  return { pid: app.pid, windowNumber: w ? w.windowNumber : 0 };
}

function windowByHandle(h) {
  if (!h) return null;
  return windows().find((w) => w.pid === h.pid && (h.windowNumber ? w.windowNumber === h.windowNumber : w.layer === 0)) || null;
}

function foregroundInfo() {
  if (!ffi.load()) {
    return { available: false, poeFocused: false, via: '', title: '', className: '' };
  }
  const app = ffi.frontmostApp();
  if (!app || !app.pid) {
    return { available: true, poeFocused: false, via: '', title: '', className: '' };
  }
  const w = windows().find((x) => x.pid === app.pid && x.layer === 0) || null;
  const title = (w && w.title) || app.name || '';
  const className = app.bundleId || app.name || (w && w.ownerName) || '';
  const info = {
    pid: app.pid,
    title,
    ownerName: app.name || (w && w.ownerName) || '',
    bundleId: app.bundleId || '',
    exePath: ffi.pidPath(app.pid),
  };
  const poeFocused = matchGameWindow(info);
  return {
    available: true,
    poeFocused,
    via: poeFocused ? (info.bundleId || info.ownerName || 'darwin') : '',
    title,
    className,
  };
}

function sameWindow(h1, h2) {
  return !!h1 && !!h2 && h1.pid === h2.pid && h1.windowNumber === h2.windowNumber;
}

function restoreForeground(h) {
  if (!ffi.load() || !h || typeof h.pid !== 'number') return false;
  try {
    return !!ffi.activatePid(h.pid);
  } catch (e) {
    return false;
  }
}

function focusGameWindow() {
  if (!ffi.load()) return false;
  const w = windows().find((x) => matchGameWindow(x));
  if (!w) return false;
  try {
    return !!ffi.activatePid(w.pid);
  } catch (e) {
    return false;
  }
}

function gameWindowExists() {
  if (!ffi.load()) return null;
  return windows().some((w) => matchGameWindow(w));
}

function gameClientRect() {
  if (!ffi.load()) return null;
  const list = windows().filter((w) => matchGameWindow(w));
  if (!list.length) return null;
  const h = foregroundHandle();
  const w = list.find((x) => h && x.pid === h.pid && x.windowNumber === h.windowNumber) || list[0];
  const frame = w.bounds || null;
  if (!frame) return null;
  return {
    x: Number(frame.x) || 0,
    y: Number(frame.y) || 0,
    width: Number(frame.width) || 0,
    height: Number(frame.height) || 0,
  };
}

function runningGameFolder() {
  if (!ffi.load()) return '';
  const w = windows().find((x) => matchGameWindow(x));
  if (!w) return '';
  let p = '';
  try {
    p = norm(typeof ffi.pidPath === 'function' ? ffi.pidPath(w.pid) : '');
  } catch (e) {
    p = '';
  }
  if (!p) return '';
  const i = p.indexOf('/Contents/MacOS/');
  if (i > 0) return p.slice(0, i);
  const s = p.lastIndexOf('/');
  return s > 0 ? p.slice(0, s) : '';
}

function handleWindowNumber(h) {
  let num = 0;
  try {
    num = Number(ffi.nsViewToWindowNumber(toBuffer(h))) || 0;
  } catch (e) {
    num = 0;
  }
  return num;
}

function windowZOrder(handles) {
  if (!ffi.load() || !Array.isArray(handles) || !handles.length) return null;
  const list = windows();
  return handles.map((h) => {
    const num = handleWindowNumber(h);
    return list.findIndex((w) => w.windowNumber === num);
  });
}

function gameWindowBelow(handle) {
  if (!ffi.load()) return null;
  const list = windows();
  const num = handleWindowNumber(handle);
  const i = list.findIndex((w) => w.windowNumber === num);
  if (i < 0) return null;
  for (let j = i + 1; j < list.length; j += 1) {
    const w = list[j];
    if (w.pid === process.pid) continue;
    if (Number(w.layer) !== 0) continue;
    return matchGameWindow(w) ? { pid: w.pid, windowNumber: w.windowNumber } : null;
  }
  return null;
}

let watchTimer = null;
let watchLast = null;

function watchForeground(onChange) {
  if (!ffi.load() || typeof onChange !== 'function') return false;
  if (watchTimer) {
    clearInterval(watchTimer);
    watchTimer = null;
  }
  watchTimer = setInterval(() => {
    const h = foregroundHandle();
    const key = h ? h.pid + ':' + h.windowNumber : '';
    if (key !== watchLast) {
      watchLast = key;
      setImmediate(onChange);
    }
  }, 150);
  if (watchTimer && typeof watchTimer.unref === 'function') watchTimer.unref();
  return true;
}

function foregroundGameElevated() {
  return false;
}

function clipboardSequence() {
  if (!ffi.load()) return 0;
  try {
    return Number(ffi.clipboardChangeCount()) || 0;
  } catch (e) {
    return 0;
  }
}

function isAccessibilityTrusted() {
  if (!ffi.load()) return false;
  const f = ffi.isAccessibilityTrusted;
  if (typeof f === 'function') {
    try {
      return !!f();
    } catch (e) {
      return false;
    }
  }
  return !!f;
}

const api = Object.assign({}, keys, {
  setExtraTitle,
  matchGameWindow,
  foregroundInfo,
  foregroundHandle,
  sameWindow,
  restoreForeground,
  focusGameWindow,
  gameWindowExists,
  gameClientRect,
  runningGameFolder,
  windowZOrder,
  gameWindowBelow,
  watchForeground,
  foregroundGameElevated,
  clipboardSequence,
  isAccessibilityTrusted
});

Object.defineProperty(api, 'available', {
  enumerable: true,
  get: () => !!ffi.load(),
});

module.exports = api;
