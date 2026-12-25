// Usage: npm run test:upgrader-service
// The Upgrader's search as the player uses it: what is asked, for which slot, league and character, and what stays on screen
// when something changes in the middle. Real services; the PoB2 engine and the trade site are answered here.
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
Object.assign(globalThis.__harnessModules['@angular/core'], { Pipe: () => () => undefined, linkedSignal, effect });
const web = '../renderer/src/web/';
const { I18n } = await import(web + 'i18n/i18n.ts');
const { PobService } = await import(web + 'background/pob.service.ts');
const { WaystoneTradeService } = await import(web + 'map-check/waystone-trade.service.ts');
const { PobUpgradeStore } = await import(web + 'upgrader/pob-upgrade.store.ts');
const { UpgradeSearchService } = await import(web + 'upgrader/upgrade-search.service.ts');
const PT_ITEM = 'Classe do Item: Capacetes';
const PT_RARE = 'Classe do Item: Capacetes\nRaridade: Raro\nFronte Vingança\nCoroa de Ferro\n--------\nNível do Item: 80';
let dictionaries = null;
provide(ItemLangService, { isPt: (raw) => raw.startsWith('Classe'), load: async () => dictionaries, translate: (raw) => (raw === PT_ITEM ? 'Item Class: Helmets' : raw) });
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

// ---------- One search ----------
{
  const s = await open();
  const busy = later();
  site.searchUpgrades = async (o) => (await busy.wait, good(found(o.slotName)));
  s.maxPrice.set(0);
  const run = s.runSearch();
  await s.runSearch();
  progress({ stage: 'fetching', page: 2, pages: 10 });
  same([s.searching(), s.canSearch(), s.progressText()], [true, false, 'Baixando anúncios: página 2 de 10'], 'enquanto busca, a tela mostra em que página está');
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
  s.onlyUnique.set(true);
  await s.runSearch();
  s.pickSlot('Weapon 1', null);
  same([calls('searchUpgrades')[2].onlyUnique, s.onlyUnique()], [true, false], '"Buscar só este único" vale para o anel escolhido e desliga em outro espaço');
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
  s.anointBehaviour.set('Remove');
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
  s.onlyUnique.set(true);
  site.detectSlot = () => good({ matched: true, slot_name: 'Ring 1', item: { name: 'Anel', base_name: 'Ruby Ring' }, needs_temp_baseline: true });
  s.pob.requestTradeUpgradeFromItem('Item Class: Rings');
  await update();
  s.pickSlot('Weapon 1', null);
  await s.runSearch();
  same(calls('searchUpgrades').map((o) => [o.slotName, o.onlyUnique, o.baselineItemRaw]), [['Ring 1', false, 'Item Class: Rings'], ['Weapon 1', false, undefined]], 'o item enviado vale no lugar do único equipado, e só no espaço dele');
  same([s.tempBaselineLabel(), s.detectedNotice()], ['', ''], 'em outro espaço a tela não fala mais dele');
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
  ok(/has to be translated for PoB2/.test(s.error()) && !calls('detectSlot').length && s.canSearch(), 'item em português sem os dicionários: avisa e não manda ao PoB2 um texto que ele não lê: ' + s.error());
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
  same([s.error(), s.canSearch()], ['Ele reinicia sozinho. Tente de novo em alguns segundos.', false], 'PoB2 parou ao abrir: explica, sem o texto cru do motor');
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
done();
