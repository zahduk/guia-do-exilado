'use strict';

const ffi = require('./darwin-ffi.cjs');

const COPY_WAIT_MS = 1500;
const COPY_HOLD_MAX_MS = 10000;
const BUSY_MS = 260;

const VK = {
  ctrl: 0x11, alt: 0x12, shift: 0x10, space: 0x20, tab: 0x09,
  enter: 0x0D, backspace: 0x08, del: 0x2E, insert: 0x2D,
  home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22,
  up: 0x26, down: 0x28, left: 0x25, right: 0x27, capslock: 0x14,
  equal: 0xBB, minus: 0xBD, numadd: 0x6B, numsub: 0x6D
};

const VK_TO_CG = {
  0x41: 0x00, 0x42: 0x0B, 0x43: 0x08, 0x44: 0x0D, 0x45: 0x0E,
  0x46: 0x0F, 0x47: 0x11, 0x48: 0x20, 0x49: 0x22, 0x4A: 0x09,
  0x4B: 0x0B, 0x4C: 0x0C, 0x4D: 0x0F, 0x4E: 0x0E, 0x4F: 0x0D,
  0x50: 0x01, 0x51: 0x02, 0x52: 0x03, 0x53: 0x05, 0x54: 0x04,
  0x55: 0x22, 0x56: 0x09, 0x57: 0x0D, 0x58: 0x08, 0x59: 0x0E,
  0x5A: 0x0C,
  0x30: 0x1D, 0x31: 0x12, 0x32: 0x13, 0x33: 0x14, 0x34: 0x15,
  0x35: 0x17, 0x36: 0x16, 0x37: 0x18, 0x38: 0x19, 0x39: 0x1A,
  0x70: 0x7A, 0x71: 0x78, 0x72: 0x63, 0x73: 0x76, 0x74: 0x60,
  0x75: 0x61, 0x76: 0x62, 0x77: 0x64, 0x78: 0x65, 0x79: 0x6D,
  0x7A: 0x67, 0x7B: 0x6F, 0x7C: 0x69, 0x7D: 0x6B, 0x7E: 0x71,
  0x7F: 0x1F,
  0x08: 0x33, 0x09: 0x30, 0x0D: 0x24, 0x20: 0x31, 0x2E: 0x75,
  0x2D: 0x72, 0x24: 0x73, 0x23: 0x77, 0x21: 0x74, 0x22: 0x79,
  0x25: 0x7B, 0x27: 0x7C, 0x26: 0x7E, 0x28: 0x7D, 0x14: 0x39,
  0xBB: 0x18, 0xBD: 0x1B, 0x6B: 0x18, 0x6D: 0x1B,
  0x10: 0x38, 0x11: 0x3B, 0x12: 0x3A
};

const CG = {
  LEFT_SHIFT: 0x38, LEFT_CONTROL: 0x3B, LEFT_OPTION: 0x3A,
  RIGHT_SHIFT: 0x3C, RIGHT_CONTROL: 0x3E, RIGHT_OPTION: 0x3D
};

const KCG = {
  KEY_DOWN: 0xA, KEY_UP: 0xB,
  FLAG_MASK_COMMAND: 0x00080100,
  FLAG_MASK_CONTROL: 0x00040000,
  FLAG_MASK_OPTION: 0x00080000,
  FLAG_MASK_SHIFT: 0x00020000
};

function vkOf(token) {
  const t = String(token || '').toLowerCase().trim();
  if (t === 'ctrl' || t === 'control') return VK.ctrl;
  if (t === 'alt' || t === 'option' || t === 'menu') return VK.alt;
  if (t === 'shift' || t === 'caps') return VK.shift;
  if (t === ' ' || t === 'space' || t === 'bar') return VK.space;
  if (t === 'tab') return VK.tab;
  if (t === 'enter' || t === 'return') return VK.enter;
  if (t === 'backspace') return VK.backspace;
  if (t === 'delete' || t === 'del') return VK.del;
  if (t === 'insert' || t === 'ins') return VK.insert;
  if (t === 'home') return VK.home;
  if (t === 'end') return VK.end;
  if (t === 'pageup' || t === 'pgup') return VK.pageup;
  if (t === 'pagedown' || t === 'pgdn') return VK.pagedown;
  if (t === 'up') return VK.up;
  if (t === 'down') return VK.down;
  if (t === 'left') return VK.left;
  if (t === 'right') return VK.right;
  if (t === 'capslock' || t === 'caps') return VK.capslock;
  if (t === '=' || t === 'plus' || t === 'equal') return VK.equal;
  if (t === '-' || t === 'minus') return VK.minus;
  if (t === 'numadd' || t === 'numadd') return VK.numadd;
  if (t === 'numsub' || t === 'numsub') return VK.numsub;
  if (t.length === 1) {
    const c = t.toUpperCase();
    if (c >= 'A' && c <= 'Z') return c.charCodeAt(0);
    if (c >= '0' && c <= '9') return c.charCodeAt(0);
  }
  return 0;
}

function modifiersOf(accelerator) {
  const out = [];
  const parts = String(accelerator || '').toLowerCase().split(/[+\- ]+/).filter(Boolean);
  for (const p of parts) {
    if (p === 'ctrl' || p === 'control') out.push('ctrl');
    else if (p === 'alt' || p === 'option') out.push('alt');
    else if (p === 'shift' || p === 'caps') out.push('shift');
  }
  return out;
}

function keyRepeatDelayMs() {
  return 500;
}

let copyBusy = false;
let copyTimer = null;

function copyDeadline(pending, accelerator, now = Date.now()) {
  const deadline = now + COPY_WAIT_MS;
  if (!pending) return deadline;
  const keys = modifiersOf(accelerator);
  if (keys.includes('ctrl') && ffi.isCgButtonDown(0)) return deadline;
  if (keys.includes('alt') && ffi.isCgButtonDown(1)) return deadline;
  if (keys.includes('shift') && ffi.isCgButtonDown(2)) return deadline;
  return now + COPY_HOLD_MAX_MS;
}

let warnedTrusted = false;
function ensureTrusted() {
  if (!ffi.load()) return false;
  if (!ffi.isAccessibilityTrusted()) {
    if (!warnedTrusted) {
      warnedTrusted = true;
      console.warn('[darwin-keys] Accessibility trust not granted; key synthesis unavailable.');
    }
    return false;
  }
  return true;
}

function tapKey(cgCode, flags) {
  ffi.postCgKey(cgCode, true, flags);
  ffi.postCgKey(cgCode, false, flags);
}

function isKeyDown(vk) {
  if (vk === 0x01 || vk === 0x02 || vk === 0x04) {
    return ffi.isCgButtonDown(vk === 0x01 ? 0 : vk === 0x02 ? 1 : 2);
  }
  if (vk === 0x10) return ffi.isCgButtonDown(0x38) || ffi.isCgButtonDown(0x3C);
  if (vk === 0x11) return ffi.isCgButtonDown(0x3B) || ffi.isCgButtonDown(0x3E);
  if (vk === 0x12) return ffi.isCgButtonDown(0x3A) || ffi.isCgButtonDown(0x3D);
  const cg = VK_TO_CG[vk];
  return cg !== undefined && ffi.isCgKeyDown(cg);
}

function sendAdvancedCopy() {
  if (!ensureTrusted()) return false;
  if (copyBusy) return false;
  copyBusy = true;
  if (copyTimer) clearTimeout(copyTimer);
  copyTimer = setTimeout(() => { copyBusy = false; }, BUSY_MS);
  const CG_FLAGS = KCG.FLAG_MASK_CONTROL | KCG.FLAG_MASK_OPTION;
  tapKey(VK_TO_CG[VK.ctrl], KCG.FLAG_MASK_CONTROL);
  tapKey(VK_TO_CG[VK.alt], KCG.FLAG_MASK_OPTION);
  tapKey(VK_TO_CG[0x43], CG_FLAGS);
  return true;
}

function copyItemForPrice(accelerator) {
  if (!ensureTrusted()) return false;
  const CG_FLAGS = KCG.FLAG_MASK_CONTROL | KCG.FLAG_MASK_OPTION;
  tapKey(VK_TO_CG[VK.ctrl], KCG.FLAG_MASK_CONTROL);
  tapKey(VK_TO_CG[VK.alt], KCG.FLAG_MASK_OPTION);
  tapKey(VK_TO_CG[0x43], CG_FLAGS);
  return true;
}

let copyPollTimer = null;
function copyItemAfterRelease(accelerator, onSent, canSend = () => true) {
  if (!ensureTrusted()) return 0;
  const started = Date.now();
  const deadline = started + COPY_HOLD_MAX_MS;
  const letterKey = vkOf(String(accelerator || '').split(/[+\- ]+/).filter(Boolean).pop() || '');
  const clear = () => {
    if (copyPollTimer) { clearInterval(copyPollTimer); copyPollTimer = null; }
  };
  const finish = (ok) => {
    clear();
    if (onSent) { try { onSent(ok); } catch (_) {} }
  };
  copyPollTimer = setInterval(() => {
    if (!canSend()) { finish(false); return; }
    if (Date.now() >= deadline) { finish(false); return; }
    const letterDown = letterKey ? isKeyDown(letterKey) : false;
    if (!letterDown) {
      clear();
      const sent = sendAdvancedCopy();
      finish(sent);
    }
  }, 10);
  return copyPollTimer && 1 || 0;
}

function cancelCopyAfterRelease(id) {
  if (copyPollTimer) { clearInterval(copyPollTimer); copyPollTimer = null; }
  return true;
}

function sendChatPaste(heldAccelerator = '') {
  if (!ensureTrusted()) return false;
  if (heldAccelerator) {
    const CG_FLAGS = KCG.FLAG_MASK_CONTROL;
    tapKey(VK_TO_CG[VK.ctrl], KCG.FLAG_MASK_CONTROL);
  }
  tapKey(VK_TO_CG[VK.enter], 0);
  tapKey(VK_TO_CG[VK.ctrl], KCG.FLAG_MASK_CONTROL);
  tapKey(VK_TO_CG[0x56], KCG.FLAG_MASK_CONTROL);
  tapKey(VK_TO_CG[VK.enter], 0);
  return true;
}

function sendKeyTap(vk) {
  if (!ensureTrusted()) return false;
  const cg = VK_TO_CG[vk];
  if (cg === undefined) return false;
  tapKey(cg, 0);
  return true;
}

function sendCtrlTap(vk) {
  if (!ensureTrusted()) return false;
  const cg = VK_TO_CG[vk];
  if (cg === undefined) return false;
  tapKey(cg, KCG.FLAG_MASK_CONTROL);
  return true;
}

module.exports = {
  COPY_WAIT_MS,
  COPY_HOLD_MAX_MS,
  VK,
  VK_TO_CG,
  KCG,
  keyRepeatDelayMs,
  vkOf,
  modifiersOf,
  isKeyDown,
  copyDeadline,
  ensureTrusted,
  tapKey,
  sendAdvancedCopy,
  copyItemForPrice,
  copyItemAfterRelease,
  cancelCopyAfterRelease,
  sendChatPaste,
  sendKeyTap,
  sendCtrlTap
};
