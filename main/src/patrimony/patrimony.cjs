'use strict';
// Net worth of the player's PUBLIC stash tabs: first the ones set up for the app (tracked-stash.cjs), then a few trade searches
// filtered by the account and the listings in pages of 10 for the other tabs.
// Pure: the trade client, the clock and the cancel signal come in, so scripts/test-patrimony.mjs runs it in plain Node.
const tracked = require('./tracked-stash.cjs');

// Hard cap per click, searches and listing pages together (GGG counts every request).
const MAX_REQUESTS = 70;
// Free slots left in every rate rule, so a Ctrl+D in the middle of a reading still goes out at once.
const RESERVE = 2;
// Longest wait for a free slot per request (same as the upgrade search).
const WAIT_MS = 15_000;
const PAGE = 10;
// The site returns at most 100 ids per search.
const SEARCH_IDS = 100;
const MAX_TEXT = 80;
const MAX_TAB = 40;
const MAX_QTY = 1_000_000;
// A saved price stands in for a page that failed only this long.
const OLD_PRICE_MS = 7 * 24 * 60 * 60 * 1000;
const ICON_HOSTS = ['https://web.poecdn.com/', 'https://assets.poe.ninja/'];
const ACCOUNT_RE = /^[^#\s][^#]{1,40}#\d{4}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

// `split` = a second search with the order reversed when there are more than 100 (never more than two, so 200 per kind at most).
const SEARCHES = [
  { id: 'currency', filters: { type_filters: { filters: { category: { option: 'currency' } } } }, split: true },
  { id: 'fragment', filters: { type_filters: { filters: { category: { option: 'map.fragment' } } } }, split: true },
  { id: 'unique', filters: { type_filters: { filters: { rarity: { option: 'unique' } } } }, split: true },
  // Everything else; its total is the count of all listed items.
  { id: 'all', filters: {}, split: true },
];
const category = (option) => ({ type_filters: { filters: { category: { option } } } });
const EVERY_GEM = { of: 'all', filters: category('gem'), split: true };
// Only when the search in `of` left something out: a narrower one shows its own 100 dearest and 100 cheapest.
// map is the last one: most of it is waystones and tablets, which poe.ninja has no price for.
const EXTRA = [
  EVERY_GEM,
  { of: 'currency', filters: category('currency.omen'), split: true },
  { of: 'currency', filters: category('currency.rune'), split: true },
  { of: 'currency', filters: category('currency.soulcore'), split: true },
  { of: 'currency', filters: category('currency.idol'), split: true },
  { of: 'all', filters: category('map'), split: true },
];
// The most an extra search takes: itself, the reversed one and a page.
const EXTRA_COST = 3;
// With tabs set up for the app, the searches skip what is in them: those items have a price in Waystones.
const OTHER_TABS = [
  { id: 'currency', filters: category('currency'), split: true, sale: 'unpriced' },
  { id: 'fragment', filters: category('map.fragment'), split: true, sale: 'unpriced' },
  { id: 'unique', filters: { type_filters: { filters: { rarity: { option: 'unique' } } } }, split: true, extra: true },
  { id: 'priced', filters: {}, split: true, priced: true },
  // The exchange has no support gems, so the ones in the Gems tab come from here.
  { id: 'gem', filters: category('gem.supportgem'), split: true, extra: true },
  { id: 'all', filters: {}, split: true, sale: 'unpriced' },
];
// For readings that only want these two kinds.
const PRICED = [
  { id: 'currency-priced', filters: category('currency'), split: true, priced: true },
  { id: 'fragment-priced', filters: category('map.fragment'), split: true, priced: true },
];

// The searches whose items mostly have no price on poe.ninja are read last.
const isRest = (s) => s.id === 'all' || s.id === 'priced';

class PatrimonyError extends Error {
  constructor(code, message, extra = {}) {
    super(message || code);
    this.code = code;
    Object.assign(this, extra);
  }
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function cleanText(v, max = MAX_TEXT) {
  const s = typeof v === 'string' ? v.trim() : '';
  return s && s.length <= max && !CONTROL.test(s) ? s : '';
}

function cleanAccount(v) {
  const a = cleanText(v, 64);
  return ACCOUNT_RE.test(a) ? a : '';
}

function cleanIcon(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  return ICON_HOSTS.some((h) => s.startsWith(h)) && s.length <= 600 && !/[\s"'<>\\]/.test(s) ? s : '';
}

// A minimum price leaves out prices in Waystones: the site cannot convert them. Without sale_type the site only returns items with a price: a public tab with none would vanish.
function buildQuery(search, account, order) {
  return {
    query: { status: { option: 'any' }, filters: { ...structuredClone(search.filters), trade_filters: { filters: { account: { input: account }, sale_type: { option: search.sale ?? 'any' }, ...(search.priced ? { price: { min: 0 } } : {}) } } } },
    sort: { price: order },
  };
}

// The player names the tab freely: a long name is cut and an empty one gets a dash, so its items still show.
function tabName(stash) {
  if (typeof stash?.name !== 'string') return '';
  const s = [...stash.name].filter((c) => !CONTROL.test(c)).join('').trim();
  const label = tracked.tabLabel(s);
  if (label !== s) return label;
  return cleanText(s.length > MAX_TAB ? `${s.slice(0, MAX_TAB - 1).trimEnd()}…` : s, MAX_TAB) || '—';
}

const UNCUT_GEM = /^Uncut (Skill|Support|Spirit) Gem$/i;

// poe.ninja prices uncut gems per level ("Uncut Skill Gem (Level 20)"); the level may come only as a property.
function uncutName(it, name) {
  if (!UNCUT_GEM.test(name)) return name;
  const prop = Array.isArray(it.properties) ? it.properties.find((x) => x?.name === 'Level') : null;
  const level = Number.parseInt(String(prop?.values?.[0]?.[0] ?? ''), 10);
  return level > 0 && level <= 40 ? `${name} (Level ${level})` : name;
}

// One fetch result -> the item and its tab, or null when it is not a stash listing.
function readListing(r) {
  const it = r?.item;
  const tab = tabName(r?.listing?.stash);
  if (!isObj(it) || !tab) return null;
  const unique = it.rarity === 'Unique' || it.frameType === 3;
  const base = cleanText(it.baseType) || cleanText(it.typeLine);
  // Currency has no name; uniques and rares do.
  const name = uncutName(it, cleanText(it.name) || cleanText(it.typeLine) || base);
  if (!name) return null;
  const stack = Number(it.stackSize);
  const qty = Number.isInteger(stack) && stack > 0 ? Math.min(stack, MAX_QTY) : 1;
  const rarity = cleanText(it.rarity, 16);
  const own = tracked.isTracked(r.listing.stash.name);
  return { name, base, unique, rarity, qty, icon: cleanIcon(it.icon), tab, ...(own ? { own } : {}) };
}

// poe.ninja pages ({ [type]: { lines, rates } }) -> name lookups in Divine.
function buildPriceIndex(pages) {
  const byName = new Map();
  const uniques = new Map();
  const uniqueByName = new Map();
  let exPerDiv = 0;
  for (const [type, page] of Object.entries(isObj(pages) ? pages : {})) {
    if (!isObj(page) || !isObj(page.lines)) continue;
    if (!exPerDiv && Number(page.rates?.exalted) > 0) exPerDiv = Number(page.rates.exalted);
    const unique = type.startsWith('Unique');
    for (const line of Object.values(page.lines)) {
      const div = Number(line?.value);
      const name = cleanText(line?.name).toLowerCase();
      if (!name || !(div > 0) || !Number.isFinite(div)) continue;
      const entry = { div, kind: unique ? 'unique' : type };
      if (!unique) {
        if (!byName.has(name)) byName.set(name, entry);
        continue;
      }
      const base = cleanText(line.base).toLowerCase();
      if (base) uniques.set(`${name}|${base}`, entry);
      // Same unique on several bases: the cheapest, so the total never runs high.
      const old = uniqueByName.get(name);
      if (!old || div < old.div) uniqueByName.set(name, entry);
    }
  }
  return { byName, uniques, uniqueByName, exPerDiv };
}

function priceFor(index, item) {
  const name = item.name.toLowerCase();
  const base = item.base.toLowerCase();
  if (item.unique) return index.uniques.get(`${name}|${base}`) || index.uniqueByName.get(name) || null;
  return index.byName.get(base) || index.byName.get(name) || null;
}

// Same item in the same tab becomes one row; the unit price used is kept with it.
function aggregate(listings, index) {
  const rows = new Map();
  for (const l of listings) {
    if (!l) continue;
    const key = `${l.tab}\u0001${l.unique ? 'u' : ''}\u0001${l.name}\u0001${l.base}`;
    const row = rows.get(key);
    if (row) {
      row.qty = Math.min(MAX_QTY, row.qty + l.qty);
      if (!row.icon && l.icon) row.icon = l.icon;
      continue;
    }
    const p = priceFor(index, l);
    // Equipment that is not unique never has a price on poe.ninja.
    const gear = !p && !l.unique && /^(normal|magic|rare)$/i.test(l.rarity);
    rows.set(key, { ...(gear && { gear }), name: l.name, base: l.base, icon: l.icon, qty: l.qty, price: p ? p.div : null, tab: l.tab, kind: p ? p.kind : l.unique ? 'unique' : '', unique: l.unique });
  }
  return [...rows.values()];
}

// Some price pages did not come (`failed`): their items keep the price of `last`, the previous reading of the same league.
// lost = an item had a price there, too old to stand in now, or may have one that `last` cannot tell: it is of another league or
// stopped early itself.
function fillPrices(items, failed, last, now = Date.now()) {
  const kinds = new Set(failed.map((type) => (type.startsWith('Unique') ? 'unique' : type)));
  const key = (it) => `${it.unique ? 'u' : ''}\u0001${it.name}\u0001${it.base}`;
  const before = new Map((last?.items ?? []).filter((it) => it.price != null && kinds.has(it.kind)).map((it) => [key(it), it]));
  const recent = now - (last?.pricesAt ?? 0) <= OLD_PRICE_MS;
  const unsure = failed.length > 0 && (!last || !!last.partial);
  const mayHavePrice = (it) => (it.unique ? kinds.has('unique') : !it.gear && failed.some((type) => !type.startsWith('Unique')));
  let used = false;
  let lost = false;
  const filled = items.map(({ gear, ...it }) => {
    const old = it.price == null ? before.get(key(it)) : null;
    if (!old) {
      if (unsure && it.price == null && mayHavePrice({ ...it, gear })) lost = true;
      return it;
    }
    if (recent) used = true;
    else lost = true;
    return recent ? { ...it, price: old.price, kind: old.kind } : it;
  });
  return { items: filled, used, lost };
}

// Totals in Divine for the tabs that count (off = unchecked tab names).
function summarize(items, off = []) {
  const skip = new Set(off);
  const out = { total: 0, unpriced: 0, byTab: {}, byKind: {} };
  for (const it of items) {
    const tab = (out.byTab[it.tab] ??= { value: 0, items: 0, unpriced: 0 });
    tab.items += 1;
    if (it.price == null) tab.unpriced += 1;
    else tab.value += it.price * it.qty;
    if (skip.has(it.tab)) continue;
    if (it.price == null) {
      out.unpriced += 1;
      continue;
    }
    const v = it.price * it.qty;
    out.total += v;
    out.byKind[it.kind] = (out.byKind[it.kind] || 0) + v;
  }
  return out;
}

function addIds(map, ids, queryId) {
  for (const id of Array.isArray(ids) ? ids : []) if (typeof id === 'string' && !map.has(id)) map.set(id, queryId);
}

const without = (map, ...known) => new Map([...map].filter(([id]) => !known.some((m) => m.has(id))));

// Batches of up to 10 ids that share the query id they came from.
function batches(idMap) {
  const byQuery = new Map();
  for (const [id, q] of idMap) {
    if (!byQuery.has(q)) byQuery.set(q, []);
    byQuery.get(q).push(id);
  }
  const out = [];
  for (const [q, ids] of byQuery) for (let i = 0; i < ids.length; i += PAGE) out.push({ queryId: q, ids: ids.slice(i, i + PAGE) });
  return out;
}

// The prices are good enough to count only with the Currency page (Divine and Exalted) and at least half of the pages.
function pricesUsable(pages, asked) {
  const got = Object.keys(isObj(pages) ? pages : {}).length;
  return isObj(pages?.Currency) && got * 2 >= asked;
}

// A tab set up for the app may also show up in a search: what the exchange already read is not counted twice.
function withoutTracked(listings, rows) {
  const known = new Set(rows.map((r) => `${r.tab}|${r.name.toLowerCase()}`));
  return listings.filter((l) => !l.own || (!known.has(`${l.tab}|${l.name.toLowerCase()}`) && !known.has(`${l.tab}|${l.base.toLowerCase()}`)));
}

// `pages` = poe.ninja pages, for the names and prices of the tabs set up for the app; `hasTracked` = the last reading had some.
// `names` = the site's own item list.
// `others` = the searches when there are any.
// `skip` = { tracked, ids }: searches known to find nothing, for a reading with (or without) tabs set up.
// Never repeats a request. Cancel throws; any other error (429 included) ends the reading and returns what was read,
// marked `partial`; an error before any item was read still throws, so an empty reading never replaces a good one.
async function readStash({ trade, league, account, signal, onProgress = () => {}, now = () => Date.now(), budget = MAX_REQUESTS, reserve = RESERVE, waitMs = WAIT_MS, trackedWaitMs = tracked.WAIT_MS, pages: prices = {}, names = [], hasTracked = false, searches = SEARCHES, others = OTHER_TABS, skip = null }) {
  const acc = cleanAccount(account);
  if (!acc) throw new PatrimonyError('account');
  let used = 0;
  let capped = false;
  // Every gem for sale was found: what only the last searches show has no price then.
  let gemsFound = false;
  const take = () => {
    if (used >= budget) {
      capped = true;
      return false;
    }
    used += 1;
    return true;
  };
  const check = () => {
    if (signal?.aborted) throw new PatrimonyError('cancelled');
  };
  // anonRetry: false = a dead login stops the reading instead of sending the same request again signed out.
  const opts = { maxWaitMs: waitMs, reserve, signal, noCache: true, anonRetry: false };
  // Read in this order: what the kinds with a price found, what the extra searches found and the rest.
  const ids = new Map();
  const extra = new Map();
  const every = new Map();
  // Search id -> the ids it found, its extra searches included.
  const byKind = {};
  const asked = new Set();
  const totals = {};
  // Everything but what only the `extra` searches found.
  const counted = new Set();
  const listings = [];
  let rows = [];
  let list = searches;
  let left = [];
  let missing = [];
  // Why the exchange was left out: there may be tabs set up that this reading does not know about.
  let skipped = null;
  let error = null;

  // true = the site showed everything there is.
  const lookUp = async (s, step, steps) => {
    check();
    if (!take()) return false;
    const kind = s.of ?? s.id;
    const mine = (byKind[kind] ??= new Set());
    const keep = (r) => {
      if (!isRest(s)) addIds(s.of ? extra : ids, r?.result, r?.id);
      addIds(every, r?.result, r?.id);
      for (const id of Array.isArray(r?.result) ? r.result : []) {
        mine.add(id);
        if (!s.extra) counted.add(id);
      }
    };
    onProgress({ stage: 'search', cat: kind, step, steps, items: 0, itemsTotal: 0, etaS: 0 });
    const first = await trade.search(league, buildQuery(s, acc, 'desc'), opts);
    const total = Number(first?.total) || 0;
    if (s.id) totals[s.id] = total;
    keep(first);
    const got = Array.isArray(first?.result) ? first.result.length : 0;
    if (!s.split || total <= got || got < SEARCH_IDS) return total <= got;
    check();
    if (!take()) return false;
    const last = await trade.search(league, buildQuery(s, acc, 'asc'), opts);
    keep(last);
    return total <= new Set([...first.result, ...(Array.isArray(last?.result) ? last.result : [])]).size;
  };

  const leftOut = (kind) => totals[kind] > (kind === 'all' ? every : byKind[kind])?.size;

  try {
    check();
    onProgress({ stage: 'search', cat: 'tracked', step: 1, steps: searches.length + 1, items: 0, itemsTotal: 0, etaS: 0 });
    const items = tracked.itemsById(prices, names);
    let offers = 0;
    try {
      const own = await tracked.readOffers({
        account: acc,
        idsFor: (stash) => tracked.idsFor(items, stash),
        take: () => {
          check();
          return offers++ < tracked.MAX_REQUESTS && take();
        },
        ask: (query) => trade.exchange(league, query, { ...opts, maxWaitMs: trackedWaitMs }),
      });
      missing = own.missing;
      rows = tracked.rowsOf(own.offers, items, { text: cleanText, icon: cleanIcon });
      error = own.error;
    } catch (err) {
      // Whoever never set a tab up still gets the usual reading.
      if (error || hasTracked || err?.authExpired || err?.code === 'cancelled' || signal?.aborted) throw err;
      skipped = err;
    }
    if (error) throw error;
    if (rows.length) list = others;
    const whole = list === SEARCHES;
    left = skip && skip.tracked === rows.length > 0 ? list.filter((s) => skip.ids.includes(s.id)) : [];
    list = list.filter((s) => !left.includes(s));
    for (let i = 0; !capped; i++) {
      // A kind with fewer than before may have moved to a skipped one (a price put on it): without looking there it would seem lost.
      if (i === list.length && list.some((s) => totals[s.id] === 0 || totals[s.id] < skip?.totals?.[s.id])) [list, left] = [[...list, ...left], []];
      if (i >= list.length) break;
      await lookUp(list[i], i + 2, list.length + 1);
    }
    const main = batches(ids);
    const steps = list.length + 1;
    try {
      for (const s of whole ? EXTRA : []) {
        if (!leftOut(s.of) || budget - used - main.length < EXTRA_COST) continue;
        const shownAll = await lookUp(s, steps, steps);
        if (s === EVERY_GEM) gemsFound = shownAll;
      }
    } catch (err) {
      // They only add to what was found: without them the reading goes on, unless the player has to act.
      if (signal?.aborted || err?.code === 'cancelled' || err?.code === 'login' || err?.code === 'blocked' || err?.authExpired || err?.blocked) throw err;
    }

    const priced = [...main, ...batches(without(extra, ids))];
    const pages = [...priced, ...batches(without(every, ids, extra))];
    const needed = gemsFound ? priced.length : pages.length;
    // Gems the site did not show: this reading may have fewer than the last one.
    const gemsOut = whole && !gemsFound && leftOut('all');
    const t0 = now();
    let done = 0;
    for (const page of pages) {
      check();
      if (!take()) {
        capped = done < needed;
        break;
      }
      const etaS = done ? Math.ceil(((now() - t0) / done) * (pages.length - done) / 1000) : 0;
      onProgress({ stage: 'fetch', cat: '', step: done + 1, steps: pages.length, items: listings.length, itemsTotal: every.size, etaS });
      const results = await trade.fetchListings(page.ids, page.queryId, opts);
      for (const id of page.ids) asked.add(id);
      for (const r of Array.isArray(results) ? results : []) {
        const l = readListing(r);
        if (l) listings.push(l);
      }
      done += 1;
    }
    capped ||= gemsOut;
    check();
  } catch (err) {
    if (err?.code === 'cancelled' || signal?.aborted || (!listings.length && !rows.length)) throw err;
    error = err;
  }
  const everything = totals.all == null ? Object.values(totals).reduce((a, b) => a + b, 0) : totals.all + (totals.priced ?? 0);
  const none = Object.keys(totals).filter((id) => totals[id] === 0);
  // Nothing found anywhere says nothing about which kinds to skip.
  const empty = rows.length || none.length < Object.keys(totals).length ? none : [];
  // What only the `extra` searches found is not in those totals.
  const found = Math.max(everything, counted.size) + (every.size - counted.size);
  const unread = Math.max(0, found - listings.length);
  // The ones that have a price; the rest is mostly rares, which have none.
  const missed = list.filter((s) => !isRest(s)).reduce((n, { id }) => n + Math.max(0, (totals[id] || 0) - [...(byKind[id] ?? [])].filter((x) => asked.has(x)).length), 0);
  return { listings: withoutTracked(listings, rows), rows, empty, totals, searchedAll: !left.length, unread, missed: Math.min(missed, unread), requests: used, skipped, capped: capped || !!skipped || missing.length > 0, missing: missing.map((n) => tracked.STASHES[n - 1]), partial: !!error, error };
}

const GEMS = tracked.STASHES.indexOf('Gems') + 1;
const GEM_SEARCH = OTHER_TABS.find((s) => s.id === 'gem');

// Support gems are not on the exchange: a tab with only those shows up in the item search.
// The site cannot compare a price in Waystones, so those are at one end of the list.
async function gemsListed(trade, league, account, opts) {
  const found = await trade.search(league, buildQuery(GEM_SEARCH, account, 'asc'), opts);
  const ids = Array.isArray(found?.result) ? found.result : [];
  const ends = [...new Set([...ids.slice(-PAGE * 2), ...ids.slice(0, PAGE)])];
  for (let i = 0; i < ends.length; i += PAGE) {
    const rows = await trade.fetchListings(ends.slice(i, i + PAGE), found.id, opts);
    if (rows.some((r) => tracked.trackedNumber(r?.listing?.stash?.name) === GEMS)) return true;
  }
  return false;
}

// Which tabs set up for the app the site lists: { listed, error }.
async function listStashes({ trade, league, account, stashes, signal }) {
  const opts = { noCache: true, reserve: RESERVE, maxWaitMs: tracked.WAIT_MS, anonRetry: false, signal };
  const { listed, error } = await tracked.listedStashes({ account, stashes, ask: (query) => trade.exchange(league, query, opts) });
  if (error || !stashes.includes(GEMS) || listed.includes(GEMS)) return { listed, error };
  try {
    return { listed: (await gemsListed(trade, league, account, opts)) ? [...listed, GEMS] : listed, error: null };
  } catch (err) {
    if (err?.code === 'cancelled' || !listed.length) throw err;
    return { listed, error: err };
  }
}

module.exports = {
  listStashes,
  MAX_REQUESTS,
  RESERVE,
  WAIT_MS,
  SEARCHES,
  OTHER_TABS,
  PRICED,
  PatrimonyError,
  cleanText,
  cleanAccount,
  cleanIcon,
  buildQuery,
  readListing,
  buildPriceIndex,
  priceFor,
  aggregate,
  fillPrices,
  summarize,
  readStash,
  pricesUsable,
};
