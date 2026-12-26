// Usage: npm run test:game-notices
// Windows notices of the castles, the live search and the trade requests: when one comes, what it says and where a click takes the player.
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import v8 from 'node:v8';
import vm from 'node:vm';
import { collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('avisos do Windows');
const require = createRequire(import.meta.url);
const shared = require('../main/src/app/shared.cjs');
const { SITE } = require('../main/src/trade/trade-site.cjs');
const { RUN_MS, WARN_MS } = require('../main/src/trade/trade-live.cjs');
v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');
// Time only moves when the test says so.
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 11, 24, 12) });
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};
const pass = async (ms) => {
  mock.timers.tick(ms);
  await settle();
};

// ---------- The desktop ----------
const desk = { front: 'browser', shown: [], handlers: {} };
// Windows keeps the notice on screen but not our object: the click only works while the app still holds it.
class Notification {
  static isSupported() {
    return true;
  }
  constructor(options) {
    this.options = options;
    this.listeners = {};
  }
  on(event, fn) {
    this.listeners[event] = fn;
  }
  show() {
    const { title, body, silent } = this.options;
    desk.shown.push({ title, body, silent, notice: new WeakRef(this) });
  }
}
const newNotices = () => desk.shown.splice(0);
const texts = (list) => list.map((n) => [n.title, n.body]);
// The player comes back minutes later, after the app cleaned its memory.
async function clickLater(n) {
  await settle();
  gc();
  n.notice.deref()?.listeners.click?.();
  await settle();
}
const page = { hash: '#/campanha' };
shared.mainWin = {
  isDestroyed: () => false,
  webContents: { send() {}, isLoading: () => false, executeJavaScript: async (code) => new Function('location', code)(page) },
};
const opens = async (n) => {
  desk.front = 'browser';
  page.hash = '#/campanha';
  await clickLater(n);
  return [desk.front, page.hash];
};

class MemoryStore {
  read() {
    return null;
  }
  write() {
    return true;
  }
}
const electron = {
  app: { getPath: () => 'nowhere' },
  ipcMain: { handle: (channel, fn) => (desk.handlers[channel] = fn), on() {} },
  net: { fetch: async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ data: castles }) }) },
  Notification,
};
const stubs = {
  'app/win32.cjs': { foregroundInfo: () => ({ poeFocused: desk.front === 'game' }), focusGameWindow: () => (desk.front = 'game') },
  'host-files/store.cjs': { JsonStore: MemoryStore },
  'windowing/main-window.cjs': { showMain: () => (desk.front = 'app') },
};
const REAL = ['app/shared.cjs', 'app/lang.cjs', 'app/notify.cjs'];
const load = (file, real, more = {}) => requireMain(file, { electron, real: [...REAL, ...real], stubs: { ...stubs, ...more } });
const ask = (channel, ...args) => desk.handlers[channel]({}, ...args);

// ---------- Castles ----------
let castles = [];
{
  const plain = { block_x: 0, block_y: 0, adjacent_castle_indices: [], flags: [], captured: '2026-12-20T10:00:00Z', faction: 'Ezomyte', relative_strength: 0.5, commanders: 10 };
  const row = (index, account, extra = {}) => ({ ...plain, index, account, ...extra });
  const taken = { faction: 'Karui', account: 'Rival#1234', captured: '2026-12-24T10:00:00Z' };
  const mine = (extra) => row(5, 'Eu#1234', { adjacent_castle_indices: [6], ...extra });
  const [near, friend] = [row(6, 'Outro#1234'), row(7, 'Amigo#1234')];
  shared.config = { castles: { account: 'Eu#1234', league: 'Conquerors of Wraeclast', follow: ['Amigo#1234'] } };
  const war = load('castles/castles-ipc.cjs', ['castles/castles.cjs', 'castles/castles-history.cjs']);
  war.registerCastlesIpc();
  const read = async (...rows) => {
    castles = rows;
    await pass(2 * 60 * 1000);
    await ask('castles:refresh');
    return newNotices();
  };
  same(texts(await read(mine(), near, friend)), [], 'castelos: a primeira leitura não avisa nada');
  const attacked = await read(mine({ flags: ['under_attack'] }), near, friend);
  same(texts(attacked), [['Seu castelo está sob ataque', 'Castelo 5 (Ezomyte).']], 'castelos: castelo atacado avisa');
  same(texts(await read(mine({ flags: ['under_attack'] }), near, friend)), [], 'castelos: o mesmo ataque não avisa de novo');
  const close = await read(mine(), { ...near, ...taken }, { ...friend, ...taken });
  same(
    texts(close),
    [['A guerra chegou perto', 'O Castelo 6, vizinho do seu, agora é dos Karui.'], ['Amigo#1234 perdeu um castelo', 'O Castelo 7 agora é dos Karui.']],
    'castelos: vizinho tomado e castelo de amigo perdido avisam',
  );
  const lost = await read(mine(taken), { ...near, ...taken }, { ...friend, ...taken });
  same(texts(lost), [['Você perdeu um castelo', 'O Castelo 5 agora é dos Karui.']], 'castelos: castelo perdido avisa');
  for (const n of [...attacked, ...close, ...lost]) same(await opens(n), ['app', '#/castelos'], `castelos: clicar em "${n.title}" abre a aba Castelos`);
  Object.assign(shared.config.castles, { notifyLost: false });
  await read(mine({ captured: '2026-12-24T11:00:00Z' }));
  same(texts(await read(mine({ ...taken, captured: '2026-12-24T12:00:00Z' }))), [], 'castelos: aviso desligado não aparece');
  war.stopCastles();
}

// ---------- Live search ----------
{
  let socket;
  globalThis.WebSocket = class {
    constructor() {
      socket = this;
    }
    close() {}
  };
  const card = { rows: 0, warnings: 0, shown: 0 };
  const hex = (n) => String(n).padStart(32, '0');
  const listing = { item: { name: 'Grim Reach', typeLine: 'Warmonger Bow' }, listing: { price: { amount: 5, currency: 'divine' } } };
  const reserves = [];
  const fetchListings = async (ids, _query, limits) => (reserves.push(limits?.reserve), ids.map((id) => ({ id, ...listing })));
  shared.trade = { liveBlockedUntil: () => 0, data: async () => ({ static: [] }), fetchListings };
  shared.config = { live: { card: true } };
  shared.gameMissing = false;
  const live = load('trade/trade-live-ipc.cjs', ['trade/trade.cjs', 'trade/trade-live.cjs', 'trade/trade-site.cjs', 'trade/request-item.cjs', 'app/security.cjs'], {
    'trade/trade-auth.cjs': { canSign: async () => true, authSession: () => ({ cookies: { get: async () => [] }, getUserAgent: () => 'x' }) },
    'windowing/live-window.cjs': {
      updateLive: ({ rows, warnings }, opts) => Object.assign(card, { rows: rows.length, warnings: warnings.length, shown: card.shown + (opts?.show ? 1 : 0) }),
    },
  });
  live.registerTradeLiveIpc();
  desk.front = 'browser';
  const { searches } = (await ask('live:add-link', `${SITE}/trade/search/poe2/Standard/abcd1234`, 'Arco novo')).data;
  socket.onopen();
  const push = async (...ids) => {
    await socket.onmessage({ data: JSON.stringify({ new: ids.map(hex) }) });
    await settle();
    return newNotices();
  };
  const one = await push(1);
  same(texts(one), [['Anúncio novo · Arco novo', 'Grim Reach Warmonger Bow · 5 divine']], 'busca ao vivo: fora do jogo o anúncio novo vira aviso');
  same(texts(await push(2, 3)).map(([title]) => title), ['2 anúncios novos · Arco novo'], 'busca ao vivo: vários de uma vez dão um aviso só');
  same(await opens(one[0]), ['app', '#/ferramentas?tab=live'], 'busca ao vivo: clicar no aviso abre a aba Busca ao vivo');
  ok(reserves.length > 0 && reserves.every((r) => r >= 2), `busca ao vivo: deixa vagas do site para o Ctrl+D (${reserves})`);
  desk.front = 'game';
  same([texts(await push(4)), card.rows, card.shown], [[], 4, 1], 'busca ao vivo: dentro do jogo aparece o card, sem aviso do Windows');

  desk.front = 'browser';
  await pass(RUN_MS - WARN_MS);
  const pausing = newNotices();
  same(texts(pausing), [['Busca ao vivo pausa em 2 min', 'Arco novo: renove na aba Busca ao vivo.']], 'busca ao vivo: avisa 2 minutos antes de pausar');
  same(await opens(pausing[0]), ['app', '#/ferramentas?tab=live'], 'busca ao vivo: clicar no aviso de pausa abre a aba para renovar');
  await ask('live:renew', searches[0].id);
  desk.front = 'game';
  await pass(RUN_MS - WARN_MS);
  same([texts(newNotices()), card.warnings, card.shown], [[], 1, 2], 'busca ao vivo: dentro do jogo a pausa avisa no card');
  live.stopTradeLive();
}

// ---------- Trade requests ----------
{
  const real = ['trade/whisper-parse.cjs', 'trade/request-list.cjs', 'trade/request-item.cjs'];
  const requests = load('trade/trade-requests-ipc.cjs', real, { 'app/constants.cjs': { RENDERER_DIR: '' } });
  shared.config = { tradeRequests: {} };
  const whisper = (player) => {
    const text = 'Hi, I would like to buy your Tabula Rasa listed for 3 divine in Standard (stash tab "Q1"; position: left 1, top 2)';
    requests.onWhisper({ player, text });
    return newNotices();
  };
  desk.front = 'browser';
  const first = whisper('Lumen');
  same(texts(first), [['Pedido de compra', 'Lumen quer Tabula Rasa por 3 divine']], 'pedido: fora do jogo o pedido vira aviso');
  same(first[0].silent, false, 'pedido: o aviso toca som');
  await clickLater(first[0]);
  same(desk.front, 'game', 'pedido: clicar no aviso traz o jogo para a frente');
  same(texts(whisper('Brasa')), [], 'pedido: com o jogo na frente não há aviso do Windows');
  desk.front = 'browser';
  requests.onWhisper({ player: 'Amigo', text: 'oi, tudo bem?' });
  same(texts(newNotices()), [], 'pedido: conversa comum não avisa');
  shared.config = { tradeRequests: { sound: false } };
  same(whisper('Cinza')[0]?.silent, true, 'pedido: som desligado deixa o aviso mudo');
  shared.config = { tradeRequests: { notify: false } };
  same(texts(whisper('Dora')), [], 'pedido: aviso desligado não aparece');
}

done();
