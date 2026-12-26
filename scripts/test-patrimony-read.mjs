// Usage: npm run test:patrimony-read
// The Update button of the Stash Tracker: what the player sees while and after a reading, what stays on the disk and what is never
// asked of the site twice. The trade site and poe.ninja are fake; the file is real.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import { ROOT, collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('leitura do stash');
const require = createRequire(import.meta.url);
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-stash-'));
process.on('exit', () => fs.rmSync(userData, { recursive: true, force: true, maxRetries: 5 }));
const FILE = path.join(userData, 'patrimony.json');
const MINUTE = 60_000;
const START = Date.UTC(2026, 11, 24, 12);
mock.timers.enable({ apis: ['Date'], now: START });
const settle = () => new Promise((r) => setImmediate(r));

// ---------- The site ----------
// `stash`: account -> [item, stack, tab]. `asked`: every request to the trade site. `before`: runs as each request leaves,
// `onPrice` as each page of prices does.
const ME = 'Eu#1234';
const site = { stash: {}, prices: true, leagues: { suggested: 'Standard', list: [] }, asked: [], before: () => {}, onPrice: () => {} };
const fail = (extra) => Object.assign(new Error('site'), extra);
async function request(kind) {
  await site.before(kind, site.asked.push(kind));
}
let leaguesFailed = null;
const trade = {
  leagueList: null,
  leagues: async () => {
    if (leaguesFailed) throw leaguesFailed;
    if (!site.leagues) throw fail({ network: true });
    trade.leagueList = { value: site.leagues };
    return site.leagues;
  },
  // The app repeats a failed answer for 3 minutes, until it is told to forget it.
  forgetFailures: () => (leaguesFailed = null),
  ninja: async (_league, type) => {
    site.onPrice();
    if (!site.prices) throw fail({ network: true });
    if (type === 'Forgemarks') return { lines: { 'sovereign-iron': { name: 'Sovereign Iron', value: 4.5 } }, rates: {}, at: Date.now() };
    if (type !== 'Currency') return { lines: {}, rates: {}, at: Date.now() };
    return { lines: { a: { name: 'Divine Orb', value: 1 }, b: { name: 'Exalted Orb', value: 0.01 } }, rates: { exalted: 100 }, at: Date.now() };
  },
  search: async (league, { query }) => {
    await request('busca');
    site.league = league;
    site.account = query.filters.trade_filters.filters.account.input;
    const own = site.stash[site.account] ?? [];
    return { id: 'q', total: own.length, result: own.map((_, i) => `${i}`) };
  },
  fetchListings: async (ids) => {
    await request('anúncios');
    return ids.map((i) => site.stash[site.account][i]).map(([baseType, stackSize, name]) => ({ item: { baseType, typeLine: baseType, stackSize }, listing: { stash: { name } } }));
  },
};

let handlers;
let page;
let shared;
let told;
function openApp(lang = 'pt-BR') {
  for (const file of Object.keys(require.cache)) if (file.startsWith(path.join(ROOT, 'main', 'src'))) delete require.cache[file];
  handlers = {};
  told = [];
  page = Object.assign(new EventEmitter(), { heard: [] });
  const electron = { app: { getPath: () => userData }, ipcMain: { handle: (c, fn) => (handlers[c] = fn), on: (c, fn) => (handlers[c] = fn) } };
  const real = ['app/shared.cjs', 'app/lang.cjs', 'host-files/store.cjs', 'patrimony/patrimony.cjs', 'patrimony/patrimony-store.cjs', 'trade/league.cjs'];
  const stubs = {
    'windowing/overlays.cjs': { send: (_win, _channel, progress) => page.heard.push(progress.stage) },
    'host-files/store-problem.cjs': { report: (p) => told.push(p.kind) },
  };
  requireMain('patrimony/patrimony-ipc.cjs', { electron, real, stubs }).registerPatrimonyIpc();
  require('../main/src/app/lang.cjs').setLang(lang);
  shared = require('../main/src/app/shared.cjs');
  Object.assign(shared, { trade, config: { price: { accountName: ME } } });
}
const ask = (channel, ...args) => handlers[`patrimony:${channel}`]({ sender: page }, ...args);
const update = async (minutesLater = 0) => {
  mock.timers.tick(minutesLater * MINUTE);
  site.asked.length = 0;
  return ask('refresh');
};
const total = (s) => s.saved && s.saved.items.reduce((sum, i) => sum + (i.price ?? 0) * i.qty, 0);
const points = (s) => s.saved.history.map((p) => p.div);

// ---------- The first reading ----------
openApp();
shared.config.price.accountName = 'Eu';
same([(await update()).error, site.asked], ['Escreva o nome da sua conta (Nome#1234).', []], 'nome da conta incompleto: explica e não pede nada ao site');
shared.config.price.accountName = ME;
site.stash[ME] = [['Divine Orb', 3, 'Moedas'], ['Exalted Orb', 200, 'Moedas'], ['Divine Orb', 1, 'Venda']];
site.prices = false;
same([(await update()).error, site.asked], ['Preços indisponíveis agora; tente de novo.', []], 'sem os preços: nenhum pedido é gasto no site do trade');
site.prices = true;
page.heard.length = 0;
leaguesFailed = fail({ network: true });
const first = await update();
same(first.ok, true, 'app aberto sem internet: com a conexão de volta, Atualizar lê na hora');
same([first.ok, total(first.data), points(first.data), site.league], [true, 6, [6], 'Standard'], 'Atualizar: soma o que está à venda nas abas, na liga atual');
same([page.heard.at(0), page.heard.at(-1), (await ask('state')).reading], ['prices', 'done', false], 'Atualizar: a tela acompanha a leitura até o fim');
openApp();
same([total(await ask('state')), site.asked.length], [6, 5], 'abrir o app de novo: a última leitura aparece sem pedir nada ao site');
{
  const early = await update(10);
  same([early.error, early.retry, site.asked], ['Dá para atualizar de novo em 20 min.', 20 * 60, []], 'antes de 30 min: diz quanto falta e não pede nada ao site, nem depois de reabrir o app');
  openApp('en');
  same((await update()).error, 'You can update again in 20 min.', 'app em inglês: diz quanto falta em inglês');
}

// ---------- A reading that stops ----------
openApp();
site.stash[ME].push(...Array.from({ length: 27 }, (_, i) => ['Divine Orb', 1, `Aba ${i}`]));
{
  const stoppedBy = async (stop) => {
    site.before = (kind) => kind === 'anúncios' && stop();
    const answer = await update(21);
    site.before = () => {};
    const s = await ask('state');
    return [answer.code, total(s), s.readyAt, site.asked.filter((k) => k === 'anúncios').length];
  };
  same(await stoppedBy(() => handlers['patrimony:cancel']({})), ['cancelled', 6, 0, 1], 'Cancelar: para no pedido em que está, a leitura anterior fica e dá para tentar de novo na hora');
  same(await stoppedBy(() => page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })), ['cancelled', 6, 0, 1], 'recarregar a janela no meio: a leitura para com ela');
  for (const end of ['destroyed', 'render-process-gone']) same(await stoppedBy(() => page.emit(end)), ['cancelled', 6, 0, 1], `janela que fecha ou cai no meio: a leitura para com ela (${end})`);
  site.onPrice = () => handlers['patrimony:cancel']({});
  same([(await update()).code, site.asked], ['cancelled', []], 'Cancelar enquanto os preços chegam: nenhum pedido vai ao site do trade');
  site.onPrice = () => {};
  same((await stoppedBy(() => page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })))[0], undefined, 'trocar de aba no app: a leitura continua');

  site.before = (kind) => {
    if (kind === 'busca') throw fail({ status: 429, retry: 45 });
  };
  const busy = await update(31);
  same([busy.error, busy.retry, total(busy.data), site.asked.length], ['O site pediu para esperar 45 s.', 45, 33, 1], 'site pediu para esperar: para no primeiro pedido e a leitura anterior fica');
  site.before = () => {
    throw fail({ status: 401, authExpired: true });
  };
  same((await update()).error, 'Seu login do trade venceu. Entre de novo em Configurações → Preço.', 'login vencido: diz onde entrar de novo');
  // The site stops answering on the second page of listings.
  site.before = (kind, n) => {
    if (n === 6) throw fail({ status: 429, retry: 45 });
  };
  const half = await update();
  same([half.ok, half.data.saved.partial, half.data.saved.items.length, points(half.data)], [true, { code: 'wait', retry: 45 }, 10, [6, 33]], 'parou no meio: mostra o que leu, avisa que é parcial e não põe um valor menor no gráfico');
  ok(half.data.readyAt > Date.now(), 'parou no meio: a espera de 30 min vale');
  site.before = () => {};
}
{
  let release;
  const answer = new Promise((resolve) => (release = resolve));
  site.before = () => answer;
  const reading = update(31);
  await settle();
  const second = ask('refresh');
  await settle();
  release();
  await reading;
  site.before = () => {};
  same([(await second).error, (await second).data.reading, site.asked.filter((k) => k === 'busca').length], ['Já está lendo suas abas.', true, 4], 'clicar de novo durante a leitura: uma leitura só');
}

// ---------- Tabs and accounts ----------
{
  await ask('set-tabs', ['Venda', 'Aba 0']);
  openApp();
  same((await ask('state')).saved.off, ['Venda', 'Aba 0'], 'abas fora do total: continuam fora depois de reabrir');
  same(points((await update(31)).data).at(-1), 31, 'abas fora do total: a leitura seguinte já não conta com elas');
  const outra = 'Outra#9999';
  shared.config.price.accountName = outra;
  same([(await ask('state')).saved, (await ask('set-tabs', [])).saved], [null, null], 'outra conta nas Configurações: a leitura da primeira não aparece como se fosse dela');
  const none = await update(31);
  same([none.data.noTabs, none.data.saved], [true, null], 'conta sem nada à venda (ou digitada errado): a tela avisa');
  shared.config.price.accountName = ME;
  const mine = await ask('state');
  same([total(mine), mine.saved.off, mine.noTabs], [33, ['Venda', 'Aba 0'], false], 'voltar para a primeira conta: a leitura e as abas dela continuam como estavam');
}

// ---------- The file ----------
{
  await update(31);
  fs.writeFileSync(FILE, fs.readFileSync(FILE, 'utf8').slice(0, 500));
  openApp();
  same([told, total(await ask('state'))], [['corrupt'], 33], 'arquivo danificado: o jogador é avisado e volta para a última cópia boa');
  const rename = fs.renameSync;
  fs.renameSync = () => {
    throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
  };
  told.length = 0;
  const unsaved = await update(31);
  fs.renameSync = rename;
  same([unsaved.ok, told], [true, ['write']], 'disco cheio: a leitura aparece e o jogador é avisado de que ela não foi salva');
}

// ---------- The league chosen in Settings ----------
{
  const read = async (league) => {
    shared.config.price.league = league;
    const r = await update(31);
    return [r.ok, site.league, r.data.saved?.league];
  };
  site.leagues = { suggested: 'Nova Liga', list: [{ id: 'Nova Liga' }, { id: 'Standard' }] };
  same(await read('Liga que acabou'), [true, 'Nova Liga', 'Nova Liga'], 'liga escolhida que acabou: lê na liga atual');
  same(await read('Standard'), [true, 'Standard', 'Standard'], 'liga escolhida que ainda existe: lê nela');
  same(await read('Minha Liga (PL123)'), [true, 'Minha Liga (PL123)', 'Minha Liga (PL123)'], 'liga privada: fica, mesmo fora da lista do site');
  const shown = async (league) => ((shared.config.price.league = league), (await ask('state')).league);
  shared.config.price.accountName = 'Nova#1111';
  same([await shown('Liga que acabou'), await shown('Minha Liga (PL123)')], ['Nova Liga', 'Minha Liga (PL123)'], 'sem leitura ainda: a tela mostra a liga em que vai ler');
  shared.config.price.accountName = ME;
  site.leagues = null;
  same(await read('Standard'), [true, 'Standard', 'Standard'], 'sem a lista de ligas do site: lê na liga escolhida');
  shared.config.price.league = '';
  same([(await update(31)).ok, site.asked], [false, []], 'sem liga escolhida e sem a lista do site: não pede nada ao trade');
}

// ---------- Forgemarks ----------
{
  shared.config.price = { accountName: 'Ferreiro#2222', league: 'Standard' };
  site.stash['Ferreiro#2222'] = [['Sovereign Iron', 2, 'Forja']];
  site.leagues = { suggested: 'Standard', list: [{ id: 'Standard' }] };
  const r = await update(31);
  same([r.ok, r.data.saved?.items.map((i) => [i.name, i.kind, i.price, i.qty])], [true, [['Sovereign Iron', 'Forgemarks', 4.5, 2]]], 'Marca da Forja no baú: vem com preço e com o tipo dela');
}
done();
