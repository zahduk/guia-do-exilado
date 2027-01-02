// Usage: npm run test:overlay-cards
// The cards over the game (price check, item tooltip, item info and compare) with their real window modules on a fake
// desktop: where they open, a crashed page, two monitors and closing after a while out of the game.
import { createRequire } from 'node:module';
import { fakeDesktop, isInside, rect } from './fixtures/fake-desktop.mjs';
import { collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('cartões');
const require = createRequire(import.meta.url);
for (const name of ['ELECTRON_DEV_URL', 'GDE_SNAPSHOT_DIR']) delete process.env[name];

const MONITOR = rect(0, 0, 2560, 1440);
const desk = fakeDesktop({ monitors: [MONITOR] });
const { BrowserWindow } = desk.electron;
const windowing = (name) => `windowing/${name}.cjs`;
const cards = ['compare-window', 'item-window', 'price-window', 'price-tip', 'price-backdrop', 'requests-window'].map(windowing);
const rewardsPage = 'rewards-scan/rewards-window.cjs';
// Text reader and icon search of the F9 key: open or not.
let reader = false;
const helpers = ['game-place', 'ultrawide', 'zoom', 'overlays', 'overlay-drag', 'overlay-resize', 'click-outside', 'overlay-show', 'overlay-card'].map(windowing);
const { trackGameForOverlays } = requireMain(windowing('overlay-lifecycle'), {
  electron: desk.electron,
  real: ['app/shared.cjs', 'app/constants.cjs', 'character/character-profile.cjs', rewardsPage, ...cards, ...helpers],
  stubs: { 'app/win32.cjs': desk.win32, 'rewards-scan/rewards-scan.cjs': { stopRewardsScan: () => (reader = false) } },
});
const shared = require('../main/src/app/shared.cjs');
const price = require('../main/src/windowing/price-window.cjs');
const item = require('../main/src/windowing/item-window.cjs');
const tip = require('../main/src/windowing/price-tip.cjs');
const compare = require('../main/src/windowing/compare-window.cjs');
const requests = require('../main/src/windowing/requests-window.cjs');
const rewards = require('../main/src/rewards-scan/rewards-window.cjs');
price.registerPriceIpc();
item.registerItemIpc();
tip.registerPriceTipIpc();
compare.registerCompareIpc();

const RING = 'Item Class: Rings\r\nRarity: Rare\r\nFoo Band\r\nRuby Ring\r\n';
const AMULET = 'Item Class: Amulets\r\nRarity: Rare\r\nFoo Locket\r\nJade Amulet\r\n';
const open = () => BrowserWindow.getAllWindows();
// What the player sees: on screen and with a page that works.
const seen = (win) => !!win && !win.isDestroyed() && win.isVisible() && win.webContents.state === 'ready';
const near = (a, b) => Math.abs(a - b) <= 1;

// ---------- Price check beside the game's panel ----------
async function priceAt(cursor, height) {
  desk.cursor = cursor;
  price.showPrice(RING, true);
  await desk.wait(600);
  desk.say(shared.priceWin, 'price:size', height);
  const bounds = shared.priceWin.getBounds();
  ok(seen(shared.priceWin), 'preço: o cartão aparece');
  price.hidePrice();
  return bounds;
}
shared.config = {};
{
  // In a 900 px tall game window the inventory takes the last 555 px, in a 1440 px one the last 887 px.
  desk.gameWindow = MONITOR;
  const full = await priceAt({ x: 2400, y: 700 }, 300);
  ok(near(full.x + full.width, 2560 - 887) && full.y < 20, 'preço com o jogo em tela cheia: encostado no inventário, no alto da tela');

  desk.gameWindow = rect(300, 200, 1600, 900);
  const bag = await priceAt({ x: 1700, y: 700 }, 300);
  ok(near(bag.x + bag.width, 1900 - 555), 'preço com o jogo em janela: encostado no inventário da janela, não no da tela inteira');
  ok(bag.y >= 200 && bag.y < 220, 'preço com o jogo em janela: começa no alto da janela do jogo');
  const stash = await priceAt({ x: 500, y: 700 }, 300);
  ok(near(stash.x, 300 + 555), 'preço com o jogo em janela: item do baú abre do lado direito do baú');

  desk.gameWindow = rect(100, 700, 1200, 700);
  ok(isInside(await priceAt({ x: 1200, y: 1000 }, 900), MONITOR), 'preço com a janela do jogo embaixo: o cartão alto sobe e cabe na tela');
  desk.gameWindow = rect(1700, -100, 900, 700);
  ok(isInside(await priceAt({ x: 1800, y: 400 }, 300), MONITOR), 'preço com a janela do jogo passando da tela em cima e à direita: o cartão não sai da tela');
  desk.gameWindow = rect(-500, 100, 900, 700);
  ok(isInside(await priceAt({ x: 300, y: 400 }, 300), MONITOR), 'preço com a janela do jogo passando da tela à esquerda: o cartão não sai da tela');
}

// ---------- Price check: the keyboard is the game's, but for its number fields ----------
{
  desk.gameWindow = MONITOR;
  desk.cursor = { x: 1700, y: 700 };
  price.startPriceCheck(true);
  price.takePendingPrice();
  price.showPrice(RING, true);
  await desk.wait(600);
  const win = shared.priceWin;
  const keyboard = () => (desk.front === win ? 'preço' : desk.front);
  same([seen(win), keyboard()], [true, 'game'], 'preço: abre e o jogo continua com o teclado');
  desk.front = 'taskbar';
  await desk.wait(100);
  same(keyboard(), 'game', 'preço: se outra janela pega o teclado logo que ele abre, o jogo recebe de volta');
  desk.say(win, 'price:focus');
  same(keyboard(), 'preço', 'preço: clicar num número traz o teclado para o campo');
  desk.say(win, 'price:blur');
  same([keyboard(), win.isVisible()], ['game', true], 'preço: sair do campo devolve o teclado ao jogo na hora, com o cartão aberto');
  desk.say(win, 'price:focus');
  price.hidePrice();
  same([keyboard(), win.isVisible()], ['game', false], 'preço: fechar no meio da digitação devolve o teclado ao jogo');
}

// ---------- Wide screens: the panels stay at the edges up to 21:9, and after the black bars beyond that ----------
for (const [width, bar] of [[3440, 0], [5120, 832]]) {
  const wide = rect(0, 0, width, 1440);
  desk.plugMonitor([wide]);
  desk.gameWindow = wide;
  const bag = await priceAt({ x: width - bar - 160, y: 700 }, 300);
  const stash = await priceAt({ x: bar + 200, y: 700 }, 300);
  ok(near(bag.x + bag.width, width - bar - 887), `preço em ${width}x1440: encostado no inventário`);
  ok(near(stash.x, bar + 887), `preço em ${width}x1440: encostado no baú`);
}
desk.plugMonitor([MONITOR]);

// ---------- Tooltip of a listing: the first hover creates its window ----------
{
  const live = new BrowserWindow({ x: 1000, y: 100, width: 400, height: 500 });
  const [first, second] = ['Anel de Rubi', 'Anel de Safira'].map((name) => ({ name }));
  const hover = (row) => desk.say(live, 'live:tip', row, 10);
  const shownItem = () => (seen(shared.priceTipWin) ? shared.priceTipWin.webContents.heardOn('price:tip').at(-1) : 'nada na tela');
  const closeTip = () => {
    tip.hidePriceTip();
    shared.priceTipWin.destroy();
  };
  shared.liveWin = live;
  closeTip();

  hover(first);
  await desk.wait(400);
  same(shownItem(), first, 'dica do anúncio: a primeira vez já mostra o item');
  hover(second);
  same(shownItem(), second, 'dica do anúncio: passar para outra linha troca o item');

  closeTip();
  hover(first);
  hover(second);
  await desk.wait(400);
  same(shownItem(), second, 'dica do anúncio: trocar de linha enquanto ela abre mostra a linha de agora');

  closeTip();
  hover(first);
  hover(null);
  await desk.wait(400);
  const heard = shared.priceTipWin.webContents.heardOn('price:tip');
  same([shownItem(), heard], ['nada na tela', []], 'dica do anúncio: tirar o mouse enquanto ela abre não mostra nada');
  shared.liveWin = null;
  live.destroy();
}

// ---------- Item info after its page crashed ----------
{
  desk.gameWindow = MONITOR;
  desk.cursor = { x: 800, y: 600 };
  const text = () => (seen(shared.itemWin) ? shared.itemWin.webContents.heardOn('item:show').at(-1) : 'nada na tela');
  item.showItem(RING);
  await desk.wait(400);
  same(text(), RING, 'item info: mostra o item copiado');
  shared.itemWin.webContents.crash();
  same([item.isItemVisible(), open().some((w) => w.webContents.state === 'crashed')], [false, false], 'item info travado: a janela quebrada sai da tela');
  item.showItem(AMULET);
  await desk.wait(400);
  same(text(), AMULET, 'item info travado: o próximo item abre normalmente');
  item.hideItem();
}

// ---------- Compare card ----------
const SECOND = rect(2560, 0, 1920, 1080);
desk.plugMonitor([MONITOR, SECOND]);
{
  desk.gameWindow = MONITOR;
  desk.cursor = { x: 900, y: 500 };
  const bounds = () => shared.compareWin.getBounds();
  desk.say(null, 'compare:open-from-item', RING);
  await desk.wait(400);
  desk.say(shared.compareWin, 'compare:size', 200);
  ok(seen(shared.compareWin) && isInside(bounds(), MONITOR), 'comparar: abre no monitor do jogo');

  const before = bounds();
  await desk.drag(shared.compareWin, { x: 2000, y: 100 }, ['compare:drag-start', 'compare:drag-end']);
  const dropped = bounds();
  same([dropped.x - before.x, dropped.y - before.y], [2000, 100], 'comparar: o cartão segue o mouse até o outro monitor');
  desk.say(shared.compareWin, 'compare:size', 300);
  same([bounds().x, bounds().y], [dropped.x, dropped.y], 'comparar: abrir a comparação completa deixa o cartão no monitor para onde foi arrastado');
  desk.say(shared.compareWin, 'compare:size', 2000);
  ok(isInside(bounds(), SECOND) && bounds().height > 1000, 'comparar: um cartão alto sobe para caber no monitor onde está');
  compare.hideCompare();

  shared.config = { pob: { overlayPosition: 'side' } };
  desk.gameWindow = rect(300, 200, 1600, 900);
  desk.cursor = { x: 1700, y: 700 };
  desk.say(null, 'compare:open-from-item', RING);
  await desk.wait(400);
  desk.say(shared.compareWin, 'compare:size', 300);
  ok(near(bounds().x + bounds().width, 1900 - 555), 'comparar ao lado do painel: com o jogo em janela fica encostado no inventário dela');
  ok(bounds().y >= 200 && bounds().y < 220, 'comparar ao lado do painel: começa no alto da janela do jogo');
  compare.hideCompare();
  shared.config = {};
}

// ---------- Comparing several items in a row: only the one on screen matters ----------
{
  const asked = [];
  shared.pobWorker = { evaluateItem: (opts) => new Promise((resolve) => asked.push({ opts, answer: (item) => resolve({ ok: true, data: { item } }) })) };
  shared.config = { character: { profileId: 'character' }, pob: { profiles: [{ id: 'character', xmlPath: 'character.xml' }] } };
  desk.gameWindow = MONITOR;
  const shown = () => shared.compareWin.webContents.heardOn('compare:state').at(-1);
  for (const text of [RING, AMULET]) {
    desk.say(null, 'compare:open-from-item', text);
    await desk.wait(400);
  }
  same(asked.map((a) => a.opts.itemRaw), [RING, AMULET], 'comparar: os dois itens foram pedidos');
  same(asked.map((a) => a.opts.wanted()), [false, true], 'comparar outro item: o primeiro não é mais necessário');
  asked[0].answer('ring');
  await desk.wait(10);
  same(shown().status, 'loading', 'a resposta do item antigo não aparece');
  asked[1].answer('amulet');
  await desk.wait(10);
  same([shown().status, shown().data], ['ready', { item: 'amulet' }], 'a do item na tela aparece');
  compare.hideCompare();
  same(asked[1].opts.wanted(), false, 'cartão fechado: nada mais é necessário');

  desk.say(null, 'compare:open-from-item', RING);
  await desk.wait(400);
  desk.say(shared.compareWin, 'compare:pin', true);
  same([shown().pinned, compare.isComparePinned()], [true, true], 'comparar: o jogador prende o cartão');
  shared.compareWin.webContents.crash();
  desk.say(null, 'compare:open-from-item', AMULET);
  await desk.wait(400);
  same([seen(shared.compareWin), shown().raw, shown().pinned], [true, AMULET, false], 'cartão preso que travou: o próximo abre solto');
  desk.cursor = { x: desk.cursor.x + 800, y: desk.cursor.y };
  await desk.wait(1000);
  ok(!shared.compareWin.isVisible(), 'cartão preso que travou: o próximo fecha sozinho quando o mouse sai de perto, como sempre');
  delete shared.pobWorker;
  shared.config = {};
}

// ---------- Typing in the price check gives the keyboard back without the dim layer coming over it ----------
{
  const { backdropCovers } = require('../main/src/windowing/price-backdrop.cjs');
  desk.cursor = { x: 1700, y: 700 };
  desk.front = 'game';
  price.showPrice(RING, true);
  await desk.wait(600);
  ok(seen(shared.priceWin) && !backdropCovers(shared.priceWin), 'preço: abre por cima do fundo escuro');
  desk.say(shared.priceWin, 'price:focus');
  ok(shared.priceWin.isFocused(), 'preço: o clique no campo traz o teclado');
  desk.say(shared.priceWin, 'price:blur');
  same([desk.front, backdropCovers(shared.priceWin), shared.priceWin.isVisible()], ['game', false, true], 'preço: depois de digitar o teclado volta ao jogo e a janela continua por cima do fundo escuro');
  open().find((w) => ![shared.priceWin, shared.priceTipWin, shared.itemWin, shared.compareWin].includes(w) && w.isVisible()).moveTop();
  ok(backdropCovers(shared.priceWin), 'fundo escuro posto por cima, para o próximo teste');
  await desk.wait(100);
  ok(!backdropCovers(shared.priceWin), 'preço: volta para cima do fundo sozinho');
  desk.say(shared.priceWin, 'price:tip', { name: 'Foo' }, 40);
  ok(shared.priceTipWin.isVisible() && !backdropCovers(shared.priceTipWin), 'preço: o cartão do anúncio também abre por cima do fundo escuro');
  price.hidePrice();
}

// ---------- Out of the game for a while: the prepared windows close ----------
{
  const backdrop = () => open().filter((w) => ![shared.priceWin, shared.priceTipWin, shared.itemWin, shared.compareWin].includes(w));
  trackGameForOverlays(true);
  await desk.wait(400);
  ok(shared.priceWin && shared.itemWin && backdrop().length === 1, 'no jogo: as janelas ficam prontas para a próxima tecla');
  trackGameForOverlays(false);
  await desk.wait(2 * 60_000, 5000);
  trackGameForOverlays(true);
  await desk.wait(2 * 60_000, 5000);
  ok(shared.priceWin && backdrop().length === 1, 'fora do jogo por 2 minutos e de volta: continuam prontas');
  trackGameForOverlays(false);
  await desk.wait(4 * 60_000, 5000);
  same(open().length, 0, 'fora do jogo por mais de 3 minutos: nenhuma janela continua aberta, nem a que escurece o jogo');

  trackGameForOverlays(true);
  desk.cursor = { x: 1700, y: 700 };
  price.showPrice(RING, true);
  await desk.wait(600);
  ok(seen(shared.priceWin) && backdrop().length === 1 && seen(backdrop()[0]), 'de volta ao jogo: a checagem de preço abre e escurece o jogo de novo');
  price.hidePrice();
  ok(!backdrop()[0].isVisible(), 'fechar o preço: o jogo volta a ficar claro');
}

// ---------- Out of the game for a while: the F9 rewards reader ----------
{
  const outOfGame = async () => {
    trackGameForOverlays(true);
    trackGameForOverlays(false);
    await desk.wait(4 * 60_000, 5000);
  };
  await outOfGame();
  reader = true;
  void rewards.warmRewards();
  await desk.wait(600);
  same(open().length, 1, 'recompensas: a janela fica pronta, escondida');
  await outOfGame();
  same([open().length, reader], [0, false], 'recompensas: fora do jogo por mais de 3 minutos a janela e o leitor de texto fecham');

  reader = true;
  void rewards.showRewards({ kind: 'remnant' });
  await desk.wait(600);
  await outOfGame();
  same([open().length, reader], [1, true], 'recompensas: uma leitura na tela não fecha no meio');
  rewards.hideRewards();
  await outOfGame();
  same([open().length, reader], [0, false], 'recompensas: com a leitura fechada, tudo fecha na próxima saída do jogo');
}

// ---------- Out of the game for a while with a buyer still waiting ----------
{
  const poll = () => {
    const inGame = desk.front === 'game';
    trackGameForOverlays(inGame);
    requests.setRequestsGameFocus(inGame);
  };
  const asked = { requests: [{ id: 'r1', player: 'Comprador', item: 'Anel de Rubi' }], sound: true };
  const later = { ...asked, requests: [{ id: 'r2', player: 'Outro', item: 'Anel de Safira' }, ...asked.requests] };
  desk.front = 'game';
  poll();
  requests.updateRequestsCard(asked, { ding: true });
  await desk.wait(400);
  ok(seen(shared.treqWin), 'pedidos de compra: o cartão aparece no jogo');
  desk.front = 'navegador';
  poll();
  await desk.wait(2 * 60_000, 5000);
  ok(shared.treqWin && !shared.treqWin.isVisible(), 'pedidos de compra: fora do jogo por 2 minutos fica só escondido');
  await desk.wait(2 * 60_000, 5000);
  same(shared.treqWin, null, 'pedidos de compra: fora do jogo por mais de 3 minutos a janela fecha');
  requests.updateRequestsCard(later);
  same(shared.treqWin, null, 'pedidos de compra: um pedido que chega fora do jogo não abre a janela');
  desk.front = 'game';
  poll();
  await desk.wait(400);
  ok(seen(shared.treqWin), 'pedidos de compra: de volta ao jogo o cartão aparece de novo');
  same(shared.treqWin.webContents.heardOn('treq:card').at(-1), { ...later, ding: false }, 'pedidos de compra: nenhum pedido se perde e o som não toca de novo');
}

done();
