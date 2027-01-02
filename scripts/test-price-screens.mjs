// Usage: npm run test:price-screens
// The price check and item windows: the number filters stay on screen while the player types, and the Portuguese lists are read before the first item.
import { mock } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { EMPTY_DATA } from './item-fixtures.mjs';
import { useAngularResource, useAngularSignals } from './fixtures/angular-signals.mjs';
import { ROOT, collector, installTsHarness, provide } from './fixtures/test-harness.mjs';

const t = collector('janelas de preço e item');
globalThis.document = { body: { classList: { add: () => undefined } } };
let busyFile = '';
globalThis.fetch = async (url) => {
  if (url === busyFile) throw new TypeError('Failed to fetch');
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/public', url), 'utf8')) };
};

// One modifier in the two lists of the trade site.
const LIFE = 'explicit.stat_3299347043';
const lists = (text) => ({ ok: true, data: { items: [], static: [], stats: [{ entries: [{ id: LIFE, text }] }] } });
let downloads = 0;
// Times the index of the Portuguese lists was asked for.
let indexes = 0;
let showItem = null;
// Live searches the price check asked for.
const watched = [];
const bridge = {
  price: {
    data: async () => (downloads++, lists('# to maximum Life')),
    statsPt: async () => (downloads++, lists('# de vida máxima')),
    onShow: () => undefined,
    onMaxHeight: () => undefined,
    tip: () => undefined,
    logUnmatched: () => undefined,
  },
  item: { onShow: (cb) => (showItem = cb) },
  live: { addQuery: async (...sent) => (watched.push(sent), { ok: true, data: {} }) },
};
class ConfigService {}
class DataService {}
class FollowArtService {}
class FollowGemData {}
class I18n {}
class IconsService {}
class ItemArtService {}
class MapInfoService {}
class PriceDataService {}
class PriceService {}
// Components drawn inside the windows: only their templates use them.
const parts = {
  '../menu-room.directive': 'MenuRoomDirective',
  '../../ui/click-outside.directive': 'ClickOutsideDirective',
  '../../ui/icon.component': 'IconComponent',
  '../filters/num-field.component': 'NumFieldComponent',
  '../header/item-title.component': 'ItemTitleComponent',
  './num-field.component': 'NumFieldComponent',
  './action-bar/action-bar.component': 'ActionBarComponent',
  './filters/stat-list.component': 'StatListComponent',
  './filters/add-mod.component': 'AddModComponent',
  './header/item-title.component': 'ItemTitleComponent',
  './header/price-topbar.component': 'PriceTopbarComponent',
  './item-editor/augment-editor.component': 'AugmentEditorComponent',
  './item-editor/catalyst-editor.component': 'CatalystEditorComponent',
  './trade/exchange-header.component': 'ExchangeHeaderComponent',
  './trade/trade-bulk.component': 'TradeBulkComponent',
  './trade/trade-listing.component': 'TradeListingComponent',
  './item-answer.state': 'ItemAnswerState', // comes with "Usar, vender ou deixar?" (#53)
  './item-tiles.component': 'ItemTilesComponent',
  './item-verdict.component': 'ItemVerdictComponent',
};
installTsHarness({
  virtual: {
    '../background/bridge': { bridge },
    '../../background/bridge': { bridge },
    '../background/config.service': { ConfigService },
    '../../background/config.service': { ConfigService },
    '../background/data.service': { DataService },
    '../background/icons.service': { IconsService },
    '../../background/bridge': { bridge },
    '../../background/config.service': { ConfigService },
    '../../background/icons.service': { IconsService },
    '../builds/follow/card/follow-gem-data': { FollowGemData },
    '../builds/follow/follow-art.service': { FollowArtService },
    '../i18n/i18n': { I18n, TPipe: class {} },
    '../../i18n/i18n': { I18n, TPipe: class {} },
    './item-art.service': { ItemArtService },
    '../map-check/map-info.service': { MapInfoService },
    './trade/price-data.service': { PriceDataService },
    '../trade/price-data.service': { PriceDataService },
    './trade/price.service': { PriceService },
    '../trade/price.service': { PriceService },
    ...Object.fromEntries(Object.entries(parts).map(([spec, name]) => [spec, { [name]: class {} }])),
  },
});
const { signal, flush } = useAngularSignals();
const loads = useAngularResource();
// Names the components import and the harness lacks: interfaces, and decorators it takes out.
Object.assign(globalThis.__harnessModules['@angular/core'], { AfterViewInit: null, OnDestroy: null, HostListener: null, Pipe: null });
const { ElementRef, inject } = await import('@angular/core');

const names = signal('');
provide(ElementRef, {});
const price = signal({ listing: 'securable', bestMods: false });
provide(ConfigService, { config: () => ({ price: price(), itemInfo: {} }), patch: (_key, more) => price.update((p) => ({ ...p, ...more })) });
const CLASSES_PT = JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/public/data/names-pt.json'), 'utf8')).classes;
provide(DataService, { namesMode: names, ptName: (en) => CLASSES_PT[en] });
for (const service of [FollowArtService, FollowGemData, IconsService, ItemArtService]) provide(service, { load: async () => undefined });
provide(MapInfoService, {});
provide(I18n, { t: (k) => k, locale: () => 'pt-BR' });
provide(PriceDataService, { ...EMPTY_DATA, augments: async () => [] });
const none = () => undefined;
const searches = [];
provide(PriceService, {
  prepare: async () => null,
  run: async (plan) => void searches.push(plan),
  reset: none,
  syncLeague: none,
  loadAugmentPrices: async () => new Map(),
  league: () => 'Dawn',
  listings: () => [],
  simplified: () => false,
  busy: () => false,
});

const web = '../renderer/src/web/';
const { ItemLangService } = await import(web + 'item-check/item-lang.service.ts');
const { GameTextService } = await import(web + 'price-check/game-text.service.ts');
const { PriceCheckState } = await import(web + 'price-check/price-check.state.ts');
const { PriceCheckComponent } = await import(web + 'price-check/price-check.component.ts');
const { ActionBarComponent } = await import(web + 'price-check/action-bar/action-bar.component.ts');
const { AugmentEditorComponent } = await import(web + 'price-check/item-editor/augment-editor.component.ts');
const { ItemFiltersComponent } = await import(web + 'price-check/filters/item-filters.component.ts');
const { ItemInfoComponent } = await import(web + 'item-check/item-info.component.ts');
const { ItemInfoState } = await import(web + 'item-check/item-info.state.ts');
// Everything faked here answers at once: one turn of the event loop is enough.
const settle = () => (flush(), new Promise((r) => setImmediate(r)));
// The app just opened, with the item and base names in the given language.
const start = (language) => {
  names.set(language);
  downloads = 0;
  indexes = 0;
  const lang = new ItemLangService();
  const { gameDicts } = lang;
  lang.gameDicts = () => (indexes++, gameDicts.call(lang));
  provide(ItemLangService, lang);
  provide(GameTextService, new GameTextService());
  provide(PriceCheckState, new PriceCheckState());
};

const item = (name) => fs.readFileSync(path.join(ROOT, 'scripts/fixtures/items', name), 'utf8');
const openItemWindow = async (language) => {
  start(language);
  provide(ItemInfoState, new ItemInfoState());
  new ItemInfoComponent();
  await settle();
};

// ---------- Number filters of the item ----------
{
  start('en');
  const state = inject(PriceCheckState);
  const filters = new ItemFiltersComponent();
  const chips = () => filters.numChips().map((c) => c.key);
  t.same(chips(), [], 'sem item não há filtro de número');
  await state.start(item('obliterator-bow.txt'));
  t.same([chips(), state.problem()], [['ilvl', 'quality', 'sockets'], null], 'arco: nível do item, qualidade e encaixes');
  filters.setNum('quality', { min: 0 });
  t.same([chips(), state.plan().filters.quality.min], [['ilvl', 'quality', 'sockets'], 0], 'digitar 0 na qualidade não tira o campo da tela');
  filters.setNum('sockets', { min: null });
  filters.setNum('ilvl', { min: null });
  t.same(chips(), ['ilvl', 'quality', 'sockets'], 'apagar o número para digitar outro também não');
  await state.start(item('breach-ring.txt'));
  t.same(chips(), ['ilvl'], 'o item seguinte mostra só os filtros dele');
}

// ---------- Exact and broad ----------
{
  start('en');
  price.update((p) => ({ ...p, exact: true }));
  const state = inject(PriceCheckState);
  await state.start(item('obliterator-bow.txt'));
  const dps = () => state.plan().stats.find((s) => s.enabled && s.min !== null).min;
  const exact = dps();
  searches.length = 0;
  state.setExact(false);
  await settle();
  t.same([searches.length, dps() < exact], [1, true], 'Amplo sem busca rodando: um clique faz uma busca só, pedindo menos');
  price.update((p) => ({ ...p, exact: false }));
}

// ---------- Rune picked for the empty sockets ----------
{
  start('en');
  const state = inject(PriceCheckState);
  provide(PriceDataService, { ...EMPTY_DATA, augments: async () => (await fetch('data/augments.json')).json() });
  const added = async (sockets, ...runes) => {
    const [cls, prop] = runes[0].includes('Soul Core') ? ['Helmets', 'Armour: 100'] : ['Bows', 'Physical Damage: 100-200'];
    await state.start(`Item Class: ${cls}\nRarity: Rare\nDoom Song\nTest Base\n--------\n${prop}\n--------\nSockets: ${sockets} \n--------\nItem Level: 80`);
    const editor = new AugmentEditorComponent();
    state.augOpen.set(false);
    await editor.toggleAug();
    editor.augKind.set(cls === 'Bows' ? 'rune' : 'soulcore');
    for (const name of runes) editor.pickAug(editor.augRows().find((r) => r.name === name));
    return state.plan().stats.filter((s) => s.tag === 'rune').map((s) => [s.tradeId, s.min, s.max, s.enabled, s.text]);
  };
  const LIGHTNING = 'rune.stat_3336890334';
  t.same(await added('S', 'Greater Iron Rune'), [['rune.stat_1509134228', 18, null, true, '18% increased Physical Damage (Greater Iron Rune)']], 'runa num encaixe vazio: o filtro dela com o valor dela');
  t.same((await added('S S', 'Greater Iron Rune'))[0].slice(0, 2), ['rune.stat_1509134228', 36], 'dois encaixes vazios: o dobro');
  t.same((await added('S', 'Greater Storm Rune'))[0], [LIGHTNING, 15.5, null, true, 'Adds 1 to 30 Lightning Damage (Greater Storm Rune)'], 'dano de um número a outro: a média, como o site compara');
  t.same((await added('S S', 'Greater Storm Rune'))[0], [LIGHTNING, 31, null, true, 'Adds 2 to 60 Lightning Damage (Greater Storm Rune)'], 'e o dobro da média com dois encaixes');
  t.same((await added('S', 'Greater Iron Rune', 'Greater Storm Rune')).map((s) => s[0]), [LIGHTNING], 'outra runa troca o filtro');
  t.same(await added('S', 'Greater Storm Rune', 'Greater Storm Rune'), [], 'a mesma de novo tira');

  // Values as the game shows them: life per second, seconds and metres.
  const pick = async (cls, name, kind = 'rune') => {
    await state.start(`Item Class: ${cls}\nRarity: Rare\nDoom Song\nTest Base\n--------\nSockets: S \n--------\nItem Level: 80`);
    const editor = new AugmentEditorComponent();
    editor.augKind.set(kind);
    state.augQuery.set(name);
    editor.pickAug(editor.augRows().find((r) => r.name === name));
    state.augQuery.set('');
    const { tradeId, min, text } = state.plan().stats.find((s) => s.tag === 'rune');
    return [tradeId, min, text];
  };
  t.same(await pick('Body Armours', 'Rebirth Rune'), ['rune.stat_836936635', 0.4, 'Regenerate 0.4% of maximum Life per second (Rebirth Rune)'], 'vida por segundo, não por minuto');
  t.same((await pick('Body Armours', 'Perfect Rebirth Rune'))[1], 0.5, 'e a melhor delas');
  t.same((await pick('Boots', "Guatelitzi's Thesis", 'soulcore')).slice(1), [5, "Lose 5% of maximum Life per second while Sprinting (Guatelitzi's Thesis)"], 'vida perdida por segundo');
  t.same((await pick('Boots', 'Rune of Liberation')).slice(1), [0.3, '0.3 metres to Dodge Roll distance (Rune of Liberation)'], 'distância em metros');
  t.same((await pick('Gloves', 'Carved Majesty')).slice(1), [4, 'Companions gain Onslaught for 4 seconds on Hitting your Marked targets (Carved Majesty)'], 'duração em segundos');
  t.same((await added('S S', "Tacati's Soul Core of Affliction"))[0].slice(0, 3), ['rune.stat_1772929282', -10, null], 'inimigos com -10% de resistência: o valor da runa vai no mínimo');
}

// ---------- Live search of the item on screen ----------
{
  start('en');
  await inject(PriceCheckState).start(item('breach-ring.txt'));
  const bar = new ActionBarComponent();
  bar.watchCur.set('divine');
  for (const typed of ['', '0', 'dez']) {
    bar.watchMax.set(typed);
    await bar.startWatch();
  }
  t.same([watched, bar.watchMsg()], [[], { text: 'live.badPrice', bad: true }], 'busca ao vivo: sem um preço máximo válido nada é ligado');
  bar.watchMax.set('2,5');
  await bar.startWatch();
  const [league, search, , max] = watched[0] ?? [];
  t.same(
    [watched.length, league, search?.query.filters.trade_filters?.filters.price, max, bar.watchMsg()?.text],
    [1, 'Dawn', { option: 'divine', max: 2.5 }, { amount: 2.5, currency: 'divine' }, 'live.started'],
    'busca ao vivo: acompanha os anúncios da liga até o preço digitado, na moeda escolhida',
  );
}

// ---------- Modifiers the player adds to the search ----------
{
  start('en');
  const state = inject(PriceCheckState);
  const added = () => state.plan().stats.filter((s) => s.added).map((s) => s.key);
  const rarity = () => state.plan().filters.rarity.value;
  const mod = (key) => ({ key, kind: 'stat', tradeId: 'explicit.' + key, tag: 'explicit', text: key, value: 1, enabled: true, min: 1, max: null, added: { gen: 1, steps: [], any: { en: '', pt: '' } } });
  await state.start(item('obliterator-bow.txt'));
  const before = state.plan().stats.length;
  t.same([state.canAdd(), added(), state.dirty()], [true, [], false], 'arco: dá para adicionar modificador e nada vem adicionado');
  state.addMod(mod('a'));
  state.addMod(mod('b'));
  t.same([added(), state.plan().stats.length - before, state.dirty()], [['a', 'b'], 2, true], 'entram no fim da lista e a pesquisa espera o clique');
  state.rebuild('base');
  t.same(added(), ['a', 'b'], 'trocar o tipo de busca não tira o que o jogador adicionou');
  const [a] = state.plan().stats.filter((s) => s.added);
  state.changeMod(a, { ...a, min: 5 });
  t.same(state.plan().stats.filter((s) => s.added).map((s) => s.min), [5, 1], 'trocar o tier muda só o mod dele');
  state.removeMod(state.plan().stats.find((s) => s.key === 'a'));
  t.same(added(), ['b'], 'o x tira só o mod dele');
  await state.start(item('obliterator-bow.txt').replace('Rarity: Rare', 'Rarity: Magic'));
  t.same([added(), rarity()], [[], 'magic'], 'o item seguinte começa sem nada adicionado');
  state.addMod(mod('a'));
  t.same(rarity(), 'nonunique', 'item mágico: adicionar um mod deixa de pedir só mágicos');
  state.rebuild('pseudo');
  t.same(rarity(), 'nonunique', 'e continua assim ao refazer os filtros');
  state.removeMod(state.plan().stats.find((s) => s.added));
  t.same(rarity(), 'magic', 'tirar o último volta para a raridade do item');
  state.setFilter('rarity', { enabled: true, value: 'any' });
  state.rarityPicked.set(true);
  state.addMod(mod('a'));
  t.same(rarity(), 'any', 'a raridade que o jogador escolheu fica');
  state.removeMod(state.plan().stats.find((s) => s.added));
  t.same(rarity(), 'any', 'também depois de tirar o mod');
  state.setFilter('rarity', { enabled: true, value: 'magic' });
  state.addMod(mod('a'));
  state.changeMod(state.plan().stats.find((s) => s.added), { ...mod('a'), min: 3 });
  t.same(rarity(), 'magic', 'mesmo sendo a do próprio item, e depois de trocar o tier');
}

// ---------- Number fields, tiers and list of the added modifiers ----------
// The lists ask if the choice came from a click; here it never does.
globalThis.MouseEvent ??= class {};
{
  start('en');
  const state = inject(PriceCheckState);
  await state.start(item('obliterator-bow.txt'));
  const { StatListComponent } = await import(web + 'price-check/filters/stat-list.component.ts');
  const list = new StatListComponent();
  const steps = (...values) => values.map((at) => ({ at, text: { en: String(at), pt: '' } }));
  const mod = (key, extra, at) => ({ key, kind: 'stat', tradeId: 'explicit.' + key, tag: 'explicit', text: key, enabled: true, min: null, max: null, added: { gen: 1, steps: steps(...at), any: { en: '# ' + key, pt: '' } }, ...extra });
  state.addMod(mod('plain', {}, [100, 80]));
  state.addMod(mod('reduced', { lowerBetter: true, hi: -30 }, [-35, -30]));
  const row = (key) => state.plan().stats.find((s) => s.key === key);
  const limits = (key) => [row(key).min, row(key).max];
  list.setMin(row('plain'), '85');
  t.same([limits('plain'), row('plain').tier], [[85, null], 2], 'modificador adicionado: o número digitado é o mínimo e o tier acompanha');
  list.setMax(row('reduced'), '20');
  t.same(limits('reduced'), [null, -20], 'em "reduced", 20 digitado vai como máximo -20');
  list.tierMenu.set('plain');
  list.pickTier(row('plain'), 1);
  t.same([list.tierMenu(), limits('plain')], ['', [100, null]], 'escolher o tier fecha o menu');

  let blurred = 0;
  bridge.price.blur = () => blurred++;
  const { AddModComponent } = await import(web + 'price-check/filters/add-mod.component.ts');
  const picked = [];
  const found = (name) => ({ gen: 1, best: { en: name, pt: '' }, any: { en: name, pt: '' }, steps: [], stat: { kind: 'stat', tradeId: 'explicit.' + name } });
  provide(PriceCheckState, { addable: () => [found('b life'), found('a mana')], addMod: (s) => picked.push(s.text) });
  const add = new AddModComponent();
  add.open.set(true);
  add.first();
  add.query.set('   ');
  add.first();
  t.same([picked, add.open(), blurred], [[], true, 0], 'adicionar: Enter com a busca vazia ou só com espaços não faz nada');
  add.query.set('a');
  add.first();
  t.same([picked, add.open(), blurred], [['a mana'], false, 1], 'adicionar: Enter leva o primeiro da lista, fecha e devolve o teclado ao jogo');
  add.open.set(true);
  add.pick(found('b life'));
  t.same([picked.at(-1), add.open(), blurred], ['b life', false, 2], 'adicionar: escolher com o clique também fecha e devolve o teclado');
}

// ---------- Double click on a list that closes on the first click ----------
{
  const { ignoreSecondClick } = await import(web + 'ui/second-click.ts');
  const { document: page, MouseEvent: Mouse } = globalThis;
  globalThis.MouseEvent = class {
    constructor(clientX, clientY, detail = 1) {
      Object.assign(this, { clientX, clientY, detail, held: false });
    }
    stopPropagation() {
      this.held = true;
    }
    preventDefault() {}
  };
  const listeners = new Map();
  globalThis.document = { addEventListener: (n, fn) => listeners.set(n, fn), removeEventListener: (n) => listeners.delete(n) };
  mock.timers.enable({ apis: ['setTimeout'] });
  const click = (x, y) => {
    const ev = new globalThis.MouseEvent(x, y);
    listeners.get('click')?.(ev);
    return ev.held;
  };
  ignoreSecondClick(new globalThis.MouseEvent(100, 50));
  const soon = [click(103, 50), click(100, 90)];
  mock.timers.tick(500);
  t.same([soon, click(100, 50)], [[true, false], false], 'o segundo clique no mesmo lugar não aperta o que estava embaixo da lista; noutro lugar ou depois, vale');
  ignoreSecondClick(new globalThis.MouseEvent(0, 0, 0));
  ignoreSecondClick();
  t.same(listeners.size, 0, 'escolher pelo teclado não segura nenhum clique');
  mock.timers.reset();
  Object.assign(globalThis, { document: page, MouseEvent: Mouse });
}

// ---------- Typing in a number field ----------
{
  const sent = [];
  const { NumFieldComponent } = await import(web + 'price-check/filters/num-field.component.ts');
  const typed = (value, text, limits = {}) => {
    const field = new NumFieldComponent();
    field.valueChange = { emit: (v) => sent.push(v) };
    field.value.set(value);
    for (const [k, v] of Object.entries(limits)) field[k].set(v);
    const el = { value: text };
    field.commit({ target: el });
    return [el.value, sent.pop()];
  };
  t.same([typed(30, '999', { ceil: 30 }), typed(0, '-5', { ceil: 30 }), typed(20, '25', { ceil: 30 })], [['30', 30], ['0', 0], ['25', 25]], 'qualidade: valor impossível volta para o limite no campo');
  t.same(typed(20, '', { ceil: 30, cleared: 20 }), ['20', null], 'qualidade: apagar volta para a do item');
  t.same([typed(1, '999'), typed(1, '-5', { floor: -9999 }), typed(1, ''), typed(1, 'x')], [['999', 999], ['-5', -5], ['', null], ['1', undefined]], 'os outros campos continuam livres');
}

// ---------- Portuguese lists ready before the first item ----------
{
  start('pt');
  new PriceCheckComponent();
  await settle();
  t.same(indexes, 1, 'preço: o índice das listas é feito com a janela escondida, e não na primeira consulta');
  t.same(inject(GameTextService).stat('+50 to maximum Life', LIFE), '+50 de vida máxima', 'preço: as linhas já saem em português na primeira consulta');
  t.same(indexes, 1, 'preço: e é feito uma vez só');
  t.same(['Quarterstaff', 'Staff', 'Focus', 'Boot'].map((n) => inject(GameTextService).name(n)), ['Bastões', 'Cajados', 'Focos', 'Botas'], 'preço: categoria em português, também nas de plural irregular');
  start('en');
  new PriceCheckComponent();
  await settle();
  const line = inject(GameTextService).stat('+50 to maximum Life', LIFE);
  t.same([downloads, line], [0, '+50 to maximum Life'], 'preço: com os nomes em inglês nada é baixado à toa');

  await openItemWindow('pt');
  t.same([inject(ItemLangService).ready(), indexes], [true, 1], 'item: as listas em português e o índice delas estão prontos antes do primeiro item');
  await openItemWindow('en');
  const en = inject(ItemLangService);
  t.same([en.ready(), downloads], [false, 0], 'item: com os nomes em inglês nada é baixado à toa');
  showItem('Classe do Item: Anéis\nRaridade: Raro\nFoo\nAnel de Rubi');
  await settle();
  t.same(en.ready(), true, 'item: um item copiado em português ainda carrega as listas na hora');

  await openItemWindow('en');
  names.set('pt');
  await settle();
  t.same(inject(GameTextService).label('Evasion Rating'), 'Evasão', 'item: os nomes trocados para português com o app aberto valem no próximo item, mesmo com o jogo em inglês');
}

// ---------- Tiers of the item ----------
{
  await openItemWindow('en');
  const show = async (name) => {
    showItem(item(name));
    await loads();
    const [line] = inject(ItemInfoState).tierView().rows;
    return line.tiers;
  };
  // Regression: after one failed read, every item of that class had no tiers until the app closed.
  busyFile = 'data/craft/Daggers.json';
  t.same(await show('ritual-dagger-corrupted-blood.txt'), null, 'item: tabela da classe ocupada, sem quantos tiers existem');
  busyFile = '';
  t.ok((await show('obsidian-dagger-ambush-bleed.txt')) > 0, 'item: o próximo item da mesma classe já mostra quantos tiers existem');
}

t.done();
