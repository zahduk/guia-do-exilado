// main/src/app/darwin-ffi.cjs
'use strict';

const koffi = (() => {
  try {
    return require('koffi');
  } catch (_) {
    return null;
  }
})();

const CF_ENCODING_UTF8 = 0x08000100; // kCFStringEncodingUTF8
const CG_WINDOW_LIST_OPTION_ON_DESKTOP = 1;
const CG_WINDOW_LIST_OPTION_ONLY_VISIBLE_WINDOWS = 16;
const kCGHIDEventTap = 0;

const CFKEY_CACHE = new Map();
let cached = null;

function safe(fn, fallback) {
  try {
    return fn();
  } catch (_) {
    return fallback;
  }
}

function cstr(buf) {
  const end = buf.indexOf(0);
  return Buffer.from(buf.subarray(0, end < 0 ? buf.length : end)).toString('utf8');
}

function cfStrToJs(a, cfstr) {
  if (!cfstr) return '';
  const buf = new Uint8Array(1024);
  if (!safe(() => a.CFStringGetCString(cfstr, buf, buf.length, CF_ENCODING_UTF8), false)) return '';
  return cstr(buf);
}

function cfNumberToJs(a, num, kind) {
  if (!num) return null;
  if (kind === 'f64') {
    const out = new Float64Array(1);
    if (!safe(() => a.CFNumberGetValue_f64(num, 13, out), false)) return null;
    return out[0];
  }
  const out = new BigInt64Array(1);
  if (!safe(() => a.CFNumberGetValue_i64(num, 4, out), false)) return null;
  return Number(out[0]);
}

function cfDictString(a, dict, cfKey) {
  if (!dict || !cfKey) return '';
  const v = safe(() => a.CFDictionaryGetValue(dict, cfKey), null);
  return v ? cfStrToJs(a, v) : '';
}

function cfDictNumber(a, dict, cfKey, kind = 'i64') {
  if (!dict || !cfKey) return null;
  const v = safe(() => a.CFDictionaryGetValue(dict, cfKey), null);
  return v === null || v === undefined ? null : cfNumberToJs(a, v, kind);
}

function load() {
  if (cached) return cached;
  if (!koffi) {
    cached = null;
    return cached;
  }

  const a = {};

  try {
    const objc = koffi.load('/usr/lib/libobjc.A.dylib');

    const msgPtr = objc.func('objc_msgSend', 'void*', ['void*', 'void*']);
    const msgI32 = objc.func('objc_msgSend', 'int32_t', ['void*', 'void*']);
    const msgI64 = objc.func('objc_msgSend', 'int64_t', ['void*', 'void*']);
    const msgStr = objc.func('objc_msgSend', 'const char *', ['void*', 'void*']);
    const msgPtrI32 = objc.func('objc_msgSend', 'void*', ['void*', 'void*', 'int32_t']);
    const msgBoolU64 = objc.func('objc_msgSend', 'bool', ['void*', 'void*', 'uint64_t']);
    const msgU64 = objc.func('objc_msgSend', 'uint64_t', ['void*', 'void*']);
    // Raw address helper: keeps arm64/x64 pointer arguments identical in shape.
    const msgPtr_u64 = objc.func('objc_msgSend', 'void*', ['uintptr_t', 'void*']);

    const objc_getClass = objc.func('objc_getClass', 'void*', ['const char*']);
    const sel_registerName = objc.func('sel_registerName', 'void*', ['const char*']);
    const objc_autoreleasePoolPush = objc.func('objc_autoreleasePoolPush', 'void*', []);
    const objc_autoreleasePoolPop = objc.func('objc_autoreleasePoolPop', 'void', ['void*']);

    const selCache = new Map();
    const sel = (name) => {
      if (!selCache.has(name)) selCache.set(name, safe(() => sel_registerName(name), null));
      return selCache.get(name);
    };
    const cls = (name) => safe(() => objc_getClass(name), null);

    a.objc = objc;
    a.msgPtr = msgPtr;
    a.msgI32 = msgI32;
    a.msgI64 = msgI64;
    a.msgStr = msgStr;
    a.msgU64 = msgU64;
    a.msgPtrI32 = msgPtrI32;
    a.msgBoolU64 = msgBoolU64;
    a.msgPtr_u64 = msgPtr_u64;
    a.sel = sel;
    a.cls = cls;
    a.objc_getClass = objc_getClass;
    a.sel_registerName = sel_registerName;
    a.objc_autoreleasePoolPush = () => safe(() => objc_autoreleasePoolPush(), null);
    a.objc_autoreleasePoolPop = (p) => safe(() => { if (p) objc_autoreleasePoolPop(p); }, undefined);

    a.nsViewToWindowNumber = (buf) => {
      if (!buf) return 0;
      let addr = 0n;
      try {
        addr = typeof buf === 'bigint'
          ? buf
          : Buffer.isBuffer(buf)
            ? (buf.length >= 8 ? buf.readBigUInt64LE(0) : 0n)
            : BigInt(Number(buf) || 0);
      } catch (_) {
        return 0;
      }
      if (!addr) return 0;

      return safe(() => {
        const nsWin = msgPtr_u64(addr, sel('window'));
        if (!nsWin) return 0;
        const n = msgI64(nsWin, sel('windowNumber'));
        return typeof n === 'bigint' ? Number(n) : (n || 0);
      }, 0);
    };
  } catch (_) {
    return null;
  }

  try {
    koffi.load('/System/Library/Frameworks/AppKit.framework/AppKit');
  } catch (_) {
    // Registration only; ObjC lookups still resolve through libobjc.
  }

  try {
    const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics');
    a.CGWindowListCopyWindowInfo = cg.func('CGWindowListCopyWindowInfo', 'void *', ['uint32_t', 'uint32_t']);
    a.CGEventSourceKeyState = cg.func('CGEventSourceKeyState', 'bool', ['int32_t', 'uint16_t']);
    a.CGEventSourceButtonState = cg.func('CGEventSourceButtonState', 'bool', ['int32_t', 'uint32_t']);
    a.CGEventCreateKeyboardEvent = cg.func('CGEventCreateKeyboardEvent', 'void *', ['void *', 'uint16_t', 'bool']);
    a.CGEventSetFlags = cg.func('CGEventSetFlags', 'void', ['void *', 'uint64_t']);
    a.CGEventPost = cg.func('CGEventPost', 'void', ['uint32_t', 'void *']);
  } catch (_) {
    return null;
  }

  try {
    const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');
    a.CFRelease = cf.func('CFRelease', 'void', ['void *']);
    a.CFArrayGetCount = cf.func('CFArrayGetCount', 'int64_t', ['void *']);
    a.CFArrayGetValueAtIndex = cf.func('CFArrayGetValueAtIndex', 'void *', ['void *', 'int64_t']);
    a.CFDictionaryGetValue = cf.func('CFDictionaryGetValue', 'void *', ['void *', 'void *']);
    a.CFStringCreateWithCString = cf.func('CFStringCreateWithCString', 'void *', ['void *', 'const char *', 'uint32_t']);
    a.CFStringGetCString = cf.func('bool CFStringGetCString(void* str, _Out_ uint8_t* buf, int64_t size, uint32_t enc)');
    a.CFNumberGetValue_i64 = cf.func('CFNumberGetValue', 'bool', ['void*', 'int32_t', koffi.out(koffi.pointer('int64_t'))]);
    a.CFNumberGetValue_f64 = cf.func('CFNumberGetValue', 'bool', ['void*', 'int32_t', koffi.out(koffi.pointer('double'))]);
  } catch (_) {
    return null;
  }

  try {
    const as = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices');
    a.AXIsProcessTrusted = as.func('AXIsProcessTrusted', 'bool', []);
  } catch (_) {
    return null;
  }

  try {
    const ls = koffi.load('/usr/lib/libSystem.B.dylib');
    a.proc_pidpath = ls.func('int proc_pidpath(int pid, _Out_ uint8_t* buf, uint32_t size)');
  } catch (_) {
    return null;
  }

  a.CFKEY = {
    kCGWindowOwnerPID: safe(() => a.CFStringCreateWithCString(null, 'kCGWindowOwnerPID', CF_ENCODING_UTF8), null),
    kCGWindowName: safe(() => a.CFStringCreateWithCString(null, 'kCGWindowName', CF_ENCODING_UTF8), null),
    kCGWindowOwnerName: safe(() => a.CFStringCreateWithCString(null, 'kCGWindowOwnerName', CF_ENCODING_UTF8), null),
    kCGWindowNumber: safe(() => a.CFStringCreateWithCString(null, 'kCGWindowNumber', CF_ENCODING_UTF8), null),
    kCGWindowLayer: safe(() => a.CFStringCreateWithCString(null, 'kCGWindowLayer', CF_ENCODING_UTF8), null),
    kCGWindowBounds: safe(() => a.CFStringCreateWithCString(null, 'kCGWindowBounds', CF_ENCODING_UTF8), null),
    X: safe(() => a.CFStringCreateWithCString(null, 'X', CF_ENCODING_UTF8), null),
    Y: safe(() => a.CFStringCreateWithCString(null, 'Y', CF_ENCODING_UTF8), null),
    Width: safe(() => a.CFStringCreateWithCString(null, 'Width', CF_ENCODING_UTF8), null),
    Height: safe(() => a.CFStringCreateWithCString(null, 'Height', CF_ENCODING_UTF8), null)
  };

  for (const k of Object.keys(a.CFKEY)) {
    CFKEY_CACHE.set(k, a.CFKEY[k]);
  }

  cached = a;
  return cached;
}

function withPool(fn) {
  const a = load();
  if (!a) return fn();
  const p = safe(() => a.objc_autoreleasePoolPush(), null);
  try {
    return fn();
  } finally {
    if (p !== null && p !== undefined) safe(() => a.objc_autoreleasePoolPop(p), undefined);
  }
}

function pidPath(pid) {
  const a = load();
  if (!a || !pid) return '';
  const buf = new Uint8Array(4096);
  const n = safe(() => a.proc_pidpath(pid, buf, 4096), 0);
  if (!n) return '';
  return cstr(buf, 'utf8');
}

function frontmostApp() {
  return withPool(() => {
    const a = load();
    if (!a) return null;
    const cls = safe(() => a.cls('NSWorkspace'), null);
    if (!cls) return null;
    const ws = safe(() => a.msgPtr(cls, a.sel('sharedWorkspace')), null);
    if (!ws) return null;
    const app = safe(() => a.msgPtr(ws, a.sel('frontmostApplication')), null);
    if (!app) return null;
    const pid = safe(() => a.msgI32(app, a.sel('processIdentifier')), 0);
    const nsName = safe(() => a.msgPtr(app, a.sel('localizedName')), null);
    const nsBundle = safe(() => a.msgPtr(app, a.sel('bundleIdentifier')), null);
    const name = nsName ? safe(() => a.msgStr(nsName, a.sel('UTF8String')), '') : '';
    const bundleId = nsBundle ? safe(() => a.msgStr(nsBundle, a.sel('UTF8String')), '') : '';
    return { pid: Number(pid) || 0, name: name || '', bundleId: bundleId || '' };
  });
}

function activatePid(pid) {
  return withPool(() => {
    const a = load();
    if (!a || !pid) return false;
    const cls = safe(() => a.cls('NSRunningApplication'), null);
    if (!cls) return false;
    const app = safe(() => a.msgPtrI32(cls, a.sel('runningApplicationWithProcessIdentifier:'), pid), null);
    if (!app) return false;
    try {
      const ok = a.msgBoolU64(app, a.sel('activateWithOptions:'), 2);
      return !!ok;
    } catch (_) {
      return false;
    }
  });
}

function clipboardChangeCount() {
  return withPool(() => {
    const a = load();
    if (!a) return null;
    const cls = safe(() => a.cls('NSPasteboard'), null);
    if (!cls) return null;
    const pb = safe(() => a.msgPtr(cls, a.sel('generalPasteboard')), null);
    if (!pb) return null;
    const n = safe(() => a.msgI64(pb, a.sel('changeCount')), 0);
    const v = typeof n === 'bigint' ? Number(n) : n;
    return Number.isFinite(v) ? v : null;
  });
}

function listWindows() {
  return withPool(() => {
    const a = load();
    if (!a) return [];
    const list = safe(() => a.CGWindowListCopyWindowInfo(1 | 16, 0), null);
    if (!list) return [];

    const out = [];
    let count = 0;
    try {
      count = Number(a.CFArrayGetCount(list)) || 0;
    } catch (_) {
      return [];
    }

    for (let i = 0; i < count; i += 1) {
      const dict = safe(() => a.CFArrayGetValueAtIndex(list, i), null);
      if (!dict) continue;
      const pid = cfDictNumber(a, dict, CFKEY_CACHE.get('kCGWindowOwnerPID'));
      const windowNumber = cfDictNumber(a, dict, CFKEY_CACHE.get('kCGWindowNumber'));
      const layer = cfDictNumber(a, dict, CFKEY_CACHE.get('kCGWindowLayer'));
      const name = cfDictString(a, dict, CFKEY_CACHE.get('kCGWindowName'));
      const ownerName = cfDictString(a, dict, CFKEY_CACHE.get('kCGWindowOwnerName'));
      const bounds = safe(() => a.CFDictionaryGetValue(dict, CFKEY_CACHE.get('kCGWindowBounds')), null);
      out.push({
        pid: pid === null ? 0 : pid,
        windowNumber: windowNumber === null ? 0 : windowNumber,
        layer: layer === null ? 0 : layer,
        name: name || '',
        ownerName: ownerName || '',
        bounds: {
          x: cfDictNumber(a, bounds, CFKEY_CACHE.get('X'), 'f64') || 0,
          y: cfDictNumber(a, bounds, CFKEY_CACHE.get('Y'), 'f64') || 0,
          width: cfDictNumber(a, bounds, CFKEY_CACHE.get('Width'), 'f64') || 0,
          height: cfDictNumber(a, bounds, CFKEY_CACHE.get('Height'), 'f64') || 0
        }
      });
    }

    safe(() => a.CFRelease(list), undefined);
    return out;
  });
}

function nsViewToWindowNumber(buf) {
  return withPool(() => {
    const a = load();
    return a && a.nsViewToWindowNumber ? a.nsViewToWindowNumber(buf) : 0;
  });
}

function isAccessibilityTrusted() {
  const a = load();
  return !!safe(() => (a && a.AXIsProcessTrusted ? a.AXIsProcessTrusted() : false), false);
}

function isCgKeyDown(keyCode) {
  const a = load();
  return !!safe(() => (a && a.CGEventSourceKeyState ? a.CGEventSourceKeyState(0, keyCode) : false), false);
}

function isCgButtonDown(btn) {
  const a = load();
  return !!safe(() => (a && a.CGEventSourceButtonState ? a.CGEventSourceButtonState(0, btn) : false), false);
}

function postCgKey(keyCode, down, flags) {
  return withPool(() => {
    const a = load();
    if (!a) return false;
    const evt = safe(() => a.CGEventCreateKeyboardEvent(null, keyCode, !!down), null);
    if (!evt) return false;
    if (flags !== undefined && flags !== null) {
      safe(() => a.CGEventSetFlags(evt, flags), undefined);
    }
    safe(() => a.CGEventPost(kCGHIDEventTap, evt), undefined);
    safe(() => a.CFRelease(evt), undefined);
    return true;
  });
}

module.exports = {
  load,
  withPool,
  pidPath,
  frontmostApp,
  activatePid,
  clipboardChangeCount,
  listWindows,
  nsViewToWindowNumber,
  isAccessibilityTrusted,
  isCgKeyDown,
  isCgButtonDown,
  postCgKey
};
