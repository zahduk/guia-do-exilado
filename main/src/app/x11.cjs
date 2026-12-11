'use strict';
// Linux backend with the same interface as win32.cjs. It talks to the X server (XWayland on Wayland sessions, where
// Proton/Wine games live) through koffi + libX11/libXtst/libXfixes. Same rules as the Windows backend: only the class/title of the
// focused window is read, keys are sent only from ONE player action, nothing touches the game's memory.

const fs = require('node:fs');
const { execFile } = require('node:child_process');

let api = null;

const None = 0;
const SubstructureNotify = 0x80000;
const SubstructureRedirect = 0x100000;
const XA_CARDINAL = 6;
const XA_WINDOW = 33;
const AnyPropertyType = 0;
const XFixesSelectionNotify = 0;
const XFixesSetSelectionOwnerNotifyMask = 1;

function load() {
  if (api !== null) return api;
  api = false;
  if (process.platform !== 'linux' || !process.env.DISPLAY) return api;
  try {
    const koffi = require('koffi');
    const x11 = koffi.load('libX11.so.6');
    const tst = koffi.load('libXtst.so.6');
    const a = {
      koffi,
      XOpenDisplay: x11.func('void* XOpenDisplay(const char* name)'),
      XDefaultRootWindow: x11.func('ulong XDefaultRootWindow(void* d)'),
      XInternAtom: x11.func('ulong XInternAtom(void* d, const char* name, int onlyIfExists)'),
      XGetInputFocus: x11.func('int XGetInputFocus(void* d, _Out_ ulong* focus, _Out_ int* revert)'),
      XQueryTree: x11.func('int XQueryTree(void* d, ulong w, _Out_ ulong* root, _Out_ ulong* parent, _Out_ void** children, _Out_ uint32_t* n)'),
      XGetWindowProperty: x11.func(
        'int XGetWindowProperty(void* d, ulong w, ulong prop, long off, long len, int del, ulong reqType, _Out_ ulong* actType, _Out_ int* actFmt, _Out_ ulong* nItems, _Out_ ulong* after, _Out_ void** data)',
      ),
      XFree: x11.func('int XFree(void* p)'),
      XFlush: x11.func('int XFlush(void* d)'),
      XPending: x11.func('int XPending(void* d)'),
      XNextEvent: x11.func('int XNextEvent(void* d, void* ev)'),
      XQueryKeymap: x11.func('int XQueryKeymap(void* d, _Out_ uint8_t* keys)'),
      XKeysymToKeycode: x11.func('uint8_t XKeysymToKeycode(void* d, ulong sym)'),
      XTranslateCoordinates: x11.func('int XTranslateCoordinates(void* d, ulong src, ulong dst, int x, int y, _Out_ int* ox, _Out_ int* oy, _Out_ ulong* child)'),
      XGetGeometry: x11.func('int XGetGeometry(void* d, ulong w, _Out_ ulong* root, _Out_ int* x, _Out_ int* y, _Out_ uint32_t* wd, _Out_ uint32_t* ht, _Out_ uint32_t* bw, _Out_ uint32_t* depth)'),
      XTestFakeKeyEvent: tst.func('int XTestFakeKeyEvent(void* d, uint32_t keycode, int isPress, ulong delay)'),
    };

    // The default Xlib error handler kills the process (a window can vanish between two calls). Errors raised on OUR
    // connection are swallowed; any other connection (Chromium's own) goes to the handler that was installed before.
    const ErrProto = koffi.proto('int GdeXErrHandler(void* display, void* ev)');
    let prevHandler = null;
    const handler = koffi.register((display, ev) => {
      if (a.dpy && koffi.address(display) === koffi.address(a.dpy)) return 0;
      if (a.dpy2 && koffi.address(display) === koffi.address(a.dpy2)) return 0;
      try {
        return prevHandler ? prevHandler(display, ev) : 0;
      } catch {
        return 0;
      }
    }, koffi.pointer(ErrProto));
    const XSetErrorHandler = x11.func('void* XSetErrorHandler(GdeXErrHandler* h)');
    const prev = XSetErrorHandler(handler);
    prevHandler = prev ? koffi.decode(prev, koffi.pointer(ErrProto)) : null;
    a.errHandlerRef = handler;

    a.dpy = a.XOpenDisplay(null);
    if (!a.dpy) return api;
    api = a;
    a.root = Number(a.XDefaultRootWindow(a.dpy));
    const atom = (n) => Number(a.XInternAtom(a.dpy, n, 0));
    a.atoms = {
      clientList: atom('_NET_CLIENT_LIST'),
      stacking: atom('_NET_CLIENT_LIST_STACKING'),
      wmName: atom('_NET_WM_NAME'),
      utf8: atom('UTF8_STRING'),
      wmClass: atom('WM_CLASS'),
      wmPid: atom('_NET_WM_PID'),
      state: atom('_NET_WM_STATE'),
      hidden: atom('_NET_WM_STATE_HIDDEN'),
      active: atom('_NET_ACTIVE_WINDOW'),
      clipboard: atom('CLIPBOARD'),
    };
    a.clientMessageType = koffi.struct('GdeXClientMessage', {
      type: 'int',
      serial: 'ulong',
      send_event: 'int',
      display: 'void*',
      window: 'ulong',
      message_type: 'ulong',
      format: 'int',
      data: koffi.array('long', 5),
    });
    a.XSendEvent = x11.func('int XSendEvent(void* d, ulong w, int propagate, long mask, GdeXClientMessage* ev)');

    // Clipboard change counter (Windows' GetClipboardSequenceNumber): a second connection counts XFixes selection-owner events.
    try {
      const xf = koffi.load('libXfixes.so.3');
      const dpy2 = a.XOpenDisplay(null);
      const evBase = [0];
      const errBase = [0];
      const q = xf.func('int XFixesQueryExtension(void* d, _Out_ int* ev, _Out_ int* err)');
      if (dpy2 && q(dpy2, evBase, errBase)) {
        const select = xf.func('void XFixesSelectSelectionInput(void* d, ulong w, ulong sel, ulong mask)');
        select(dpy2, a.root, a.atoms.clipboard, XFixesSetSelectionOwnerNotifyMask);
        a.XFlush(dpy2);
        a.dpy2 = dpy2;
        a.xfixesEvent = evBase[0] + XFixesSelectionNotify;
        a.clipSeq = 0;
        a.evBuf = Buffer.alloc(192);
      }
    } catch (err) {
      console.warn('[x11] contador da área de transferência indisponível:', err.message);
    }
  } catch (err) {
    console.warn('[x11] libX11 indisponível, detecção de foco desativada:', process.env.GDE_DEBUG ? err.stack : err.message);
    api = false;
  }
  return api;
}

// ---- properties ----------------------------------------------------------------------------------------------------

/** Returns the raw property bytes (format 8) or an array of numbers (format 16/32), or null. */
function getProp(a, win, prop, type = AnyPropertyType, maxLongs = 1024) {
  const actType = [0];
  const fmt = [0];
  const n = [0];
  const after = [0];
  const data = [null];
  try {
    const rc = a.XGetWindowProperty(a.dpy, win, prop, 0, maxLongs, 0, type, actType, fmt, n, after, data);
    if (rc !== 0 || !data[0] || !n[0]) {
      if (data[0]) a.XFree(data[0]);
      return null;
    }
    const count = Number(n[0]);
    let out;
    if (fmt[0] === 8) out = Buffer.from(a.koffi.decode(data[0], 'uint8_t', count));
    else if (fmt[0] === 16) out = Array.from(a.koffi.decode(data[0], 'uint16_t', count));
    else out = Array.from(a.koffi.decode(data[0], 'unsigned long', count), Number);
    a.XFree(data[0]);
    return out;
  } catch {
    return null;
  }
}

function titleOf(a, win) {
  const b = getProp(a, win, a.atoms.wmName, a.atoms.utf8, 64);
  if (b) return b.toString('utf8');
  const legacy = getProp(a, win, 39 /* XA_WM_NAME */, AnyPropertyType, 64);
  return legacy ? legacy.toString('latin1') : '';
}

/** WM_CLASS = "instance\0class\0". */
function classOf(a, win) {
  const b = getProp(a, win, a.atoms.wmClass, AnyPropertyType, 64);
  if (!b) return { name: '', cls: '' };
  const [name = '', cls = ''] = b.toString('utf8').split('\0');
  return { name, cls };
}

function pidOf(a, win) {
  const p = getProp(a, win, a.atoms.wmPid, XA_CARDINAL, 1);
  return p ? p[0] : 0;
}

/** The focused window can be a child: climbs to the first ancestor that carries WM_CLASS. */
function toplevel(a, win) {
  let w = win;
  for (let i = 0; i < 8 && w && w !== a.root; i++) {
    if (getProp(a, w, a.atoms.wmClass, AnyPropertyType, 1)) return w;
    const root = [0];
    const parent = [0];
    const kids = [null];
    const n = [0];
    if (!a.XQueryTree(a.dpy, w, root, parent, kids, n)) return 0;
    if (kids[0]) a.XFree(kids[0]);
    w = Number(parent[0]);
  }
  return 0;
}

function focusedWindow(a) {
  const f = [0];
  const rev = [0];
  a.XGetInputFocus(a.dpy, f, rev);
  const w = Number(f[0]);
  if (!w || w === 1 /* PointerRoot */ || w === a.root) return 0;
  return toplevel(a, w);
}

function clientList(a, atom = a.atoms.clientList) {
  const list = getProp(a, a.root, atom, XA_WINDOW, 4096);
  if (list && list.length) return list;
  // No EWMH window manager: the root's children are the top-levels.
  const root = [0];
  const parent = [0];
  const kids = [null];
  const n = [0];
  if (!a.XQueryTree(a.dpy, a.root, root, parent, kids, n) || !kids[0]) return [];
  const out = Array.from(a.koffi.decode(kids[0], 'unsigned long', n[0]), Number);
  a.XFree(kids[0]);
  return out;
}

// ---- game matching -------------------------------------------------------------------------------------------------

let extraTitle = '';
function setExtraTitle(text) {
  extraTitle = String(text || '').trim().toLowerCase();
}

const BROWSER_TITLE = /(google chrome|microsoft.{0,2}edge|mozilla firefox|brave|opera|vivaldi|chromium|\barc\b|youtube|twitch|discord|reddit|\bpáginas?\b|\bpages?\b)/i;
const POE_EXE = /^pathofexile(_x64)?(steam|egs)?(_kg)?(\.exe)?$/i;
// Proton windows: WM_CLASS is the Steam app id ("steam_app_2694490") or the .exe name; Wine/Lutris use the .exe name.
const WINE_CLASS = /^(steam_app_\d+|.*\.exe|wine|explorer\.exe|proton)$/i;
const POE2_APPID = 'steam_app_2694490';

function matchGame(name, cls, title) {
  const t = String(title || '');
  if (BROWSER_TITLE.test(t)) return '';
  const isPoeClass = cls === POE2_APPID || POE_EXE.test(name) || (WINE_CLASS.test(cls) && POE_EXE.test(name));
  if (isPoeClass && /path of exile 2/i.test(t)) return 'classe+título';
  if (cls === POE2_APPID) return 'classe+título';
  if (extraTitle && t.toLowerCase().includes(extraTitle)) return 'título do jogador';
  if (/^path of exile 2\b/i.test(t.trim()) && t.length <= 60 && (WINE_CLASS.test(cls) || WINE_CLASS.test(name))) return 'só título';
  if (POE_EXE.test(name) && !/^path of exile\s*$/i.test(t.trim())) return 'executável';
  return '';
}

function describe(a, win) {
  const { name, cls } = classOf(a, win);
  const title = titleOf(a, win);
  const via = matchGame(name, cls, title);
  return { name, cls, title, via };
}

function findGameWindow(a) {
  for (const w of clientList(a)) {
    const d = describe(a, w);
    if (d.via) return w;
  }
  return 0;
}

function gameWindowExists() {
  const a = load();
  if (!a) return null;
  try {
    return findGameWindow(a) !== 0;
  } catch {
    return null;
  }
}

function foregroundInfo() {
  const a = load();
  if (!a) return { available: false, poeFocused: false, title: '', className: '' };
  try {
    const w = focusedWindow(a);
    if (!w) return { available: true, poeFocused: false, title: '', className: '' };
    const d = describe(a, w);
    return { available: true, poeFocused: !!d.via, via: d.via, title: d.title, className: d.name || d.cls };
  } catch {
    return { available: true, poeFocused: false, title: '', className: '' };
  }
}

function foregroundHandle() {
  const a = load();
  if (!a) return null;
  try {
    return focusedWindow(a) || null;
  } catch {
    return null;
  }
}

function sameWindow(h1, h2) {
  return !!h1 && !!h2 && Number(h1) === Number(h2);
}

function activate(a, win) {
  const ev = {
    type: 33, // ClientMessage
    serial: 0,
    send_event: 1,
    display: a.dpy,
    window: win,
    message_type: a.atoms.active,
    format: 32,
    data: [1, 0, 0, 0, 0], // source indication: application
  };
  const rc = a.XSendEvent(a.dpy, a.root, 0, SubstructureRedirect | SubstructureNotify, ev);
  a.XFlush(a.dpy);
  return !!rc;
}

function restoreForeground(h) {
  const a = load();
  if (!a || !h) return false;
  try {
    return activate(a, Number(h));
  } catch {
    return false;
  }
}

function focusGameWindow() {
  const a = load();
  if (!a) return false;
  try {
    const w = findGameWindow(a);
    return !!w && activate(a, w);
  } catch {
    return false;
  }
}

function runningGameFolder() {
  const a = load();
  if (!a) return '';
  try {
    const w = findGameWindow(a);
    const pid = w && pidOf(a, w);
    if (!pid) return '';
    const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'latin1').split('\0').filter(Boolean);
    const exe = cmd.find((c) => /pathofexile[^\\/]*\.exe$/i.test(c)) || cmd[0] || '';
    if (/^[a-z]:\\/i.test(exe) || exe.includes('\\')) {
      // Wine path: "Z:\home\..." is the host's filesystem; other drives live under the prefix (not guessed here).
      if (/^z:/i.test(exe)) return exe.replace(/^z:/i, '').replace(/\\/g, '/').replace(/\/[^/]*$/, '');
    } else if (exe.startsWith('/')) {
      return exe.replace(/\/[^/]*$/, '');
    }
    const cwd = fs.readlinkSync(`/proc/${pid}/cwd`);
    return /path ?of ?exile ?2/i.test(cwd) ? cwd : '';
  } catch {
    return '';
  }
}

/** Client area in screen pixels, or null. */
function gameClientRect() {
  const a = load();
  if (!a) return null;
  try {
    const fg = focusedWindow(a);
    const w = fg && describe(a, fg).via ? fg : findGameWindow(a);
    if (!w || isHidden(a, w)) return null;
    const root = [0];
    const x = [0];
    const y = [0];
    const wd = [0];
    const ht = [0];
    const bw = [0];
    const dp = [0];
    if (!a.XGetGeometry(a.dpy, w, root, x, y, wd, ht, bw, dp)) return null;
    const ox = [0];
    const oy = [0];
    const child = [0];
    if (!a.XTranslateCoordinates(a.dpy, w, a.root, 0, 0, ox, oy, child)) return null;
    return wd[0] > 0 && ht[0] > 0 ? { x: ox[0], y: oy[0], width: wd[0], height: ht[0] } : null;
  } catch {
    return null;
  }
}

function isHidden(a, w) {
  const st = getProp(a, w, a.atoms.state, 4 /* XA_ATOM */, 32);
  return !!st && st.includes(a.atoms.hidden);
}

// The game, only when it is the first visible window under ours (never pulled over another program); null otherwise.
function gameWindowBelow(handle) {
  const a = load();
  if (!a || !handle) return null;
  try {
    const mine = handle.length >= 8 ? Number(handle.readBigUInt64LE(0)) : handle.readUInt32LE(0);
    const stack = clientList(a, a.atoms.stacking); // bottom to top
    const at = stack.indexOf(mine);
    if (at < 0) return null;
    for (let i = at - 1; i >= 0; i--) {
      const w = stack[i];
      if (isHidden(a, w) || pidOf(a, w) === process.pid) continue;
      return describe(a, w).via ? w : null;
    }
  } catch {
    /* not found */
  }
  return null;
}

// Not available: the OBS mirror then draws windows in its own order.
function windowZOrder() {
  return null;
}

// ---- keyboard ------------------------------------------------------------------------------------------------------

const KEYUP = 0x0002;

// Windows virtual-key codes (what the rest of the app speaks) to X keysyms.
const SYM = { 0x08: 0xff08, 0x09: 0xff09, 0x0d: 0xff0d, 0x10: 0xffe1, 0x11: 0xffe3, 0x12: 0xffe9, 0x14: 0xffe5, 0x1b: 0xff1b, 0x20: 0x20, 0x21: 0xff55, 0x22: 0xff56, 0x23: 0xff57, 0x24: 0xff50, 0x25: 0xff51, 0x26: 0xff52, 0x27: 0xff53, 0x28: 0xff54, 0x2d: 0xff63, 0x2e: 0xffff, 0x6b: 0xffab, 0x6d: 0xffad, 0xbb: 0x3d, 0xbd: 0x2d };
// A held modifier can be the left or the right one.
const ALT_SYMS = { 0x10: [0xffe1, 0xffe2], 0x11: [0xffe3, 0xffe4], 0x12: [0xffe9, 0xffea, 0xfe03] };

function keysymOf(vk) {
  if (SYM[vk]) return SYM[vk];
  if (vk >= 0x41 && vk <= 0x5a) return vk + 0x20; // a-z
  if (vk >= 0x30 && vk <= 0x39) return vk; // 0-9
  if (vk >= 0x70 && vk <= 0x87) return 0xffbe + (vk - 0x70); // F1-F24
  if (vk >= 0x60 && vk <= 0x69) return 0xffb0 + (vk - 0x60); // keypad digits
  return 0;
}

function keycodesOf(a, vk) {
  const syms = ALT_SYMS[vk] || [keysymOf(vk)];
  return syms.filter(Boolean).map((s) => a.XKeysymToKeycode(a.dpy, s)).filter(Boolean);
}

function kb(a, vk, flags) {
  const code = keycodesOf(a, vk)[0];
  if (!code) return;
  a.XTestFakeKeyEvent(a.dpy, code, flags & KEYUP ? 0 : 1, 0);
  a.XFlush(a.dpy);
}

function isKeyDown(vk) {
  const a = load();
  if (!a) return false;
  try {
    const map = new Uint8Array(32);
    a.XQueryKeymap(a.dpy, map);
    return keycodesOf(a, vk).some((c) => (map[c >> 3] & (1 << (c & 7))) !== 0);
  } catch {
    return false;
  }
}

const MOD_VK = { ctrl: 0x11, control: 0x11, alt: 0x12, shift: 0x10 };
const VK_SHIFT = 0x10;
const VK_CTRL = 0x11;

function vkOf(token) {
  const t = String(token).trim();
  const low = t.toLowerCase();
  if (MOD_VK[low]) return MOD_VK[low];
  if (/^[a-z]$/i.test(t)) return t.toUpperCase().charCodeAt(0);
  if (/^[0-9]$/.test(t)) return t.charCodeAt(0);
  const f = /^f(\d{1,2})$/i.exec(t);
  if (f && Number(f[1]) >= 1 && Number(f[1]) <= 24) return 0x70 + Number(f[1]) - 1;
  const num = /^num([0-9])$/.exec(low);
  if (num) return 0x60 + Number(num[1]);
  const map = { space: 0x20, tab: 0x09, enter: 0x0d, return: 0x0d, backspace: 0x08, delete: 0x2e, insert: 0x2d, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, up: 0x26, down: 0x28, left: 0x25, right: 0x27, capslock: 0x14 };
  const extra = { '=': 0xbb, plus: 0xbb, '-': 0xbd, minus: 0xbd, numadd: 0x6b, numsub: 0x6d };
  return map[low] || extra[low] || 0;
}

function modifiersOf(accelerator) {
  return String(accelerator || '')
    .split('+')
    .map((x) => x.trim().toLowerCase())
    .filter((x) => x === 'ctrl' || x === 'control' || x === 'alt' || x === 'shift')
    .map((x) => (x === 'control' ? 'ctrl' : x));
}

// OMNIKEY: ONE Ctrl+Alt+C per key press, only with PoE2 in front.
let copyBusy = false;
function sendAdvancedCopy() {
  const a = load();
  if (!a) return false;
  if (copyBusy) return false;
  copyBusy = true;
  setTimeout(() => {
    copyBusy = false;
  }, 260);
  const VK_MENU = 0x12;
  const VK_C = 0x43;
  kb(a, VK_CTRL, 0);
  setTimeout(() => kb(a, VK_MENU, 0), 8);
  setTimeout(() => kb(a, VK_C, 0), 16);
  setTimeout(() => kb(a, VK_C, KEYUP), 28);
  setTimeout(() => kb(a, VK_MENU, KEYUP), 48);
  setTimeout(() => kb(a, VK_CTRL, KEYUP), 58);
  setTimeout(() => {
    if (!isKeyDown(VK_MENU)) kb(a, VK_MENU, KEYUP);
    if (!isKeyDown(VK_CTRL)) kb(a, VK_CTRL, KEYUP);
  }, 110);
  return true;
}

const COPY_MODS_HOLD_MS = 50;

function copyItemForPrice(accelerator) {
  const a = load();
  if (!a) return false;
  const tokens = String(accelerator || '').split('+').map((x) => x.trim()).filter(Boolean);
  for (const t of tokens) {
    if (MOD_VK[t.toLowerCase()]) continue;
    const vk = vkOf(t);
    if (vk) kb(a, vk, KEYUP);
  }
  if (isKeyDown(VK_SHIFT)) kb(a, VK_SHIFT, KEYUP);
  const need = [VK_CTRL, 0x12].filter((vk) => !isKeyDown(vk));
  for (const vk of need) kb(a, vk, 0);
  kb(a, 0x43, 0);
  kb(a, 0x43, KEYUP);
  if (need.length) {
    setTimeout(() => {
      for (const vk of [...need].reverse()) kb(a, vk, KEYUP);
    }, COPY_MODS_HOLD_MS);
  }
  return true;
}

const RELEASE_POLL_MS = 10;
const BUSY_RETRY_MS = 400;
const COPY_WAIT_MS = 1500;
const COPY_HOLD_MAX_MS = 10000;
let releaseWait = null;
let releaseId = 0;

function cancelCopyAfterRelease(id) {
  if (id !== undefined && id !== releaseId) return;
  if (releaseWait) clearInterval(releaseWait);
  releaseWait = null;
}

function copyItemAfterRelease(accelerator, onSent, canSend = () => true) {
  if (!load()) return 0;
  const tokens = String(accelerator || '').split('+').map((x) => x.trim()).filter(Boolean);
  const letter = vkOf(tokens.filter((t) => !MOD_VK[t.toLowerCase()]).pop() || '');
  const mods = modifiersOf(accelerator).map((m) => MOD_VK[m]);
  cancelCopyAfterRelease();
  const id = ++releaseId;
  const started = Date.now();
  let releasedAt = 0;
  releaseWait = setInterval(() => {
    const now = Date.now();
    if (!releasedAt) {
      if (letter && isKeyDown(letter) && now - started < COPY_HOLD_MAX_MS) return;
      releasedAt = now;
    }
    if (!canSend()) return cancelCopyAfterRelease();
    const a = load();
    for (const vk of [...mods].reverse()) if (isKeyDown(vk)) kb(a, vk, KEYUP);
    if (sendAdvancedCopy()) {
      cancelCopyAfterRelease();
      if (onSent) onSent();
    } else if (now - releasedAt > BUSY_RETRY_MS) cancelCopyAfterRelease();
  }, RELEASE_POLL_MS);
  return id;
}

function copyDeadline(pending, accelerator, now = Date.now()) {
  const keys = String(accelerator || '').split('+').map((t) => vkOf(t)).filter(Boolean);
  const held = keys.some((vk) => isKeyDown(vk));
  if (held && now - pending.since < COPY_HOLD_MAX_MS) return Math.max(pending.until, now + COPY_WAIT_MS);
  return pending.until;
}

// CHAT MACRO: Enter, Ctrl+V, Enter. One player key = one message, only with PoE2 in front.
function sendChatPaste(heldAccelerator = '') {
  const a = load();
  if (!a) return false;
  const VK_RETURN = 0x0d;
  const VK_V = 0x56;
  for (const m of modifiersOf(heldAccelerator)) kb(a, MOD_VK[m], KEYUP);
  kb(a, VK_RETURN, 0);
  kb(a, VK_RETURN, KEYUP);
  kb(a, VK_CTRL, 0);
  kb(a, VK_V, 0);
  kb(a, VK_V, KEYUP);
  kb(a, VK_CTRL, KEYUP);
  kb(a, VK_RETURN, 0);
  kb(a, VK_RETURN, KEYUP);
  return true;
}

// Increments on each copy, even a repeated one (XFixes selection-owner notifications on CLIPBOARD); null = unavailable.
function clipboardSequence() {
  const a = load();
  if (!a || !a.dpy2) return null;
  try {
    while (a.XPending(a.dpy2) > 0) {
      a.XNextEvent(a.dpy2, a.evBuf);
      if (a.evBuf.readInt32LE(0) === a.xfixesEvent) a.clipSeq++;
    }
    return a.clipSeq;
  } catch {
    return null;
  }
}

// X has no system-wide setting that is cheap to read; the usual default is 500 ms (the callers only need the order of magnitude).
function keyRepeatDelayMs() {
  return 500;
}

function sendKeyTap(vk) {
  const a = load();
  if (!a) return false;
  kb(a, vk, 0);
  kb(a, vk, KEYUP);
  return true;
}

function sendCtrlTap(vk) {
  const a = load();
  if (!a) return false;
  kb(a, VK_CTRL, 0);
  kb(a, vk, 0);
  kb(a, vk, KEYUP);
  kb(a, VK_CTRL, KEYUP);
  return true;
}

// There is no focus-change hook without a second event loop: a cheap poll of the focused window id (a single X round trip).
let fgTimer = null;
function watchForeground(onChange) {
  const a = load();
  if (!a) return false;
  if (fgTimer) return true;
  let last = 0;
  fgTimer = setInterval(() => {
    let cur = 0;
    try {
      const f = [0];
      a.XGetInputFocus(a.dpy, f, [0]);
      cur = Number(f[0]);
    } catch {
      return;
    }
    if (cur !== last) {
      last = cur;
      setImmediate(onChange);
    }
  }, 40);
  fgTimer.unref?.();
  return true;
}

// No elevation concept to warn about.
function foregroundGameElevated() {
  return false;
}

module.exports = { runningGameFolder, copyItemAfterRelease, cancelCopyAfterRelease, sameWindow, gameWindowBelow, gameClientRect, windowZOrder, watchForeground, setExtraTitle, foregroundHandle, restoreForeground, focusGameWindow, copyItemForPrice, copyDeadline, COPY_WAIT_MS, modifiersOf, foregroundInfo, foregroundGameElevated, gameWindowExists, sendAdvancedCopy, clipboardSequence, sendChatPaste, isKeyDown, keyRepeatDelayMs, vkOf, sendKeyTap, sendCtrlTap };
