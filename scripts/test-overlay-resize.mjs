// Usage: npm run test:overlay-resize
// The corner that changes an overlay's size, with the real windows on a fake desktop: quick pulls that leave the window, a
// release nobody saw, the limits, the corner that must not move, and the overlays that close by themselves.
import { createRequire } from 'node:module';
import { fakeDesktop, isInside, rect } from './fixtures/fake-desktop.mjs';
import { collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('tamanho pelo cantinho');
const require = createRequire(import.meta.url);
for (const name of ['ELECTRON_DEV_URL', 'GDE_SNAPSHOT_DIR']) delete process.env[name];

const MONITOR = rect(0, 0, 2560, 1440);
const SIDE = rect(2560, 0, 1920, 1080);
const LEFT_BUTTON = 0x01;
const RIGHT_BUTTON = 0x02;
const desk = fakeDesktop({ monitors: [MONITOR, SIDE] });
desk.gameWindow = MONITOR;
const electron = {
  ...desk.electron,
  globalShortcut: { register: () => true, unregister: () => undefined },
  clipboard: { writeText: async () => undefined },
};
const windowing = (name) => `windowing/${name}.cjs`;
const names = ['layout-window', 'runes-window', 'follow-window', 'live-window', 'requests-window', 'castles-window', 'gems-window', 'price-window', 'compare-window', 'item-window', 'hud-window', 'widgets'];
const helpers = ['refit', 'overlay-resize', 'overlay-drag', 'overlay-exclusive', 'overlay-show', 'overlays', 'overlay-card', 'zoom', 'game-place', 'ultrawide', 'click-outside', 'widget-place'];
const app = {
  electron,
  real: ['app/shared.cjs', 'app/constants.cjs', 'host-files/store.cjs', 'windowing/price-tip.cjs', 'follow/follow-payloads.cjs', 'character/character-profile.cjs', ...names.map(windowing), ...helpers.map(windowing)],
  stubs: { 'app/win32.cjs': { ...desk.win32, modifiersOf: () => [], vkOf: () => 0 } },
};
const lazy = (file, exports) => {
  const id = require.resolve(`../main/src/${file}`);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};
lazy('host-files/store.cjs', { JsonStore: class { read = () => null; write = () => true; } });
lazy('windowing/price-tip.cjs', { hideLiveTip: () => undefined, hideTreqTip: () => undefined, hidePriceTip: () => undefined, createPriceTipWindow: () => undefined });
lazy('follow/follow-ipc.cjs', { activeBuild: () => ({ stages: [{ id: '1', skipped: false, groups: [{}] }] }) });
const mods = Object.fromEntries(names.map((name) => [name, requireMain(windowing(name), app)]));
const { registerResizeIpc } = requireMain(windowing('overlay-resize'), app);
const { hudSize, overlayZoom } = requireMain(windowing('zoom'), app);
const { watchScreens } = requireMain(windowing('refit'), app);
const shared = require('../main/src/app/shared.cjs');
shared.lastFg = { available: true, poeFocused: true };
let saved = null;
let writes = 0;
shared.configStore = { write: (config) => ((saved = structuredClone(config)), writes++) };
const freshConfig = () => ({ follow: { activeId: 'a' }, window: {}, castles: { card: true }, hud: { enabled: true, scale: 1, sizes: {} } });
shared.config = freshConfig();
shared.mainWin = new electron.BrowserWindow({ show: false });
await shared.mainWin.loadURL('main');
registerResizeIpc();
mods['layout-window'].registerLayoutIpc();
mods['runes-window'].registerRunesIpc();
mods['follow-window'].registerFollowWindowIpc();
mods['gems-window'].registerGemsIpc();
mods['live-window'].registerLiveWindowIpc({ onClose: () => undefined, payload: () => ({ results: [{}], searches: [{}] }) });
mods['castles-window'].registerCastlesWindowIpc();
mods['requests-window'].registerRequestsWindowIpc({ onClose: () => undefined });
mods['price-window'].registerPriceIpc();
mods['compare-window'].registerCompareIpc();
mods['hud-window'].registerHudIpc();
mods.widgets.registerWidgetIpc();

const near = (a, b, by = 2) => Math.abs(a - b) <= by;
const sizeOf = (kind) => shared.config.hud.sizes?.[kind] ?? 1;
const right = (b) => b.x + b.width;
const bottom = (b) => b.y + b.height;
const lastSide = (win) => win.webContents.heardOn('overlay:side').at(-1) === true;

// Presses the corner; `lag`: where the mouse already is when the message arrives.
function press(win, { left = lastSide(win), button = LEFT_BUTTON, lag = { x: 0, y: 0 } } = {}) {
  const b = win.getBounds();
  const z = win.webContents.getZoomFactor();
  const at = { x: left ? b.x + 6 : right(b) - 6, y: bottom(b) - 6 };
  desk.cursor = { x: at.x + lag.x, y: at.y + lag.y };
  desk.keysDown.add(button);
  desk.say(win, 'overlay:resize-start', (at.x - b.x) / z, (at.y - b.y) / z);
  return at;
}
// The mouse is already far when the page's message arrives, as on a slow moment of the computer.
async function latePull(win, x, y) {
  const b = win.getBounds();
  const z = win.webContents.getZoomFactor();
  const at = { x: right(b) - 6, y: bottom(b) - 6 };
  desk.cursor = at;
  await desk.wait(120);
  desk.keysDown.add(LEFT_BUTTON);
  moveBy(at, x, y);
  await desk.wait(130);
  desk.say(win, 'overlay:resize-start', (at.x - b.x) / z, (at.y - b.y) / z);
  await desk.wait(60);
  await release();
  await desk.wait(200);
}
async function release(button = LEFT_BUTTON) {
  desk.keysDown.delete(button);
  await desk.wait(20, 4);
}
const moveBy = (from, x, y) => (desk.cursor = { x: from.x + x, y: from.y + y });

// ---------- Cards: every one of them ----------
const cards = [
  ['layouts', () => shared.layoutWin, () => mods['layout-window'].toggleLayouts(), () => mods['layout-window'].closeLayouts(), 'layouts:size', 'layouts'],
  ['runes', () => shared.runesWin, () => mods['runes-window'].toggleRunes(), () => mods['runes-window'].closeRunes(), 'runes:size', 'runes'],
  ['follow', () => shared.followWin, () => mods['follow-window'].toggleFollow(), () => mods['follow-window'].closeFollow(), 'follow:size', 'follow'],
  ['castles', () => shared.castlesWin, () => mods['castles-window'].updateCastlesCard({ status: 'ok' }), () => mods['castles-window'].updateCastlesCard({ status: 'no-war' }), 'castles:card-size', 'castles'],
  ['treq', () => shared.treqWin, () => mods['requests-window'].updateRequestsCard({ requests: [{}] }), () => mods['requests-window'].updateRequestsCard({ requests: [] }), 'treq:card-size', 'tradeRequests'],
  ['live', () => shared.liveWin, () => mods['live-window'].toggleLivePanel(), () => mods['live-window'].closeLive(), 'live:card-size', 'live'],
];
for (const [kind, getWin, open, close, sizeChannel, posKey] of cards) {
  shared.config[posKey] = { ...shared.config[posKey], pos: { x: 600, y: 300 } };
  open();
  await desk.wait(700);
  const win = getWin();
  if (!win?.isVisible()) {
    ok(false, `${kind}: abre para o teste`);
    continue;
  }
  desk.say(win, sizeChannel, 400, 300);
  const b0 = win.getBounds();
  const from = press(win, { left: false });
  // One jump, far out of the window, as in a quick pull.
  moveBy(from, b0.width * 0.4, b0.height * 0.4);
  await desk.wait(20, 4);
  const b1 = win.getBounds();
  ok(near(b1.width, b0.width * 1.4, 4) && near(b1.height, b0.height * 1.4, 4), `${kind}: puxão de um salto só já deixa 40% maior (${b0.width} -> ${b1.width})`);
  ok(b1.x === b0.x && b1.y === b0.y, `${kind}: o canto de cima não sai do lugar`);
  ok(near(win.webContents.getZoomFactor() * 400, b1.width, 2), `${kind}: a página cresce junto com a janela`);
  same(win.webContents.heardOn('overlay:resizing').at(-1), sizeOf(kind), `${kind}: a tela recebe a porcentagem`);
  // The page reports a new height while it is pulled.
  desk.say(win, sizeChannel, 400, 350);
  ok(near(win.getBounds().height, (b1.height * 350) / 300, 3) && win.getBounds().x === b0.x, `${kind}: conteúdo novo no meio do arraste cabe e não pula`);
  desk.say(win, sizeChannel, 400, 300);
  await release();
  same(win.webContents.heardOn('overlay:resizing').at(-1), null, `${kind}: soltar avisa a tela`);
  const after = win.getBounds();
  moveBy(from, -500, -500);
  await desk.wait(300);
  same(win.getBounds(), after, `${kind}: depois de soltar, mexer o mouse não muda mais nada`);
  same([saved.hud.sizes[kind], saved[posKey].pos.x, saved[posKey].pos.y], [sizeOf(kind), after.x, after.y], `${kind}: tamanho e lugar ficam salvos`);
  desk.say(win, sizeChannel, 400, 300);
  same(win.getBounds(), after, `${kind}: a tela avisar o tamanho de novo não tira do lugar`);
  close();
  open();
  await desk.wait(700);
  same(win.getBounds(), after, `${kind}: abre de novo igual`);
  desk.say(win, 'overlay:resize-reset');
  ok(sizeOf(kind) === 1 && near(win.getBounds().width, b0.width, 2) && win.getBounds().x === b0.x, `${kind}: dois cliques voltam para 100% no mesmo lugar`);
  await moveAndMeasure(kind, win, sizeChannel, posKey);
  // A long list: what does not fit the screen would be cut, the corner included. Only the build card scrolls.
  desk.say(win, sizeChannel, 400, 900);
  moveBy(press(win, { left: false }), 9000, 9000);
  await desk.wait(20, 4);
  await release();
  const tall = Math.round(win.webContents.getZoomFactor() * 900);
  if (kind === 'follow') ok(sizeOf(kind) === 2, 'follow: com rolagem, chega a 200%');
  else ok(sizeOf(kind) > 1.1 && near(win.getBounds().height, tall, 1) && isInside(win.getBounds(), MONITOR), `${kind}: conteúdo comprido para de crescer quando chega na altura da tela (${tall} de ${win.getBounds().height})`);
  // Already taller than the screen, or growing in the middle of the pull: pulling outwards never makes it smaller.
  desk.say(win, 'overlay:resize-reset');
  desk.say(win, sizeChannel, 400, 1000);
  const at = press(win, { left: false });
  const seen = [1];
  for (const far of [40, 200, 800, 3000]) {
    moveBy(at, far, far);
    await desk.wait(20, 4);
    seen.push(sizeOf(kind));
    if (far === 200) desk.say(win, sizeChannel, 400, 2000);
  }
  await release();
  moveBy(press(win, { left: false }), 300, 300);
  await desk.wait(20, 4);
  await release();
  seen.push(sizeOf(kind));
  ok(seen.every((size, i) => !i || size >= seen[i - 1]), `${kind}: puxar para aumentar nunca encolhe (${seen.join(' ')})`);
  desk.say(win, 'overlay:resize-reset');
  close();
}
// The drag by the title and the size the page tells, which all the cards share (overlay-card.cjs).
async function moveAndMeasure(kind, win, sizeChannel, posKey) {
  const dragChannels = ['drag-start', 'drag-end'].map((name) => sizeChannel.replace('size', name));
  const b0 = win.getBounds();
  const sides = win.webContents.heardOn('overlay:side').length;
  await desk.drag(win, { x: 120, y: 60 }, dragChannels);
  const moved = { ...b0, x: b0.x + 120, y: b0.y + 60 };
  same([win.getBounds(), saved[posKey].pos], [moved, { x: moved.x, y: moved.y }], `${kind}: arrastar leva a janela e salva o lugar`);
  ok(win.webContents.heardOn('overlay:side').length > sides, `${kind}: depois de arrastar, o cantinho escolhe o lado de novo`);

  desk.cursor = { x: moved.x + 10, y: moved.y + 10 };
  desk.say(win, dragChannels[0]);
  desk.cursor = { x: moved.x + 90, y: moved.y + 10 };
  await desk.wait(40);
  desk.say(win, sizeChannel, 420, 320);
  same(win.getBounds(), { ...moved, x: moved.x + 80 }, `${kind}: tela nova no meio do arraste não puxa a janela de volta`);
  desk.say(win, dragChannels[1]);
  await desk.wait(40);

  // By the right edge of the monitor the corner goes to the left side, and the right side is the one that stays.
  const gap = 30;
  await desk.drag(win, { x: right(MONITOR) - gap - right(win.getBounds()), y: 0 }, dragChannels);
  const wide = 400 + gap * 2;
  desk.say(win, sizeChannel, wide, 300);
  ok(isInside(win.getBounds(), MONITOR), `${kind}: tela mais larga na beira do monitor continua inteira nele`);
  await desk.drag(win, { x: -gap, y: 0 }, dragChannels);
  const edge = right(win.getBounds());
  const from = press(win, { left: true });
  moveBy(from, -120, 90);
  await desk.wait(20, 4);
  desk.say(win, sizeChannel, wide, 340);
  ok(near(right(win.getBounds()), edge) && sizeOf(kind) > 1, `${kind}: conteúdo novo no puxão pela esquerda não solta o lado direito`);
  await release();
  desk.say(win, 'overlay:resize-reset');

  desk.say(win, sizeChannel, 1, 1);
  const least = win.getBounds();
  desk.say(win, sizeChannel, 99999, 99999);
  const most = win.getBounds();
  ok(least.width >= 40 && least.height >= 40 && most.width < 3000 && most.height < 3000, `${kind}: a tela não manda a janela sumir nem passar do limite (${least.width}x${least.height} a ${most.width}x${most.height})`);
  desk.say(win, sizeChannel, 400, 300);
  await desk.drag(win, { x: b0.x - win.getBounds().x, y: b0.y - win.getBounds().y }, dragChannels);
}

// ---------- Castles: the first size is of the capsule still empty ----------
for (const pos of [null, { x: 2560 - 550, y: 300 }]) {
  const where = pos ? 'lugar salvo' : 'lugar padrão';
  shared.config = { ...freshConfig(), castles: { card: true, pos } };
  desk.say(shared.castlesWin, 'castles:card-size', 46, 58);
  mods['castles-window'].updateCastlesCard({ status: 'ok' });
  await desk.wait(200);
  const win = shared.castlesWin;
  desk.say(win, 'castles:card-size', 430, 58);
  ok(win.isVisible() && lastSide(win), `castelos no ${where}: a cápsula cheia encosta na direita e o canto vai para a esquerda`);
  mods['castles-window'].updateCastlesCard({ status: 'no-war' });
}
{
  shared.config = { ...freshConfig(), castles: { card: true, pos: { x: 2560 - 730, y: 300 } } };
  mods['castles-window'].updateCastlesCard({ status: 'ok' });
  await desk.wait(200);
  const win = shared.castlesWin;
  moveBy(press(win, { left: lastSide(win) }), 160, 0);
  await desk.wait(20, 4);
  await release();
  desk.say(win, 'castles:card-size', 431, 58);
  ok(sizeOf('castles') > 1.2 && !lastSide(win), 'castelos: puxado até perto da borda, o canto não troca de lado');
  mods['castles-window'].updateCastlesCard({ status: 'no-war' });
}

// ---------- The mouse: nothing may stick ----------
mods['runes-window'].toggleRunes();
await desk.wait(700);
const runes = shared.runesWin;
desk.say(runes, 'runes:size', 400, 300);
{
  const b0 = runes.getBounds();
  let from = press(runes, { left: false });
  desk.keysDown.delete(LEFT_BUTTON);
  moveBy(from, 300, 250);
  await desk.wait(200, 10);
  same(runes.getBounds(), b0, 'solto antes de o app ver o clique: não segue o mouse');
  from = press(runes, { left: false, lag: { x: 200, y: 150 } });
  await desk.wait(20, 4);
  ok(near(right(runes.getBounds()), desk.cursor.x + 6, 5), 'aviso atrasado: o canto alcança o mouse mesmo que ele já tenha andado');
  moveBy(from, 9000, 9000);
  await desk.wait(20, 4);
  ok(sizeOf('runes') === 2, 'o maior tamanho é 200%');
  moveBy(from, -9000, -9000);
  await desk.wait(20, 4);
  ok(sizeOf('runes') === 0.6 && runes.getBounds().x === b0.x, 'o menor é 60%, sem sair do lugar');
  moveBy(from, 0, 0);
  await desk.wait(20, 4);
  ok(near(runes.getBounds().width, b0.width, 2), 'voltar o mouse ao começo volta ao tamanho do começo');
  await release();

  // The button is let go at once: the 150 ms grace is only for a press Windows did not report yet.
  desk.say(runes, 'overlay:resize-reset');
  from = press(runes, { left: false });
  await desk.wait(12, 4);
  desk.keysDown.delete(LEFT_BUTTON);
  await desk.wait(12, 4);
  moveBy(from, 300, 300);
  await desk.wait(400);
  ok(sizeOf('runes') === 1, 'clique rápido e mouse passando depois: não fica preso no mouse');

  from = press(runes, { left: false });
  desk.keysDown.delete(LEFT_BUTTON);
  await desk.wait(400);
  moveBy(from, 300, 300);
  await desk.wait(100);
  ok(sizeOf('runes') === 1 && !shared.resizing, 'clique que o Windows nem mostrou: termina sozinho');

  from = press(runes, { left: false, button: RIGHT_BUTTON });
  await desk.wait(400);
  moveBy(from, 100, 80);
  await desk.wait(20, 4);
  ok(sizeOf('runes') > 1.1, 'mouse de canhoto: o botão trocado também segura');
  await release(RIGHT_BUTTON);

  const before = writes;
  press(runes, { left: false });
  await desk.wait(100);
  await release();
  same(writes, before, 'clicar sem puxar não grava nada');

  from = press(runes, { left: false });
  moveBy(from, 60, 60);
  await desk.wait(20, 4);
  mods['runes-window'].closeRunes();
  await desk.wait(40);
  ok(!shared.resizing && saved.hud.sizes.runes === sizeOf('runes'), 'fechar no meio do arraste solta o canto e guarda o tamanho');
  desk.keysDown.delete(LEFT_BUTTON);

  desk.say(runes, 'overlay:resize-start', 10, 10);
  ok(!shared.resizing, 'janela escondida não começa arraste');
  desk.say(shared.mainWin, 'overlay:resize-start', 10, 10);
  ok(!shared.resizing, 'a janela principal não começa arraste');
}

// ---------- Against the right side of the screen ----------
shared.config = { ...freshConfig(), runes: { pos: { x: 2560 - 330, y: 200 } } };
mods['runes-window'].toggleRunes();
await desk.wait(700);
{
  const b0 = runes.getBounds();
  ok(lastSide(runes), 'encostado na direita: o canto passa para a esquerda');
  const heard = runes.webContents.heardOn('overlay:side').length;
  desk.say(runes, 'overlay:side-ask');
  ok(runes.webContents.heardOn('overlay:side').length === heard + 1 && lastSide(runes), 'canto desenhado depois: pergunta o lado e recebe');
  const from = press(runes);
  moveBy(from, -200, 150);
  await desk.wait(20, 4);
  await release();
  const b1 = runes.getBounds();
  ok(b1.width > b0.width + 100 && near(right(b1), right(b0), 1) && b1.y === b0.y, 'e o lado direito é que fica parado');
  ok(isInside(b1, MONITOR), 'sem passar para o outro monitor');
}
{
  shared.config.runes = { pos: { x: 1500, y: 200 } };
  mods['runes-window'].resizeRunesWindow();
  const from = press(runes, { left: false });
  moveBy(from, 3000, 2000);
  await desk.wait(20, 4);
  await release();
  ok(isInside(runes.getBounds(), MONITOR), 'puxado até o fim perto da borda: continua inteiro no mesmo monitor');
  desk.say(runes, 'overlay:resize-reset');
  ok(lastSide(runes), 'dois cliques não trocam o canto de lado');
  desk.say(shared.mainWin, 'runes:reset-position');
  ok(!lastSide(runes), 'posição padrão: o canto volta para o lado certo');
  mods['runes-window'].closeRunes();
}

// ---------- Gems: opens by the mouse and closes on a click outside ----------
shared.config = freshConfig();
{
  desk.cursor = { x: 800, y: 500 };
  mods['gems-window'].onGemCopied('', { name: 'Spark', support: false, level: 3, lang: 'en' });
  await desk.wait(900);
  const win = shared.gemsWin;
  desk.say(win, 'gems:size', 400, 300, win.webContents.heardOn('gems:show').at(-1)?.token);
  await desk.wait(400);
  const b0 = win.getBounds();
  const from = press(win, { left: false });
  // Before the 60 ms check of clicks outside: it finds the button down and the mouse already out.
  moveBy(from, 900, 900);
  await desk.wait(200);
  ok(win.isVisible() && sizeOf('gems') === 2, 'gemas: puxão rápido para fora não conta como clique fora');
  await release();
  moveBy(from, 50, 900);
  await desk.wait(200);
  ok(win.isVisible() && win.getBounds().x === b0.x && !shared.config.gems?.pos, 'gemas: fica onde está sem virar lugar fixo');
  win.setBounds({ ...win.getBounds(), x: 100, y: 100 });
  await latePull(win, -300, -260);
  ok(win.isVisible() && sizeOf('gems') < 1.5, 'gemas: aviso atrasado com o mouse já longe não fecha');
  moveBy(press(win, { left: false }), -60, -60);
  await desk.wait(20, 4);
  await release();
  ok(win.getBounds().x === 100, 'gemas: puxada em outro lugar, fica nele');
  desk.say(shared.mainWin, 'gems:reset-position');
  ok(win.getBounds().x !== 100, 'gemas: posição de volta ao padrão esquece o lugar do arraste');
  await desk.wait(200);
  desk.keysDown.add(LEFT_BUTTON);
  desk.cursor = { x: 5, y: 1300 };
  await desk.wait(120);
  desk.keysDown.delete(LEFT_BUTTON);
  await desk.wait(100);
  ok(!win.isVisible(), 'gemas: clique fora continua fechando depois');
}

// ---------- Price check and compare: they close when the mouse goes away ----------
shared.config = freshConfig();
{
  desk.cursor = { x: 1700, y: 700 };
  mods['price-window'].showPrice('Rarity: Rare', false);
  await desk.wait(1500);
  const win = shared.priceWin;
  desk.say(win, 'price:size', 500);
  desk.cursor = { x: win.getBounds().x + 50, y: win.getBounds().y + 50 };
  await desk.wait(800);
  const b0 = win.getBounds();
  const max0 = win.webContents.heardOn('price:show').at(-1).maxHeight;
  const from = press(win, { left: false });
  moveBy(from, -3000, -3000);
  await desk.wait(400);
  ok(win.isVisible() && sizeOf('price') === 0.6, 'preço: diminuir com o mouse longe não fecha');
  same([win.getBounds().x, win.getBounds().y], [b0.x, b0.y], 'preço: o canto de cima não sai do lugar');
  ok(near(win.getBounds().height, b0.height * 0.6, 3), 'preço: a altura acompanha sem a tela avisar de novo');
  ok(win.webContents.heardOn('price:max-height').at(-1) > max0 * 1.5, 'preço: menor cabe uma lista mais comprida');
  await release();
  await desk.wait(400);
  ok(win.isVisible(), 'preço: soltar com o mouse longe não fecha na cara do jogador');
  await latePull(win, 900, 700);
  ok(win.isVisible() && sizeOf('price') > 1.3, 'preço: aviso atrasado com o mouse já longe não fecha');
  desk.cursor = { x: b0.x + 30, y: b0.y + 30 };
  await desk.wait(120);
  desk.cursor = { x: 100, y: 1300 };
  await desk.wait(200);
  ok(!win.isVisible(), 'preço: depois de voltar nele, afastar o mouse fecha como sempre');
}
{
  shared.config = freshConfig();
  desk.cursor = { x: 900, y: 600 };
  void mods['compare-window'].showCompare?.('Rarity: Rare');
  desk.say(shared.mainWin, 'compare:open-from-item', 'Rarity: Rare');
  await desk.wait(1200);
  const win = shared.compareWin;
  desk.say(win, 'compare:size', 300);
  desk.cursor = { x: win.getBounds().x + 50, y: win.getBounds().y + 50 };
  await desk.wait(800);
  const b0 = win.getBounds();
  const from = press(win, { left: false });
  moveBy(from, 700, 500);
  await desk.wait(300);
  await release();
  await desk.wait(300);
  ok(win.isVisible() && sizeOf('compare') > 1.3 && win.getBounds().x === b0.x, 'comparador: cresce sem fechar e sem sair do lugar');
  await latePull(win, 900, 700);
  ok(win.isVisible() && sizeOf('compare') === 2, 'comparador: aviso atrasado com o mouse já longe não fecha');
  desk.cursor = { x: b0.x + 50, y: b0.y + 50 };
  await desk.wait(200);
  desk.keysDown.add(LEFT_BUTTON);
  desk.cursor = { x: 5, y: 1430 };
  await desk.wait(120);
  desk.keysDown.delete(LEFT_BUTTON);
  await desk.wait(100);
  ok(!win.isVisible(), 'comparador: clique fora continua fechando');
}

// ---------- Price check and compare: pinned on a monitor that goes away, and taller than 1600 px on a 4K screen ----------
{
  const FOUR_K = rect(0, 0, 3840, 2160);
  const pinned = [
    ['preço', 'price', () => shared.priceWin, () => mods['price-window'].showPrice('Rarity: Rare', false)],
    ['comparador', 'compare', () => shared.compareWin, () => desk.say(shared.mainWin, 'compare:open-from-item', 'Rarity: Rare')],
  ];
  watchScreens();
  for (const [name, kind, getWin, open] of pinned) {
    shared.config = freshConfig();
    desk.plugMonitor([MONITOR, SIDE]);
    desk.cursor = { x: 3400, y: 500 };
    open();
    await desk.wait(1500);
    desk.say(getWin(), `${kind}:size`, 500);
    desk.say(getWin(), `${kind}:pin`, true);
    await desk.wait(300);
    const before = getWin().getBounds();
    desk.unplugMonitor([MONITOR]);
    await desk.wait(800);
    ok(isInside(before, SIDE) && getWin().isVisible() && isInside(getWin().getBounds(), MONITOR), `${name} fixado: volta para a tela quando o monitor dele é desligado`);
    desk.changeResolution([FOUR_K]);
    await desk.wait(800);
    desk.say(getWin(), `${kind}:size`, 1000);
    await desk.wait(100);
    const tall = Math.round(1000 * getWin().webContents.getZoomFactor());
    ok(tall > 1600 && near(getWin().getBounds().height, tall) && isInside(getWin().getBounds(), FOUR_K), `${name}: em 4K o card alto aparece inteiro`);
    desk.say(getWin(), `${kind}:size`, 5000);
    await desk.wait(100);
    ok(isInside(getWin().getBounds(), FOUR_K), `${name}: nunca passa da altura da tela`);
    desk.say(getWin(), `${kind}:pin`, false);
    desk.changeResolution([MONITOR]);
    await desk.wait(800);
  }
  mods['price-window'].hidePrice();
  mods['compare-window'].hideCompare();
  desk.plugMonitor([MONITOR, SIDE]);
  await desk.wait(800);
}

// ---------- Campaign: sticks to the bottom and grows upwards ----------
shared.config = freshConfig();
{
  mods['hud-window'].createHudWindow();
  const win = shared.hudWin;
  await desk.wait(300);
  win.showInactive();
  const rects = [{ x: 5, y: 300, w: 100, h: 100 }, { x: 410, y: 405, w: 22, h: 22 }];
  desk.say(win, 'hud:rects', rects);
  const b0 = win.getBounds();
  const from = press(win, { left: false });
  moveBy(from, b0.width * 0.5, -40);
  await desk.wait(20, 4);
  const b1 = win.getBounds();
  ok(near(b1.width, b0.width * 1.5, 3) && near(bottom(b1), bottom(b0), 1) && b1.x === b0.x, 'campanha: cresce para cima e a base não sai do lugar');
  same([b1.width, b1.height], [hudSize().width, hudSize().height], 'campanha: a janela fica do tamanho certo');
  desk.say(win, 'hud:rects', rects);
  same(win.getBounds(), b1, 'campanha: a tela avisar os botões no meio do arraste não muda o lugar');
  await release();
  await desk.wait(100);
  same([win.getBounds(), saved.hud.pos.y, saved.hud.posH], [b1, b1.y, b1.height], 'campanha: soltar guarda o lugar e não pula');
  desk.cursor = { x: 5, y: 5 };
  await desk.wait(200);
  ok(win.clickThrough === true, 'campanha: longe dos botões o clique volta a ir para o jogo');

  // At the top of the screen a long step only pushes the panel down while it lasts.
  desk.say(win, 'overlay:resize-reset');
  const step = (y) => desk.say(win, 'hud:rects', [{ x: 5, y, w: 100, h: 100 }, { x: 410, y: 405, w: 22, h: 22 }]);
  step(300);
  const drawnFrom = Math.floor(290 * win.webContents.getZoomFactor());
  await desk.drag(win, { x: 0, y: -(win.getBounds().y + drawnFrom) }, ['hud:drag-start', 'hud:drag-end']);
  const top = win.getBounds();
  step(40);
  ok(win.getBounds().y > top.y + 100, 'campanha no alto da tela: o passo comprido desce para caber');
  moveBy(press(win, { left: false }), -120, 0);
  await desk.wait(20, 4);
  await release();
  step(300);
  ok(win.getBounds().width < top.width && near(bottom(win.getBounds()), bottom(top), 1), `campanha: puxada num passo comprido, volta para o lugar no passo seguinte (${bottom(top)} -> ${bottom(win.getBounds())})`);
  step(40);
  desk.say(win, 'overlay:resize-reset');
  step(300);
  same(win.getBounds(), top, 'campanha: dois cliques num passo comprido também não mudam o lugar escolhido');
  same([saved.hud.pos.y, saved.hud.posH], [top.y, top.height], 'campanha: e é esse lugar que fica salvo');
}

// ---------- Short screens: the overlays stop shrinking ----------
shared.config = freshConfig();
{
  const primary = electron.screen.getPrimaryDisplay;
  const zoomOn = (height, scaleFactor = 1) => {
    electron.screen.getPrimaryDisplay = () => ({ bounds: rect(0, 0, 1366, height), scaleFactor });
    return overlayZoom();
  };
  const full = zoomOn(1080);
  same([zoomOn(768), zoomOn(720)], [zoomOn(900), zoomOn(900)], 'tela de 768 ou 720: o texto fica do tamanho de uma tela de 900');
  ok(near(zoomOn(1440) / full, 1440 / 1080, 0.001), 'tela de 1440: cresce com a tela, como antes');
  ok(near(zoomOn(720, 1.5), full / 1.5, 0.001), 'tela de 1080 com o Windows em 150%: mesmo tamanho de antes');
  shared.config.hud.scale = 0.8;
  ok(near(zoomOn(768), zoomOn(1080) * (900 / 1080), 0.001), 'tela de 768: o tamanho escolhido continua valendo');
  electron.screen.getPrimaryDisplay = primary;
}

// ---------- Alarms on the right and notes on the left ----------
shared.config = freshConfig();
{
  mods.widgets.loadWidgetPositions('');
  desk.say(shared.mainWin, 'widgets:state', { alarmOverlay: true, alarms: [{ id: 'a', state: 'running' }], notes: [{ id: 'n' }] });
  await desk.wait(300);
  for (const [kind, onRight] of [['alarm', true], ['note', false]]) {
    const win = shared.widgetWins[kind];
    desk.say(win, 'widget:size', kind, 160, 58);
    const b0 = win.getBounds();
    const from = press(win, { left: onRight });
    moveBy(from, onRight ? -80 : 80, 30);
    await desk.wait(20, 4);
    await release();
    const b1 = win.getBounds();
    ok(b1.width > b0.width * 1.3 && (onRight ? near(right(b1), right(b0), 1) : b1.x === b0.x) && b1.y === b0.y, `${kind}: cresce para dentro da tela`);
    ok(saved.hud.sizes[kind] > 1.3, `${kind}: tamanho salvo`);
  }
}
done();
