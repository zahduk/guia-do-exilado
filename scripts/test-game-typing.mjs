// Usage: npm run test:game-typing
// What the app types into the game for the player: the trade request card and its keys, the live search whisper, the player's own
// phrases and the stash search of Instill. Real modules together; the game, the clipboard, the trade site and the clock are fake.
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import { collector, requireMain } from './fixtures/test-harness.mjs';

const { same, done } = collector('o que o app digita no jogo');
const require = createRequire(import.meta.url);
const shared = require('../main/src/app/shared.cjs');
const { SITE } = require('../main/src/trade/trade-site.cjs');

// ---------- The computer ----------
// `leaves`: the game loses the focus after this many clipboard writes or keys.
const pc = { front: 'game', open: true, leaves: Infinity, clip: 'texto do jogador', game: [], card: null, onClose: null, live: null };
const touch = () => void (--pc.leaves < 0 && (pc.front = 'browser'));
class ClipboardItem {
  constructor(data) {
    this.data = data;
  }
}
const clipboard = {
  read: async () => {
    const text = pc.clip;
    return [{ types: ['text/plain'], getType: async () => ({ text: async () => text }) }];
  },
  readText: async () => pc.clip,
  write: async ([{ data }]) => void (pc.clip = await data['text/plain'].text()),
  writeText: async (text) => {
    pc.clip = text;
    touch();
  },
};
const VK = { 0x46: () => 'Ctrl+F', 0x56: () => `colou: ${pc.clip}` };
const handlers = {};
const electron = { app: { getPath: () => '' }, ipcMain: { handle: (channel, fn) => (handlers[channel] = fn), on() {} }, clipboard, ClipboardItem };
const stubs = {
  'app/win32.cjs': {
    clipboardSequence: () => null,
    foregroundInfo: () => ({ poeFocused: pc.front === 'game' }),
    focusGameWindow: () => void (pc.open && (pc.front = 'game')),
    sendChatPaste: async (canSend) => canSend() && !!pc.game.push(pc.clip),
    // The first one is slow with a modifier held: it has to go up before.
    sendCtrlTap: async (vk) => {
      if (pc.held) await new Promise((r) => setTimeout(r, 100, (pc.held = false)));
      pc.game.push(VK[vk]());
      touch();
    },
  },
  'app/constants.cjs': { RENDERER_DIR: '' },
  'host-files/store.cjs': { JsonStore: class { read = () => null; write = () => true } },
  'shortcuts/clipboard-watch.cjs': { noteOwnWrite: (writing) => writing, readClipboardText: clipboard.readText },
  'trade/trade-auth.cjs': { canSign: async () => true, authSession: () => ({ cookies: { get: async () => [] }, getUserAgent: () => 'x' }) },
  'windowing/requests-window.cjs': { updateRequestsCard: (card) => (pc.card = card), registerRequestsWindowIpc: ({ onClose }) => (pc.onClose = onClose) },
  'windowing/live-window.cjs': { updateLive: (card) => (pc.live = card), liveShownAt: () => 0 },
};
const real = ['app/shared.cjs', 'app/lang.cjs', 'app/security.cjs', 'shortcuts/chat.cjs', 'shortcuts/clip-content.cjs', ...['rate-gate', 'request-item', 'request-list', 'trade', 'trade-ipc', 'trade-live', 'trade-site', 'whisper-parse'].map((f) => `trade/${f}.cjs`)];
const load = (file) => requireMain(file, { electron, real, stubs });
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 11, 24, 12) });
const pass = async (ms) => {
  for (let t = 0; t < ms; t += Math.max(25, ms / 100)) {
    mock.timers.tick(Math.max(25, ms / 100));
    await new Promise((r) => setImmediate(r));
  }
};
const { setLang } = require('../main/src/app/lang.cjs');
const typed = () => pc.game.splice(0);
// A click: what the app answered and what reached the game.
const click = async (channel, args, sender) => {
  const answer = handlers[channel]({ sender }, ...args);
  await pass(100);
  return [await answer, typed()];
};
const play = () => Object.assign(pc, { front: 'game', open: true, leaves: Infinity });

// ---------- Trade requests: the card's buttons ----------
const requests = load('trade/trade-requests-ipc.cjs');
requests.registerTradeRequestsIpc();
const cardPage = {};
shared.treqWin = { isDestroyed: () => false, webContents: cardPage };
shared.config = {};
const whispers = (player, item = 'Tabula Rasa', more = {}) =>
  requests.onWhisper({ player, text: `Hi, I would like to buy your ${item} listed for 3 divine in Standard (stash tab "Q1"; position: left 1, top 2)`, ...more });
const ids = () => pc.card.requests.map((r) => r.id);
const act = (action, id = ids()[0], sender = cardPage) => click('treq:act', [id, action], sender);
{
  requests.lastWhisperAction('invite');
  await pass(100);
  same([requests.withLastWhisper('/invite {last}'), typed()], [null, []], 'ninguém sussurrou ainda: atalho e macro {last} não digitam nada');
  whispers('Antigo', 'Headhunter', { initial: true });
  same(pc.card, null, 'sussurros de antes de abrir o app não viram pedido');
  whispers('Comprador');
  const lines = {};
  for (const lang of ['pt-BR', 'en']) {
    setLang(lang);
    lines[lang] = [];
    for (const action of ['invite', 'wait', 'trade', 'thanks', 'kick']) {
      lines[lang].push(...(await act(action))[1]);
      await pass(1000);
    }
  }
  setLang('pt-BR');
  const commands = (wait, thanks) => ['/invite Comprador', `@Comprador ${wait}`, '/tradewith Comprador', `@Comprador ${thanks}`, '/kick Comprador'];
  same(lines['pt-BR'], commands('um minuto, já te chamo', 'valeu, boa sorte!'), 'card de pedidos: cada botão digita só a sua linha');
  same(lines.en, commands("one minute, I'll invite you", 'thanks, good luck!'), 'card de pedidos: app em inglês responde em inglês');
  shared.config = { tradeRequests: { waitText: ' já vou, 2 min ', thanksText: '' } };
  same((await act('wait'))[1], ['@Comprador já vou, 2 min'], 'card de pedidos: usa a resposta que o jogador escreveu');
  await pass(2000);
  same(pc.clip, 'texto do jogador', 'depois de digitar: o texto que o jogador tinha copiado volta');

  same([await act('invite', ids()[0], {}), await act('/exit'), await act('invite', 'r99')], [[{ ok: false, error: 'invalid' }, []], [{ ok: false, error: 'invalid' }, []], [{ ok: false, error: 'gone' }, []]], 'outra tela, ação desconhecida ou pedido que já saiu: nada é digitado');
  await act('invite');
  same(await act('invite'), [{ ok: false, error: 'busy' }, []], 'clique duplo: uma linha só');
  await pass(1000);
  pc.front = 'browser';
  same(await act('invite'), [{ ok: false, error: 'no-game' }, []], 'jogo fora da frente: nada é digitado');
  play();
  pc.leaves = 0;
  same(await act('invite'), [{ ok: false, error: 'failed' }, []], 'jogo perdeu o foco no meio: nada vai para o outro programa');
  play();
  same((await act('invite'))[1], ['/invite Comprador'], 'jogo de volta: o clique seguinte já vale');
  await pass(1000);
}

// ---------- Trade requests: the keys and the list ----------
{
  whispers('Segundo', 'Astramentis');
  requests.onWhisper({ player: 'Amigo', text: 'bora mapa?' });
  const key = async (action) => {
    requests.lastWhisperAction(action);
    await pass(1000);
    return typed();
  };
  same([await key('invite'), await key('hideout'), await key('kick')], [['/invite Segundo'], ['/hideout Segundo'], []], 'atalhos: valem para o último comprador, não para o amigo que falou depois');
  same(requests.withLastWhisper('/invite {last}'), '/invite Amigo', 'macro com {last}: vale para quem sussurrou por último');
  const [newest, older] = ids();
  const byButton = {};
  for (const action of ['invite', 'wait', 'trade', 'thanks', 'kick']) {
    byButton[action] = [];
    for (const id of [older, newest]) {
      byButton[action].push((await act(action, id))[1].map((line) => /Comprador|Segundo/.exec(line)?.[0]).join());
      await pass(1000);
    }
  }
  same(byButton, Object.fromEntries(Object.keys(byButton).map((a) => [a, ['Comprador', 'Segundo']])), 'dois compradores esperando: cada botão vale para o comprador daquele card');
  await act('sold', newest);
  same(pc.card.requests.map((r) => r.player), ['Comprador'], 'vendido: só aquele pedido sai do card');
  await pass(50 * 60_000);
  whispers('Terceiro');
  await pass(11 * 60_000);
  same(pc.card.requests.map((r) => r.player), ['Terceiro'], 'pedido com mais de uma hora sai sozinho do card');
  pc.onClose();
  same([pc.card.requests, await key('invite')], [[], ['/invite Terceiro']], 'fechar o card limpa a lista, e o atalho do último comprador continua valendo');
}

// ---------- Live search: whisper to the seller ----------
{
  let socket;
  globalThis.WebSocket = class {
    constructor() {
      socket = this;
    }
    close() {}
  };
  const WHISPER = '@Vendedor_1 Hi, I would like to buy your Grim Reach listed for 5 divine in Standard';
  const sold = [`${WHISPER}\n/kick Vendedor_1`, '/kick Alguem', '@Vendedor_2 Hi', '@Vendedor_3 Hi\x16'];
  const hex = (n) => String(n).padStart(32, '0');
  const listing = (id) => ({ id, item: { name: 'Grim Reach' }, listing: { whisper: sold[Number(id)], hideout_token: 'convite-do-vendedor', price: { amount: 5, currency: 'divine' } } });
  const trips = [];
  const travelToHideout = async (token) => (trips.push(token), { success: true });
  shared.trade = { liveBlockedUntil: () => 0, data: async () => ({ static: [] }), fetchListings: async (list) => list.map(listing), travelToHideout };
  const live = load('trade/trade-live-ipc.cjs');
  live.registerTradeLiveIpc();
  await click('live:add-link', [`${SITE}/trade/search/poe2/Standard/abcd1234`, 'Arco']);
  socket.onopen();
  const whisper = async (n) => {
    const [r, lines] = await click('live:whisper', [hex(n)]);
    return [r.ok || r.error, lines];
  };
  await socket.onmessage({ data: JSON.stringify({ new: [0, 1, 2, 3].map(hex) }) });
  same(await whisper(0), ['O anúncio acabou de aparecer: clique de novo.', []], 'busca ao vivo: clique que caiu no anúncio que acabou de aparecer não sussurra');
  same([(await handlers['live:travel']({}, hex(3))).error, trips], ['O anúncio acabou de aparecer: clique de novo.', []], 'busca ao vivo: nem leva o jogador ao hideout de um estranho');
  await pass(1000);
  pc.front = 'browser';
  same(await whisper(0), ['Abra o jogo para sussurrar.', []], 'busca ao vivo: fora do jogo não digita nada');
  play();
  pc.leaves = 0;
  same(await whisper(0), ['O jogo saiu da frente antes do sussurro. Clique de novo.', []], 'busca ao vivo: jogo perdeu o foco no meio, nada vai para o outro programa e o clique seguinte já vale');
  play();
  same(await whisper(0), [true, [WHISPER]], 'busca ao vivo: digita o sussurro do anúncio, e só a primeira linha');
  same(pc.live.rows.map((r) => r.key), [1, 2, 3].map(hex), 'busca ao vivo: o anúncio já respondido sai do card');
  same(await whisper(2), ['Aguarde um instante.', []], 'busca ao vivo: dois sussurros seguidos esperam');
  same([pc.live.rows.map((r) => r.canWhisper), await whisper(1), await whisper(3)], [[false, true, false], ...Array(2).fill(['Esse anúncio não tem sussurro.', []])], 'busca ao vivo: anúncio com um comando ou tecla escondida no lugar do sussurro nunca é digitado');
  same([(await handlers['live:travel']({}, hex(3))).ok, trips.length, pc.live.rows.map((r) => r.key)], [true, 1, [1, 2].map(hex)], 'busca ao vivo: clique de verdade vai ao hideout uma vez, e o anúncio sai do card');
  live.stopTradeLive();
}

// ---------- The player's own phrases (macros and chat keys) ----------
{
  const { sendChatCommand } = require('../main/src/shortcuts/chat.cjs');
  const say = async (text) => {
    const answer = sendChatCommand(text);
    await pass(100);
    return [await answer, typed()];
  };
  play();
  same(await say('/hideout\r\n/exit\n/kick Alguem'), [true, ['/hideout']], 'frase com várias linhas: uma tecla, uma linha só');
  same(await say(' \n/exit'), [false, []], 'frase que começa com linha vazia: nada é digitado');
  await pass(2000);
}

// ---------- Macro menu: the number keys and the click ----------
{
  const bound = new Map();
  const nothing = () => undefined;
  const page = { on: nothing, setAlwaysOnTop: nothing, loadURL: nothing, setBounds: nothing, showInactive: nothing, hide: nothing, webContents: { on: nothing } };
  let lines = [];
  const menu = requireMain('windowing/macro-menu.cjs', {
    electron: {
      BrowserWindow: class {
        constructor() {
          return page;
        }
      },
      ipcMain: { on: (channel, fn) => (handlers[channel] = fn) },
      screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }) },
      globalShortcut: { register: (key, press) => !!bound.set(key, press), unregister: (key) => bound.delete(key) },
    },
    real,
    stubs: { ...stubs, 'windowing/overlays.cjs': { whenOverlayReady: async () => true, send: (_win, channel, items) => channel === 'macros:show' && (lines = items) } },
  });
  menu.registerMacroIpc();
  play();
  shared.config = { macros: { items: [{ label: 'Casa', command: '/hideout' }, { label: 'Sem texto', command: '' }, { label: 'Mortes', command: '/deaths' }, { label: 'Sair', command: '/exit' }] } };
  const sent = [];
  for (const n of [1, 2, 3]) {
    await menu.openMacroMenu();
    const press = bound.get(String(n));
    press();
    // The same key again and a click that arrives late.
    press();
    handlers['macros:run']({}, 2);
    await pass(1000);
    sent.push(typed());
  }
  same([lines.map((m) => m.label), sent], [['Casa', 'Mortes', 'Sair'], lines.map((m) => [m.command])], 'menu de macros: cada número manda a linha mostrada ao lado dele, uma vez só');
  same([bound.size, menu.isMacroOpen()], [0, false], 'menu de macros: depois da escolha ele fecha e os números voltam para o jogo');
  await menu.openMacroMenu();
  handlers['macros:run']({}, 1);
  await pass(1000);
  same(typed(), ['/deaths'], 'menu de macros: o clique manda a linha clicada');
}

// ---------- Instill: the stash search ----------
{
  load('anoints/anoints-ipc.cjs').registerAnointsIpc();
  const search = async (text = '"ire|guilt"') => {
    const answer = handlers['anoints:search']({}, text);
    await pass(1700);
    return [await answer, typed()];
  };
  play();
  pc.front = 'guide';
  same(await search(), [{ ok: true }, ['Ctrl+F', 'colou: "ire|guilt"']], 'Instill: traz o jogo para a frente, abre a busca e cola o texto');
  const again = handlers['anoints:search']({}, '"paranoia"');
  same([await search(), (await again).ok], [[{ ok: false, reason: 'busy' }, ['Ctrl+F', 'colou: "paranoia"']], true], 'Instill: clique duplo cola uma vez só');
  await pass(1000);
  pc.held = true;
  same((await search())[1], ['Ctrl+F', 'colou: "ire|guilt"'], 'Instill: com Alt segurado, o texto só é colado depois de a busca abrir');
  await pass(1000);
  Object.assign(pc, { front: 'guide', open: false });
  same(await search(), [{ ok: false, reason: 'no-game' }, []], 'Instill: jogo fechado, nenhuma tecla é mandada');
  await pass(1000);
  play();
  pc.leaves = 1;
  same(await search(), [{ ok: false, reason: 'no-game' }, ['Ctrl+F']], 'Instill: jogo saiu da frente no meio, o texto não é colado em outro programa');
  await pass(1000);
  play();
  setTimeout(() => (pc.front = 'browser'), 30);
  same(await search(), [{ ok: false, reason: 'no-game' }, []], 'Instill: jogo saiu da frente logo antes, nem o Ctrl+F vai para o outro programa');
  await pass(1000);
  play();
  pc.clip = 'segredo do jogador';
  void require('../main/src/shortcuts/chat.cjs').sendChatCommand('/hideout');
  await pass(25);
  await pass(1475);
  pc.front = 'guide';
  // A slow clipboard, and the macro's restore due while the search is being copied.
  const { write, writeText } = clipboard;
  const late = (fn, ms) => async (arg) => (await new Promise((r) => setTimeout(r, ms)), fn(arg));
  Object.assign(clipboard, { write: late(write, 100), writeText: late(writeText, 30) });
  same(await search(), [{ ok: true }, ['/hideout', 'Ctrl+F', 'colou: "ire|guilt"']], 'Instill: a macro de antes não devolve o texto do jogador no meio da busca');
  Object.assign(clipboard, { write, writeText });
  same(shared.suppressClipUntil > Date.now(), true, 'Instill: o texto copiado para a busca não é lido como item');
  await pass(1000);
  play();
  same([await search('a'.repeat(251)), await search('ire\nguilt'), await search(null)], Array(3).fill([{ ok: false, reason: 'invalid' }, []]), 'Instill: texto que a busca do jogo não aceita não é colado');
}
done();
