// Usage: npm run test:app-windows
// Main process pieces around the windows: the clipboard pause after a paste, crashed pages, new screens, where the
// price card goes, the files sent to the overlays, the Windows notices and the page's bridge. Electron, Win32 and the
// windows are faked.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import { collector, requireMain, ROOT } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('janelas');
const require = createRequire(import.meta.url);
const shared = require('../main/src/app/shared.cjs');
const real = ['app/shared.cjs'];

// ---------- Clipboard after a pasted search (clipboard-watch.cjs) ----------
{
  const ITEM = 'Item Class: Rings\r\nRarity: Rare\r\nFoo Band\r\nRuby Ring\r\n';
  const clip = { seq: 1, text: '' };
  const wait = { age: -1, pending: null };
  const calls = [];
  const watch = requireMain('shortcuts/clipboard-watch.cjs', {
    electron: { clipboard: { readText: async () => clip.text } },
    real: [...real, 'app/item-text.cjs'],
    stubs: {
      'app/win32.cjs': { clipboardSequence: () => clip.seq, foregroundInfo: () => ({ poeFocused: true }), isKeyDown: () => false, COPY_WAIT_MS: 1000 },
      'windowing/price-window.cjs': {
        priceRequestAge: () => wait.age,
        hasPendingPrice: () => !!wait.pending,
        takePendingPrice: () => {
          const p = wait.pending;
          wait.pending = null;
          return p;
        },
      },
      'windowing/compare-window.cjs': { compareRequestAge: () => -1, hasPendingCompare: () => false, takePendingCompare: () => null },
    },
    calls,
  });
  const opened = () => calls.filter(([, fn]) => fn === 'showPrice').length;
  const copy = async (text) => {
    clip.text = text;
    clip.seq++;
    await watch.clipboardTick();
  };
  shared.suppressClipUntil = Date.now() + 60_000;
  await copy('"busca colada"');
  await copy(ITEM);
  same(opened(), 0, 'pausa: sem pedido de preço nada abre');
  wait.age = 10;
  wait.pending = { until: Date.now() + 5000, locked: true };
  await copy('"busca colada"');
  ok(wait.pending !== null, 'pausa: o texto colado pelo app não cancela o preço que espera o item');
  await copy(ITEM);
  same(opened(), 1, 'pausa: a cópia que o jogador pediu abre o preço');
  // The player's old clipboard put back after a macro (often the last item) is never priced.
  wait.pending = { until: Date.now() + 5000, locked: true };
  await watch.noteOwnWrite(Promise.resolve().then(() => ((clip.text = ITEM), { seq: ++clip.seq, text: ITEM })));
  await watch.clipboardTick();
  same([opened(), wait.pending !== null], [1, true], 'pausa: o item antigo devolvido depois de uma macro não abre o preço');
  shared.suppressClipUntil = 0;

  // The Ctrl key is only polled with the game in front.
  const intervals = new Map();
  let next = 1;
  const saved = [globalThis.setInterval, globalThis.clearInterval];
  globalThis.setInterval = (_fn, ms) => (intervals.set(next, ms), next++);
  globalThis.clearInterval = (id) => void intervals.delete(id);
  const running = () => [...intervals.values()].sort((a, b) => a - b);
  shared.config = { itemInfo: { enabled: true } };
  shared.hotkeysActive = false;
  watch.startClipboardWatch();
  same(running(), [200], 'tecla Ctrl: fora do jogo não é lida');
  shared.hotkeysActive = true;
  watch.syncCtrlPoll();
  same(running(), [25, 200], 'tecla Ctrl: lida com o jogo na frente');
  watch.stopClipboardWatch();
  same(running(), [], 'tecla Ctrl: parar a área de transferência para os dois');
  watch.startClipboardWatch();
  same(running(), [25, 200], 'tecla Ctrl: ligar já dentro do jogo');
  watch.stopClipboardWatch();
  [globalThis.setInterval, globalThis.clearInterval] = saved;
  shared.hotkeysActive = false;
}

// ---------- Crashed page (crash-reload.cjs) ----------
{
  const calls = [];
  const { reloadOnCrash, RELOAD_GAP_MS } = requireMain('windowing/crash-reload.cjs', { electron: {}, real: [...real, 'app/lang.cjs'], calls });
  const waits = [];
  const savedTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms) => (waits.push(ms), fn());
  const loads = [];
  let crash = null;
  const win = { isDestroyed: () => false, loadURL: async (url) => void loads.push(url), webContents: { on: (_ev, fn) => (crash = fn) } };
  reloadOnCrash(win, 'hud', () => 'gde://overlay/index.html#/hud');
  crash({}, { reason: 'crashed' });
  crash({}, { reason: 'crashed' });
  same(loads, ['gde://overlay/index.html#/hud', 'gde://overlay/index.html#/hud'], 'página travada: carrega o endereço completo de novo');
  ok(waits[0] === 0 && waits[1] > RELOAD_GAP_MS - 1000 && waits[1] <= RELOAD_GAP_MS, 'página travada: a segunda vez espera');
  shared.quitting = true;
  crash({}, { reason: 'killed' });
  same(loads.length, 2, 'página travada: fechando o app não recarrega');
  shared.quitting = false;
  globalThis.setTimeout = savedTimeout;

  const savedNow = Date.now;
  let clock = savedNow();
  Date.now = () => clock;
  globalThis.setTimeout = (fn, ms) => ((clock += ms), fn());
  const notices = () => calls.filter(([, fn]) => fn === 'notify').length;
  loads.length = 0;
  reloadOnCrash(win, 'hud', () => 'x');
  for (let i = 0; i < 10; i++) crash({}, { reason: 'crashed' }), (clock += 1000);
  same([loads.length, notices()], [2, 1], 'página que sempre trava: para na terceira queda seguida e avisa uma vez');
  loads.length = 0;
  reloadOnCrash(win, 'hud', () => 'x');
  for (let i = 0; i < 10; i++) crash({}, { reason: 'crashed' }), (clock += 10 * 60_000);
  same([loads.length, notices()], [10, 1], 'quedas longe uma da outra: sempre recarrega');
  Date.now = savedNow;
  globalThis.setTimeout = savedTimeout;
}

// ---------- Two monitors: area layouts after a smaller screen (layout-window.cjs) and OBS layers (obs-mirror.cjs) ----------
{
  const small = { bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
  const big = { bounds: { x: 0, y: 0, width: 3840, height: 1080 }, workArea: { x: 0, y: 0, width: 3840, height: 1040 } };
  let display = small;
  let savedAt = null;
  let nearest = () => display;
  const mouse = () => ({ x: 0, y: 0, mouse: true });
  const drag = requireMain('windowing/overlay-drag.cjs', { electron: { screen: { getDisplayNearestPoint: (p) => nearest(p), getCursorScreenPoint: mouse }, ipcMain: { on() {} } }, real });
  const layouts = requireMain('windowing/layout-window.cjs', {
    electron: { screen: { getDisplayNearestPoint: (p) => nearest(p), getCursorScreenPoint: mouse }, ipcMain: { on() {} } },
    real: [...real, 'windowing/overlay-card.cjs'],
    stubs: {
      'windowing/zoom.cjs': { kindZoom: () => 1 },
      'app/win32.cjs': { foregroundInfo: () => ({ poeFocused: true }) },
      'windowing/overlay-drag.cjs': { ...drag, savedPos: () => savedAt },
      'windowing/overlay-resize.cjs': { createCardResize: () => ({ refit: () => false, sendSide() {} }) },
      'windowing/game-place.cjs': { uiWorkArea: (d) => d.workArea },
    },
  });
  let bounds = { x: 2100, y: 300, width: 370, height: 440 };
  shared.layoutWin = { isDestroyed: () => false, getBounds: () => bounds, setBounds: (b) => (bounds = b) };
  layouts.resizeLayoutWindow();
  same(bounds, { x: 1550, y: 300, width: 370, height: 440 }, 'tela menor: os layouts da área voltam para dentro dela');
  // Open while the big screen goes away and comes back: it returns to where the player left it.
  display = big;
  savedAt = { x: 2100, y: 300 };
  Object.assign(shared.layoutWin, { __ready: true, showInactive() {}, hide() {} });
  await layouts.toggleLayouts();
  const seen = [bounds.x];
  for (const d of [small, big]) {
    display = d;
    layouts.resizeLayoutWindow();
    seen.push(bounds.x);
  }
  same(seen, [2100, 1550, 2100], 'tela grande de volta: os layouts abertos voltam para onde o jogador deixou');
  // Never moved by the player: it stays in its monitor, wherever the mouse is.
  savedAt = null;
  bounds = { x: 1550, y: 300, width: 370, height: 440 };
  const second = { bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, workArea: { x: 1920, y: 0, width: 1920, height: 1040 } };
  nearest = (p) => (p.mouse || p.x >= 1920 ? second : small);
  layouts.resizeLayoutWindow();
  same(bounds.x, 1550, 'layouts sem posição salva: mudar o tamanho não troca de monitor');
  layouts.closeLayouts();
  shared.layoutWin = null;
}
{
  const [left, right] = [0, 1920].map((x) => ({ bounds: { x, y: 0, width: 1920, height: 1080 } }));
  const moved = {};
  const page = (id, b, url) => ({
    id,
    webContents: { getURL: () => url, on() {} },
    getBounds: () => b,
    getBackgroundColor: () => '#000',
    getNativeWindowHandle: () => null,
    isDestroyed: () => false,
    isVisible: () => true,
    isMinimized: () => false,
    isMaximized: () => false,
    isFullScreen: () => false,
    isFocused: () => true,
    on: (ev, fn) => ev === 'move' && (moved[id] = fn),
  });
  const main = page(1, { x: 300, y: 100, width: 1320, height: 820 }, 'gde://overlay/index.html#/campanha');
  const card = page(2, { x: 2000, y: 50, width: 400, height: 300 }, 'gde://overlay/index.html#/price');
  const hud = page(3, { x: 500, y: 20, width: 600, height: 80 }, 'gde://overlay/index.html#/timer');
  const wins = [main, card, hud];
  const on = {};
  const layers = {};
  const obsCalls = [];
  const hideLayer = (name) => delete layers[name];
  let game = right.bounds;
  let focused = main;
  let tick;
  const obs = requireMain('server/obs-mirror.cjs', {
    electron: {
      app: { on() {} },
      ipcMain: { on: (k, fn) => (on[k] = fn), handle() {} },
      screen: { getPrimaryDisplay: () => left, getDisplayMatching: (b) => (b.x >= 1920 ? right : left) },
      BrowserWindow: { getAllWindows: () => wins, getFocusedWindow: () => focused, fromWebContents: (w) => w, fromId: () => null },
    },
    real: [...real, 'server/obs-focus.cjs'],
    stubs: { 'app/win32.cjs': { windowZOrder: () => null, isKeyDown: () => false }, 'windowing/game-place.cjs': { gameBounds: () => game }, 'app/constants.cjs': { DEV_URL: '', RENDERER_DIR: '/app' } },
    calls: obsCalls,
  });
  shared.config = { obs: { enabled: true, key: 'k' } };
  shared.mainWin = main;
  shared.obs = { running: true, hasClients: true, hideLayer, removeLayer: hideLayer, setLayer: (name, r) => (layers[name] = r.x), ...Object.fromEntries(['start', 'stop', 'setScreen', 'publishApp', 'publishCursor'].map((k) => [k, () => undefined])) };
  const savedInterval = globalThis.setInterval;
  globalThis.setInterval = (fn) => ((tick ??= fn), 0);
  obs.registerObsIpc();
  obs.syncObsServer({ obs: { key: 'k' } });
  tick();
  for (const w of wins) on['obs:app-event']({ sender: w }, { base: '', event: { type: 2 } });
  tick();
  same(layers, { main: 300, w2: 80, w3: 500 }, 'OBS com dois monitores: o cartão conta do monitor do jogo; a janela do app e o HUD deixados no outro contam dele');
  // Between two ticks OBS follows a dragged window by its own move events.
  Object.assign(card.getBounds(), { x: 2300 });
  moved[2]();
  Object.assign(hud.getBounds(), { x: 700 });
  moved[3]();
  same(layers, { main: 300, w2: 380, w3: 700 }, 'OBS com dois monitores: arrastar um cartão ou o HUD não faz ele pular na imagem');
  Object.assign(card.getBounds(), { x: 2000 });
  Object.assign(hud.getBounds(), { x: 500 });
  game = left.bounds;
  tick();
  same(layers, { main: 300, w2: 2000, w3: 500 }, 'OBS com o jogo no monitor principal: o que está no outro monitor fica fora da imagem');

  // Trade requests (names and prices of other people) and websites (logins) never go to the stream.
  shared.treqWin = page(4, { x: 10, y: 10, width: 400, height: 150 }, 'gde://overlay/index.html#/trade-requests-card');
  wins.push(shared.treqWin, page(5, { x: 0, y: 0, width: 800, height: 600 }, 'https://pathofexile2.com/login'));
  shared.lastFg = { available: true, poeFocused: true };
  main.isFocused = () => false;
  focused = null;
  tick();
  for (const w of wins) on['obs:app-event']({ sender: w }, { base: '', event: { type: 2 } });
  tick();
  same(layers, { w2: 2000, w3: 500 }, 'OBS com o jogo na frente: só os painéis aparecem, nunca os pedidos de compra nem um site');
  ok(
    obsCalls.some(([, fn, [w, channel, value]]) => fn === 'send' && w === main && channel === 'obs:app-view' && value === false),
    'OBS com o jogo na frente: a janela do app para de ser gravada',
  );
  shared.lastFg = { available: true, poeFocused: false };
  tick();
  same(layers, {}, 'OBS com outro programa na frente: nenhum painel aparece');
  shared.lastFg = null;
  shared.treqWin = null;
  globalThis.setInterval = savedInterval;
  shared.obs = null;
  shared.mainWin = null;
}

// ---------- Price and compare cards beside the game's panel (game-place.cjs) ----------
{
  let client = null;
  const place = requireMain('windowing/game-place.cjs', {
    electron: { screen: { screenToDipRect: (_w, r) => r } },
    real: [...real, 'windowing/ultrawide.cjs'],
    stubs: { 'app/win32.cjs': { gameClientRect: () => client } },
  });
  shared.config = {};
  const full = { x: 0, y: 0, width: 2560, height: 1440 };
  // The inventory takes 887 px of a game 1440 px tall and 555 px of one 900 px tall.
  same(place.besidePanel({ x: 2000, y: 500 }, full, 500), { x: 2560 - 887 - 500, y: 0 }, 'cartão: sem a janela do jogo usa a tela');
  client = full;
  same(place.besidePanel({ x: 300, y: 500 }, full, 500), { x: 887, y: 0 }, 'cartão: jogo em tela cheia, lado esquerdo');
  client = { x: 300, y: 200, width: 1600, height: 900 };
  same(place.besidePanel({ x: 1700, y: 600 }, full, 500), { x: 1900 - 555 - 500, y: 200 }, 'cartão: jogo em janela, ao lado do inventário da janela');
  same(place.besidePanel({ x: 2400, y: 600 }, full, 500), { x: 2560 - 887 - 500, y: 0 }, 'cartão: mouse fora da janela do jogo usa a tela');
}

// ---------- Files sent to the overlays (overlays.cjs, file-types.cjs) ----------
{
  const { FILE_TYPES, fileType } = require('../main/src/app/file-types.cjs');
  const walk = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => path.extname(e.name).toLowerCase()) : []);
  const found = new Set([...walk(path.join(ROOT, 'renderer', 'public')), ...walk(path.join(ROOT, 'dist', 'guia-do-exilado', 'browser')), '.html', '.js', '.css', '.woff', '.woff2']);
  same([...found].filter((ext) => !(ext in FILE_TYPES)), [], 'arquivos: todo tipo de arquivo da tela tem o seu tipo');
  same([fileType('a/B.JPG'), fileType('x.bin')], ['image/jpeg', 'application/octet-stream'], 'arquivos: tipo pelo nome');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-janelas-'));
  // Retried: Windows can hold a file for a moment after it was closed.
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const app = path.join(dir, 'app');
  fs.mkdirSync(path.join(app, 'art'), { recursive: true });
  const files = { 'index.html': '<h1>Guia</h1>', 'main.js': 'export {};', 'art/Anel de Rubi.jpg': 'JPG' };
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(app, name), text);
  // A folder beside the app's whose name starts the same.
  fs.mkdirSync(path.join(dir, 'app-antigo'));
  fs.writeFileSync(path.join(dir, 'app-antigo', 'segredo.txt'), 'segredo');

  let serve;
  requireMain('windowing/overlays.cjs', {
    electron: { protocol: { handle: (_scheme, fn) => (serve = fn) } },
    real: [...real, 'app/file-types.cjs'],
    stubs: { 'app/constants.cjs': { RENDERER_DIR: app, DEV_URL: '' } },
  }).registerOverlayProtocol();
  const ask = async (address) => {
    const r = await serve({ url: 'gde://overlay/' + address });
    return r.ok ? [r.headers.get('content-type'), await r.text()] : r.status;
  };
  const PAGE = ['text/html; charset=utf-8', files['index.html']];
  same([await ask('index.html#/hud'), await ask('')], [PAGE, PAGE], 'overlay: a página abre como página');
  same(await ask('main.js?v=2'), ['text/javascript; charset=utf-8', files['main.js']], 'overlay: o código sai com o tipo que o navegador aceita');
  same(await ask('art/Anel%20de%20Rubi.jpg'), ['image/jpeg', 'JPG'], 'overlay: imagem com espaço no nome');
  same([await ask('art/nada.png'), await ask('art')], [404, 404], 'overlay: arquivo que não existe responde 404 em vez de falhar');
  same([await ask('..%2fapp-antigo%2fsegredo.txt'), await ask('%E0%A4%A')], [404, 400], 'overlay: nada de fora da pasta do app, nem endereço quebrado');
}

// ---------- Windows notices (notify.cjs) ----------
{
  v8.setFlagsFromString('--expose-gc');
  const collectGarbage = async () => {
    await new Promise((r) => setImmediate(r));
    vm.runInNewContext('gc')();
  };
  // Kept here only weakly, like a notice Windows still shows: the app has to hold it.
  const onScreen = [];
  class Notification extends EventEmitter {
    static isSupported = () => supported;
    show() {
      onScreen.push(new WeakRef(this));
    }
  }
  let supported = false;
  const { notify } = requireMain('app/notify.cjs', { electron: { Notification } });
  const opened = [];
  const show = (title) => notify({ title }, () => opened.push(title));
  const click = (i) => onScreen.at(i)?.deref()?.emit('click');
  show('sem suporte');
  same(onScreen.length, 0, 'aviso: Windows sem avisos não mostra nada nem falha');
  supported = true;
  show('castelo');
  show('pedido');
  await collectGarbage();
  click(0);
  click(1);
  same(opened, ['castelo', 'pedido'], 'aviso: clicar num aviso que ficou um tempo na tela ainda abre o que ele anuncia');
  for (let i = 0; i < 100; i++) show('ignorado ' + i);
  await collectGarbage();
  ok(onScreen.filter((n) => n.deref()).length < 100, 'aviso: os que ninguém clicou não se acumulam na memória');
  click(-1);
  same(opened.at(-1), 'ignorado 99', 'aviso: depois de muitos avisos ignorados, clicar no mais novo ainda funciona');
}

// ---------- What the page asks reaches the main process (preload.cjs) ----------
{
  const handlers = new Map();
  let page;
  let token = 'T';
  requireMain('preload.cjs', {
    electron: {
      contextBridge: { exposeInMainWorld: (_name, api) => (page = api) },
      // Electron copies what goes through.
      ipcRenderer: { invoke: async (channel, ...args) => structuredClone(await handlers.get(channel)({}, ...structuredClone(args))), on() {}, send() {} },
    },
  });
  const services = ['services-ipc', 'services-login', 'services-model', 'vouch-reminders'].map((n) => `services/${n}.cjs`);
  const loginSession = { setPermissionRequestHandler() {}, clearStorageData: async () => undefined };
  requireMain(services[0], {
    electron: {
      app: { getPath: () => path.join(os.tmpdir(), 'gde-nada') },
      ipcMain: { handle: (k, fn) => handlers.set(k, fn) },
      session: { fromPartition: () => loginSession },
    },
    real: [...real, 'app/lang.cjs', ...services],
    stubs: {
      'host-files/store.cjs': { JsonStore: class { read = () => null; write = () => true; } },
      'services/services-client.cjs': {
        BASE_URL: 'https://x.test',
        clockSkew: () => 0,
        getToken: async () => token,
        clearToken: async () => (token = ''),
        call: () => Promise.reject(new Error('sem internet')),
      },
    },
  }).registerServicesIpc();
  const first = await page.services.logout(false);
  same([first.ok, token], [false, 'T'], 'sair dos Serviços sem internet: avisa e continua conectado');
  const again = await page.services.logout(true);
  same([again.ok, again.data?.loggedIn, token], [true, false, ''], 'sair dos Serviços sem internet: insistir sai neste computador');
}

// ---------- New resolution or monitor (refit.cjs) ----------
// Last: it loads all the window modules for real.
{
  const on = {};
  const calls = [];
  const refit = requireMain('windowing/refit.cjs', {
    electron: { screen: { on: (ev, fn) => (on[ev] = fn) } },
    real,
    stubs: { 'windowing/overlays.cjs': { overlayWindows: () => ['a', 'b'] } },
    calls,
  });
  mock.timers.enable({ apis: ['setTimeout'] });
  refit.watchScreens();
  const names = () => calls.map(([, fn]) => fn);
  on['display-metrics-changed']({}, {}, ['workArea']);
  mock.timers.tick(5000);
  same(names(), [], 'tela: a barra de tarefas sumindo não mexe nas janelas');
  on['display-removed']();
  mock.timers.tick(100);
  on['display-metrics-changed']({}, {}, ['bounds', 'workArea']);
  mock.timers.tick(5000);
  mock.timers.reset();
  same(names().filter((n) => n === 'applyZoom').length, 2, 'tela: cada janela recebe o zoom novo uma vez');
  same(names().filter((n) => n === 'refitHud').length, 1, 'tela: o HUD volta para dentro da tela');

  const windowModules = fs.readdirSync(path.join(ROOT, 'main', 'src', 'windowing')).filter((f) => /^(widgets|[\w-]+-window)\.cjs$/.test(f));
  const electron = { app: { getPath: () => '' }, ipcMain: { on() {}, handle() {} }, screen: {}, session: {} };
  const resizers = windowModules.flatMap((f) => Object.keys(requireMain('windowing/' + f, { electron, real: [...real, 'windowing/overlay-card.cjs'] }))).filter((k) => k.startsWith('resize'));
  ok(resizers.length > 5, 'tela: as janelas sobre o jogo sabem se ajustar');
  same(resizers.filter((k) => !names().includes(k)), [], 'tela: nenhuma janela sobre o jogo fica de fora do ajuste');
}

done();
