// Usage: npm run test:rewards-flow (one press of the reading key, from the game's picture to what the page gets)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const main = path.resolve(import.meta.dirname, '../main/src');
let errors = 0;
let checked = 0;
const same = (a, b, msg) => {
  checked++;
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  errors++;
  console.log(`ERRO: ${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};
const stub = (id, exports) => {
  const file = id === 'electron' ? require.resolve(id) : path.join(main, id);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

const GAME = { x: 0, y: 0, width: 3840, height: 2160 };
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-rewards-'));
// What happened since the last look: text reader, hidden page and icons opened, picture taken.
const opened = [];
// The text of the screen (whole picture) and the answer of the copy, for the next press.
const game = { lines: [], item: null, cuts: [], shown: [] };
const picture = (at) => ({
  at,
  isEmpty: () => false,
  getSize: () => ({ width: at.width, height: at.height }),
  crop: (r) => picture({ ...r, x: at.x + r.x, y: at.y + r.y }),
  resize: (size) => (game.cuts.push(at), picture({ ...at, ...size })),
  toBitmap: () => Object.assign(Buffer.alloc(4), { at }),
});
class FakeWindow {
  webContents = { on: () => undefined, setZoomFactor: () => undefined };
  constructor() {
    for (const m of ['setAlwaysOnTop', 'setIgnoreMouseEvents', 'loadURL', 'on', 'setBounds', 'showInactive', 'hide', 'destroy']) this[m] = () => undefined;
  }
  isDestroyed() {
    return false;
  }
}
stub('electron', {
  BrowserWindow: FakeWindow,
  app: { isPackaged: true, getPath: () => userData },
  ipcMain: { on: () => undefined },
  screen: { screenToDipRect: (_w, r) => r, getDisplayMatching: () => ({ id: 1, scaleFactor: 1, bounds: GAME }) },
  desktopCapturer: { getSources: async () => (opened.push('foto'), [{ display_id: '1', thumbnail: picture(GAME) }]) },
});
stub('app/debug-log.cjs', { dlog: () => undefined });
stub('app/win32.cjs', { foregroundInfo: () => ({ poeFocused: true }), gameClientRect: () => GAME });
stub('rewards-scan/experimental.cjs', { experimental: () => ({ saveCaptures: false, ritualGrid: null }), isRewardsScanOn: () => true });
stub('rewards-scan/ocr.cjs', { recognize: async ({ at }) => (await game.reading, { ok: true, lines: game.lines.map((l) => ({ ...l, x: l.x - at.x, y: l.y - at.y })) }), startOcr: () => void opened.push('texto'), stopOcr: () => undefined });
// Finds one Omen in the first cell of the grid it is given.
stub('rewards-scan/icon-search.cjs', { findIconsOffThread: async ({ bitmap, grid }) => (bitmap ? { items: [{ name: 'omen of light', cat: 'ritual', score: 0.9, x: grid.x, y: grid.y, size: grid.cell }] } : (opened.push('ícones'), { items: [] })), stopIconWorker: () => undefined });
stub('rewards-scan/well-copy.cjs', { copyWellItem: async () => game.item });
stub('rewards-scan/rewards-window.cjs', { showRewards: async (p) => game.shown.push(p), closeCount: () => 0, warmRewards: async () => opened.push('janela'), whenPainted: async () => undefined });
const SCAN = ['rewards-scan/rewards-scan.cjs', 'rewards-scan/recent-use.cjs'].map((f) => path.join(main, f));
const { scanOnce } = require(SCAN[0]);

const line = (t, x, y, w, h) => ({ t, x, y, w, h });
const press = async (lines, item) => {
  Object.assign(game, { lines, item, cuts: [], shown: [] });
  await scanOnce();
  return game.shown.at(-1);
};
const tiara = fs.readFileSync(path.join(main, '../../scripts/fixtures/items/tiara-unrevealed-prefix.txt'), 'utf8');
const title = line('THE WELL OF SOULS', 1090, 430, 330, 34);
const options = [line('+58 TO MAXIMUM ENERGY SHIELD', 985, 1049, 543, 31), line('17% INCREASED RARITY OF ITEMS FOUND', 932, 1211, 650, 31), line('+28 TO MAXIMUM MANA', 1057, 1373, 399, 28)];

const covered = await press([line('KAMASAN TIARA', 1100, 700, 320, 34), ...options], tiara);
same([covered.kind, covered.lines.map((l) => l.t), covered.item === tiara], ['well', options.map((l) => l.t), true], 'Well com o título coberto pelo item: as três opções e o texto do item');
const noCopy = await press([title, ...options], null);
same([noCopy.kind, noCopy.lines.length, noCopy.item], ['well', 3, undefined], 'Well sem o mouse no item: nenhum item, para a página pedir');
same((await press([title, ...options], 'Item Class: Helmets\nRarity: Rare\n')).item, '', 'Well com um item já revelado: ele não vale');

const ritual = await press([line('FAVOURS', 1140, 280, 220, 45)], null);
const { x, y, cell } = ritual.grid;
same(game.cuts, [{ x: Math.round(x), y: Math.round(y), width: Math.round(12 * cell), height: Math.round(10 * cell) }], 'Ritual: a foto dos únicos é a grade inteira, sem sair do lugar');
same([ritual.items.map((i) => [i.name, i.x, i.y]), ritual.picture.w, ritual.picture.h], [[['omen of light', x, y]], 336, 280], 'Ritual: o Omen fica na célula dele');

// --- The reader waits ready only for who used it in the last two weeks; for the others the key press opens it ---
const DAY = 24 * 60 * 60 * 1000;
const useFile = path.join(userData, 'rewards-use.json');
const today = Date.now();
const realNow = Date.now;
const savedUse = async (at) => {
  for (let i = 0; i < 100 && (!fs.existsSync(useFile) || JSON.parse(fs.readFileSync(useFile, 'utf8')).last !== at); i++) await new Promise((r) => setTimeout(r, 20));
  return JSON.parse(fs.readFileSync(useFile, 'utf8')).last;
};
// The app opened again on another day, with the game in front.
const openApp = (day) => {
  Date.now = () => today + day * DAY;
  for (const f of SCAN) delete require.cache[f];
  opened.length = 0;
  const scan = require(SCAN[0]);
  scan.prepareRewardsScan();
  return scan;
};
const ALL = ['texto', 'janela', 'ícones'];
// The presses above save the date a moment later; it must not land after the file is taken away.
for (let i = 0; i < 100 && !fs.existsSync(useFile); i++) await new Promise((r) => setTimeout(r, 20));
fs.rmSync(useFile, { force: true });
openApp(0);
same([opened, await savedUse(today)], [ALL, today], 'sem data guardada: o leitor fica pronto e as duas semanas começam agora');
openApp(13);
same(opened, ALL, 'treze dias sem usar: ainda fica pronto');
await openApp(13).scanOnce();
await savedUse(today + 13 * DAY);
openApp(20);
same(opened, ALL, 'com o leitor já pronto, a tecla também conta: quem usa todo dia nunca o perde');
fs.writeFileSync(useFile, JSON.stringify({ last: today }));
const late = openApp(15);
same(opened, [], 'quinze dias sem usar: nada abre antes da tecla');
game.lines = [title, ...options];
await late.scanOnce();
same([opened, game.shown.at(-1).kind], [[...ALL, 'foto'], 'well'], 'quinze dias sem usar: a tecla abre tudo de uma vez, antes da foto, e lê');
same(await savedUse(today + 15 * DAY), today + 15 * DAY, 'a tecla guarda o dia do uso');
opened.length = 0;
await late.scanOnce();
late.prepareRewardsScan();
same(opened, ['foto'], 'já aberto: não abre de novo');
late.stopRewardsScan();
opened.length = 0;
late.prepareRewardsScan();
same(opened, ALL, 'fechado e usado há pouco: fica pronto de novo');
openApp(28);
same(opened, ALL, 'na próxima vez que o app abre, quem usou tem o leitor pronto');
openApp(3);
same([opened, await savedUse(today + 3 * DAY)], [ALL, today + 3 * DAY], 'relógio do PC voltou: as duas semanas começam de novo');
Date.now = realNow;

// --- The same press with the real window, while its page still loads ---
// resolve(true) = loaded, resolve(false) = it took too long and the wait gave up.
let pageLoaded = () => undefined;
stub('windowing/overlays.cjs', {
  overlayUrl: () => '',
  send: (_win, channel, p) => channel === 'rscan:show' && opened.push(p.step || p.kind),
  whenOverlayReady: (win) => new Promise((resolve) => (pageLoaded = (ok) => resolve((win.__ready = ok)))),
});
stub('windowing/zoom.cjs', { menuZoom: () => 1 });
stub('windowing/game-place.cjs', { gameBounds: () => GAME });
const WINDOW = path.join(main, 'rewards-scan/rewards-window.cjs');
const exclusive = require(path.join(main, 'windowing/overlay-exclusive.cjs'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Longer than the wait for the page to paint (PAINT_WAIT_MS).
const PHOTO_MS = 400;
let runes = false;
exclusive.registerOverlay('runes', { isOpen: () => runes, close: () => ((runes = false), opened.push('runas fechadas')) });
const slowPress = async (ms) => {
  for (const f of [...SCAN, WINDOW]) delete require.cache[f];
  const scan = require(SCAN[0]);
  const rewards = require(WINDOW);
  scan.prepareRewardsScan();
  opened.length = 0;
  const done = scan.scanOnce();
  await wait(ms);
  return { done, rewards, scan };
};
{
  runes = true;
  const { done, rewards, scan } = await slowPress(PHOTO_MS);
  same([opened, rewards.isRewardsOpen()], [['runas fechadas', 'foto'], true], 'página ainda abrindo: fecha o outro painel e tira a foto sem esperar, e a leitura já conta como aberta');
  pageLoaded(true);
  await done;
  same(opened.slice(2), ['read', 'well'], 'página pronta: a pílula e depois o resultado');
  opened.length = 0;
  await scan.scanOnce();
  same(opened, ['read', 'foto', 'well'], 'de novo, com a página pronta: a pílula tira o resultado antigo antes da foto');
}
{
  const { done } = await slowPress(PHOTO_MS);
  pageLoaded(false);
  await wait(20);
  pageLoaded(true);
  await done;
  same(opened, ['foto', 'well'], 'página lenta demais para a pílula: o resultado ainda aparece');
}
for (const [how, close] of [
  ['Esc', () => exclusive.closeUnpinned()],
  ['outro painel', () => exclusive.closeOthers('gems')],
]) {
  const { done, rewards } = await slowPress(20);
  const swallowed = close();
  pageLoaded(true);
  await done;
  await wait(20);
  same([swallowed || [], opened, rewards.isRewardsOpen()], [[], [], false], `${how} com a página ainda abrindo: cancela antes da foto, nada aparece, e o Esc segue para o jogo`);
}
{
  let textRead = () => undefined;
  game.reading = new Promise((resolve) => (textRead = resolve));
  const { done, rewards, scan } = await slowPress(PHOTO_MS);
  rewards.hideRewards();
  textRead();
  await done;
  await Promise.all([scan.scanOnce(), wait(PHOTO_MS).then(() => pageLoaded(true))]);
  same(opened, ['foto', 'foto', 'read', 'well'], 'Esc com o texto sendo lido e F9 de novo, ainda sem a página: outra foto, e só o resultado dela');
}
fs.rmSync(userData, { recursive: true, force: true });

console.log(errors ? `${errors} erro(s)` : `uma leitura inteira da tela: ${checked} conferências OK`);
process.exit(errors ? 1 : 0);
