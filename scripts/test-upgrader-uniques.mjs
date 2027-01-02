// Usage: npm run test:upgrader-uniques
// Upgrader search for uniques: the ranking asks the site for nothing, what the trade site is asked and what stays when it stops answering.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const counts = ({ url: _url, ...f }) => f;
const { copiesQuery, cheapestPrices, pricePages, searchUniques, siteUniqueName, siteUniques } = createRequire(import.meta.url)('../main/src/pob/unique-search.cjs');

const entry = (name, extra = {}) => ({ name, type: 'Base', flags: { unique: true }, ...extra });
const DATA = { items: [{ entries: [entry('Mjölner'), entry("Alpha's Howl"), entry('Guiding Palm', { disc: 'legacy' }), { type: 'Iron Hat' }] }, { entries: ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((n) => entry(n)) }] };

// ---------- Names and prices ----------
assert.equal(await siteUniqueName({ data: async () => DATA }, 'Mjolner'), 'Mjölner', 'o site só acha o nome com acento');
assert.equal(await siteUniqueName({ data: async () => Promise.reject(new Error('sem internet')) }, 'Mjolner'), 'Mjolner');
assert.ok(!siteUniques(DATA).has('guiding palm'), 'nome que só existe em cópias antigas não é buscado');
const prices = cheapestPrices([{ lines: { a: { name: 'Mjölner', value: 9 }, b: { name: 'Mjolner', value: 4 }, c: { name: 'A', value: 0 } } }, null]);
assert.deepEqual([...prices], [['mjolner', 4]], 'a versão mais barata de cada nome');
const spectrum = cheapestPrices([{ lines: { a: { name: 'Grand Spectrum', base: 'Sapphire', value: 3 }, b: { name: 'Grand Spectrum', base: 'Emerald', value: 0.01 } } }]);
assert.deepEqual([spectrum.get('grand spectrum|Sapphire'), spectrum.get('grand spectrum')], [3, 0.01], 'e também por base: são três joias com o mesmo nome');
assert.deepEqual([pricePages('Helmet'), pricePages('Ring 2'), pricePages('Weapon 1 Swap'), pricePages('Jewel 11', 11)], [['UniqueArmours'], ['UniqueAccessories'], ['UniqueWeapons'], ['UniqueJewels']]);

// ---------- What the site is asked ----------
{
  const plain = copiesQuery('A', {});
  assert.deepEqual([plain.query.name, plain.query.type, plain.query.status, plain.sort], ['A', undefined, { option: 'securable' }, { price: 'asc' }], 'só pelo nome: vêm todas as bases dele, da mais barata para a mais cara');
  assert.deepEqual(plain.query.filters, { type_filters: { filters: { rarity: { option: 'unique' } } }, misc_filters: { filters: { identified: { option: 'true' }, mirrored: { option: 'false' } } } }, 'cópia sem identificar não tem o que medir');
  const all = copiesQuery('A', { includeMirrored: true, includeCorrupted: false, maxPrice: 5, maxPriceType: 'divine', maxLevel: 60, sockets: 2, tradeType: 'online', requiredMods: [{ id: 'x', min: 3 }, {}], blockedMods: [{ id: 'y' }] }).query;
  assert.deepEqual([all.status.option, all.filters.misc_filters.filters.mirrored, all.filters.misc_filters.filters.corrupted, all.filters.trade_filters.filters.price, all.filters.req_filters.filters.lvl, all.filters.equipment_filters.filters.rune_sockets], ['online', undefined, { option: 'false' }, { max: 5, option: 'divine' }, { max: 60 }, { min: 2 }]);
  assert.deepEqual(all.stats, [{ type: 'and', filters: [{ id: 'x', value: { min: 3 } }] }, { type: 'not', filters: [{ id: 'y', value: {} }] }], 'mods obrigatórios e proibidos também valem');
}

// ---------- The whole search ----------
const ranked = (name, extra = {}) => ({ name, score_percent: 5, top_percent: 8, wear_warnings: [], ...extra });
const row = (id) => ({ id, item: {}, listing: {} });
const failure = (props) => Object.assign(new Error('site'), props);
async function run(o = {}, { search, list, ninja, data = async () => DATA, cached = () => null, signedIn = () => true, uniques = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((n) => ranked(n)) } = {}) {
  const log = { searches: [], pages: [], ranked: 0, progress: [], evaluated: null, prechecks: 0, ninja: 0 };
  const trade = {
    data,
    ninja: async (_league, type) => (log.ninja++, ninja ? ninja(type) : { lines: {} }),
    hasLogin: async () => signedIn(),
    precheck: async () => void log.prechecks++,
    cachedSearch: (_league, body) => cached(body.query),
    search: async (_league, body) => {
      log.searches.push(body.query);
      const custom = await search?.(body.query, log.searches.length);
      return custom ?? { id: `q${log.searches.length}`, total: 40, result: Array.from({ length: 25 }, (_, i) => `${body.query.name}${i}`) };
    },
    fetchListings: async (ids) => (log.pages.push(ids), (await list?.(ids, log.pages.length)) ?? ids.map(row)),
  };
  const worker = {
    traderRankUniques: async () => (log.ranked++, { ok: true, data: { uniques, above_level: 2 } }),
    traderEvaluateResults: async (p) => ((log.evaluated = p), { ok: true, data: { evaluated_count: p.listings.length, items: p.listings.map((l) => ({ id: l.id })).reverse() } }),
  };
  const res = await searchUniques({ slotName: 'Helmet', league: 'Dawn', ...o }, { worker, trade, emit: (p) => log.progress.push(p.stage), ratesOf: async () => ({ rates: { divine: 1, exalted: 0.01 }, known: true }) });
  return { ...log, res, data: res.data };
}
{
  const { data, searches, pages, prechecks, progress, evaluated } = await run();
  assert.deepEqual([searches, pages, prechecks, evaluated, progress], [[], [], 0, null, ['ranking']], 'a lista é do PoB2: nenhuma busca no site');
  assert.deepEqual([data.uniques.length, data.uniquesAboveLevel, data.uniquesFound, data.items, data.total], [7, 2, {}, [], 0]);
}
{
  const { data } = await run({}, { ninja: () => ({ lines: { a: { name: 'A', value: 3 } } }), uniques: [ranked('A'), ranked('B'), ranked('Guiding Palm')] });
  assert.deepEqual(data.uniques.map((u) => [u.price_div, u.on_site]), [[3, true], [null, true], [null, false]], 'preço do poe.ninja, e o que não se acha mais no site');
  const down = async () => Promise.reject(new Error('fora do ar'));
  const off = await run({ league: '' }, { data: down });
  assert.deepEqual([off.ninja, off.data.uniques.map((u) => u.on_site).includes(false), off.data.uniques.length, off.data.ratesKnown], [0, false, 7, false], 'site fora do ar e sem liga: a lista aparece, só sem preço');
}
{
  const { data, searches, pages, progress, evaluated, ranked: again } = await run({ copiesOf: 'Mjolner' });
  assert.deepEqual([again, searches.map((q) => q.name), pages.map((p) => p.length), data.uniques, data.uniquesFound], [0, ['Mjölner'], [10], undefined, { Mjolner: { total: 40, shown: 10, pages: 1, more: true, url: 'https://pathofexile2.com/trade/search/poe2/Dawn/q1' } }], 'um clique: uma busca, as dez cópias mais baratas, sem montar a lista de novo');
  assert.deepEqual([progress, evaluated.league, data.total, data.items.length, data.items[0].unique], [['copies', 'evaluating'], 'Dawn', 40, 10, 'Mjolner']);
  const two = await run({ copiesOf: 'A', fetchPages: 2 });
  assert.deepEqual([two.pages.length, counts(two.data.uniquesFound.A)], [2, { total: 40, shown: 20, pages: 2, more: true }], 'mais cópias do mesmo');
  const all = await run({ copiesOf: 'A', fetchPages: 10 });
  assert.deepEqual(counts(all.data.uniquesFound.A), { total: 40, shown: 25, pages: 10, more: false }, 'o site não tem mais para mandar');
  const empty = await run({ copiesOf: 'A' }, { search: () => ({ id: 'q', total: 0, result: [] }) });
  assert.deepEqual([counts(empty.data.uniquesFound.A), empty.evaluated], [{ total: 0, shown: 0, pages: 1, more: false }, null], 'nenhum à venda');
}
{
  const asks = async (cached) => (await run({ copiesOf: 'A' }, { cached })).prechecks;
  assert.deepEqual([await asks(() => ({})), await asks()], [0, 1], 'voltar a um único de há pouco vem da memória, mesmo com o limite do site cheio');
}
{
  const { searches } = await run({ copiesOf: 'A', includeMirrored: true });
  assert.equal(searches[0].filters.misc_filters.filters.mirrored, undefined, 'único que só existe espelhado é buscado assim');
}
{
  const uniques = [ranked('A', { search_base: 'Sapphire' }), ranked('B')];
  const { data } = await run({}, { uniques, ninja: () => ({ lines: { a: { name: 'A', base: 'Sapphire', value: 3 }, b: { name: 'A', base: 'Ruby', value: 1 }, c: { name: 'B', base: 'Emerald', value: 2 } } }) });
  assert.deepEqual(data.uniques.map((u) => u.price_div), [3, 2], 'nome repetido em outra joia: o preço é o da base');
  assert.deepEqual((await run({ copiesOf: 'A', uniqueBase: 'Sapphire' })).searches.map((q) => [q.name, q.type]), [['A', 'Sapphire']], 'e a base vai na busca');
}

// ---------- The site stops answering ----------
for (const why of [{ status: 429, retry: 30 }, { status: 502 }, { network: true }]) {
  const { data } = await run({ copiesOf: 'A', fetchPages: 3 }, { list: (_ids, n) => (n === 2 ? Promise.reject(failure(why)) : null) });
  assert.deepEqual([data.partial, data.items.length, counts(data.uniquesFound.A)], [true, 10, { total: 40, shown: 10, pages: 3, more: true }], 'site parou no meio: fica o que já veio');
}
await assert.rejects(run({ copiesOf: 'A', fetchPages: 3 }, { list: (_ids, n) => (n === 2 ? Promise.reject(failure({ status: 403, blocked: true })) : null) }), /site/, 'a verificação do site é com o jogador');
await assert.rejects(run({ copiesOf: 'A' }, { search: () => Promise.reject(failure({ status: 429, retry: 30 })) }), /site/, 'sem nada na mão, o erro aparece');
{
  let logins = 0;
  const { data } = await run({ copiesOf: 'A' }, { signedIn: () => !logins++ });
  assert.deepEqual([data.sessionExpired, data.authenticated], [true, false], 'login que venceu no meio da busca: a tela fica sabendo');
}
console.log('busca de únicos do Upgrader: ok');
