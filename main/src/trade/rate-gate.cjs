'use strict';
// The trade site's request limits: how many requests fit each window, and the ones already made.
const { JsonStore } = require('../host-files/store.cjs');

// The site's longest window has 6 h. From an hour on, a wrong guess costs the player hours.
const LONG_S = 3600;
const PAST_MS = 7 * 60 * 60 * 1000;
const PAST_MAX = 2000;
// A request this recent may still be on its way, not yet counted by the site.
const FLYING_MS = 15_000;
const SAVE_MS = 5000;
// Live search and stash readings leave this part of every rule of 5 min or more for the price check.
const SHARED_S = 300;
const PLAYER_SHARE = 0.2;

// A time ahead of now (the computer's clock went back) no longer says anything.
const inWindow = (t, seconds, now) => t <= now && now - t < seconds * 1000;

// "45 s", "12 min", "5 h 30 min": the same in both languages.
function waitText(seconds) {
  if (seconds <= 90) return `${seconds} s`;
  const min = Math.ceil(seconds / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}

// Each rule has its OWN request list: a single list made hits from a 6 h window block the short windows for minutes.
class RateGate {
  constructor(rules) {
    this.first = rules;
    this.known = new Map(); // the site's rules by login (signed in or out), so a new start does not have to learn them by breaking one
    this.past = []; // when each request of this app went out, for a rule that shows up later
    this.signed = null;
    this.blockedUntil = 0;
    this.reset();
  }

  // The server corrects the rules on every response.
  reset() {
    this.rules = (this.known.get(this.signed) ?? this.first).map(({ key, max, period }) => ({ key, max, period, hits: this.pastHits(period) }));
  }

  // The site has other limits for whoever is signed in: a full one must not hold the first request of the other.
  as(signed) {
    if (this.signed === signed) return;
    const changed = this.signed !== null || this.known.has(signed);
    this.signed = signed;
    if (changed) this.reset();
  }

  pastHits(period, now = Date.now()) {
    return this.past.filter((t) => inWindow(t, period, now));
  }

  prune(r, now) {
    r.hits = r.hits.filter((t) => inWindow(t, r.period, now));
  }

  // `reserve` keeps that many slots free in every rule (long readings leave room for the price check).
  waitMs(reserve = 0, confirming = false) {
    const now = Date.now();
    for (const r of this.rules) this.prune(r, now);
    return this.holding(now, reserve, confirming).wait;
  }

  // Same answer as waitMs() without touching any list.
  peekMs(now = Date.now(), reserve = 0) {
    return this.holding(now, reserve).wait;
  }

  // The wait and the rule behind it (null = the site itself said how long).
  // `confirming` = the click the site asked for: it skips the app's own pause between two clicks, never a rule of the site (those have a key).
  holding(now = Date.now(), reserve = 0, confirming = false) {
    let held = { wait: Math.max(0, this.blockedUntil - now), rule: null };
    for (const r of this.rules) {
      if (confirming && !r.key && r.max === 1) continue;
      const max = Math.max(1, r.max - this.kept(r, reserve | 0));
      const live = r.hits.filter((t) => inWindow(t, r.period, now));
      const wait = live.length >= max ? live[live.length - max] + r.period * 1000 - now : 0;
      if (wait > held.wait) held = { wait, rule: r };
    }
    return held;
  }

  kept(r, reserve) {
    if (reserve <= 0) return 0;
    return r.period >= SHARED_S ? Math.max(reserve, Math.ceil(r.max * PLAYER_SHARE)) : reserve;
  }

  record() {
    const now = Date.now();
    for (const r of this.rules) r.hits.push(now);
    this.past = [...this.past.filter((t) => now - t < PAST_MS), now].slice(-PAST_MAX);
  }

  // e.g. rules "5:10:60,15:60:300" and state "1:10:0,1:60:0".
  sync(headers) {
    const names = (headers.get('x-rate-limit-rules') || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (!names.length) return;
    // Keyed by rule name too: Ip and Account may share limits, and one request counts once in each.
    const old = new Map(this.rules.map((r) => [r.key, r]));
    const next = [];
    const now = Date.now();
    for (const n of names) {
      const limits = (headers.get('x-rate-limit-' + n) || '').split(',');
      const states = (headers.get('x-rate-limit-' + n + '-state') || '').split(',');
      limits.forEach((part, i) => {
        const [max, period] = part.split(':').map(Number);
        if (!(max > 0 && period > 0)) return;
        // 1 s of slack for the clock difference with the server.
        const key = `${n}|${max}:${period + 1}`;
        const r = old.get(key) ?? { key, max, period: period + 1, hits: this.pastHits(period + 1, now) };
        next.push(r);
        this.prune(r, now);
        const [hits, , restricted] = (states[i] || '').split(':').map(Number);
        if (Number.isInteger(hits)) this.match(r, hits, now);
        r.syncedAt = now;
        if (restricted > 0) this.blockedUntil = Math.max(this.blockedUntil, now + restricted * 1000);
      });
    }
    if (!next.length) return;
    this.rules = next;
    this.known.set(this.signed, next.map(({ key, max, period }) => ({ key, max, period })));
  }

  // The server also counts other programs on the same network, but not when: in a long window they are spread over the time not seen.
  match(r, hits, now) {
    const missing = hits - r.hits.length;
    if (r.period < LONG_S) {
      for (let k = 0; k < missing; k++) r.hits.push(now);
      return;
    }
    if (missing > 0) {
      const since = Math.max(r.syncedAt ?? 0, now - r.period * 1000);
      const spread = Array.from({ length: missing }, (_, k) => since + ((k + 1) * (now - since)) / (missing + 1));
      r.hits = [...r.hits, ...spread].sort((a, b) => a - b);
      return;
    }
    // One of the recent ones is the request being answered, and the server counted it.
    const flying = Math.max(0, r.hits.filter((t) => now - t < FLYING_MS).length - 1);
    r.hits = r.hits.slice(Math.max(0, -missing - flying));
  }
}

const isTime = (t, now) => Number.isFinite(t) && t <= now && now - t < PAST_MS;
const isRule = (r) => typeof r?.key === 'string' && Number.isInteger(r.max) && r.max > 0 && Number.isInteger(r.period) && r.period > 0 && r.period * 1000 <= PAST_MS;
const isLong = (r) => isRule(r) && r.period >= LONG_S;
const RULES_MAX = 20;
const cleanRules = (list) => (Array.isArray(list) ? list.filter(isRule).slice(0, RULES_MAX).map(({ key, max, period }) => ({ key, max, period })) : []);

// Only times and limits: without them, opening the app again would lose the count.
class SavedLimits {
  constructor(dir, gates) {
    this.gates = gates;
    this.timer = null;
    this.store = new JsonStore(dir, 'limits');
    this.load();
  }

  load() {
    const now = Date.now();
    const saved = this.store.read() ?? {};
    for (const [name, gate] of Object.entries(this.gates)) {
      const s = saved[name];
      if (!Array.isArray(s?.past) || !Array.isArray(s.long)) continue;
      gate.past = s.past.filter((t) => isTime(t, now)).slice(-PAST_MAX);
      gate.signed = typeof s.signed === 'boolean' ? s.signed : null;
      if (Number.isFinite(s.blockedUntil) && s.blockedUntil - now < PAST_MS) gate.blockedUntil = s.blockedUntil;
      for (const [name, signed] of [['in', true], ['out', false]]) {
        const rules = cleanRules(s.known?.[name]);
        if (rules.length) gate.known.set(signed, rules);
      }
      gate.reset();
      // The saved ones also have what other programs spent.
      gate.rules = gate.rules.filter((r) => !isLong(r));
      gate.rules.push(...s.long.filter(isLong).map(({ key, max, period, hits }) => ({ key, max, period, hits: Array.isArray(hits) ? hits.filter((t) => isTime(t, now)).slice(-PAST_MAX) : [] })));
    }
  }

  changed() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.store.save(this.data());
    }, SAVE_MS);
    this.timer.unref?.();
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    this.store.write(this.data());
  }

  data() {
    const long = (g) => g.rules.filter((r) => r.period >= LONG_S && r.key).map(({ key, max, period, hits }) => ({ key, max, period, hits: hits.map(Math.round) }));
    return Object.fromEntries(Object.entries(this.gates).filter(([, g]) => g.past.length).map(([name, g]) => [name, { past: g.past, long: long(g), known: { in: g.known.get(true), out: g.known.get(false) }, signed: g.signed, blockedUntil: g.blockedUntil }]));
  }
}

module.exports = { LONG_S, RateGate, SavedLimits, waitText };
