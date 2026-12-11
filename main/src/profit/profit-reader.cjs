'use strict';
// Authenticated GGG Trade2 stash reader for Profit & Stash (reuses trade-auth.cjs session).
// Reads all public stackable farming categories of the signed-in account in the active league.

const { tr } = require('../app/lang.cjs');

const GGG = 'https://www.pathofexile.com';
const ACC_GROUPS = ['currency', 'map.fragment', 'map.tablet', 'map.breachstone', 'map.logbook'];
const STACKS = [[1, 1], [2, 9], [10, 39], [40, 99], [100, 999], [1000, 99999999]];
const ILVLS = [[1, 64], [65, 72], [73, 77], [78, 80], [81, 82], [83, 100]];
const MAX_PATIENT_WAIT_MS = 330000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function accQuery(account, extra = {}) {
  const filters = { trade_filters: { filters: { account: { input: account }, sale_type: { option: 'any' } } } };
  if (extra.cat) filters.type_filters = { filters: { category: { option: extra.cat } } };
  if (extra.stack) filters.misc_filters = { filters: { stack_size: { min: extra.stack[0], max: extra.stack[1] } } };
  if (extra.ilvl) {
    filters.type_filters = {
      filters: { ...(filters.type_filters?.filters || {}), ilvl: { min: extra.ilvl[0], max: extra.ilvl[1] } },
    };
  }
  return {
    query: { status: { option: 'any' }, stats: [{ type: 'and', filters: [] }], filters },
    sort: { indexed: extra.asc ? 'asc' : 'desc' },
  };
}

function toEx(rates, amount, currency) {
  if (!(amount > 0) || !currency) return null;
  if (currency === 'exalted') return amount;
  const exPerDiv = Number(rates?.exalted) || 0;
  if (currency === 'divine') return exPerDiv > 0 ? amount * exPerDiv : null;
  const curPerDiv = Number(rates?.[currency]) || 0;
  if (curPerDiv > 0 && exPerDiv > 0) return (amount / curPerDiv) * exPerDiv;
  return null;
}

function mapAccountItem(x, rates) {
  const l = x.listing || {};
  const it = x.item || {};
  const price = l.price || {};
  const lvl = (it.properties || []).find((p) => /^Level$/i.test(p.name));
  return {
    id: x.id,
    tab: l.stash?.name || '',
    x: l.stash?.x ?? null,
    y: l.stash?.y ?? null,
    name: it.name || '',
    base: it.typeLine || it.baseType || '',
    stack: it.stackSize || 1,
    rarity: it.rarity || '',
    frame: it.frameType ?? null,
    indexed: l.indexed || '',
    icon: it.icon || '',
    ilvl: it.ilvl || 0,
    gemLevel: lvl ? parseInt(lvl.values?.[0]?.[0], 10) || 0 : 0,
    corrupted: !!it.corrupted,
    priced: price.amount ? { amount: price.amount, currency: price.currency, ex: toEx(rates, price.amount, price.currency) } : null,
  };
}

async function readAccountItems(trade, league, account, { known = [], onProgress = () => {}, signal } = {}) {
  if (!(await trade.hasLogin())) {
    throw new Error(tr('Entre na sua conta do site de trade para ler o baú.', 'Sign in to your trade site account to read your stash.'));
  }
  const curData = await trade.ninja(league, 'Currency').catch(() => null);
  const rates = curData?.rates || {};
  const stop = () => {
    if (signal?.aborted) throw new Error(tr('Leitura cancelada.', 'Read canceled.'));
  };

  let searches = 0;
  let lastId = '';

  const doHttp = (url, init) => trade.http(url, { ...init, forceAnonymous: false, requireLogin: true });

  const patient = async (fn) => {
    for (;;) {
      stop();
      try {
        return await fn();
      } catch (e) {
        const waitMs = Number(e?.retry || 0) * 1000;
        if (!(waitMs > 0) || waitMs > MAX_PATIENT_WAIT_MS) throw e;
        for (let left = waitMs + 800; left > 0; left -= 1000) {
          stop();
          onProgress({ stage: 'wait', wait: left });
          await sleep(Math.min(1000, left));
        }
      }
    }
  };

  const search = async (extra) => {
    stop();
    searches++;
    onProgress({ stage: 'search', searches });
    const s = await patient(() =>
      doHttp(`${GGG}/api/trade2/search/poe2/${encodeURIComponent(league)}`, {
        method: 'POST',
        body: accQuery(account, extra),
        gate: 'search',
        maxWaitMs: 0,
        fresh: true,
      }),
    );
    lastId = s.id || lastId;
    return { id: s.id, total: s.total || 0, ids: s.result || [] };
  };

  const ids = new Map();
  const partial = [];
  const take = (s) => {
    for (const id of s.ids) ids.set(id, s.id);
  };

  async function grab(extra, first) {
    const s = first || (await search(extra));
    take(s);
    if (s.total > 100) take(await search({ ...extra, asc: true }));
    return s.total;
  }

  async function split(extra, key, lo, hi, first) {
    const s = first || (await search({ ...extra, [key]: [lo, hi] }));
    if (s.total <= 200 || lo >= hi) {
      await grab({ ...extra, [key]: [lo, hi] }, s);
      if (s.total > 200) partial.push({ ...extra, [key]: [lo, hi], missing: s.total - 200 });
      return;
    }
    const mid = Math.floor((lo + hi) / 2);
    await split(extra, key, lo, mid);
    await split(extra, key, mid + 1, hi);
  }

  let total = 0;
  for (const cat of ACC_GROUPS) {
    const grp = { cat };
    const g = await search(grp);
    total += g.total;
    if (!g.total) continue;
    if (g.total <= 200) {
      await grab(grp, g);
      continue;
    }
    const before = ids.size;
    const stacks = !/^map\.(tablet|logbook)$/.test(cat);
    for (const [lo, hi] of stacks ? STACKS : ILVLS) {
      if (ids.size - before >= g.total) break;
      await split(grp, stacks ? 'stack' : 'ilvl', lo, hi);
    }
    if (ids.size - before < g.total) partial.push({ ...grp, missing: g.total - (ids.size - before) });
  }

  const knownSet = new Set(known);
  const todo = [...ids.keys()].filter((id) => !knownSet.has(id)).sort((p, q) => (ids.get(p) < ids.get(q) ? -1 : ids.get(p) > ids.get(q) ? 1 : 0));
  const items = [];
  let lastChar = '';

  for (let i = 0; i < todo.length; ) {
    stop();
    onProgress({ stage: 'fetch', done: i, of: todo.length });
    const q = ids.get(todo[i]) || lastId;
    const chunk = [];
    while (i < todo.length && chunk.length < 10 && (ids.get(todo[i]) || lastId) === q) chunk.push(todo[i++]);
    const f = await patient(() =>
      doHttp(`${GGG}/api/trade2/fetch/${chunk.join(',')}?query=${encodeURIComponent(q)}&realm=poe2`, {
        gate: 'fetch',
        maxWaitMs: 0,
        fresh: true,
      }),
    );
    for (const x of f.result || []) {
      if (!x) continue;
      items.push(mapAccountItem(x, rates));
      if (!lastChar) lastChar = x.listing?.account?.lastCharacterName || '';
    }
  }

  onProgress({ stage: 'done', done: todo.length, of: todo.length });
  return { total, ids: [...ids.keys()], items, lastChar, partial, searches, at: Date.now(), league, authenticated: true };
}

module.exports = { readAccountItems, accQuery };
