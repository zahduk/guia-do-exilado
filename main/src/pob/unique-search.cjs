'use strict';
// Upgrader search for uniques: PoB2 ranks the ones of the slot, and the trade site is asked only for the one the player clicks.

const { searchUrl } = require('../trade/trade-live.cjs');

const PAGE = 10;
const MAX_PAGES = 10;
const WAIT_MS = 15_000;
// Prices and the site's list of names only help to choose: the ranking does not wait longer than this for them.
const EXTRAS_WAIT_MS = 5_000;

// PoB2 writes names without accents ("Mjolner"), the site with them.
const nameKey = (name) => String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const positive = (v) => (Number(v) > 0 ? Number(v) : 0);

/** Site name of each unique, by nameKey. Names left only on old copies ("legacy") are not searched by name alone. */
function siteUniques(data) {
  const names = new Map();
  for (const group of data?.items ?? []) {
    for (const e of group?.entries ?? []) if (e?.flags?.unique && e.name && !e.disc) names.set(nameKey(e.name), e.name);
  }
  return names;
}

/** As the site writes it; as given when its lists cannot be read. */
async function siteUniqueName(trade, name) {
  return siteUniques(await trade.data().catch(() => null)).get(nameKey(name)) ?? String(name);
}

function pricePages(slotName, nodeId) {
  if (nodeId) return ['UniqueJewels'];
  const slot = String(slotName || '');
  if (slot.startsWith('Weapon 1')) return ['UniqueWeapons'];
  if (slot.startsWith('Weapon 2')) return ['UniqueArmours', 'UniqueWeapons', 'UniqueAccessories'];
  return [/^(Ring|Amulet|Belt)/.test(slot) ? 'UniqueAccessories' : 'UniqueArmours'];
}

// Grand Spectrum is three jewels with one name: PoB2 says which one it ranked.
const priceKey = (name, base) => nameKey(name) + (base ? `|${base}` : '');

/** Cheapest version of each unique in Divine: the same name comes once per base (the Runemastered one too). Also by name and base. */
function cheapestPrices(pages) {
  const prices = new Map();
  for (const page of pages) {
    for (const line of Object.values(page?.lines ?? {})) {
      for (const key of [priceKey(line.name), priceKey(line.name, line.base)]) {
        if (line.value > 0 && !(prices.get(key) <= line.value)) prices.set(key, line.value);
      }
    }
  }
  return prices;
}

/** Search body for copies of one unique. Without `base` every version of it comes; an unidentified copy has nothing to measure. */
function copiesQuery(name, o, base) {
  const misc = { identified: { option: 'true' } };
  if (o.includeMirrored !== true) misc.mirrored = { option: 'false' };
  if (o.includeCorrupted === false) misc.corrupted = { option: 'false' };
  const filters = { type_filters: { filters: { rarity: { option: 'unique' } } }, misc_filters: { filters: misc } };
  const price = { ...(positive(o.maxPrice) && { max: positive(o.maxPrice) }), ...(o.maxPriceType && { option: String(o.maxPriceType) }) };
  if (Object.keys(price).length) filters.trade_filters = { filters: { price } };
  if (positive(o.maxLevel)) filters.req_filters = { filters: { lvl: { max: Math.floor(positive(o.maxLevel)) } } };
  if (positive(o.sockets)) filters.equipment_filters = { filters: { rune_sockets: { min: Math.floor(positive(o.sockets)) } } };
  const mods = (list) => (Array.isArray(list) ? list : []).filter((m) => m?.id).map((m) => ({ id: String(m.id), value: typeof m.min === 'number' ? { min: m.min } : {} }));
  const stats = [{ type: 'and', filters: mods(o.requiredMods) }];
  const blocked = mods(o.blockedMods);
  if (blocked.length) stats.push({ type: 'not', filters: blocked });
  return { query: { status: { option: String(o.tradeType || 'securable') }, name, ...(base && { type: String(base) }), stats, filters }, sort: { price: 'asc' } };
}

const within = (promise, ms) => {
  let timer;
  return Promise.race([promise, new Promise((resolve) => (timer = setTimeout(resolve, ms, null)))]).finally(() => clearTimeout(timer));
};

// The currency prices are asked with the search: once it ends, it does not wait longer than this for them.
const RATES_WAIT_MS = 3_000;
const NO_RATES = { rates: { divine: 1 }, known: false };
const ratesSoon = async (asked) => (await within(asked, RATES_WAIT_MS)) ?? NO_RATES;

/** What poe.ninja and the site's own list say of each unique of the ranking. */
async function describe(ranked, { trade, league, o }) {
  const types = league ? pricePages(o.slotName, o.nodeId) : [];
  const [data, ...pages] = await Promise.all([
    within(trade.data().catch(() => null), EXTRAS_WAIT_MS),
    ...types.map((type) => within(trade.ninja(league, type, false, { watch: false }).catch(() => null), EXTRAS_WAIT_MS)),
  ]);
  const known = siteUniques(data);
  const prices = cheapestPrices(pages);
  return ranked.map((u) => ({ ...u, price_div: prices.get(priceKey(u.name, u.search_base)) ?? null, on_site: !known.size || known.has(nameKey(u.name)) }));
}

/** Cheapest copies of one unique. What the site already sent is kept when it stops answering midway. */
async function fetchCopies(query, { trade, league, pages, emit }) {
  // A search still in memory spends nothing: coming back to a unique works even with the site's limit full.
  if (!trade.cachedSearch(league, query, {})) await trade.precheck(['search', 'fetch'], WAIT_MS);
  const signedIn = await trade.hasLogin();
  const res = await trade.search(league, query, { maxWaitMs: WAIT_MS });
  const ids = res.result.slice(0, pages * PAGE);
  const rows = [];
  let partial = false;
  for (let at = 0; at < ids.length; at += PAGE) {
    if (at) emit({ stage: 'fetching', page: at / PAGE + 1, pages: Math.ceil(ids.length / PAGE) });
    try {
      rows.push(...(await trade.fetchListings(ids.slice(at, at + PAGE), res.id, { maxWaitMs: WAIT_MS })));
    } catch (err) {
      if (err?.blocked || !rows.length) throw err;
      partial = true;
      break;
    }
  }
  const more = partial || (res.result.length > ids.length && pages < MAX_PAGES);
  // The login died on the way: the client went on without it.
  const sessionExpired = signedIn && !(await trade.hasLogin());
  return { rows, partial, sessionExpired, queryId: res.id, seen: { total: Number(res.total) || 0, shown: rows.length, pages, more } };
}

const NOTHING_SEARCHED = {
  queryId: '',
  total: 0,
  fetchedCount: 0,
  partial: false,
  fullTradeUrl: '',
  usedAnonymousFallback: false,
  sessionExpired: false,
  isWeapon: false,
  minWeight: 0,
  currentStatDiff: 0,
  fullFilterCount: 0,
  anonFilterCount: 0,
  modWeights: [],
  equippedLabel: '',
  evaluatedCount: 0,
  filteredOutCount: 0,
  items: [],
  uniquesFound: {},
};

/** The ranking, made on this computer: it works with the trade site down, and with no league (then without prices). */
async function rankUniques(o, { worker, trade, emit, ratesOf }) {
  const league = String(o.league || '');
  emit({ stage: 'ranking' });
  const asking = league ? ratesOf(league) : Promise.resolve(NO_RATES);
  const ranking = await worker.traderRankUniques(o);
  if (!ranking.ok) return ranking;
  const uniques = await describe(ranking.data.uniques, { trade, league, o });
  const { rates, known } = await ratesSoon(asking);
  return {
    ok: true,
    data: { ...NOTHING_SEARCHED, league, authenticated: await trade.hasLogin(), currencyRates: rates, ratesKnown: known, uniques, uniquesAboveLevel: Number(ranking.data.above_level) || 0 },
  };
}

/** Copies of the unique the player clicked (o.copiesOf), measured like the listings of the search for rares. */
async function searchCopies(o, { worker, trade, emit, ratesOf }) {
  const league = String(o.league || 'Standard');
  const name = String(o.copiesOf);
  const pages = Math.max(1, Math.min(MAX_PAGES, Number(o.fetchPages) || 1));
  const asking = ratesOf(league);
  emit({ stage: 'copies', name });
  const copies = await fetchCopies(copiesQuery(await siteUniqueName(trade, name), o, o.uniqueBase), { trade, league, pages, emit });
  const { rates, known } = await ratesSoon(asking);
  let measured = {};
  if (copies.rows.length) {
    emit({ stage: 'evaluating', count: copies.rows.length });
    // Each listing's own link: PoB2 writes its name, base, price and seller over this one.
    const res = await worker.traderEvaluateResults({ ...o, listings: copies.rows, lastQuery: copiesQuery('', o), league, currencyRates: rates });
    if (!res.ok) return res;
    measured = res.data;
  }
  return {
    ok: true,
    data: {
      ...NOTHING_SEARCHED,
      queryId: copies.queryId,
      total: copies.seen.total,
      fetchedCount: copies.rows.length,
      partial: copies.partial,
      league,
      sessionExpired: copies.sessionExpired,
      authenticated: await trade.hasLogin(),
      equippedLabel: measured.equipped_label || '',
      evaluatedCount: measured.evaluated_count || 0,
      filteredOutCount: measured.filtered_out_count || 0,
      items: (measured.items || []).map((item) => ({ ...item, unique: name })),
      currencyRates: rates,
      ratesKnown: known,
      uniquesFound: { [name]: { ...copies.seen, url: searchUrl(league, copies.queryId) } },
    },
  };
}

const searchUniques = (o, deps) => (o.copiesOf ? searchCopies(o, deps) : rankUniques(o, deps));

module.exports = { nameKey, siteUniques, pricePages, cheapestPrices, copiesQuery, ratesSoon, searchUniques, siteUniqueName };
