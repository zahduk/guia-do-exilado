// Usage: npm run test:trade-login
// The trade site account: signing in, staying signed in, a session the site refuses and signing out, and what the price check shows
// right after. The real trade client against a fake site and a fake browser.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import { ROOT, collector, installTsHarness, provide, requireMain } from './fixtures/test-harness.mjs';

const { same, done } = collector('conta do trade');
const require = createRequire(import.meta.url);
const { SITE } = require('../main/src/trade/trade-site.cjs');
const LOGIN = `${SITE}/login`;

mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 11, 24, 12) });
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};
const pass = async (minutes) => {
  mock.timers.tick(minutes * 60_000);
  await settle();
};

// ---------- The site and the browser ----------
// A hideout invite: it says itself when it ends, 5 minutes after the listing was read.
const invite = (n) => `convite-do-vendedor-${n}.${Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + 300 })).toString('base64url')}.x`;
// `session`: the cookie value it accepts. `check`: what the "is this account signed in" page answers instead of the truth.
// `noSearch`: why it refuses every search. `price`: of the only listing, null once it is sold. Each hideout invite works once; `trips`: what the hideout button sent.
// `sent`: the kind of each search and if the account went with it.
const site = { online: true, session: 'S1', check: null, slow: null, noSearch: '', checks: 0, searches: 0, refused: 0, price: 1, invites: 0, used: new Set(), trips: [], sent: [] };
async function answer(url, cookie, body) {
  if (!site.online) throw new Error('net::ERR_INTERNET_DISCONNECTED');
  const signed = !!cookie && cookie === site.session;
  if (url.endsWith('/ignore')) {
    site.checks++;
    const reply = new Response('{}', { status: site.check ?? (signed ? 200 : 401) });
    await site.slow;
    return reply;
  }
  const isSearch = url.includes('/search/');
  if (isSearch) site.sent.push([JSON.parse(body).query.stats?.[0].type ?? '', !!cookie]);
  if (cookie && !signed) {
    site.refused++;
    return new Response('{"error":{"message":"Unauthorized"}}', { status: 401 });
  }
  if (url.endsWith('/whisper')) {
    const { token } = JSON.parse(body);
    site.trips.push(token);
    if (site.used.has(token)) return new Response('{"error":{"message":"Resource not found"}}', { status: 404 });
    site.used.add(token);
    return new Response('{"success":true}');
  }
  if (isSearch) site.searches++;
  if (isSearch && site.noSearch) return new Response(JSON.stringify({ error: { code: 2, message: site.noSearch } }), { status: 400 });
  if (isSearch && site.broken) return new Response(JSON.stringify({ error: { message: site.broken[1] } }), { status: site.broken[0] });
  // The site only sends the hideout invite to who is signed in.
  const [, id, query] = /\/fetch\/(\w+)\?query=(\w+)/.exec(url) ?? [];
  if (id) site.trips.push(`leu ${id} de ${query}`);
  const listing = { price: { amount: site.price, currency: 'divine' }, ...(signed ? { hideout_token: invite(++site.invites) } : {}) };
  return new Response(JSON.stringify(isSearch ? { id: 'q1', total: 1, result: ['aa'] } : { result: [site.price && { id, item: { name: 'Astramentis' }, listing }] }));
}
// A new folder each run: the app keeps the searches it made, and an old run would use up the limit.
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-trade-login-'));
process.on('exit', () => fs.rmSync(profile, { recursive: true, force: true }));
// The cookies on the disk: they outlive the app, except the ones with no expiry. `sealed`: written with encryption on.
let disk = [];
const inSite = (c, url) => new URL(url).hostname.endsWith(c.domain.replace(/^\./, ''));
class Session {
  cookies = Object.assign(new EventEmitter(), {
    get: async ({ url, name }) => disk.filter((c) => inSite(c, url) && (!name || c.name === name)).map((c) => ({ ...c, session: !c.expirationDate })),
    set: async ({ url, ...c }) => {
      const cookie = { ...c, sealed: true };
      disk = [...disk.filter((o) => o.name !== c.name || o.domain !== c.domain), cookie];
      this.cookies.emit('changed', {}, { ...cookie, session: !c.expirationDate }, 'explicit', false);
    },
    flushStore: async () => {},
  });
  webRequest = { onHeadersReceived() {} };
  setPermissionRequestHandler() {}
  getUserAgent = () => 'x';
  clearCache = async () => {};
  clearStorageData = async () => void (disk = []);
  fetch = async (url, init) => answer(url, (await this.cookies.get({ url, name: 'POESESSID' }))[0]?.value, init?.body);
}
const pc = { windows: [], browser: [] };
class BrowserWindow extends EventEmitter {
  constructor() {
    super();
    Object.assign(this, { url: '', gone: false, focused: 0 });
    this.webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler: (fn) => (this.popup = fn) });
    pc.windows.push(this);
  }
  removeMenu() {}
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
    if (site.online) return this.arrive(url);
    this.webContents.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', url, true);
    throw new Error('ERR_INTERNET_DISCONNECTED');
  }
  arrive(url) {
    this.url = url;
    this.webContents.emit('did-navigate', {}, url);
  }
  // A link on the page; the site decides where it ends.
  click(url) {
    let stopped = false;
    this.webContents.emit('will-navigate', { preventDefault: () => (stopped = true) }, url);
    if (!stopped) this.arrive(url);
  }
}

let handlers;
let listeners;
let live;
let player;
function openApp(lang = 'pt-BR') {
  for (const file of Object.keys(require.cache)) if (file.startsWith(path.join(ROOT, 'main', 'src'))) delete require.cache[file];
  handlers = {};
  listeners = {};
  player = new Session();
  const electron = {
    app: { getPath: () => profile },
    net: {},
    ipcMain: { handle: (channel, fn) => (handlers[channel] = fn), on: (channel, fn) => (listeners[channel] = fn) },
    session: { fromPartition: () => player },
    shell: { openExternal: async (url) => void pc.browser.push(url) },
    BrowserWindow,
  };
  const trade = ['trade-ipc', 'trade', 'trade-upgrade', 'trade-auth', 'trade-site', 'trade-live', 'request-item', 'hideout-token'].map((name) => `trade/${name}.cjs`);
  const real = ['app/shared.cjs', 'app/lang.cjs', 'app/security.cjs', 'host-files/store.cjs', 'trade/rate-gate.cjs', ...trade];
  const stubs = { 'trade/trade-check-window.cjs': { siteSession: () => ({ fetch: (url, init) => answer(url, '', init?.body) }), siteUserAgent: () => 'x' }, 'app/win32.cjs': { foregroundInfo: () => ({ poeFocused: true }) } };
  live = requireMain('trade/trade-live-ipc.cjs', { electron, real, stubs });
  require('../main/src/trade/trade-ipc.cjs').registerTradeIpc();
  live.registerTradeLiveIpc();
  require('../main/src/app/lang.cjs').setLang(lang);
  const { TradeClient } = require('../main/src/trade/trade.cjs');
  require('../main/src/app/shared.cjs').trade = new TradeClient();
}
// Chromium drops the cookies with no expiry when the app closes.
async function reopenApp(lang) {
  await settle();
  live.stopTradeLive();
  disk = disk.filter((c) => c.expirationDate);
  openApp(lang);
}
const ask = async (channel, ...args) => {
  const r = await handlers[channel]({}, ...args);
  if (!r.ok) throw new Error(`${channel}: ${r.error}`);
  return r.data;
};
const signedIn = async (force) => (await ask('trade:auth-status', force)).loggedIn;
// The same price check again: is there a button to travel to the seller?
const canTravel = async () => {
  const found = await ask('price:search', 'Standard', { query: { name: 'Astramentis' } });
  const [row] = await ask('price:fetch', found.result, found.id);
  return !!row.listing.hideout_token;
};
const openLogin = async () => {
  const answered = handlers['trade:auth-login']({});
  await settle();
  return { win: pc.windows.at(-1), answered };
};
// The site signs the player in with a cookie that ends with the browser; the old address, where the filters live, has its own.
const siteSignsIn = async () => {
  for (const domain of ['.pathofexile2.com', '.pathofexile.com']) await player.cookies.set({ url: SITE, name: 'POESESSID', domain, path: '/', value: site.session });
};

// ---------- Signing in ----------
openApp();
same(await canTravel(), false, 'sem conta: o anúncio não tem viagem ao esconderijo');
same([await canTravel(), site.searches], [false, 1], 'sem conta: a mesma pesquisa de novo não pergunta ao site outra vez');
{
  const { win, answered } = await openLogin();
  same(win.url, LOGIN, 'entrar: abre a página de login do site oficial');
  void handlers['trade:auth-login']({});
  same([pc.windows.length, win.focused], [1, 1], 'entrar de novo com a janela aberta: a mesma janela vem para a frente');
  win.click('https://steamcommunity.com/openid/login');
  // The second page of a sign-in is a link on the provider's own page.
  win.click('https://www.epicgames.com/id/login');
  win.popup({ url: 'https://login.live.com/oauth20_authorize.srf' });
  same([win.url, pc.browser], ['https://login.live.com/oauth20_authorize.srf', []], 'entrar com Steam, Epic ou Xbox: fica na mesma janela');
  for (const url of ['https://www.reddit.com/r/pathofexile2', 'https://pathofexile2.com.golpe.example/login', 'ms-settings:privacy']) win.click(url);
  same([win.url, pc.browser.length], ['https://login.live.com/oauth20_authorize.srf', 2], 'outros sites não abrem na janela do login: vão para o navegador, e só páginas');
  // -3: another page took the place of the one that was loading. The other failure is a picture or an ad inside the page.
  win.webContents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', LOGIN, true);
  win.webContents.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://anuncio.example/', false);
  same(win.gone, false, 'página trocada por outra ou anúncio que não carrega: a janela do login continua aberta');
  await siteSignsIn();
  win.arrive(`${SITE}/my-account`);
  await settle();
  same([win.gone, win.gone && (await answered).data], [true, { loggedIn: true, account: '' }], 'entrou: a janela fecha sozinha e o app mostra a conta conectada');
}
same(await canTravel(), true, 'depois de entrar: a mesma pesquisa já mostra a viagem ao esconderijo');
same([await canTravel(), site.searches], [true, 2], 'com a conta: a mesma pesquisa de novo não pergunta ao site outra vez');

// ---------- Another day ----------
await pass(24 * 60);
await reopenApp();
same([await signedIn(), await canTravel()], [true, true], 'abrir o app no dia seguinte: a conta continua conectada');
same(disk.map((c) => [c.domain, c.sealed]), [['.pathofexile2.com', true], ['.pathofexile.com', true]], 'a sessão guardada no computador vai cifrada, a do site novo e a do antigo');
for (const c of disk) c.sealed = false;
await reopenApp();
await signedIn();
await settle();
same([disk.map((c) => c.sealed), await signedIn()], [[true, true], true], 'sessão guardada sem cifra por uma versão antiga: é gravada de novo cifrada e continua valendo');

// ---------- The Upgrader's search right after the app opens ----------
{
  const group = (type) => ({ query: { stats: [{ type, value: { min: 1 }, filters: [{ id: 'explicit.stat_1', value: { weight: 1 } }] }] } });
  const upgrades = async () => {
    await reopenApp();
    site.sent.length = 0;
    const { trade } = require('../main/src/app/shared.cjs');
    const r = await trade.searchUpgradesPaginated({ league: 'Standard', postBody: group('weight'), anonymousPostBody: group('count'), adjustWeight: false });
    return [[...site.sent], r.authenticated, r.sessionExpired, !!r.items[0].listing.hideout_token];
  };
  same(await upgrades(), [[['weight', true]], true, false, true], 'upgrades: com a conta conectada, a busca vai com ela');
  for (const status of [503, 403]) {
    site.check = status;
    same(await upgrades(), [[['weight', true]], true, false, true], `upgrades: o site não diz se a conta está conectada (${status}): vale a que ficou guardada`);
  }
  // The site gives a session cookie to who only opens the login page.
  const mine = disk;
  disk = mine.map((c) => ({ ...c, value: 'visitante' }));
  const noAnswer = await upgrades();
  same([noAnswer[0].at(-1), ...noAnswer.slice(1)], [['count', false], false, false, false], 'upgrades: quem nunca entrou não lê que o login venceu, nem quando o site não responde');
  site.check = null;
  same(await upgrades(), [[['count', false]], false, false, false], 'upgrades: quem nunca entrou pesquisa uma vez só, sem conta e sem aviso de login vencido');
  disk = mine;
  await reopenApp();
  await signedIn();
  await pass(6);
  site.refused = 0;
}

// ---------- The site does not say, or says no ----------
{
  const said = async (status, message) => {
    site.broken = [status, message];
    await pass(6);
    const text = await ask('price:search', 'Standard', { query: { name: `x${status}${message}` } }).then(() => 'achou', (err) => String(err?.message ?? err));
    site.broken = null;
    return text;
  };
  const texts = [await said(500, 'Internal error'), await said(404, 'Resource not found'), await said(400, 'Query is too complex')];
  same(texts.map((x) => [/fora do ar/, /não encontrou esta busca/, /too complex/].map((re) => re.test(x))), [[true, false, false], [false, true, false], [false, false, true]], 'recusa do site: frase do app, e o motivo dele só quando ajuda a mudar a busca');
  await signedIn();
}
{
  const before = site.checks;
  await signedIn();
  same(site.checks, before, 'abrir outra tela logo depois não pergunta ao site de novo');
  await pass(6);
  site.check = 403;
  same(await signedIn(), true, 'Cloudflare no caminho: a conta continua como estava');
  site.check = null;
  site.online = false;
  await pass(2);
  same(await signedIn(), true, 'sem internet: a conta continua como estava');
  site.online = true;
  site.session = 'S2';
  await pass(2);
  same(await signedIn(), false, 'o site encerrou a sessão: um minuto depois o app já mostra que saiu');

  site.session = 'S1';
  await pass(6);
  same(await signedIn(), true, 'sessão aceita de novo: volta a mostrar conectado');
  await pass(6);
  site.session = 'S2';
  same([await canTravel(), await signedIn()], [false, false], 'sessão recusada no meio de uma pesquisa: ela sai sem a conta e o app mostra que saiu');
  same(site.refused, 1, 'sessão recusada: não é mandada de novo a cada pedido');
  // A one-off refusal: the session is tried again after a while.
  site.session = 'S1';
  await pass(6);
  same([await canTravel(), await signedIn()], [true, true], 'recusa que passou: a conta volta sozinha, sem entrar de novo');
  site.session = 'S2';
  await pass(6);
  await canTravel();
  const { win, answered } = await openLogin();
  await siteSignsIn();
  win.arrive(`${SITE}/`);
  await settle();
  same([win.gone, win.gone && (await answered).data.loggedIn, await canTravel()], [true, true, true], 'entrar de novo logo depois da recusa: a conta vale na hora');
}

// ---------- Going to the seller's hideout ----------
// One click on the button, a while after the last: the answer, and what went to the site.
const clickHideout = async (click) => {
  await pass(0.2);
  site.trips.length = 0;
  const r = await click();
  return [r.ok ? r.data : r.error, site.trips.map((x) => (x.startsWith(`convite-do-vendedor-${site.invites}.`) ? 'viagem' : x))];
};
{
  // The price window and the Upgrader, through the real preload.
  let page;
  const ipcRenderer = { invoke: (channel, ...args) => handlers[channel]({}, ...args), on() {}, send() {} };
  requireMain('preload.cjs', { electron: { ipcRenderer, contextBridge: { exposeInMainWorld: (_name, api) => (page = api) } } });
  const [{ listing }] = (await page.price.fetch(['cc'], 'q1')).data;
  const visit = () => clickHideout(() => page.price.travel(listing.hideout_token, 'cc', 'q1', { amount: 1, currency: 'divine' }));
  same(await visit(), [{ success: true }, ['viagem']], 'preço: o primeiro clique vai direto ao hideout');
  same(await visit(), [{ success: true }, ['leu cc de q1', 'viagem']], 'preço: clicar de novo lê só aquele anúncio e vai com um convite novo');
  site.price = 40;
  const [answer, sent] = await visit();
  same([answer.success, answer.changed?.listing.price.amount, sent], [false, 40, ['leu cc de q1']], 'preço: se o vendedor mudou o valor que está na tela, a viagem espera');
  site.price = 1;
}

let socket;
globalThis.WebSocket = class {
  constructor() {
    socket = this;
  }
  close() {}
};
await ask('live:add-link', `${SITE}/trade/search/poe2/Standard/abcd1234`, 'Arco');
{
  const AD = 'ab'.repeat(8);
  const read = `leu ${AD} de abcd1234`;
  const visit = () => clickHideout(() => handlers['live:travel']({}, AD));
  const found = async () => (await ask('live:state')).found.map((f) => [f.price.amount, f.canTravel]);
  socket.onopen();
  socket.onmessage({ data: JSON.stringify({ new: [AD] }) });
  await settle();
  same(await visit(), [{ success: true }, ['viagem']], 'busca ao vivo: o primeiro clique vai direto ao hideout');
  same([await visit(), await visit()], Array(2).fill([{ success: true }, [read, 'viagem']]), 'busca ao vivo: clicar de novo lê só aquele anúncio e vai com um convite novo');
  await pass(10);
  same(await visit(), [{ success: true }, [read, 'viagem']], 'busca ao vivo: dez minutos depois o anúncio ainda leva ao hideout, se não foi vendido');
  site.price = 40;
  same([await visit(), await found()], [['O vendedor mudou o preço. Confira o valor novo e clique de novo para ir.', [read]], [[40, true]]], 'busca ao vivo: preço que mudou aparece na lista antes da viagem');
  same(await visit(), [{ success: true }, ['viagem']], 'busca ao vivo: e o clique seguinte vai, sem ler o anúncio outra vez');
  site.price = null;
  same([await visit(), await found()], [['Este item já foi vendido ou saiu da venda.', [read]], [[40, false]]], 'busca ao vivo: item vendido avisa e perde o botão');
  site.price = 1;
}

// ---------- What the site refuses, in the player's language ----------
{
  const query = { query: { type: 'Silk Robe' } };
  const packed = encodeURIComponent(JSON.stringify(query));
  const refused = [];
  for (const [i, why] of ['Query is too complex. Please reduce the number of filters', 'Unknown item name', 'Invalid query'].entries()) {
    site.noSearch = why;
    for (const [channel, ...args] of [['live:add-query', 'Standard', { ...query, i }, 'Robe', { amount: 1, currency: 'divine' }], ['live:add-link', `${SITE}/trade/search/poe2/Standard?q=${packed}`, 'Robe']]) {
      await pass(1);
      refused.push((await handlers[channel]({}, ...args)).error);
    }
  }
  site.noSearch = '';
  const big = 'Busca grande demais para o site. Entre na conta do trade ou tire alguns filtros.';
  const unknown = 'O site de trade não conhece este item. Ele pode ter mudado de nome.';
  const other = 'O site não aceitou esta busca. Confira o link ou mude os filtros.';
  same(refused, [big, big, unknown, unknown, other, other], 'busca ao vivo: busca que o site recusa diz o motivo em português');

  const [{ listing }] = await ask('price:fetch', ['dd'], 'q1');
  site.session = 'S3';
  same(await clickHideout(() => handlers['price:travel']({}, listing.hideout_token, 'dd', 'q1')), ['O site de trade pediu login. Entre na sua conta em Configurações → Preço.', []], 'viagem com o login vencido: pede para entrar de novo, em português');
  site.session = 'S2';
}

// ---------- Signing out ----------
{
  // The account is being checked for another screen when the player signs out, right after a price check.
  await pass(6);
  await canTravel();
  let release;
  site.slow = new Promise((resolve) => (release = resolve));
  const checking = signedIn();
  await settle();
  await ask('trade:auth-logout');
  release();
  site.slow = null;
  await checking;
}
same([await signedIn(), disk], [false, []], 'sair: o app mostra que saiu e nada da conta fica no computador');
same(await canTravel(), false, 'depois de sair: some a viagem ao esconderijo que a conta permitia');
same((await ask('live:state')).searches.map((s) => [s.status, s.reason]), [['paused', 'login']], 'depois de sair: a busca ao vivo pausa');
await reopenApp();
same(await signedIn(), false, 'depois de sair: abrir o app de novo não volta a conta');

// ---------- The button on the price card ----------
{
  same(await canTravel(), false, 'janela de preço sem conta: o anúncio não tem viagem ao esconderijo');
  const before = pc.windows.length;
  listeners['price:open-login']({});
  await settle();
  const win = pc.windows.at(-1);
  same([pc.windows.length, win.url], [before + 1, LOGIN], 'Entrar na janela de preço: abre a página de login do site oficial');
  await siteSignsIn();
  win.arrive(`${SITE}/my-account`);
  await settle();
  same([win.gone, await canTravel()], [true, true], 'entrou: a janela fecha e tentar de novo já pergunta ao site com a conta');
  await ask('trade:auth-logout');
  site.online = false;
  listeners['price:open-login']({});
  await settle();
  same(pc.windows.at(-1).gone, true, 'sem internet: a janela fecha, sem ficar vazia');
  site.online = true;
}

// ---------- Sign-in that does not finish ----------
{
  const { win, answered } = await openLogin();
  win.close();
  same((await answered).data, { loggedIn: false, account: '' }, 'fechar a janela sem entrar: continua sem conta, sem erro');

  // The site gives a session cookie to who only opens the page.
  const visit = await openLogin();
  await player.cookies.set({ url: SITE, name: 'POESESSID', domain: '.pathofexile2.com', path: '/', value: 'visitante' });
  visit.win.close();
  await visit.answered;
  socket = null;
  const link = `${SITE}/trade/search/poe2/Standard/zzzz9999`;
  same([(await handlers['live:add-link']({}, link, 'Arco')).error, socket], ['Entre na sua conta do trade para usar a busca ao vivo.', null], 'abrir o login e fechar sem entrar: a busca ao vivo pede para entrar, sem tentar conectar');
  await siteSignsIn();
  await pass(6);
  await canTravel();
  await settle();
  same([await signedIn(), await canTravel()], [true, true], 'uma conta que o site volta a aceitar é usada de novo sozinha');
  site.check = 403;
  await pass(6);
  same([await signedIn(), await canTravel()], [true, true], 'sem resposta certa do site, a conta segue valendo');
  site.check = null;
  await ask('trade:auth-logout');

  site.online = false;
  for (const [lang, text] of [
    ['pt-BR', 'A página de login não abriu. Confira a internet e tente de novo.'],
    ['en', 'The sign-in page did not open. Check your internet connection and try again.'],
  ]) {
    await reopenApp(lang);
    const offline = await openLogin();
    same([offline.win.gone, offline.win.gone && (await offline.answered).error], [true, text], `entrar sem internet: a janela fecha e avisa, em vez de ficar vazia (${lang})`);
  }
}

// ---------- The button on the live search screen ----------
const nothing = async () => ({ ok: false, error: '' });
const bridge = { price: { login: () => handlers['trade:auth-login']({}), authStatus: nothing }, live: { onState: () => () => {}, state: nothing } };
const names = { 'background/config.service': 'ConfigService', 'i18n/i18n': 'I18n', 'price-check/game-text.service': 'GameTextService' };
const parts = { 'ui/click-outside.directive': 'ClickOutsideDirective', 'ui/busy.directive': 'BusyDirective', 'ui/icon.component': 'IconComponent', 'price-check/trade/item-box.component': 'ItemBoxComponent' };
const virtual = { '../background/bridge': { bridge } };
for (const [file, name] of Object.entries({ ...names, ...parts })) virtual[`../${file}`] = { [name]: class {} };
virtual['../i18n/i18n'].TPipe = class {};
installTsHarness({ virtual });
const core = globalThis.__harnessModules['@angular/core'];
core.afterRenderEffect = () => {};
let ready = 0;
for (const name of Object.values(names)) provide(Object.values(virtual).find((m) => m[name])[name], { keepReady: () => ready++ });
provide(core.DestroyRef, { onDestroy() {} });
const { LiveSearchComponent } = await import('../renderer/src/web/live-search/live-search.component.ts');
{
  const screen = new LiveSearchComponent();
  same(ready, 1, 'busca ao vivo: a tela deixa prontas as listas em português da caixa do item');
  await screen.login();
  same([screen.error(), screen.authBusy()], ['The sign-in page did not open. Check your internet connection and try again.', false], 'entrar sem internet pela busca ao vivo: a tela diz o motivo e o botão volta');
  site.online = true;
  const signing = screen.login();
  await settle();
  await siteSignsIn();
  pc.windows.at(-1).arrive(`${SITE}/my-account`);
  await signing;
  same([screen.error(), screen.auth()], ['', { loggedIn: true, account: '' }], 'com a internet de volta: entra e o aviso some');
}

// ---------- The league list ----------
{
  live.stopTradeLive();
  openApp();
  const shared = require('../main/src/app/shared.cjs');
  let league = 'Dawn';
  shared.trade.http = async (url) => (url.includes('poe.ninja') ? { economyLeagues: [{ name: league, indexed: true }] } : { result: [{ id: league }, { id: 'Standard' }] });
  await ask('price:leagues');
  league = 'Nova';
  await pass(90);
  for (const back of shared.onGameFocused) back();
  await settle();
  same((await ask('price:leagues')).suggested, 'Nova', 'liga nova com o app aberto: ao voltar para o jogo, a primeira checagem já é nela');
}

live.stopTradeLive();
done();
