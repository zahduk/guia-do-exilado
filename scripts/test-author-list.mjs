// Usage: npm run test:author-list
// Zahduk's filters inside the app: the list read from his page, the site's windows and the filter the player follows there. The site is fake.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import { ROOT, collector, installTsHarness, provide, requireMain } from './fixtures/test-harness.mjs';

const { same, done } = collector('filtros do autor no app');
const require = createRequire(import.meta.url);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-autor-'));
process.on('exit', () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const online = path.join(root, 'My Games', 'Path of Exile 2', 'OnlineFilters');
fs.mkdirSync(online, { recursive: true });
const HOST = 'https://www.pathofexile.com';
const PROFILE = `${HOST}/account/view-profile/Zahduk-0615/item-filters`;

// ---------- The site ----------
// `filters`: names on the profile page. `signedIn`: the old site, where the filters live, has a sign-in of its own.
const site = { online: true, slow: false, signedIn: true, trade: true, filters: ['Z - Bow Campanha', 'Z - Early Endgame'], asked: [] };
const card = (name, i) => `<div class="item-filter"><h3><a href="/item-filter/Filtro${i}">${name}</a></h3><div class="corner-ribbon">Public</div>
<div class="item-filter-platform">Platform: PoE 2</div><div class="item-filter-custom-version">Version : 1.${i}</div></div>`;
const profilePage = () => `<html><body><div class="item-filters-list-view">${site.filters.map(card).join('')}</div></body></html>`;
// What a browser gets for an address: the page, or where the site sends it.
const visit = (url) => (url === PROFILE ? (site.signedIn ? { html: profilePage() } : { to: `${HOST}/login` }) : { html: '<html><body>outra página</body></html>' });
const siteSession = {
  webRequest: { onHeadersReceived() {} },
  setPermissionRequestHandler() {},
  cookies: { on() {}, get: async () => (site.trade ? [{ name: 'POESESSID', domain: '.pathofexile2.com', value: 'x' }] : []), set: async () => {}, flushStore: async () => {} },
  fetch: async (url) => {
    if (!site.online) throw new Error('net::ERR_INTERNET_DISCONNECTED');
    if (url.includes('/api/')) return new Response('{}', { status: site.trade ? 200 : 401 });
    site.asked.push(url);
    const { html, to } = visit(url);
    // Electron 45 never gives back a redirect that is not followed: it fails with this.
    if (to) throw new Error('Redirect was cancelled');
    return new Response(html);
  },
};

// ---------- The app's windows ----------
const windows = [];
class BrowserWindow extends EventEmitter {
  constructor({ title }) {
    super();
    Object.assign(this, { title, url: '', html: '', gone: false, focused: 0 });
    this.webContents = Object.assign(new EventEmitter(), {
      setWindowOpenHandler: (fn) => (this.popup = fn),
      getURL: () => this.url,
      isLoading: () => false,
      // Electron waits for the page to load, and never answers when the window closes before that.
      executeJavaScript: async (code) => (this.html || (await new Promise(() => {})), new Function('document', `return ${code}`)({ querySelector: (s) => (this.html.includes(s.slice(1)) ? {} : null), documentElement: { outerHTML: this.html } })),
    });
    windows.push(this);
  }
  removeMenu() {}
  setTitle(text) {
    this.title = text;
  }
  show() {}
  focus() {
    this.focused++;
  }
  isDestroyed() {
    return this.gone;
  }
  close() {
    this.gone = true;
    this.emit('closed');
  }
  async loadURL(url) {
    if (!site.online) {
      this.webContents.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', url, true);
      throw new Error('ERR_INTERNET_DISCONNECTED');
    }
    const { html = '<form action="/login">', to = url } = visit(url);
    Object.assign(this, { url: to, html: site.slow ? '' : html });
    this.webContents.emit('did-navigate', {}, to);
  }
  // The page asks to go somewhere: true when the window lets it.
  goes(url, event = 'will-navigate') {
    let stopped = false;
    this.webContents.emit(event, { preventDefault: () => (stopped = true) }, url);
    if (!stopped) void this.loadURL(url);
    return !stopped;
  }
}

mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 11, 24, 12) });
const pass = async (ms) => {
  for (let t = 0; t < ms; t += 500) {
    mock.timers.tick(500);
    await new Promise((r) => setImmediate(r));
  }
};
let handlers = {};
function openApp(lang = 'pt-BR') {
  for (const file of Object.keys(require.cache)) if (file.startsWith(path.join(ROOT, 'main', 'src'))) delete require.cache[file];
  handlers = {};
  const electron = { app: { getPath: () => root }, ipcMain: { handle: (channel, fn) => (handlers[channel] = fn) }, session: { fromPartition: () => siteSession }, BrowserWindow };
  const file = require.resolve('electron');
  require.cache[file] = { id: file, filename: file, loaded: true, exports: electron };
  const inLootfilter = ['author-filters', 'author-window', 'filter-paths', 'filter-store', 'filter-intents', 'filter-parser'];
  const real = ['app/shared.cjs', 'app/lang.cjs', 'host-files/store.cjs', 'trade/trade-auth.cjs', 'trade/trade-site.cjs', 'windowing/site-title.cjs', ...inLootfilter.map((f) => `lootfilter/${f}.cjs`)];
  requireMain('lootfilter/lootfilter-ipc.cjs', { electron, real }).registerLootfilterIpc();
  require('../main/src/app/lang.cjs').setLang(lang);
}
const ask = (channel, ...args) => handlers[`lootfilter:author-${channel}`]({}, ...args);
const settle = () => pass(500);
// The site window gives up on its own after some minutes: a broken one never holds the test.
const ended = async (answer) => (await pass(4 * 60_000), brief(await answer)[1]);
const brief = (s) => [s.filters.map((f) => f.name), s.problem];
const LIST = ['Z - Bow Campanha', 'Z - Early Endgame'];

// ---------- The list ----------
openApp();
site.trade = false;
same([brief(await ask('list', 'auto')), site.asked.length], [[[], null], 0], 'sem conta do trade: a lista não é pedida ao site sozinha');
site.signedIn = false;
same([brief(await ask('list', 'force')), site.asked.splice(0).length], [[[], 'login'], 1], 'sem conta do trade: Atualizar pede ao site e a aba manda entrar no trade');
site.signedIn = true;
site.trade = true;
await pass(5 * 60_000);
same([brief(await ask('list', 'auto')), site.asked.splice(0)], [[LIST, null], [PROFILE]], 'com a conta: a lista vem da página do Zahduk');
await pass(5 * 60_000);
await ask('list', 'auto');
same(site.asked.length, 0, 'abrir a aba de novo minutos depois não pede outra vez ao site');
openApp();
same([brief(await ask('list', 'cache')), site.asked.length], [[LIST, null], 0], 'abrir o app de novo: a última lista aparece na hora, sem o site');
await pass(31 * 60_000);
site.online = false;
same(brief(await ask('list', 'auto')), [LIST, 'network'], 'sem internet: avisa e mostra a última lista');
site.online = true;
same([brief(await ask('list', 'auto')), site.asked.length], [[LIST, 'network'], 0], 'abrir a aba de novo logo depois: não insiste com o site');
await pass(3 * 60_000);
same([brief(await ask('list', 'auto')), site.asked.splice(0).length], [[LIST, null], 1], 'minutos depois: tenta de novo sozinho e o aviso some');
site.filters = [];
same(brief(await ask('list', 'force')), [LIST, 'shape'], 'página do site mudou: avisa e mostra a última lista');
site.filters = [...LIST, 'Z - Uber Endgame'];
same(brief(await ask('list', 'force')), [[...LIST, 'Z - Uber Endgame'], null], 'Atualizar traz o filtro novo e o aviso some');

// ---------- The filter site has its own sign-in ----------
{
  site.signedIn = false;
  same((await ask('list', 'force')).problem, 'blocked', 'site dos filtros pede outro login: a aba oferece a janela do site, em vez de uma lista vazia');
  const checking = ask('check');
  await settle();
  const win = windows.at(-1);
  same([win.url, win.title], [`${HOST}/login`, `${new URL(HOST).hostname} · Filtros do Zahduk: verificação do site`], 'janela do site: abre no login dele, com o endereço no título');
  same(['https://steamcommunity.com/openid/login', 'https://www.epicgames.com/id/authorize', 'https://login.live.com/oauth20_authorize.srf', 'https://ca.account.sony.com/api/authz/v3/oauth/authorize'].map((u) => win.goes(u, 'will-redirect')), [true, true, true, true], 'janela do site: dá para entrar com Steam, Epic, Xbox ou PlayStation');
  same(['https://golpe.example/', 'http://www.pathofexile.com/', 'file:///C:/Windows/', 'https://pathofexile.com.golpe.example/'].map((u) => win.goes(u)), [false, false, false, false], 'janela do site: não sai para outros endereços');
  same(win.goes('https://golpe.example/', 'will-redirect'), false, 'janela do site: também não sai quando é o site que manda para outro endereço');
  // -3: another page took the place of the one that was loading. The other failure is a picture or an ad inside the page.
  win.webContents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', HOST, true);
  win.webContents.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://anuncio.example/', false);
  same(win.gone, false, 'janela do site: página trocada por outra ou anúncio que não carrega não fecham a janela');
  same(win.popup({ url: HOST }), { action: 'deny' }, 'janela do site: não abre outras janelas');
  // Signed in: the site shows the account page, not the filters.
  site.signedIn = true;
  win.goes(`${HOST}/my-account`);
  await pass(3000);
  same([win.gone, await ended(checking)], [true, null], 'depois de entrar: a janela acha a lista e fecha sozinha');

  const again = ask('check');
  await settle();
  windows.at(-1).close();
  same(await ended(again), null, 'fechar a janela do site no meio: nada muda na lista');
  site.slow = true;
  let answered = false;
  void ask('check').then(() => (answered = true));
  await settle();
  windows.at(-1).close();
  await pass(3000);
  const count = windows.length;
  const retry = ask('check');
  await settle();
  same([answered, windows.length - count], [true, 1], 'fechar a janela antes de a página carregar: a aba volta a responder e a janela abre de novo');
  site.slow = false;
  windows.at(-1).close();
  await ended(retry);
  site.online = false;
  const offline = ask('check');
  await pass(1500);
  same([windows.at(-1).gone, await ended(offline)], [true, 'network'], 'sem internet: a janela do site fecha e avisa, em vez de ficar vazia');
  site.online = true;
}

// ---------- Following a filter ----------
class I18n {}
class LootfilterState {}
let signIn = { ok: true };
installTsHarness({
  virtual: {
    '../background/bridge': { bridge: { lootfilter: { authorOpen: (id) => ask('open', id), authorList: (mode) => ask('list', mode) }, price: { login: async () => signIn } } },
    '../i18n/i18n': { I18n, TPipe: class {} },
    '../ui/busy.directive': { BusyDirective: class {} },
    '../ui/icon.component': { IconComponent: class {} },
    './lootfilter.state': { LootfilterState },
  },
});
globalThis.__harnessModules['@angular/core'].OnInit = null;
provide(I18n, { t: (key) => key });
provide(LootfilterState, { refresh: async () => {} });
const { LootfilterAuthorComponent } = await import('../renderer/src/web/lootfilter/lootfilter-author.component.ts');
{
  const tab = new LootfilterAuthorComponent();
  await tab.refresh();
  const filter = () => tab.filters().find((f) => f.name === 'Z - Early Endgame');
  // Clicks "Follow on the site" and gives the window back.
  const follow = async () => {
    const before = windows.length;
    const following = tab.follow(filter());
    await settle();
    return { win: windows[before], following };
  };
  site.online = false;
  const failed = await follow();
  await failed.following;
  same([failed.win.gone, tab.data().problem, tab.justClosed()], [true, 'network', ''], 'Seguir sem internet: a janela fecha e avisa, sem mandar escolher no jogo um filtro que não foi seguido');
  site.online = true;
  const { win, following } = await follow();
  same([win.url, win.gone], [`${HOST}/item-filter/Filtro1`, false], 'Seguir: abre a página do filtro no site oficial');
  void ask('open', 'Filtro1');
  await settle();
  same([windows.at(-1) === win, win.focused], [true, 1], 'Seguir de novo com a janela aberta: ela vem para a frente');
  win.close();
  await following;
  same([filter().file, tab.justClosed(), tab.data().problem], [null, 'Z - Early Endgame', null], 'fechou a janela: diz para escolher o filtro no jogo');
  fs.writeFileSync(path.join(online, 'abc123'), '#name:Z - Early Endgame\nShow\n');
  await tab.refresh();
  same(filter().file, 'abc123', 'o jogo baixou o filtro: a lista mostra que o jogador já segue');
  const count = windows.length;
  same([await ask('open', 'Outro999'), await ask('open', '../login'), windows.length], [{ error: 'invalid' }, { error: 'invalid' }, count], 'filtro que não está na lista: nenhuma janela abre');
}
{
  await pass(6 * 60_000);
  site.trade = false;
  const tab = new LootfilterAuthorComponent();
  signIn = { ok: false, error: 'A página de login não abriu.' };
  await tab.login();
  same([tab.loginError(), tab.data().loggedIn, tab.reading()], ['A página de login não abriu.', false, false], 'Entrar no trade não abriu: a aba diz o motivo');
  signIn = { ok: true };
  site.trade = true;
  await pass(6 * 60_000);
  await tab.login();
  same([tab.loginError(), tab.data().loggedIn, tab.filters().length], ['', true, 3], 'entrou: o aviso some e a lista aparece');
}
openApp('en');
void ask('open', 'Filtro1');
await settle();
same(windows.at(-1).title, `${new URL(HOST).hostname} · Click Follow to follow this filter, then close this window`, 'app em inglês: a janela explica em inglês');
done();
