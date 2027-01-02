// Usage: npm run test:patrimony
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const p = require('../main/src/patrimony/patrimony.cjs');
const store = require('../main/src/patrimony/patrimony-store.cjs');

let checked = 0;
let errors = 0;
async function test(name, fn) {
  checked++;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
}

const ICON = 'https://web.poecdn.com/gen/image/x/y/Divine.png';
const PAGES = {
  Currency: { rates: { exalted: 115 }, lines: { divine: { name: 'Divine Orb', value: 1 }, exalted: { name: 'Exalted Orb', value: 1 / 115 }, bad: { name: 'Broken', value: 'x' } } },
  Expedition: { rates: {}, lines: { flux: { name: 'Blazing Flux', value: 0.12 } } },
  UniqueAccessories: { rates: {}, lines: { a: { name: 'Headhunter', base: 'Heavy Belt', value: 41 }, b: { name: 'Headhunter', base: 'Runemastered Belt', value: 30 } } },
};

const listing = (tab, item) => ({ id: 'x', item, listing: { stash: { name: tab, x: 0, y: 0 } } });
const cur = (name, stack, tab = 'Moedas') => listing(tab, { typeLine: name, baseType: name, stackSize: stack, icon: ICON, rarity: 'Normal' });

// Fake trade client: a list of ids per search kind and recorded calls.
function fakeTrade({ totals = {}, fail } = {}) {
  const calls = [];
  const idsFor = (q, order) => {
    const cat = q.query.filters.type_filters?.filters?.category?.option || q.query.filters.type_filters?.filters?.rarity?.option || 'all';
    const total = totals[cat] ?? 3;
    const n = Math.min(100, total);
    const ids = Array.from({ length: n }, (_, i) => (cat + (order === 'asc' ? 'b' : 'a') + i).replace(/[^a-f0-9]/g, '') + i.toString(16).padStart(4, '0'));
    return { id: 'q' + cat.replace(/\W/g, ''), result: ids, total };
  };
  return {
    calls,
    async exchange(league, q, opts) {
      calls.push({ kind: 'exchange', q, opts });
      return { total: 0, result: [] };
    },
    async search(league, q, opts) {
      calls.push({ kind: 'search', q, opts });
      if (fail && fail.at === calls.length) throw fail.err;
      return idsFor(q, q.sort.price);
    },
    async fetchListings(ids, queryId, opts) {
      calls.push({ kind: 'fetch', ids, queryId, opts });
      if (fail && fail.at === calls.length) throw fail.err;
      return ids.map((id) => cur('Divine Orb', 2));
    },
  };
}

// A site with a real stash: each search gives at most 100 ids, in the order of the asking price.
// `free`: searches that find a free slot; the app itself refuses the next one, before it leaves.
function siteWith(stash, free = Infinity) {
  const calls = [];
  const matches = (it, f) => (f?.category ? `${it.cat}.`.startsWith(`${f.category.option}.`) : f?.rarity ? it.cat === 'unique' : true);
  return {
    calls,
    // No tab set up for the app.
    async exchange() {
      calls.push('exchange');
      return { total: 0, result: [] };
    },
    async search(_league, q) {
      if (calls.filter((c) => c === 'search').length >= free) throw Object.assign(new Error('Aguarde 20 s'), { retry: 20 });
      calls.push('search');
      const f = q.query.filters.type_filters?.filters;
      const all = stash.map((it, i) => ({ it, i })).filter(({ it }) => matches(it, f)).sort((a, b) => a.it.ask - b.it.ask);
      if (q.sort.price === 'desc') all.reverse();
      return { id: 'q' + calls.length, total: all.length, result: all.slice(0, 100).map((x) => `${x.i}`) };
    },
    async fetchListings(ids) {
      calls.push('fetch');
      return ids.map((i) => cur(stash[i].name, 1, stash[i].cat));
    },
  };
}
const many = (n, cat, name, ask = (i) => i) => Array.from({ length: n }, (_, i) => ({ name, cat, ask: ask(i) }));
const readFrom = async (stash, free) => {
  const site = siteWith(stash, free);
  const r = await p.readStash({ trade: site, league: 'Standard', account: 'Exilado#1234' });
  assert.ok(site.calls.length <= p.MAX_REQUESTS && r.requests >= site.calls.length, `${site.calls.length} pedidos`);
  const saved = store.nextSaved(null, { league: 'Standard', account: 'Exilado#1234', at: 1, pricesAt: 1, exPerDiv: 1, unread: r.unread, capped: r.capped, missed: r.missed, partial: null, items: p.aggregate(r.listings, p.buildPriceIndex(PAGES)) });
  return { ...r, saved, count: (cat) => r.listings.filter((l) => l.tab === cat).length };
};

await test('busca: filtro de conta, status any e ordem pedida', () => {
  const q = p.buildQuery(p.SEARCHES[0], 'Exilado#1234', 'desc');
  assert.deepEqual(q.query.status, { option: 'any' });
  assert.deepEqual(q.query.filters.trade_filters, { filters: { account: { input: 'Exilado#1234' }, sale_type: { option: 'any' } } }, 'sem o tipo de venda o site esconde as abas sem preço');
  assert.deepEqual(q.query.filters.type_filters, { filters: { category: { option: 'currency' } } });
  assert.deepEqual(q.sort, { price: 'desc' });
  q.query.filters.type_filters.filters.category.option = 'mudou';
  assert.equal(p.SEARCHES[0].filters.type_filters.filters.category.option, 'currency', 'a busca base não muda');
});

await test('conta: só Nome#1234', () => {
  assert.equal(p.cleanAccount(' Exilado#1234 '), 'Exilado#1234');
  for (const bad of ['Exilado', '#1234', 'a#12', 'Exi\nlado#1234', 'a#b#1234', 42]) assert.equal(p.cleanAccount(bad), '', String(bad));
});

await test('índice de preços: nome, únicos por base e pelo nome (o mais barato)', () => {
  const idx = p.buildPriceIndex(PAGES);
  assert.equal(idx.exPerDiv, 115);
  assert.equal(p.priceFor(idx, { name: 'Divine Orb', base: 'Divine Orb', unique: false }).div, 1);
  assert.equal(p.priceFor(idx, { name: 'Blazing Flux', base: 'Blazing Flux', unique: false }).kind, 'Expedition');
  assert.equal(p.priceFor(idx, { name: 'Headhunter', base: 'Heavy Belt', unique: true }).div, 41);
  assert.equal(p.priceFor(idx, { name: 'Headhunter', base: 'Other Belt', unique: true }).div, 30);
  assert.equal(p.priceFor(idx, { name: 'Broken', base: 'Broken', unique: false }), null, 'valor inválido fica fora');
  assert.equal(p.priceFor(idx, { name: 'Headhunter', base: 'Heavy Belt', unique: false }), null, 'nome de único não preça item comum');
});

await test('leitura do anúncio: aba, pilha, ícone só do CDN da GGG', () => {
  assert.deepEqual(p.readListing(cur('Exalted Orb', 40)), { name: 'Exalted Orb', base: 'Exalted Orb', unique: false, rarity: 'Normal', qty: 40, icon: ICON, tab: 'Moedas' });
  const u = p.readListing(listing('Únicos', { name: 'Headhunter', typeLine: 'Heavy Belt', baseType: 'Heavy Belt', rarity: 'Unique', icon: 'https://evil.example/x.png' }));
  assert.equal(u.unique, true);
  assert.equal(u.name, 'Headhunter');
  assert.equal(u.icon, '');
  assert.equal(p.readListing({ item: { typeLine: 'X' }, listing: {} }), null, 'sem aba não entra');
  assert.equal(p.readListing(cur('Divine Orb', -3)).qty, 1);
  const long = p.readListing(cur('Divine Orb', 1, 'x'.repeat(60))).tab;
  assert.equal(long, 'x'.repeat(39) + '…', 'nome comprido é cortado, a aba não some');
  assert.equal(p.readListing(cur('Divine Orb', 1, '  ')).tab, '—', 'aba com nome em branco também aparece');
});

await test('soma por aba e por tipo; itens sem preço contados', () => {
  const idx = p.buildPriceIndex(PAGES);
  const items = p.aggregate(
    [cur('Divine Orb', 10), cur('Divine Orb', 5), cur('Exalted Orb', 230), cur('Blazing Flux', 10, 'Exp'), listing('Venda', { name: 'Glacier Coil', typeLine: 'Sapphire Ring', baseType: 'Sapphire Ring', rarity: 'Rare' }), listing('Venda', { name: 'Doom Grip', typeLine: 'Gauntlets', baseType: 'Gauntlets', rarity: 'Rare' })].map(p.readListing),
    idx,
  );
  assert.equal(items.length, 5, 'mesmo item na mesma aba vira uma linha');
  assert.equal(items.find((i) => i.name === 'Divine Orb').qty, 15);
  const s = p.summarize(items);
  assert.equal(Math.round(s.total * 100) / 100, 18.2);
  assert.equal(s.unpriced, 2);
  assert.equal(Math.round(s.byKind.Currency * 100) / 100, 17);
  assert.equal(s.byTab.Venda.unpriced, 2);
  assert.ok(items.some((i) => i.name === 'Glacier Coil' && i.base === 'Sapphire Ring'), 'raro mostra o nome dele');
  const off = p.summarize(items, ['Moedas']);
  assert.equal(Math.round(off.total * 100) / 100, 1.2, 'aba desmarcada fica fora do valor');
  assert.equal(off.byTab.Moedas.value, 17, 'mas a aba continua com o valor dela');
});

await test('página de preços que falhou: só os itens dela ficam com o preço da última leitura', () => {
  const unique = (name, base, price) => ({ name, base, icon: '', qty: 1, price, tab: 'Únicos', kind: price == null ? '' : 'unique', unique: true });
  const flux = (price) => ({ name: 'Blazing Flux', base: 'Blazing Flux', icon: '', qty: 9, price, tab: 'Exp', kind: price == null ? '' : 'Expedition', unique: false });
  const last = { pricesAt: 1000, items: [unique('Headhunter', 'Heavy Belt', 41), unique('Mageblood', 'Heavy Belt', null), flux(0.12)] };
  const now = [unique('Headhunter', 'Heavy Belt', null), unique('Mageblood', 'Heavy Belt', null), unique('Headhunter', 'Runemastered Belt', 30), flux(null)];
  const r = p.fillPrices(now, ['UniqueAccessories'], last, 2000);
  assert.deepEqual(r, { items: [last.items[0], now[1], now[2], now[3]], used: true, lost: false }, 'o Flux sem preço é da página que veio');
  assert.deepEqual(p.fillPrices(now, ['UniqueAccessories'], last, 1000 + 8 * 24 * 60 * 60 * 1000), { items: now, used: false, lost: true }, 'preço de mais de uma semana não vale');
  // Nothing to tell whether a price is missing: the first reading of the league, or one that stopped early itself.
  const lost = (items, failed, before = null) => p.fillPrices(items, failed, before, 2000).lost;
  const ring = { ...flux(null), name: 'Sapphire Ring', base: 'Sapphire Ring', gear: true };
  assert.deepEqual([lost(now, ['UniqueAccessories']), lost(now, ['UniqueAccessories'], { ...last, partial: { code: 'wait' } })], [true, true], 'um único sem preço pode ser da página que falhou');
  assert.deepEqual([lost([flux(null)], ['Runes']), lost([flux(null)], ['UniqueAccessories']), lost([ring], ['Runes']), lost(now, [])], [true, false, false, false]);
  assert.deepEqual(p.fillPrices([ring], ['Runes'], null, 2000).items, [{ ...flux(null), name: 'Sapphire Ring', base: 'Sapphire Ring' }], 'a marca de equipamento não vai para o disco');
});

await test('leitura: buscas por tipo, segunda busca só passando de 100, anúncios de 10 em 10', async () => {
  const t = fakeTrade({ totals: { currency: 150, 'map.fragment': 20, unique: 5, all: 400 } });
  const seen = [];
  const r = await p.readStash({ trade: t, league: 'Standard', account: 'Exilado#1234', onProgress: (x) => seen.push(x.stage) });
  const searches = t.calls.filter((c) => c.kind === 'search');
  assert.deepEqual(searches.map((c) => c.q.sort.price), ['desc', 'asc', 'desc', 'desc', 'desc', 'asc']);
  assert.ok(searches.every((c) => c.opts.reserve === p.RESERVE && c.opts.maxWaitMs === p.WAIT_MS && c.opts.noCache === true && c.opts.anonRetry === false));
  const fetches = t.calls.filter((c) => c.kind === 'fetch');
  assert.ok(fetches.every((c) => c.ids.length <= 10 && c.opts.reserve === p.RESERVE && c.opts.noCache === true && c.opts.anonRetry === false));
  assert.equal(r.partial, false);
  assert.equal(r.requests, t.calls.length);
  assert.ok(r.requests <= p.MAX_REQUESTS);
  assert.ok(seen.includes('search') && seen.includes('fetch'));
  assert.equal(r.unread, Math.max(0, 400 - r.listings.length));
});

await test('mais de 100 itens comuns: segunda busca ao contrário lê até 200', async () => {
  const t = fakeTrade({ totals: { currency: 0, 'map.fragment': 0, unique: 0, all: 250, gem: 0, map: 0 } });
  const r = await p.readStash({ trade: t, league: 'Standard', account: 'Exilado#1234' });
  assert.equal(r.listings.length, 200);
  assert.equal(r.unread, 50);
  assert.ok(r.requests <= p.MAX_REQUESTS);
});

// Half of them cheaper than everything else, half dearer.
const rares = (n) => many(n, 'armour', 'Glacier Coil', (i) => (i < n / 2 ? i / 1e6 : 1000 + i));

await test('gemas brutas à venda no meio de centenas de raros: todas são lidas', async () => {
  const r = await readFrom([...rares(300), ...many(10, 'gem', 'Uncut Skill Gem (Level 20)', () => 3)]);
  assert.equal(r.count('gem'), 10);
  assert.equal(r.unread, 310 - r.listings.length);
  const small = await readFrom([...many(40, 'armour', 'Glacier Coil'), ...many(10, 'gem', 'Uncut Skill Gem (Level 20)')]);
  assert.deepEqual([small.requests, small.unread], [1 + 4 + 5, 0], 'baú que cabe nas buscas de sempre: nenhuma busca a mais');
  const busy = await readFrom([...rares(300), ...many(20, 'currency', 'Divine Orb')], 5);
  assert.deepEqual([busy.partial, busy.count('currency'), busy.capped, busy.saved.history.length], [false, 20, true, 0], 'sem vaga para a busca a mais: a leitura segue sem ela, mas pode ter faltado gema e não vira ponto do gráfico');
});

await test('gema que não coube na leitura não aparece como perda no gráfico', async () => {
  const gems = many(40, 'gem', 'Uncut Skill Gem (Level 20)', () => 3);
  const stash = [...many(100, 'currency', 'Divine Orb'), ...rares(300), ...gems];
  const read = async (prev, at, items, budget) => {
    const r = await p.readStash({ trade: siteWith(items), league: 'Standard', account: 'Exilado#1234', budget });
    const saved = store.nextSaved(prev, { league: 'Standard', account: 'Exilado#1234', at, pricesAt: 1, exPerDiv: 1, unread: r.unread, capped: r.capped, missed: r.missed, partial: null, items: p.aggregate(r.listings, p.buildPriceIndex({ ...PAGES, UncutGems: { lines: { g: { name: 'Uncut Skill Gem (Level 20)', value: 2 } } } })) });
    return { ...r, saved, gems: r.listings.filter((l) => l.tab === 'gem').length };
  };
  const first = await read(null, 1, stash);
  assert.deepEqual([first.gems, first.saved.history.map((h) => h.div)], [40, [180]]);
  // 7 searches, 10 pages of currency and 2 of the 4 of gems.
  const short = await read(first.saved, 2, stash, 19);
  assert.ok(short.gems > 0 && short.gems < 40, `${short.gems} gemas lidas`);
  assert.deepEqual([short.capped, short.saved.history.map((h) => h.div)], [true, [180]], 'gema lida pela metade: o gráfico fica como estava');
  // All the gems read, and no request left for the rares.
  const rest = await read(short.saved, 3, stash, 22);
  assert.deepEqual([rest.gems, rest.unread > 0, rest.capped, rest.saved.history.map((h) => h.div)], [40, true, false, [180, 180]], 'só raros de fora: a leitura entra no gráfico');
  const sold = await read(rest.saved, 4, stash.slice(0, -10), 22);
  assert.deepEqual(sold.saved.history.map((h) => h.div), [180, 180, 160], 'gema vendida de verdade continua aparecendo');
});

await test('uma busca a mais que falha não joga fora o resto da leitura, menos quando o jogador precisa agir', async () => {
  const totals = { currency: 40, 'map.fragment': 0, unique: 0, all: 900 };
  const failing = (extra) => p.readStash({ trade: fakeTrade({ totals, fail: { at: 7, err: Object.assign(new Error('site'), extra) } }), league: 'Standard', account: 'Exilado#1234' });
  for (const extra of [{ status: 500 }, { status: 400 }, { status: 429, retry: 30 }, { network: true }]) {
    const r = await failing(extra);
    assert.deepEqual([r.partial, r.listings.length], [false, 240], JSON.stringify(extra));
  }
  for (const extra of [{ code: 'cancelled' }, { status: 403, blocked: true, code: 'blocked' }, { status: 401, authExpired: true }]) await assert.rejects(failing(extra), JSON.stringify(extra));
});

await test('baú enorme: o que ficou de fora são raros, então a leitura ainda vira ponto do gráfico', async () => {
  const r = await readFrom([...many(300, 'currency', 'Divine Orb'), ...many(60, 'map.fragment', 'Fragment'), ...many(250, 'unique', 'Headhunter'), ...rares(1200)]);
  assert.ok(r.count('currency') >= 200 && r.count('map.fragment') === 60 && r.count('unique') === 200, 'moedas, fragmentos e únicos lidos antes dos raros');
  assert.deepEqual([r.capped, r.saved.history.length], [false, 1]);
});

await test('abas especiais com mais de 200 pilhas: omens, runas, soul cores e ídolos têm busca própria', async () => {
  const between = (i) => 1 + i / 1000;
  const special = [...many(210, 'currency', 'Divine Orb', (i) => (i < 105 ? i / 1e6 : 1000 + i)), ...many(40, 'currency.omen', 'Omen', between), ...many(130, 'currency.rune', 'Rune', between), ...many(50, 'currency.soulcore', 'Core', between), ...many(30, 'currency.idol', 'Idol', between), ...many(20, 'map.fragment', 'Fragment')];
  const r = await readFrom(special);
  assert.deepEqual([r.count('currency.omen'), r.count('currency.rune'), r.count('currency.soulcore'), r.count('currency.idol')], [40, 130, 50, 30]);
  assert.deepEqual([r.missed, r.saved.history.length], [10, 1]);
  const big = await readFrom([...special, ...many(250, 'unique', 'Headhunter'), ...rares(1200)]);
  assert.deepEqual([big.count('currency'), big.count('unique'), big.capped, big.saved.history.length], [200, 200, true, 0], 'as buscas a mais nunca tiram do baú enorme o que já era lido; sem procurar as gemas, não vira ponto do gráfico');
});

await test('ponto do gráfico diz quando ficou item com preço de fora; raro não conta', async () => {
  const some = await readFrom(many(300, 'currency', 'Divine Orb'));
  assert.deepEqual([some.unread, some.saved.history[0].missed], [100, 100]);
  assert.equal(store.cleanSaved(JSON.parse(JSON.stringify(some.saved))).history[0].missed, 100, 'sobrevive a salvar e abrir');
  assert.ok(!('missed' in store.cleanSaved({ ...some.saved, history: [{ at: 1, div: 1, missed: 'x' }] }).history[0]));
  const t = fakeTrade({ totals: { currency: 205, 'currency.omen': 0, 'currency.rune': 0, 'currency.soulcore': 0, 'currency.idol': 0, 'map.fragment': 0, unique: 0, all: 205 } });
  const other = await p.readStash({ trade: t, league: 'Standard', account: 'Exilado#1234' });
  assert.deepEqual([other.unread, other.missed], [0, 0], 'o que uma busca não mostrou e outra achou não ficou de fora');
  const onlyRares = await readFrom([...many(50, 'currency', 'Divine Orb'), ...rares(300)]);
  assert.ok(onlyRares.unread >= 100 && !('missed' in onlyRares.saved.history[0]));
});

await test('gema bruta: nível pelas propriedades quando não vem no nome', () => {
  const idx = p.buildPriceIndex({ Currency: PAGES.Currency, UncutGems: { lines: { g: { name: 'Uncut Skill Gem (Level 20)', value: 3.33 } } } });
  const plain = p.readListing(listing('Gemas', { typeLine: 'Uncut Skill Gem', baseType: 'Uncut Skill Gem', rarity: 'Normal', properties: [{ name: 'Level', values: [['20', 0]] }] }));
  assert.equal(plain.name, 'Uncut Skill Gem (Level 20)');
  assert.equal(p.priceFor(idx, plain).div, 3.33);
  const named = p.readListing(listing('Gemas', { typeLine: 'Uncut Skill Gem (Level 20)', baseType: 'Uncut Skill Gem', rarity: 'Normal' }));
  assert.equal(named.name, 'Uncut Skill Gem (Level 20)');
  assert.equal(p.priceFor(idx, named).div, 3.33);
});

await test('limite apertado: os itens principais são todos baixados antes das buscas a mais', async () => {
  const site = siteWith([...many(150, 'currency', 'Divine Orb'), ...rares(300)]);
  // 6 searches and 15 pages of currency, with no room left for an extra search.
  const r = await p.readStash({ trade: site, league: 'Standard', account: 'Exilado#1234', budget: 23 });
  assert.equal(r.listings.filter((l) => l.tab === 'currency').length, 150);
  assert.equal(site.calls.filter((c) => c === 'search').length, 6);
  assert.equal(r.capped, true);
});

await test('teto de pedidos: nunca passa e conta o que não foi lido', async () => {
  const t = fakeTrade({ totals: { currency: 1000, 'map.fragment': 1000, unique: 1000, all: 5000 } });
  const r = await p.readStash({ trade: t, league: 'Standard', account: 'Exilado#1234', budget: 20 });
  assert.equal(t.calls.length, 20);
  assert.equal(r.capped, true);
  assert.equal(r.unread, 5000 - r.listings.length);
  const full = fakeTrade({ totals: { currency: 1000, 'map.fragment': 1000, unique: 1000, all: 5000 } });
  await p.readStash({ trade: full, league: 'Standard', account: 'Exilado#1234' });
  assert.equal(full.calls.length, p.MAX_REQUESTS);
});

await test('erro do site (429) antes de ler itens: para, não repete e nada é devolvido', async () => {
  const err = Object.assign(new Error('limit'), { status: 429, retry: 30 });
  const t = fakeTrade({ fail: { at: 3, err } });
  await assert.rejects(p.readStash({ trade: t, league: 'Standard', account: 'Exilado#1234' }), (e) => e === err);
  assert.equal(t.calls.length, 3);
});

await test('erro do site no meio dos anúncios: devolve o que leu, marcado parcial, e não repete', async () => {
  const err = Object.assign(new Error('limit'), { status: 429, retry: 30 });
  // The exchange, 4 searches (none passes 100) and 2 pages read; the 3rd page fails.
  const t = fakeTrade({ totals: { currency: 0, 'map.fragment': 0, unique: 0, all: 60 }, fail: { at: 8, err } });
  const r = await p.readStash({ trade: t, league: 'Standard', account: 'Exilado#1234' });
  assert.equal(t.calls.length, 8, 'nenhum pedido depois do erro');
  assert.equal(r.partial, true);
  assert.equal(r.error, err);
  assert.equal(r.listings.length, 20);
  assert.equal(r.unread, 60 - 20, 'o que faltou conta como não lido');
});

await test('cancelar no meio dos anúncios: não vira leitura parcial', async () => {
  const ctl = new AbortController();
  const t = fakeTrade({ totals: { currency: 30, all: 60 } });
  const orig = t.fetchListings;
  t.fetchListings = async (...a) => {
    const r = await orig(...a);
    ctl.abort();
    return r;
  };
  await assert.rejects(p.readStash({ trade: t, league: 'Standard', account: 'Exilado#1234', signal: ctl.signal }), (e) => e.code === 'cancelled');
});

await test('preços: sem a página Currency ou com menos da metade, a leitura não conta', () => {
  const page = { lines: {} };
  assert.equal(p.pricesUsable({ Currency: page, Runes: page }, 4), true);
  assert.equal(p.pricesUsable({ Runes: page, Essences: page, Ritual: page }, 4), false, 'sem Currency');
  assert.equal(p.pricesUsable({ Currency: page }, 4), false, 'menos da metade');
  assert.equal(p.pricesUsable(null, 4), false);
});

await test('cancelar: para antes do próximo pedido', async () => {
  const ctl = new AbortController();
  const t = fakeTrade();
  const orig = t.search;
  t.search = async (...a) => {
    const r = await orig(...a);
    ctl.abort();
    return r;
  };
  await assert.rejects(p.readStash({ trade: t, league: 'Standard', account: 'Exilado#1234', signal: ctl.signal }), (e) => e.code === 'cancelled');
  assert.deepEqual(t.calls.map((c) => c.kind), ['exchange', 'search']);
});

await test('conta inválida: nenhum pedido', async () => {
  const t = fakeTrade();
  await assert.rejects(p.readStash({ trade: t, league: 'Standard', account: 'sem-numero' }), (e) => e.code === 'account');
  assert.equal(t.calls.length, 0);
});

await test('arquivo guardado: valida, corta e descarta o que não confere', () => {
  const good = { name: 'Divine Orb', base: 'Divine Orb', icon: ICON, qty: 3, price: 1, tab: 'Moedas', kind: 'Currency', unique: false };
  const raw = {
    v: store.VERSION,
    league: 'Standard',
    account: 'Exilado#1234',
    at: 5,
    pricesAt: 4,
    exPerDiv: 115,
    unread: 2,
    items: [good, { ...good, qty: -1 }, { ...good, icon: 'javascript:alert(1)' }, { ...good, kind: '<b>' }, { ...good, price: 'x' }, null, { ...good, tab: '' }],
    off: ['Moedas', 'Moedas', 7, 'x'.repeat(99)],
    history: [{ at: 3, div: 2 }, { at: 1, div: 1 }, { at: 'x', div: 1 }],
  };
  const s = store.cleanSaved(raw);
  assert.equal(s.items.length, 4);
  assert.equal(s.items[1].icon, '');
  assert.equal(s.items[2].kind, '');
  assert.equal(s.items[3].price, null);
  assert.deepEqual(s.off, ['Moedas']);
  assert.deepEqual(s.history.map((h) => h.at), [1, 3]);
  assert.equal(store.cleanSaved({ ...raw, v: 99 }), null);
  assert.equal(store.cleanSaved('lixo'), null);
  const big = store.cleanSaved({ ...raw, items: Array.from({ length: store.MAX_ITEMS + 50 }, () => good) });
  assert.equal(big.items.length, store.MAX_ITEMS);
  const huge = store.cleanSaved({ ...raw, exPerDiv: 1e12, items: [{ ...good, price: 1e15 }, { ...good, price: store.MAX_PRICE_DIV }] });
  assert.equal(huge.exPerDiv, 0, 'Exalted por Divine absurdo fica fora');
  assert.equal(huge.items[0].price, null, 'preço absurdo vira sem preço');
  assert.equal(huge.items[1].price, store.MAX_PRICE_DIV);
  assert.equal(s.partial, null);
  assert.deepEqual(store.cleanSaved({ ...raw, partial: { code: 'wait', retry: 30 } }).partial, { code: 'wait', retry: 30 });
  assert.equal(store.cleanSaved({ ...raw, partial: { code: '<b>', retry: 1 } }).partial, null);
  const tabs = store.cleanSaved({ ...raw, off: Array.from({ length: 100_000 }, (_, i) => 'Aba ' + i) });
  assert.equal(tabs.off.length, store.MAX_TABS, 'lista de abas enorme é cortada');
});

await test('leitura parcial ou com teto: guarda os itens, mas não vira ponto do gráfico', () => {
  const items = [{ name: 'Divine Orb', base: 'Divine Orb', icon: '', qty: 3, price: 1, tab: 'Moedas', kind: 'Currency', unique: false }];
  const base = { league: 'Standard', account: 'Exilado#1234', pricesAt: 0, exPerDiv: 0, unread: 0, capped: false, items };
  let s = store.nextSaved(null, { ...base, at: 1 });
  s = store.withTabs(s, ['Moedas']);
  assert.equal(s.history.length, 1);
  s = store.nextSaved(s, { ...base, at: 2, items: [{ ...items[0], tab: 'Outra' }], partial: { code: 'wait', retry: 30 } });
  assert.equal(s.history.length, 1, 'parcial não soma ponto');
  assert.deepEqual(s.partial, { code: 'wait', retry: 30 });
  assert.equal(s.items[0].tab, 'Outra', 'os itens lidos ficam guardados');
  assert.deepEqual(s.off, ['Moedas'], 'aba não alcançada continua desmarcada');
  s = store.nextSaved(s, { ...base, at: 3, capped: true });
  assert.equal(s.history.length, 1, 'com teto não soma ponto');
  assert.equal(s.partial, null);
  s = store.nextSaved(s, { ...base, at: 4 });
  assert.equal(s.history.length, 2, 'leitura completa soma ponto');
});

await test('histórico: um ponto por atualização, até 200, recomeça em outra liga', () => {
  const items = [{ name: 'Divine Orb', base: 'Divine Orb', icon: '', qty: 3, price: 1, tab: 'Moedas', kind: 'Currency', unique: false }, { name: 'Chaos Orb', base: 'Chaos Orb', icon: '', qty: 1, price: 2, tab: 'Outra', kind: 'Currency', unique: false }];
  let s = null;
  for (let i = 0; i < 205; i++) s = store.nextSaved(s, { league: 'Standard', account: 'Exilado#1234', at: i + 1, pricesAt: 0, exPerDiv: 0, unread: 0, capped: false, items });
  assert.equal(s.history.length, store.MAX_HISTORY);
  assert.equal(s.history.at(-1).div, 5);
  s = store.withTabs(s, ['Outra', 'Sumiu']);
  assert.deepEqual(s.off, ['Outra']);
  s = store.nextSaved(store.cleanSaved(s), { league: 'Standard', account: 'Exilado#1234', at: 999, pricesAt: 0, exPerDiv: 0, unread: 0, capped: false, items });
  assert.equal(s.history.at(-1).div, 3, 'aba desmarcada fica fora do ponto');
  s = store.nextSaved(s, { league: 'Outra Liga', account: 'Exilado#1234', at: 1000, pricesAt: 0, exPerDiv: 0, unread: 0, capped: false, items });
  assert.equal(s.history.length, 1);
  assert.deepEqual(s.off, []);
});

// One item per [tab, value].
const readingIn = (league, account, at, tabs) => ({ league, account, at, pricesAt: at, exPerDiv: 1, unread: 0, capped: false, partial: null, items: tabs.map(([tab, price]) => ({ name: 'Divine Orb', base: 'Divine Orb', icon: '', qty: 1, price, tab, kind: 'Currency', unique: false })) });
const reopen = (s) => store.cleanSaved(JSON.parse(JSON.stringify(s)));

await test('histórico: ver outra liga ou a conta de um amigo não apaga o da liga', () => {
  const [me, friend] = ['Exilado#1234', 'Amigo#9999'];
  const mine = [['Moedas', 10], ['Venda', 5]];
  let s = store.nextSaved(null, readingIn('Liga', me, 1, mine));
  s = store.withTabs(store.nextSaved(s, readingIn('Liga', me, 2, mine)), ['Venda']);
  s = store.nextSaved(reopen(s), readingIn('Standard', me, 3, [['Velharia', 700]]));
  assert.deepEqual([s.history.map((h) => h.div), s.off], [[700], []], 'a outra liga começa o gráfico dela');
  s = store.nextSaved(reopen(s), readingIn('Liga', friend, 4, [['Moedas', 90]]));
  assert.deepEqual([s.history.map((h) => h.div), s.off], [[90], []], 'a conta do amigo na mesma liga também');
  s = store.nextSaved(reopen(s), readingIn('Liga', me, 5, mine));
  assert.deepEqual([s.history.map((h) => [h.at, h.div]), s.off], [[[1, 15], [2, 15], [5, 10]], ['Venda']], 'de volta: os pontos e as abas fora do total continuam');
  s = store.nextSaved(reopen(s), readingIn('Standard', me, 6, [['Velharia', 710]]));
  assert.deepEqual(s.history.map((h) => h.div), [700, 710]);
  const none = store.nextSaved(reopen(s), readingIn('Liga', 'Errada#0000', 7, []));
  assert.deepEqual(store.nextSaved(reopen(none), readingIn('Liga', me, 8, mine)).history.map((h) => h.at), [1, 2, 5, 8], 'conta digitada errado no caminho não perde nada');
});

await test('histórico das outras ligas: o arquivo abre no app antigo, que ignora o maior que 4 MB', () => {
  const played = (leagues, tabs) => {
    let s = null;
    for (let l = 0; l < leagues; l++) {
      for (let at = 1; at <= 200; at++) s = store.nextSaved(s, readingIn(`Liga ${l}`, 'Exilado#1234', l * 1000 + at, tabs));
    }
    return s;
  };
  const named = (n) => Array.from({ length: n }, (_, i) => [`Aba de nome comprido com muita coisa ${i}`, 1234.5678]);
  const back = (s, league, tabs) => store.nextSaved(s, readingIn(league, 'Exilado#1234', 9999, tabs)).history;
  let s = played(9, named(75));
  const item = { ...s.items[0], icon: 'https://web.poecdn.com/' + 'x'.repeat(230) };
  s = reopen({ ...s, items: Array.from({ length: store.MAX_ITEMS }, () => item) });
  assert.equal(s.items.length, store.MAX_ITEMS);
  assert.ok(Buffer.byteLength(JSON.stringify(s, null, 2)) < store.MAX_FILE_BYTES, `${Buffer.byteLength(JSON.stringify(s, null, 2))} bytes`);
  assert.deepEqual([s.v, s.league, s.history.length], [1, 'Liga 8', 200], 'a leitura atual fica onde o app antigo procura');
  const most = back(s, 'Liga 7', named(75));
  assert.ok(most.length > 100 && most.at(-2).at === 7200, 'com 75 abas saem só os pontos mais velhos da outra liga');
  assert.equal(back(played(2, named(40)), 'Liga 0', named(40)).length, 200, 'com 40 abas ela volta inteira');
  const few = played(9, [['Moedas', 1]]);
  assert.deepEqual([back(few, 'Liga 3', named(1)).length, back(few, 'Liga 2', named(1)).length], [200, 1], 'ficam as cinco últimas');
});

await test('histórico das outras ligas: arquivo antigo abre e o que estiver estragado sai', () => {
  const { others, ...old } = store.nextSaved(null, readingIn('Liga', 'Exilado#1234', 1, [['Moedas', 10]]));
  assert.deepEqual(others, []);
  assert.deepEqual(reopen(old), { ...old, others: [] });
  const good = { league: 'Standard', account: 'Exilado#1234', off: ['Venda'], history: [{ at: 1, div: 2 }] };
  assert.deepEqual(reopen({ ...old, others: [good, null, { ...good, account: 'x' }, { ...good, league: '' }, { ...good, league: 'HC', off: 'x', history: 'x' }] }).others, [good, { ...good, league: 'HC', off: [], history: [] }]);
  assert.deepEqual(reopen({ ...old, others: 'x' }).others, []);
});

await test('trava de 30 min: conta da última leitura com itens e vale depois de reabrir', () => {
  const items = [{ name: 'Divine Orb', base: 'Divine Orb', icon: '', qty: 3, price: 1, tab: 'Moedas', kind: 'Currency', unique: false }];
  const base = { league: 'Standard', account: 'Exilado#1234', pricesAt: 0, exPerDiv: 0, unread: 0, capped: false, items };
  const CD = store.REFRESH_COOLDOWN_MS;
  assert.equal(CD, 30 * 60 * 1000);
  const t0 = 1_000_000_000;
  let s = store.nextSaved(null, { ...base, at: t0 });
  assert.equal(s.lockAt, t0, 'leitura completa trava');
  assert.equal(store.readyAt(s.lockAt, t0 + 60_000), t0 + CD);
  assert.equal(store.readyAt(s.lockAt, t0 + CD), 0, 'depois de 30 min libera');
  assert.equal(store.readyAt(0, t0), 0, 'sem leitura não trava');
  assert.equal(store.readyAt(t0 + 10 * CD, t0), t0 + CD, 'relógio voltado não estica a espera');
  assert.equal(store.cleanSaved(JSON.parse(JSON.stringify(s))).lockAt, t0, 'continua depois de reabrir o app');
  assert.equal(store.cleanSaved({ ...s, lockAt: 'x' }).lockAt, 0);
  s = store.nextSaved(s, { ...base, at: t0 + CD + 1, partial: { code: 'wait', retry: 30 } });
  assert.equal(s.lockAt, t0 + CD + 1, 'parcial com itens trava');
  assert.equal(store.nextSaved(s, { ...base, at: t0 + 3 * CD, partial: { code: 'prices', retry: 0 } }).lockAt, t0 + CD + 1, 'faltaram preços: dá para tentar de novo na hora');
  s = store.nextSaved(s, { ...base, at: t0 + 3 * CD, items: [], partial: { code: 'error', retry: 0 } });
  assert.equal(s.lockAt, t0 + CD + 1, 'parcial sem itens não trava');
  s = store.nextSaved(s, { ...base, account: 'Outro#9999', at: t0 + 4 * CD, items: [], partial: { code: 'error', retry: 0 } });
  assert.equal(s.lockAt, t0 + CD + 1, 'trocar de conta não zera a trava');
  assert.equal(store.withTabs(s, []).lockAt, s.lockAt, 'marcar abas mantém a trava');
});

await test('leitura completa sem nenhum item não apaga a leitura salva', () => {
  const items = [{ name: 'Divine Orb', base: 'Divine Orb', icon: '', qty: 3, price: 1, tab: 'Moedas', kind: 'Currency', unique: false }];
  const base = { league: 'Standard', account: 'Exilado#1234', pricesAt: 7, exPerDiv: 100, unread: 0, capped: false, partial: null, items };
  const good = store.withTabs(store.nextSaved(null, { ...base, at: 1 }), ['Moedas']);
  const typo = store.nextSaved(good, { ...base, account: 'Exilbdo#1234', at: 2, items: [] });
  assert.deepEqual({ ...typo, noTabs: '' }, good, 'conta errada: tudo da outra conta continua');
  assert.equal(typo.noTabs, 'Exilbdo#1234');
  assert.equal(typo.lockAt, 1, 'nada foi lido: vale só a espera da última leitura com itens');
  assert.deepEqual(store.cleanSaved(JSON.parse(JSON.stringify(typo))), typo, 'o aviso continua depois de reabrir');
  const same = store.nextSaved(good, { ...base, at: 3, items: [] });
  assert.deepEqual([same.items.length, same.history.length, same.noTabs], [1, 1, 'Exilado#1234'], 'a própria conta com as abas fechadas também não perde nada');
  assert.equal(store.nextSaved(typo, { ...base, at: 4 }).noTabs, '', 'uma leitura com itens tira o aviso');
  const first = store.nextSaved(null, { ...base, at: 5, items: [] });
  assert.deepEqual([first.account, first.noTabs, store.readyAt(first.lockAt, 6), first.history.length], ['', 'Exilado#1234', 0, 0], 'primeira leitura vazia: nenhum ponto no gráfico e dá para atualizar na hora');
  assert.equal(store.cleanSaved({ ...good, noTabs: 'estragado' }).noTabs, '');
});

await test('histórico: cada ponto guarda o valor por aba, inclusive das que estão fora do total', () => {
  const item = (tab, price, qty = 1) => ({ name: 'X' + tab, base: '', icon: '', qty, price, tab, kind: price == null ? '' : 'Currency', unique: false });
  const reading = (at, items, extra = {}) => ({ league: 'L', account: 'A#1234', at, pricesAt: at, exPerDiv: 100, unread: 0, capped: false, partial: null, items, ...extra });
  let s = store.nextSaved(null, reading(1, [item('A', 40), item('B', 10), item('C', null)]));
  s = store.withTabs(s, ['A']);
  s = store.nextSaved(s, reading(2, [item('A', 41), item('B', 12)]));
  assert.equal(s.history[1].div, 12);
  assert.deepEqual(s.history.map((h) => h.tabs), [[['A', 40], ['B', 10]], [['A', 41], ['B', 12]]]);
  assert.deepEqual(store.cleanSaved(JSON.parse(JSON.stringify(s))).history, s.history, 'sobrevive a salvar e abrir');
});

await test('histórico antigo: a última leitura completa ganha o valor por aba; as outras ficam como estão', () => {
  const items = [{ name: 'X', base: '', icon: '', qty: 2, price: 5, tab: 'A', kind: 'Currency', unique: false }];
  const raw = { v: store.VERSION, league: 'L', account: 'A#1234', at: 9, items, off: [], history: [{ at: 5, div: 8 }, { at: 9, div: 10 }] };
  assert.deepEqual(store.cleanSaved(raw).history, [{ at: 5, div: 8 }, { at: 9, div: 10, tabs: [['A', 10]] }]);
  assert.ok(!store.cleanSaved({ ...raw, at: 12 }).history[1].tabs, 'leitura parcial depois: os itens não são daquele ponto');
});

await test('histórico: valor por aba estragado é descartado e o tamanho do arquivo tem limite', () => {
  const bad = { v: store.VERSION, league: 'L', account: 'A#1234', at: 1, items: [], off: [], history: [{ at: 5, div: 8, tabs: [['A', 3], ['B', -1], 'x', ['C'], ['__proto__', 2]] }, { at: 6, div: 8, tabs: 'x' }] };
  const h = store.cleanSaved(bad).history;
  assert.deepEqual(h[0].tabs, [['A', 3], ['__proto__', 2]]);
  assert.ok(!('tabs' in h[1]));
  const many = Array.from({ length: 300 }, (_, i) => ({ name: 'X', base: '', icon: '', qty: 1, price: 5, tab: 'Aba ' + i, kind: 'Currency', unique: false }));
  let s = null;
  for (let at = 1; at <= 80; at++) s = store.nextSaved(s, { league: 'L', account: 'A#1234', at, pricesAt: at, exPerDiv: 1, unread: 0, capped: false, partial: null, items: many });
  assert.equal(s.history.length, store.MAX_TAB_VALUES / 300, 'o ponto mais velho sai inteiro: sem o detalhe ele contaria as abas erradas');
  assert.ok(s.history.every((x) => x.tabs.length === 300));
  assert.equal(s.history.at(-1).at, 80);
});

await test('aba fora do total que ficou vazia continua fora quando volta', () => {
  const item = (tab, price) => ({ name: 'X', base: '', icon: '', qty: 1, price, tab, kind: 'Currency', unique: false });
  const reading = (at, items) => ({ league: 'L', account: 'A#1234', at, pricesAt: at, exPerDiv: 1, unread: 0, capped: false, partial: null, items });
  let s = store.withTabs(store.nextSaved(null, reading(1, [item('A', 40), item('B', 10)])), ['A']);
  s = store.nextSaved(s, reading(2, [item('B', 11)]));
  assert.deepEqual(s.off, ['A']);
  s = store.withTabs(s, ['A']);
  assert.deepEqual(s.off, ['A'], 'mexer nas outras abas não perde a marca');
  s = store.nextSaved(s, reading(3, [item('A', 30), item('B', 12)]));
  assert.deepEqual(s.history.map((h) => h.div), [50, 11, 12]);
});

console.log(`${checked - errors}/${checked} ok`);
if (errors) process.exit(1);
