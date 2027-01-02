// Usage: npm run test:upgrader-screen
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire, registerHooks } from 'node:module';
import { useAngularSignals } from './fixtures/angular-signals.mjs';
import { installTsHarness, provide } from './fixtures/test-harness.mjs';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const web = '../renderer/src/web/upgrader/';
const { pobInstallState } = await import('../renderer/src/web/background/pob-install.ts');
const { classArt } = await import(web + '../ui/class-art.ts');
const { weaponSetOf, weaponSets } = await import(web + '../builds/follow/weapon-sets.ts');
const { gearSlots, keepsPickedSlot, pobSlotName, screenSlot, slotKey } = await import(web + 'gear-slots.ts');
const { cardOfEquipped, cardOfListing } = await import(web + 'item-card.ts');
const { SORT_MODES, joinCopies, sortListings } = await import(web + 'listings.ts');
const { PT_BR } = await import('../renderer/src/web/i18n/pt-BR.ts');
const { EN } = await import('../renderer/src/web/i18n/en.ts');
const { activeStageFromPobXml } = createRequire(import.meta.url)('../main/src/follow/pob-follow.cjs');

const root = path.join(import.meta.dirname, '..');
const xml = fs.readFileSync(path.join(root, 'scripts/fixtures/follow/pob-zahduk.xml'), 'utf8');
let checked = 0;
let errors = 0;
const test = async (name, fn) => {
  checked++;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${err.message}`);
  }
};

test('every art in the table has its file', () => {
  const src = fs.readFileSync(path.join(root, 'renderer/src/web/ui/class-art.ts'), 'utf8');
  const names = [...src.matchAll(/^ {2}'?([a-z-]+)'?: \d+,/gm)].map((m) => m[1]);
  assert.equal(names.length, 37);
  for (const n of names) assert.ok(fs.existsSync(path.join(root, 'renderer/public/builds', `${n}.webp`)), n);
});

test('the ascendancy wins, the class stands in, an unknown name has no art', () => {
  assert.equal(classArt('Sorceress', 'Stormweaver').src, 'builds/stormweaver.webp');
  assert.equal(classArt('Sorceress', 'None').src, 'builds/sorceress.webp');
  assert.equal(classArt('Warrior', 'Smith of Kitava').src, 'builds/smith-of-kitava.webp');
  assert.equal(classArt('toString', 'constructor'), null);
  assert.equal(classArt('', ''), null);
});

test('while PoB2 is still being looked for, the page does not say it is missing', () => {
  const pob = (pobPath, busy, valid) => ({ pobConfig: () => ({ pobPath }), busy: () => busy, validation: () => (valid === undefined ? null : { valid }) });
  assert.equal(pobInstallState(pob('', true)), 'searching');
  assert.equal(pobInstallState(pob('', false)), 'missing');
  assert.equal(pobInstallState(pob('C:/PoB2', true)), 'ok');
  assert.equal(pobInstallState(pob('C:/PoB2', false, false)), 'bad');
});

test('PoB2 slot names', () => {
  assert.equal(pobSlotName('weapon'), 'Weapon 1');
  assert.equal(pobSlotName('flask2'), 'Flask 2');
  assert.equal(pobSlotName('charm3'), 'Charm 3');
  assert.equal(pobSlotName('nothing'), '');
});

const stage = activeStageFromPobXml(xml);
test('a build that uses another weapon set shows and searches that set', () => {
  const item = (name) => ({ name, base: name, rarity: 'RARE' });
  const st = { ...stage, items: [{ slot: 'weapon', ...item('A') }, { slot: 'offhand', ...item('B') }], otherWeapons: [{ slotName: 'Weapon 1 Swap', item: item('C') }] };
  const names = (...slots) => gearSlots(st, slots.map((slot_name) => ({ slot_name, is_jewel: false }))).filter((s) => /^Weapon/.test(s.slotName)).map((s) => [s.slotName, s.item?.name]);
  assert.deepEqual(names('Weapon 1', 'Weapon 2'), [['Weapon 1', 'A'], ['Weapon 2', 'B']]);
  assert.deepEqual(names('Weapon 1 Swap', 'Weapon 2 Swap'), [['Weapon 1', 'C'], ['Weapon 2', undefined]]);
  const asked = (set) => gearSlots(st, [{ slot_name: 'Weapon 1', is_jewel: false }], set).filter((s) => /^Weapon/.test(s.slotName)).map((s) => s.item?.name);
  assert.deepEqual([asked(0), asked(1), asked(2)], [['A', 'B'], ['A', 'B'], ['C', undefined]], 'the set asked for shows at once, before PoB2 answers');
  assert.deepEqual([weaponSets(st), weaponSets(stage), weaponSets(null)], [[1, 2], [], []]);
  assert.deepEqual(['Weapon 1', 'Weapon 2 Swap', 'Weapon 1 Set 3', 'Helmet'].map(weaponSetOf), [1, 2, 3, 0]);
  assert.equal(screenSlot('Weapon 2 Set 3'), 'Weapon 2');
  assert.equal(screenSlot('Helmet'), 'Helmet');
});

test('the character file brings the weapons of the other sets', () => {
  const swapped = activeStageFromPobXml(xml.replaceAll('name="Weapon 1 Swap"', 'name="-"').replaceAll('name="Weapon 1"', 'name="Weapon 1 Swap"'));
  assert.ok(swapped.otherWeapons.some((w) => w.slotName === 'Weapon 1 Swap' && w.item.base));
  assert.ok(!swapped.items.some((i) => i.slot === 'weapon'));
  assert.ok([...swapped.items, ...swapped.otherWeapons.map((w) => w.item)].every((i) => /^Rarity: /.test(i.raw)), 'with the text the simulator reads');
});

test('the stage brings the tree jewels with their socket', () => {
  const j = stage.jewels.find((x) => x.nodeId === 7960);
  assert.equal(j.slotName, 'Jewel 7960');
  assert.ok(j.item.base);
});

test('gear slots: all worn slots, jewels last, no repeated key, free sockets added once', () => {
  const plain = gearSlots(stage);
  assert.equal(new Set(plain.map((s) => s.key)).size, plain.length);
  assert.ok(plain.every((s) => s.slotName));
  for (const n of ['Weapon 1', 'Helmet', 'Belt', 'Flask 1', 'Flask 2']) assert.ok(plain.some((s) => s.slotName === n), n);
  const more = gearSlots(stage, [
    { slot_name: 'Jewel 7960', node_id: 7960, is_jewel: true },
    { slot_name: 'Jewel 11', node_id: 11, is_jewel: true },
    { slot_name: 'Helmet', is_jewel: false },
  ]);
  assert.equal(more.length, plain.length + 1);
  assert.equal(more.at(-1).key, slotKey('Jewel 11', 11));
  assert.equal(more.at(-1).item, null);
});

test('no character: no slots; an empty character still shows every slot', () => {
  assert.deepEqual(gearSlots(null), []);
  const bare = gearSlots({ items: [], jewels: [] });
  assert.ok(bare.length >= 12 && bare.every((s) => s.item === null));
  assert.ok(!bare.some((s) => s.slot === 'ring3' || s.kind === 'charm'));
});

test('equipped item: implicits first', () => {
  const c = cardOfEquipped({ slot: 'belt', name: 'a', base: 'b', rarity: 'RARE', implicitCount: 1, mods: ['x', 'y'] });
  assert.equal(c.rarity, 'rare');
  assert.deepEqual(c.mods.map((m) => m.kind), ['implicit', 'explicit']);
});

test('listing: order and kind of each mod', () => {
  const m = (text, extra = {}) => ({ text, ...extra });
  const explicit = [m('a', { tier: 'P1' }), m('b', { fractured: true }), m('c', { desecrated: true }), m('d', { crafted: true })];
  const c = cardOfListing(
    { rarity: 'RARE', properties: [{ label: 'Armour', value: '10' }], enchant_mods: [m('e')], rune_mods: [m('r')], implicit_mods: [m('i')], explicit_mods: explicit },
    [{ label: 'Level', value: '80' }],
    ['Corrupted'],
  );
  assert.deepEqual(c.mods.map((x) => x.kind), ['enchant', 'rune', 'implicit', 'explicit', 'fractured', 'desecrated', 'crafted']);
  assert.equal(c.mods[3].tier, 'P1');
  assert.deepEqual(c.props.map((p) => p.label), ['Armour', 'Level']);
});

const it = (id, stat_value, dps_pct, ehp_pct, price_div) => ({ id, stat_value, dps_pct, ehp_pct, price_div });
const list = [it('a', 1, 5, 9, 1), it('b', 3, 2, 1, 1000), it('c', 2.95, 9, 0, null), it('d', 2.9, 1, 3, 2)];
const order = (mode) => sortListings(list, mode).map((x) => x.id).join('');
test('listing order in each mode, without changing the original', () => {
  assert.equal(order('statValue'), 'bcda');
  assert.equal(order('price'), 'adbc');
  assert.equal(order('dps'), 'cabd');
  assert.equal(order('ehp'), 'adbc');
  assert.equal(order('weight'), 'abcd');
  assert.equal(order('statValuePrice'), 'dbac');
  assert.equal(SORT_MODES.length, 6);
  assert.deepEqual(list.map((x) => x.id), ['a', 'b', 'c', 'd']);
});

test('same score: the bigger gain comes first', () => {
  // PoB2 stops counting a stat at twice what it was.
  const same = [it('a', 2, 120, 0, 1), it('b', 2, 300, 0, 1), it('c', 2, 150, 10, 1)];
  assert.equal(sortListings(same, 'statValue').map((x) => x.id).join(''), 'bca');
  // Copies of a unique, all alike for the build.
  assert.equal(sortListings([it('a', 2, 5, 0, 10), it('b', 2, 5, 0, 2), it('c', 2, 5, 0, 4)], 'statValue').map((x) => x.id).join(''), 'bca', 'the cheapest first');
});

test('without poe.ninja prices, each currency stays together and in order', () => {
  const priced = (id, price_amount, price_currency, price_div, stat_value = 1) => ({ ...it(id, stat_value, 0, 0, price_div), price_amount, price_currency });
  const ads = [priced('a', 24, 'exalted'), priced('b', 5, 'divine', 5), priced('c', 2, 'exalted', undefined, 2), priced('d', 1, 'chaos', null), priced('e', 3, 'divine', 3), { ...it('f', 9, 0, 0, null), price_amount: null, price_currency: null }];
  assert.equal(sortListings(ads, 'price').map((x) => x.id).join('').replace('f', ''), 'ebdca');
  const money = sortListings(ads, 'statValuePrice').map((x) => x.id);
  assert.deepEqual([money.slice(0, 2), money.slice(2).sort()], [['e', 'b'], ['a', 'c', 'd', 'f']], 'value for money: a price that cannot be converted goes to the end, even on a better item');
});

test('more copies of a unique replace the ones already listed', () => {
  const shown = { uniques: [1], items: [{ id: 'a', unique: 'A' }, { id: 'b', unique: 'B' }], uniquesFound: { A: { total: 30, shown: 1 }, B: { total: 5, shown: 1 } }, partial: false };
  const r = joinCopies({ ...shown, queryId: 'q1' }, { queryId: 'q2', sessionExpired: true, items: [{ id: 'b', unique: 'B', again: true }, { id: 'c', unique: 'B' }], uniquesFound: { B: { total: 6, shown: 2 } }, partial: true });
  assert.deepEqual([r.queryId, r.sessionExpired], ['q1', true], 'a login that died meanwhile shows');
  assert.deepEqual([r.items.map((x) => x.id), r.items[1].again, r.total, r.evaluatedCount, r.partial, r.uniques], [['a', 'b', 'c'], true, 36, 3, true, [1]]);
});

test('a listing the character cannot wear goes last, except in the order of the site', () => {
  const blocked = list.map((x) => (x.id === 'b' ? { ...x, wear_warnings: [{ code: 'EQUIP_REQUIREMENT_NOT_MET', metric: 'strength' }] } : x));
  const ids = (mode) => sortListings(blocked, mode).map((x) => x.id).join('');
  assert.equal(ids('statValue'), 'cdab');
  assert.equal(ids('price'), 'adcb');
  assert.equal(ids('weight'), 'abcd');
});

test('a slot where no mod helps gets a plain message, in both languages', () => {
  assert.ok(PT_BR['pob.up.err.NO_MODS'] && EN['pob.up.err.NO_MODS']);
});

test('mods that could not be read get their own message, not "no mod helps"', () => {
  for (const texts of [PT_BR, EN]) {
    assert.ok(texts['pob.up.err.TYPE_MODS_FAILED']);
    assert.notEqual(texts['pob.up.err.TYPE_MODS_FAILED'], texts['pob.up.err.NO_MODS']);
  }
});

test('Comparar: anel novo procura o melhor espaço, e só a escolha do jogador fica', () => {
  const rings = [{ pob_slot: 'Ring 1' }, { pob_slot: 'Ring 2' }];
  assert.equal(keepsPickedSlot('Ring 1', 'Ring 1', rings), false);
  assert.equal(keepsPickedSlot('Ring 1', '', rings), true);
  assert.equal(keepsPickedSlot('Belt', '', rings), false);
});

test('Busca começa em qualquer moeda: a moeda da checagem de preço é só para mostrar', () => {
  const store = fs.readFileSync(path.join(root, 'renderer/src/web/upgrader/pob-upgrade.store.ts'), 'utf8');
  assert.match(store, /maxPriceType = signal\(''\)/);
  assert.doesNotMatch(store, /coreCurrency/);
});

// ---------- The picked listing and its buttons ----------
{
  const names = (...list) => Object.fromEntries(list.map((n) => [n, class {}]));
  const clipboard = { works: true, text: '' };
  const site = { asked: [], opened: [], answer: { ok: true, data: { success: true } } };
  const bridge = {
    clipboard: { write: async (text) => (clipboard.works ? ((clipboard.text = text), true) : Promise.reject(new Error('clipboard busy'))) },
    files: { openExternal: async (url) => void site.opened.push(url) },
    price: { travel: (...sent) => (site.asked.push(sent[0]), (site.sent = sent), Promise.resolve(site.answer)) },
  };
  const services = names('DataService', 'I18n', 'TPipe', 'PobUpgradeStore', 'UpgradeSearchService', 'WaystoneTradeService', 'UpgraderGearService');
  const parts = ['../compare/change-rows.component', '../ui/busy.directive', '../ui/icon.component', '../ui/select.component', './item-card.component', './gear-strip.component', './search-filters.component', './search-options.component', './search-status.component'];
  const drawn = names('ChangeRowsComponent', 'BusyDirective', 'IconComponent', 'SelectComponent', 'ItemCardComponent', 'GearStripComponent', 'SearchFiltersComponent', 'SearchOptionsComponent', 'SearchStatusComponent');
  installTsHarness({
    virtual: {
      '../background/bridge': { bridge },
      '../background/data.service': services,
      './bridge': { bridge },
      './data.service': services,
      '../i18n/i18n': services,
      '../map-check/waystone-trade.service': services,
      './pob-upgrade.store': services,
      './upgrade-search.service': services,
      './upgrader-gear.service': services,
      ...Object.fromEntries(parts.map((spec) => [spec, drawn])),
    },
  });
  const { signal } = useAngularSignals();
  const game = { lang: 'en' };
  const PT_NAMES = { bases: { 'Siege Crossbow': 'Besta de Cerco' }, uniques: { Greentusk: 'Presa Verde', 'Palm of the Dreamer': 'Palma do Sonhador' } };
  provide(services.DataService, { namesMode: () => game.lang, ptName: (en, kind) => PT_NAMES[kind]?.[en] });
  provide(services.I18n, { t: (k, p) => (EN[k] ?? k).replace(/\{(\w+)\}/g, (_, name) => p[name]), locale: () => 'en-US' });
  const result = signal(null);
  const store = { sold: signal(new Set()), sortMode: signal('dps'), selectedId: signal(''), onlyBetter: signal(false), uniquePicked: signal(''), resultSlot: signal({ empty: 'EMPTY' }), result };
  const searching = signal(false);
  provide(services.PobUpgradeStore, store);
  const limits = { maxPrice: signal(null), maxPriceType: signal(''), copiesOld: signal(true) };
  const asked = [];
  provide(services.UpgradeSearchService, { ...limits, result, itemName: (n) => n, fmtNum: String, slotName: () => 'Ring 1', activeSlot: () => null, searching, measuredAsSold: () => false, fetchPages: () => 10, searchCopies: (u, pages) => void asked.push([u.name, pages]) });
  provide(services.WaystoneTradeService, {});
  provide(services.UpgraderGearService, { selected: () => null });
  const { TradeSiteService } = await import('../renderer/src/web/background/trade-site.service.ts');
  provide(TradeSiteService, new TradeSiteService());
  const { ListingActionsService } = await import(web + 'listing-actions.service.ts');
  provide(ListingActionsService, new ListingActionsService());
  const { ListingPanelComponent } = await import(web + 'listing-panel.component.ts');
  const { SearchTabComponent } = await import(web + 'search-tab.component.ts');
  const panel = new ListingPanelComponent();
  const pick = (id) => panel.item.set({ id, hideout_token: `token-${id}`, card: {}, compare_lines: [] });

  // Regression: "copied" showed even when Windows refused the copy, and the player pasted something else in the chat.
  await test('copiar o sussurro ou o link com a área de transferência ocupada não diz que copiou', async () => {
    const tab = new SearchTabComponent();
    pick('a');
    await panel.copy('@Seller hi', 'whisper');
    await tab.copyLink('https://site');
    assert.deepEqual([clipboard.text, panel.notice(), tab.copied()], ['https://site', { text: EN['pob.up.copied.whisper'], bad: false }, true]);
    pick('b');
    result.set({ items: [] });
    assert.deepEqual([panel.notice().text, tab.copied()], ['', false]);
    clipboard.works = false;
    await panel.copy('@Seller hi', 'whisper');
    await tab.copyLink('https://other');
    assert.deepEqual([clipboard.text, panel.notice(), tab.copied()], ['https://site', { text: EN['regex.copyFail'], bad: true }, false]);
    clipboard.works = true;
    const late = panel.copy('@Seller hi', 'item');
    pick('a');
    await late;
    assert.equal(panel.notice().text, '');
  });

  await test('resultado: só os que melhoram, os números que o jogador escolheu e nenhum melhor que o dele', async () => {
    const tab = new SearchTabComponent();
    const stat = (name, percent_change, weight_mult = 1) => ({ stat: name, label: name, percent_change, weight_mult });
    const ad = (id, score_percent, extra) => ({ id, name: id, score_percent, stat_value: score_percent, dps_pct: 0, ehp_pct: 0, price_currency: 'divine', price_div: 1, card: {}, compare_lines: [], stat_details: [stat('FullDPS', -35.9), stat('EffectiveLootRarityMod', 46.7), stat('Mana', 0.01), stat('Life', 9, 0)], ...extra });
    store.sortMode.set('statValue');
    result.set({ items: [ad('up', 5), ad('down', -3), ad('heavy', 9, { wear_warnings: [{ code: 'X' }] })], ratesKnown: true });
    assert.deepEqual([tab.better(), tab.noneBetter(), tab.items().map((x) => x.id)], [1, false, ['up', 'down', 'heavy']]);
    assert.deepEqual(tab.otherStats(tab.items()[0]).map((d) => d.stat), ['EffectiveLootRarityMod']);
    store.onlyBetter.set(true);
    assert.deepEqual(tab.items().map((x) => x.id), ['up']);
    result.set({ items: [ad('down', -3)], ratesKnown: true });
    assert.deepEqual([tab.noneBetter(), tab.items().length, tab.none(result())], [false, 0, EN['upg.noneBetter'].replace('{n}', '1')]);
    store.onlyBetter.set(false);
    assert.equal(tab.noneBetter(), true, 'said once: over the list, or in its place');
    result.set({ items: [ad('a', 1), ad('b', 1, { price_currency: 'exalted', price_div: null })], ratesKnown: false });
    store.sortMode.set('price');
    assert.equal(tab.pricesUnknown(), true);
    store.sortMode.set('dps');
    assert.equal(tab.pricesUnknown(), false);
    result.set({ items: [], filteredOutCount: 100 });
    assert.match(tab.none(result()), /do not fit in Ring 1/);
    result.set({ items: [], filteredOutCount: 0 });
    assert.equal(tab.none(result()), 'EMPTY');
    // Uniques: the count and the words are about the one picked, and nothing is said about copies nobody asked for yet.
    const [found, none] = [{ total: 9, shown: 1 }, { total: 0, shown: 0 }];
    result.set({ uniques: [1], uniquesFound: { A: found, B: found, C: none }, items: [ad('a', 5, { unique: 'A' }), ad('b', -5, { unique: 'B' })] });
    const says = (name) => (store.uniquePicked.set(name), [tab.better(), tab.items().length, tab.items().length ? '' : tab.none(result())]);
    store.onlyBetter.set(true);
    assert.deepEqual(['', 'A', 'B', 'C', 'D'].map(says), [[1, 1, ''], [1, 1, ''], [0, 0, EN['upg.noneBetter'].replace('{n}', '1')], [0, 0, EN['upg.uniq.none']], [0, 0, '']]);
    store.onlyBetter.set(false);
    searching.set(true);
    assert.deepEqual(says('C'), [0, 0, ''], 'still asking the site');
    searching.set(false);
    store.uniquePicked.set('');
    result.set({ uniques: [1], uniquesFound: {}, items: [] });
    assert.deepEqual([tab.onlyRanked(), tab.none(result())], [true, EN['upg.uniq.pick']], 'only the ranking: says to click one, with no "0 listings"');
    result.set({ uniques: [], uniquesFound: {}, items: [] });
    assert.equal(tab.none(result()), '', 'no unique to click');
  });

  await test('ranking of uniques: what each card says, and only a click asks the site', async () => {
    const { UniqueRankingComponent } = await import(web + 'unique-ranking.component.ts');
    const box = new UniqueRankingComponent();
    const [a, off] = [{ name: 'A', on_site: true, price_div: 3, lines: [] }, { name: 'X', on_site: false, lines: [] }];
    box.result.set({ uniques: [a, off], uniquesFound: {}, currencyRates: { divine: 1, exalted: 0.01 } });
    assert.deepEqual([box.state(a).text, box.state(off).text, asked], [EN['upg.uniq.search'], EN['upg.uniq.offSite'], []]);
    limits.maxPrice.set(100);
    assert.equal(box.state(a).text, EN['upg.uniq.overPrice'], 'by the price on screen now');
    limits.maxPriceType.set('divine');
    assert.equal(box.state(a).text, EN['upg.uniq.search']);
    box.pick(off);
    box.pick(a);
    assert.deepEqual([asked, store.uniquePicked()], [[['A', 10]], 'A']);
    box.result.update((r) => ({ ...r, uniquesFound: { A: { total: 9, shown: 9, pages: 1 } } }));
    box.pick(a);
    assert.deepEqual([asked.length, store.uniquePicked()], [2, 'A'], 'filters changed: the same unique is asked again');
    limits.copiesOld.set(false);
    box.pick(a);
    box.pick(a);
    assert.deepEqual([asked.length, store.uniquePicked()], [2, 'A'], 'same filters: off and on again asks nothing');
    store.uniquePicked.set('');
  });

  test('the ranking of uniques has no transparency, which made this screen stutter', () => {
    assert.doesNotMatch(fs.readFileSync(path.join(root, 'renderer/src/web/upgrader/unique-ranking.component.scss'), 'utf8'), /opacity|backdrop/);
  });

  await test('viajar ao refúgio: um pedido por clique, a resposta fica no anúncio dela e o botão continua até o item ser vendido', async () => {
    pick('a');
    const first = panel.travel();
    panel.travel();
    pick('b');
    await first;
    assert.deepEqual([site.asked, panel.notice().text, panel.travelling()], [['token-a'], '', false]);
    pick('a');
    await panel.travel();
    assert.deepEqual([panel.canTravel(), site.asked], [true, ['token-a', 'token-a']]);
    site.answer = { ok: false, error: 'too many requests', status: 429 };
    pick('b');
    await panel.travel();
    assert.deepEqual([panel.canTravel(), panel.notice().bad], [true, true]);
    assert.match(panel.notice().text, /too many requests/);
    site.answer = { ok: true, data: { success: false } };
    await panel.travel();
    assert.deepEqual([panel.canTravel(), panel.notice().bad], [true, true]);
    assert.match(panel.notice().text, /did not accept/, 'o site não aceitou: diz isso');
    site.answer = { ok: false, error: 'sold already', code: 'sold' };
    await panel.travel();
    assert.deepEqual([panel.canTravel(), panel.notice().bad], [false, true]);
    assert.match(panel.notice().text, /sold already/);
    pick('a');
    assert.equal(panel.canTravel(), true);
    result.set({ items: [], queryId: 'q1' });
    await panel.travel();
    assert.deepEqual(site.sent.slice(0, 3), ['token-a', 'a', 'q1']);
  });

  await test('viajar ao refúgio: preço que mudou aparece na lista e no botão, e o clique seguinte vai', async () => {
    const ad = (id, amount, currency, div) => ({ id, name: id, price_amount: amount, price_currency: currency, price_div: div, whisper: 'old', hideout_token: `token-${id}`, card: {}, compare_lines: [] });
    const tab = new SearchTabComponent();
    store.sortMode.set('price');
    store.sold.set(new Set());
    result.set({ items: [ad('a', 1, 'divine', 1), ad('b', 200, 'exalted', 2)], queryId: 'q1' });
    panel.item.set(tab.active());
    const changed = { listing: { price: { amount: 600, currency: 'exalted' }, whisper: 'new', hideout_token: 'fresh' } };
    site.answer = { ok: true, data: { success: false, changed } };
    await panel.travel();
    assert.deepEqual(site.sent[3], { amount: 1, currency: 'divine' });
    assert.deepEqual(tab.items().map((x) => [x.id, x.price_div]), [['b', 2], ['a', 6]]);
    assert.equal(tab.active().id, 'a');
    panel.item.set(tab.active());
    assert.deepEqual(panel.notice(), { text: EN['price.travelChanged'], bad: true });
    site.answer = { ok: true, data: { success: true } };
    await panel.travel();
    assert.deepEqual([site.sent, panel.item().whisper], [['fresh', 'a', 'q1', { amount: 600, currency: 'exalted' }], 'new']);
    changed.listing.price = { amount: 3, currency: 'chaos' };
    site.answer = { ok: true, data: { success: false, changed } };
    await panel.travel();
    assert.deepEqual(tab.items().map((x) => [x.id, x.price_amount, x.price_div]), [['b', 200, 2], ['a', 3, null]]);
  });

  await test('casinha da lista: escolhe o anúncio, pede a viagem dele e a resposta aparece no cartão', async () => {
    const tab = new SearchTabComponent();
    const row = (id, more = {}) => ({ id, hideout_token: `token-${id}`, exact_search_url: '', card: {}, compare_lines: [], ...more });
    site.asked = [];
    site.answer = { ok: true, data: { success: true } };
    result.set({ items: [], queryId: 'q2' });
    tab.travel(row('r1'));
    tab.travel(row('r2'));
    await new Promise((r) => setTimeout(r));
    pick('r1');
    assert.deepEqual([site.asked, tab.actions.travelling()], [['token-r1'], '']);
    await tab.actions.travel(row('r1'));
    assert.deepEqual([panel.notice().text !== '', panel.notice().bad], [true, false]);
    tab.select('r2');
    assert.equal(panel.notice().text, '');
    assert.equal(tab.actions.canTravel(row('r3', { hideout_token: undefined })), false);
    assert.equal(tab.actions.tradeUrl(row('r3', { exact_search_url: 'https://one' })), 'https://one');
  });

  await test('carrinho e casinha de cada linha valem para o anúncio dela, e não para o escolhido ou o primeiro', async () => {
    const tab = new SearchTabComponent();
    const [open, travel] = ['actions\\.open', 'travel'].map((name) => {
      const [, expression] = new RegExp(`\\(click\\)="(${name}\\([^"]*)"`).exec(fs.readFileSync(path.join(root, 'renderer/src/web/upgrader/search-tab.component.html'), 'utf8'));
      // What Angular does with the text of a listener.
      return new Function('tab', 'it', `with (tab) return ${expression};`);
    });
    const ad = (id, exact_search_url) => ({ id, name: id, hideout_token: `token-${id}`, exact_search_url, card: {}, compare_lines: [] });
    const rows = [ad('r1', 'https://site/r1'), ad('r2', 'https://site/r2'), ad('r3', 'https://site/r3'), ad('r4', '')];
    result.set({ items: rows, queryId: 'q3', fullTradeUrl: 'https://site/all' });
    tab.select('r2');
    Object.assign(site, { asked: [], opened: [] });
    await open(tab, rows[2]);
    await open(tab, rows[3]);
    assert.deepEqual(site.opened, ['https://site/r3', 'https://site/all'], 'abre o próprio anúncio; sem o endereço dele, a busca inteira');
    travel(tab, rows[2]);
    await new Promise((r) => setTimeout(r));
    assert.deepEqual([site.asked, tab.active().id], [['token-r3'], 'r3']);
  });

  // Regression: a weapon, or any search without login, goes with the base in English, which the Portuguese site refuses.
  await test('abrir no trade com os nomes em português: a base vai em português; sem tradução, abre o site em inglês', async () => {
    const { tradeLinkQuery, tradeSearchUrl } = await import('../renderer/src/web/background/trade-link.ts');
    const tab = new SearchTabComponent();
    const open = async (query) => {
      const url = tradeSearchUrl('Dawn', { query });
      site.opened.length = 0;
      await tab.actions.open({ id: 'x', exact_search_url: url });
      return { url, got: site.opened[0], query: await tradeLinkQuery(site.opened[0]) };
    };
    const base = { type: 'Siege Crossbow', status: { option: 'securable' } };
    const en = await open(base);
    assert.equal(en.got, en.url);
    game.lang = 'pt';
    const pt = await open(base);
    assert.match(pt.got, /^https:\/\/pathofexile2\.com\/br\/trade\/search\/poe2\/Dawn\//);
    assert.deepEqual(pt.query, { ...base, type: 'Besta de Cerco' });
    const unknown = await open({ type: 'Brand New Crossbow' });
    assert.equal(unknown.got, unknown.url);
    const byStats = await open({ stats: [] });
    assert.equal(byStats.got, byStats.url.replace('.com/', '.com/br/'));
    site.opened.length = 0;
    await tab.openSite(tradeSearchUrl('Dawn', { query: { name: 'Greentusk' } }));
    assert.deepEqual(await tradeLinkQuery(site.opened[0]), { name: 'Presa Verde' }, 'o link da busca inteira também');
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url) => ({ json: async () => JSON.parse(fs.readFileSync(path.join(root, 'renderer/public', url), 'utf8')) });
    assert.deepEqual((await open({ type: 'Ancestral Cry' })).query, { type: 'Clamor Ancestral' }, 'gema');
    assert.deepEqual((await open({ type: 'Inferno' })).query, { type: 'Inferno' }, 'gema com o nome antigo no site');
    globalThis.fetch = realFetch;
    const odd = await open({ name: 'Palm of the Dreamer', type: 'Siege Crossbow' });
    assert.equal(odd.got, odd.url, 'único que o site em português põe em outra base');
    const league = 'https://pathofexile2.com/trade/search/poe2/Dawn';
    for (const [url, want] of [[league + '/AbC123', league + '/AbC123'], [league + '?q=%7B%7D', league + '?q=%7B%7D'], [league, league.replace('.com/', '.com/br/')]]) {
      site.opened.length = 0;
      await tab.openSite(url);
      assert.equal(site.opened[0], want, 'busca que não dá para ler fica no site em inglês');
    }
    game.lang = 'en';
  });
}

console.log(errors ? `\n${errors} de ${checked} testes falharam.` : `Tela do Upgrader: ${checked} testes ok.`);
process.exit(errors ? 1 : 0);
