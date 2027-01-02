// Usage: npm run test:in-game
// While the player goes in and out of the game: a quick Ctrl+C on an item, a chat macro during a price check and the drawing board
// under the Guide. Real modules together; Electron, Win32, the other windows and the clock are faked.
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import { collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('dentro do jogo');
const require = createRequire(import.meta.url);
const shared = require('../main/src/app/shared.cjs');
// With it set the app reads every copy, for screenshots.
delete process.env.GDE_SNAPSHOT_DIR;
const item = (name) => `Item Class: Rings\r\nRarity: Rare\r\n${name}\r\nRuby Ring\r\n`;

// ---------- The computer ----------
const pc = { front: 'browser', ctrl: false, wakeUps: 0, clip: '', seq: 1, counts: true, reads: 0, heldUntil: 0, chat: [], late: 0, popups: [], prices: [], price: null };
const copy = (text) => {
  pc.clip = text;
  pc.seq++;
};
class ClipboardItem {
  constructor(data) {
    this.data = data;
  }
}
const clipboard = {
  // Held by another program, it reads as empty.
  readText: async () => {
    pc.reads++;
    pc.duringRead?.();
    pc.duringRead = null;
    return Date.now() < pc.heldUntil ? '' : pc.clip;
  },
  writeText: async (text) => copy(text),
  read: async () => {
    const text = pc.clip;
    return [{ types: ['text/plain'], getType: async () => ({ text: async () => text }) }];
  },
  write: async ([{ data }]) => copy(await data['text/plain'].text()),
  clear: () => copy(''),
};
class BrowserWindow {
  static getFocusedWindow() {
    return pc.front === 'guide' ? {} : null;
  }
  constructor() {
    this.visible = false;
    this.webContents = { on() {}, setBackgroundThrottling() {} };
    for (const k of ['setAlwaysOnTop', 'setIgnoreMouseEvents', 'loadURL', 'on', 'setBounds']) this[k] = () => undefined;
  }
  isDestroyed() {
    return false;
  }
  isVisible() {
    return this.visible;
  }
  showInactive() {
    this.visible = true;
  }
  hide() {
    this.visible = false;
  }
}
const keys = new Map();
const electron = {
  app: { on() {} },
  ipcMain: { on() {}, handle() {} },
  powerMonitor: { getSystemIdleTime: () => 0 },
  clipboard,
  ClipboardItem,
  BrowserWindow,
  globalShortcut: { register: (key, press) => !!keys.set(key, press), unregisterAll() {} },
};
const stubs = {
  'app/win32.cjs': {
    COPY_WAIT_MS: 1000,
    clipboardSequence: () => (pc.counts ? pc.seq : null),
    foregroundInfo: () => ({ available: true, poeFocused: pc.front === 'game', className: '' }),
    foregroundHandle: () => null,
    gameWindowExists: () => true,
    isKeyDown: () => pc.ctrl,
    // The game answers the omnikey a moment later, or not at all.
    sendItemCopy: () =>
      pc.answer &&
      setTimeout(() => {
        copy(pc.answer);
        if (pc.held) pc.heldUntil = Date.now() + 26;
      }, 30),
    vkOf: () => 0x14,
    modifiersOf: () => [],
    keyRepeatDelayMs: () => 250,
    // `late`: the game is loading and only reads the keys after that long.
    sendChatPaste: async () => {
      const read = () => pc.chat.push(pc.clip);
      if (pc.late) setTimeout(read, pc.late);
      else read();
      return true;
    },
  },
  'windowing/price-window.cjs': {
    priceRequestAge: () => (pc.price ? Date.now() - pc.price.since : -1),
    hasPendingPrice: () => !!pc.price,
    takePendingPrice: () => {
      const p = pc.price;
      pc.price = null;
      return p;
    },
    showPrice: (text) => pc.prices.push(text),
  },
  'windowing/compare-window.cjs': { compareRequestAge: () => -1 },
  'windowing/item-window.cjs': { showItem: (text) => pc.popups.push(text) },
  'windowing/overlays.cjs': { whenOverlayReady: async () => true },
  'windowing/game-place.cjs': { gameBounds: () => ({ x: 0, y: 0, width: 1920, height: 1080 }) },
};
const real = [
  'app/shared.cjs',
  'app/item-text.cjs',
  'shortcuts/clipboard-watch.cjs',
  'shortcuts/clip-content.cjs',
  'shortcuts/clip-restore.cjs',
  'shortcuts/chat.cjs',
  'shortcuts/controller-play.cjs',
  'shortcuts/hotkeys.cjs',
  'shortcuts/one-press.cjs',
  'windowing/whiteboard-window.cjs',
  'windowing/overlay-show.cjs',
];
const load = (file) => requireMain(file, { electron, real, stubs });

// Time only moves here, in small steps so the app's own timers run in their order.
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 11, 24) });
const pass = async (ms) => {
  for (let t = 0; t < ms; t += 25) {
    mock.timers.tick(25);
    await new Promise((r) => setImmediate(r));
  }
};

const { pollEnv, syncHotkeys } = load('shortcuts/game-focus.cjs');
const { startClipboardWatch, copyWaitEnded } = load('shortcuts/clipboard-watch.cjs');
const { registerHotkeys } = load('shortcuts/hotkeys.cjs');
const { sendChatCommand, giveBackNow } = load('shortcuts/chat.cjs');
const { copySaved } = load('shortcuts/clip-restore.cjs');
const { toggleWhiteboard } = load('windowing/whiteboard-window.cjs');
// Counts how often the app's timers wake it up.
const every = setInterval;
globalThis.setInterval = (fn, ms) => every(() => (pc.wakeUps++, fn()), ms);
// As main.cjs starts them, with the game still closed.
startClipboardWatch();
const watchedFrom = Date.now();
setInterval(pollEnv, 1000);
// Leaving the game only counts after a moment, so two checks go by.
const goTo = async (where) => {
  pc.front = where;
  await pass(2000);
};
// Down and up again between two clipboard checks: only the fast reading of the key sees it.
const tapCtrlC = async (text) => {
  pc.ctrl = true;
  await pass(50);
  pc.ctrl = false;
  copy(text);
  await pass(200);
};

// ---------- Quick Ctrl+C ----------
{
  await goTo('browser');
  await tapCtrlC(item('Do Navegador'));
  same(pc.popups, [], 'fora do jogo: um item copiado em outro programa não abre o card');
  await goTo('game');
  copy(item('De Outro Programa'));
  await pass(200);
  same(pc.popups, [], 'dentro do jogo: um item copiado sem o jogador apertar Ctrl não abre o card');
  await tapCtrlC(item('Gale Loop'));
  same(pc.popups, [item('Gale Loop')], 'dentro do jogo: um toque rápido de Ctrl+C abre o card do item');
  // Eight copies, each at another moment between two of the normal clipboard checks.
  pc.popups = [];
  for (let i = 0; i < 8; i++) {
    pc.ctrl = true;
    await pass(50);
    copy(item('Pain Loop'));
    pc.ctrl = false;
    await pass(50);
    same(pc.popups.length, i + 1, `dentro do jogo: o card do Ctrl+C abre na hora, em qualquer momento (${i + 1})`);
    await pass(1125);
  }
  copy(item('De Outro Programa'));
  await pass(500);
  same(pc.popups.length, 8, 'dentro do jogo: um segundo depois do Ctrl, a cópia de outro programa segue sem ser lida');
  // A clipboard history that reads each copy holds it for a moment; the card comes with the next normal check, wherever that one is.
  pc.popups = [];
  for (const sinceCheck of [0, 50, 100, 150]) {
    pc.ctrl = true;
    await pass(50);
    while ((Date.now() - watchedFrom) % 200 !== sinceCheck) await pass(25);
    copy(item('Storm Loop'));
    pc.heldUntil = Date.now() + 26;
    await pass(50);
    pc.ctrl = false;
    await pass(400);
  }
  same(pc.popups.length, 4, 'dentro do jogo: com outro programa segurando a cópia por um instante, o card ainda abre, uma vez cada');
  // The price check the player asked for waits for the same copy.
  for (let i = 0; i < 8; i++) {
    pc.price = { since: Date.now(), until: Date.now() + 1000, locked: true };
    await pass(25 * i);
    copy(item('Storm Loop'));
    pc.heldUntil = Date.now() + 26;
    await pass(1000 - 25 * i);
  }
  same([pc.prices.length, pc.popups.length], [8, 4], 'dentro do jogo: com outro programa segurando a cópia por um instante, o preço pedido também abre');
  // The game's copy arrives while the app still reads the one before it.
  pc.popups = [];
  pc.ctrl = true;
  await pass(50);
  pc.duringRead = () => copy(item('Rune Loop'));
  copy('texto');
  await pass(100);
  pc.ctrl = false;
  await pass(1200);
  same(pc.popups, [item('Rune Loop')], 'dentro do jogo: item copiado enquanto o app lê a cópia anterior abre uma vez só');
  pc.reads = 0;
  pc.ctrl = true;
  await pass(50);
  copy('');
  await pass(900);
  pc.ctrl = false;
  same(pc.reads, 2, 'dentro do jogo: uma cópia vazia não é lida sem parar');
  await pass(1200);
  pc.popups = [item('Gale Loop')];
  await goTo('browser');
  await tapCtrlC(item('Do Navegador'));
  same(pc.popups.length, 1, 'de volta ao navegador: Ctrl+C não abre mais nada');
  // Following the Ctrl key takes 40 checks a second: too many for an app waiting in the tray.
  pc.wakeUps = 0;
  await pass(1000);
  ok(pc.wakeUps < 20, 'de volta ao navegador: o app deixa de acompanhar a tecla Ctrl e quase não trabalha');
}

// ---------- Back to the game and an item copied at once ----------
for (const ms of [25, 400, 800]) {
  let told = 0;
  const tell = () => told++;
  await goTo('browser');
  shared.onGameFocused.push(tell);
  // The app hears at once that the game is in front, before its next full check.
  pc.front = 'game';
  syncHotkeys();
  await pass(ms);
  await tapCtrlC(item(`Anel ${ms}`));
  await pass(1500);
  shared.onGameFocused.splice(shared.onGameFocused.indexOf(tell), 1);
  same(told, 1, `volta ao jogo com um item copiado ${ms} ms depois: ligas e filtro são conferidos do mesmo jeito`);
}

// ---------- Omnikey ----------
{
  await goTo('game');
  registerHotkeys();
  Object.assign(pc, { popups: [], answer: item('Doom Loop') });
  // Eight presses, each at another moment between two of the normal clipboard checks.
  for (let i = 0; i < 8; i++) {
    keys.get('Capslock')();
    await pass(100);
    same(pc.popups.length, i + 1, `omnikey: o card abre logo depois da cópia (${i + 1})`);
    await pass(1025);
  }
  keys.get('Capslock')();
  await pass(100);
  pc.front = 'browser';
  Object.assign(pc, { reads: 0, popups: [] });
  copy(item('Do Navegador'));
  await pass(1000);
  same([pc.reads, pc.popups], [0, []], 'omnikey: o que o jogador copia em outro programa logo depois não é lido nem abre o card');
  await goTo('game');
  Object.assign(pc, { popups: [], held: true });
  for (let i = 0; i < 8; i++) {
    keys.get('Capslock')();
    await pass(1125);
  }
  same(pc.popups.length, 8, 'omnikey: com outro programa segurando a cópia por um instante, o card ainda abre');
  pc.held = false;
  pc.answer = '';
  keys.get('Capslock')();
  await pass(2000);
  pc.wakeUps = 0;
  await pass(1000);
  ok(pc.wakeUps < 50, `omnikey: sem cópia do jogo, a procura rápida acaba sozinha (${pc.wakeUps})`);
}

// ---------- Waystone rating with the item card turned off ----------
{
  await goTo('game');
  const waystones = [
    'Item Class: Waystones\r\nRarity: Rare\r\nStained Charge\r\nWaystone (Tier 15)\r\n',
    'Classe do Item: Pedras-guia\r\nRaridade: Raro\r\nExpedição Pesadelo\r\nPedra-guia (Nível 15)\r\n',
  ];
  // As when a switch changes in the settings: the watch starts or stops by itself.
  const opened = async (itemInfo, mapInfo) => {
    shared.config = { itemInfo: { enabled: itemInfo }, mapInfo: { enabled: mapInfo }, price: { enabled: false } };
    startClipboardWatch();
    pc.popups = [];
    for (const text of [item('Gale Loop'), ...waystones]) {
      await tapCtrlC(text);
      await pass(1200);
    }
    return pc.popups;
  };
  same(await opened(false, true), waystones, 'waystone: com o card do item desligado, só a waystone copiada abre o painel');
  same(await opened(false, false), [], 'waystone: com os dois desligados, nada abre');
  same(await opened(true, false), [item('Gale Loop'), ...waystones], 'waystone: só com o card do item ligado, ela abre como qualquer item');
  shared.config = {};
  startClipboardWatch();
}

// ---------- Chat macro with the game slow to answer ----------
// A bit more than the message stays on the clipboard.
const BACK_MS = 1700;
for (const counts of [true, false]) {
  const how = counts ? '' : ' (sem o contador do Windows)';
  Object.assign(pc, { counts, chat: [], prices: [] });
  await goTo('game');
  for (const late of [300, 1200]) {
    copy('texto do jogador');
    Object.assign(pc, { late, chat: [] });
    await sendChatCommand('/hideout');
    await pass(BACK_MS);
    same([pc.chat, pc.clip], [['/hideout'], 'texto do jogador'], `macro com o jogo travado por ${late} ms: vai o comando, e depois volta o que estava copiado${how}`);
  }
  Object.assign(pc, { late: 0, chat: [] });
  await sendChatCommand('/hideout');
  await pass(700);
  pc.front = 'browser';
  await pass(700);
  const before = pc.clip;
  await pass(200);
  same([before, pc.clip], ['/hideout', 'texto do jogador'], `macro: o que estava copiado volta em 1,5 segundo, com o jogo na frente ou não${how}`);
  await goTo('game');
  await sendChatCommand('/hideout');
  await pass(1000);
  pc.late = 1200;
  await sendChatCommand('/kills');
  await pass(1000);
  same(pc.clip, '/kills', `segunda macro durante a espera: o texto do jogador não volta antes de o jogo ler a segunda${how}`);
  await pass(BACK_MS - 1000);
  same([pc.chat.at(-1), pc.clip], ['/kills', 'texto do jogador'], `segunda macro durante a espera: no fim volta o texto do jogador, e não o primeiro comando${how}`);
  pc.late = 0;
  await sendChatCommand('/hideout');
  await pass(500);
  pc.price = { since: Date.now(), until: Date.now() + 5000, locked: true };
  await pass(2500);
  ok(pc.price, `macro: nem o comando nem o texto que volta encerram um preço pedido depois${how}`);
  copy('texto que não é item');
  await pass(200);
  same(pc.price, null, `macro: poucos segundos depois, uma cópia sem item já encerra o preço pedido${how}`);
  await sendChatCommand('/hideout');
  await pass(500);
  copy('cópia durante a espera');
  await pass(BACK_MS);
  same(pc.clip, 'cópia durante a espera', `macro: a cópia feita durante a espera fica${how}`);
  copy('texto do jogador');
  await sendChatCommand('/hideout');
  await pass(1000);
  await giveBackNow();
  same([pc.clip, giveBackNow()], ['texto do jogador', null], `macro e fechar o app em seguida: volta o que estava copiado${how}`);
}

// ---------- Chat macro during a price check ----------
// With and without the clipboard counter of Windows.
for (const counts of [true, false]) {
  const how = counts ? '' : ' (sem o contador do Windows)';
  Object.assign(pc, { counts, chat: [], prices: [] });
  await goTo('game');
  // The last item copied is what the macro puts back.
  copy(item('Anel Antigo'));
  await pass(200);
  await sendChatCommand('/hideout');
  pc.price = { since: Date.now(), until: Date.now() + 15_000, locked: true };
  await pass(BACK_MS);
  same([pc.chat, pc.clip, pc.prices], [['/hideout'], item('Anel Antigo'), []], `macro: devolve o que estava copiado sem abrir o preço do item antigo${how}`);
  copy(item('Anel Novo'));
  await pass(200);
  same(pc.prices, [item('Anel Novo')], `macro: o preço pedido abre com o item que o jogo copiou${how}`);
  await sendChatCommand('/kills');
  copy('texto do jogador');
  await pass(BACK_MS);
  same(pc.clip, 'texto do jogador', `macro: o que o jogador copia logo depois não é trocado pelo antigo${how}`);
  pc.popups = [];
  await sendChatCommand('/hideout');
  await pass(700);
  await tapCtrlC(item('Gale Loop'));
  await pass(BACK_MS);
  same([pc.popups, pc.clip], [[item('Gale Loop')], item('Gale Loop')], `macro: Ctrl+C num item logo depois abre o card dele, uma vez só${how}`);
  copy('texto do jogador');
  await sendChatCommand('/hideout');
  await pass(700);
  await sendChatCommand('/kills');
  await pass(BACK_MS);
  same(pc.clip, 'texto do jogador', `duas macros seguidas: volta o que estava copiado antes da primeira${how}`);
  await sendChatCommand('/hideout');
  copy('copiado entre as duas');
  await pass(700);
  await sendChatCommand('/kills');
  await pass(BACK_MS);
  same(pc.clip, 'copiado entre as duas', `duas macros seguidas: o que o jogador copia entre elas não se perde${how}`);
}

// ---------- Price check right after a chat macro, with the clipboard given back ----------
for (const counts of [true, false]) {
  const how = counts ? '' : ' (sem o contador do Windows)';
  Object.assign(pc, { counts, chat: [], prices: [] });
  shared.config = { price: { restoreClipboard: true } };
  await goTo('game');
  const checkPrice = (answer) => {
    pc.price = { since: Date.now(), until: Date.now() + 1000, locked: true };
    copySaved(
      () => answer && setTimeout(() => copy(answer), 30),
      () => true,
    );
  };
  copy('texto do jogador');
  await sendChatCommand('/hideout');
  await pass(700);
  checkPrice(item('Anel Novo'));
  await pass(300);
  same([pc.prices, pc.clip], [[item('Anel Novo')], 'texto do jogador'], `macro e preço em seguida: o que o jogador tinha copiado volta${how}`);
  await pass(BACK_MS);
  same(pc.clip, 'texto do jogador', `macro e preço em seguida: e continua lá${how}`);
  copy('texto do jogador');
  await sendChatCommand('/hideout');
  await pass(700);
  checkPrice(null);
  await pass(500);
  pc.price = null;
  copyWaitEnded();
  await pass(BACK_MS);
  same(pc.clip, 'texto do jogador', `macro e preço sem item: o que o jogador tinha copiado volta${how}`);
  await sendChatCommand('/hideout');
  copy('cópia nova');
  await pass(700);
  checkPrice(item('Anel Novo'));
  await pass(BACK_MS);
  same(pc.clip, 'cópia nova', `macro, cópia do jogador e preço: volta a cópia mais nova${how}`);
}
shared.config = {};

// ---------- One key, one chat line ----------
{
  await goTo('game');
  pc.chat = [];
  for (const cut of ['\n', '\r\n', '\r', '\v', '\f', '\u0085', '\u2028', '\u2029']) await sendChatCommand(`@Ana olá, ação${cut}/kills`);
  await pass(3000);
  same(pc.chat, Array(8).fill('@Ana olá, ação'), 'chat: nenhuma quebra de linha manda uma segunda mensagem');
}

// ---------- Drawing board and the Guide over the game ----------
{
  shared.config = {};
  toggleWhiteboard();
  await pass(25);
  same(shared.whiteboardWin.isVisible(), true, 'lousa: abre por cima do jogo');
  shared.overGame = true;
  pc.front = 'guide';
  pollEnv();
  same(shared.whiteboardWin.isVisible(), false, 'lousa: some assim que o Guia abre por cima do jogo');
  shared.overGame = false;
  await goTo('game');
  same(shared.whiteboardWin.isVisible(), true, 'lousa: volta com o jogo');
}

done();
