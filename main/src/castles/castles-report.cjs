'use strict';
// Reads the castle war history that the status repo's Worker keeps, one file per league.
// Only with the war report open: no Worker, nothing sent but the league name in the address.
const { readCapped } = require('../app/read-capped.cjs');
const { FACTIONS, cleanAccount, cleanLeague } = require('./castles.cjs');

const BASE = 'https://raw.githubusercontent.com/zahduk/guia-do-exilado-status/castles/';
const TIMEOUT_MS = 20 * 1000;
const MAX_BYTES = 4 * 1024 * 1024;
// GitHub itself serves the same copy for five minutes.
const KEEP_MS = 5 * 60 * 1000;
const MANUAL_MIN_MS = 60 * 1000;
const MAX_CACHED = 8;
const MAX_PLACES = 2000;
const MAX_CHANGES = 20000;
const MAX_ACCOUNTS = 20000;
const NOBODY = -1;

const fileOf = (league) => league.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.json';
const isTime = (v) => Number.isFinite(v) && v > 0 && v < 1e11;
const isIndex = (v) => Number.isInteger(v) && v >= 0 && v <= 1_000_000;
const isBlock = (v) => Number.isFinite(v) && Math.abs(v) <= 1e6;

// Short rows become named fields in milliseconds; a row that does not check out is left out, a wrong file is refused whole.
function cleanHistory(raw, league) {
  const lists = [raw?.accounts, raw?.places, raw?.base, raw?.changes];
  if (raw?.v !== 1 || raw.league !== league || !lists.every(Array.isArray) || !isTime(raw.start) || !isTime(raw.updated)) throw new Error('unexpected shape');
  const accounts = raw.accounts.slice(0, MAX_ACCOUNTS).map((a) => cleanAccount(a));
  const holder = (faction, account) => ({ faction: faction === NOBODY ? null : FACTIONS[faction], account: accounts[account] ?? '' });
  const isFaction = (f) => f === NOBODY || (Number.isInteger(f) && f >= 0 && f < FACTIONS.length);
  const rows = (list, max, ok, make) => list.slice(-max).filter((r) => Array.isArray(r) && ok(r)).map(make);
  return {
    league,
    start: raw.start * 1000,
    updated: raw.updated * 1000,
    places: rows(raw.places, MAX_PLACES, ([i, x, y]) => isIndex(i) && isBlock(x) && isBlock(y), ([index, x, y]) => ({ index, x, y })),
    base: rows(raw.base, MAX_PLACES, ([i, f, , at]) => isIndex(i) && isFaction(f) && isTime(at), ([index, f, a, at]) => ({ index, ...holder(f, a), captured: at * 1000 })),
    changes: rows(raw.changes, MAX_CHANGES, ([at, i, f]) => isTime(at) && isIndex(i) && isFaction(f), ([at, index, f, a]) => ({ at: at * 1000, index, ...holder(f, a) })),
  };
}

class WarReports {
  constructor({ fetch, now = Date.now, log = () => {} }) {
    Object.assign(this, { fetchImpl: fetch, now, log });
    this.cache = new Map();
    this.inflight = new Map();
  }

  // { history, status }: 'ok', 'none' = nothing saved for this league yet, 'error' = could not read (the last good history comes along).
  async get(league, force = false) {
    const name = cleanLeague(league);
    if (!name) return { status: 'none', history: null };
    const hit = this.cache.get(name);
    if (hit && this.now() - hit.at < (force ? MANUAL_MIN_MS : KEEP_MS)) return hit.value;
    if (!this.inflight.has(name)) this.inflight.set(name, this.read(name, hit?.value).finally(() => this.inflight.delete(name)));
    return this.inflight.get(name);
  }

  async read(name, last) {
    let value;
    try {
      const res = await this.fetchImpl(BASE + fileOf(name), { headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 404) value = { status: 'none', history: null };
      else if (!res.ok) throw new Error('HTTP ' + res.status);
      else value = { status: 'ok', history: cleanHistory(JSON.parse(await readCapped(res, MAX_BYTES, () => new Error('size'))), name) };
    } catch (err) {
      this.log('castelos: histórico da guerra não veio', { league: name, msg: String(err?.message || err).slice(0, 120) });
      // Not kept: the next visit asks again.
      return { status: 'error', history: last?.history ?? null };
    }
    this.cache.delete(name);
    this.cache.set(name, { at: this.now(), value });
    while (this.cache.size > MAX_CACHED) this.cache.delete(this.cache.keys().next().value);
    return value;
  }
}

module.exports = { WarReports, cleanHistory, KEEP_MS, MANUAL_MIN_MS };
