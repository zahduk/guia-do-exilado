// Usage: npm run test:app-start
// The whole start of the app (main.cjs) with the real main window, HUD and alarm on a fake desktop: a new resolution or
// monitor, a crashed page, the overlay size setting and what is saved when the app closes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { fakeDesktop, isInside, rect } from './fixtures/fake-desktop.mjs';
import { collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('início do app');
const require = createRequire(import.meta.url);
for (const name of ['ELECTRON_DEV_URL', 'GDE_SNAPSHOT_DIR', 'GDE_USER_DATA']) delete process.env[name];

const BIG = rect(0, 0, 2560, 1440);
const SMALL = rect(0, 0, 1920, 1080);
const SIDE = rect(2560, 0, 1920, 1080);
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-inicio-'));
// Retried: Windows can hold a file for a moment after it was closed.
process.on('exit', () => fs.rmSync(userData, { recursive: true, force: true, maxRetries: 5 }));
const desk = fakeDesktop({ monitors: [BIG], userData });
const windowing = (name) => `windowing/${name}.cjs`;
const app = ['shared', 'constants', 'ipc', 'security', 'permissions', 'debug-log', 'support-log', 'update-mode'].map((name) => `app/${name}.cjs`);
const windows = ['main-window', 'main-place', 'hud-window', 'widgets', 'tree-window', 'macro-menu', 'regex-menu', 'requests-window', 'castles-window'].map(windowing);
const helpers = ['refit', 'crash-reload', 'overlays', 'overlay-card', 'overlay-show', 'zoom', 'widget-place', 'game-place', 'ultrawide', 'overlay-resize', 'overlay-drag'].map(windowing);
// The HUD was left on a second monitor that is no longer there.
const config = { hud: { enabled: true, pos: { x: 3000, y: 700 }, posV: 3 }, tree: { enabled: true } };
// The keys the app holds, and what a page asks Windows for.
const keys = new Map();
const globalShortcut = { register: (key, run) => !!keys.set(key, run), unregister: (key) => void keys.delete(key), unregisterAll: () => keys.clear() };
const asked = {};
let pageSaves = 0;
const defaultSession = { flushStorageData: () => void pageSaves++, setPermissionRequestHandler: (fn) => (asked.request = fn), setPermissionCheckHandler: (fn) => (asked.check = fn) };
const logged = () => fs.readFileSync(path.join(userData, 'debug.log'), 'utf8').trimEnd().split('\n').map((line) => line.replace(/^\S+ /, ''));
let sitePage = null;
let cleanings = 0;
let updaterMode = null;
const updates = { quit: 0, changed: 0 };
const calls = [];
// The player's text on its way back to the clipboard, after a chat message.
let giveBack = null;
requireMain('main.cjs', {
  electron: { ...desk.electron, globalShortcut, session: { defaultSession } },
  real: [...app, 'host-files/store.cjs', 'shortcuts/one-press.cjs', ...windows, ...helpers],
  stubs: {
    'app/win32.cjs': desk.win32,
    'host-files/config-items.cjs': { openConfig: () => config },
    'app/updater.cjs': { Updater: class { constructor(_emit, _log, opts) { updaterMode = opts.mode; } async dropWithdrawn() {} installOnStart() {} tick() {} modeChanged() { updates.changed++; } installOnQuit() { updates.quit++; } cleanTemp() { cleanings++; } } },
    'trade/trade-check-window.cjs': { isCheckContents: (wc) => wc === sitePage },
    'shortcuts/chat.cjs': { giveBackNow: () => giveBack },
  },
  calls,
});
// main.cjs logs every loose error instead of ending; here one must fail the test.
for (const ev of ['uncaughtException', 'unhandledRejection']) process.removeAllListeners(ev);
const shared = require('../main/src/app/shared.cjs');
await desk.wait(300);
const page = (win) => win?.webContents;

ok(logged()[0].startsWith('inicio {') && logged()[0].includes('"screens":["2560x1440 100% (0, 0)"]'), 'início: a primeira linha do log diz quais são as telas');
ok(page(shared.mainWin).state === 'ready' && shared.mainWin.isVisible(), 'início: a janela principal abre');
ok(page(shared.hudWin)?.state === 'ready' && isInside(shared.hudWin.getBounds(), BIG), 'início: o HUD deixado num monitor que não existe mais abre dentro da tela');
{
  await desk.wait(20_000);
  const early = cleanings;
  await desk.wait(20_000);
  same([early, cleanings], [0, 1], 'início: a limpeza dos instaladores antigos só começa bem depois, e uma vez');
}

// ---------- Tray icon ----------
{
  let click = null;
  const Tray = class { setToolTip() {} setContextMenu() {} on(ev, fn) { if (ev === 'click') click = fn; } };
  const image = { isEmpty: () => true };
  const { createTray } = requireMain('windowing/tray.cjs', { electron: { ...desk.electron, app: { getLocale: () => 'pt-BR' }, Tray, Menu: { buildFromTemplate: (t) => t }, nativeImage: { createFromPath: () => image } }, real: ['app/shared.cjs', 'app/constants.cjs', 'windowing/main-window.cjs'] });
  createTray();
  // The click takes the focus from the Guide before the app hears of it.
  const press = async () => {
    shared.mainWin.blur();
    await desk.wait(40);
    click();
    return [shared.mainWin.isVisible(), desk.front === shared.mainWin];
  };
  shared.mainWin.show();
  desk.win32.focusGameWindow();
  await desk.wait(2000);
  same([await press(), await press(), await press()], [[true, true], [false, false], [true, true]], 'ícone da bandeja: com o Guia atrás do jogo, o clique traz ele para a frente; com ele na frente, esconde');
  desk.win32.focusGameWindow();
}

// ---------- Choices about the start ----------
{
  const { createMainWindow } = require('../main/src/windowing/main-window.cjs');
  const first = shared.mainWin;
  const opened = async (window) => {
    shared.config.window = window;
    createMainWindow();
    const win = shared.mainWin;
    await desk.wait(1000);
    const got = [page(win).state, win.isVisible()];
    // Closing the main window ends the app.
    win.removeAllListeners('closed');
    win.destroy();
    return got;
  };
  same([await opened({ startMinimized: true }), await opened({ startMinimized: false })], [['ready', false], ['ready', true]], 'iniciar minimizado: a tela carrega sem aparecer por cima do jogo');
  shared.mainWin = first;
  delete shared.config.window;
  const mode = (updates) => ((shared.config.updates = updates), updaterMode());
  same([mode({ autoCheck: false }), mode({ mode: 'off', autoCheck: true }), mode({ mode: 'check' }), mode(undefined)], ['off', 'off', 'check', 'auto'], 'atualização: o app segue a escolha das configurações, também a de uma versão antiga');
  delete shared.config.updates;

  const save = (updates) => desk.ask(shared.mainWin, 'config:set', { ...shared.config, updates });
  await save({ mode: 'check' });
  same([updaterMode(), updates.changed], ['check', 1], 'atualização: mudar a escolha nas configurações vale na hora');
  await save({ mode: 'check' });
  same(updates.changed, 1, 'atualização: salvar as configurações com a mesma escolha não conta como mudança');
  await save(undefined);
}

// ---------- An update that goes in at the start: this app leaves, or it would hold the files being replaced ----------
{
  const start = async (install) => {
    delete require.cache[require.resolve('../main/src/main.cjs')];
    const calls = [];
    const exits = [];
    const { commandLine, requestSingleInstanceLock, whenReady, getPath, getVersion } = desk.electron.app;
    const electronApp = Object.assign(new EventEmitter(), { commandLine, requestSingleInstanceLock, whenReady, getPath, getVersion, exit: (code) => void exits.push(code) });
    requireMain('main.cjs', {
      electron: { ...desk.electron, app: electronApp, globalShortcut, session: { defaultSession } },
      stubs: { 'app/win32.cjs': desk.win32, 'host-files/store.cjs': { JsonStore: class {} }, 'app/updater.cjs': { Updater: class { async dropWithdrawn() {} installOnStart() { return install; } cleanTemp() {} tick() {} } } },
      calls,
    });
    for (const ev of ['uncaughtException', 'unhandledRejection']) process.removeAllListeners(ev);
    await desk.wait(300);
    const early = exits.length;
    await desk.wait(300);
    const made = (fn) => calls.filter((c) => c[1] === fn).length;
    return { opened: [made('createMainWindow'), made('registerHotkeys')], notices: made('notify'), early, exits };
  };
  same(await start(''), { opened: [1, 1], notices: 0, early: 0, exits: [] }, 'início sem atualização para instalar: o app abre');
  for (const install of ['started', 'running']) same(await start(install), { opened: [0, 0], notices: 1, early: 0, exits: [0] }, `início com a atualização entrando (${install}): o app avisa e sai sem abrir`);
}

// ---------- The interface scale: the router's own address opens with the zoom Chromium kept from an earlier run ----------
{
  const main = page(shared.mainWin);
  const before = shared.config.ui;
  const zoomAfter = (appScale, isMainFrame) => {
    shared.config.ui = { ...before, appScale };
    main.setZoomFactor(1);
    main.emit('did-navigate-in-page', {}, 'file:///browser/#/campanha', isMainFrame);
    return main.getZoomFactor();
  };
  same([zoomAfter(1.5, true), zoomAfter(1.3, true), zoomAfter(1.5, false)], [1.5, 1.3, 1], 'escala da interface: a escolhida vale ao abrir o app');
  shared.config.ui = before;
  main.setZoomFactor(1);
}

// ---------- The opening screen covers the middle of the app: a click ends it, and without one it plays to the end ----------
{
  const file = require.resolve('../main/src/windowing/splash-window.cjs');
  // `app`: the window whose page loads behind it, `loadsIn`: how long that takes.
  const open = async (loadsIn) => {
    delete require.cache[file];
    const splash = requireMain('windowing/splash-window.cjs', { electron: desk.electron, stubs: { 'windowing/splash-page.cjs': { splashHtml: () => '' } } });
    splash.showSplash();
    const win = desk.electron.BrowserWindow.getAllWindows().at(-1);
    page(win).executeJavaScript = async (code) => void (win.fading ||= code.includes("'out'"));
    const app = new desk.electron.BrowserWindow({ show: false });
    splash.endOnClick(page(app));
    setTimeout(() => splash.finishSplash(), loadsIn);
    return { win, app, end: () => app.destroy() };
  };
  const input = (win, type) => page(win).emit('input-event', {}, { type });
  const seen = (win) => (win.isDestroyed() ? 'gone' : win.fading ? 'leaving' : 'there');
  const after = async (win, ms) => (await desk.wait(ms), seen(win));

  let s = await open(200);
  same([await after(s.win, 3100), await after(s.win, 300)], ['leaving', 'gone'], 'abertura sem clique: a animação toca até o fim');
  same(page(s.app).listenerCount('input-event'), 0, 'abertura: depois dela o app não ouve mais cada movimento do mouse');
  s.end();
  for (const [name, target] of [['nela', 'win'], ['no app', 'app']]) {
    s = await open(200);
    await desk.wait(1000);
    input(s[target], 'mouseMove');
    same(await after(s.win, 40), 'there', `abertura: passar o mouse ${name} não encerra`);
    input(s[target], 'mouseDown');
    ok(!s.win.clickThrough, `abertura: o segundo de um clique duplo ${name} não aperta o que ainda está coberto`);
    same([seen(s.win), await after(s.win, 360)], ['leaving', 'gone'], `abertura: o clique ${name} encerra na hora`);
    s.end();
  }
  s = await open(3000);
  await desk.wait(500);
  input(s.win, 'mouseDown');
  same([await after(s.win, 2000), await after(s.win, 520), await after(s.win, 360)], ['there', 'leaving', 'gone'], 'abertura: clique com o app ainda carregando, ela fica até ele estar pronto');
  s.end();
  ok(calls.some(([, fn, [wc]]) => fn === 'endOnClick' && wc === page(shared.mainWin)), 'abertura: o clique na janela principal conta');
}

// ---------- What the app's pages may ask for ----------
{
  const granted = (win, permission) => {
    let answer = null;
    asked.request(page(win), permission, (yes) => (answer = yes));
    return [answer, asked.check(page(win), permission)];
  };
  const all = (win) => ['clipboard-sanitized-write', 'clipboard-read', 'media', 'geolocation', 'notifications'].map((p) => granted(win, p));
  const [yes, no] = [[true, true], [false, false]];
  same(all(shared.mainWin), [yes, yes, no, no, no], 'permissões da janela principal: copiar e colar, sem câmera, microfone nem localização');
  same(all(shared.hudWin), [yes, no, no, no, no], 'permissões do HUD: só copiar');
  sitePage = page(shared.hudWin);
  same(all(shared.hudWin), [no, no, no, no, no], 'permissões do site do trade: nenhuma');
  sitePage = null;
  same(asked.check(null, 'clipboard-read'), false, 'permissões: um pedido sem página é recusado');
}

// ---------- What a site opened by the app gets by itself ----------
{
  const site = { on: (ev, fn) => (site[ev] = fn), setPermissionCheckHandler: (fn) => (site.check = fn) };
  const event = () => ({ stopped: false, preventDefault() { this.stopped = true; } });
  desk.electron.app.emit('session-created', site);
  same(['local-fonts', 'window-management', 'media', 'clipboard-read'].map((p) => site.check?.(null, p)), [false, false, false, false], 'site aberto pelo app: nenhuma permissão, nem para ler as fontes do computador');
  const download = event();
  site['will-download']?.(download);
  same(download.stopped, true, 'site aberto pelo app: não começa um download');
  const cert = event();
  const sent = [];
  desk.electron.app.emit('select-client-certificate', cert, null, 'site.example:443', [{ subjectName: 'FULANO:00000000000' }], (...args) => sent.push(args));
  same([cert.stopped, sent], [true, [[]]], 'certificado digital do jogador: nunca vai sozinho para um site');
}

// ---------- New resolution or monitor: the HUD and the alarm come back inside, and return with the old screen ----------
{
  const hud = () => shared.hudWin.getBounds();
  const alarm = () => shared.widgetWins.alarm.getBounds();
  const drag = ['hud:drag-start', 'hud:drag-end'];
  desk.say(shared.mainWin, 'widgets:state', { alarmOverlay: true, alarms: [{ id: 'a', state: 'running' }], notes: [] });
  await desk.wait(300);
  const alarmHome = alarm();
  ok(shared.widgetWins.alarm.isVisible() && isInside(alarmHome, BIG) && alarmHome.x > SMALL.width, 'alarme: abre no canto direito da tela grande');

  desk.say(shared.hudWin, 'hud:rects', [{ x: 10, y: 300, w: 30, h: 20 }]);
  const start = hud();
  await desk.drag(shared.hudWin, { x: -100, y: 500 }, drag);
  const home = hud();
  same([home.x - start.x, home.y - start.y], [-100, 500], 'HUD: fica onde o jogador soltou');
  desk.changeResolution([SMALL]);
  await desk.wait(1000);
  ok(isInside(hud(), SMALL), 'resolução menor: o HUD volta para dentro da tela');
  ok(isInside(alarm(), SMALL), 'resolução menor: o alarme volta para dentro da tela');
  ok(hud().height < home.height && page(shared.hudWin).getZoomFactor() < 1, 'resolução menor: o HUD diminui junto com a tela');
  desk.changeResolution([BIG]);
  await desk.wait(1000);
  same(hud(), home, 'resolução de volta: o HUD volta para onde o jogador deixou');
  same(alarm(), alarmHome, 'resolução de volta: o alarme volta para onde estava');

  desk.plugMonitor([BIG, SIDE]);
  await desk.wait(1000);
  same(hud(), home, 'monitor ligado: o HUD não sai do lugar');
  await desk.drag(shared.hudWin, { x: 1200, y: -500 }, drag);
  const away = hud();
  ok(isInside(away, SIDE), 'segundo monitor: o HUD pode ficar nele');
  desk.unplugMonitor([BIG]);
  await desk.wait(1000);
  ok(isInside(hud(), BIG), 'segundo monitor desligado: o HUD volta para o monitor que ficou');
  desk.plugMonitor([BIG, SIDE]);
  await desk.wait(1000);
  same(hud(), away, 'segundo monitor ligado de novo: o HUD volta para ele');

  // The window fits the longest step: with a short one its empty top may be off the screen, and a long one moves it down.
  await desk.drag(shared.hudWin, { x: 0, y: -200 - away.y }, drag);
  desk.say(shared.hudWin, 'hud:rects', [{ x: 10, y: 40, w: 30, h: 20 }]);
  desk.changeResolution([SMALL]);
  await desk.wait(1000);
  ok(hud().y + 40 * page(shared.hudWin).getZoomFactor() >= 0, 'resolução menor com o HUD no alto e uma etapa longa: os botões continuam na tela');
}

// ---------- Alarm and note never moved: the default corner of the new screen ----------
{
  const show = async (list) => {
    desk.say(shared.mainWin, 'widgets:state', { alarmOverlay: true, alarms: list, notes: list });
    await desk.wait(1000);
  };
  const running = [{ id: 'a', state: 'running' }];
  const places = () => ['alarm', 'note'].map((kind) => shared.widgetWins[kind].getBounds());
  const screen = async (next) => {
    desk.changeResolution([next]);
    await desk.wait(1000);
    return places();
  };
  // Opened again on each screen: that is the default corner there.
  const corners = [];
  await show(running);
  for (const next of [BIG, SMALL]) {
    await screen(next);
    await show([]);
    await show(running);
    corners.push(places());
  }
  same([await screen(BIG), await screen(SMALL)], corners, 'alarme e nota que o jogador não moveu: ao mudar a tela, vão para o canto da nova');

  const drag = async (kind, by) => {
    const win = shared.widgetWins[kind];
    desk.cursor = { x: win.getBounds().x + 10, y: win.getBounds().y + 10 };
    desk.say(win, 'widget:drag-start', kind);
    desk.cursor = { x: desk.cursor.x + by.x, y: desk.cursor.y + by.y };
    await desk.wait(40);
    desk.say(win, 'widget:drag-end', kind);
  };
  const { alarm } = shared.widgetWins;
  await drag('alarm', { x: -300, y: 200 });
  const home = alarm.getBounds();
  await screen(BIG);
  await screen(SMALL);
  same([home.x, home.y, alarm.getBounds()], [corners[1][0].x - 300, corners[1][0].y + 200, home], 'alarme que o jogador moveu: fica onde ele deixou');

  // The app opened again: what it knows comes from the disk.
  await drag('note', { x: 1200, y: 100 });
  const sides = () => ['alarm', 'note'].map((kind) => page(shared.widgetWins[kind]).heardOn('widgets:state').at(-1).right);
  const left = [places(), sides()];
  await show([]);
  require('../main/src/windowing/widgets.cjs').loadWidgetPositions(userData);
  await show(running);
  desk.say(shared.widgetWins.alarm, 'widgets:ready');
  desk.say(shared.widgetWins.note, 'widgets:ready');
  same([places(), sides()], left, 'alarme e nota: ao abrir o app de novo, estão onde o jogador deixou, abrindo para o mesmo lado');
  same(left[1], [true, true], 'nota levada para a direita da tela: abre para a esquerda');
}

// ---------- The mouse over the HUD: looked at 5x more often only close to what is drawn ----------
{
  const hud = shared.hudWin;
  const z = page(hud).getZoomFactor();
  const { getCursorScreenPoint } = desk.electron.screen;
  let looks = 0;
  desk.electron.screen.getCursorScreenPoint = () => (looks++, getCursorScreenPoint());
  // Looks per second with the mouse `above` px over the highest button.
  const looksAt = async (above) => {
    const b = hud.getBounds();
    desk.cursor = { x: b.x + 20, y: Math.round(b.y + 300 * z - above) };
    await desk.wait(200, 5);
    looks = 0;
    await desk.wait(1000, 5);
    return looks;
  };
  shared.hudWin.showInactive();
  desk.say(hud, 'hud:rects', [{ x: 10, y: 300, w: 30, h: 20 }]);
  ok(300 * z > 260, 'HUD: a etapa curta deixa a parte de cima da janela vazia');
  ok((await looksAt(250)) <= 21, 'mouse sobre a parte vazia da janela do HUD, longe do painel: olhado 20 vezes por segundo');
  ok((await looksAt(190)) >= 95, 'mouse a menos de 200 px do painel do HUD: olhado 100 vezes por segundo');
  same(hud.clickThrough, true, 'mouse perto do botão do HUD, mas não nele: o clique vai para o jogo');
  await looksAt(10);
  same(hud.clickThrough, false, 'mouse no botão do HUD: o clique é do botão');
  // A flick from the middle of the screen, at eight moments between two looks from far away.
  const lost = [];
  for (let i = 0; i < 8; i++) {
    await looksAt(400);
    await desk.wait(5 + i * 5, 5);
    const b = hud.getBounds();
    desk.cursor = { x: b.x + 20, y: Math.round(b.y + 300 * z - 150) };
    await desk.wait(50, 5);
    desk.cursor = { x: b.x + 20, y: Math.round(b.y + 310 * z) };
    await desk.wait(10, 5);
    lost.push(hud.clickThrough);
  }
  same(lost.filter(Boolean).length, 0, 'mouse vindo rápido do meio da tela: o botão do HUD já aceita o clique ao chegar nele');
  // A long step fills the window: its top is then what counts.
  desk.say(hud, 'hud:rects', [{ x: 10, y: 20, w: 30, h: 20 }]);
  ok((await looksAt(250)) >= 95, 'etapa longa, com o painel na janela toda: olhado 100 vezes por segundo no mesmo lugar');
  desk.say(hud, 'hud:rects', [{ x: 10, y: 40, w: 30, h: 20 }]);
  desk.cursor = { x: 0, y: 0 };
  await desk.wait(200);
  desk.electron.screen.getCursorScreenPoint = getCursorScreenPoint;
}

// ---------- Overlay size in the settings ----------
{
  const alarm = shared.widgetWins.alarm;
  const size = () => [alarm.getBounds().width, page(alarm).getZoomFactor()];
  const [width, zoom] = size();
  await desk.ask(shared.mainWin, 'config:set', { ...shared.config, hud: { ...shared.config.hud, sizes: { alarm: 1.5 } } });
  const [newWidth, newZoom] = size();
  ok(Math.abs(newWidth - width * 1.5) <= 2, 'tamanho do alarme nas configurações: a janela aberta cresce na hora');
  ok(Math.abs(newZoom - zoom * 1.5) < 0.01, 'tamanho do alarme nas configurações: o texto cresce junto');
}

// ---------- A HUD the player never moved ----------
{
  const hud = () => shared.hudWin.getBounds();
  // Distance to the bottom center of the screen; an odd width leaves half a pixel.
  const off = (screen) => [Math.trunc(hud().x + hud().width / 2 - screen.width / 2), hud().y + hud().height - screen.height];
  const screen = async (next) => {
    desk.changeResolution([next]);
    await desk.wait(1000);
    return off(next);
  };
  // The page still has the place the HUD had when the app opened.
  const resize = (hudSize, layout = 'panel') => desk.ask(shared.mainWin, 'config:set', { ...shared.config, hud: { ...config.hud, layout, sizes: { hud: hudSize } } });
  await screen(BIG);
  desk.say(shared.mainWin, 'hud:reset-position');
  same(off(BIG), [0, 0], 'HUD, Restaurar: volta para o meio, embaixo');
  same(await screen(SMALL), [0, 0], 'HUD, Restaurar: continua no meio, embaixo, em outra resolução');
  const width = hud().width;
  await resize(1.4);
  ok(hud().width > width * 1.3, 'HUD: cresce com o tamanho dos overlays');
  same(off(SMALL), [0, 0], 'HUD que o jogador não moveu: cresce para os dois lados');
  same(await screen(BIG), [0, 0], 'HUD que o jogador não moveu: depois de mudar o tamanho, continua no meio em outra resolução');
  await resize(1, 'bar');
  same([off(BIG), await screen(SMALL)], [[0, 0], [0, 0]], 'HUD que o jogador não moveu: trocar para barra também deixa no meio, em qualquer resolução');
  await resize(1);
  // A smaller monitor right below: the empty top of the window must not make the HUD count as being there.
  desk.changeResolution([BIG, rect(0, BIG.height, 1536, 864)]);
  await desk.wait(1000);
  desk.say(shared.hudWin, 'hud:rects', [{ x: 10, y: 307, w: 100, h: 100 }]);
  await resize(1, 'bar');
  desk.say(shared.hudWin, 'hud:rects', [{ x: 10, y: 170, w: 88, h: 88 }]);
  same(off(BIG), [0, 0], 'HUD que o jogador não moveu: trocar para barra deixa no meio também com um monitor menor embaixo');
  await resize(1);
  await screen(SMALL);
  desk.say(shared.hudWin, 'hud:rects', [{ x: 10, y: 40, w: 30, h: 20 }]);
  await desk.drag(shared.hudWin, { x: 2, y: 1 }, ['hud:drag-start', 'hud:drag-end']);
  same([off(SMALL), await screen(BIG), await screen(SMALL)], [[0, 0], [0, 0], [0, 0]], 'HUD: um clique nele, com a mão tremendo um pouco, não conta como mover');

  await desk.drag(shared.hudWin, { x: 200, y: -300 }, ['hud:drag-start', 'hud:drag-end']);
  const { x, y, height } = hud();
  await resize(1.2);
  same([hud().x, hud().y + hud().height], [x, y + height], 'HUD que o jogador moveu: muda de tamanho sem sair do lugar');
  await resize(1);
  same([hud().x, hud().y], [x, y], 'HUD que o jogador moveu: de volta ao tamanho, no mesmo lugar');
}

// ---------- Never moved, with the game on the second monitor: they open there ----------
{
  const inside = (win, area) => isInside(win.getBounds(), area);
  desk.plugMonitor([BIG, SIDE]);
  await desk.wait(1000);
  const running = [{ id: 'a', state: 'running' }];
  const show = async (list) => {
    desk.say(shared.mainWin, 'widgets:state', { alarmOverlay: true, alarms: list, notes: list });
    await desk.wait(1000);
  };
  for (const kind of ['alarm', 'note']) desk.say(shared.mainWin, 'widget:reset-position', kind);
  desk.say(shared.mainWin, 'hud:reset-position');
  await show(running);
  const { alarm, note } = shared.widgetWins;
  same([alarm, note, shared.hudWin].map((w) => inside(w, BIG)), [true, true, true], 'sem o jogo aberto: alarme, nota e HUD no monitor principal');
  desk.gameWindow = { ...SIDE };
  await show([]);
  await show(running);
  same([shared.widgetWins.alarm, shared.widgetWins.note].map((w) => inside(w, SIDE)), [true, true], 'jogo no segundo monitor: alarme e nota abrem nele');
  desk.say(shared.mainWin, 'hud:reset-position');
  ok(inside(shared.hudWin, SIDE), 'jogo no segundo monitor: o Restaurar do HUD leva para ele');
  desk.gameWindow = null;
}

// ---------- Crashed page ----------
for (const [name, win] of [['janela principal', shared.mainWin], ['HUD', shared.hudWin], ['cápsula do alarme', shared.widgetWins.alarm]]) {
  const url = page(win).getURL();
  const zoom = page(win).getZoomFactor();
  page(win).crash();
  await desk.wait(300);
  same([win.isDestroyed(), page(win).state, page(win).getURL(), page(win).getZoomFactor()], [false, 'ready', url, zoom], `${name} travada: volta sozinha, na mesma tela`);
}

// Made again at the next use: with its ready mark kept, it opened empty until the app closed.
{
  const { toggleTree } = require('../main/src/windowing/tree-window.cjs');
  const { openMacroMenu, isMacroOpen } = require('../main/src/windowing/macro-menu.cjs');
  const { openRegexMenu, isRegexOpen } = require('../main/src/windowing/regex-menu.cjs');
  const works = (win) => [!win.isDestroyed() && win.isVisible(), page(win)?.state];
  toggleTree();
  await desk.wait(300);
  const tree = shared.treeWin;
  same(works(tree), [true, 'ready'], 'árvore: abre');
  page(tree).crash();
  await desk.wait(300);
  ok(tree.isDestroyed() && shared.treeWin === null, 'árvore travada: a janela vazia sai da tela');
  toggleTree();
  await desk.wait(300);
  same(works(shared.treeWin), [true, 'ready'], 'árvore travada: a tecla abre uma nova, que funciona');

  shared.config.macros = { items: [{ name: 'Refúgio', command: '/hideout' }] };
  shared.config.regex = { quick: {}, saved: [{ id: 'a', name: 'Mapas', variants: ['x'] }] };
  for (const [name, win, open, isOpen] of [['macros', 'macroWin', openMacroMenu, isMacroOpen], ['regex', 'regexWin', openRegexMenu, isRegexOpen]]) {
    void open();
    await desk.wait(300);
    same([works(shared[win]), keys.has('1')], [[true, 'ready'], true], `${name}: o menu aberto usa as teclas de número`);
    page(shared[win]).crash();
    await desk.wait(300);
    same([isOpen(), [...keys.keys()].filter((k) => /^\d$/.test(k))], [false, []], `menu de ${name} travado: as teclas de número voltam para o jogo`);
  }
}

// ---------- Macro menu with "{last}": it shows who gets the command ----------
{
  const { openMacroMenu, isMacroOpen } = require('../main/src/windowing/macro-menu.cjs');
  // The menu loads this one only when it opens, after the stubs above.
  const { fillLastWhisper } = require('../main/src/trade/whisper-parse.cjs');
  let lastWhisper = '';
  const id = require.resolve('../main/src/trade/trade-requests-ipc.cjs');
  require.cache[id] = { id, filename: id, loaded: true, exports: { withLastWhisper: (command) => fillLastWhisper(command, lastWhisper) } };
  shared.config.macros = { items: [{ label: 'Sair', command: '/exit' }, { label: 'Convidar', command: '/invite {last}' }] };
  const sent = () => calls.filter(([file, fn]) => file === 'shortcuts/chat.cjs' && fn === 'sendChatCommand').map(([, , [line]]) => line);
  const open = async () => {
    void openMacroMenu();
    await desk.wait(300);
    return page(shared.macroWin).heardOn('macros:show').at(-1);
  };
  const press = async (key) => (keys.get(key)(), await desk.wait(50));
  same(await open(), [{ label: 'Sair', command: '/exit' }, { label: 'Convidar', command: '/invite {last}', who: null }], 'menu de macros sem sussurro: a linha diz que não há ninguém');
  await press('2');
  same([sent(), isMacroOpen()], [[], true], 'menu de macros sem sussurro: a tecla não envia nada e o menu continua aberto');
  await press('1');
  same([sent(), isMacroOpen()], [['/exit'], false], 'menu de macros: as outras linhas funcionam');
  lastWhisper = 'Comprador';
  same((await open())[1], { label: 'Convidar', command: '/invite Comprador', who: 'Comprador' }, 'menu de macros: mostra o nome de quem sussurrou por último');
  lastWhisper = 'Amigo';
  await press('2');
  same(sent().at(-1), '/invite Comprador', 'menu de macros: outro sussurro com o menu aberto não troca quem recebe o comando');
}

// The cards the focus poll shows by itself: a page that always crashes must not open a new window every second.
{
  const { syncRequestsCard, updateRequestsCard } = require('../main/src/windowing/requests-window.cjs');
  const { syncCastlesCard, updateCastlesCard } = require('../main/src/windowing/castles-window.cjs');
  shared.config.castles = { card: true };
  updateRequestsCard({ requests: [{ id: 'a' }], sound: false });
  updateCastlesCard({ status: 'ok' });
  for (const [name, win, sync] of [['pedidos de compra', 'treqWin', syncRequestsCard], ['castelos', 'castlesWin', syncCastlesCard]]) {
    await desk.wait(300);
    ok(shared[win]?.isVisible(), `card de ${name}: abre`);
    let opened = 0;
    for (let second = 0; second < 29; second++) {
      if (page(shared[win])?.state === 'ready') {
        opened++;
        page(shared[win]).crash();
      }
      await desk.wait(1000, 100);
      sync(true);
    }
    same([opened, !!shared[win]], [1, false], `card de ${name} que trava sempre: espera antes de tentar de novo`);
    await desk.wait(2000);
    sync(true);
    await desk.wait(300);
    ok(shared[win]?.isVisible(), `card de ${name} travado: volta depois da espera`);
  }
}

// ---------- The main window opens where the player left it ----------
{
  const main = require('../main/src/windowing/main-window.cjs');
  const saved = () => JSON.parse(fs.readFileSync(path.join(userData, 'main-window.json'), 'utf8'));
  const monitors = desk.electron.screen.getAllDisplays().map((d) => d.bounds);
  const before = shared.mainWin;
  desk.electron.app.quit = () => {};
  // What the next start of the app would open. `front`: who has the keyboard.
  const reopen = async (front) => {
    if (shared.mainWin !== before) shared.mainWin.destroy();
    desk.front = front;
    main.createMainWindow();
    await desk.wait(100);
    return shared.mainWin;
  };
  const LEFT = rect(BIG.width + 100, 40, 1500, 900);
  desk.plugMonitor([BIG, SIDE]);
  before.setBounds(LEFT);
  before.emit('resize');
  await desk.wait(600);
  same(saved(), { bounds: LEFT, maximized: false }, 'janela principal: o lugar e o tamanho ficam gravados');
  let win = await reopen('taskbar');
  same([win.getBounds(), win.isMaximized()], [LEFT, false], 'janela principal: abre onde estava, no segundo monitor');
  win.maximize();
  main.hideMain();
  same(saved(), { bounds: LEFT, maximized: true }, 'janela principal: esconder grava que estava maximizada, com o tamanho de antes');
  ok((await reopen('taskbar')).isMaximized(), 'janela principal: abre maximizada de novo');
  win = await reopen('game');
  same([win.isVisible(), win.isMaximized(), desk.front], [true, false, 'game'], 'janela principal: com o jogo na frente, abre atrás dele sem maximizar');
  win.emit('move');
  await desk.wait(600);
  same(saved().maximized, true, 'janela principal: enquanto espera, continua gravada como maximizada');
  main.showMain();
  ok(win.isMaximized(), 'janela principal: maximiza quando o jogador abre');
  desk.unplugMonitor([BIG]);
  win = await reopen('taskbar');
  same([win.at.width, win.at.height, isInside(win.getBounds(), BIG)], [1320, 820, true], 'janela principal: sem o segundo monitor, abre do tamanho normal na tela principal');
  desk.changeResolution([SMALL]);
  fs.writeFileSync(path.join(userData, 'main-window.json'), JSON.stringify({ bounds: rect(60, 30, 2300, 1300), maximized: false }));
  win = await reopen('taskbar');
  same(win.getBounds(), rect(0, 0, 1920, SMALL.height - 40), 'janela principal: resolução menor, encolhe para caber');
  desk.changeResolution(monitors);
  win.destroy();
  shared.mainWin = before;
}

// ---------- A helper process that dies ----------
{
  const gone = (details) => {
    const before = logged().length;
    desk.electron.app.emit('child-process-gone', {}, details);
    return logged().slice(before);
  };
  same(gone({ type: 'GPU', reason: 'crashed', exitCode: 133 }), ['processo do app caiu {"tipo":"GPU","nome":"","motivo":"crashed","codigo":133}'], 'log: a queda do processo de vídeo fica registrada');
  same(gone({ type: 'Utility', name: 'pob', reason: 'killed', exitCode: 15 }), [], 'log: um processo que o próprio app fechou não vira erro');
}

// ---------- Saves while playing and when the app closes ----------
{
  const onDisk = (name) => {
    const file = path.join(userData, name + '.json');
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  };
  const save = (data) => desk.ask(shared.mainWin, 'state:set', data);
  const first = save({ step: 1 });
  same(onDisk('state'), null, 'progresso durante o jogo: a gravação não segura o app');
  same([await desk.until(first), onDisk('state')], [true, { step: 1 }], 'progresso durante o jogo: fica gravado');
  same([await save(null), onDisk('state')], [false, { step: 1 }], 'progresso vazio: recusado, fica o que estava');

  desk.say(shared.treeWin, 'tree:view', { opacity: 0.5, scale: 1.5 });
  await desk.wait(100);
  const pending = save({ step: 2 });
  desk.electron.app.emit('before-quit');
  ok(pageSaves > 0, 'notas e alarmes: a página grava no disco de tempos em tempos, sem esperar o app fechar');
  // From here on nothing is awaited: Electron does not wait for promises when it closes.
  same(onDisk('state'), { step: 2 }, 'fechar o app: o progresso que ainda ia para o disco é gravado antes');
  same([onDisk('config')?.tree?.opacity, onDisk('config')?.tree?.scale], [0.5, 1.5], 'fechar o app logo depois de mexer na árvore: o ajuste fica gravado');
  void save({ step: 3 });
  same(onDisk('state'), { step: 3 }, 'fechar o app: a última gravação da tela, já com o app fechando, entra na hora');
  await desk.until(pending);
  same(onDisk('state'), { step: 3 }, 'fechar o app: uma gravação antiga no meio do caminho não volta por cima');
  same(updates.quit, 0, 'atualização pronta: não entra com o app aberto');
  desk.electron.app.emit('will-quit');
  same(updates.quit, 1, 'fechar o app: a atualização pronta é instalada, uma vez');
  same(logged().at(-1), 'fim', 'fechar o app: o log registra o fim');

  const { app } = desk.electron;
  let quits = 0;
  app.quit = () => void quits++;
  // True: the app stays open for now.
  const close = () => {
    let held = false;
    app.emit('before-quit', { preventDefault: () => (held = true) });
    return held;
  };
  same(close(), false, 'fechar o app sem nada para devolver à área de transferência: fecha na hora');
  giveBack = new Promise((r) => setTimeout(r, 100));
  const held = close();
  await desk.wait(80);
  const early = quits;
  await desk.wait(40);
  same([held, early, quits], [true, 0, 1], 'fechar o app logo depois de uma macro: espera o que o jogador tinha copiado voltar e fecha sozinho');
  giveBack = new Promise(() => {});
  same(close(), false, 'fechar o app: a área de transferência só segura a saída uma vez');
}

done();
