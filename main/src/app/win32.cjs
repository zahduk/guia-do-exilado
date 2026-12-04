'use strict';
/**
 * Foreground window detection (read only).
 *
 * Security / anti-cheat:
 *  - To know whether the game is focused it uses GetForegroundWindow + GetClassNameW + GetWindowTextW (user32): the same kind of
 *    query any taskbar or screen recorder makes.
 *  - The ONLY exception (last resort, only when class and title do not recognize the game): reads the executable name of the
 *    foreground window with OpenProcess + PROCESS_QUERY_LIMITED_INFORMATION (the Task Manager right; author's decision
 *    on 2026-11-29, like PoE Overlay). No memory reads or writes, no injection; the handle is closed right away.
 *  - Keys sent (keybd_event), all from ONE player action and only with PoE2 focused: omnikey and price check
 *    (Ctrl+Alt+C), chat macros/hideout (Enter, Ctrl+V, Enter), quick regex menu (Ctrl+F and Ctrl+V) and the forwarded ESC.
 */

let api = null;

function load() {
  if (api !== null) return api;
  api = false;
  if (process.platform !== 'win32') return api;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    api = {
      koffi,
      GetForegroundWindow: user32.func('void* __stdcall GetForegroundWindow()'),
      GetClassNameW: user32.func('int __stdcall GetClassNameW(void* hWnd, _Out_ uint16_t* buf, int max)'),
      GetWindowTextW: user32.func('int __stdcall GetWindowTextW(void* hWnd, _Out_ uint16_t* buf, int max)'),
      SetForegroundWindow: user32.func('bool __stdcall SetForegroundWindow(void* hWnd)'),
      GetClipboardSequenceNumber: user32.func('uint32_t __stdcall GetClipboardSequenceNumber()'),
      GetAsyncKeyState: user32.func('int16_t __stdcall GetAsyncKeyState(int vKey)'),
      keybd_event: user32.func('void __stdcall keybd_event(uint8_t vk, uint8_t scan, uint32_t flags, uintptr_t extra)'),
      MapVirtualKeyW: user32.func('uint32_t __stdcall MapVirtualKeyW(uint32_t code, uint32_t mapType)'),
      GetWindowThreadProcessId: user32.func('uint32_t __stdcall GetWindowThreadProcessId(void* hWnd, _Out_ uint32_t* pid)'),
      FindWindowW: user32.func('void* __stdcall FindWindowW(str16 cls, str16 title)'),
    };
    // Last resort detection (executable name). If it fails, the other strategies still apply.
    try {
      const kernel32 = koffi.load('kernel32.dll');
      api.OpenProcess = kernel32.func('void* __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)');
      api.CloseHandle = kernel32.func('bool __stdcall CloseHandle(void* h)');
      api.GetCurrentProcess = kernel32.func('void* __stdcall GetCurrentProcess()');
      api.QueryFullProcessImageNameW = kernel32.func('bool __stdcall QueryFullProcessImageNameW(void* h, uint32_t flags, _Out_ uint16_t* buf, _Inout_ uint32_t* size)');
    } catch (err) {
      console.warn('[win32] consulta do executável indisponível:', err.message);
    }
    // Only to warn "the game runs as administrator": reads the token elevation bit (TOKEN_QUERY), nothing else.
    try {
      const advapi32 = koffi.load('advapi32.dll');
      api.OpenProcessToken = advapi32.func('bool __stdcall OpenProcessToken(void* process, uint32_t access, _Out_ uintptr_t* token)');
      api.GetTokenInformation = advapi32.func('bool __stdcall GetTokenInformation(uintptr_t token, int cls, _Out_ uint32_t* info, uint32_t len, _Out_ uint32_t* ret)');
      api.CloseHandleN = koffi.load('kernel32.dll').func('bool __stdcall CloseHandle(uintptr_t h)');
    } catch (err) {
      console.warn('[win32] consulta de elevação indisponível:', err.message);
    }
  } catch (err) {
    console.warn('[win32] koffi indisponível, detecção de foco desativada:', err.message);
  }
  return api;
}

/** Presses/releases a key sending the virtual code AND the scancode (like a real keyboard). */
function kb(a, vk, flags) {
  let scan = 0;
  try {
    scan = a.MapVirtualKeyW(vk, 0) & 0xff;
  } catch {
    scan = 0;
  }
  a.keybd_event(vk, scan, flags, 0);
}

function readWide(fn, hwnd) {
  const buf = new Uint16Array(256);
  const len = fn(hwnd, buf, buf.length);
  return len > 0 ? String.fromCharCode(...buf.subarray(0, len)) : '';
}

/** Extra text (chosen by the player) that counts as the game when it shows up in the window title. */
let extraTitle = '';
function setExtraTitle(text) {
  extraTitle = String(text || '').trim().toLowerCase();
}

/**
 * Several ways to recognize the game window, from the strictest to the most tolerant (like EE2, Awakened
 * PoE Trade and PoE Overlay). Only reads class and title of the foreground window; never opens the game process.
 * @returns {string} name of the strategy that matched, or '' if it is not the game
 */
const BROWSER_TITLE = /(google chrome|microsoft.{0,2}edge|mozilla firefox|brave|opera|vivaldi|chromium|\barc\b|youtube|twitch|discord|reddit|\bpáginas?\b|\bpages?\b)/i;

function matchGame(className, title) {
  const t = String(title || '');
  const isPoeClass = className === 'POEWindowClass';
  if (isPoeClass && /path of exile 2/i.test(t)) return 'classe+título';
  // Title chosen by the player (Settings): valid for any class.
  if (extraTitle && t.toLowerCase().includes(extraTitle) && !BROWSER_TITLE.test(t)) return 'título do jogador';
  // PoE2 title on another window class (GeForce NOW, streaming, other clients).
  // A browser/video tab with the game name in the title (e.g. "Path of Exile 2 1.0: ... - YouTube - Microsoft Edge") is NOT the game:
  // the game title is short and has no browser brand.
  if (/^path of exile 2\b/i.test(t.trim()) && t.length <= 60 && !BROWSER_TITLE.test(t)) return 'só título';
  // PoE class with an unexpected title (e.g. translated or empty). PoE1 is called just "Path of Exile".
  if (isPoeClass && !/^path of exile\s*$/i.test(t.trim())) return 'só classe';
  return '';
}

/** Client executable names (Standalone, Steam, Epic; same list as PoE Overlay). */
const POE_EXE = /^pathofexile(_x64)?(steam|egs)?(_kg)?\.exe$/i;
const exeCache = new Map();

/**
 * Path of the executable that owns the window, only to recognize the game (last resort).
 * Opens the process ONCE per window, with the minimum query right (PROCESS_QUERY_LIMITED_INFORMATION,
 * the same as Task Manager): no memory reads, no writes, and closes right away. Cached.
 */
function exePathOf(a, hwnd) {
  if (!a.OpenProcess || !a.QueryFullProcessImageNameW) return '';
  const pidBuf = [0];
  a.GetWindowThreadProcessId(hwnd, pidBuf);
  const pid = pidBuf[0];
  if (!pid) return '';
  const key = String(pid);
  if (exeCache.has(key)) return exeCache.get(key);
  let out = '';
  const h = a.OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
  if (h) {
    try {
      const buf = new Uint16Array(520);
      const size = [buf.length];
      if (a.QueryFullProcessImageNameW(h, 0, buf, size)) out = String.fromCharCode(...buf.subarray(0, size[0]));
    } catch {
      out = '';
    } finally {
      a.CloseHandle(h);
    }
  }
  if (exeCache.size > 200) exeCache.clear();
  exeCache.set(key, out);
  return out;
}

const elevCache = new Map();
let selfElev = null;

/** Token elevation bit of a process (handle already open). null = could not read it. */
function tokenElevated(a, proc) {
  const tok = [0];
  if (!a.OpenProcessToken(proc, 0x0008, tok) || !tok[0]) return null; // TOKEN_QUERY
  try {
    const info = [0];
    const ret = [0];
    return a.GetTokenInformation(tok[0], 20, info, 4, ret) ? info[0] !== 0 : null; // TokenElevation
  } finally {
    a.CloseHandleN(tok[0]);
  }
}

/**
 * Does the game run as administrator while the Guide does not? In that case Windows does not deliver global keys to the Guide.
 * Uses the same limited handle as the executable name (PROCESS_QUERY_LIMITED_INFORMATION) and reads only the token elevation bit.
 * If Windows denies even the game token, it is a sign of a more privileged process. Once per process (cached).
 */
function gameElevatedOver(a, hwnd) {
  if (!a.OpenProcess || !a.OpenProcessToken || !a.GetTokenInformation || !a.CloseHandleN || !a.GetCurrentProcess) return false;
  const pidBuf = [0];
  a.GetWindowThreadProcessId(hwnd, pidBuf);
  const pid = pidBuf[0];
  if (!pid) return false;
  if (elevCache.has(pid)) return elevCache.get(pid);
  let out = false;
  let decided = false;
  try {
    if (selfElev === null) selfElev = tokenElevated(a, a.GetCurrentProcess()) === true;
    if (!selfElev) {
      const h = a.OpenProcess(0x1000, false, pid);
      if (h) {
        try {
          const e = tokenElevated(a, h);
          out = e === null ? true : e; // denied when reading the token = more privileged than the Guide
          decided = true;
        } finally {
          a.CloseHandle(h);
        }
      }
    }
  } catch {
    out = false;
  }
  if (selfElev || decided) {
    // A transient error when opening the process does not stay cached.
    if (elevCache.size > 50) elevCache.clear();
    elevCache.set(pid, out);
  }
  return out;
}

/** By executable name: PathOfExile*.exe (PoE1 is excluded by the "Path of Exile" title or by the folder). */
function matchByExe(a, hwnd, title) {
  const full = exePathOf(a, hwnd);
  if (!full) return '';
  const name = full.split(/[\\/]/).pop();
  if (!POE_EXE.test(name)) return '';
  if (/path of exile 2/i.test(full) || /path of exile 2/i.test(title)) return 'executável';
  return /^path of exile\s*$/i.test(String(title).trim()) ? '' : 'executável';
}

/**
 * Is there a game window open (even unfocused)? Only looks for the window by the "POEWindowClass" class (FindWindowW, user32):
 * the same class/title read query; does not open the process. Used for the "game not found" warning.
 * null = could not check (no warning).
 */
function gameWindowExists() {
  const a = load();
  if (!a || !a.FindWindowW) return null;
  try {
    return !!a.FindWindowW('POEWindowClass', null);
  } catch {
    return null;
  }
}

/**
 * @returns {{ available: boolean, poeFocused: boolean, via: string, title: string, className: string }}
 */
function foregroundInfo() {
  const a = load();
  // Fails closed: without focus detection nothing counts as the game (no keys sent, no clipboard read outside PoE2).
  if (!a) return { available: false, poeFocused: false, title: '', className: '' };
  try {
    const hwnd = a.GetForegroundWindow();
    if (!hwnd) return { available: true, poeFocused: false, title: '', className: '' };
    const className = readWide(a.GetClassNameW, hwnd);
    const title = readWide(a.GetWindowTextW, hwnd);
    // The PoE client uses the POEWindowClass class; the PoE2 title is "Path of Exile 2".
    const via = matchGame(className, title) || matchByExe(a, hwnd, title);
    return { available: true, poeFocused: !!via, via: via || '', title, className, gameElevated: !!via && gameElevatedOver(a, hwnd) };
  } catch {
    return { available: true, poeFocused: false, title: '', className: '' };
  }
}

/**
 * OMNIKEY (CapsLock by default, can be turned off): sends ONE Ctrl+Alt+C to copy the item under the cursor,
 * exactly what the player would do by hand. It is a local client action (copying text), not a server
 * action, and happens once per key press — the same approach as Exile-UI and
 * Awakened PoE Trade. Only called with PoE2 in the foreground.
 */
let copyBusy = false;
function sendAdvancedCopy() {
  const a = load();
  if (!a) return false;
  // A held key repeats the hotkey: ignored while the previous copy is still finishing (overlapping sequences leave Alt stuck).
  if (copyBusy) return false;
  copyBusy = true;
  const VK_CONTROL = 0x11;
  const VK_MENU = 0x12;
  const VK_C = 0x43;
  const KEYUP = 0x0002;
  kb(a, VK_CONTROL, 0);
  setTimeout(() => kb(a, VK_MENU, 0), 8);
  setTimeout(() => kb(a, VK_C, 0), 16);
  setTimeout(() => kb(a, VK_C, KEYUP), 28);
  // Delayed release, in reverse order: Alt first, then Ctrl.
  setTimeout(() => kb(a, VK_MENU, KEYUP), 48);
  setTimeout(() => kb(a, VK_CONTROL, KEYUP), 58);
  // Safety: if the player is not holding Ctrl/Alt, release again (does nothing if they were already up).
  setTimeout(() => {
    if (!isKeyDown(VK_MENU)) kb(a, VK_MENU, KEYUP);
    if (!isKeyDown(VK_CONTROL)) kb(a, VK_CONTROL, KEYUP);
  }, 110);
  setTimeout(() => {
    copyBusy = false;
  }, 260);
  return true;
}

const MOD_VK = { ctrl: 0x11, control: 0x11, alt: 0x12, shift: 0x10 };

/** Virtual key code of a piece of an Electron accelerator ("Ctrl", "D", "F7", "Space"...). */
function vkOf(token) {
  const t = String(token).trim();
  const low = t.toLowerCase();
  if (MOD_VK[low]) return MOD_VK[low];
  if (/^[a-z]$/i.test(t)) return t.toUpperCase().charCodeAt(0);
  if (/^[0-9]$/.test(t)) return t.charCodeAt(0);
  const f = /^f(\d{1,2})$/i.exec(t);
  if (f && Number(f[1]) >= 1 && Number(f[1]) <= 24) return 0x70 + Number(f[1]) - 1;
  const map = { space: 0x20, tab: 0x09, enter: 0x0d, return: 0x0d, backspace: 0x08, delete: 0x2e, insert: 0x2d, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, up: 0x26, down: 0x28, left: 0x25, right: 0x27, capslock: 0x14 };
  return map[low] || 0;
}

/** Which modifiers (ctrl/alt/shift) the hotkey has. */
function modifiersOf(accelerator) {
  return String(accelerator || '')
    .split('+')
    .map((x) => x.trim().toLowerCase())
    .filter((x) => x === 'ctrl' || x === 'control' || x === 'alt' || x === 'shift')
    .map((x) => (x === 'control' ? 'ctrl' : x));
}

/**
 * COPY THE ITEM for the price check (once per player key), like Exiled Exchange 2:
 *  1. releases the hotkey keys (the game does not see "Ctrl+D" or keep a key stuck);
 *  2. presses Ctrl+Alt (only the ones the player is not already holding, if `keep`) and taps C;
 *  3. 10 ms later releases what it pressed (the game sometimes ignores an immediate release).
 * @param accelerator hotkey used by the player (e.g. "Ctrl+Alt+D")
 * @param keep if true, keeps the modifiers the player holds ("auto-close" mode: holding Ctrl keeps the window)
 */
function copyItemForPrice(accelerator, keep) {
  const a = load();
  if (!a) return false;
  const KEYUP = 0x0002;
  const held = new Set(modifiersOf(accelerator));
  const tokens = String(accelerator || '').split('+').map((x) => x.trim()).filter(Boolean);
  // 1) release the hotkey keys (the letter always; the modifiers only if they are not to be kept)
  for (const t of [...tokens].reverse()) {
    const vk = vkOf(t);
    if (!vk) continue;
    const isMod = !!MOD_VK[t.toLowerCase()];
    if (isMod && keep) continue;
    kb(a, vk, KEYUP);
  }
  // 2) modifiers needed for the advanced text (Ctrl+Alt)
  const need = [0x11, 0x12].filter((vk) => !(keep && ((vk === 0x11 && held.has('ctrl')) || (vk === 0x12 && held.has('alt')))));
  for (const vk of need) kb(a, vk, 0);
  kb(a, 0x43, 0);
  kb(a, 0x43, KEYUP);
  // 3) release after a short delay
  setTimeout(() => {
    for (const vk of [...need].reverse()) kb(a, vk, KEYUP);
  }, 10);
  return true;
}

let compareCopyBusy = false;
/**
 * Copy item for PoB2 comparison (e.g. from Shift+C):
 * releases the shortcut keys and sends a single Ctrl+Alt+C with safe modifier release.
 * @param {string} accelerator
 */
function copyItemForCompare(accelerator) {
  const a = load();
  if (!a || compareCopyBusy) return false;
  compareCopyBusy = true;
  const KEYUP = 0x0002;
  const VK_CONTROL = 0x11;
  const VK_MENU = 0x12;
  const VK_C = 0x43;
  const tokens = String(accelerator || '').split('+').map((x) => x.trim()).filter(Boolean);
  for (const t of [...tokens].reverse()) {
    const vk = vkOf(t);
    if (vk) kb(a, vk, KEYUP);
  }
  kb(a, VK_CONTROL, 0);
  setTimeout(() => kb(a, VK_MENU, 0), 8);
  setTimeout(() => kb(a, VK_C, 0), 16);
  setTimeout(() => kb(a, VK_C, KEYUP), 28);
  setTimeout(() => kb(a, VK_MENU, KEYUP), 44);
  setTimeout(() => kb(a, VK_CONTROL, KEYUP), 54);
  setTimeout(() => {
    if (!isKeyDown(VK_MENU)) kb(a, VK_MENU, KEYUP);
    if (!isKeyDown(VK_CONTROL)) kb(a, VK_CONTROL, KEYUP);
  }, 95);
  setTimeout(() => {
    compareCopyBusy = false;
  }, 240);
  return true;
}

/** Remembers the foreground window (to give focus back to it later). */
function foregroundHandle() {
  const a = load();
  if (!a) return null;
  try {
    return a.GetForegroundWindow() || null;
  } catch {
    return null;
  }
}

/** Gives focus back to a remembered window (like an Alt+Tab back to the game, after typing in the price window). */
function restoreForeground(hwnd) {
  const a = load();
  if (!a || !hwnd) return false;
  try {
    return !!a.SetForegroundWindow(hwnd);
  } catch {
    return false;
  }
}

/**
 * CHAT MACRO (only with a hotkey set by the player): Enter, Ctrl+V, Enter — opens the chat, pastes the
 * command the app put in the clipboard and sends it. One player key = one message,
 * as Exile-UI does. Only called with PoE2 in the foreground.
 */
function sendChatPaste(heldAccelerator = '') {
  const a = load();
  if (!a) return false;
  const VK_RETURN = 0x0d;
  const VK_CONTROL = 0x11;
  const VK_V = 0x56;
  const KEYUP = 0x0002;
  // The hotkey's own modifiers may still be held: release them first, or the game gets Alt+Enter / Ctrl+Alt+V.
  for (const m of modifiersOf(heldAccelerator)) kb(a, MOD_VK[m], KEYUP);
  kb(a, VK_RETURN, 0);
  kb(a, VK_RETURN, KEYUP);
  kb(a, VK_CONTROL, 0);
  kb(a, VK_V, 0);
  kb(a, VK_V, KEYUP);
  kb(a, VK_CONTROL, KEYUP);
  kb(a, VK_RETURN, 0);
  kb(a, VK_RETURN, KEYUP);
  return true;
}

/** Number Windows increments on each copy (detects even the same copy repeated). */
function clipboardSequence() {
  const a = load();
  if (!a) return null;
  try {
    return a.GetClipboardSequenceNumber();
  } catch {
    return null;
  }
}

/**
 * Only READS whether a key is pressed right now (does not capture or block it: the game receives it normally).
 * Used for "hold ESC to open the Guide over the game".
 */
function isKeyDown(vk) {
  const a = load();
  if (!a) return false;
  try {
    return (a.GetAsyncKeyState(vk) & 0x8000) !== 0;
  } catch {
    return false;
  }
}

/**
 * Forwards to the game ONE key the player pressed (used by ESC: a quick tap
 * passes to the game normally; holding opens the Guide). Creates no new actions in the game.
 */
function sendKeyTap(vk) {
  const a = load();
  if (!a) return false;
  kb(a, vk, 0);
  kb(a, vk, 0x0002);
  return true;
}

/**
 * Ctrl + one key (e.g. Ctrl+F and Ctrl+V in the vendor search). Only called after the
 * player picks a search in the quick menu: one choice = this pair of keys in the interface.
 */
function sendCtrlTap(vk) {
  const a = load();
  if (!a) return false;
  const VK_CONTROL = 0x11;
  const KEYUP = 0x0002;
  kb(a, VK_CONTROL, 0);
  kb(a, vk, 0);
  kb(a, vk, KEYUP);
  kb(a, VK_CONTROL, KEYUP);
  return true;
}

module.exports = { setExtraTitle, foregroundHandle, restoreForeground, copyItemForPrice, copyItemForCompare, modifiersOf, foregroundInfo, gameWindowExists, sendAdvancedCopy, clipboardSequence, sendChatPaste, isKeyDown, sendKeyTap, sendCtrlTap };
