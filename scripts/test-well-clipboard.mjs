// Usage: npm run test:well-clipboard (the copy asked for by the reading key, through the real clipboard watch and restore)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = path.resolve(import.meta.dirname, '..');
const require = createRequire(path.join(root, 'scripts/x.mjs'));
const tiara = fs.readFileSync(path.join(root, 'scripts/fixtures/items/tiara-unrevealed-prefix.txt'), 'utf8');
let errors = 0;
let checked = 0;
const same = (a, b, msg) => {
  checked++;
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  errors++;
  console.log(`ERRO: ${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stub = (id, exports) => {
  const file = require.resolve(path.isAbsolute(id) || !id.startsWith('.') ? id : path.join(root, 'main/src', id));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

const board = { seq: 1, text: '' };
const put = (text) => {
  board.text = text;
  board.seq++;
};
const reads = [];
const game = { mouse: { x: 627, y: 365 }, answer: tiara, delay: 30, copies: 0, shown: [], prices: [] };
stub('electron', { clipboard: { readText: async () => (reads.push(board.text), board.text), writeText: async (t) => put(t) }, screen: { getCursorScreenPoint: () => game.mouse, dipToScreenPoint: (p) => p } });
stub('./app/win32.cjs', {
  COPY_WAIT_MS: 1500,
  clipboardSequence: () => board.seq,
  clipboardHasFiles: () => false,
  isKeyDown: () => false,
  modifiersOf: () => [],
  foregroundInfo: () => ({ poeFocused: true, className: 'POEWindowClass' }),
  gameClientRect: () => ({ x: 0, y: 0, width: 1920, height: 1080 }),
  copyDeadline: (p) => p.until,
  cancelCopyAfterRelease: () => undefined,
  copyItemAfterRelease: () => 0,
  copyItemForPrice: (accel, keep, report, canSend) => {
    if (!canSend()) return report({ cancelled: true });
    game.copies++;
    report({});
    if (game.answer !== null) setTimeout(() => put(game.answer), game.delay);
  },
});
stub('./shortcuts/clip-content.cjs', { readContents: async () => ({ contents: { text: board.text }, skipped: false }), writeContents: async (c) => put(c.text ?? ''), isEmpty: (c) => !c.text });
const waiting = { price: false };
stub('./windowing/compare-window.cjs', { compareRequestAge: () => -1, hasPendingCompare: () => false, takePendingCompare: () => null });
stub('./windowing/price-window.cjs', {
  priceRequestAge: () => (waiting.price ? 1 : -1),
  hasPendingPrice: () => waiting.price,
  takePendingPrice: () => {
    const had = waiting.price;
    waiting.price = false;
    return had ? { until: Date.now() + 999 } : null;
  },
  showPrice: (t) => game.prices.push(t),
});
stub('./windowing/item-window.cjs', { showItem: (t) => game.shown.push(t), hideItem: () => undefined, autoHideItem: () => undefined });
stub('./windowing/overlays.cjs', { broadcastConfig: () => undefined });
stub('./app/item-log.cjs', { logItem: () => undefined });
stub('./app/debug-log.cjs', { dlog: () => undefined });
const shared = require(path.join(root, 'main/src/app/shared.cjs'));
Object.assign(shared, { suppressClipUntil: 0, forceShowUntil: 0, hotkeysActive: false, config: { ui: { lang: 'pt', gameNames: 'en' }, price: { restoreClipboard: true }, itemInfo: { enabled: true } }, game: { area: { areaId: 'abyss_hub' } } });
const watch = require(path.join(root, 'main/src/shortcuts/clipboard-watch.cjs'));
const clip = require(path.join(root, 'main/src/shortcuts/clip-restore.cjs'));
const well = require(path.join(root, 'main/src/rewards-scan/well-copy.cjs'));
watch.startClipboardWatch();

put('texto do jogador');
await sleep(250);
same(await well.copyWellItem('F9'), tiara, 'o texto do item chega na leitura');
await sleep(60);
same([game.copies, board.text, game.shown.length], [1, 'texto do jogador', 0], 'um Ctrl+C, o texto de antes de volta e o card do item fechado');
await sleep(450);
same([game.shown.length, board.text], [0, 'texto do jogador'], 'nada abre depois');

game.answer = null;
same(await well.copyWellItem('F9'), '', 'o jogo não copiou nada');
await sleep(60);
same(board.text, 'texto do jogador', 'texto do jogador intacto');

game.answer = tiara;
shared.config.price.restoreClipboard = false;
same(await well.copyWellItem('F9'), tiara, 'com a devolução desligada também chega');
await sleep(450);
same([board.text === tiara, game.shown.length], [true, 0], 'devolução desligada: fica o item, sem abrir o card');

shared.config.price.restoreClipboard = true;
put('outro texto');
await sleep(250);
// The price check asked first: its copy arrives, then the Well's.
waiting.price = true;
clip.copySaved(() => setTimeout(() => put(tiara), 20), () => true);
await sleep(5);
game.delay = 120;
same(await well.copyWellItem('F9'), tiara, 'preço pedido junto: a leitura recebe a cópia dela');
await sleep(100);
same([game.prices.length, game.shown.length, well.hasPendingWell(), board.text], [1, 0, false, 'outro texto'], 'preço pedido junto: cada um com a sua cópia e o texto volta');

// The slot was empty and the player copied an item of his own before the wait ended.
const slot = game.mouse;
const own = 'Item Class: Rings\nRarity: Rare\nFoo Bar\nRuby Ring\n--------\nItem Level: 70\n';
game.shown = [];
game.answer = null;
const nothing = well.copyWellItem('F9');
await sleep(60);
game.mouse = { x: 1500, y: 700 };
put(own);
same(await nothing, '', 'item copiado pelo jogador não é o do Well');
await sleep(450);
same([game.shown, board.text], [[own], own], 'o card dele abre e o item continua copiado');
// The mouse leaves the slot before the game answers: it is still the Well's item.
put('mais um texto');
await sleep(250);
Object.assign(game, { mouse: slot, answer: tiara, delay: 60 });
const quick = well.copyWellItem('F9');
game.mouse = { x: 1500, y: 700 };
same(await quick, tiara, 'mouse que sai logo depois da tecla: a leitura recebe o item');
await sleep(60);
same([game.shown.length, board.text], [1, 'mais um texto'], 'e o texto do jogador volta');
game.mouse = slot;

// Only the screen reading on (no item card, no price check): the watch still runs, so what was copied before is never read.
watch.stopClipboardWatch();
shared.config = { ui: { lang: 'pt', gameNames: 'en' }, price: { enabled: false }, itemInfo: { enabled: false }, rewardsScan: { enabled: true } };
put('senha do banco');
watch.startClipboardWatch();
await sleep(100);
Object.assign(game, { answer: tiara, delay: 120 });
reads.length = 0;
same([await well.copyWellItem('F9'), [...new Set(reads)]], [tiara, [tiara]], 'só a leitura da tela ligada: lê o item e nunca o que já estava copiado');

watch.stopClipboardWatch();
console.log(errors ? `${errors} erro(s)` : `área de transferência na leitura do Well: ${checked} conferências OK`);
process.exit(errors ? 1 : 0);
