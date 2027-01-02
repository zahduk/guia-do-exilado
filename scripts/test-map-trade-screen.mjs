// Usage: npm run test:map-trade-screen
// Maps and Regex screens: the marks and profiles of the player, and the search opened on the trade site from them.
// Real services and the real map and relic data; the site, the clipboard and the browser are answered here.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT, collector, installTsHarness, provide, signal } from './fixtures/test-harness.mjs';
import { transpileTs } from './fixtures/transpile-hook.mjs';

const { ok, same, done } = collector('marcas do mapa e busca no trade');
const readJson = (...parts) => JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer', 'public', ...parts), 'utf8'));
globalThis.document = { documentElement: {} };
globalThis.fetch = async (url) => ({ ok: true, json: async () => readJson(...String(url).split('/')) });
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: (k) => void store.delete(k) };
// The notes on screen stay 10 s: that must not keep this test running.
const realTimeout = setTimeout;
globalThis.setTimeout = (fn, ms) => {
  const t = realTimeout(fn, ms);
  if (ms > 50) t.unref();
  return t;
};

const good = (data) => ({ ok: true, data });
const OFFLINE = { ok: false, error: 'sem internet' };
const LEAGUES = good({ list: [{ id: 'Dawn of War', text: 'Dawn of War' }, { id: 'Standard', text: 'Standard' }], suggested: 'Dawn of War' });
const stat = (id, text) => ({ id, text });
const SITE = good({
  stats: [
    { id: 'explicit', entries: [stat('explicit.fire', 'Monsters deal #% of Damage as Extra Fire'), stat('explicit.cold', 'Monsters deal #% of Damage as Extra Cold')] },
    { id: 'desecrated', entries: [stat('desecrated.abyss', 'Abysses spawn #% increased Monsters')] },
    { id: 'sanctum', entries: [stat('sanctum.honour', '#% increased maximum Honour'), stat('sanctum.price', '#% reduced Merchant Prices')] },
  ],
  static: [{ id: 'Currency', entries: [{ id: 'divine', text: 'Divine Orb' }, { id: 'sep', text: '' }, { id: 'mirror', text: 'Mirror of Kalandra', image: '/m.png' }] }],
});
const site = {};
const opened = [];
const copied = [];
// As the app does: a failed answer is repeated for 3 minutes, unless it is told to forget it.
const failed = {};
const answer = (what) => async () => failed[what] ?? (site[what].ok ? site[what] : (failed[what] = site[what]));
const forgetFailures = () => Object.keys(failed).forEach((what) => delete failed[what]);
const bridge = {
  price: { leagues: answer('leagues'), data: answer('data'), forgetFailures, logUnmatched: () => undefined },
  files: { openExternal: async (url) => void opened.push(url) },
  clipboard: { write: async (text) => (copied.push(text), true) },
};
class ConfigService {}
class DataService {}
class IconsService {}
class RegexState {}
installTsHarness({
  virtual: {
    '../background/bridge': { bridge },
    './bridge': { bridge },
    '../background/config.service': { ConfigService },
    '../background/data.service': { DataService },
    '../background/icons.service': { IconsService },
    '../stash-search/regex.state': { RegexState },
    '../ui/busy.directive': { BusyDirective: class {} },
    '../ui/icon.component': { IconComponent: class {} },
    './regex-item-pic.component': { RegexItemPicComponent: class {} },
    '../ui/select.component': { SelectComponent: class {}, SelectOption: class {} },
    '../ui/click-outside.directive': { ClickOutsideDirective: class {} },
    '../ui/menu-pos': { MenuPos: class {}, NO_MENU_POS: {}, menuLeft: () => 0, menuPosFor: () => ({}) },
  },
});
transpileTs();
const core = globalThis.__harnessModules['@angular/core'];
Object.assign(core, { Pipe: () => () => undefined, HostListener: () => () => undefined, Injector: class {}, afterNextRender: () => undefined });
provide(core.DestroyRef, { onDestroy: () => undefined });
const web = '../renderer/src/web/';
const { I18n } = await import(web + 'i18n/i18n.ts');
const { CURRENT_WAYSTONE_MODS, MAP_PROP_MODS } = await import(web + 'map-check/map-mods-pt.ts');
const { MapInfoService } = await import(web + 'map-check/map-info.service.ts');
const { WaystoneTradeService } = await import(web + 'map-check/waystone-trade.service.ts');
const { MapsState } = await import(web + 'map-check/maps.state.ts');
const { MapsActionsComponent } = await import(web + 'map-check/maps-actions.component.ts');
const { ModRegexStore } = await import(web + 'stash-search/mod-regex.store.ts');
const { ModTradeService } = await import(web + 'stash-search/mod-trade.service.ts');
const { RegexSearchPanelComponent } = await import(web + 'stash-search/regex-search-panel.component.ts');
const { emptySelection } = await import(web + 'stash-search/mod-selection.ts');
const { parseItem } = await import('../renderer/src/parser/item-parser.ts');

// Same list as data.service.ts: the properties, then the mods of the game.
const MODS = [...MAP_PROP_MODS.map((p) => ({ id: p.id, type: 'props', patterns: [], prop: p.key, legacy: p.legacy })), ...readJson('data', 'map-mods.json').mods.map((m) => ({ ...m, legacy: m.id !== '000' && !CURRENT_WAYSTONE_MODS.has(m.id) }))];
const config = signal(null);
const patch = (k, v) => config.update((c) => ({ ...c, [k]: { ...c[k], ...v } }));
provide(ConfigService, { config, patch, update: config.update });
provide(DataService, { mapMods: () => MODS, namesMode: () => config().ui.gameNames });
provide(IconsService, { get: () => '' });
provide(RegexState, { flash: () => undefined });

// The app opened with these settings (what is in localStorage stays).
function open({ lang = 'pt-BR', gameNames = 'en', league = '', leagues = LEAGUES, data = SITE, mapInfo = {} } = {}) {
  config.set({
    ui: { lang, gameNames },
    price: { league, listing: 'securable' },
    regex: { saved: [] },
    mapInfo: { ranks: {}, hidden: {}, profile: 'Padrão', profiles: {}, interest: {}, mins: {}, farmProfile: 'Currency', farmProfiles: {}, ...mapInfo },
  });
  Object.assign(site, { leagues, data });
  forgetFailures();
  opened.length = copied.length = 0;
  for (const S of [I18n, MapInfoService, WaystoneTradeService, MapsState, ModRegexStore, ModTradeService]) provide(S, new S());
  return { maps: core.inject(MapInfoService), trade: core.inject(WaystoneTradeService), screen: core.inject(MapsState), mods: core.inject(ModTradeService), buttons: new MapsActionsComponent() };
}
// Monsters with extra fire or cold damage, more monsters from Abysses, and a mod that waystones no longer have.
const [FIRE, COLD, ABYSS, OLD] = ['026', '027', '303', '004'];
// What the site reads from the link.
function searched(url) {
  const [, league, code] = /\/poe2\/([^/]+)\/(.+)$/.exec(url);
  const query = JSON.parse(zlib.gunzipSync(Buffer.from(code, 'base64url')).toString('utf8'));
  const q = query.query ?? query;
  return { league: decodeURIComponent(league), status: q.status, stats: Object.fromEntries((q.stats ?? []).map((g) => [g.type, g.filters.map((f) => f.id)])), filters: q.filters };
}

// ---------- Marks ----------
{
  const { maps } = open({ mapInfo: { ranks: { [COLD]: 1, [OLD]: 3 } } });
  for (const id of [FIRE, 'p-rarity']) maps.setMark(id, 'want');
  maps.setMin('rarity', 500);
  same([maps.markOf(FIRE), maps.markOf('p-rarity'), config().mapInfo.mins.rarity], ['want', 'want', 199], 'marcar o que você quer, com o mínimo dentro do que o jogo aceita');
  maps.setMark(FIRE, 'avoid');
  maps.setMark('p-rarity', '');
  same([maps.markOf(FIRE), maps.interest(FIRE), config().mapInfo.mins.rarity], ['avoid', 0, 0], 'evitar troca a marca, e desmarcar uma propriedade esquece o mínimo dela');
  maps.setMark(FIRE, 'want');
  same([maps.markOf(FIRE), maps.interest(FIRE)], ['want', 3], 'e voltar a querer tira o evitar');
  maps.clearMarks();
  same([maps.markOf(FIRE), maps.rank(COLD), maps.rank(OLD)], ['', 1, 3], 'limpar as marcas não mexe no que só o cartão da Pedra-guia usa');
}

// ---------- Profiles: nothing the player marked is lost ----------
{
  const { maps } = open();
  maps.setMark(FIRE, 'avoid');
  maps.createProfile(' Chefes ');
  maps.setMark(COLD, 'avoid');
  maps.setHidden(COLD, true);
  const marks = () => [...[FIRE, COLD].map((id) => maps.markOf(id)), maps.isHidden(COLD)];
  maps.switchProfile('Padrão');
  const first = marks();
  maps.createProfile('Chefes');
  maps.renameProfile('Padrão', 'Chefes');
  maps.switchProfile('Chefes');
  same([first, marks(), maps.profileNames()], [['avoid', '', false], ['avoid', 'avoid', true], ['Chefes', 'Padrão']], 'cada perfil guarda as marcas dele, e um nome repetido não apaga o outro');
  maps.renameProfile('Padrão', 'Seguro');
  maps.deleteProfileNamed('Chefes');
  same([maps.profileNames(), marks()], [['Seguro'], ['avoid', '', false]], 'apagar o perfil em uso abre o que sobrou, com as marcas dele');
  maps.deleteProfileNamed('Seguro');
  same([maps.profileNames(), marks()], [['Seguro'], ['avoid', '', false]], 'o último perfil não é apagado');

  maps.setMark('p-pack', 'want');
  maps.setMin('pack', 30);
  maps.createFarm('Raros', 'rares');
  same([maps.interest('p-monsterRarity'), config().mapInfo.mins], [3, {}], 'perfil do que você quer: o modelo começa com as marcas dele');
  maps.switchFarm('Currency');
  same([maps.interest('p-pack'), config().mapInfo.mins.pack, maps.farmNames()], [3, 30, ['Currency', 'Raros']], 'e voltar traz os mínimos do outro');
  maps.renameFarm('Raros', 'Caça');
  maps.renameFarm('Currency', 'Moedas');
  same([maps.farmNames(), maps.interest('p-pack')], [['Caça', 'Moedas'], 3], 'renomear o perfil em uso, ou outro, não mexe nas marcas');
  maps.deleteFarmNamed('Moedas');
  maps.deleteFarmNamed('Caça');
  same([maps.farmNames(), maps.interest('p-monsterRarity')], [['Caça'], 3], 'renomear e apagar mantém o que sobrou');
}
{
  const { maps } = open({ lang: 'en' });
  maps.setMark(FIRE, 'avoid');
  const shared = maps.exportProfile();
  same([maps.importProfile(shared), maps.importProfile('{"kind":"map-profile","ranks":{"027":9,"026":3,"abc":2},"hidden":null}'), maps.profileNames().length], ['Padrão (2)', 'Imported', 3], 'importar o perfil de um amigo entra com outro nome, sem apagar os seus');
  same([maps.markOf(FIRE), maps.rank(COLD), config().mapInfo.ranks], ['avoid', 0, { [FIRE]: 3 }], 'e só entram as marcas que existem');
  const before = JSON.stringify(config());
  same([maps.exportFarm(), 'nada', '{', 'null', ''].map((t) => maps.importProfile(t)), ['', '', '', '', ''], 'texto que não é um perfil é recusado');
  same(JSON.stringify(config()), before, 'e não muda nada');
  maps.importFarm('{"kind":"farm-profile","name":"Antigo","interest":{"303":2,"p-pack":1,"027":7},"mins":{"pack":40,"rarity":900,"x":1}}');
  same([config().mapInfo.interest, config().mapInfo.mins], [{ [ABYSS]: 3, 'p-pack': 2 }, { pack: 40 }], 'perfil exportado por uma versão antiga entra na escala de hoje');
}

// ---------- The Waystone card and the search text use the marks of the player ----------
const realWaystones = (...files) =>
  files.flatMap((f) => fs.readFileSync(path.join(ROOT, 'scripts/fixtures', f), 'utf8').replace(/\r/g, '').split(/^=====$/m).map((b) => b.trim())).filter((b) => /^(Item Class: Waystones|Classe do Item: Pedras-guia)/.test(b));
const [BLEED, CRIT, ARMOURED] = ['038', '031', '034'];
{
  const { maps } = open();
  const item = parseItem(realWaystones('waystones-en.txt').find((b) => b.includes('Item Rarity: +16%') && b.includes('inflict Bleeding')));
  const card = () => {
    const mp = maps.parse(item);
    return [mp.mods.filter((m) => m.rank >= 2).map((m) => m.id), mp.summary.find((s) => s.prop === 'Item Rarity').ok];
  };
  maps.clearMarks();
  const calm = card();
  maps.setMark(BLEED, 'avoid');
  maps.setMark('p-rarity', 'want');
  maps.setMin('rarity', 50);
  const below = card();
  maps.setMin('rarity', 16);
  same([calm, below, card()], [[[], null], [[BLEED], false], [[BLEED], true]], 'cartão da Pedra-guia: mostra o que você evita e se a raridade chega ao seu mínimo');
}
{
  const { maps, screen } = open({ gameNames: 'pt' });
  const stash = realWaystones('itens-pt.txt', 'itens-pt-21-12.txt');
  // As the game does: every quoted part must be in the item, and one with "!" must not.
  const lit = () => stash.filter((b) => [...screen.search().text.matchAll(/"(!?)([^"]+)"/g)].every(([, not, t]) => new RegExp(t, 'im').test(b) !== !!not)).map(nameOf);
  const nameOf = (b) => b.split('\n')[2];
  for (const [id, line] of [[CRIT, 'Monstros têm uma chance de golpe crítico'], [ARMOURED, 'Monstros são blindados']]) {
    const having = stash.filter((b) => b.includes(line));
    ok(having.length > 0 && having.length < stash.length, `pedras-guia de verdade com e sem "${line}"`);
    maps.clearMarks();
    maps.setMark(id, 'avoid');
    const avoided = lit();
    maps.setMark(id, 'want');
    same([avoided, lit()], [stash.filter((b) => !having.includes(b)), having].map((list) => list.map(nameOf)), `jogo em português: a busca apaga ou acende as pedras-guia com "${line}"`);
  }
}

// ---------- Trade search of the marked waystone ----------
store.set('gde.waystonetrade.v2', JSON.stringify({ tierMin: 15, tierMax: 3, rarity: 'épico', corrupted: 'no', priceMax: -5, priceCurrency: 7 }));
{
  const { maps, trade, screen, buttons } = open({ gameNames: 'pt' });
  same([trade.filters().tierMin, trade.filters().tierMax, trade.filters().rarity, trade.filters().priceMax, trade.filters().priceCurrency], [15, 15, 'any', 0, 'chaos'], 'filtros salvos com valores estragados voltam ao padrão, sem perder os bons');
  for (const id of [ABYSS, 'p-rarity']) maps.setMark(id, 'want');
  maps.setMin('rarity', 60);
  maps.setMark(FIRE, 'avoid');
  await Promise.all([buttons.openTrade(), buttons.openTrade()]);
  same(opened.length, 1, 'dois cliques abrem uma página só');
  const s = searched(opened[0]);
  same([s.league, s.stats, s.filters.map_filters.filters], ['Dawn of War', { count: ['desecrated.abyss'], not: ['explicit.fire'] }, { map_tier: { min: 15, max: 15 }, map_iir: { min: 60 } }], 'o site abre com as suas marcas, na liga atual');
  ok(opened[0].startsWith('https://pathofexile2.com/br/') && s.filters.misc_filters.filters.corrupted.option === 'false', 'em português para quem joga em português, com os filtros salvos');
  same([copied.length, screen.tradeNote().endsWith('Busca aberta no navegador (Dawn of War).'), buttons.busy()], [1, true, false], 'o texto para colar no baú do vendedor vai junto, e a tela diz a liga');
  patch('price', { listing: 'online' });
  maps.setSearchPrefs({ all: true });
  await buttons.openTrade();
  same([searched(opened[1]).status, Object.keys(searched(opened[1]).stats)], [{ option: 'online' }, ['and', 'not']], '"Todos" e o tipo de anúncio das Configurações valem na busca');
  same(trade.currencies().map((c) => c.id), ['divine', 'mirror'], 'as moedas do site aparecem para escolher, sem a linha vazia');
  trade.patchFilters({ tierMin: 10, tierMax: 12 });
  same(open().trade.filters().tierMax, 12, 'e os filtros continuam ao abrir o app de novo');
}
for (const [lang, start] of [['pt-BR', 'Não foi possível'], ['en', 'Could not load']]) {
  const { maps, screen, buttons } = open({ lang, leagues: OFFLINE });
  maps.setMark(ABYSS, 'want');
  await buttons.openTrade();
  same([opened, screen.tradeNote().includes(start), screen.tradeNote().includes('sem internet')], [[], true, true], `mapas: sem saber a liga, avisa em vez de abrir Standard (${lang})`);
}
{
  const { maps, trade, buttons } = open({ league: 'Dawn of War', leagues: OFFLINE, data: OFFLINE });
  maps.setMark(ABYSS, 'want');
  await buttons.openTrade();
  same(opened, [], 'sem os dados do site não abre uma busca sem as suas marcas');
  site.data = SITE;
  await buttons.openTrade();
  same([searched(opened[0]).league, searched(opened[0]).stats], ['Dawn of War', { count: ['desecrated.abyss'] }], 'clicar de novo tenta outra vez, com a liga das Configurações');
  site.leagues = good({ list: [{ id: 'Nova', text: 'Nova' }], suggested: 'Nova' });
  forgetFailures();
  await trade.load();
  same(trade.league(), 'Nova', 'liga salva que acabou dá lugar à atual');
  patch('price', { league: 'Amigos (PL42)' });
  same(trade.league(), 'Amigos (PL42)', 'liga privada, que nunca está na lista, é mantida');
}
for (const [screen, load] of [['Mapas', ({ trade }) => trade.load()], ['Regex', ({ mods }) => mods.load()]]) {
  const app = open();
  await load(app);
  site.leagues = good({ list: [{ id: 'Nova', text: 'Nova' }, { id: 'Standard', text: 'Standard' }], suggested: 'Nova' });
  await load(app);
  await new Promise((r) => setTimeout(r));
  same([app.trade.league(), app.trade.leagues().map((l) => l.id)], ['Nova', ['Nova', 'Standard']], `${screen}: liga nova com o app aberto, abrir a tela de novo já busca nela`);
  app.trade.setLeague('Standard');
  await load(app);
  same(app.trade.league(), 'Standard', `${screen}: a liga escolhida na mão continua`);
}

// ---------- Star button ----------
for (const [lang, own, none] of [['pt-BR', 'Salvar e colocar no F4', 'Salvar e colocar no menu de regex'], ['en', 'Save and add to F4', 'Save and add to the regex menu']]) {
  const { buttons } = open({ lang });
  const titles = (regexMenu) => (patch('hotkeys', { regexMenu }), [buttons.starTitle(), new RegexSearchPanelComponent().starTitle()]);
  same([titles('F4'), titles('')], [[own, own], [none, none]], `a estrela diz a tecla que o jogador escolheu para o menu, ou nenhuma (${lang})`);
}

// ---------- Trade search of a relic from the Regex screen ----------
const relic = { ...emptySelection(), mods: { '#% increased maximum Honour': 20 }, avoid: ['#% reduced Merchant Prices'] };
{
  // Regression: with the league list down, this search opened in Standard with no warning.
  const { mods } = open({ leagues: OFFLINE });
  const r = await mods.open('relic', relic);
  same([r.ok, opened, copied.length], [false, [], 1], 'regex: sem saber a liga não abre Standard, e o texto do baú já fica copiado');
  same(mods.errorText(r.error), 'Não foi possível carregar os dados do site de trade: sem internet', 'com o motivo na tela');
  site.leagues = LEAGUES;
  mods.setPrice({ currency: 'mirror', max: 2 });
  const again = await mods.open('relic', relic);
  const s = searched(opened[0]);
  same([again.ok, again.league, s.league, s.stats], [true, 'Dawn of War', 'Dawn of War', { and: ['sanctum.honour'], not: ['sanctum.price'] }], 'com a internet de volta, abre na liga certa com o que você escolheu');
  same(s.filters.trade_filters.filters.price, { option: 'mirror', max: 2 }, 'e com o preço máximo');
}
{
  const { mods } = open({ league: 'Dawn of War', leagues: OFFLINE });
  same([mods.price(), (await mods.open('relic', relic)).league], [{ currency: 'mirror', min: 0, max: 2, inRegex: true }, 'Dawn of War'], 'o preço fica guardado, e a liga das Configurações vale mesmo sem a lista');
  store.set('gde.regextrade.v1', '{"price":{"currency":5,"min":"x","max":-1}}');
  same(open().mods.price(), { currency: 'chaos', min: 0, max: 0, inRegex: true }, 'preço salvo estragado volta ao padrão');
}
{
  const { mods } = open({ league: 'Dawn of War' });
  mods.setPrice({ currency: 'divine', max: 3 });
  await mods.open('relic', relic);
  ok(copied.at(-1).includes('"(/o|ice) [1-3] d"'), `regex copiada com o preço da tela (${copied.at(-1)})`);
  mods.setPrice({ inRegex: false });
  await mods.open('relic', relic);
  ok(!copied.at(-1).includes('/o|ice'), 'chave desligada: o preço fica só no Trade');
  same(searched(opened.at(-1)).filters.trade_filters.filters.price, { option: 'divine', max: 3 }, 'e o Trade continua com ele');
  await mods.open('relic', relic, { max: 7, currency: 'mirror' });
  ok(copied.at(-1).includes('"(/o|ice) [1-7] mi"'), 'busca salva usa o preço dela na regex');
  same(searched(opened.at(-1)).filters.trade_filters.filters.price, { option: 'mirror', max: 7 }, 'e no Trade');
  mods.openPrice({ max: 7, currency: 'mirror' });
  same(mods.regexPrice(), { max: 7, currency: 'mirror' }, 'abrir para editar traz o preço salvo');
  mods.openPrice(undefined);
  same([mods.regexPrice(), mods.price().max], [null, 7], 'salva sem preço: ele sai da regex e continua no Trade');
  same(open().mods.regexPrice(), { max: 7, currency: 'mirror' }, 'e a escolha do jogador de usar o preço na regex continua guardada');
  mods.setPrice({ currency: 'divine' });
  same([mods.regexPrice(), open().mods.regexPrice()], [null, { max: 7, currency: 'divine' }], 'trocar a moeda depois também não desliga de vez');
  mods.setPrice({ currency: 'mirror' });
  mods.openPrice({ max: 7, currency: 'mirror' });
  mods.setPrice({ inRegex: false });
  same(open().mods.regexPrice(), null, 'desligar na tela fica guardado');
  mods.setPrice({ max: 0 });
  mods.setPrice({ max: 5 });
  same(mods.regexPrice(), { max: 5, currency: 'mirror' }, 'preço novo começa ligado');
  store.set('gde.regextrade.v1', '{"price":{"currency":"chaos","min":0,"max":4}}');
  const old = open().mods;
  same(old.regexPrice(), null, 'preço de antes desta opção não entra na regex sozinho');
  old.setPrice({ currency: 'divine' });
  same(old.regexPrice(), null, 'trocar só a moeda não liga');
  old.setPrice({ max: 8 });
  same(old.regexPrice(), { max: 8, currency: 'divine' }, 'digitar outro valor por cima já entra na regex');
}
{
  store.set('gde.waystonetrade.v2', '{"priceMax":5,"priceCurrency":"chaos"}');
  const { trade } = open();
  same(trade.regexPrice(), null, 'Mapas: preço de antes desta opção também não');
  trade.patchFilters({ priceMax: 8 });
  same(trade.regexPrice(), { max: 8, currency: 'chaos' }, 'Mapas: outro valor já entra na regex');
  trade.patchFilters({ priceInRegex: false });
  same([trade.regexPrice(), open().trade.regexPrice(), trade.filters().priceMax], [null, null, 8], 'Mapas: a chave desligada fica guardada');
}
{
  store.clear();
  const { maps, trade, buttons } = open({ league: 'Dawn of War' });
  maps.setMark(ABYSS, 'want');
  await buttons.openTrade();
  trade.patchFilters({ eightMods: true });
  await buttons.openTrade();
  same(copied[1], copied[0], 'Só com 8 mods: a regex do jogo não muda');
  const ids = opened.map((u) => Object.values(searched(u).stats).flat().includes('pseudo.pseudo_number_of_affix_mods'));
  same([ids, open().trade.filters().eightMods], [[false, true], true], 'a contagem vai para o Trade e a escolha fica guardada');
}
{
  // The page turns the Enter of the name field into a click on what has the focus after it.
  store.clear();
  const { maps } = open();
  const { MapsProfileRowComponent } = await import(web + 'map-check/maps-profile-row.component.ts');
  const html = fs.readFileSync(path.join(ROOT, 'renderer/src/web/map-check/maps-profile-row.component.html'), 'utf8');
  const onEnter = new Function('row', '$event', `with (row) { ${html.match(/\(keydown\.enter\)="([^"]+)"/)[1]} }`);
  let focused = null;
  const dots = { focus: () => (focused = dots), getBoundingClientRect: () => ({}) };
  provide(core.Injector, {});
  provide(core.ElementRef, { nativeElement: { querySelector: (s) => (s === '.dots' ? dots : null) } });
  const row = new MapsProfileRowComponent();
  row.kind.set('avoid');
  const pressEnter = () => {
    let stopped = false;
    onEnter(row, { preventDefault: () => (stopped = true) });
    if (!stopped && focused === dots) row.toggleMenu({ currentTarget: dots });
  };
  row.openForm('new');
  row.patchForm({ text: 'Farm novo' });
  pressEnter();
  same([maps.profileNames().includes('Farm novo'), row.form(), row.menuOpen()], [true, null, false], 'Enter no nome do perfil salva e deixa o menu fechado');
}
done();
