// Usage: npm run test:economy
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import Module, { registerHooks } from 'node:module';
import * as m from '../dataParser/status-economy/economy-math.mjs';
import { keepRetries, lastTraded, loadImages, pendingRetries, pickLeagues, previousLeagues, readState, stateOrFresh, summary } from '../dataParser/status-economy/economy-hourly.mjs';
import { loadBaseItems } from '../dataParser/status-economy/exchange-api.mjs';

registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const view = await import('../renderer/src/web/economy/economy-history.ts');
const trade = await import('../renderer/src/web/economy/economy-trade.ts');

const { EXALTED: EX, DIVINE: DIV, CHAOS: CH, HOUR, DAY } = m;
const OMEN = 'Metadata/Items/Currency/OmenTest';
const RUNE = 'Metadata/Items/SoulCores/TestRune';
let checks = 0;
const test = (name, fn) => {
  try {
    fn();
    checks++;
  } catch (err) {
    console.log(`ERRO: ${name}\n${err.message}`);
    process.exitCode = 1;
  }
};
const market = (a, b, va, vb, lo = [1, vb / va], hi = lo) => ({
  league: 'L',
  market_id: `${a}|${b}`,
  market_pair: [a, b],
  volume_traded: { [a]: va, [b]: vb },
  lowest_ratio: { [a]: lo[0], [b]: lo[1] },
  highest_ratio: { [a]: hi[0], [b]: hi[1] },
});
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);

test('lê o par e as taxas mínima e máxima', () => {
  const r = m.readMarket(market(DIV, EX, 10, 3000, [1, 290], [1, 310]));
  assert.equal(r.a, DIV);
  near(r.vwap, 300);
  near(r.lo, 290);
  near(r.hi, 310);
  assert.equal(m.readMarket(market(DIV, EX, 0, 10)), null);
  assert.equal(m.readMarkets([market(DIV, EX, 1, 300), { ...market(CH, EX, 1, 10), league: 'X' }], 'L').length, 1);
});

test('preço em Exalted direto e por outra moeda', () => {
  const { prices, units } = m.hourPrices(m.readMarkets([market(DIV, EX, 10, 3000), market(OMEN, DIV, 20, 10), market(CH, EX, 100, 1000)]));
  near(prices.get(EX), 1);
  near(prices.get(DIV), 300, 1e-3);
  near(prices.get(OMEN), 150, 1e-3);
  near(prices.get(CH), 10, 1e-3);
  assert.equal(units.get(DIV), 20);
});

test('preço da hora: uma troca cara e isolada não puxa o preço de um item barato', () => {
  // Real hour (21/12): 2860 Lesser Jeweller's for 134 ex, but also 388 for 2 Divine (~600 ex) and 1293 for 24 Chaos.
  const LJ = 'Metadata/Items/Currency/TestLesserJeweller';
  const mk = m.readMarkets([market(DIV, EX, 100, 31000), market(CH, EX, 1000, 12900), market(LJ, EX, 2860, 134), market(LJ, DIV, 388, 2), market(LJ, CH, 1293, 24)]);
  const { prices } = m.hourPrices(mk);
  near(prices.get(LJ), 134 / 2860, 0.1);
  near(prices.get(DIV), 310, 1e-3);
  near(prices.get(CH), 12.9, 1e-3);
});

test('mediana ponderada', () => {
  assert.equal(m.weightedMedian([[1, 1], [100, 1], [2, 5]]), 2);
  assert.equal(m.weightedMedian([[5, 0], [Number.NaN, 3]]), null);
  assert.equal(m.weightedMedian([]), null);
});

test('pico de uma hora não entra no bloco de 12 h, no preço de agora nem no dia do começo de liga', () => {
  const t0 = 700_000 * HOUR;
  const hours = Array.from({ length: 12 }, (_, i) => t0 + i * HOUR);
  const p = hours.map((_, i) => (i === 5 ? 185 : 1.5));
  const v = hours.map((_, i) => (i === 5 ? 30000 : 20000));
  const b = m.buckets(hours, p, v, t0 + 12 * HOUR, 1);
  near(b.p[0], 1.5);
  near(m.priceAt(p, v, 6), 1.5);
  // Artificer's Orb, day 7 of Conquerors of Wraeclast: one hour at ~2700 ex among hours at ~1.5 ex.
  const week = [];
  for (let h = 0; h < 8 * 24; h += 2) week.push({ t: t0 + h * HOUR, prices: new Map([[OMEN, h === 6 * 24 + 4 ? 2700 : h < 24 ? 1 : 1.5]]), units: new Map([[OMEN, h === 6 * 24 + 4 ? 80 : 50]]) });
  near(m.leagueStartStats(week, t0)[OMEN].d7, 1.5);
});

test('margem do par: espalhamento, erro de digitação e arredondamento do jogo', () => {
  near(m.pairMargin(m.readMarket(market(OMEN, CH, 10, 220, [1, 20], [1, 23]))), 0.15);
  assert.equal(m.pairMargin(m.readMarket(market(DIV, EX, 10, 3000, [1, 40], [1, 310]))), null);
  assert.equal(m.pairMargin(m.readMarket(market(OMEN, DIV, 10, 35, [1, 3], [1, 4]))), 0);
});

test('par mostrado como preço do item mais caro na moeda mais barata', () => {
  const mk = m.readMarkets([market(CH, OMEN, 2200, 100, [23, 1], [20, 1]), market(CH, EX, 1000, 100)]);
  const { prices } = m.hourPrices(mk);
  const [p] = m.marginPairs(mk, prices, { [`${CH}|${OMEN}`]: [0.1, 0.12, null, 0.05] });
  assert.equal(p.item, OMEN);
  assert.equal(p.cur, CH);
  near(p.buy, 20);
  near(p.sell, 23);
  near(p.m, 0.15, 1e-3);
  assert.equal(p.hits, 3);
  assert.equal(p.vh, 100);
});

test('voltas: acha ganho num triângulo e ignora o que não dá lucro', () => {
  // 100 ex → 1/3 div → 10/3 omen → 105 ex: the omen sells for more than the divine route costs.
  const mk = m.readMarkets([market(DIV, EX, 100, 30000), market(OMEN, DIV, 1000, 100), market(OMEN, EX, 1000, 31500)]);
  const { prices } = m.hourPrices(mk);
  const loops = m.findLoops(mk, prices, { minLegEx: 1 });
  const best = loops[0];
  assert.ok(best, 'nenhuma volta');
  assert.deepEqual(best.steps[0], best.steps[3]);
  assert.ok(best.gain > 0.03 && best.gain < 0.08, `ganho ${best.gain}`);
  assert.equal(loops.length, 1, 'a mesma volta começando de outra moeda');
  assert.equal(best.steps[0], EX);
  const flat = m.readMarkets([market(DIV, EX, 100, 30000), market(OMEN, DIV, 1000, 100), market(OMEN, EX, 1000, 30000)]);
  assert.equal(m.findLoops(flat, m.hourPrices(flat).prices, { minLegEx: 1 }).length, 0);
});

test('subida do começo de liga: dia 1 contra dia 7', () => {
  const start = 1_000_000 * HOUR;
  const hours = [];
  for (let h = 0; h < 8 * 24; h += 2) {
    const d = Math.floor(h / 24);
    hours.push({ t: start + h * HOUR, prices: new Map([[OMEN, d === 0 ? 10 : d === 6 ? 40 : 20]]), units: new Map([[OMEN, 5]]) });
  }
  const s = m.leagueStartStats(hours, start)[OMEN];
  near(s.d1, 10);
  near(s.d7, 40);
  near(s.chg, 3);
  near(s.vx, 106);
  near(m.meanChange([1, 3]), Math.sqrt(8) - 1);
  const rel = m.againstDivine({ [m.DIVINE]: { d1: 50, d7: 200, chg: 3, vx: 1 }, [OMEN]: { d1: 10, d7: 80, chg: 7, vx: 1 }, [m.EXALTED]: { d1: 1, d7: 1, chg: 0, vx: 1 } });
  near(rel.items[OMEN].chg, 1);
  near(rel.items[m.EXALTED].chg, -0.75);
  assert.equal(rel.items[m.DIVINE], undefined);
  assert.equal(rel.div1, 50);
  assert.equal(m.meanChange([]), null);
  const thin = hours.map((h) => ({ ...h, units: new Map([[OMEN, h.t - start < DAY ? 0.5 : 5]]) }));
  near(m.leagueStartStats(thin, start)[OMEN].d1, 20);
  assert.equal(m.volumeLevel(5000), 'high');
  assert.equal(m.volumeLevel(10), 'low');
});

test('nota de tendência: subida firme × sobe e desce', () => {
  const up = m.trendScore({ c24: 0.05, c7: 0.3, c30: 0.5, refsUp: 3, refsN: 3, volEx: 10000, vola: 0.03, coverage: 1, unitsPerHour: 100 });
  assert.ok(up.score >= 70, `nota ${up.score}`);
  assert.equal(up.verdict, 'strong');
  assert.equal(up.conf, 4);
  const down = m.trendScore({ c24: -0.05, c7: -0.3, c30: -0.4, refsUp: 0, refsN: 3, volEx: 100, vola: 0.04, coverage: 0.9, unitsPerHour: 50 });
  assert.equal(down.verdict, 'falling');
  const wild = m.trendScore({ c24: 0.1, c7: 0.2, c30: 0, refsUp: 2, refsN: 3, volEx: 100, vola: 0.4, coverage: 0.2, unitsPerHour: 1 });
  assert.equal(wild.verdict, 'risky');
  assert.equal(wild.conf, 1);
});

test('histórico de hora em hora: alinhado, fora de ordem e limitado', () => {
  const s = m.emptyState('L');
  const t0 = 500_000 * HOUR;
  m.addHour(s, t0 + 2 * HOUR, m.readMarkets([market(DIV, EX, 1, 300)]), 3);
  m.addHour(s, t0, m.readMarkets([market(DIV, EX, 1, 280), market(OMEN, EX, 1, 50)]), 3);
  m.addHour(s, t0 + HOUR, m.readMarkets([market(DIV, EX, 1, 290)]), 3);
  assert.deepEqual(s.hours, [t0, t0 + HOUR, t0 + 2 * HOUR]);
  assert.deepEqual(s.items[DIV].p, [280, 290, 300]);
  assert.deepEqual(s.items[OMEN].p, [50, null, null]);
  m.addHour(s, t0 + 3 * HOUR, m.readMarkets([market(DIV, EX, 1, 310)]), 3);
  assert.equal(s.hours.length, 3);
  assert.equal(s.items[OMEN], undefined);
  m.addHour(s, t0 + 3 * HOUR, m.readMarkets([market(DIV, EX, 1, 999)]), 3);
  assert.deepEqual(s.items[DIV].p, [290, 300, 310]);
});

test('resumo do item: 24h, 7d e série', () => {
  const s = m.emptyState('L');
  const t0 = 600_000 * HOUR;
  for (let h = 0; h <= 8 * 24; h++) m.addHour(s, t0 + h * HOUR, m.readMarkets([market(DIV, EX, 10, 10 * (200 + h)), market(OMEN, EX, 10, 100)]));
  const sum = m.itemSummary(s, DIV, { n: 'Divine Orb' });
  assert.equal(sum.n, 'Divine Orb');
  near(sum.c24, (392 - 1) / (368 - 1) - 1, 0.02);
  assert.ok(sum.c7 > 0.5, `7d ${sum.c7}`);
  assert.equal(sum.c30, null);
  assert.equal(sum.s.length, 60);
  assert.ok(sum.s.at(-1) > sum.s.find((x) => x !== null));
  assert.equal(m.itemSummary(s, OMEN).c24, 0);
});

test('categoria pelo id e pela classe', () => {
  assert.equal(m.categoryOf('Metadata/Items/Currency/OmenX', { item_class: 'Omen', name: 'Omen of Light' }), 'Ritual');
  assert.equal(m.categoryOf('Metadata/Items/SoulCores/X', { item_class: 'SoulCore', name: 'Greater Desert Rune' }), 'Runes');
  assert.equal(m.categoryOf('Metadata/Items/SoulCores/Y', { item_class: 'SoulCore', name: "Quipolatl's Thesis" }), 'SoulCores');
  assert.equal(m.categoryOf('Metadata/Items/Currency/Z', { item_class: 'StackableCurrency', name: 'Greater Essence of Battle' }), 'Essences');
  assert.equal(m.categoryOf('Metadata/Items/Gems/SkillGemUncut20', { item_class: 'UncutSkillGemStackable', name: 'Uncut Skill Gem (Level 20)' }), 'UncutGems');
  assert.equal(m.categoryOf('Metadata/Items/MapFragments/K', { item_class: 'VaultKey', name: 'Key' }), 'Fragments');
  assert.equal(m.categoryOf(DIV, { item_class: 'StackableCurrency', name: 'Divine Orb' }), 'Currency');
});

// App side: ordering of the league start list and the price shown in Exalted or Divine.
const ls = (name, per, vol = 'mid') => ({ id: name, name, cat: 'Currency', img: '', per, avg: per.filter(Boolean).reduce((a, x) => a + x.chg, 0) / per.filter(Boolean).length, up: per.filter((x) => x && x.chg > 0).length, of: per.filter(Boolean).length, vol });
const L = (chg) => ({ d1: 1, d7: 1 + chg, chg, vx: 100 });
const items = [ls('A', [L(1), L(2), L(3)]), ls('B', [L(5), null, L(-0.5)], 'low'), ls('C', [L(-0.4), L(-0.3), L(-0.6)], 'high')];

const data = { items, leagues: [{ div1: null, div7: null }, { div1: null, div7: null }, { div1: null, div7: null }] };

test('começo de liga: média, só a última e vender cedo', () => {
  assert.deepEqual(view.rankLeagueStart(data, { mode: 'avg', dir: 'buy', minVol: 'low' }).map((r) => r.item.name), ['A', 'B', 'C']);
  assert.deepEqual(view.rankLeagueStart(data, { mode: 'last', dir: 'buy', minVol: 'low' }).map((r) => r.item.name), ['A', 'B', 'C']);
  assert.deepEqual(view.rankLeagueStart(data, { mode: 'last', dir: 'sell', minVol: 'low' }).map((r) => r.item.name), ['C', 'B', 'A']);
  assert.deepEqual(view.rankLeagueStart(data, { mode: 'avg', dir: 'buy', minVol: 'mid' }).map((r) => r.item.name), ['A', 'C']);
  const a = view.rankLeagueStart(data, { mode: 'avg', dir: 'buy', minVol: 'low' })[0];
  near(a.chg, Math.cbrt(24) - 1);
  near(a.d1, 1);
  // Prices go through Divine at each league's rate: 1 ex at 10 ex/div and 1 ex at 20 ex/div, geometric mean sqrt(0.1 × 0.05) div, shown at 15 ex/div.
  const two = { items: [ls('D', [{ d1: 1, d7: 4, chg: 1, vx: 1 }, { d1: 1, d7: 4, chg: 1, vx: 1 }])], leagues: [{ div1: 10, div7: 20 }, { div1: 20, div7: 40 }] };
  const d = view.rankLeagueStart(two, { mode: 'avg', dir: 'buy', minVol: 'low' })[0];
  near(d.d1, Math.sqrt(0.1 * 0.05) * 15);
  near(d.div1, 15);
  near(d.chg, 1);
});

test('preço em Exalted ou Divine', () => {
  assert.deepEqual(view.priceIn(50, 300), { value: 50, unit: 'ex' });
  assert.deepEqual(view.priceIn(600, 300), { value: 2, unit: 'div' });
  assert.deepEqual(view.priceIn(600, null), { value: 600, unit: 'ex' });
  assert.deepEqual(view.priceIn(300, 300, m.DIVINE), { value: 300, unit: 'ex' });
});

test('nota: filtros da tabela', () => {
  const rows = [
    { id: '1', n: 'Omen of Light', c: 'Ritual', vh: 300, vx: 9000 },
    { id: '2', n: 'Divine Orb', c: 'Currency', vh: 9000, vx: 1e6 },
  ];
  assert.deepEqual(view.filterItems(rows, { cat: 'Ritual', text: '' }).map((r) => r.id), ['1']);
  assert.deepEqual(view.filterItems(rows, { cat: '', text: 'divine' }).map((r) => r.id), ['2']);
});

test('gamble: bases pelo único mais caro', () => {
  const catalog = [
    { name: 'Astramentis', base: 'Onyx Amulet' },
    { name: 'Headhunter', base: 'Heavy Belt' },
    { name: 'Other Belt', base: 'Heavy Belt' },
    { name: 'No Price', base: 'Plain Ring' },
  ];
  const prices = { Astramentis: 8, Headhunter: 240 };
  const rows = trade.gambleRows(catalog, (n) => (prices[n] ? { div: prices[n], icon: '' } : null));
  assert.deepEqual(rows.map((r) => r.base), ['Heavy Belt', 'Onyx Amulet']);
  assert.equal(rows[0].best, 240);
  assert.deepEqual(rows[0].uniques.map((u) => u.name), ['Headhunter', 'Other Belt']);
});

test('trade: busca da base branca e anúncio mais barato', () => {
  const q = trade.baseSearch('Heavy Belt');
  assert.equal(q.query.type, 'Heavy Belt');
  assert.equal(q.query.filters.type_filters.filters.rarity.option, 'normal');
  assert.match(trade.searchUrl('Conquerors of Wraeclast', q), /^https:\/\/pathofexile2\.com\/trade\/search\/poe2\/Conquerors%20of%20Wraeclast\/H4sI[\w-]+$/);
  assert.equal(trade.uniqueSearch('Headhunter', 'Heavy Belt').query.name, 'Headhunter');
  // The site already ranked them across currencies: 2 exalted is cheaper than 1 divine, so the first priced one wins.
  assert.deepEqual(trade.firstPricedListing([null, { listing: {} }, { listing: { price: { amount: 0, currency: 'chaos' } } }, { listing: { price: { amount: 2, currency: 'exalted' } } }, { listing: { price: { amount: 1, currency: 'divine' } } }]), { amount: 2, currency: 'exalted' });
  assert.equal(trade.firstPricedListing([]), null);
});

const fakeNet = {};
const loadMain = Module._load;
Module._load = function (req, ...rest) {
  return req === 'electron' ? { net: fakeNet } : loadMain.call(this, req, ...rest);
};
const hist = Module.createRequire(import.meta.url)('../main/src/trade/economy-history.cjs');
Module._load = loadMain;

test('app: só campos conhecidos do arquivo passam', () => {
  const { clean, leagueSlug } = hist;
  assert.equal(leagueSlug('HC Conquerors of Wraeclast'), 'hc-conquerors-of-wraeclast');
  assert.equal(clean({ v: 2, items: [] }, 'L'), null);
  const c = clean({ v: 1, items: [{ id: DIV, n: 'Divine Orb', img: 'javascript:alert(1)', p: '3', verdict: 'evil', s: [1, 'x'], extra: 1 }], pairs: [{ item: DIV, m: 0.1 }], loops: 'no' }, 'L');
  assert.equal(c.items[0].img, '');
  assert.equal(c.items[0].p, 0);
  assert.equal(c.items[0].verdict, 'steady');
  assert.deepEqual(c.items[0].s, [1, null]);
  assert.equal(c.items[0].extra, undefined);
  assert.deepEqual(c.loops, []);
  assert.equal(c.league, 'L');
});

test('moeda do anúncio sempre com imagem e nome oficial', () => {
  const none = () => '';
  assert.deepEqual(trade.currencyPicture('exalted', none), { icon: 'icons/ninja/currency-exalted.png', name: 'Exalted Orb' });
  assert.equal(trade.currencyPicture('Divine', (n) => (n === 'Divine Orb' ? 'icons/x.png' : '')).icon, 'icons/x.png');
  assert.equal(trade.currencyPicture(DIV, none).name, 'Divine Orb');
  assert.equal(trade.currencyPicture(CH, none).icon, 'icons/ninja/currency-chaos.png');
  assert.deepEqual(trade.currencyPicture('constructor', none), { icon: '', name: '' });
  assert.deepEqual(trade.currencyPicture('unknown-thing', none), { icon: '', name: '' });
  for (const id of ['divine', 'exalted', 'chaos', 'alch', 'regal', 'vaal', 'annul', 'chance', 'mirror']) {
    assert.ok(fs.existsSync(path.join(import.meta.dirname, '../renderer/public', trade.currencyPicture(id, none).icon)), id);
  }
});

const body = (parts, length) => ({
  headers: { get: (h) => (h === 'content-length' && length !== undefined ? String(length) : null) },
  body: new ReadableStream({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } }),
});

await (async () => {
  try {
    assert.equal(await hist.readCapped(body(['{"a":', '1}']), 100), '{"a":1}');
    await assert.rejects(hist.readCapped(body(['x'], 500), 100), /too large/);
    await assert.rejects(hist.readCapped(body(['a'.repeat(60), 'b'.repeat(60)]), 100), /too large/);
    let calls = 0;
    fakeNet.fetch = async () => {
      calls++;
      return { status: 404, ok: false };
    };
    assert.equal(await hist.economyHistory('x'.repeat(200)), null);
    assert.equal(calls, 0);
    for (let i = 0; i < 9; i++) await hist.economyHistory('League ' + i);
    assert.equal(calls, 9);
    await hist.economyHistory('League 8');
    assert.equal(calls, 9);
    await hist.economyHistory('League 0');
    assert.equal(calls, 10);
    checks++;
  } catch (err) {
    console.log(`ERRO: app: leitura com limite e memória curta\n${err.message}`);
    process.exitCode = 1;
  }
})();

test('action: estado ilegível para a execução, liga nova começa vazia', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-eco-'));
  try {
    assert.equal(readState(dir, 'nova'), null);
    fs.writeFileSync(path.join(dir, 'ok.json.gz'), zlib.gzipSync(JSON.stringify(m.emptyState('L'))));
    assert.equal(readState(dir, 'ok').league, 'L');
    fs.writeFileSync(path.join(dir, 'ruim.json.gz'), 'not gzip');
    assert.throws(() => readState(dir, 'ruim'), /unreadable/);
    fs.writeFileSync(path.join(dir, 'forma.json.gz'), zlib.gzipSync('{"v":1}'));
    assert.throws(() => readState(dir, 'forma'), /shape/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('action: Divine e Chaos do resumo são os mesmos da linha deles', () => {
  const s = m.emptyState('L');
  const t0 = 800_000 * HOUR;
  for (let h = 0; h < 3; h++) m.addHour(s, t0 + h * HOUR, m.readMarkets([market(DIV, EX, 10, 10 * (300 + 10 * h)), market(CH, EX, 100, 1300)]));
  const mk = m.readMarkets([market(DIV, EX, 10, 3200), market(CH, EX, 100, 1300)]);
  const out = summary(s, mk, {}, {}, t0 + 2 * HOUR);
  const row = out.items.find((i) => i.id === DIV);
  assert.equal(out.div, row.p);
  assert.equal(out.chaos, out.items.find((i) => i.id === CH).p);
});

test('action: estado da conta antiga é refeito do zero', () => {
  const old = { ...m.emptyState('L'), v: 1, hours: [1] };
  assert.equal(stateOrFresh(old, 'L').hours.length, 0);
  const cur = { ...m.emptyState('L'), hours: [1] };
  assert.equal(stateOrFresh(cur, 'L'), cur);
  assert.equal(stateOrFresh(null, 'L').league, 'L');
});

test('action: liga publicada não some por uma hora parcial', () => {
  const big = { 'Rise of the Abyssal': 400, 'Standard': 60, 'Tiny': 3, 'Private (PL123)': 500 };
  assert.deepEqual(pickLeagues(big, [], () => true), ['Rise of the Abyssal', 'Standard']);
  assert.deepEqual(pickLeagues({ Standard: 10 }, ['Rise of the Abyssal', 'Standard', 'Gone'], (l) => l !== 'Gone'), ['Rise of the Abyssal', 'Standard']);
  assert.deepEqual(pickLeagues({}, ['Rise of the Abyssal'], () => false), []);
  assert.deepEqual(pickLeagues({}, ['X (PL9)'], () => true), []);
  const s = m.emptyState('L');
  const t0 = 900_000 * HOUR;
  assert.equal(lastTraded(s), 0);
  m.addHour(s, t0, m.readMarkets([market(DIV, EX, 10, 3000)]));
  m.addHour(s, t0 + HOUR, []);
  assert.equal(lastTraded(s), t0);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-eco-'));
  try {
    assert.deepEqual(previousLeagues(path.join(dir, 'none.json')), []);
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ leagues: [{ name: 'A' }, { name: 3 }, null, { name: 'B' }] }));
    assert.deepEqual(previousLeagues(path.join(dir, 'index.json')), ['A', 'B']);
    fs.writeFileSync(path.join(dir, 'bad.json'), '{');
    const log = console.log;
    console.log = () => {};
    const bad = previousLeagues(path.join(dir, 'bad.json'));
    console.log = log;
    assert.deepEqual(bad, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('action: hora que falhou é lida de novo na próxima execução', () => {
  const newest = 900_100 * HOUR;
  const s = m.emptyState('L');
  m.addHour(s, newest - 2 * HOUR, []);
  keepRetries(s, [newest - 3 * HOUR, newest - 2 * HOUR, newest - 40 * DAY], newest);
  assert.deepEqual(s.retry, [newest - 3 * HOUR]);
  assert.deepEqual(pendingRetries([s, { hours: [], retry: [newest - 3 * HOUR, newest - 5 * HOUR] }], newest), [newest - 3 * HOUR, newest - 5 * HOUR]);
  m.addHour(s, newest - 3 * HOUR, []);
  keepRetries(s, [], newest);
  assert.equal(s.retry, undefined);
});

await (async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-eco-'));
  const log = console.log;
  console.log = () => {};
  try {
    const file = path.join(dir, 'images.json');
    // The date is the one inside the file: git gives every file the date of the last commit.
    const stale = (f, at) => fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), at }));
    const now = Date.now();
    // No cache: an empty download is never cached; a partial one is cached so a dead category is not fetched every hour.
    assert.deepEqual(await loadImages(file, async () => ({ images: {}, failed: ['Runes'] }), now), {});
    assert.equal(fs.existsSync(file), false);
    assert.deepEqual(await loadImages(file, async () => ({ images: { a: 'x' }, failed: ['Runes'] }), now), { a: 'x' });
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).data, { a: 'x' });
    // Fresh cache: no download.
    assert.deepEqual(await loadImages(file, async () => assert.fail('downloaded'), now), { a: 'x' });
    const later = now + 2 * DAY * 1000;
    stale(file, now);
    assert.deepEqual(await loadImages(file, async () => ({ images: { a: 'x', b: 'y' }, failed: [] }), later), { a: 'x', b: 'y' });
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).data, { a: 'x', b: 'y' });
    // Stale cache: a failed category keeps its old pictures, an empty or failed download keeps the old file.
    stale(file, now);
    assert.deepEqual(await loadImages(file, async () => ({ images: { a: 'z' }, failed: ['Currency'] }), later), { a: 'z', b: 'y' });
    stale(file, now);
    assert.deepEqual(await loadImages(file, async () => ({ images: {}, failed: [] }), later), { a: 'z', b: 'y' });
    assert.deepEqual(await loadImages(file, async () => { throw new Error('offline'); }, later), { a: 'z', b: 'y' });
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).data, { a: 'z', b: 'y' });
    assert.deepEqual(await loadImages(file, async () => ({ images: { c: 'w' }, failed: [] }), later), { a: 'z', b: 'y', c: 'w' });
    const names = path.join(dir, 'base-items.json');
    const one = { 'Metadata/Items/Currency/A': { name: 'A', item_class: 'x' } };
    await assert.rejects(loadBaseItems(names, now, async () => ({})));
    assert.deepEqual(await loadBaseItems(names, now, async () => one), one);
    assert.deepEqual(await loadBaseItems(names, now + 1000, async () => assert.fail('downloaded')), one);
    fs.utimesSync(names, later / 1000, later / 1000);
    const two = { ...one, 'Metadata/Items/Currency/B': { name: 'B', item_class: 'x' } };
    assert.deepEqual(await loadBaseItems(names, later, async () => ({})), one);
    assert.deepEqual(await loadBaseItems(names, later, async () => { throw new Error('offline'); }), one);
    assert.deepEqual(await loadBaseItems(names, later, async () => two), two);
    checks++;
  } catch (err) {
    console.log = log;
    console.log(`ERRO: action: imagens do poe.ninja sem cache vazio\n${err.message}`);
    process.exitCode = 1;
  } finally {
    console.log = log;
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();

test('busca sem acento e pelo nome em português', () => {
  assert.equal(view.fold('  Mjölner '), 'mjolner');
  assert.equal(view.fold('Essência de Horror'), 'essencia de horror');
  const rows = [
    { id: '1', n: 'Divine Orb', c: 'Currency' },
    { id: '2', n: 'Mjölner', c: 'X' },
  ];
  const pt = (n) => (n === 'Divine Orb' ? 'Orbe Divino' : n);
  assert.deepEqual(view.filterItems(rows, { cat: '', text: 'orbe divino' }, pt).map((r) => r.id), ['1']);
  assert.deepEqual(view.filterItems(rows, { cat: '', text: 'mjol' }).map((r) => r.id), ['2']);
  assert.deepEqual(view.filterItems(rows, { cat: '', text: 'divine' }, pt).map((r) => r.id), ['1']);
});

test('porcentagem: nunca -0%', () => {
  assert.equal(view.pctText(-0.000373, 'pt-BR'), '0%');
  assert.equal(view.pctText(0.0004, 'en'), '0%');
  assert.equal(view.pctText(-0.05, 'en'), '-5%');
  assert.equal(view.pctText(0.123, 'en'), '+12%');
  assert.equal(view.pctText(null, 'en'), '—');
});

test('hora dos dados: com data quando não é de hoje e aviso de dado velho', () => {
  const hour = Date.UTC(2026, 11, 20, 10) / 1000;
  const sameDay = new Date((hour + 3 * 3600) * 1000);
  assert.ok(!/20/.test(view.dataTimeText(hour, sameDay, 'en-GB')), view.dataTimeText(hour, sameDay, 'en-GB'));
  const later = new Date((hour + 3 * 86400) * 1000);
  assert.match(view.dataTimeText(hour, later, 'en-GB'), /20/);
  assert.equal(view.isStale(hour, new Date((hour + 2 * 3600) * 1000)), false);
  assert.equal(view.isStale(hour, new Date((hour + 5 * 3600) * 1000)), true);
  assert.equal(view.isStale(0, later), false);
});

test('ordenar cotações: sem valor fica sempre no fim', () => {
  const rows = [{ c30: null, n: 'a' }, { c30: 0.2, n: 'b' }, { c30: null, n: 'c' }, { c30: -0.1, n: 'd' }];
  assert.deepEqual(view.sortRows(rows, 'c30', true).map((r) => r.n), ['b', 'd', 'a', 'c']);
  assert.deepEqual(view.sortRows(rows, 'c30', false).map((r) => r.n), ['d', 'b', 'a', 'c']);
});

test('minigráfico: dia sem dado vira buraco', () => {
  const x = (i) => i * 10;
  const y = (v) => v;
  assert.equal(view.gapPath([1, 2, null, 4, 5], x, y), 'M0.0 1.0 L10.0 2.0 M30.0 4.0 L40.0 5.0');
  assert.equal(view.gapPath([null, 3], x, y), 'M10.0 3.0');
});

test('começo de liga: subida coerente com os preços mostrados', () => {
  // One league fell by half, the other rose 4x: the change and the prices shown use the same mean.
  const per = [{ d1: 10, d7: 5, chg: -0.5, vx: 1 }, { d1: 1, d7: 4, chg: 3, vx: 1 }];
  const d = { items: [ls('E', per)], leagues: [{ div1: 1, div7: 1 }, { div1: 1, div7: 1 }] };
  const r = view.rankLeagueStart(d, { mode: 'avg', dir: 'buy', minVol: 'low' })[0];
  near(r.chg, r.d7 / r.div7 / (r.d1 / r.div1) - 1);
  near(r.chg, Math.sqrt(2) - 1);
});

test('preço pelo idioma: campo do Acompanhar sem separador de milhar', () => {
  assert.equal(trade.amountText(1581, 'pt-BR'), '1581');
  assert.equal(trade.amountText(1.5, 'pt-BR'), '1,5');
  assert.equal(trade.amountText(1.581, 'en'), '1.58');
  assert.equal(trade.parseAmount('1.581', 'pt-BR'), 1581);
  assert.equal(trade.parseAmount('1.500', 'pt-BR'), 1500);
  assert.equal(trade.parseAmount('1,5', 'pt-BR'), 1.5);
  assert.equal(trade.parseAmount('1,581', 'en'), 1581);
  assert.equal(trade.parseAmount('1.5', 'en'), 1.5);
  assert.equal(trade.parseAmount('1 581', 'pt-BR'), 1581);
  assert.ok(Number.isNaN(trade.parseAmount('abc', 'en')));
});

test('gamble: preço do único na base certa, sem a versão Runemastered', () => {
  const list = [
    { div: 53.6, icon: 'r', base: 'Runemastered Explorer Armour' },
    { div: 33.9, icon: 'm', base: 'Maji Platemail' },
  ];
  assert.equal(trade.uniquePrice(list, 'Explorer Armour').div, 33.9);
  assert.equal(trade.uniquePrice(list, 'Maji Platemail').div, 33.9);
  assert.equal(trade.uniquePrice([{ div: 5, icon: '', base: 'Runemastered Torment Club' }], 'Torment Club'), null);
  assert.equal(trade.uniquePrice([], 'X'), null);
});

test('gamble: único sem base no catálogo ganha a base do poe.ninja', () => {
  const cat = trade.fillBases([{ name: 'Mjolner', base: '' }, { name: 'Headhunter', base: 'Heavy Belt' }], [{ name: 'Mjölner', base: 'Runemastered Torment Club' }]);
  assert.deepEqual(cat, [{ name: 'Mjölner', base: 'Torment Club' }, { name: 'Headhunter', base: 'Heavy Belt' }]);
});

test('pelo nome: item fora do câmbio do site abre na busca normal', () => {
  const site = new Set(['chaos', 'hawk-idol']);
  assert.equal(trade.onExchange('chaos', 'Currency', site), true);
  assert.equal(trade.onExchange('ahns-citadel', 'LineageSupportGems', site), false);
  assert.equal(trade.onExchange('stoat-idol', 'Idols', site), false);
  // Without the site's list only the lineage gems are known to be out.
  assert.equal(trade.onExchange('ahns-citadel', 'LineageSupportGems', new Set()), false);
  assert.equal(trade.onExchange('chaos', 'Currency', new Set()), true);
  const url = trade.searchUrl('Standard', trade.typeSearch("Ahn's Citadel"));
  const q = JSON.parse(zlib.gunzipSync(Buffer.from(url.split('/').pop(), 'base64url')).toString());
  assert.equal(q.type, "Ahn's Citadel");
  assert.equal(q.filters, undefined);
});

test('atualizado há quanto tempo', () => {
  const now = 1_800_000_000_000;
  const min = 60_000;
  assert.deepEqual(view.agoKey(now - 20_000, now), { key: 'eco2.upd.now', n: 0 });
  assert.deepEqual(view.agoKey(now - 55 * min, now), { key: 'eco2.upd.min', n: 55 });
  assert.deepEqual(view.agoKey(now - 119 * min, now), { key: 'eco2.upd.min', n: 119 });
  assert.deepEqual(view.agoKey(now - 185 * min, now), { key: 'eco2.upd.hour', n: 3 });
  assert.deepEqual(view.agoKey(now - 72 * 60 * min, now), { key: 'eco2.upd.day', n: 3 });
  // A PC clock behind the server never shows a negative time.
  assert.deepEqual(view.agoKey(now + 5 * min, now), { key: 'eco2.upd.now', n: 0 });
});

test('catálogo: nenhuma base com marcação de versão do PoB2', () => {
  const cat = JSON.parse(fs.readFileSync(new URL('../renderer/public/data/item-catalog.json', import.meta.url), 'utf8'));
  const bad = Object.values(cat.uniques).filter((u) => /[{}:]/.test(u.base));
  assert.deepEqual(bad, []);
});

console.log(process.exitCode ? 'economia: com erros' : `economia: ${checks} grupos ok`);
