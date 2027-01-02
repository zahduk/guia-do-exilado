'use strict';
// Keeps a hotkey's letter away from the game. Windows hides the press itself, but with Ctrl+D held the D repeats, and once Ctrl
// goes up those repeats reach the game as a plain D, which walks in WASD and closes the shop. From the hotkey until the letter
// goes up, a keyboard hook takes the repeats; outside that moment there is no hook. Without the thread the hotkeys work as before.
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { vkOf, windowsKeyDown, setShieldedKeys, OWN_KEY_MARK } = require('../app/win32.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { HOOKED, ASKED, HELD, SHARED_BYTES } = require('./key-shield-worker.cjs');

// Unpacked from the app archive (package.json asarUnpack) so the worker thread can load it.
const WORKER_FILE = path.join(__dirname, 'key-shield-worker.cjs').replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1');
/** A thread that keeps failing is not started again until the app restarts. */
const MAX_FAILURES = 3;
/** The hook has to be on before the action fakes a release of the letter; it takes a few ms, and past this the key is left alone. */
const HOOK_WAIT_MS = 20;
const MODIFIERS = new Set(['ctrl', 'control', 'alt', 'shift']);

let deps = { Worker, supported: () => process.platform === 'win32' };
let shared = null;
let worker = null;
let failures = 0;

// 'Ctrl+D' -> the D's key code. Only combinations: a key alone (Esc, Caps Lock, F5) never turns into another key.
function letterOf(accel) {
  const parts = String(accel || '').split('+').map((p) => p.trim().toLowerCase()).filter(Boolean);
  const key = parts.pop();
  if (!parts.length || !parts.every((p) => MODIFIERS.has(p)) || MODIFIERS.has(key)) return 0;
  return vkOf(key) || 0;
}

function drop(w, reason) {
  if (worker !== w) return;
  worker = null;
  failures++;
  shared.fill(0);
  dlog('atalhos: a letra pode chegar ao jogo (proteção parou)', { motivo: reason });
}

// The thread waits ready, with no hook, so the first hotkey does not pay for its start.
function prepareShield() {
  if (worker || failures >= MAX_FAILURES || !deps.supported()) return;
  shared ??= new Int32Array(new SharedArrayBuffer(SHARED_BYTES));
  let w;
  try {
    w = new deps.Worker(WORKER_FILE, { workerData: { keyShield: shared.buffer, ownKeyMark: OWN_KEY_MARK } });
  } catch (err) {
    failures++;
    dlog('atalhos: proteção não abriu', { msg: String(err?.message || err) });
    return;
  }
  w.unref();
  w.on('message', (m) => {
    if (!m.failed) return;
    drop(w, 'o Windows recusou');
    void w.terminate();
  });
  w.on('error', (err) => drop(w, String(err?.message || err)));
  w.on('exit', (code) => drop(w, `saiu ${code}`));
  worker = w;
}

// The hotkey fired: its letter is held back until it goes up.
function holdLetter(accel) {
  const vk = letterOf(accel);
  if (!vk || !worker || !deps.supported()) return;
  Atomics.store(shared, HELD + vk, 1);
  Atomics.add(shared, ASKED, 1);
  worker.postMessage('watch');
  Atomics.wait(shared, HOOKED, 0, HOOK_WAIT_MS);
  // Already let go, or no hook yet: nobody would see the release.
  if (Atomics.load(shared, HOOKED) !== 1 || !windowsKeyDown(vk)) Atomics.store(shared, HELD + vk, 0);
}

const isShielded = (vk) => !!shared && Atomics.load(shared, HELD + vk) === 1;
setShieldedKeys(isShielded);

// Tests only.
function useFakes(fakes) {
  deps = { ...deps, ...fakes };
}

Object.assign(exports, { prepareShield, holdLetter, letterOf, useFakes });
