'use strict';
// Thread of the key shield (key-shield.cjs). The hook lives only while a hotkey's letter is held: from the hotkey to its release.
// Windows waits for the hook's answer, so it runs in its own thread: a busy main thread would hold every key of the PC.
// Nothing about the other keys is kept or sent anywhere.
const { parentPort, workerData } = require('node:worker_threads');

/** Shared with the main thread: is the hook on, how many hotkeys fired, then per key code 1 = its letter is being held back. */
const HOOKED = 0;
const ASKED = 1;
const HELD = 2;
const SHARED_BYTES = (HELD + 256) * 4;

/** Longest Windows repeat delay is 1 s: a held key silent for longer was let go where no hook can see (Ctrl+Alt+Del screen). */
const LOST_RELEASE_MS = 1500;

// The rule alone, without Windows.
function createShield({ shared, now = Date.now }) {
  let lastAt = 0;
  let asked = 0;
  const holding = () => {
    const count = Atomics.load(shared, ASKED);
    if (count !== asked) {
      asked = count;
      lastAt = now();
    }
    if (now() - lastAt > LOST_RELEASE_MS) for (let vk = 0; vk < 256; vk++) Atomics.store(shared, HELD + vk, 0);
    return shared.subarray(HELD).includes(1);
  };
  return {
    holding,
    /** True = the game must not see this event. The release always goes through: it stops a walk. */
    key(vk, up) {
      if (!holding() || Atomics.load(shared, HELD + vk) !== 1) return false;
      lastAt = now();
      if (up) Atomics.store(shared, HELD + vk, 0);
      return !up;
    },
  };
}

function start(shared, ownKeyMark) {
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  koffi.struct('GdeKeyEvent', { vk: 'uint32_t', scan: 'uint32_t', flags: 'uint32_t', time: 'uint32_t', extra: 'uintptr_t' });
  koffi.struct('GdeMsg', { hwnd: 'void*', message: 'uint32_t', wParam: 'uintptr_t', lParam: 'intptr_t', time: 'uint32_t', x: 'int32_t', y: 'int32_t', extra: 'uint32_t' });
  const HookProc = koffi.proto('intptr_t __stdcall GdeKeyboardProc(int code, uintptr_t wParam, void* lParam)');
  const SetWindowsHookExW = user32.func('void* __stdcall SetWindowsHookExW(int id, GdeKeyboardProc* cb, void* mod, uint32_t thread)');
  const UnhookWindowsHookEx = user32.func('bool __stdcall UnhookWindowsHookEx(void* hook)');
  const CallNextHookEx = user32.func('intptr_t __stdcall CallNextHookEx(void* hook, int code, uintptr_t wParam, void* lParam)');
  const GetMessageW = user32.func('int __stdcall GetMessageW(void* msg, void* hWnd, uint32_t min, uint32_t max)');
  const PostThreadMessageW = user32.func('bool __stdcall PostThreadMessageW(uint32_t thread, uint32_t msg, uintptr_t wParam, intptr_t lParam)');
  const SetTimer = user32.func('uintptr_t __stdcall SetTimer(void* hWnd, uintptr_t id, uint32_t ms, void* cb)');
  const KillTimer = user32.func('bool __stdcall KillTimer(void* hWnd, uintptr_t id)');
  const GetModuleHandleW = kernel32.func('void* __stdcall GetModuleHandleW(void* name)');
  const GetCurrentThread = kernel32.func('void* __stdcall GetCurrentThread()');
  const GetCurrentThreadId = kernel32.func('uint32_t __stdcall GetCurrentThreadId()');
  const SetThreadPriority = kernel32.func('bool __stdcall SetThreadPriority(void* thread, int priority)');

  const WH_KEYBOARD_LL = 13;
  const LLKHF_UP = 0x80;
  const THREAD_PRIORITY_TIME_CRITICAL = 15;
  /** How often the wait wakes up to see whether a release was lost. */
  const WAKE_MS = 100;
  const WM_NULL = 0;
  const thread = GetCurrentThreadId();
  const shield = createShield({ shared });

  const proc = koffi.register((code, wParam, lParam) => {
    if (code === 0) {
      const e = koffi.decode(lParam, 'GdeKeyEvent');
      // The app's own Ctrl+C goes to the game, even while the player holds that same key.
      if (e.vk < 256 && Number(e.extra) !== ownKeyMark) {
        const up = (e.flags & LLKHF_UP) !== 0;
        if (shield.key(e.vk, up)) return 1;
        // Wakes the wait below, so the hook goes away right after the release.
        if (up) PostThreadMessageW(thread, WM_NULL, 0, 0);
      }
    }
    return CallNextHookEx(null, code, wParam, lParam);
  }, koffi.pointer(HookProc));

  // With the game using the whole processor, a normal thread would delay the player's keys.
  SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL);
  const msg = koffi.alloc('GdeMsg', 1);

  // The hook is called inside GetMessage.
  function watch() {
    if (!shield.holding()) return;
    const hook = SetWindowsHookExW(WH_KEYBOARD_LL, proc, GetModuleHandleW(null), 0);
    if (!hook) return parentPort.postMessage({ failed: true });
    Atomics.store(shared, HOOKED, 1);
    Atomics.notify(shared, HOOKED);
    const timer = SetTimer(null, 0, WAKE_MS, null);
    while (shield.holding() && GetMessageW(msg, null, 0, 0) > 0);
    Atomics.store(shared, HOOKED, 0);
    KillTimer(null, timer);
    UnhookWindowsHookEx(hook);
  }
  parentPort.on('message', watch);
}

if (parentPort && workerData?.keyShield) start(new Int32Array(workerData.keyShield), workerData.ownKeyMark);

module.exports = { createShield, HOOKED, ASKED, HELD, SHARED_BYTES, LOST_RELEASE_MS };
