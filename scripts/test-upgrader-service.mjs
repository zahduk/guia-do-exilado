// Usage: npm run test:upgrader-service
// The Upgrader's search as the player uses it: what is asked, for which slot, league and character, and what stays on screen
// when something changes in the middle. Real services; the PoB2 engine and the trade site are answered here.
import fs from 'node:fs';
import path from 'node:path';
import { collector, installTsHarness, provide, signal } from './fixtures/test-harness.mjs';
import { transpileTs } from './fixtures/transpile-hook.mjs';

const { ok, same, done } = collector('busca do Upgrader');
globalThis.document = { documentElement: {} };
globalThis.localStorage = { getItem: () => null, setItem: () => undefined };

const slot = (slot_name, extra = {}) => ({ slot_name, label: slot_name, node_id: null, is_jewel: false, supported: true, equipped: { rarity: 'RARE', name: 'Usado' }, ...extra });
const SLOTS = [slot('Weapon 1'), slot('Helmet'), slot('Ring 1', { equipped: { rarity: 'UNIQUE', name: 'Kalandra’s Touch' } }), slot('Jewel 11', { label: 'Socket 1', node_id: 11, is_jewel: true }), slot('Flask 1', { supported: false }), slot('Amulet', { is_amulet: true })];
const metaOf = (level, slots = SLOTS) => ({ slots, power_stats: [{ stat: 'FullDPS', label: 'Full DPS' }, { stat: 'Life', label: 'Total Life' }], default_weights: [], build_meta: { level } });
const found = (name) => ({ items: [{ id: name }], total: 1 });
const good = (data) => ({ ok: true, data });
const LEAGUES = good({ list: [{ id: 'Dawn', text: 'Dawn' }, { id: 'Standard', text: 'Standard' }], suggested: 'Dawn' });
const OFFLINE = { ok: false, error: 'sem internet' };

// Every call to PoB2 or the site, and its answer; each part changes what it needs.
const site = {};
const sent = [];
const tell = (name) => async (...args) => (sent.push([name, args[0]]), site[name](...args));
const calls = (name) => sent.filter((c) => c[0] === name).map((c) => c[1]);
const answers = (...names) => Object.fromEntries(names.map((n) => [n, tell(n)]));
// As the app does: a failed league list is repeated for 3 minutes, unless it is told to forget it.
let leaguesFailed = null;
const leagues = async () => {
  if (leaguesFailed) return leaguesFailed;
  const r = await tell('leagues')();
  if (!r.ok) leaguesFailed = r;
  return r;
};
let progress = () => undefined;
const bridge = {
  isElectron: true,
  pob: { onStatus: () => () => undefined, status: async () => ({ state: 'idle' }), loadBuild: async (o) => good({ of: o.buildPath, presets: {} }), setPreset: async (o) => good({ of: o.context, presets: {} }) },
  pobTrader: { ...answers('getMeta', 'listSlotMods', 'detectSlot', 'searchUpgrades', 'evaluateUrl'), onProgress: (cb) => (progress = cb) },
  price: { ...answers('authStatus'), leagues, forgetFailures: () => (leaguesFailed = null), data: async () => good({ stats: [], static: [] }), logUnmatched: () => undefined },
};
class ConfigService {}
class DataService {}
class IconsService {}
class ItemLangService {}
class MapInfoService {}
class ItemArtService {}
class PriceDataService {
  augments = async () => ({ 'Perfect Iron Rune': { name: 'Perfect Iron Rune', kind: 'rune', effects: [] } });
}
installTsHarness({
  virtual: {
    './bridge': { bridge },
    '../background/bridge': { bridge },
    './config.service': { ConfigService },
    '../background/config.service': { ConfigService },
    '../background/data.service': { DataService },
    '../background/icons.service': { IconsService },
    '../item-check/item-lang.service': { ItemLangService },
    './map-info.service': { MapInfoService },
    '../item-check/item-art.service': { ItemArtService },
    '../price-check/trade/price-data.service': { PriceDataService },
    '@angular/common': { NgTemplateOutlet: class {} },
    './compare-medal.component': { CompareMedalComponent: class {} },
    '../compare/compare-result.component': { CompareResultComponent: class {} },
    './gear-strip.component': { GearStripComponent: class {} },
    './item-card.component': { ItemCardComponent: class {} },
    '../ui/busy.directive': { BusyDirective: class {} },
    '../ui/icon.component': { IconComponent: class {} },
  },
});
transpileTs();
// The effects run when the test says so, like Angular does after each change.
let effects = [];
const linkedSignal = ({ source, computation }) => {
  let from;
  const kept = signal(undefined);
  const read = () => {
    if (source() !== from) kept.set(computation((from = source())));
    return kept();
  };
  read.set = (v) => (read(), kept.set(v));
  return read;
};
const effect = (fn) => (effects.push(fn), fn());
Object.assign(globalThis.__harnessModules['@angular/core'], { Pipe: () => () => undefined, linkedSignal, effect, resource: () => undefined, model: signal });
const web = '../renderer/src/web/';
const { I18n } = await import(web + 'i18n/i18n.ts');
const { PobService } = await import(web + 'background/pob.service.ts');
const { WaystoneTradeService } = await import(web + 'map-check/waystone-trade.service.ts');
const { PobUpgradeStore } = await import(web + 'upgrader/pob-upgrade.store.ts');
const { UpgradeSearchService } = await import(web + 'upgrader/upgrade-search.service.ts');
const { UpgraderGearService } = await import(web + 'upgrader/upgrader-gear.service.ts');
const { CompareTabComponent } = await import(web + 'upgrader/compare-tab.component.ts');
const { CompareTabStore } = await import(web + 'upgrader/compare-tab.store.ts');
const { CompareCardComponent } = await import(web + 'compare/compare-card.component.ts');
const PT_ITEM = 'Classe do Item: Capacetes';
const PT_RARE = 'Classe do Item: Capacetes\nRaridade: Raro\nFronte Vingança\nCoroa de Ferro\n--------\nNível do Item: 80';
let dictionaries = null;
provide(ItemLangService, { isPt: (raw) => raw.startsWith('Classe'), load: async () => dictionaries, translate: (raw) => (raw === PT_ITEM ? 'Item Class: Helmets' : raw) });
provide(PriceDataService, new PriceDataService());
provide(DataService, { namesMode: () => 'en', gameName: (en) => en, mapMods: () => [] });
provide(IconsService, { get: () => '' });
provide(MapInfoService, {});

const later = () => {
  let open;
  const wait = new Promise((resolve) => (open = resolve));
  return { wait, open };
};
const settle = () => new Promise((r) => setTimeout(r));
const config = signal(null);
const patch = (k, v) => config.update((c) => ({ ...c, [k]: { ...c[k], ...v } }));
// Pasting a character keeps its id and file: only the date changes.
const paste = (pastedAt) => patch('character', { pastedAt });

// The Upgrader open on a character of level 92, as upgrader.component.ts does it.
async function open({ lang = 'pt-BR', league = '', character = true, ...replies } = {}) {
  const profile = { id: 'my-character', name: 'Eu', xmlPath: 'eu.xml', context: 'MAP' };
  config.set({ ui: { lang }, price: { league, listing: 'securable' }, pob: { pobPath: 'PoB2', profiles: character ? [profile] : [] }, character: { profileId: 'my-character', pastedAt: 1 } });
  provide(ConfigService, { config, patch, update: config.update });
  Object.assign(site, {
    leagues: () => LEAGUES,
    authStatus: () => good({ loggedIn: true, account: 'Eu' }),
    getMeta: () => good(metaOf(92)),
    listSlotMods: (o) => good({ mods: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: `${o.slotName}-${n}`, text: `mod ${n}`, mod_type: 'Explicit' })) }),
    detectSlot: () => good({ matched: true, slot_name: 'Helmet', item: { name: 'Elmo', base_name: 'Iron Hat' }, needs_temp_baseline: true }),
    searchUpgrades: (o) => good(found(o.slotName)),
    evaluateUrl: () => good(found('link')),
    ...replies,
  });
  effects = [];
  leaguesFailed = null;
  dictionaries = null;
  provide(I18n, new I18n());
  provide(PobService, new PobService());
  provide(WaystoneTradeService, new WaystoneTradeService());
  provide(PobUpgradeStore, new PobUpgradeStore());
  const s = new UpgradeSearchService();
  effect(() => (s.pob.loadedBuild() ? s.syncMeta() : undefined));
  effect(() => void s.takePendingItem());
  void s.trade.load();
  await s.pob.loadActiveProfile();
  await update();
  sent.length = 0;
  return s;
}
const update = async () => {
  for (const fn of effects) fn();
  await settle();
};
const onScreen = (s) => s.result()?.items[0].id ?? null;

// ---------- Refused by the site ----------
for (const [lang, where] of [['pt-BR', 'Configurações → Preço'], ['en', 'Settings → Price check']]) {
  const s = await open({ lang, searchUpgrades: () => ({ ok: false, error: 'Unauthorized', code: 'TRADER_ERROR', status: 401, retry: 0 }) });
  s.pickSlot('Helmet', null);
  await s.runSearch();
  same(s.error().includes(where) && !s.error().includes('Unauthorized'), true, `login pedido pelo site: a tela diz onde entrar (${lang})`);
}

// ---------- One search ----------
{
  const s = await open();
  const busy = later();
  site.searchUpgrades = async (o) => (await busy.wait, good(found(o.slotName)));
  s.maxPrice.set(0);
  const run = s.runSearch();
  await s.runSearch();
  progress({ stage: 'fetching', page: 2, pages: 10 });
  same([s.searching(), s.canSearch(), s.progressText()], [true, false, 'Arma 1 · Baixando anúncios: página 2 de 10'], 'enquanto busca, a tela mostra de que espaço e em que página está');
  busy.open();
  await run;
  const [asked, twice] = calls('searchUpgrades');
  same([asked.league, asked.slotName, asked.buildPath, asked.maxLevel, asked.maxPrice, twice], ['Dawn', 'Weapon 1', 'eu.xml', 92, null, undefined], 'dois cliques fazem uma busca só, na liga atual, até o nível do personagem e sem limite de preço no 0');
  same([onScreen(s), s.searching(), s.error()], ['Weapon 1', false, ''], 'e o resultado aparece');
  s.pickSlot('Jewel 11', 11);
  s.minSockets.set(2);
  await s.runSearch();
  same([calls('searchUpgrades')[1].nodeId, calls('searchUpgrades')[1].sockets], [11, null], 'joia: vai com o encaixe da árvore e sem o filtro de encaixes, que ela não tem');
  s.pickSlot('Flask 1', null);
  await s.runSearch();
  same(calls('searchUpgrades').length, 2, 'espaço que o PoB2 não busca não manda nada ao site');
  s.pickSlot('Ring 1', null);
  s.setRarity('worn');
  await s.runSearch();
  s.pickSlot('Weapon 1', null);
  same([calls('searchUpgrades')[2].uniqueName, s.rarity(), s.rarities()], ['Kalandra’s Touch', 'rare', ['rare', 'unique']], '"Só este único" vale para o anel escolhido e desliga em outro espaço');
}
{
  const s = await open();
  const picked = () => {
    const o = calls('searchUpgrades').at(-1);
    return [o.maxPrice, o.maxPriceType, o.tradeType, o.includeCorrupted, o.includeMirrored];
  };
  await s.runSearch();
  same(picked(), [null, null, 'securable', true, false], 'sem mexer nas opções: compra imediata, com corrompidos e sem espelhados');
  s.maxPrice.set(5);
  s.maxPriceType.set('divine');
  s.tradeType.set('online');
  s.includeCorrupted.set(false);
  s.includeMirrored.set(true);
  await s.runSearch();
  same(picked(), [5, 'divine', 'online', false, true], 'preço máximo, tipo de anúncio e as duas caixas vão na busca como na tela');
}

// ---------- Uniques ----------
{
  const listing = (id, unique, score_percent) => ({ id, unique, score_percent });
  const ranking = { uniques: [{ name: 'A' }, { name: 'B' }, { name: 'C', mirrored: true, search_base: 'Ruby' }], uniquesAboveLevel: 2, uniquesFound: {}, items: [], total: 0, partial: false };
  const copies = { A: { items: [listing('a1', 'A', 5), listing('a2', 'A', 4)], uniquesFound: { A: { total: 40, shown: 2 } }, total: 40, partial: false }, C: { items: [listing('a2', 'A', 3), listing('c1', 'C', 1)], uniquesFound: { C: { total: 7, shown: 1 } }, total: 7, partial: false } };
  const answer = (o) => good(o.copiesOf ? copies[o.copiesOf] : o.rarity === 'unique' ? ranking : found(o.slotName));
  const s = await open({ searchUpgrades: answer });
  const asked = () => calls('searchUpgrades');
  const ids = () => s.result().items.map((x) => x.id);
  same([s.rarity(), s.augmentBehaviour()], ['rare', 'Keep'], 'a busca começa nos raros, medidos como são vendidos');
  s.setRarity('unique');
  same([s.rarity(), s.augmentBehaviour(), s.anointBehaviour()], ['unique', 'Copy Current', 'Copy Current'], 'únicos são medidos com as runas do jogador');
  s.pickSlot('Helmet', null);
  s.maxPrice.set(5);
  await s.runSearch();
  same([asked().length, asked()[0].slotName, asked()[0].rarity, asked()[0].copiesOf, asked()[0].uniqueName, asked()[0].maxPrice], [1, 'Helmet', 'unique', undefined, undefined, 5], 'buscar só pede a lista ao PoB2');
  await s.searchCopies(ranking.uniques[0]);
  same([asked()[1].copiesOf, asked()[1].maxPrice, ids(), s.result().uniques.length, s.result().uniquesAboveLevel, s.copiesOld()], ['A', 5, ['a1', 'a2'], 3, 2, false], 'um clique busca só aquele, e a lista de únicos continua');
  await s.searchCopies(ranking.uniques[2], 3);
  const more = asked()[2];
  same([more.copiesOf, more.uniqueBase, more.fetchPages, more.includeMirrored], ['C', 'Ruby', 3, true], 'espelhado, se ele só existe assim, e com a base quando o nome se repete');
  const r = s.result();
  same([ids(), r.items[1].score_percent, r.uniques.length, r.total, r.uniquesFound], [['a1', 'a2', 'c1'], 3, 3, 47, { A: { total: 40, shown: 2 }, C: { total: 7, shown: 1 } }], 'com os mesmos filtros os anúncios novos entram na lista, sem repetir');
  s.minWeight.set(300);
  same(s.copiesOld(), false, 'a nota mínima não vale para cópias de único');

  // The site fails: the error shows over the list.
  for (const fail of [{ ok: false, error: 'O site pediu uma verificação.', code: 'TRADER_BLOCKED' }, { ok: false, error: 'fora do ar', code: 'TRADER_ERROR' }]) {
    site.searchUpgrades = () => fail;
    await s.searchCopies(ranking.uniques[1]);
    same([!!s.error(), s.result()?.uniques.length, ids()], [true, 3, ['a1', 'a2', 'c1']], 'site fora do ar: a lista de únicos e o que já veio continuam na tela');
  }
  site.searchUpgrades = answer;

  s.setRarity('rare');
  same([s.augmentBehaviour(), s.copiesOld()], ['Keep', false], 'de volta aos raros, os únicos na tela continuam medidos com as runas do jogador');
  s.maxPrice.set(99);
  s.tradeType.set('online');
  s.augmentPicked.set('Remove');
  same(s.copiesOld(), true, 'filtro mudado: os anúncios na tela são da busca de antes');
  await s.searchCopies(ranking.uniques[2]);
  const last = asked().at(-1);
  same([last.rarity, last.maxPrice, last.tradeType, last.augmentBehaviour], ['unique', 99, 'online', 'Remove'], 'clicar em outro único usa os filtros que estão na tela');
  same([ids(), Object.keys(s.result().uniquesFound), s.result().uniques.length, s.measuredAsSold()], [['a2', 'c1'], ['C'], 3, false], 'e não mistura com os anúncios dos filtros de antes');
  // The list stays usable while more copies come.
  const busy = later();
  site.searchUpgrades = async () => (await busy.wait, good(copies.A));
  const joining = s.searchCopies(ranking.uniques[0]);
  s.store.selectedId.set('c1');
  s.store.result.update((x) => ({ ...x, items: x.items.map((i) => (i.id === 'c1' ? { ...i, price_amount: 77 } : i)) }));
  busy.open();
  await joining;
  same([s.store.selectedId(), s.result().items.find((x) => x.id === 'c1').price_amount], ['c1', 77], 'mais cópias chegando: o anúncio aberto continua aberto, com o preço corrigido');
}
{
  const s = await open({ searchUpgrades: () => good({ uniques: [{ name: 'A' }], uniquesFound: {}, items: [] }) });
  s.setRarity('unique');
  s.pob.requestTradeUpgradeFromItem('Item Class: Helmets');
  await update();
  same(calls('searchUpgrades').map((o) => [o.slotName, o.rarity, o.copiesOf]), [['Helmet', 'unique', undefined]], 'item enviado do jogo com Únicos escolhido: só a lista, sem buscar nenhum');
}
{
  const s = await open({ leagues: () => OFFLINE, searchUpgrades: () => good({ uniques: [{ name: 'A' }], uniquesFound: {}, items: [] }) });
  s.setRarity('unique');
  await s.runSearch();
  same([calls('searchUpgrades')[0]?.league, s.result()?.uniques.length, s.error()], ['', 1, ''], 'site fora do ar: a lista é feita no PC, sem liga e sem preço');
  await s.searchCopies({ name: 'A' });
  same([calls('searchUpgrades').length, !!s.error(), s.result()?.uniques.length], [1, true, 1], 'sem saber a liga o clique avisa, e a lista fica');
}
{
  const s = await open();
  const runes = () => [s.augmentBehaviour(), s.anointBehaviour()];
  s.augmentPicked.set('Remove');
  s.anointPicked.set('Keep');
  const seen = ['unique', 'rare'].map((v) => (s.setRarity(v), runes()));
  same(seen, [['Remove', 'Keep'], ['Remove', 'Keep']], 'runas e encantamento escolhidos ficam ao trocar entre raros e únicos');
}
{
  const s = await open({ getMeta: () => good(metaOf(92, [slot('Weapon 1'), slot('Ring 1', { equipped: { rarity: 'RELIC', name: 'Dream Fragments' } })])) });
  s.pickSlot('Ring 1', null);
  same(s.rarities(), ['rare', 'unique', 'worn'], 'único foil equipado também dá para buscar por outras cópias');
}

// ---------- Filters that do not fit the slot ----------
{
  const s = await open({ authStatus: () => good({ loggedIn: true, account: 'Eu' }), getMeta: () => good(metaOf(92, [slot('Body Armour', { is_augmentable: true }), slot('Ring 1'), slot('Weapon 2', { is_augmentable: true, category_query: 'armour.quiver' })])) });
  await s.loadAuth(false);
  const last = (key) => calls('searchUpgrades').at(-1)[key];
  s.pickSlot('Body Armour', null);
  s.minSockets.set(2);
  s.minWeight.set(200);
  same(s.optionsOn(), ['Nota mínima', 'Encaixes mínimos'], 'com as opções fechadas, dá para saber quais filtros estão ligados');
  await s.runSearch();
  same([last('sockets'), last('minWeight')], [2, 200], 'armadura: os dois filtros vão');
  s.pickSlot('Ring 1', null);
  await s.runSearch();
  same([last('sockets'), last('minWeight'), s.optionsOn()], [null, 200, ['Nota mínima']], 'anel não tem encaixe de runa; a nota mínima digitada continua');
  s.pickSlot('Weapon 2', null);
  await s.runSearch();
  same(last('sockets'), null, 'nem aljava');
  s.pickSlot('Body Armour', null);
  s.minWeight.set(null);
  same([s.minSockets(), s.emptyText()], [2, 'Nenhum item encontrado com estes filtros: Encaixes mínimos. Tire ou mude algum e busque de novo.'], 'na armadura o encaixe continua escolhido, e a tela vazia diz qual filtro está ligado');
  s.minWeight.set(200);
  site.detectSlot = (o) => good({ matched: true, slot_name: o.slotName, item: { name: 'Anel' }, needs_temp_baseline: true });
  const send = async (slotName) => (s.pob.requestTradeUpgradeFromItem('Item Class: Rings', 1, slotName), await update(), last('minWeight'));
  same([await send('Body Armour'), await send('Ring 1')], [200, 200], 'item enviado do jogo: a nota mínima continua a que foi digitada');
  s.minWeight.set(null);
  s.pickSlot('Body Armour', null);
  s.minSockets.set(null);
  same(s.emptyText(), 'Nenhum item encontrado para este espaço.', 'sem filtro, não culpa nenhum');
  s.maxPriceType.set('divine');
  await s.runSearch();
  s.maxPriceType.set('');
  same([s.store.resultSlot().empty, s.emptyText()], ['Nenhum item encontrado com estes filtros: Moeda. Tire ou mude algum e busque de novo.', 'Nenhum item encontrado para este espaço.'], 'a tela vazia fala dos filtros da busca feita, e não dos campos mudados depois');
  s.auth.set({ loggedIn: false, account: '' });
  s.minWeight.set(200);
  await s.runSearch();
  same([last('minWeight'), s.optionsOn().includes('Nota mínima')], [200, false], 'sem login a nota mínima vai como foi digitada, mas não leva a culpa de uma busca vazia');
  s.requiredMods.set([{ id: 'x' }]);
  s.setJewelType('Radius');
  same(s.requiredMods(), [], 'outro tipo de joia tem outros mods');
}

// ---------- The slot changed while the search ran ----------
{
  const busy = later();
  const s = await open({ searchUpgrades: async (o) => (await busy.wait, good(found(o.slotName))) });
  const run = s.runSearch();
  s.pickSlot('Helmet', null);
  same(s.otherResult(), null, 'enquanto busca não há resultado para mostrar');
  busy.open();
  await run;
  same([onScreen(s), s.otherResult()?.label], [null, 'Arma 1'], 'o resultado da arma não aparece no elmo, mas a tela oferece abrir');
  const showLast = () => UpgraderGearService.prototype.showResult.call({ search: s, pickSlot: (...a) => s.pickSlot(...a) }, s.otherResult());
  showLast();
  same([onScreen(s), s.otherResult()], ['Weapon 1', null], 'e abre com um clique');
  // Regression: with an item sent from the game in that same slot, the link did nothing.
  site.detectSlot = () => good({ matched: true, slot_name: 'Weapon 1', item: { name: 'Arco' }, needs_temp_baseline: true });
  site.searchUpgrades = () => ({ ok: false, error: 'x', code: 'NO_MODS' });
  s.pob.requestTradeUpgradeFromItem('Item Class: Bows');
  await update();
  same([onScreen(s), s.otherResult()?.label], [null, 'Arma 1'], 'a busca do item enviado falhou: o resultado de antes continua a um clique');
  showLast();
  same([onScreen(s), s.tempBaselineRaw()], ['Weapon 1', ''], 'e o clique volta ao item equipado');
  site.searchUpgrades = () => ({ ok: false, error: 'x', code: 'NO_MODS' });
  const failing = s.runSearch();
  s.pickSlot('Helmet', null);
  await failing;
  ok(s.error().startsWith('Arma 1: '), 'erro da busca de outro espaço diz de qual é: ' + s.error());
  s.pickSlot('Ring 1', null);
  same(s.error(), '', 'e some ao escolher outro');
  site.searchUpgrades = () => ({ ok: false, error: 'O site pediu uma verificação.', code: 'TRADER_BLOCKED', status: 403 });
  await s.runSearch();
  same([s.error(), s.blocked()], ['O site pediu uma verificação.', true], 'verificação do site: a tela mostra o botão que abre ela');
  site.searchUpgrades = (o) => good(found(o.slotName));
  await s.runSearch();
  same([s.error(), s.blocked()], ['', false], 'e o botão some na busca seguinte');
}

// ---------- What was asked of a weapon, in the other pair ----------
{
  const s = await open({ getMeta: (o) => good(metaOf(92, o.weaponSet === 2 ? [slot('Weapon 1 Swap'), ...SLOTS.slice(1)] : SLOTS)) });
  const picks = () => [s.requiredMods().length, s.blockedMods().length];
  const pick = () => (s.requiredMods.set([{ id: 'bow-1' }]), s.blockedMods.set([{ id: 'bow-2' }]));
  pick();
  s.setRarity('worn');
  await s.pob.useWeaponSet(2);
  await update();
  same(picks(), [0, 0], 'Armas 2: o que foi exigido do arco não vai para a busca do cajado');
  same(s.augmentBehaviour(), 'Keep', 'nem as runas de quem buscava outra cópia do arco único');
  s.pickSlot('Helmet', null);
  pick();
  await s.pob.useWeaponSet(1);
  await update();
  same(picks(), [1, 1], 'com o capacete escolhido, trocar de armas mantém os filtros dele');
}

// ---------- Only copies of the worn unique, in another item set ----------
{
  const s = await open({ getMeta: (o) => good(metaOf(92, o.itemSet === '2' ? SLOTS.map((x) => (x.slot_name === 'Ring 1' ? slot('Ring 1') : x)) : SLOTS)) });
  s.pickSlot('Ring 1', null);
  s.setRarity('worn');
  await s.pob.updatePreset({ itemSetId: '2' });
  await update();
  same([s.activeSlot().equipped.rarity, s.rarity(), s.augmentBehaviour()], ['RARE', 'rare', 'Keep'], 'no outro conjunto o anel é raro: a busca volta aos raros por inteiro, com as runas do anúncio');
}

// ---------- The second pair of weapons ----------
{
  const s = await open({ getMeta: (o) => good(metaOf(92, o.weaponSet === 2 ? [slot('Weapon 1 Swap'), ...SLOTS.slice(1)] : SLOTS)) });
  await s.runSearch();
  await s.pob.useWeaponSet(2);
  await update();
  same([s.pob.weaponSetInUse(), onScreen(s), s.activeSlot()?.slot_name], [2, null, 'Weapon 1 Swap'], 'Armas 2: o resultado das Armas 1 sai da tela e o espaço é o da outra arma');
  await s.runSearch();
  const asked = calls('searchUpgrades').at(-1);
  same([asked.slotName, asked.weaponSet, asked.skill], ['Weapon 1 Swap', 2, ''], 'a busca vai com as armas pedidas');
  await s.pob.chooseSkill('arc');
  await update();
  await s.runSearch();
  const other = onScreen(s);
  await s.pob.chooseSkill('spark');
  await update();
  same([other, onScreen(s)], ['Weapon 1 Swap', null], 'outra habilidade nas Armas 2: o resultado da anterior sai da tela');
  await s.pob.chooseSkill('arc');
  await update();
  same([calls('searchUpgrades').at(-1).skill, s.pob.activeProfile().skillId], ['arc', undefined], 'a habilidade escolhida para elas não vira a das Armas 1');
  await s.pob.useWeaponSet(1);
  await update();
  await s.runSearch();
  const back = calls('searchUpgrades').at(-1);
  same([back.slotName, back.weaponSet, back.skill], ['Weapon 1', 0, ''], 'voltar às Armas 1 busca como antes');

  const reads = calls('getMeta').length;
  await s.pob.useWeaponSet(2);
  await update();
  same([s.activeSlot()?.slot_name, s.loadingMeta(), calls('getMeta').length - reads], ['Weapon 1 Swap', false, 0], 'voltar a armas já vistas mostra as peças delas na hora, sem perguntar ao PoB2');
  await s.pob.useWeaponSet(1);
  await update();

  // From My character: the slot clicked, with the weapons on screen there.
  const from = async (slot, set) => {
    UpgraderGearService.prototype.open.call({ search: s, pob: s.pob }, slot, set);
    await update();
    return [s.activeSlot()?.slot_name, s.pob.weaponSetInUse()];
  };
  same([await from('weapon', 2), await from('helmet', 2), await from('helmet', 1)], [['Weapon 1 Swap', 2], ['Helmet', 2], ['Helmet', 1]], 'capacete visto com as Armas 1 volta a medir com elas');
  same(await from('helmet', 2), ['Helmet', 1], 'só olhar as Armas 2 não troca as armas que medem o capacete');
  // Another build, made for the second pair.
  s.pob.showBuild({ build: { build: { weapon_set: 2 } }, presets: s.pob.presets() });
  const own = [1, 2].map((n) => s.pob.isOwnWeaponSet(n));
  s.pob.loadedBuild.set(null);
  same([own, s.pob.isOwnWeaponSet(1)], [[false, true], false], 'build das Armas 2: elas é que são as próprias; sem build aberta, nenhuma');
  await s.pob.loadActiveProfile();
  await update();

  await s.pob.useWeaponSet(2);
  s.pob.loadedBuild.set({ build: { weapon_set_unused: true } });
  await update();
  s.pickSlot('Helmet', null);
  const before = calls('searchUpgrades').length;
  await s.runSearch();
  same([s.canSearch(), s.pob.weaponsUnused(), calls('searchUpgrades').length], [false, true, before], 'armas que nenhuma habilidade usa não têm com o que comparar: nada é buscado');
  await s.pob.updatePreset({ itemSetId: '2' });
  same(s.pob.weaponSet(), 0, 'outro conjunto de itens volta às armas da build');
}

// ---------- Options that only one kind of slot has ----------
{
  const s = await open();
  s.openOptions();
  s.pickSlot('Jewel 11', 11);
  s.setJewelType('Radius');
  await s.runSearch();
  s.pickSlot('Helmet', null);
  await s.runSearch();
  await settle();
  const types = (name) => calls(name).map((o) => [o.slotName, o.jewelType]);
  same(types('searchUpgrades'), [['Jewel 11', 'Radius'], ['Helmet', 'Base']], 'o tipo de joia escolhido não vai na busca do elmo');
  same([types('listSlotMods').at(-1), s.slotMods()[0]?.id], [['Helmet', 'Base'], 'Helmet-1'], 'nem na lista de mods dele');
  s.pickSlot('Jewel 11', 11);
  same(s.jewelType(), 'Radius', 'e continua escolhido ao voltar para a joia');
}
{
  const s = await open();
  s.anointPicked.set('Remove');
  for (const name of ['Amulet', 'Helmet']) {
    s.pickSlot(name, null);
    await s.runSearch();
    s.pasteUrl.set('https://www.pathofexile.com/trade2/search/poe2/Dawn/abc');
    await s.runUrlSearch();
  }
  const anoints = (name) => calls(name).map((o) => [o.slotName, o.anointBehaviour]);
  same([anoints('searchUpgrades'), anoints('evaluateUrl')], [[['Amulet', 'Remove'], ['Helmet', 'Keep']], [['Amulet', 'Remove'], ['Helmet', 'Keep']]], 'tirar a unção do amuleto não tira o encantamento dos outros itens');
}

// ---------- League ----------
for (const [lang, text] of [['pt-BR', 'Não deu para buscar agora. Detalhe: sem internet'], ['en', 'Could not search right now. Detail: sem internet']]) {
  // Regression: with the league list down when the page opened, every search went to Standard with no warning.
  const s = await open({ lang, leagues: () => OFFLINE });
  await s.runSearch();
  same([calls('searchUpgrades').length, s.error(), s.searching()], [0, text, false], `sem saber a liga, avisa em vez de buscar em Standard (${lang})`);
  site.leagues = () => LEAGUES;
  await s.runSearch();
  same([calls('searchUpgrades')[0]?.league, s.error()], ['Dawn', ''], `com a internet de volta, buscar de novo usa a liga certa (${lang})`);
}
{
  const s = await open({ league: 'Minha Liga (PL123)', leagues: () => OFFLINE });
  await s.runSearch();
  patch('price', { league: '' });
  s.leagueChoice.set('Hardcore Dawn');
  await s.runSearch();
  same(calls('searchUpgrades').map((o) => o.league), ['Minha Liga (PL123)', 'Hardcore Dawn'], 'com a lista de ligas fora, vale a liga das Configurações ou a escolhida na tela');
}
{
  const s = await open({ leagues: () => OFFLINE });
  s.openOptions();
  await settle();
  s.modCandidate.set('Weapon 1-3');
  s.addConstraint('required');
  const slow = later();
  site.leagues = async () => (await slow.wait, LEAGUES);
  const run = s.runSearch();
  s.pickSlot('Helmet', null);
  slow.open();
  await run;
  const [asked] = calls('searchUpgrades');
  same([asked.slotName, asked.requiredMods.map((m) => m.id), onScreen(s)], ['Weapon 1', ['Weapon 1-3'], null], 'trocar de espaço enquanto a liga chega não mistura os filtros dos dois');
}

// ---------- Something changes in the middle ----------
{
  const s = await open();
  const busy = later();
  site.searchUpgrades = async (o) => (await busy.wait, good(found(o.slotName)));
  const run = s.runSearch();
  s.pickSlot('Helmet', null);
  busy.open();
  await run;
  same(onScreen(s), null, 'o resultado da arma não aparece no elmo');
  s.pickSlot('Weapon 1', null);
  same(onScreen(s), 'Weapon 1', 'e continua lá quando você volta para a arma');
  s.maxLevel.set(70);
  await s.pob.updatePreset({ context: 'BOSS' });
  await update();
  same([s.maxLevel(), onScreen(s)], [70, null], 'trocar Mapa por Chefe tira o resultado antigo e mantém o nível que você digitou');
  const second = later();
  site.searchUpgrades = async () => (await second.wait, good(found('do antigo')));
  const old = s.runSearch();
  s.blockedMods.set([{ id: 'x', text: 'mod', min: null }]);
  site.getMeta = () => good(metaOf(12, SLOTS.slice(0, 2)));
  paste(2);
  await update();
  second.open();
  await old;
  ok(/durante a busca/.test(s.error()), 'e a tela diz por que a busca não mostrou nada');
  same([onScreen(s), s.maxLevel(), s.blockedMods(), s.searching()], [null, 12, [], false], 'colar outro personagem no meio da busca: o resultado e os mods do antigo não ficam, e o nível é o do novo');
  site.getMeta = () => good(metaOf(92));
  paste(3);
  await update();
  s.pickSlot('Ring 1', null);
  site.getMeta = () => good(metaOf(12, SLOTS.slice(0, 2)));
  paste(4);
  await update();
  same(s.activeSlot()?.slot_name, 'Weapon 1', 'o personagem novo não tem o espaço que estava aberto: volta para o primeiro');
}

// ---------- An item sent from the game ----------
{
  const s = await open();
  const reads = [later(), later()];
  let n = 0;
  site.detectSlot = async (o) => {
    const mine = n++;
    await reads[mine].wait;
    return good({ matched: true, slot_name: mine ? 'Helmet' : 'Ring 1', item: { name: o.itemRaw, base_name: 'Iron Hat' }, needs_temp_baseline: true });
  };
  s.pob.requestTradeUpgradeFromItem('Item Class: Rings');
  await update();
  s.pob.requestTradeUpgradeFromItem(PT_ITEM);
  await update();
  reads[1].open();
  await settle();
  reads[0].open();
  await settle();
  same(calls('searchUpgrades').map((o) => [o.slotName, o.baselineItemRaw]), [['Helmet', 'Item Class: Helmets']], 'dois itens enviados em seguida: busca só o último, traduzido para o PoB2');
  same([s.detectedNotice(), s.tempBaselineLabel(), onScreen(s)], ['Espaço encontrado: Elmo.', 'Item Class: Helmets, Iron Hat', 'Helmet'], 'e a tela diz com qual item está comparando');
  s.clearTempBaseline();
  same(onScreen(s), null, 'voltar ao item equipado esconde o resultado que era contra o enviado');
}
{
  const s = await open();
  site.detectSlot = (o) => good({ matched: true, slot_name: o.slotName ?? 'Helmet', item: { name: 'Anel' }, needs_temp_baseline: true });
  s.pob.requestTradeUpgradeFromItem('Item Class: Rings', 1, 'Ring 1');
  await update();
  same([s.activeSlot().slot_name, calls('searchUpgrades').map((o) => o.slotName)], ['Ring 1', ['Ring 1']], 'item vindo da comparação: busca para o espaço comparado');
}
{
  const s = await open();
  const item = { name: 'Estrela Hipnotica', base_name: 'Iron Crown' };
  site.detectSlot = () => good({ matched: true, slot_name: 'Helmet', item, needs_temp_baseline: true });
  s.pob.requestTradeUpgradeFromItem(PT_RARE.replace('Fronte Vingança', 'Estrela Hipnótica'));
  await update();
  same(s.tempBaselineLabel(), 'Estrela Hipnótica, Iron Crown', 'nome com acento, que o PoB2 devolve sem ele: a tela mostra o do jogo');
  item.name = 'Fronte Vingan??a';
  site.detectSlot = () => good({ matched: false, item });
  s.pob.requestTradeUpgradeFromItem(PT_RARE);
  await update();
  ok(s.itemNotice().includes('Fronte Vingança'), 'também no aviso de item que não se equipa: ' + s.itemNotice());
}
{
  const s = await open();
  const busy = later();
  site.searchUpgrades = async (o) => (await busy.wait, good(found(o.slotName)));
  const run = s.runSearch();
  s.pob.requestTradeUpgradeFromItem('Item Class: Helmets');
  await update();
  same(calls('searchUpgrades').length, 1, 'item enviado durante uma busca espera a vez');
  busy.open();
  await run;
  same([calls('searchUpgrades').map((o) => o.slotName), onScreen(s)], [['Weapon 1', 'Helmet'], 'Helmet'], 'e é buscado quando ela acaba');
}
{
  const s = await open();
  s.pickSlot('Ring 1', null);
  s.setRarity('worn');
  site.detectSlot = () => good({ matched: true, slot_name: 'Ring 1', item: { name: 'Anel', base_name: 'Ruby Ring' }, needs_temp_baseline: true });
  s.pob.requestTradeUpgradeFromItem('Item Class: Rings');
  await update();
  s.clearTempBaseline();
  same([s.rarity(), s.augmentBehaviour()], ['rare', 'Keep'], 'de volta ao único equipado, "Só este único" não volta sozinho');
  s.pickSlot('Weapon 1', null);
  await s.runSearch();
  same(calls('searchUpgrades').map((o) => [o.slotName, o.uniqueName, o.baselineItemRaw]), [['Ring 1', undefined, 'Item Class: Rings'], ['Weapon 1', undefined, undefined]], 'o item enviado vale no lugar do único equipado, e só no espaço dele');
  same([s.tempBaselineLabel(), s.detectedNotice()], ['', ''], 'em outro espaço a tela não fala mais dele');
}
{
  // Regression: a weak ring sent from the game kept standing in for the worn one, so a downgrade looked like an upgrade.
  const s = await open();
  s.pob.requestTradeUpgradeFromItem('Item Class: Helmets');
  await update();
  await s.runSearch();
  UpgraderGearService.prototype.open.call({ search: s, pob: s.pob }, 'helmet', 0);
  await s.runSearch();
  same(calls('searchUpgrades').map((o) => o.baselineItemRaw), ['Item Class: Helmets', 'Item Class: Helmets', undefined], 'busca repetida na mesma aba compara com o item enviado; aberta pelo equipamento, com o que o personagem usa');
  const page = fs.readFileSync(path.join(import.meta.dirname, '..', 'renderer/src/web/upgrader/upgrader.component.ts'), 'utf8');
  for (const name of ['find', 'findByLink']) ok(new RegExp(`protected ${name}\\(\\): void \\{\\s*this\\.search\\.clearTempBaseline\\(\\)`).test(page), `botão de busca do equipamento (${name}) mede contra o item equipado`);
}
{
  const s = await open({ detectSlot: () => good({ matched: false, flask: true, item: { name: 'Ultimate Life Flask' } }) });
  s.pob.requestTradeUpgradeFromItem('Item Class: Life Flasks');
  await update();
  same([calls('searchUpgrades').length, /frasco|flask/i.test(s.itemNotice()), s.tempBaselineRaw()], [0, true, ''], 'frasco enviado do jogo: diz que a busca não vale para ele: ' + s.itemNotice());
  await s.runSearch();
  same(s.itemNotice(), '', 'e o aviso não fica por cima da busca seguinte');
}
{
  const s = await open();
  const read = later();
  site.detectSlot = async () => (await read.wait, good({ matched: true, slot_name: 'Helmet', item: { name: 'Elmo' }, needs_temp_baseline: true }));
  s.pob.requestTradeUpgradeFromItem('Item Class: Helmets');
  await update();
  s.pickSlot('Ring 1', null);
  await s.pob.updatePreset({ context: 'BOSS' });
  await update();
  read.open();
  await settle();
  same([s.activeSlot().slot_name, calls('searchUpgrades').length, calls('getMeta').map((o) => o.context)], ['Ring 1', 0, ['BOSS']], 'clicar em outro espaço e em Chefe enquanto o item é lido: valem os cliques');
}
{
  const s = await open({ lang: 'en' });
  dictionaries = 'offline';
  s.pob.requestTradeUpgradeFromItem(PT_ITEM);
  await update();
  ok(/translate the item/.test(s.error()) && !calls('detectSlot').length && s.canSearch(), 'item em português sem os dicionários: avisa e não manda ao PoB2 um texto que ele não lê: ' + s.error());
  site.detectSlot = () => good({ matched: false, item: { base_name: 'Scroll of Wisdom' } });
  s.pob.requestTradeUpgradeFromItem('Item Class: Stackable Currency');
  await update();
  same([s.itemNotice(), calls('searchUpgrades').length, s.error()], ["Scroll of Wisdom doesn't fit any slot of this build.", 0, ''], 'item que não se equipa: diz qual, sem buscar');
}
{
  const s = await open({ character: false });
  s.pob.requestTradeUpgradeFromItem('Item Class: Rings');
  await update();
  same([s.itemNotice(), sent.length], ['Cole seu personagem no Upgrader para buscar upgrades.', 0], 'sem personagem colado: pede para colar');
}

// ---------- Errors ----------
{
  const s = await open({ getMeta: () => ({ ok: false, error: 'engine: died', code: 'WORKER_UNHEALTHY' }) });
  same([s.error(), s.canSearch()], ['O PoB2 parou de responder. Tente de novo; se continuar, feche e abra o Guia.', false], 'PoB2 parou ao abrir: explica, sem o texto cru do motor');
  site.getMeta = () => good(metaOf(92));
  await update();
  same([s.error(), s.canSearch()], ['', true], 'e a tela tenta de novo');
  site.searchUpgrades = () => ({ ok: false, error: 'Espere 30 segundos.', code: 'TRADER_ERROR' });
  await s.runSearch();
  same([s.error(), s.canSearch()], ['Espere 30 segundos.', true], 'o aviso de espera do site chega inteiro, e dá para buscar de novo');
  site.searchUpgrades = () => good({ ...found('x'), sessionExpired: true });
  site.authStatus = () => good({ loggedIn: false, account: '' });
  await s.runSearch();
  await settle();
  same([s.auth().loggedIn, calls('authStatus')], [false, [true]], 'login vencido: a tela pergunta de novo ao site e mostra "Sem login"');
  s.pasteUrl.set('https://example.com/trade/search/poe2/Dawn/abc');
  await s.runUrlSearch();
  same([s.error(), calls('evaluateUrl').length], ['Esse link não é de uma busca do trade do PoE2.', 0], 'link de outro site não é aberto');
  s.pasteUrl.set(' https://pathofexile2.com/br/trade/search/poe2/Dawn/abc ');
  await s.runUrlSearch();
  same([calls('evaluateUrl')[0].url, onScreen(s)], ['https://pathofexile2.com/br/trade/search/poe2/Dawn/abc', 'link'], 'link do trade em português é testado na build');
}

// ---------- Limits of the fields ----------
{
  const s = await open();
  const pages = [0, 99, '', 'abc', '3'].map((v) => (s.setPages(v), s.fetchPages()));
  same(pages, [1, 10, 10, 10, 3], 'páginas: de 1 a 10, e campo vazio busca todas');
  const box = { value: '103' };
  s.fetchPages.set(10);
  s.typedPages(box);
  same([box.value, s.fetchPages()], ['10', 10], 'páginas: o campo mostra o número que vale');
  same([-5, 0, null, 2.5].map((v) => (s.maxPrice.set(v), s.maxLevel.set(v), s.minSockets.set(v), s.tidyLimits(), [s.maxPrice(), s.maxLevel(), s.minSockets()].join())), [',,', ',,', ',,', '2.5,3,3'], 'limite que a busca ignora não fica na tela');
  same([[500, 99, -7], [98.5, 1.5, 0.35]].map(([level, sockets, weight]) => (s.maxLevel.set(level), s.minSockets.set(sockets), s.minWeight.set(weight), s.tidyLimits(), [s.maxLevel(), s.minSockets(), s.minWeight()].join())), ['100,6,', '99,2,0.35'], 'nível até 100 e encaixes até 6, em número inteiro; nota mínima sem negativo');
  s.minWeight.set(null);
  const web = path.join(import.meta.dirname, '..', 'renderer/src/web/upgrader');
  const field = (file, name) => fs.readFileSync(path.join(web, file), 'utf8').match(/<input[^>]*>/g).find((tag) => tag.includes(name));
  ok(/\(change\)="s\.typedPages/.test(field('search-options.component.html', 'fetchPages')) && !/ngModel/.test(field('search-options.component.html', 'fetchPages')), 'páginas: só vale ao sair do campo, então dá para apagar e digitar');
  ok(/\(change\)="s\.tidyLimits\(\)"/.test(field('search-filters.component.ts', 's.maxPrice()')), 'preço máximo é conferido ao sair do campo');
  for (const name of ['s.maxLevel()', 's.minSockets()', 's.minWeight()']) ok(/\(change\)="s\.tidyLimits\(\)"/.test(field('search-options.component.html', name)), `${name} é conferido ao sair do campo`);
  s.setWeight('FullDPS', 50);
  s.setWeight('TotalEHP', '-2');
  same(s.statWeights().map((w) => w.weightMult), [5, 0], 'peso fica entre 0 e 5');
  for (const w of ['FullDPS', 'TotalEHP']) s.removeWeight(w);
  same(s.statWeights().length, 1, 'o último peso não sai: sem nenhum a nota seria sempre zero');
  s.openOptions();
  await settle();
  for (const n of [1, 1, 2, 3, 4, 5, 6]) {
    s.modCandidate.set(`Weapon 1-${n}`);
    s.addConstraint('blocked');
  }
  same(s.blockedMods().map((m) => m.text), ['mod 1', 'mod 2', 'mod 3', 'mod 4', 'mod 5'], 'até 5 mods proibidos, sem repetir');
  s.pickSlot('Helmet', null);
  await settle();
  same([s.blockedMods(), s.slotMods()[0].id], [[], 'Helmet-1'], 'outro espaço começa sem os mods do anterior, com a lista dele');
}

// ---------- Names of the build numbers ----------
{
  // PoB2's own list (powerStatList): the ones without DPS come again for the minions, but for a few.
  const DAMAGE = ['FullDPS', 'CombinedDPS', 'TotalDPS', 'WithImpaleDPS', 'BleedDPS', 'IgniteDPS', 'PoisonDPS'];
  const PLAYER = ['AverageDamage', 'TotalDot', 'Str', 'Dex', 'Int', 'Spirit', 'EffectiveLootRarityMod', 'LightRadiusMod'];
  const HITS = ['Physical', 'Lightning', 'Cold', 'Fire', 'Chaos'].flatMap((t) => [`${t}MaximumHitTaken`, `${t}TakenHit`]);
  const BOTH = ['Speed', 'Life', 'LifeRegen', 'LifeLeechRateTotal', 'Armour', 'Evasion', 'EnergyShield', 'EnergyShieldRecoveryCap', 'EnergyShieldRegen', 'EnergyShieldLeechRateTotal', 'Mana', 'ManaRegen', 'ManaLeechRateTotal', 'Ward', 'TotalAttr', 'MeleeAvoidChance', 'SpellAvoidChance', 'ProjectileAvoidChance', 'TotalEHP', 'SecondMinimalMaximumHitTaken', ...HITS, 'CritChance', 'CritMultiplier', 'BleedChance', 'FreezeChance', 'IgniteChance', 'ShockChance', 'EffectiveMovementSpeedMod', 'BlockChance', 'SpellBlockChance', 'SpellSuppressionChance'];
  const stats = [...DAMAGE, ...PLAYER, ...BOTH, ...BOTH.map((s) => `Minion${s}`)];
  for (const lang of ['pt-BR', 'en']) {
    const s = await open({ lang, getMeta: () => good({ ...metaOf(92), power_stats: stats.map((stat) => ({ stat, label: 'SEM NOME' })) }) });
    s.statWeights.set([]);
    const labels = s.statOptions().map((o) => o.label);
    same([labels.length, labels.filter((l) => /SEM NOME|[{}]|pob\./.test(l))], [stats.length, []], `todo número da build tem nome (${lang})`);
    same(new Set(labels).size, stats.length, `e nenhum nome se repete (${lang})`);
    same(s.statLabel('SomethingNew', 'Something New'), 'Something New', 'número que o PoB2 criar depois mostra o nome dele');
  }
}

// ---------- Compare item ----------
const ITEM = (name) => `Item Class: Rings\nRarity: Rare\n${name}\nRuby Ring\n--------\nItem Level: 80`;
async function openCompare(replies) {
  const s = await open(replies);
  provide(UpgradeSearchService, s);
  provide(UpgraderGearService, { selected: () => null, slots: () => [], autoSlot: '', pick: () => undefined });
  provide(CompareTabStore, new CompareTabStore());
  return { s, pob: s.pob, tab: new CompareTabComponent() };
}
const measured = (name) => good({ of: name, slots: [], recommended_slot: 'Ring 1' });
{
  const { pob, tab } = await openCompare();
  const [old, now] = [later(), later()];
  bridge.pob.evaluate = async (o) => (/Velho/.test(o.itemRaw) ? (await old.wait, { ok: false, code: 'ITEM_UNSUPPORTED', error: 'x' }) : (await now.wait, measured('novo')));
  tab.test(ITEM('Velho'));
  tab.test(ITEM('Novo'));
  old.open();
  await settle();
  same([pob.busy(), pob.error()], [true, ''], 'recusa do item anterior não vira erro nem apaga o "comparando" do novo');
  now.open();
  await settle();
  same([pob.busy(), pob.error(), tab.result()?.of], [false, '', 'novo'], 'e o novo termina normalmente');
}
{
  const { pob, tab } = await openCompare();
  const old = later();
  bridge.pob.evaluate = async () => (await old.wait, { ok: false, code: 'ITEM_UNSUPPORTED', error: 'x' });
  tab.test(ITEM('Velho'));
  tab.onInput('');
  old.open();
  await settle();
  same([pob.busy(), pob.error()], [false, ''], 'campo apagado durante a conta: sem erro de um item que não está mais lá, e nada fica preso');
  tab.test(ITEM('Velho'));
  await settle();
  const said = pob.errorCode();
  tab.onInput('');
  same([said, pob.error(), pob.errorCode()], ['ITEM_UNSUPPORTED', '', ''], 'item recusado e depois apagado: o aviso sai junto');
}
{
  const { pob, tab } = await openCompare();
  const asked = [];
  bridge.pob.evaluate = async (o) => (asked.push(o.weaponSet), measured('anel'));
  bridge.pob.setPreset = async (o) => good({ of: o.context, presets: {}, build: { build: { weapon_set: o.weaponSet || 1 }, weapon_set_unused: o.weaponSet === 2 } });
  await pob.useWeaponSet(2);
  same(pob.weaponsUnused(), true, 'armas 2 sem habilidade de dano');
  tab.test(ITEM('Anel'));
  await settle();
  same([asked, tab.result(), pob.busy()], [[], null, false], 'com armas que nenhuma habilidade usa, o item não é comparado');
  await pob.useWeaponSet(1);
  tab.test(ITEM('Anel'));
  await settle();
  same([asked, tab.result()?.of], [[0], 'anel'], 'e de volta às armas da build é');
}
{
  const { s } = await openCompare();
  await s.pob.useWeaponSet(2);
  await update();
  sent.length = 0;
  s.pasteUrl.set('https://www.pathofexile.com/trade2/search/poe2/Dawn/abc');
  await s.runSearch();
  await s.runUrlSearch();
  same([s.canSearch(), calls('searchUpgrades').length + calls('evaluateUrl').length, s.searching()], [false, 0, false], 'nem buscar nem testar um link com armas que nenhuma habilidade usa');
}
{
  const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'renderer/src/web/upgrader/compare-tab.component.html'), 'utf8');
  const [, refused] = /@else if \(item\(\)\) \{\s*<p class="muted">\{\{ ([^}]*) \}\}/.exec(html) ?? [];
  ok(html.indexOf('item() && pob.weaponsUnused()') > 0 && html.indexOf('item() && pob.weaponsUnused()') < html.indexOf('upg.changes.none'), 'armas sem uso: "O que muda" não diz que o item tem defeito');
  ok(refused?.includes('pob.error()') && refused.includes('upg.changes.none') && html.indexOf('upg.changes.none') < html.indexOf('upg.changes.wait'), 'item colado que não dá para comparar: "O que muda" diz por quê, e não pede para colar');
}

// ---------- Names on the comparison card ----------
{
  const PT = { uniques: { Mageblood: 'Sangue Mágico', "Runeseeker's Call": 'Vocação do Caça-runas' }, bases: { 'Ruby Ring': 'Anel de Rubi' } };
  const pictures = [];
  provide(ItemArtService, { load: () => undefined, named: (name) => (pictures.push(name), '') });
  const names = (mode, { item, against, raw = '' }) => {
    provide(DataService, { namesMode: () => mode, gameName: (en, kind) => (mode === 'pt' && PT[kind]?.[en]) || en });
    const card = new CompareCardComponent();
    card.raw.set(raw);
    card.data.set({ slots: [], presentation: { item_name: item[0], base_type: item[1], rarity: item[2], compared_against: { name: against[0], base_type: against[1] } } });
    card.oldImage();
    return [card.oldName(), card.newName()];
  };
  const belts = { item: ['Mageblood, Utility Belt', 'Utility Belt', 'UNIQUE'], against: ['Mageblood, Utility Belt', 'Utility Belt'] };
  same(names('pt', belts), ['Sangue Mágico', 'Sangue Mágico'], 'cartão de comparação: únicos com o jogo em português');
  same(names('en', belts), ['Mageblood', 'Mageblood'], 'e com o jogo em inglês');
  same(names('pt', { item: ['Ruby Ring', 'Ruby Ring', 'NORMAL'], against: ['Gale Loop, Ruby Ring', 'Ruby Ring'] }), ['Gale Loop', 'Anel de Rubi'], 'base traduzida; nome sorteado de raro fica como está');
  const copied = 'Classe do Item: Capacetes\nRaridade: Único\nVocação do Caça-runas\nCoroa\n--------\nNível do Item: 80';
  same(names('pt', { item: ["Runeseeker's Call", 'Crown', 'UNIQUE'], against: ["Runeseeker's Call, Crown", 'Crown'], raw: copied }), ['Vocação do Caça-runas', 'Vocação do Caça-runas'], 'o mesmo item dos dois lados tem o mesmo nome');
  ok(pictures.every((n) => !/Sangue|Voca/.test(n)), 'a imagem continua sendo procurada pelo nome em inglês');
}
done();
