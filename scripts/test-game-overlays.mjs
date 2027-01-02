// Usage: npm run test:game-overlays
// The panels over the game (gems, runes, live search, followed build, stage notice and stash prices) with their real windows and
// the real focus check on a fake desktop: who has the keyboard, what is typed in the game, and leaving the game and coming back.
import { createRequire } from 'node:module';
import { fakeDesktop, isInside, rect } from './fixtures/fake-desktop.mjs';
import { collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('painéis sobre o jogo');
const require = createRequire(import.meta.url);
for (const name of ['ELECTRON_DEV_URL', 'GDE_SNAPSHOT_DIR']) delete process.env[name];

const MONITOR = rect(0, 0, 2560, 1440);
const SIDE = rect(2560, 0, 1920, 1080);
const desk = fakeDesktop({ monitors: [MONITOR, SIDE] });
desk.gameWindow = MONITOR;
const VK = { Q: 0x51, E: 0x45, F: 0x46, V: 0x56, Ctrl: 0x11, Alt: 0x12, Mouse: 0x01 };
// What the app typed, and where it landed.
const typed = [];
let systemIdle = 0;
const copied = [];
const keys = new Set();
const electron = {
  ...desk.electron,
  clipboard: { writeText: async (text) => void copied.push(text) },
  globalShortcut: { register: (key) => !!keys.add(key), unregister: (key) => void keys.delete(key) },
  powerMonitor: { getSystemIdleTime: () => systemIdle },
};
const win32 = {
  ...desk.win32,
  vkOf: (key) => VK[key] ?? 0,
  // The first one is slow with Alt held: it has to go up before.
  sendCtrlTap: async (vk) => {
    if (desk.keysDown.delete(VK.Alt)) await new Promise((r) => setTimeout(r, 100));
    typed.push([vk === VK.F ? 'Ctrl+F' : 'Ctrl+V', desk.front]);
  },
  gameWindowExists: () => true,
};
// Loaded by the windows only when they need them.
const lazy = (file, exports) => {
  const id = require.resolve(`../main/src/${file}`);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};
const build = { stages: [{ id: '1', skipped: false, groups: [{}] }] };
lazy('follow/follow-ipc.cjs', { activeBuild: () => build });
lazy('windowing/price-tip.cjs', { hideLiveTip: () => undefined });

const windowing = (name) => `windowing/${name}.cjs`;
const panels = ['gems-window', 'runes-window', 'live-window', 'follow-window', 'notice-window', 'stash-window', 'whiteboard-window'].map(windowing);
const helpers = ['refit', 'crash-reload', 'click-outside', 'overlay-drag', 'overlay-exclusive', 'overlay-lifecycle', 'overlay-resize', 'overlay-show', 'overlays', 'overlay-card', 'zoom', 'game-place', 'ultrawide'].map(windowing);
const app = { electron, real: ['app/shared.cjs', 'app/constants.cjs', 'follow/follow-payloads.cjs', 'shortcuts/controller-play.cjs', ...panels, ...helpers], stubs: { 'app/win32.cjs': win32 }, calls: [] };
const { pollEnv, syncHotkeys } = requireMain('shortcuts/game-focus.cjs', app);
const { watchScreens } = requireMain(windowing('refit'), app);
const { dropCrashedWindows } = requireMain(windowing('crash-reload'), app);
const [gems, runes, live, follow, notice, stash, whiteboard] = panels.map((file) => require(`../main/src/${file}`));
const shared = require('../main/src/app/shared.cjs');
shared.config = { follow: { activeId: 'a' }, window: { escMenu: false } };
let saved = null;
shared.configStore = { write: (config) => (saved = structuredClone(config)) };
shared.mainWin = new electron.BrowserWindow({ show: false });
await shared.mainWin.loadURL('main');
let listings = null;
for (const mod of [gems, runes, follow, notice, stash, whiteboard]) for (const [name, register] of Object.entries(mod)) if (/^register/.test(name)) register();
live.registerLiveWindowIpc({ onClose: () => undefined, payload: () => listings });
watchScreens();
dropCrashedWindows(electron.app);
setInterval(pollEnv, 1000);
setInterval(syncHotkeys, 250);
await desk.wait(1000);

const page = (win) => win.webContents;
const seen = (win) => !!win && !win.isDestroyed() && win.isVisible() && page(win).state === 'ready';
const center = (win) => ({ x: win.getBounds().x + 20, y: win.getBounds().y + 20 });
const AWAY = { x: 5, y: 1400 };
const press = async (key, ms = 60) => {
  desk.keysDown.add(VK[key]);
  await desk.wait(ms, 10);
  desk.keysDown.delete(VK[key]);
  await desk.wait(60, 10);
};
const altTab = async (to) => {
  desk.front = to;
  await desk.wait(2000);
};

// ---------- Gems: copying a gem in the game opens the groups of the build ----------
const copyGem = async (name = 'Ice Shot') => {
  desk.cursor = { x: 2300, y: 700 };
  gems.onGemCopied('', { name, level: 5, lang: 'en' });
  await desk.wait(300);
  const { token } = page(shared.gemsWin).heardOn('gems:show').at(-1) ?? {};
  desk.say(shared.gemsWin, 'gems:size', 400, 500, token);
};
{
  gems.onGemCopied('', { name: 'Ice Shot' });
  await desk.wait(40);
  desk.front = 'navegador';
  await desk.wait(300);
  desk.say(shared.gemsWin, 'gems:size', 400, 500, page(shared.gemsWin).heardOn('gems:show').at(-1)?.token);
  ok(!shared.gemsWin.isVisible(), 'gemas: saiu do jogo enquanto o painel carregava, ele não aparece sobre o outro programa');
  await altTab('game');
  ok(!shared.gemsWin.isVisible(), 'gemas: e não aparece sozinho na volta');

  await copyGem();
  const at = shared.gemsWin.getBounds();
  same([seen(shared.gemsWin), desk.front, isInside(at, MONITOR), at.x + at.width < 2300], [true, 'game', true, true], 'gemas: o painel abre ao lado do mouse, dentro da tela, e o jogo continua com o teclado');

  const pick = (text) => desk.say(shared.gemsWin, 'gems:pick', text);
  pick('"Ice Shot"');
  pick('"Ice Shot"');
  await desk.wait(200, 5);
  same([typed.splice(0), copied.splice(0)], [[['Ctrl+F', 'game'], ['Ctrl+V', 'game']], ['"Ice Shot"']], 'gemas: clicar num grupo cola a busca no jogo, e o clique duplo não cola duas vezes');
  await desk.wait(800);
  desk.keysDown.add(VK.Alt);
  pick('"Ice Shot"');
  await desk.wait(400, 5);
  same([typed.splice(0), copied.splice(0)], [[['Ctrl+F', 'game'], ['Ctrl+V', 'game']], ['"Ice Shot"']], 'gemas: com Alt segurado, o texto só é colado depois de a busca do jogo abrir');
  await desk.wait(800);
  for (const text of ['a\r/exit', 'x'.repeat(251), '', null]) pick(text);
  await desk.wait(200, 5);
  same([typed, copied], [[], []], 'gemas: texto com Enter, comprido demais ou vazio não é colado');
  pick('Arc');
  await desk.wait(20, 5);
  desk.front = 'navegador';
  await desk.wait(200, 5);
  same(typed.splice(0), [['Ctrl+F', 'game']], 'gemas: outro programa veio para a frente no meio da busca, nada é digitado nele');
  desk.front = 'game';
  await desk.wait(800);
  pick('Spark');
  await desk.wait(5, 5);
  desk.front = 'navegador';
  await desk.wait(200, 5);
  same([typed.splice(0), copied.splice(0)], [[], ['Arc', 'Spark']], 'gemas: outro programa veio para a frente logo depois do clique, nem a busca do jogo é aberta');
  desk.front = 'game';
  await desk.wait(300);

  const heardKeys = () => page(shared.gemsWin).heardOn('gems:key');
  desk.cursor = AWAY;
  await press('E');
  desk.cursor = center(shared.gemsWin);
  desk.keysDown.add(VK.Ctrl);
  await press('E');
  desk.keysDown.delete(VK.Ctrl);
  same(heardKeys(), [], 'gemas: Q e E jogados com o mouse fora do painel, ou com Ctrl, não trocam o conjunto');
  await press('E', 600);
  await press('Q');
  same(heardKeys(), ['next', 'prev'], 'gemas: com o mouse no painel, cada toque troca um conjunto, mesmo segurando a tecla');

  await desk.drag(shared.gemsWin, { x: 1500, y: -200 }, ['gems:drag-start', 'gems:drag-end']);
  const dropped = shared.gemsWin.getBounds();
  ok(isInside(dropped, SIDE) && keys.has('Escape'), 'gemas: o painel vai para o segundo monitor, e Esc fecha');
  await altTab('navegador');
  same([shared.gemsWin.isVisible(), keys.has('Escape')], [false, false], 'gemas: sair do jogo fecha o painel e devolve o Esc');
  await altTab('game');
  await copyGem();
  same([shared.gemsWin.getBounds(), saved.gems.pos], [dropped, { x: dropped.x, y: dropped.y }], 'gemas: abre de novo onde o jogador deixou');
  desk.unplugMonitor([MONITOR]);
  await desk.wait(1000);
  ok(isInside(shared.gemsWin.getBounds(), MONITOR), 'gemas: monitor desligado, o painel volta para a tela que ficou');

  desk.say(shared.gemsWin, 'gems:pin', true);
  same(keys.has('Escape'), false, 'gemas presas: o Esc é do jogo');
  await altTab('navegador');
  const hidden = !shared.gemsWin.isVisible();
  await altTab('game');
  same([hidden, seen(shared.gemsWin), desk.front], [true, true, 'game'], 'gemas presas: somem fora do jogo e voltam com ele, sem pegar o teclado');
  runes.toggleRunes();
  await desk.wait(300);
  same([seen(shared.runesWin), seen(shared.gemsWin)], [true, true], 'gemas presas: outro painel abre sem fechá-las');
  desk.say(shared.gemsWin, 'gems:close');
  runes.closeRunes();
}

// ---------- Runes: the only panel that takes the keyboard, for its search ----------
{
  runes.toggleRunes();
  await desk.wait(300);
  same([seen(shared.runesWin), desk.front], [true, 'game'], 'runas: a tecla abre o painel e o jogo continua com o teclado');
  const search = () => desk.until(desk.ask(shared.runesWin, 'runes:focus'));
  same([await search(), desk.front === shared.runesWin], [true, true], 'runas: clicar na busca traz o teclado para ela');
  await desk.wait(3000);
  ok(seen(shared.runesWin), 'runas: digitar na busca não fecha o painel');
  desk.say(shared.runesWin, 'runes:blur');
  await desk.wait(2000);
  same([desk.front, seen(shared.runesWin)], ['game', true], 'runas: sair da busca devolve o teclado ao jogo, com o painel aberto');
  desk.say(shared.runesWin, 'runes:pin', true);
  await search();
  await desk.wait(3000);
  ok(seen(shared.runesWin), 'runas presas: digitar na busca não esconde o painel');
  desk.say(shared.runesWin, 'runes:blur');
  runes.toggleRunes();
  same([desk.front, shared.runesWin.isVisible()], ['game', false], 'runas: a tecla de novo fecha, mesmo presas');
  runes.toggleRunes();

  await search();
  shared.runesWin.blur();
  desk.front = 'game';
  await desk.wait(2000);
  await search();
  desk.say(shared.runesWin, 'runes:close');
  same([desk.front, shared.runesWin.isVisible()], ['game', false], 'runas: fechar no meio da busca devolve o teclado ao jogo');

  runes.toggleRunes();
  desk.focusRefused = true;
  same([await search(), shared.runesWin.isFocusable()], [false, false], 'runas: o Windows não deu o teclado, a busca fica sabendo e clicar no painel continua sem tirar o jogo da frente');
  desk.focusRefused = false;
  desk.front = 'game';
  await desk.wait(1000);
  await search();
  page(shared.runesWin).crash();
  await desk.wait(300);
  desk.front = 'game';
  runes.toggleRunes();
  await desk.wait(300);
  same([seen(shared.runesWin), desk.front], [true, 'game'], 'runas travadas: a tecla abre um painel novo, que funciona');
}

// ---------- Live search card ----------
{
  const row = { key: 'a' };
  listings = { searches: [], rows: [row], warnings: [] };
  const found = () => live.updateLive(listings, { show: true, ding: true });
  const sounds = () => page(shared.liveWin).heardOn('live:card').filter((c) => c.ding).length;
  found();
  await desk.wait(40);
  desk.front = 'navegador';
  await desk.wait(2000);
  ok(!seen(shared.liveWin), 'busca ao vivo: saiu do jogo enquanto o cartão carregava, ele não aparece sobre o outro programa');
  await altTab('game');
  ok(seen(shared.liveWin), 'busca ao vivo: na volta o anúncio está na tela');
  runes.toggleRunes();
  found();
  live.updateLive(listings);
  await desk.wait(300);
  same([sounds(), desk.front, seen(shared.runesWin)], [1, 'game', true], 'busca ao vivo: anúncio novo toca uma vez e não fecha o painel aberto nem pega o teclado');
  await altTab('navegador');
  const away = seen(shared.liveWin);
  await altTab('game');
  same([away, seen(shared.liveWin), sounds()], [false, true, 1], 'busca ao vivo: some fora do jogo e volta com ele, sem tocar de novo');
  live.updateLive({ ...listings, rows: [] });
  ok(!shared.liveWin.isVisible(), 'busca ao vivo: o último anúncio venceu, o cartão sai');
  live.toggleLivePanel();
  await desk.wait(300);
  same([seen(shared.liveWin), page(shared.liveWin).heardOn('live:card').at(-1).panel, seen(shared.runesWin)], [true, true, false], 'F8: abre a lista de buscas no lugar do outro painel');
  live.toggleLivePanel();
  ok(!shared.liveWin.isVisible(), 'F8 de novo: fecha');
}

// ---------- Followed build card (Alt+B) and the stage notice ----------
{
  const stages = ['1', '2', '3'].map((id) => ({ id, title: `Etapa ${id}` }));
  const publish = (current) => desk.say(shared.mainWin, 'follow:publish', { build: { id: 'a', stages }, current, starts: [1, 30, 60], bases: [0, 0, 0] });
  const stage = () => page(shared.followWin).heardOn('follow:state').at(-1)?.current;
  publish(1);
  follow.toggleFollow();
  await desk.wait(300);
  same([seen(shared.followWin), stage(), desk.front], [true, 1, 'game'], 'Alt+B: abre na etapa do nível do personagem');
  desk.cursor = center(shared.followWin);
  await press('E');
  await press('E');
  same([stage(), page(shared.mainWin).heardOn('follow:viewed')], [2, [2]], 'Alt+B: E passa para a etapa seguinte, para na última, e a aba Build acompanha');
  publish(1);
  same(stage(), 2, 'Alt+B: a mesma etapa publicada de novo não tira o jogador da que ele está vendo');
  publish(0);
  same(stage(), 0, 'Alt+B: o nível mudou de etapa, o cartão vai para ela');
  // A tall stage sits higher than its place, so a shorter one leaves the mouse out without it moving.
  desk.say(shared.followWin, 'follow:size', 412, 1400);
  desk.cursor = center(shared.followWin);
  await press('E');
  desk.say(shared.followWin, 'follow:size', 412, 500);
  const out = desk.cursor.y < shared.followWin.getBounds().y;
  await press('E');
  same([out, stage()], [true, 2], 'Alt+B: o cartão encolheu embaixo do mouse parado, E continua trocando de etapa');
  desk.cursor = AWAY;
  await press('Q');
  desk.cursor = { ...AWAY, x: AWAY.x + 1 };
  await press('Q');
  same(stage(), 2, 'Alt+B: com o mouse fora do cartão, Q é só do jogo');

  const tell = (from = shared.mainWin) => desk.say(from, 'follow:notify', { level: 30, buildName: 'x' });
  tell(shared.followWin);
  await desk.wait(1000);
  ok(!shared.noticeWin, 'aviso de etapa: só a janela principal avisa');
  tell();
  await desk.wait(40);
  desk.front = 'navegador';
  await desk.wait(300);
  desk.say(shared.noticeWin, 'follow:notice-size', 600, 150);
  same([!!shared.noticeWin, seen(shared.noticeWin)], [true, false], 'aviso de etapa: saiu do jogo enquanto ele carregava, não aparece sobre o outro programa');
  desk.front = 'game';
  tell();
  await desk.wait(1000);
  same([seen(shared.noticeWin), shared.noticeWin.clickThrough, desk.front], [true, true, 'game'], 'aviso de etapa: aparece no jogo e o clique passa por ele');
  await desk.wait(6000);
  const still = seen(shared.noticeWin);
  await desk.wait(2000);
  same([still, seen(shared.noticeWin), seen(shared.followWin)], [true, false, true], 'aviso de etapa: some sozinho depois de 8 segundos');
  await altTab('navegador');
  tell();
  await desk.wait(1000);
  same([seen(shared.noticeWin), seen(shared.followWin)], [false, false], 'fora do jogo: nem o aviso nem o cartão ficam na tela');
  await altTab('game');
}

// ---------- Stash prices: one press opens, the next one closes ----------
{
  void stash.toggleStash();
  await desk.wait(40);
  void stash.toggleStash();
  await desk.wait(1000);
  ok(!shared.stashWin.isVisible(), 'baú: segundo toque antes de a janela carregar, os preços não aparecem');
  void stash.toggleStash();
  await desk.wait(1000);
  same([seen(shared.stashWin), shared.stashWin.getBounds()], [true, MONITOR], 'baú: um toque mostra os preços sobre a janela do jogo, e eles ficam');
  desk.say(shared.stashWin, 'stash:rects', { strip: [{ x: 100, y: 100, w: 300, h: 40 }] });
  const passes = async (x, y) => {
    desk.cursor = { x, y };
    await desk.wait(40);
    return shared.stashWin.clickThrough;
  };
  same([await passes(1200, 900), await passes(200, 130), await passes(1200, 900)], [true, false, true], 'baú: o clique passa para o jogo, menos em cima das abas do Guia');
  void stash.toggleStash();
  same([shared.stashWin.isVisible(), stash.isStashOpen()], [false, false], 'baú: outro toque fecha os preços');
  void stash.toggleStash();
  same([require('../main/src/windowing/overlay-exclusive.cjs').closeUnpinned(), shared.stashWin.isVisible()], [['stash'], false], 'baú: o Esc fecha os preços antes de ir para o jogo');
  void stash.toggleStash();
  await altTab('navegador');
  ok(!shared.stashWin.isVisible(), 'baú: saiu do jogo com os preços abertos, eles somem');
  void stash.toggleStash();
  await desk.wait(40);
  ok(!shared.stashWin.isVisible(), 'baú: fora do jogo a tecla não abre');
  await altTab('game');
  void stash.toggleStash();
  ok(shared.stashWin.isVisible(), 'baú: de volta ao jogo, o primeiro toque já abre');
  stash.hideStash();
  await altTab('navegador');
}

// ---------- A HUD the player never moved goes to the screen of the game each time it shows ----------
{
  const places = () => app.calls.filter(([file, fn]) => file === windowing('hud-window') && fn === 'refitHud').length;
  shared.hudWin = new electron.BrowserWindow({ show: false });
  shared.game.hasArea = shared.game.campaign = true;
  const before = places();
  await altTab('navegador');
  await altTab('game');
  await desk.wait(1100);
  ok(shared.hudWin.isVisible() && places() > before, 'HUD que o jogador não moveu: ao aparecer, vai para o monitor do jogo');
  const shown = places();
  await desk.wait(3000);
  same(places(), shown, 'HUD já na tela: não é recolocado a cada segundo');
  await altTab('navegador');
  shared.hudWin.destroy();
  shared.hudWin = null;
}

// ---------- Drawing board: outside the drawing mode every click goes to the game ----------
{
  await altTab('game');
  whiteboard.toggleWhiteboard();
  await desk.wait(500);
  const board = shared.whiteboardWin;
  const passes = () => [seen(board), board.clickThrough];
  const draw = async (on) => (desk.say(board, 'whiteboard:set-mode', !on), desk.wait(100));
  same(passes(), [true, false], 'lousa: abre desenhando');
  await draw(false);
  same(passes(), [true, true], 'lousa: no modo de jogo o clique passa por ela');
  await draw(true);
  await altTab('navegador');
  const away = board.isVisible();
  await altTab('game');
  same([away, passes()], [false, [true, true]], 'lousa: saiu do jogo desenhando, na volta o clique já é do jogo');
  await draw(true);
  await copyGem();
  same([seen(shared.gemsWin), passes()], [true, [true, true]], 'lousa: outro painel abriu enquanto desenhava, o desenho fica e o clique é do jogo');
  whiteboard.toggleWhiteboard();
  gems.closeGems();
}

// ---------- Campaign panel (HUD): each switch of its settings ----------
{
  shared.hudWin = new electron.BrowserWindow({ show: false });
  await shared.hudWin.loadURL('hud');
  // As log-session.cjs leaves it in each place.
  const places = {
    campanha: { hasArea: true, atLogin: false, campaign: true },
    refúgio: { hasArea: true, atLogin: false, campaign: false },
    login: { hasArea: true, atLogin: true, campaign: true },
  };
  const { hud: savedHud } = shared.config;
  const game = { ...shared.game };
  // Where it is on screen, with the game in front and then with another program.
  const shownIn = async (hud) => {
    shared.config.hud = hud;
    const out = [];
    for (const [front, name] of [['game', 'jogo'], ['navegador', 'fora']]) {
      for (const [place, state] of Object.entries(places)) {
        Object.assign(shared.game, state);
        await altTab(front);
        if (seen(shared.hudWin)) out.push(`${name}: ${place}`);
      }
    }
    return out;
  };
  same(await shownIn({ enabled: true, onlyWithGame: true, hideOutsideCampaign: true }), ['jogo: campanha'], 'painel da campanha: como vem de fábrica, só no jogo e numa área da campanha');
  same(await shownIn({ enabled: true, onlyWithGame: false, hideOutsideCampaign: true }), ['jogo: campanha', 'fora: campanha'], 'painel da campanha: sem "somente com o jogo em foco", fica por cima dos outros programas');
  same(await shownIn({ enabled: true, onlyWithGame: true, hideOutsideCampaign: false }), ['jogo: campanha', 'jogo: refúgio'], 'painel da campanha: sem "esconder fora da campanha", fica também no refúgio e nos mapas');
  same(await shownIn({ enabled: false, onlyWithGame: false, hideOutsideCampaign: false }), [], 'painel da campanha: desligado não aparece em lugar nenhum');
  shared.config.hud = savedHud;
  Object.assign(shared.game, game);
  shared.hudWin.destroy();
  shared.hudWin = null;
  await altTab('game');
}

// ---------- Only a controller: the main window is told the player is there ----------
{
  const { play } = require('../main/src/shortcuts/controller-play.cjs');
  const sent = [];
  const send = page(shared.mainWin).send;
  page(shared.mainWin).send = (channel, data) => (channel === 'env:update' && sent.push(data.idleSec), send.call(page(shared.mainWin), channel, data));
  systemIdle = 1800;
  await desk.wait(1100);
  play.action(systemIdle);
  await desk.wait(1100);
  play.away();
  await desk.wait(1100);
  same([sent[0], sent[1], sent.at(-1) >= 10], [1800, 0, true], 'controle: parado, trocou de área e depois AFK do jogo');
  systemIdle = 0;
}

done();
