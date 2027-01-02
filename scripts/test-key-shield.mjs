// Usage: npm run test:key-shield
// The letter of a hotkey (the D of Ctrl+D, which walks in WASD) never reaches the game, every other key always does, and the
// keyboard hook exists only from the hotkey until its letter goes up.
// Real hotkeys, press guard and shield rule together; Windows, its hotkeys and the game are faked as measured on a real Windows.
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import { EventEmitter } from 'node:events';
import { collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('letra do atalho');
const require = createRequire(import.meta.url);
const { vkOf } = require('../main/src/app/win32.cjs');
const rule = require('../main/src/shortcuts/key-shield-worker.cjs');

mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 0, 1) });
const wait = (ms) => mock.timers.tick(ms);

const [CTRL, SHIFT, ALT, WIN, C, D, G, L] = [0x11, 0x10, 0x12, 0x5b, 0x43, 0x44, 0x47, 0x4c];
const BIT = { [CTRL]: 1, [ALT]: 2, [SHIFT]: 4 };

// ---------- The computer ----------
// state: what GetAsyncKeyState tells. A hotkey hides the press from the game, never from the state.
const pc = { state: new Set(), registered: new Map(), game: [], workers: [], shieldedKeys: () => false, broken: false, refused: false };
const modsNow = () => (pc.state.has(WIN) ? -1 : [CTRL, ALT, SHIFT].reduce((m, vk) => m | (pc.state.has(vk) ? BIT[vk] : 0), 0));
const comboKey = (accel) => {
  const parts = accel.split('+');
  return `${vkOf(parts.pop())}:${parts.reduce((m, p) => m | BIT[vkOf(p)], 0)}`;
};

class FakeWorker extends EventEmitter {
  constructor(_file, { workerData }) {
    super();
    if (pc.broken) throw new Error('no thread');
    this.shared = new Int32Array(workerData.keyShield);
    Object.assign(this, { alive: true, starting: false, hooks: 0 });
    this.shield = rule.createShield({ shared: this.shared });
    pc.workers.push(this);
  }
  get hooked() {
    return Atomics.load(this.shared, rule.HOOKED) === 1;
  }
  unref() {}
  terminate() {
    this.alive = false;
  }
  postMessage() {
    if (!this.alive || this.starting || this.hooked || !this.shield.holding()) return;
    if (pc.refused) return void this.emit('message', { failed: true });
    this.hooks++;
    Atomics.store(this.shared, rule.HOOKED, 1);
  }
  // As the thread: the hook goes away once no letter is held back.
  wakes() {
    if (this.alive && this.hooked && !this.shield.holding()) Atomics.store(this.shared, rule.HOOKED, 0);
  }
  sees(vk, up) {
    this.wakes();
    const taken = this.alive && this.hooked && this.shield.key(vk, up);
    this.wakes();
    return taken;
  }
}

function send(vk, up = false, ours = false) {
  if (!ours && pc.workers.at(-1)?.sees(vk, up)) return;
  if (up) pc.state.delete(vk);
  else pc.state.add(vk);
  const hotkey = !up && pc.registered.get(`${vk}:${modsNow()}`);
  if (hotkey) return void hotkey();
  pc.game.push(`${up ? '-' : '+'}${{ [CTRL]: 'Ctrl', [ALT]: 'Alt', [SHIFT]: 'Shift' }[vk] ?? String.fromCharCode(vk)}`);
}

const calls = [];
const win32 = {
  vkOf,
  OWN_KEY_MARK: 1,
  keyRepeatDelayMs: () => 500,
  setShieldedKeys: (fn) => (pc.shieldedKeys = fn),
  isKeyDown: (vk) => pc.shieldedKeys(vk) || pc.state.has(vk),
  windowsKeyDown: (vk) => pc.state.has(vk),
  foregroundInfo: () => ({ available: true, poeFocused: true }),
};
// What price-window.cjs and win32.cjs do: lift the letter and tap C with Ctrl held.
const priceCheck = (locked) => {
  calls.push(locked ? 'locked' : 'price');
  if (locked) send(ALT, true, true);
  send(D, true, true);
  send(C, false, true);
  send(C, true, true);
};
const electron = { app: { getPath: () => '' }, globalShortcut: { register: (accel, fn) => !!pc.registered.set(comboKey(accel), fn), unregisterAll: () => pc.registered.clear() } };
const real = ['app/shared.cjs', 'shortcuts/key-shield.cjs', 'shortcuts/key-shield-worker.cjs', 'shortcuts/one-press.cjs'];
const load = () =>
  requireMain('shortcuts/hotkeys.cjs', {
    electron,
    real,
    stubs: {
      'app/win32.cjs': win32,
      'app/debug-log.cjs': { dlog: () => {} },
      'windowing/price-window.cjs': { startPriceCheck: priceCheck },
      'shortcuts/guide-keys.cjs': { guideHoldKey: () => 'Escape', openGuideKey: () => 'Ctrl+G' },
      'shortcuts/escape-key.cjs': { onOpenHotkey: () => calls.push('guide') },
      'windowing/layout-window.cjs': { toggleLayouts: () => calls.push('layouts') },
    },
  });
const shared = require('../main/src/app/shared.cjs');
const hotkeys = load();
const keyShield = require('../main/src/shortcuts/key-shield.cjs');
shared.config = { hotkeys: { priceCheck: 'Ctrl+D', priceLocked: 'Ctrl+Alt+D', zoneLayouts: 'Alt+L', omnikey: '', liveSearch: 'F8' } };

function focus(on) {
  shared.hotkeysActive = on;
  hotkeys.registerHotkeys();
}
const worker = () => pc.workers.at(-1);
async function fresh(shield) {
  keyShield.useFakes({ Worker: FakeWorker, supported: () => shield });
  focus(false);
  wait(2000);
  pc.state.clear();
  focus(true);
  pc.game.length = 0;
  calls.length = 0;
}
const press = (...keys) => keys.forEach((k) => (send(k), wait(50)));
const release = (...keys) => keys.forEach((k) => (send(k, true), wait(30)));
// Windows repeats the last key pressed: after 500 ms, then every 33 ms.
const repeats = (vk, times) => {
  for (let i = 0; i < times; i++) {
    wait(33);
    send(vk);
  }
};
const holdPastDelay = (vk) => (wait(500), repeats(vk, 8));

// ---------- The bug, without the shield: what a real Windows showed ----------
{
  await fresh(false);
  press(CTRL, D);
  release(D, CTRL);
  same(pc.game, ['+Ctrl', '-D', '+C', '-C', '-D', '-Ctrl'], 'sem a proteção: toque rápido, o jogo não vê o D descer');
  await fresh(false);
  press(CTRL, D);
  holdPastDelay(D);
  ok(pc.state.has(D), 'sem a proteção: segurando, o Windows diz que o D está apertado');
  send(CTRL, true);
  repeats(D, 2);
  release(D);
  same(pc.game.slice(-4), ['-Ctrl', '+D', '+D', '-D'], 'sem a proteção: Ctrl solto antes, o jogo recebe um D sozinho');
}

// ---------- With the shield ----------
const noLetter = (name) => ok(!pc.game.some((e) => /^\+[DL]$/.test(e)), `${name}: ${pc.game.join(' ')}`);
const upTo = { 'solta o D antes': [D, CTRL], 'solta o Ctrl antes': [CTRL, D] };
for (const [name, order] of Object.entries(upTo)) {
  await fresh(true);
  send(CTRL);
  ok(!worker().hooked, `toque, ${name}: sem gancho antes do atalho`);
  press(D);
  ok(worker().hooked, `toque, ${name}: gancho com a letra apertada`);
  release(...order);
  ok(!worker().hooked, `toque, ${name}: sem gancho depois de soltar`);
  noLetter(`toque, ${name}`);
  same(calls, ['price'], `toque, ${name}: um preço`);

  await fresh(true);
  press(CTRL, D);
  holdPastDelay(D);
  ok(win32.isKeyDown(D), 'segurando: o app sabe que a tecla está apertada');
  noLetter(`segurando, ${name}`);
  send(order[0], true);
  // Past LOST_RELEASE_MS: the repeats tell that the key is still down.
  if (order[0] === CTRL) repeats(D, 50);
  send(order[1], true);
  noLetter(`segurou e ${name}`);
  ok(!win32.isKeyDown(D) && !worker().hooked, `segurou e ${name}: a tecla subiu e o gancho saiu`);
  same(calls, ['price'], `segurou e ${name}: um preço só`);
}

// Ctrl+Alt+D: the app lifts Alt, and the repeats must not turn into a Ctrl+D.
{
  await fresh(true);
  press(CTRL, ALT, D);
  holdPastDelay(D);
  send(CTRL, true);
  repeats(D, 5);
  release(D, ALT);
  same(calls, ['locked'], 'Ctrl+Alt+D segurado: só o preço fixo');
  noLetter('Ctrl+Alt+D segurado');
}

// Every other combination, not only the price check.
{
  await fresh(true);
  press(ALT, L);
  holdPastDelay(L);
  send(ALT, true);
  repeats(L, 3);
  release(L);
  noLetter('Alt+L');
  same(calls, ['layouts'], 'Alt+L abre os layouts uma vez');

  await fresh(true);
  press(ALT, L);
  release(L, ALT);
  same(pc.game.filter((e) => e !== '+L'), ['+Alt', '-L', '-Alt'], 'Alt+L: o jogo não vê um Alt sozinho, que abre o menu da janela');
}

// The Guide takes the keyboard from the game.
{
  await fresh(true);
  const { hooks } = worker();
  press(CTRL, G);
  same([calls, worker().hooks], [['guide'], hooks], 'a tecla do Guia abre uma vez e não usa o gancho');
  release(G, CTRL);
}

// Another hotkey while the letter of the first is still down.
{
  await fresh(true);
  press(CTRL, D);
  send(CTRL, true);
  press(ALT, L);
  holdPastDelay(L);
  send(ALT, true);
  repeats(L, 3);
  send(L, true);
  ok(worker().hooked, 'dois atalhos: o gancho espera a outra letra');
  send(D, true);
  noLetter('dois atalhos ao mesmo tempo');
  same([calls, worker().hooked], [['price', 'layouts'], false], 'dois atalhos: cada um roda uma vez e o gancho sai no fim');
}

// The switch in the settings.
{
  await fresh(true);
  shared.config.window = { keyShield: false };
  focus(true);
  const { hooks } = worker();
  press(CTRL, D);
  wait(450);
  repeats(D, 8);
  send(CTRL, true);
  repeats(D, 2);
  same([calls, worker().hooks, pc.game.at(-1)], [['price'], hooks, '+D'], 'opção desligada: o atalho abre, nenhum gancho, e a letra volta a chegar como antes');
  release(D);
  delete shared.config.window;
}

// ---------- The player's own keys always arrive ----------
{
  await fresh(true);
  const { hooks } = worker();
  press(D);
  holdPastDelay(D);
  release(D);
  same(worker().hooks, hooks, 'andar não liga o gancho');
  same([pc.game[0], pc.game.at(-1), pc.game.length], ['+D', '-D', 10], 'andar com o D');

  await fresh(true);
  press(CTRL, D);
  release(D, CTRL);
  press(D);
  same(pc.game.slice(-1), ['+D'], 'andar logo depois de um preço');
  release(D);
  same(pc.game.slice(-1), ['-D'], 'e parar');

  await fresh(true);
  press(CTRL, C);
  release(C, CTRL);
  same(pc.game, ['+Ctrl', '+C', '-C', '-Ctrl'], 'Ctrl+C do jogador');

  await fresh(true);
  press(WIN, CTRL, D);
  ok(pc.game.includes('+D'), 'com a tecla Windows não é o atalho');
}

// Walking right and only then Ctrl: the game saw the D go down, so the app lifts it there, and the player's own release arrives too.
{
  await fresh(true);
  press(D, CTRL);
  repeats(D, 3);
  release(CTRL, D);
  same(pc.game.filter((e) => e.endsWith('D')), ['+D', '-D', '-D'], 'já andando: o D que o jogo viu descer sobe');
  same(calls, ['price'], 'já andando: o preço abre como antes');
}

// The game goes away with the key held: the next window does not get the letter either, and the next press is its own.
{
  await fresh(true);
  press(CTRL, D);
  focus(false);
  send(CTRL, true);
  repeats(D, 3);
  noLetter('jogo saiu da frente com a tecla apertada');
  release(D);
  press(CTRL, D);
  same([pc.game.at(-1), calls, worker().hooked], ['+D', ['price'], false], 'fora do jogo o Ctrl+D passa, sem gancho');
  release(D, CTRL);
}

// A hotkey the player changed goes back to the game.
{
  await fresh(true);
  shared.config.hotkeys.priceCheck = 'Ctrl+K';
  hotkeys.registerHotkeys();
  press(CTRL, D);
  same([pc.game.at(-1), calls], ['+D', []], 'atalho trocado: o antigo volta para o jogo');
  release(D, CTRL);
  shared.config.hotkeys.priceCheck = 'Ctrl+D';
}

// The release was never seen (Ctrl+Alt+Del screen): the next D is a new press, not a repeat.
{
  await fresh(true);
  press(CTRL, D);
  pc.state.clear();
  wait(rule.LOST_RELEASE_MS + 100);
  worker().wakes();
  ok(!worker().hooked, 'soltura perdida: o gancho sai sozinho');
  press(D);
  same(pc.game.slice(-1), ['+D'], 'depois de perder a soltura, o D volta a andar');
  release(D);
  same(pc.game.slice(-1), ['-D'], 'e a parar');
}

// ---------- Without the thread, everything as before ----------
{
  // Still loading, or too slow: nothing is held back, so nothing can get stuck.
  await fresh(true);
  worker().starting = true;
  press(CTRL, D);
  same([calls, pc.shieldedKeys(D)], [['price'], false], 'thread ainda abrindo: o atalho funciona e a letra não fica presa');
  release(D, CTRL);
  worker().starting = false;
  press(D);
  same(pc.game.at(-1), '+D', 'thread ainda abrindo: o D seguinte anda');
  release(D);

  // Let go before the hook was on: nobody saw the release.
  await fresh(true);
  worker().postMessage = function () {
    pc.state.delete(D);
    FakeWorker.prototype.postMessage.call(this);
  };
  press(CTRL, D);
  ok(!pc.shieldedKeys(D), 'letra solta antes do gancho: não fica presa');
  delete worker().postMessage;
  release(CTRL);

  await fresh(true);
  const w = worker();
  press(CTRL, D);
  w.alive = false;
  w.emit('error', new Error('boom'));
  w.emit('exit', 1);
  ok(!pc.shieldedKeys(D), 'thread caída: nenhuma tecla fica presa');
  release(D, CTRL);
  await fresh(true);
  ok(worker() !== w, 'thread caída: outra no próximo foco');
  press(CTRL, D);
  noLetter('thread nova');
  release(D, CTRL);

  pc.refused = true;
  press(CTRL, D);
  ok(!worker().alive && !pc.shieldedKeys(D), 'o Windows recusou o gancho: a thread fecha');
  release(D, CTRL);
  pc.refused = false;
  pc.broken = true;
  await fresh(true);
  pc.broken = false;
  await fresh(true);
  same(pc.workers.length, 2, 'thread que sempre cai ou não abre: para de tentar');
  press(CTRL, D);
  same(calls, ['price'], 'e o atalho continua');
}

// ---------- Which hotkeys are covered ----------
{
  const { letterOf } = keyShield;
  same(['Ctrl+D', 'Ctrl+Alt+D', 'Control+Shift+c'].map(letterOf), [D, D, C], 'a letra das combinações');
  for (const k of ['Escape', 'Capslock', 'F5', 'D', '', undefined, 'Ctrl+Alt', 'Super+D', "Ctrl+'"]) same(letterOf(k), 0, `fora: ${k}`);
}

// ---------- The thread itself, with Windows faked: no real hook, no real key ----------
{
  const Module = require('node:module');
  const shared = new Int32Array(new SharedArrayBuffer(rule.SHARED_BYTES));
  const MARK = 77;
  const [PASSED, HOLDS] = [9, 1];
  const port = { watch: null, on: (_event, fn) => (port.watch = fn), postMessage: () => undefined };
  const hook = { proc: null, set: 0, removed: [], got: [], events: [] };
  const fakes = {
    SetWindowsHookExW: () => (hook.set++, 'hook'),
    UnhookWindowsHookEx: (h) => hook.removed.push(h),
    CallNextHookEx: () => PASSED,
    // Windows calls the hook from inside GetMessage; with no event left the wait ends.
    GetMessageW: () => {
      const e = hook.events.shift();
      if (!e) return 0;
      const [vk, up, extra] = e;
      hook.got.push([hook.proc(0, 0, { vk, flags: up ? 0x80 : 0, extra }), Atomics.load(shared, rule.HELD + D)]);
      return 1;
    },
  };
  const koffi = {
    load: () => ({ func: (sig) => fakes[/(\w+)\(/.exec(sig)[1]] ?? (() => 1) }),
    struct: () => undefined,
    proto: () => undefined,
    pointer: () => undefined,
    alloc: () => ({}),
    decode: (event) => event,
    register: (fn) => (hook.proc = fn),
  };
  const path = require.resolve('../main/src/shortcuts/key-shield-worker.cjs');
  const cached = require.cache[path];
  const orig = Module._load;
  Module._load = function (request) {
    if (request === 'koffi') return koffi;
    if (request === 'node:worker_threads') return { parentPort: port, workerData: { keyShield: shared.buffer, ownKeyMark: MARK } };
    return orig.apply(this, arguments);
  };
  try {
    delete require.cache[path];
    require(path);
  } finally {
    Module._load = orig;
    require.cache[path] = cached;
  }

  port.watch();
  same(hook.set, 0, 'thread: sem letra segurada não há gancho');
  Atomics.store(shared, rule.HELD + D, 1);
  Atomics.add(shared, rule.ASKED, 1);
  hook.events = [[D, false, 0], [D, false, MARK], [D, true, MARK], [G, false, 0], [D, false, 0], [D, true, 0], [D, false, 0]];
  port.watch();
  same(
    hook.got,
    [[HOLDS, 1], [PASSED, 1], [PASSED, 1], [PASSED, 1], [HOLDS, 1], [PASSED, 0]],
    'thread: a tecla do jogador fica retida, a do app (com a marca) e as outras passam, e a soltura passa',
  );
  same([hook.set, hook.removed, Atomics.load(shared, rule.HOOKED)], [1, ['hook'], 0], 'thread: o gancho sai logo depois da soltura');
}

done();
