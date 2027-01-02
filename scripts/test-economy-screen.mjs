// Usage: npm run test:economy-screen
// The Economy tab with its real state, table and converter: prices of the chosen league, Refresh, favorites, search and the
// hourly history. The main process answers here.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, collector, installTsHarness, provide, signal } from './fixtures/test-harness.mjs';
import { transpileTs } from './fixtures/transpile-hook.mjs';
import { NINJA_UNIQUES } from './fixtures/ninja-types.mjs';

const { ok, same, throwsNot, done } = collector('aba Economia');
const web = '../renderer/src/web/';
const MIN = 60 * 1000;
const DIVINE = 'Metadata/Items/Currency/CurrencyModValues';
const EXALTED = 'Metadata/Items/Currency/CurrencyAddModToRare';

let now = Date.UTC(2026, 11, 20, 12);
Date.now = () => now;
globalThis.setInterval = () => 0;
globalThis.clearInterval = () => undefined;
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) };
globalThis.document = { documentElement: {} };
globalThis.fetch = async (url) => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer', 'public', ...String(url).split('/')), 'utf8')) });

const main = {};
const asked = [];
// Live searches started from the tab.
const watched = [];
const tell = (name) => async (...args) => (asked.push([name, ...args]), main[name](...args));
const bridge = { price: { ...Object.fromEntries(['leagues', 'ninja', 'history'].map((n) => [n, tell(n)])), forgetFailures: () => main.forgetFailures() }, live: { addQuery: async (...args) => (watched.push(args), { ok: true, data: {} }) } };
class ConfigService {}
class DataService {}
class PriceDataService {}
class ActivatedRoute {}
// The parts drawn inside the tab: only the template uses them.
const source = ['economy', 'economy-flip', 'economy-gamble', 'economy-byname'].map((f) => fs.readFileSync(path.join(ROOT, `renderer/src/web/economy/${f}.component.ts`), 'utf8')).join('\n');
const parts = {};
for (const [, names, from] of source.matchAll(/^import \{([^}]+)\} from '(\.[^']+\.component)'/gm)) parts[from] = Object.fromEntries(names.split(',').map((n) => [n.trim(), class {}]));
delete parts['./economy-table.component'];
delete parts['./economy-converter.component'];
delete parts['./economy-flip.component'];
delete parts['./economy-byname.component'];
delete parts['./economy-gamble.component'];
parts['./economy-item.component'] = { EconomyItemComponent: class {} };
parts['./economy-search-box.component'] = { EconomySearchBoxComponent: class {} };
installTsHarness({
  virtual: {
    ...parts,
    '@angular/router': { ActivatedRoute },
    '../background/bridge': { bridge },
    '../background/config.service': { ConfigService },
    '../background/data.service': { DataService },
    '../price-check/trade/price-data.service': { PriceDataService },
    // Drawing a long list in steps has its own test (test-long-lists).
    '../ui/drawn-in-steps': { drawnInSteps: (rows) => rows },
  },
});
transpileTs();
const core = globalThis.__harnessModules['@angular/core'];
// Effects wait here: this test runs them when it wants what the screen saves.
const effects = [];
Object.assign(core, { Pipe: () => () => undefined, effect: (fn) => effects.push(fn) });
let leaves = [];
provide(core.DestroyRef, { onDestroy: (fn) => leaves.push(fn) });
const { I18n } = await import(web + 'i18n/i18n.ts');
const { IconsService } = await import(web + 'background/icons.service.ts');
const { ALL_KINDS, KINDS, UNIQUE_KINDS, EconomyState } = await import(web + 'economy/economy.state.ts');
const { GAME_TERMS } = await import(web + 'background/game-terms.ts');
const { EconomyHistoryState } = await import(web + 'economy/economy-history.state.ts');
const { EconomyComponent } = await import(web + 'economy/economy.component.ts');
const { EconomyTableComponent } = await import(web + 'economy/economy-table.component.ts');
const { EconomyConverterComponent } = await import(web + 'economy/economy-converter.component.ts');
const { EconomyFlipComponent } = await import(web + 'economy/economy-flip.component.ts');
const { EconomyGambleComponent } = await import(web + 'economy/economy-gamble.component.ts');
const { EconomyBynameComponent } = await import(web + 'economy/economy-byname.component.ts');
const { EconomyFlipLoopComponent } = await import(web + 'economy/economy-flip-loop.component.ts');

const line = (name, value, more = {}) => ({ name, value, change: 0, volume: 1, detailsId: name, image: '/x.png', spark: [], ...more });
// 1 Divine costs `ex` Exalted, so each league has its own numbers.
const currency = (ex) => ({ divine: line('Divine Orb', 1), exalted: line('Exalted Orb', 1 / ex), chaos: line('Chaos Orb', 0.05), mirror: line('Mirror of Kalandra', 900, { change: 25, spark: [0, null, 25] }), wisdom: line('Scroll of Wisdom', 0.00004) });
const RATES = { Dawn: 200, Standard: 50 };
const later = () => {
  let open;
  const wait = new Promise((resolve) => (open = resolve));
  return { wait, open };
};
const settle = () => new Promise((r) => setTimeout(r));
const NAMES = { 'Divine Orb': 'Orbe Divino', 'Omen of Light': 'Presságio da Luz' };

// The app opens the tab: `keep` = the tab again, in the same app.
function open({ keep, tab = null, league = '', lang = 'pt-BR', answers = {} } = {}) {
  if (!keep) {
    config.set({ ui: { lang, gameNames: lang === 'en' ? 'en' : 'pt' }, price: { league } });
    Object.assign(main, {
      leagues: () => ({ ok: true, data: { list: [{ id: 'Dawn', text: 'Dawn' }, { id: 'Standard', text: 'Standard' }], suggested: 'Dawn' } }),
      ninja: (l, kind) => ({ ok: true, data: { at: now, rates: { exalted: RATES[l] }, unpriced: {}, lines: kind === 'Currency' ? currency(RATES[l]) : { [kind + '-1']: line(`${kind} item`, 2) } } }),
      history: (l) => ({ ok: true, data: l ? history(l) : null }),
      forgetFailures: () => undefined,
      ...answers,
    });
    provide(I18n, new I18n());
    provide(IconsService, new IconsService());
    provide(EconomyState, new EconomyState());
    provide(EconomyHistoryState, new EconomyHistoryState());
  }
  provide(ActivatedRoute, { snapshot: { queryParamMap: { get: () => tab } } });
  asked.length = effects.length = 0;
  leaves = [];
  const screen = new EconomyComponent();
  const table = new EconomyTableComponent();
  const converter = new EconomyConverterComponent();
  return { screen, state: screen.state, hist: screen.hist, rows: () => table.rows().map((r) => r.name), table, converter, ready: screen.ngOnInit() };
}
const history = (league, more = {}) => ({
  v: 1,
  league,
  hour: 0,
  updated: new Date(now - 10 * MIN).toISOString(),
  div: 1,
  items: [
    { id: DIVINE, n: 'Divine Orb', c: 'Currency', img: '', p: RATES[league], c24: 0.1, c7: null, c30: null, s: [100, null, 200], sv: [] },
    { id: 'omen', n: 'Omen of Light', c: 'Ritual', img: '', p: RATES[league] * 4, c24: 0.1, c7: null, c30: null, s: [300, 300, 800], sv: [] },
  ],
  pairs: [],
  loops: [],
  ...more,
});
const config = signal(null);
provide(ConfigService, { config });
provide(DataService, { namesMode: () => config().ui.gameNames, gameName: (en) => (config().ui.gameNames === 'pt' && NAMES[en]) || en, term: (k) => (k === 'kind.Forgemarks' ? GAME_TERMS[k][config().ui.gameNames] : k) });
provide(PriceDataService, { load: async () => null, loaded: () => false });
const kinds = () => asked.filter(([n]) => n === 'ninja').map(([, league, kind]) => `${league}:${kind}`);

// ---------- Prices ----------
{
  const { screen, state, table, rows, converter, ready } = open();
  await ready;
  same(kinds(), ['Dawn:Currency'], 'abrir a aba baixa só a categoria da tela, da liga atual');
  same(rows(), ['Mirror of Kalandra', 'Divine Orb', 'Chaos Orb', 'Exalted Orb', 'Scroll of Wisdom'], 'os mais caros primeiro');
  const row = (name) => table.rows().find((r) => r.name === name);
  same([row('Mirror of Kalandra').ex, row('Chaos Orb').ex, row('Mirror of Kalandra').series], [180000, 10, [720, null, 900]], 'valor em Exalted e o histórico em Divine, com o dia sem dado em branco');
  same([state.fmt(row('Scroll of Wisdom').div), state.fmt(0.05), state.fmt(180000), state.fmt(12.34)], ['0,00004', '0,05', '180.000', '12,3'], 'preço bem baixo nunca aparece como 0');
  same(state.quotes().map((q) => [q.name, q.text]), [['Orbe Divino', '200'], ['Chaos Orb', '10'], ['Mirror of Kalandra', '900']], 'as cotações do topo');
  ok(row('Exalted Orb').icon.startsWith('icons/') && row('Exalted Orb').icon !== '/x.png', 'a imagem da moeda vem com o app');
  table.sort('name');
  same(rows()[0], 'Chaos Orb', 'ordenar por nome segue o nome mostrado');
  state.convAmount.set(3);
  same(converter.convResult(), 600, 'conversor: 3 Divine em Exalted');
  converter.swapConv();
  converter.setAmount(300);
  same([converter.convResult(), converter.maxAmount], [1.5, 1e9], 'conversor invertido');
  converter.setAmount('abc');
  same(converter.convResult(), 0, 'texto no lugar do número não quebra a conta');
  same(screen.status().text, 'Atualizado agora', 'diz há quanto tempo atualizou');
}

// ---------- Forgemarks ----------
for (const [lang, label] of [['pt-BR', 'Marcas da Forja'], ['en', 'Forgemarks']]) {
  const { state, table, ready } = open({ lang });
  await ready;
  main.ninja = () => ({ ok: true, data: { at: now, rates: { exalted: 200 }, unpriced: {}, lines: { 'sovereign-iron': line('Sovereign Iron', 4.5) } } });
  asked.length = 0;
  await state.setView('Forgemarks');
  same([kinds().includes('Dawn:Forgemarks'), table.rows().map((r) => [r.name, r.div]), state.kindLabel('Forgemarks')], [true, [['Sovereign Iron', 4.5]], label], `Marcas da Forja (${lang}): a categoria abre com o nome e os preços dela`);
  const icons = [table.rows()[0].icon, KINDS.find((k) => k.id === 'Forgemarks').image];
  ok(icons.every((i) => i.startsWith('icons/') && fs.existsSync(path.join(ROOT, 'renderer', 'public', i))), `Marcas da Forja (${lang}): as imagens vêm com o app`);
}

same(UNIQUE_KINDS.filter((k) => !NINJA_UNIQUES.includes(k)), [], 'únicos: o menu só pede categorias que o poe.ninja tem');
for (const [lang, label] of [['pt', 'Relíquias Únicas'], ['en', 'Unique Relics']]) same(GAME_TERMS['kind.UniqueSanctumRelics']?.[lang], label, `Relíquias Únicas (${lang}): nome da categoria no menu`);

// ---------- League ----------
{
  const slow = later();
  const { screen, state, rows, table, ready } = open({ answers: {} });
  await ready;
  const real = main.ninja;
  main.ninja = async (l, kind) => (l === 'Standard' && (await slow.wait), real(l, kind));
  const first = screen.setLeague('Standard');
  await settle();
  same(rows(), [], 'trocou de liga: os preços da outra somem na hora');
  await screen.setLeague('Dawn');
  slow.open();
  await first;
  same([state.league(), table.rows().find((r) => r.name === 'Chaos Orb').ex, state.busy()], ['Dawn', 10, false], 'voltou antes da resposta: os preços atrasados da outra liga não entram');
  await screen.setLeague('Standard');
  const again = open({ keep: true });
  await again.ready;
  same([again.state.league(), again.state.quotes()[0].text], ['Standard', '50'], 'sair e voltar para a aba: a liga escolhida nela fica');
  config.update((c) => ({ ...c, price: { league: 'Standard' } }));
  await open({ keep: true }).ready;
  config.update((c) => ({ ...c, price: { league: 'Dawn' } }));
  const changed = open({ keep: true });
  await changed.ready;
  same(changed.state.league(), 'Dawn', 'mudar a liga nas Configurações muda a da aba');
  const ended = open({ league: 'Antiga' });
  await ended.ready;
  same(ended.state.league(), 'Dawn', 'liga salva que acabou: abre na atual');
}

// ---------- Refresh ----------
for (const lang of ['pt-BR', 'en']) {
  const say = (pt, en) => (lang === 'en' ? en : pt);
  const { screen, state, rows, ready } = open({ lang });
  await ready;
  asked.length = 0;
  const refresh = async () => (screen.refresh(), await settle(), screen.status());
  same([(await refresh()).text, kinds().length], [say('Já está em dia\nEspere 1 min para buscar de novo', 'Already up to date\nWait 1 min to check again'), 0], `Atualizar logo depois de baixar não vai à internet (${lang})`);
  now += 2 * MIN;
  same([(await refresh()).text, asked.filter(([n]) => n === 'ninja').map((c) => c[3])], [say('Já está em dia\nEspere 1 min para buscar de novo', 'Already up to date\nWait 1 min to check again'), [true]], `os mesmos números: diz que já está em dia (${lang})`);
  now += 2 * MIN;
  const before = main.ninja;
  main.ninja = (l, k) => ({ ok: true, data: { ...before(l, k).data, lines: { mirror: line('Mirror of Kalandra', 950) } } });
  same([(await refresh()).text.split('\n')[0], rows()], [say('Números novos', 'New numbers'), ['Mirror of Kalandra']], `números novos (${lang})`);
  now += 2 * MIN;
  main.ninja = () => ({ ok: false, error: 'poe.ninja fora' });
  same([await refresh(), state.error(), rows(), state.busy()], [{ text: say('Não deu para atualizar', 'Couldn\'t update'), tone: 'bad' }, 'poe.ninja fora', ['Mirror of Kalandra'], false], `falhou: avisa e os preços de antes ficam (${lang})`);
}
for (const failed of [false, true]) {
  const slow = later();
  const { screen, state, ready } = open();
  await ready;
  now += 2 * MIN;
  main.ninja = ((real) => async (l, k, force) => (force && (await slow.wait), force && failed ? { ok: false, error: 'fora' } : real(l, k)))(main.ninja);
  screen.refresh();
  await settle();
  await state.setView('Runes');
  slow.open();
  await settle();
  same([state.refreshed(), state.error(), state.busy()], ['', '', false], `abrir outra categoria durante o Atualizar: o resultado dele (${failed ? 'falha' : 'certo'}) não aparece nela`);
}
{
  // Main repeats a failed answer for 3 minutes, until it is told to forget it.
  let online = false;
  let failed = null;
  const leagues = () => {
    if (!failed && !online) failed = { ok: false, error: 'sem conexão' };
    return failed ?? { ok: true, data: { list: [{ id: 'Dawn', text: 'Dawn' }], suggested: 'Dawn' } };
  };
  const answers = { leagues, forgetFailures: () => (failed = null) };
  const { screen, state, ready } = open({ answers });
  await ready;
  same([state.error(), state.busy()], ['sem conexão', false], 'sem conexão ao abrir: avisa');
  online = true;
  await open({ keep: true }).ready;
  same(state.error(), 'sem conexão', 'só abrir a aba de novo não insiste com o site');
  screen.refresh();
  await settle();
  same([state.error(), state.league(), state.quotes().length], ['', 'Dawn', 3], 'e Atualizar, com a conexão de volta, carrega tudo');

  online = false;
  const rates = open({ tab: 'rates', answers });
  await rates.ready;
  await settle();
  rates.screen.refresh();
  await settle();
  same([rates.state.error(), rates.hist.refreshed()], ['sem conexão', ''], 'cotações sem conexão: Atualizar não diz que já está em dia');
  online = true;
  rates.screen.refresh();
  await settle();
  same([rates.state.error(), rates.hist.items().length], ['', 2], 'cotações: Atualizar com a conexão de volta traz a liga e os números dela');
}

// Opened with no internet: every tab says so instead of loading forever or blaming the league.
{
  let online = false;
  const leagues = () => (online ? { ok: true, data: { list: [{ id: 'Dawn', text: 'Dawn' }], suggested: 'Dawn' } } : { ok: false, error: 'sem conexão' });
  for (const [tab, Tab] of [['byname', EconomyBynameComponent], ['gamble', EconomyGambleComponent]]) {
    online = false;
    const { screen, ready } = open({ tab, answers: { leagues } });
    const part = new Tab();
    const run = () => effects.forEach((fn) => fn(() => undefined));
    same([part.waiting(), part.failed()], [true, false], `${tab} sem conexão: carrega enquanto tenta`);
    await Promise.all([ready, part.ngOnInit()]);
    same([part.waiting(), part.failed()], [false, true], `${tab} sem conexão: para de carregar e avisa`);
    online = true;
    screen.retry();
    await settle();
    run();
    await settle();
    same([part.waiting(), part.failed()], [false, false], `${tab}: a conexão voltou, os preços aparecem`);
    asked.length = 0;
    screen.retry();
    await settle();
    same(asked.length, 0, `${tab}: conexão que cai e volta sem falha não baixa nada`);
  }
  for (const tab of ['flip', 'rates']) {
    online = false;
    const { screen, hist, ready } = open({ tab, answers: { leagues } });
    same(screen.historyNote(), 'eco2.loading', `${tab}: carregando`);
    await ready;
    await settle();
    same([screen.historyNote(), asked.filter(([n]) => n === 'history').length, hist.loaded()], ['eco2.failed', 0, false], `${tab} sem conexão: diz que não deu para baixar`);
    online = true;
    screen.retry();
    await settle();
    same(hist.items().length, 2, `${tab}: a conexão voltou, os números aparecem`);
    main.history = () => ({ ok: true, data: null });
    await screen.setLeague('Dawn');
    await settle();
    same(screen.historyNote(), 'eco2.noData', `${tab}: liga sem dados continua com o aviso dela`);
  }
}

// The unique prices of a league: none at all is not a failure.
for (const [what, uniques, expected] of [
  ['nenhum preço', () => ({ ok: true, data: { at: now, rates: { exalted: 50 }, unpriced: {}, lines: {} } }), [false, true]],
  ['os preços não vieram', () => ({ ok: false, error: 'fora' }), [true, false]],
  ['uma categoria vazia e as outras fora', (k) => (k === 'UniqueSanctumRelics' ? { ok: true, data: { at: now, rates: { exalted: 50 }, unpriced: {}, lines: {} } } : { ok: false, error: 'fora' }), [true, false]],
]) {
  const { ready } = open({ tab: 'gamble', league: 'Standard' });
  const real = main.ninja;
  main.ninja = (l, k) => (k.startsWith('Unique') ? uniques(k) : real(l, k));
  const part = new EconomyGambleComponent();
  await Promise.all([ready, part.ngOnInit()]);
  effects.forEach((fn) => fn(() => undefined));
  await settle();
  same([part.failed(), part.noPrices(), part.waiting()], [...expected, false], `gamble, ${what}: diz o que aconteceu`);
}

for (const [what, answer, expected] of [
  ['liga sem preço nenhum', () => ({ ok: true, data: { at: now, rates: { exalted: 50 }, unpriced: {}, lines: {} } }), [false, true]],
  ['os preços não vieram', () => ({ ok: false, error: 'fora' }), [true, false]],
]) {
  const { ready } = open({ tab: 'byname', league: 'Standard' });
  main.ninja = answer;
  const part = new EconomyBynameComponent();
  await Promise.all([ready, part.ngOnInit()]);
  effects.forEach((fn) => fn(() => undefined));
  await settle();
  same([part.failed(), part.noData(), part.waiting()], [...expected, false], `altas e quedas, ${what}: diz o que aconteceu`);
}

// The language changed with a warning on screen: it is written again in the new one.
for (const [from, answers, pt, en] of [
  ['ligas', { leagues: () => ({ ok: false, error: 'Sem conexão com o site de trade.', code: 'offline-trade' }) }, 'Sem conexão com o site de trade.', 'No connection to the trade site.'],
  ['preços', { ninja: () => ({ ok: false, error: 'Sem conexão com o poe.ninja.', code: 'offline-ninja' }) }, 'Sem conexão com o poe.ninja.', 'No connection to poe.ninja.'],
  ['site fora do ar', { leagues: () => ({ ok: false, error: 'fora', code: 'down' }) }, 'O site de trade parece fora do ar. Tente de novo em alguns minutos.', 'The trade site seems to be down. Try again in a few minutes.'],
]) {
  const { state, ready } = open({ answers });
  await ready;
  const shown = [state.error()];
  config.update((c) => ({ ...c, ui: { ...c.ui, lang: 'en' } }));
  same([...shown, state.error()], [pt, en], `erro (${from}): segue o idioma da interface`);
}

// The tab changed while the prices were still coming.
{
  let online = false;
  let release = null;
  const leagues = () => (online ? { ok: true, data: { list: [{ id: 'Dawn', text: 'Dawn' }], suggested: 'Dawn' } } : { ok: false, error: 'sem conexão' });
  const { screen, hist, ready } = open({ tab: 'currency', answers: { leagues } });
  await ready;
  online = true;
  screen.retry();
  screen.setMode('rates');
  await settle();
  same(hist.items().length, 2, 'cotações: abertas durante a nova tentativa também recebem os números');

  const slow = open({ tab: 'rates', answers: { ninja: () => new Promise((done) => (release = done)) } });
  await settle();
  same(slow.screen.historyNote(), 'eco2.loading', 'cotações: enquanto os preços baixam, diz que está carregando');
  release?.({ ok: false, error: 'sem conexão' });
  await slow.ready;
  await settle();
  slow.screen.setMode('converter');
  same(!!slow.screen.state.error(), true, 'preços: o erro continua ao trocar de aba');
  asked.length = 0;
  main.ninja = () => ({ ok: true, data: { at: now, rates: { exalted: 200 }, unpriced: {}, lines: currency(200) } });
  slow.screen.retry();
  await settle();
  same([asked.length > 0, slow.screen.state.error()], [true, ''], 'preços: a conexão voltou e o erro sai');
}

// ---------- 7 days ----------
{
  const { table, rows, ready } = open();
  await ready;
  main.ninja = () => ({ ok: true, data: { at: now, rates: { exalted: 200 }, unpriced: {}, lines: { a: line('Up', 1, { change: 30 }), b: line('New', 5, { change: null }), c: line('Down', 1, { change: -20 }) } } });
  await table.state.setView('Runes');
  table.sort('change');
  same(rows(), ['Up', 'Down', 'New'], '7 dias, maior primeiro: sem variação no fim');
  table.sort('change');
  same(rows(), ['Down', 'Up', 'New'], '7 dias, menor primeiro: sem variação também no fim');
}

// ---------- Search and favorites ----------
{
  const { state, rows, ready } = open();
  await ready;
  main.ninja = ((real) => (l, k) => (k === 'Runes' ? { ok: false, error: 'limite' } : real(l, k)))(main.ninja);
  asked.length = 0;
  state.filter.set('orbe div');
  const typing = [state.loadAllForSearch(), state.loadAllForSearch()];
  await Promise.all(typing);
  const missing = ALL_KINDS.length - 1;
  same([rows(), new Set(kinds()).size, kinds().length], [['Divine Orb'], missing, missing], 'pesquisar acha pelo nome em português e baixa uma vez só cada categoria que faltava');
  same(state.refreshed(), 'fail', 'e avisa que uma categoria não chegou');
  state.filter.set('');
  await state.setView('Runes');
  same([state.error(), rows()], ['limite', []], 'abrir a categoria que falhou mostra o motivo');
  const slow = later();
  main.ninja = ((real) => async (l, k) => (k === 'Runes' && (await slow.wait), real(l, k)))(main.ninja);
  const late = state.setView('Runes');
  await settle();
  await state.setView('Essences');
  slow.open();
  await late;
  same([state.error(), rows()], ['', ['Essences item']], 'em outra categoria o aviso some, e a falha atrasada não aparece nela');
}
{
  for (const bad of ['{', '"x"', '[null, 3, {"k": 1}]']) {
    store.set('gde.econ.fav.v1', bad);
    same(open().state.favs(), [], `favoritos estragados no disco (${bad}): a aba abre sem eles`);
  }
  store.clear();
  const { state, table, ready } = open({ answers: {} });
  await ready;
  const real = main.ninja;
  main.ninja = (l, k) => {
    const r = real(l, k);
    if (k === 'Ritual') r.data = { ...r.data, lines: { 'omen-a': line('Omen of Light', 3) }, unpriced: { 'omen-b': { name: 'Omen of Gambling', image: '' } } };
    return r;
  };
  await state.setView('Ritual');
  const [omen] = table.rows();
  state.toggleFav(omen);
  state.toggleFav({ ...omen, id: 'omen-b', name: 'Omen of Gambling' });
  for (const run of effects) run(() => undefined);
  const next = open();
  main.ninja = (l, k) => {
    const r = real(l, k);
    if (k === 'Ritual') r.data = { ...r.data, lines: {}, unpriced: { 'omen-b': { name: 'Omen of Gambling', image: '' } } };
    return r;
  };
  await next.ready;
  same([next.state.view(), kinds(), next.table.rows().map((r) => [r.name, r.noPrice])], ['fav', ['Dawn:Currency', 'Dawn:Ritual'], [['Omen of Light', true], ['Omen of Gambling', true]]], 'app aberto de novo: abre nos favoritos, e os que ficaram sem preço continuam na lista');
  next.state.toggleFav(next.table.rows()[0]);
  same(next.table.rows().map((r) => r.name), ['Omen of Gambling'], 'tirar a estrela tira da lista');
}

// ---------- Gamble ----------
// A tab inside the screen: opened with its effect run, as Angular does.
async function openPart(Part) {
  const from = effects.length;
  const part = new Part();
  for (const run of effects.slice(from)) run(() => undefined);
  await part.ngOnInit();
  await settle();
  return part;
}
{
  const on = (name, base, value) => [`${name} ${base}`, line(name, value, { base })];
  const uniques = {
    UniqueArmours: [on('Temporalis', 'Silk Robe', 699), on('Cloak of Flame', 'Silk Robe', 0.04), on('Loreweave', 'Ornate Ringmail', 5), on('Morior Invictus', 'Grand Regalia', 4)],
    UniqueAccessories: [on('The Gnashing Sash', 'Wide Belt', 274), on('Headhunter', 'Heavy Belt', 240), on('Mageblood', 'Utility Belt', 100), on('Ingenuity', 'Utility Belt', 120)],
    UniqueWeapons: [on("Runeseeker's Call", 'Runic Fork', 300), on("Atziri's Contempt", 'Pronged Spear', 8)],
    UniqueJewels: [on('From Nothing', 'Diamond', 30)],
  };
  const { state, ready } = open();
  await ready;
  main.ninja = (l, k) => ({ ok: true, data: { at: now, rates: { exalted: 200 }, unpriced: {}, lines: Object.fromEntries(uniques[k] ?? []) } });
  state.mode.set('gamble');
  const gamble = await openPart(EconomyGambleComponent);
  same(gamble.rows().map((r) => [r.base, r.best, r.uniques[0].name]), [['Heavy Belt', 240, 'Headhunter'], ['Utility Belt', 100, 'Mageblood'], ['Silk Robe', 0.04, 'Cloak of Flame']], 'gamble: único que só cai de um chefe não conta, e base que não cai branca não aparece');
  same(gamble.rows().find((r) => r.base === 'Utility Belt').uniques.some((u) => u.name === 'Ingenuity'), false, 'gamble: nem como "+1 outro"');
}

// ---------- Pelo nome ----------
{
  const { ready } = open();
  await ready;
  const byName = await openPart(EconomyBynameComponent);
  const found = (text) => (byName.text.set(text), byName.suggestions().map((p) => p.name));
  same([found('ancient mail'), found('heavy belt')], [[], ['Heavy Belt']], 'pelo nome: base que só existe em um único não é sugerida para comprar');
}
for (const [lang, own, none] of [['pt-BR', 'As rolagens mudam o preço. Para o seu item, use o F2.', 'As rolagens mudam o preço. Para o seu item, veja o preço dentro do jogo.'], ['en', 'Rolls change the price. For your own item, use F2.', 'Rolls change the price. For your own item, check the price in the game.']]) {
  await open({ lang }).ready;
  const byName = new EconomyBynameComponent();
  const note = (priceCheck, enabled) => (config.update((c) => ({ ...c, hotkeys: { priceCheck }, price: { ...c.price, enabled } })), byName.rollsNote());
  same([note('F2', true), note('', true), note('F2', false)], [own, none, none], `pelo nome: manda usar a tecla de preço do jogador, se ela funciona (${lang})`);
}

{
  await open().ready;
  const byName = new EconomyBynameComponent();
  const start = async (pick, cur, max) => {
    byName.openWatch(pick);
    byName.watchCur.set(cur);
    byName.watchMax.set(max);
    await byName.startWatch(pick);
    return watched.splice(0).map(([league, { query }, name, limit]) => [league, name, query.type, query.filters.type_filters.filters.rarity.option, query.filters.trade_filters?.filters.price, limit]);
  };
  const unique = { name: 'Headhunter', base: 'Heavy Belt', row: { kind: 'UniqueAccessories', id: 'hh', name: 'Headhunter', base: 'Heavy Belt', div: 240, ex: 48000 } };
  const base = { name: 'Silk Robe', base: 'Silk Robe', row: null };
  same(await start(unique, 'divine', '2,5'), [['Dawn', 'Headhunter', 'Heavy Belt', 'unique', { option: 'divine', max: 2.5 }, { amount: 2.5, currency: 'divine' }]], 'pelo nome: vigiar um único pede ao site só até o preço que o jogador escreveu');
  same(await start(base, 'exalted', '40'), [['Dawn', 'Silk Robe', 'Silk Robe', 'normal', { option: 'exalted', max: 40 }, { amount: 40, currency: 'exalted' }]], 'pelo nome: vigiar uma base também');
  same([await start(base, 'exalted', ''), await start(base, 'exalted', '0'), byName.watchMsg().bad], [[], [], true], 'pelo nome: sem um preço válido nenhuma busca começa');
}

// ---------- Hourly history ----------
{
  const { screen, state, hist, ready } = open({ tab: 'rates' });
  await ready;
  await settle();
  const texts = (id) => hist.price(hist.byId().get(id)?.p ?? 0, id).text;
  same([texts('omen'), texts(DIVINE), hist.name('omen'), hist.byId().get('omen').s], ['4', '200', 'Presságio da Luz', [3, 3, 4]], 'cotações: valor em Divine com o Divine de cada dia, e o próprio Divine em Exalted');
  same(screen.status().text, 'Atualizado há 10 min', 'a idade é a do arquivo publicado');
  const loads = () => asked.filter(([n]) => n === 'history').length;
  now += 5 * MIN;
  screen.setMode('currency');
  screen.setMode('flip');
  same(loads(), 1, 'trocar de aba em menos de 10 min não baixa de novo');
  main.history = () => ({ ok: true, data: history('Dawn', { updated: new Date(now - 15 * MIN).toISOString() }) });
  screen.refresh();
  await settle();
  same([loads(), screen.status().text], [2, 'Já está em dia\nNúmeros novos em até 60 min'], 'Atualizar com o mesmo arquivo: diz quando vem o próximo');
  main.history = () => ({ ok: false, error: 'fora' });
  screen.refresh();
  await settle();
  same([screen.status().tone, hist.items().length, hist.failed()], ['bad', 2, true], 'falhou: avisa e os números de antes ficam');

  const slow = { Dawn: later(), Standard: later() };
  main.history = async (l) => (await slow[l].wait, { ok: true, data: history(l) });
  screen.refresh();
  void screen.setLeague('Standard');
  same(hist.summary(), null, 'trocou de liga: os números da outra somem');
  slow.Dawn.open();
  await settle();
  same([hist.summary(), hist.busy()], [null, true], 'a resposta atrasada da liga de antes não aparece, e a nova já está vindo');
  slow.Standard.open();
  await settle();
  same([hist.summary().league, state.league(), hist.divEx(), hist.busy()], ['Standard', 'Standard', 50, false], 'e entram os números da liga escolhida');
  main.history = () => Promise.reject(new Error('IPC'));
  await throwsNot(() => screen.setLeague('Dawn'), 'histórico que não responde');
  await settle();
  same([hist.busy(), hist.failed(), hist.summary()], [false, true, null], 'histórico fora numa liga nova: avisa, sem mostrar a outra liga');
}

// ---------- Flip: rows and average price ----------
{
  const pair = (item, cur, buy, sell, more = {}) => ({ item, cur, buy, sell, m: 0.1, vh: 60, vx: 900, hits: 20, seen: 24, conf: 4, ...more });
  const pairs = [pair(DIVINE, EXALTED, 180, 220), pair('novo', DIVINE, 1, 2), pair('omen', DIVINE, 3, 5)];
  const loops = [{ steps: [EXALTED, 'omen', DIVINE, EXALTED], amounts: [100, 0.2, 0.6, 110], gain: 0.1, conf: 4 }];
  const { hist, ready } = open({ tab: 'flip', answers: { history: (l) => ({ ok: true, data: history(l, { pairs, loops }) }) } });
  await ready;
  await settle();
  const flip = new EconomyFlipComponent();
  same(flip.pairs().map((p) => p.item), [DIVINE, 'novo', 'omen'], 'a ordem de sempre é a do arquivo');
  same(flip.loops().map((l) => l.amounts.every(Number.isInteger)), [true], 'voltas: a lista mostra só quantidades inteiras');
  // The average only shows between the two ends of the hour.
  same([hist.pairAverage(pairs[0]), hist.pairAverage(pairs[2]), hist.pairAverage(pair(DIVINE, EXALTED, 210, 220))], [200, 4, null], 'preço médio só quando fica entre o menor e o maior');
}

// ---------- Columns of Flip and Rates ----------
{
  const html = (f) => fs.readFileSync(path.join(ROOT, `renderer/src/web/economy/economy-${f}.component.html`), 'utf8');
  const margin = html('flip').split("@case ('loops')")[0];
  same([...margin.matchAll(/<th[^>]*>\{\{ '([\w.]+)'/g)].map((m) => m[1]), ['eco.item', 'eco2.flip.buyAt', 'eco2.flip.sellAt', 'eco2.flip.gain', 'eco2.flip.margin', 'eco2.volume', 'eco2.confidence'], 'margem: compra, venda, ganho, margem e volume, sem ouro');
  same([margin.includes('h.num(p.vh)'), html('rates').includes('h.num(r.vh)')], [true, true], 'volume por hora em unidades no Flip e nas Cotações');
}

for (const [lang, now8d, now20h, live] of [['pt-BR', 'Última troca há 8 dias', 'Última troca há 20 h', 'Agora'], ['en', 'Last trade 8 days ago', 'Last trade 20 h ago', 'Now']]) {
  const { hist, ready } = open({ tab: 'rates', lang });
  await ready;
  await settle();
  // `at` is the start of the hour of the last trade.
  const at = (hours) => ({ at: now / 1000 - (hours + 1) * 3600 });
  same([hist.whenText(at(8 * 24)), hist.whenText(at(20)), hist.whenText({ at: null })], [now8d, now20h, live], `cotações: item parado diz há quanto tempo foi a última troca (${lang})`);
  same([hist.num(0), hist.num(0.04), hist.num(2.4)], ['0', '<1', '2'], `cotações: pouco volume não vira 0 (${lang})`);
}
{
  const EXALTED = 'Metadata/Items/Currency/CurrencyAddModToRare';
  const loops = [{ steps: [EXALTED, 'omen', DIVINE, EXALTED], amounts: [100, 0.125, 0.52, 104], gain: 0.04, conf: 4 }];
  const items = [...history('Dawn').items, { id: EXALTED, n: 'Exalted Orb', c: 'Currency', img: '', p: 1, c24: null, c7: null, c30: null, s: [], sv: [] }];
  const { hist, ready } = open({ tab: 'flip', answers: { history: (l) => ({ ok: true, data: history(l, { items, loops }) }) } });
  await ready;
  await settle();
  const panel = new EconomyFlipLoopComponent();
  panel.loop.set(hist.loops()[0]);
  same([panel.steps().map((s) => [s.give, s.get]), panel.gain(), panel.stakeDiv()], [[[5600, 7], [7, 29], [29, 5800]], 200, 28], 'voltas: cada passo em itens inteiros, com o começo também em Divine');
}

done();
