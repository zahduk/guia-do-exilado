// Usage: npm run test:price-check
// Price check from the copied item to the search the site gets, the number fields on the card and the listing's item in Portuguese.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT, collector, installTsHarness, provide } from './fixtures/test-harness.mjs';

const { same, done } = collector('checagem de preço');

// The app's own data files; anything else is a file that does not exist.
globalThis.fetch = async (url) => {
  const file = path.join(ROOT, 'renderer', 'public', ...String(url).split('/'));
  return { ok: fs.existsSync(file), status: 404, json: async () => JSON.parse(fs.readFileSync(file, 'utf8')) };
};

// The part of the site lists these items use, written as the site does.
const siteStats = (type, list) => ({ id: type, entries: list.map(([stat, text]) => ({ id: `${type}.${stat}`, type, text })) });
const EN = {
  stats: [
    siteStats('explicit', [
      ['stat_681332047', '#% increased Attack Speed'],
      ['stat_210067635', '#% increased Attack Speed (Local)'],
      ['stat_3299347043', '# to maximum Life'],
    ]),
    siteStats('enchant', [
      ['stat_210067635', '#% increased Attack Speed (Local)'],
      ['stat_3299347043', '# to maximum Life'],
      ['stat_2954116742|1', 'Allocates Grit'],
      ['stat_2954116742|2', 'Allocates Sniper'],
      ['stat_2954116742|3', 'Allocates Ruin'],
      ['stat_2954116742|9609', "Allocates Prospero's Pact"],
      ['stat_2954116742|27417', 'Allocates Explosives Expert'],
      ['stat_2954116742|37742', 'Allocates Shuriken '],
      ['stat_2954116742|1155', 'Allocates Devastation'],
      ['stat_2954116742|48006', 'Allocates Devastation'],
    ]),
  ],
  items: [{ id: 'weapon', entries: [{ type: 'Crude Bow' }] }],
  static: [{ id: 'Currency', entries: [{ id: 'divine', text: 'Divine Orb' }] }],
};
const PT = {
  ...EN,
  stats: [
    siteStats('explicit', [
      ['stat_681332047', 'Velocidade de Ataque aumentada em #%'],
      ['stat_3299347043', '# de vida máxima'],
    ]),
    // Two passives with one name in Portuguese; only Sniper takes a costly oil.
    siteStats('enchant', [
      ['stat_2954116742|1', 'Atribui Sede de Poder'],
      ['stat_2954116742|2', 'Atribui Sede de Poder'],
      ['stat_2954116742|3', 'Atribui Ruína'],
    ]),
  ],
};
const searches = [];
const opened = [];
const bridge = {
  isElectron: true,
  files: { openExternal: async (url) => opened.push(url) },
  price: {
    data: async () => ({ ok: true, data: EN }),
    statsPt: async () => ({ ok: true, data: PT }),
    leagues: async () => ({ ok: true, data: { list: [{ id: 'Standard', text: 'Standard' }], suggested: 'Standard' } }),
    ninja: async () => ({ ok: false, error: 'offline' }),
    search: async (_league, query) => (searches.push(query), { ok: true, data: { id: 'q', total: 0, result: [] } }),
    tip: () => undefined,
    logUnmatched: () => undefined,
  },
};

class ConfigService {}
class I18n {}
class IconsService {}
class FollowArtService {}
class FollowGemData {}
const shared = {
  'background/config.service': { ConfigService },
  'background/bridge': { bridge },
  'background/icons.service': { IconsService },
  'i18n/i18n': { I18n, TPipe: class {} },
};
installTsHarness({
  virtual: {
    './config.service': { ConfigService },
    './bridge': { bridge },
    ...Object.fromEntries(
      Object.entries(shared).flatMap(([file, m]) => [
        ['../' + file, m],
        ['../../' + file, m],
      ]),
    ),
    '../builds/follow/follow-art.service': { FollowArtService },
    '../builds/follow/card/follow-gem-data': { FollowGemData },
    '../header/item-title.component': { ItemTitleComponent: class {} },
    './num-field.component': { NumFieldComponent: class {} },
    '../filters/num-field.component': { NumFieldComponent: class {} },
    '../../ui/icon.component': { IconComponent: class {} },
  },
});
// Names these files import that the harness does not have.
Object.assign(globalThis.__harnessModules['@angular/core'], { Pipe: null, Directive: null, HostListener: null, AfterViewInit: null, OnDestroy: null });

const { inject } = await import('@angular/core');
const web = '../renderer/src/web/';
const { DataService } = await import(web + 'background/data.service.ts');
const { TradeSiteService } = await import(web + 'background/trade-site.service.ts');
const { ItemLangService } = await import(web + 'item-check/item-lang.service.ts');
const { GameTextService } = await import(web + 'price-check/game-text.service.ts');
const { PriceDataService } = await import(web + 'price-check/trade/price-data.service.ts');
const { PriceService } = await import(web + 'price-check/trade/price.service.ts');
const { PriceCheckState } = await import(web + 'price-check/price-check.state.ts');
const { ItemFiltersComponent } = await import(web + 'price-check/filters/item-filters.component.ts');
const { ActionBarComponent } = await import(web + 'price-check/action-bar/action-bar.component.ts');
const { AugmentEditorComponent } = await import(web + 'price-check/item-editor/augment-editor.component.ts');
const { StatListComponent } = await import(web + 'price-check/filters/stat-list.component.ts');
const { toTip } = await import(web + 'price-check/trade/price-tip.ts');

const config = {
  ui: { lang: 'pt-BR', gameNames: 'en' },
  price: { league: '', exact: false, listing: 'online', coreCurrency: 'exalted', accountName: '', bestMods: false, defaultAll: false },
};
provide(ConfigService, { config: () => config, patch: (key, values) => Object.assign(config[key], values) });
provide(I18n, { t: (k) => k, lang: () => 'pt-BR' });
for (const token of [IconsService, FollowArtService, FollowGemData]) provide(token, { load: async () => undefined });
for (const Service of [DataService, TradeSiteService, ItemLangService, GameTextService, PriceDataService, PriceService, PriceCheckState]) provide(Service, new Service());

const item = (cls, name, base, ...sections) => [`Item Class: ${cls}\nRarity: Rare\n${name}\n${base}`, ...sections].join('\n--------\n');
const state = inject(PriceCheckState);
// The modifiers the last search counts, as the site gets them.
const searched = () => (searches.at(-1)?.query.stats ?? []).flatMap((g) => g.filters.filter((f) => !f.disabled).map((f) => f.id));
const check = (text) => {
  searches.length = 0;
  return state.start(text);
};

// --- Attack speed: the site has one text for every item and one "(Local)", of weapons; as a corruption, only the second
{
  const bow = (...mods) => item('Bows', 'Dread Nock', 'Crude Bow', 'Item Level: 60', ...mods);
  // Regression: the corruption's attack speed was not found on the site, so the search ignored it.
  await check(bow('{ Corruption Enhancement — Attack, Speed }\n7(6-8)% increased Attack Speed', 'Corrupted'));
  same([searched(), state.plan()?.unmatched], [['enchant.stat_210067635'], []], 'velocidade de ataque da corrupção entra na busca');

  await check(bow('{ Suffix Modifier "of Skill" (Tier: 3) — Attack, Speed }\n12(11-13)% increased Attack Speed'));
  for (const s of state.plan()?.stats ?? []) s.enabled = /Attack Speed/.test(s.text);
  state.touch();
  await state.search();
  same(searched(), ['explicit.stat_681332047', 'explicit.stat_210067635'], 'velocidade de ataque comum: marcada, a busca aceita os dois textos do site');
}

// --- Anointed amulet copied in Portuguese: the name of two passives searches both
{
  const amulet = (passive, ...more) => [`Classe do Item: Amuletos\nRaridade: Raro\nLaço Sombrio\nAmuleto Solar`, 'Nível do Item: 80', `{ Melhoria }\nAtribui ${passive} — Valor não escalável`, ...more].join('\n--------\n');
  const anoint = () => state.plan()?.stats.filter((s) => s.tag === 'enchant').map((s) => [s.text, s.enabled, !!s.hidden]);
  await check(amulet('Sede de Poder'));
  same([anoint(), searched()], [[['Allocates Grit', true, false]], ['enchant.stat_2954116742|1', 'enchant.stat_2954116742|2']], 'unção com o nome de duas passivas: a busca aceita as duas, e a cara conta no preço');
  await check(amulet('Ruína'));
  same([anoint(), searched()], [[['Allocates Ruin', false, true]], []], 'unção barata de nome único continua fora da busca');
  await check(item('Amulets', 'Dread Knot', 'Solar Amulet', 'Item Level: 80', '{ Enhancement }\nAllocates Sniper — Unscalable Value'));
  same(searched(), ['enchant.stat_2954116742|2'], 'item em inglês: só a passiva dele');

  const english = (passive) => item('Amulets', 'Dread Knot', 'Solar Amulet', 'Item Level: 80', `{ Enhancement }\nAllocates ${passive} — Unscalable Value`);
  await check(english('Explosives Expert'));
  same([anoint(), searched()], [[['Allocates Explosives Expert', true, false]], ['enchant.stat_2954116742|27417']], 'unção da 1.0 que leva Isolation já entra marcada');
  // Devastation is two passives, both cheap.
  for (const passive of ["Prospero's Pact", 'Shuriken', 'Devastation']) {
    await check(english(passive));
    same([anoint(), searched()], [[[`Allocates ${passive}`, false, true]], []], `${passive} é uma unção barata: fica fora da busca`);
  }
  await new ItemFiltersComponent().togglePreset();
  same([state.plan()?.preset, anoint(), searched()], ['base', [['Allocates Devastation', false, true]], []], 'e também fora da busca pela base');
  await check(`${english('Devastation')}\n--------\nCorrupted`);
  for (const s of state.plan()?.stats ?? []) s.enabled = true;
  state.touch();
  await state.search();
  same([anoint(), searched()], [[['Allocates Devastation', true, false]], ['enchant.stat_2954116742|1155', 'enchant.stat_2954116742|48006']], 'amuleto corrompido em inglês, marcado: o nome é de duas passivas, e a busca aceita as duas');
}

// --- Number fields of the card (item level, quality, sockets, required level)
{
  const card = new ItemFiltersComponent();
  const fields = () => card.numChips().map((c) => c.key);
  const bow = (...more) => item('Bows', 'Dread Nock', 'Crude Bow', ...more, '{ Prefix Modifier "Hale" (Tier: 9) — Life }\n+12(10-19) to maximum Life');
  await check(bow('Quality: +10% (augmented)', 'Requires: Level 60', 'Sockets: S S ', 'Item Level: 72'));
  const all = ['ilvl', 'quality', 'sockets', 'reqLevel'];
  same(fields(), all, 'os campos vêm do item');
  // Regression: a field cleared to type another number left the card.
  card.setNum('quality', { min: null });
  card.setNum('sockets', { min: 0 });
  card.setNum('reqLevel', { max: null });
  same(fields(), all, 'campo apagado ou com 0 continua no cartão');
  await card.togglePreset();
  same([state.plan()?.preset, fields()], ['base', ['ilvl', 'quality', 'sockets']], 'busca pela base: o nível exigido não vale para ela e sai do cartão');
  await card.togglePreset();
  same([state.plan()?.preset, fields()], ['pseudo', all], 'de volta à busca pelos mods, ele volta');
  await check(bow('Item Level: 80'));
  same(fields(), ['ilvl'], 'outro item: só os campos dele');
}

// --- Runes that only fit the three shield classes of 1.0
{
  const editor = new AugmentEditorComponent();
  editor.augKind.set('idol');
  await editor.toggleAug();
  const offers = async (cls) => {
    await check(item(cls, 'Dread Ward', 'Test Base', 'Sockets: S ', 'Item Level: 80'));
    return ['Ox Idol', 'Idol of Silk'].filter((name) => editor.augRows().some((r) => r.name === name));
  };
  for (const cls of ['Tower Shields', 'Crest Shields', 'Targes']) same(await offers(cls), ['Ox Idol', 'Idol of Silk'], `${cls}: o editor de runas oferece os ídolos de escudo`);
  same(await offers('Helmets'), [], 'e não em elmos');
}

// --- Exact and broad
const bar = new ActionBarComponent();
const settle = () => new Promise((r) => setTimeout(r));
// 225 of Physical DPS, that could have been 196.
const physBow = item('Bows', 'Dread Nock', 'Crude Bow', 'Quality: +20% (augmented)\nPhysical Damage: 100-200 (augmented)\nAttacks per Second: 1.50', 'Item Level: 60', '{ Prefix Modifier "Serrated" (Tier: 7) — Damage, Physical, Attack }\n60(40-64)% increased Physical Damage', '{ Prefix Modifier "Hale" (Tier: 9) — Life }\n+12(10-19) to maximum Life');
const askedDps = () => searches.map((q) => q.query.filters.equipment_filters?.filters.pdps?.min);
{
  state.setExact(true);
  const answer = bridge.price.search;
  const held = [];
  bridge.price.search = (league, query) => new Promise((resolve) => held.push(() => resolve(answer(league, query))));
  const first = check(physBow);
  while (!held.length) await settle();
  state.setExact(false);
  await settle();
  held.forEach((free) => free());
  await first;
  await settle();
  same([askedDps(), state.isExact(), state.dirty()], [[225], false, true], 'Amplo no meio de uma busca: espera o clique em Buscar');
  bridge.price.search = answer;
  await state.search();
  same([askedDps(), state.dirty()], [[225, 202], false], 'e o clique busca com o mínimo menor');
}

// --- The site button follows the filters on screen; the listings keep the search they came from
{
  const list = new StatListComponent();
  const pdps = () => state.plan().stats.find((s) => s.propKey === 'pdps');
  // Without the id of a search (q), the address carries the whole search.
  const inAddress = (url) => (url.endsWith('/q') ? { filters: {} } : JSON.parse(zlib.gunzipSync(Buffer.from(url.split('/').at(-1), 'base64url'))));
  await check(physBow);
  bar.openSite();
  same(opened.splice(0), ['https://pathofexile2.com/trade/search/poe2/Standard/q'], 'filtros sem mudança: o botão Trade abre a busca feita');
  list.setMin(pdps(), '120');
  state.setFilter('ilvl', { enabled: true, min: 50 });
  bar.openSite();
  state.openTrade();
  const [now, before] = opened.splice(0);
  const { filters } = inAddress(now);
  same([filters.equipment_filters?.filters.pdps, filters.type_filters?.filters.ilvl], [{ min: 120 }, { min: 50 }], 'filtros mudados e ainda não buscados: o botão Trade abre os da tela');
  same(before, 'https://pathofexile2.com/trade/search/poe2/Standard/q', 'e o carrinho de cada anúncio, a busca em que ele apareceu');
  list.toggleStat(pdps());
  config.ui.gameNames = 'pt';
  bar.openSite();
  const url = opened.pop();
  same([url.startsWith('https://pathofexile2.com/br/trade/search/poe2/Standard/'), inAddress(url).filters.equipment_filters], [true, undefined], 'DPS desmarcado: fora da busca, e no site em português');
  config.ui.gameNames = 'en';
  await state.search();
  bar.openSite();
  same(opened.splice(0), ['https://pathofexile2.com/trade/search/poe2/Standard/q'], 'depois de buscar de novo, o botão volta à busca feita');
}

// --- What the player types and ticks survives Exact, Broad, the quality and a catalyst
{
  const list = new StatListComponent();
  const line = (re) => state.plan().stats.find((s) => re.test(s.text));
  const ends = (re) => [line(re).min, line(re).max];
  await check(physBow);
  same(ends(/^Physical DPS/), [202, null], 'amplo: o mínimo do item');
  list.setMin(line(/^Physical DPS/), '202');
  state.setExact(true);
  same(ends(/^Physical DPS/), [225, null], 'campo aberto e fechado sem mudar o número: ainda segue o botão');
  list.setMin(line(/^Physical DPS/), '150');
  list.setMax(line(/^Physical DPS/), '400');
  list.setMax(line(/maximum Life/), '15');
  state.setExact(false);
  same([ends(/^Physical DPS/), ends(/maximum Life/)], [[150, 400], [12, 15]], 'mínimo e máximo digitados ficam depois do Amplo');
  bar.setSimQuality(0);
  same([ends(/^Physical DPS/), line(/^Physical DPS/).text], [[150, 400], 'Physical DPS: 187.5'], 'e depois de mudar a qualidade, que só muda o valor do item');
  list.setMin(line(/^Physical DPS/), '');
  state.setExact(true);
  bar.setSimQuality(20);
  same(ends(/^Physical DPS/), [null, 400], 'campo apagado continua vazio');
  while (inject(PriceService).busy()) await settle();
  await state.search();
  same(askedDps().at(-1), undefined, 'e a busca vai sem mínimo');

  const card = new ItemFiltersComponent();
  const total = /total maximum Life/;
  const life = /^\+\d+ to maximum Life/;
  const speed = /Attack Speed/;
  await check(item('Amulets', 'Doom Charm', 'Solar Amulet', 'Item Level: 80', '{ Prefix Modifier "Virile" (Tier: 2) — Life }\n+110(100-119) to maximum Life\n{ Suffix Modifier "of Skill" (Tier: 2) — Attack, Speed }\n12(11-13)% increased Attack Speed'));
  same([line(total).enabled, line(speed).enabled], [true, false], 'colar: começa pelo total de vida');
  list.toggleStat(line(total));
  list.toggleStat(line(speed));
  list.setMin(line(speed), '5');
  card.setNum('ilvl', { min: 75 });
  state.setFilter('corrupted', 'any');
  state.pickCatalyst('life', 20);
  same([line(total).enabled, line(speed).enabled, ends(speed), ends(life)], [false, true, [5, null], [132, null]], 'catalisador: as marcas e o mínimo digitado ficam, e a vida sobe com ele');
  same([state.plan().filters.ilvl, state.plan().filters.corrupted, state.plan().filters.quality], [{ enabled: true, min: 75, max: null }, 'any', { enabled: false, min: 20, max: null }], 'e as escolhas do cartão também');
  state.pickCatalyst('life');
  same([line(total).enabled, ends(speed), ends(life), state.plan().filters.quality.min], [false, [5, null], [110, null], null], 'sem o catalisador, o item volta a ser o dele e as escolhas continuam');
  await card.togglePreset();
  same([state.plan().preset, ends(speed)], ['base', [12, null]], 'a busca pela base tem os filtros dela');
  state.setExact(false);
}

// --- The listing's item next to the results, with the game in Portuguese
{
  const game = inject(GameTextService);
  await inject(DataService).load();
  const listing = (more) => toTip({ typeLine: 'Crude Bow', explicitMods: ['12% increased Attack Speed'], ...more });
  const states = (more) =>
    game
      .tip(listing(more))
      .sections.at(-1)
      .map((l) => l.text);
  const twice = { corrupted: true, doubleCorrupted: true, duplicated: true };
  same(states(twice), ['Twice Corrupted', 'Mirrored'], 'jogo em inglês: o anúncio fica em inglês');
  config.ui.gameNames = 'pt';
  await inject(ItemLangService).load();
  same(states(twice), ['Corrompido Duas Vezes', 'Espelhado'], 'jogo em português: corrompido duas vezes também é traduzido');
  same(states({ corrupted: true }), ['Corrompido'], 'e o corrompido uma vez continua só corrompido');
}

done();
