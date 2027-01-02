'use strict';
// The last net-worth reading (userData/patrimony.json): items with the prices used, checked tabs and one value per update.
// Pure checks: a damaged or hand-edited file only loses what does not check out.
const { cleanText, cleanAccount, cleanIcon, summarize } = require('./patrimony.cjs');

const VERSION = 1;
const MAX_ITEMS = 3000;
const MAX_HISTORY = 200;
// Tab values kept in the whole history (200 points of 75 tabs), so the file stays under its size limit.
const MAX_TAB_VALUES = 15_000;
const MAX_TABS = 300;
// Other leagues and accounts whose chart is kept, and the tab values all of them may hold together.
const MAX_OTHERS = 5;
const MAX_OTHER_VALUES = 8_000;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_QTY = 1_000_000;
// Above any real price: a hand-edited file cannot blow up the totals.
const MAX_PRICE_DIV = 1_000_000;
const MAX_EX_PER_DIV = 100_000;
// One Update every 30 min, counted from the last reading that read items (also after reopening the app).
const REFRESH_COOLDOWN_MS = 30 * 60 * 1000;
const PARTIAL_CODES = new Set(['wait', 'login', 'blocked', 'error', 'prices']);
const KIND_RE = /^(?:[A-Z][A-Za-z]{1,30}|unique)?$/;
const LEAGUE_RE = /^[\w .'()-]{1,80}$/;

const cleanLeague = (v) => (typeof v === 'string' && LEAGUE_RE.test(v) ? v : '');
const num = (v, min = 0, max = Number.MAX_SAFE_INTEGER) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);

function cleanItem(v) {
  if (!v || typeof v !== 'object') return null;
  const name = cleanText(v.name);
  const tab = cleanText(v.tab, 40);
  const qty = Number.isInteger(v.qty) && v.qty > 0 ? Math.min(v.qty, MAX_QTY) : 0;
  const kind = typeof v.kind === 'string' && KIND_RE.test(v.kind) ? v.kind : '';
  if (!name || !tab || !qty) return null;
  const price = v.price == null ? null : num(v.price, 0, MAX_PRICE_DIV);
  return { name, base: cleanText(v.base), icon: cleanIcon(v.icon), qty, price, tab, kind, unique: v.unique === true };
}

function cleanTabs(v) {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.slice(0, MAX_TABS * 2).map((t) => cleanText(t, 40)).filter(Boolean))].slice(0, MAX_TABS);
}

// Pairs, not an object: a tab may have any name. Tabs with nothing priced are left out.
function tabValues(items) {
  const map = new Map();
  for (const it of items) if (it.price > 0) map.set(it.tab, (map.get(it.tab) || 0) + it.price * it.qty);
  return [...map].map(([tab, div]) => [tab, Math.round(div * 1e4) / 1e4]);
}

function cleanTabValues(v) {
  if (!Array.isArray(v)) return null;
  return v
    .slice(0, MAX_TABS)
    .filter((p) => Array.isArray(p) && cleanText(p[0], 40) && num(p[1], 0) != null)
    .map((p) => [cleanText(p[0], 40), p[1]]);
}

// The oldest points go whole: without the tab values their total could count other tabs than the newer ones.
function trimHistory(history, max = MAX_TAB_VALUES) {
  const kept = history.slice(-MAX_HISTORY);
  let left = max;
  const from = kept.findLastIndex((p) => (left -= p.tabs?.length ?? 0) < 0) + 1;
  return kept.slice(from);
}

function cleanHistory(v) {
  if (!Array.isArray(v)) return [];
  return v
    .filter((p) => p && num(p.at, 1) != null && num(p.div) != null)
    .map((p) => {
      const tabs = cleanTabValues(p.tabs);
      return { at: p.at, div: p.div, ...(tabs ? { tabs } : {}) };
    })
    .sort((a, b) => a.at - b.at)
    .slice(-MAX_HISTORY);
}

// Files from before the per-tab values: the items on file still are the last point's when both have the same time.
function fillLast(history, items, at) {
  const last = history.at(-1);
  return last && !last.tabs && last.at === at ? [...history.slice(0, -1), { ...last, tabs: tabValues(items) }] : history;
}

// Points whose reading left out items with a price: what they add up to is not compared with the others.
function markMissed(history, raw) {
  const missed = new Map((Array.isArray(raw) ? raw : []).map((p) => [p?.at, num(p?.missed, 1)]));
  return history.map((p) => (missed.get(p.at) ? { ...p, missed: missed.get(p.at) } : p));
}

const savedPoints = (raw) => markMissed(trimHistory(cleanHistory(raw)), raw);

// The last one read comes first and loses points last.
function trimOthers(others) {
  let left = MAX_OTHER_VALUES;
  return others.slice(0, MAX_OTHERS).map((o) => {
    const history = trimHistory(o.history, left);
    for (const p of history) left -= p.tabs?.length ?? 0;
    return { ...o, history };
  });
}

function cleanOthers(v) {
  if (!Array.isArray(v)) return [];
  const others = v
    .slice(0, MAX_OTHERS)
    .map((o) => ({ league: cleanLeague(o?.league), account: cleanAccount(o?.account), off: cleanTabs(o?.off), history: savedPoints(o?.history) }))
    .filter((o) => o.league && o.account);
  return trimOthers(others);
}

// Why the last reading stopped early (null = it went to the end).
function cleanPartial(v) {
  if (!v || typeof v !== 'object' || !PARTIAL_CODES.has(v.code)) return null;
  const retry = Number.isInteger(v.retry) && v.retry > 0 && v.retry < 86_400 ? v.retry : 0;
  return { code: v.code, retry };
}

function cleanSaved(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== VERSION) return null;
  const items = Array.isArray(raw.items) ? raw.items.slice(0, MAX_ITEMS).map(cleanItem).filter(Boolean) : [];
  return {
    v: VERSION,
    league: cleanLeague(raw.league),
    account: cleanAccount(raw.account),
    at: num(raw.at, 0) ?? 0,
    pricesAt: num(raw.pricesAt, 0) ?? 0,
    exPerDiv: num(raw.exPerDiv, 0, MAX_EX_PER_DIV) ?? 0,
    unread: Number.isInteger(raw.unread) && raw.unread >= 0 ? raw.unread : 0,
    capped: raw.capped === true,
    tracked: raw.tracked === true,
    partial: cleanPartial(raw.partial),
    items,
    off: cleanTabs(raw.off),
    history: fillLast(savedPoints(raw.history), items, raw.at),
    others: cleanOthers(raw.others),
    lockAt: num(raw.lockAt, 0) ?? 0,
    noTabs: cleanAccount(raw.noTabs),
  };
}

const blankSaved = () => ({ v: VERSION, league: '', account: '', at: 0, pricesAt: 0, exPerDiv: 0, unread: 0, capped: false, tracked: false, partial: null, items: [], off: [], history: [], others: [], lockAt: 0, noTabs: '' });

// When Update may be clicked again (0 = now). A clock set back never stretches it past one cooldown.
function readyAt(lockAt, now = Date.now()) {
  if (!lockAt) return 0;
  const at = Math.min(lockAt, now) + REFRESH_COOLDOWN_MS;
  return at > now ? at : 0;
}

// A new reading keeps the unchecked tabs; only a complete one (not stopped early, nothing with a price left unread) adds a point to the history.
function nextSaved(prev, reading) {
  const items = reading.items.slice(0, MAX_ITEMS);
  const partial = cleanPartial(reading.partial);
  // The site answers "no items" for a mistyped account too: the last reading stays, whoever it is from.
  if (!partial && !items.length) return { ...(prev ?? blankSaved()), noTabs: reading.account };
  const complete = !partial && !reading.capped;
  // Each league and account has its own history, which waits here while another one is read.
  const known = prev ? [{ league: prev.league, account: prev.account, off: prev.off, history: prev.history }, ...prev.others] : [];
  const own = known.find((o) => o.league === reading.league && o.account === reading.account);
  // A tab that is empty now keeps its unchecked mark: it may fill up again, and the older points still count it.
  const off = own?.off ?? [];
  const history = own?.history ?? [];
  const point = { at: reading.at, div: Math.round(summarize(items, off).total * 100) / 100, tabs: tabValues(items) };
  return {
    v: VERSION,
    league: reading.league,
    account: reading.account,
    at: reading.at,
    pricesAt: reading.pricesAt,
    exPerDiv: reading.exPerDiv,
    unread: reading.unread,
    capped: reading.capped,
    tracked: reading.tracked === true,
    partial,
    items,
    off,
    history: complete ? trimHistory([...history, reading.missed ? { ...point, missed: reading.missed } : point]) : history,
    others: trimOthers(known.filter((o) => o !== own && (o.off.length || o.history.length))),
    // Kept across leagues and accounts: switching account does not skip the wait.
    // Prices missing from poe.ninja: the next try does not wait.
    lockAt: items.length && partial?.code !== 'prices' ? reading.at : prev?.lockAt || 0,
    noTabs: '',
  };
}

function withTabs(saved, off) {
  const tabs = new Set(saved.items.map((i) => i.tab));
  // Tabs that are not on the screen keep their mark.
  const unseen = saved.off.filter((t) => !tabs.has(t));
  return { ...saved, v: VERSION, off: cleanTabs([...cleanTabs(off).filter((t) => tabs.has(t)), ...unseen]) };
}

module.exports = { VERSION, REFRESH_COOLDOWN_MS, readyAt, MAX_ITEMS, MAX_HISTORY, MAX_TAB_VALUES, MAX_TABS, MAX_FILE_BYTES, MAX_PRICE_DIV, cleanSaved, nextSaved, withTabs };
