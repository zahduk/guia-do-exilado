// Usage: npm run test:price-screens
// The price check and item windows: the number filters stay on screen while the player types, and the Portuguese lists are read before the first item.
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
  '../header/item-title.component': 'ItemTitleComponent',
  './num-field.component': 'NumFieldComponent',
  './action-bar/action-bar.component': 'ActionBarComponent',
  './filters/stat-list.component': 'StatListComponent',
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
    '../background/config.service': { ConfigService },
    '../background/data.service': { DataService },
    '../background/icons.service': { IconsService },
    '../../background/icons.service': { IconsService },
    '../builds/follow/card/follow-gem-data': { FollowGemData },
    '../builds/follow/follow-art.service': { FollowArtService },
    '../i18n/i18n': { I18n, TPipe: class {} },
    '../../i18n/i18n': { I18n, TPipe: class {} },
    './item-art.service': { ItemArtService },
    '../map-check/map-info.service': { MapInfoService },
    './trade/price-data.service': { PriceDataService },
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
provide(ConfigService, { config: () => ({ price: { listing: 'securable', bestMods: false }, itemInfo: {} }) });
provide(DataService, { namesMode: names });
for (const service of [FollowArtService, FollowGemData, IconsService, ItemArtService]) provide(service, { load: async () => undefined });
provide(MapInfoService, {});
provide(I18n, { t: (k) => k, locale: () => 'pt-BR' });
provide(PriceDataService, { ...EMPTY_DATA, augments: async () => [] });
const none = () => undefined;
provide(PriceService, {
  prepare: async () => null,
  run: async () => undefined,
  reset: none,
  syncLeague: none,
  loadAugmentPrices: async () => new Map(),
  league: () => '',
  busy: () => false,
});

const web = '../renderer/src/web/';
const { ItemLangService } = await import(web + 'item-check/item-lang.service.ts');
const { GameTextService } = await import(web + 'price-check/game-text.service.ts');
const { PriceCheckState } = await import(web + 'price-check/price-check.state.ts');
const { PriceCheckComponent } = await import(web + 'price-check/price-check.component.ts');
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

// ---------- Portuguese lists ready before the first item ----------
{
  start('pt');
  new PriceCheckComponent();
  await settle();
  t.same(indexes, 1, 'preço: o índice das listas é feito com a janela escondida, e não na primeira consulta');
  t.same(inject(GameTextService).stat('+50 to maximum Life', LIFE), '+50 de vida máxima', 'preço: as linhas já saem em português na primeira consulta');
  t.same(indexes, 1, 'preço: e é feito uma vez só');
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
