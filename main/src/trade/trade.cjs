'use strict';
// One request per player action; rate limits read from `X-Rate-Limit-*` (a wait over 1.5 s warns instead of queuing).
// Closed host list; nothing from the game is sent, only the item search query.
const { app, net } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const tradeAuth = require('./trade-auth.cjs');
const checkWindow = require('./trade-check-window.cjs');

const site = require('./trade-site.cjs');
const { tokenExp } = require('./hideout-token.cjs');
const { pricesInDivine } = require('./ninja-divine.cjs');
const { RateGate, SavedLimits, waitText } = require('./rate-gate.cjs');
const { limitText, siteWaitText } = require('./limit-text.cjs');
const { takeTurns } = require('./take-turns.cjs');

const API = site.API;
const { siteDataFull, siteDataLang } = site;
const NINJA = 'https://poe.ninja';
const ALLOWED_HOSTS = new Set([site.SITE_HOST, site.LEGACY_HOST, 'poe.ninja']);
const MAX_WAIT_MS = 1500;
// The price check's second page waits for the live search instead of leaving half of the list out.
const PAGE_WAIT_MS = 6000;
// Live search: its listings go out at once, as on the site; one slot stays free for the price check. The site's shortest window has 5 s: one wait is enough to not lose a listing.
const LIVE_LIMITS = { maxWaitMs: 6000, reserve: 1 };
const REQUEST_TIMEOUT_MS = 15000;
const CACHE_TTL_MS = 5 * 60 * 1000;
// Memory only: checked every 4 min, downloaded again after 31 min, only for what was used in the last 20 min.
const PRICE_CHECK_MS = 4 * 60 * 1000;
const PRICE_AGE_MS = 31 * 60 * 1000;
const PRICE_INTEREST_MS = 20 * 60 * 1000;
// Filters turned off do not change the answer: without them in the key, a number changed on one of those is not a new search.
const isOn = (x) => !x?.disabled;
const searchKey = (query) => JSON.stringify(query, (k, v) => ((k === 'filters' || k === 'stats') && Array.isArray(v) ? v.filter(isOn) : v));
const DATA_TTL_MS = 12 * 60 * 60 * 1000;
// A failed load is not asked again on every screen opening.
const FAIL_TTL_MS = 3 * 60 * 1000;
const LEAGUES_TTL_MS = 60 * 60 * 1000;
// The site did not read the hideout token (session, limit): it can still be used.
const TRAVEL_KEEP_STATUS = new Set([401, 403, 408, 429]);
// Least time to confirm an item in demand.
const CONFIRM_MS = 60 * 1000;
const NINJA_RETRY_MS = 30 * 1000;
// A search in Economy asks for every category at once, from each player's computer.
const NINJA_AT_ONCE = 4;
// With a site that does not answer, the pages still waiting do not wait as long again.
const NINJA_SLOW_MS = 5000;
const ninjaTurn = takeTurns(NINJA_AT_ONCE, (err, ms) => err?.network === true && ms > NINJA_SLOW_MS);
// Same names as the trade "static" group ids.
const NINJA_TYPES = new Set(['Currency', 'Fragments', 'Abyss', 'UncutGems', 'LineageSupportGems', 'Essences', 'SoulCores', 'Idols', 'Runes', 'Ritual', 'Expedition', 'Delirium', 'Breach', 'Verisium', 'Forgemarks']);
// Uniques come from poe.ninja's stash listings, a different page than the currency exchange.
const NINJA_UNIQUE_TYPES = new Set(['UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueFlasks', 'UniqueCharms', 'UniqueJewels', 'UniqueSanctumRelics', 'UniqueTablets']);
// New uniques have no price for the first days: keep only the last days in a row that have one.
// The current day often comes empty: it is dropped first, or it would hide the whole line.
const lastDays = (data) => {
  const all = Array.isArray(data) ? data : [];
  let end = all.length;
  while (end > 0 && typeof all[end - 1] !== 'number') end--;
  const list = all.slice(0, end);
  let i = list.length;
  while (i > 0 && typeof list[i - 1] === 'number') i--;
  const tail = list.slice(i);
  return tail.length >= 2 ? tail : [];
};

const { tr } = require('../app/lang.cjs');

// A price missing on either side says nothing.
const priceChanged = (seen, now) => {
  const known = (p) => !!p?.currency && Number(p.amount) > 0;
  return known(seen) && known(now) && (seen.currency !== now.currency || Number(seen.amount) !== Number(now.amount));
};

class TradeError extends Error {
  constructor(message, extra = {}) {
    super(message);
    Object.assign(this, extra);
  }
}

const siteDown = (extra = {}) => new TradeError(tr('O site de trade parece estar fora do ar ou em manutenção. Tente de novo em alguns minutos.', 'The trade site seems to be down or under maintenance. Try again in a few minutes.'), { code: 'down', ...extra });
const offline = (host, err) =>
  new TradeError(host === 'poe.ninja' ? tr('Sem conexão com o poe.ninja.', 'No connection to poe.ninja.') : tr('Sem conexão com o site de trade.', 'No connection to the trade site.'), { network: true, code: host === 'poe.ninja' ? 'offline-ninja' : 'offline-trade', detail: String(err && err.message) });
const cancelled = () => new TradeError(tr('Leitura cancelada.', 'Reading cancelled.'), { code: 'cancelled' });

// A wait that ends early when the reading is cancelled.
function sleep(ms, signal) {
  if (signal?.aborted) return Promise.reject(cancelled());
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(t);
      signal?.removeEventListener('abort', stop);
    };
    const stop = () => {
      done();
      reject(cancelled());
    };
    const t = setTimeout(() => {
      done();
      resolve();
    }, ms);
    signal?.addEventListener('abort', stop, { once: true });
  });
}

class TradeClient {
  constructor(log = () => {}) {
    this.log = log;
    this.gates = {
      search: new RateGate([{ max: 5, period: 10 }, { max: 15, period: 60 }]),
      fetch: new RateGate([{ max: 6, period: 5 }, { max: 16, period: 12 }]),
      exchange: new RateGate([{ max: 5, period: 15 }, { max: 10, period: 90 }]),
      // Hideout travel: one per click, never queued (a late token is already dead).
      travel: new RateGate([{ max: 1, period: 5 }, { max: 6, period: 60 }]),
      // Login check (the ignore list): its own gate, so it never takes a price check slot.
      auth: new RateGate([{ max: 3, period: 10 }, { max: 10, period: 60 }]),
    };
    this.cache = new Map();
    this.searching = new Map();
    // Hideout tokens already used: a cached fetch would bring them back as live buttons.
    this.spentTokens = new Set();
    // Token on the screen → what the site asked to get back before traveling to an item in demand.
    this.inDemand = new Map();
    this.prices = new Map();
    this.priceTimer = null;
    this.leagueList = null;
    this.leagueGuess = null;
    this.failures = new Map();
    this.hostBlockedUntil = new Map();
    this.loading = new Map();
    this.dataDir = path.join(app.getPath('userData'), 'price-data');
    this.limits = new SavedLimits(this.dataDir, this.gates);
  }

  userAgent() {
    const base = (app.userAgentFallback || '').replace(/\s+Electron\/\S+/i, '').replace(/\s+guia-do-exilado\/\S+/i, '');
    return `${base} GuiaDoExilado/${app.getVersion()}`.trim();
  }

  async hasLogin() {
    try {
      return await tradeAuth.canSign();
    } catch {
      return false;
    }
  }

  // After the player passes the site check, failed loads are asked again right away.
  forgetFailures() {
    this.failures.clear();
    this.leagueGuess = null;
  }

  recentFailure(key) {
    const f = this.failures.get(key);
    return f && Date.now() - f.at < FAIL_TTL_MS ? f.err : null;
  }

  failed(key, err) {
    this.failures.set(key, { at: Date.now(), err });
    return err;
  }

  cached(key, ttl) {
    const hit = this.cache.get(key);
    return hit && Date.now() - hit.at < ttl ? hit.value : undefined;
  }

  remember(key, value) {
    this.cache.set(key, { at: Date.now(), value });
    if (this.cache.size > 300) this.cache.delete(this.cache.keys().next().value);
    return value;
  }

  // A search whose listing pages would have to wait is refused before it spends a search slot.
  async precheck(gates, maxWaitMs = MAX_WAIT_MS) {
    const signed = await this.hasLogin();
    for (const name of gates) this.gates[name].as(signed);
    const [held] = gates.map((gate) => ({ gate, ...this.gates[gate].holding() })).sort((a, b) => b.wait - a.wait);
    if (held.wait < maxWaitMs) return;
    const s = Math.ceil(held.wait / 1000);
    throw new TradeError(limitText(held.rule, s, { gate: held.gate, signed }), { retry: s });
  }

  // False while the site or the search limit is blocked: the login check is skipped (last state kept), never queued.
  beginAuthCheck() {
    const now = Date.now();
    const blocked = Math.max((this.hostBlockedUntil.get(site.SITE_HOST) || 0) - now, (this.gates.search?.blockedUntil || 0) - now);
    if (blocked > 0 || this.gates.auth.waitMs() > 0) return false;
    this.gates.auth.record();
    return true;
  }

  // Live search socket: waits out a 429 on the site, the search or the listing pages.
  liveBlockedUntil() {
    return Math.max(this.hostBlockedUntil.get(site.SITE_HOST) || 0, this.gates.search.blockedUntil, this.gates.fetch.blockedUntil);
  }

  endAuthCheck(res) {
    const g = this.gates.auth;
    g.sync(res.headers);
    if (res.status === 429) g.blockedUntil = Math.max(g.blockedUntil, Date.now() + (Number(res.headers.get('retry-after')) || 10) * 1000);
  }

  async http(url, { method = 'GET', body, gate, fresh, noStore = false, maxWaitMs = MAX_WAIT_MS, forceAnonymous = false, requireLogin = false, headers = {}, reserve = 0, confirming = false, signal } = {}) {
    const host = new URL(url).host;
    if (!ALLOWED_HOSTS.has(host)) throw new TradeError(tr('Host não permitido', 'Host not allowed'));
    const hostWait = (this.hostBlockedUntil.get(host) || 0) - Date.now();
    if (hostWait > 0) {
      const s = Math.ceil(hostWait / 1000);
      throw new TradeError(siteWaitText(s, host), { retry: s });
    }
    // Login first: a signed-out request never uses up a rate slot.
    const signed = !forceAnonymous && host === site.SITE_HOST && (await this.hasLogin());
    if (requireLogin && !signed) throw new TradeError(tr('Entre na sua conta do trade em Configurações → Preço.', 'Sign in to the trade site in Settings → Price check.'), { code: 'login' });
    const g = gate ? this.gates[gate] : null;
    if (g) {
      g.as(signed);
      // Asks again after sleeping: another waiting request may have taken the free slot.
      let waited = 0;
      for (let wait = g.waitMs(reserve, confirming); wait > 0; wait = g.waitMs(reserve, confirming)) {
        if (waited + wait > maxWaitMs) {
          const s = Math.ceil(wait / 1000);
          throw new TradeError(limitText(g.holding(Date.now(), reserve, confirming).rule, s, { gate, signed }), { retry: s });
        }
        await sleep(wait, signal);
        waited += wait;
      }
      if (signal?.aborted) throw cancelled();
      g.record(); // right after the check, with no await in between
    }
    let res;
    const t0 = Date.now();
    // Signed out, the trade site still gets the default session's cookies, so a Cloudflare pass from the check window counts.
    const ggg = host !== 'poe.ninja';
    const doFetch = signed
      ? (u, init) => tradeAuth.authSession().fetch(u, { ...init, credentials: 'include' })
      : ggg
        ? (u, init) => checkWindow.siteSession().fetch(u, { ...init, credentials: 'include' })
        : (u, init) => net.fetch(u, init);
    // Same user agent as the login or check window (Cloudflare ties its pass to it).
    const userAgent = signed ? tradeAuth.authSession().getUserAgent() : ggg ? checkWindow.siteUserAgent() : this.userAgent();
    try {
      res = await doFetch(url, {
        method,
        headers: { Accept: 'application/json', 'User-Agent': userAgent, ...(ggg ? site.EN_HEADERS : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
        ...(noStore ? { cache: 'no-store' } : fresh ? { cache: 'no-cache' } : {}),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) : AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      if (signal?.aborted) throw cancelled();
      throw offline(host, err);
    }
    this.log('preço: pedido', { path: new URL(url).pathname.slice(0, 40), ms: Date.now() - t0, status: res.status, signed });
    if (g) {
      g.sync(res.headers);
      this.limits?.changed();
    }
    if (res.status === 429) {
      const retry = Number(res.headers.get('retry-after')) || 10;
      if (g) g.blockedUntil = Math.max(g.blockedUntil, Date.now() + retry * 1000);
      else this.hostBlockedUntil.set(host, Date.now() + retry * 1000);
      throw new TradeError(siteWaitText(retry, host), { retry, status: 429 });
    }
    let text = '';
    try {
      text = await res.text();
    } catch (err) {
      if (signal?.aborted) throw cancelled();
      throw offline(host, err);
    }
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* response that is not JSON (e.g. a Cloudflare page) */
    }
    // The site answered "not signed in": the saved cookie is dead, so stop sending it.
    const authExpired = signed && (res.status === 401 || (res.status === 403 && json !== null));
    if (authExpired) tradeAuth.markExpired();
    else if (signed && res.status === 403) tradeAuth.markMaybeExpired();
    if (!res.ok || json === null) {
      const blocked = res.status === 403 && json === null;
      // Signed out, a check page can be passed by the player in the check window.
      if (blocked && !signed && ggg)
        throw new TradeError(tr('O site de trade pediu uma verificação. Abra a verificação, passe por ela e tente de novo.', 'The trade site asked for a check. Open the check, pass it and try again.'), { status: 403, blocked, code: 'blocked' });
      const said = json?.error?.message;
      if (ggg && res.status >= 500 && (!said || /internal error/i.test(said))) throw siteDown({ status: res.status });
      // The site's own text for this is a bare "Unauthorized".
      if (ggg && res.status === 401) throw new TradeError(tr('O site de trade pediu login. Entre na sua conta em Configurações → Preço.', 'The trade site asked you to sign in. Sign in to your account in Settings → Price check.'), { status: 401, authExpired });
      const own = {
        403: ['O site de trade recusou o acesso (403).', 'The trade site refused access (403).'],
        404: ['O site de trade não encontrou esta busca (404).', 'The trade site did not find this search (404).'],
      }[ggg && res.status];
      const msg = own ? tr(...own) : said || tr(`Resposta inesperada do site (${res.status}).`, `Unexpected response from the site (${res.status}).`);
      throw new TradeError(msg, { status: res.status, authExpired, blocked });
    }
    if (json.error) throw new TradeError(json.error.message || tr('Erro do site de trade.', 'Trade site error.'), { code: json.error.code });
    return json;
  }

  // A new league can start with the app open. The list the app has still answers, so no search waits for the new one.
  renewLeagues() {
    const known = this.leagueList || this.leagueGuess;
    if (!known || Date.now() < known.until) return;
    known.until = Date.now() + FAIL_TTL_MS;
    void this.leagues(true).catch(() => null);
  }

  async leagues(force = false) {
    const known = this.leagueList || this.leagueGuess;
    if (known && !force) {
      this.renewLeagues();
      return known.value;
    }
    const failure = !force && this.recentFailure('leagues');
    if (failure) throw failure;
    const tradeList = this.tradeLeagues().catch((err) => ({ err }));
    const [j, st] = await Promise.all([tradeList, this.http(`${NINJA}/poe2/api/data/index-state`, { fresh: force }).catch((err) => { this.log('liga: index-state falhou, liga adivinhada', { msg: err.message }); return null; })]);
    const list = j.err ? this.ninjaLeagues(st, j.err) : (j.result || []).map((l) => ({ id: l.id, text: l.text || l.id }));
    let suggested = '';
    try {
      const cur = (st?.economyLeagues || []).find((l) => l.indexed && !l.hardcore && l.name !== 'Standard' && list.some((x) => x.id === l.name));
      suggested = cur?.name || '';
    } catch {
      /* without poe.ninja, use the first item that is neither Standard nor Hardcore */
    }
    if (!suggested) suggested = list.find((l) => !/^(HC |Hardcore|Standard|SSF)/i.test(l.id))?.id || list[0]?.id || 'Standard';
    const result = { list, suggested };
    if (list.length && st && !j.err) {
      this.leagueList = { until: Date.now() + LEAGUES_TTL_MS, value: result };
      this.leagueGuess = null;
    } else if (list.length) {
      this.leagueGuess = { until: Date.now() + FAIL_TTL_MS, value: result };
    }
    return result;
  }

  // The check window only clears the new site, so a blocked old address falls back to poe.ninja's names (same ids as the trade site).
  ninjaLeagues(st, err) {
    const names = (st?.economyLeagues || []).map((l) => l?.name).filter((n) => typeof n === 'string' && n);
    if (!names.length) throw this.failed('leagues', err);
    this.log('liga: lista do trade falhou, usando a do poe.ninja', { msg: err.message });
    return [...new Set(names)].map((id) => ({ id, text: id }));
  }

  // The new site answers 401 for leagues even signed in (18/12/2026), which would drop the login; the old address still answers.
  // In an outage it answers 200 with an empty list and a 4 h cache.
  async tradeLeagues() {
    const j = await this.http(`${site.LEGACY_SITE}/api/trade2/data/leagues`, { noStore: true, forceAnonymous: true });
    if (!Array.isArray(j.result) || !j.result.length) throw siteDown();
    return j;
  }

  async warmUp(league, pt = false) {
    // The first Portuguese download takes a few seconds.
    if (pt) void this.statsPt().catch(() => null);
    const [, l] = await Promise.allSettled([this.data(), this.leagues()]);
    const id = league || (l.status === 'fulfilled' ? l.value.suggested : '');
    if (id) await this.ninja(id, 'Currency').catch(() => null);
  }

  data() {
    return this.siteData('data', {}, 'trade-data-en.json', true, 'en');
  }

  // Same lists in the same order as the English site (same ids). Paired by position, so they must be of the same download:
  // new English lists bring new Portuguese ones too.
  async statsPt() {
    const en = await this.data().catch(() => null);
    return this.siteData('data-pt', site.PT_HEADERS, 'trade-data-pt.json', false, 'pt', en?.at);
  }

  // The start-up warm-up and the window ask at the same time: one download serves both.
  siteData(key, headers, name, stamp, lang, pairAt) {
    const paired = (d) => pairAt === undefined || d?.enAt === pairAt;
    const mem = this.cached(key, DATA_TTL_MS);
    if (mem && paired(mem)) return Promise.resolve(mem);
    let pending = this.loading.get(key);
    if (!pending) {
      pending = this.loadSiteData(key, headers, name, stamp, lang, paired, pairAt).finally(() => this.loading.delete(key));
      this.loading.set(key, pending);
    }
    return pending;
  }

  async loadSiteData(key, headers, name, stamp, lang, paired = () => true, pairAt) {
    const file = path.join(this.dataDir, name);
    try {
      const st = fs.statSync(file);
      const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Date.now() - st.mtimeMs < DATA_TTL_MS && siteDataFull(disk) && siteDataLang(disk, lang) && paired(disk)) return this.remember(key, disk);
    } catch {
      /* no disk cache */
    }
    let failure = this.recentFailure(key);
    if (!failure) {
      try {
        // English and Portuguese share the URL and the site does not vary its cache by language: a cached copy would mix them.
        const [stats, items, stat] = await Promise.all(['stats', 'items', 'static'].map((p) => this.http(`${API}/data/${p}`, { forceAnonymous: true, noStore: true, headers })));
        const data = { stats: stats.result, items: items.result, static: stat.result, ...(stamp ? { at: Date.now() } : {}), ...(pairAt !== undefined ? { enAt: pairAt } : {}) };
        if (!siteDataFull(data)) throw siteDown();
        if (!siteDataLang(data, lang)) throw new TradeError(tr('O site de trade mandou as listas no idioma errado. Tente de novo.', 'The trade site sent the lists in the wrong language. Try again.'));
        try {
          fs.mkdirSync(this.dataDir, { recursive: true });
          fs.writeFileSync(file, JSON.stringify(data));
        } catch {
          /* just not saved to disk */
        }
        return this.remember(key, data);
      } catch (err) {
        failure = this.failed(key, err);
        this.log('preço: dados do site falharam', { key, msg: err.message });
      }
    }
    let old;
    try {
      old = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      throw failure;
    }
    if (!siteDataFull(old) || !siteDataLang(old, lang)) throw failure;
    // Kept only until the failure expires, so the site is asked again then.
    this.cache.set(key, { at: Date.now() - DATA_TTL_MS + FAIL_TTL_MS, value: old });
    return old;
  }

  // A dead login is dropped by http(); the same request then goes once without it.
  async httpOrAnonymous(url, init, anonRetry = true) {
    try {
      return await this.http(url, init);
    } catch (err) {
      if (!err.authExpired || init.forceAnonymous || !anonRetry) throw err;
      return this.http(url, { ...init, forceAnonymous: true });
    }
  }

  searchCacheKey(league, query, opts) {
    return 'search:' + (opts.forceAnonymous ? 'anon:' : '') + league + searchKey(query);
  }

  cachedSearch(league, query, opts) {
    return this.cached(this.searchCacheKey(league, query, opts), CACHE_TTL_MS);
  }

  // Long readings skip the cache both ways, so they never push out the price check entries.
  async search(league, query, opts = {}) {
    if (opts.noCache) return this.askSearch(league, query, opts);
    const key = this.searchCacheKey(league, query, opts);
    // A click must not get the refusal of a background search that leaves room for it.
    const flying = `${opts.reserve || 0}:${key}`;
    const hit = this.cached(key, CACHE_TTL_MS) ?? this.searching.get(flying);
    if (hit) return hit;
    // The same search asked again before the answer waits for the first one.
    const asked = this.askSearch(league, query, opts).then((out) => this.remember(key, out)).finally(() => this.searching.delete(flying));
    this.searching.set(flying, asked);
    return asked;
  }

  async askSearch(league, query, opts) {
    // Price check only: the upgrade search sets its own longer wait.
    if (opts.maxWaitMs == null) await this.precheck(['search', 'fetch']);
    const j = await this.httpOrAnonymous(`${API}/search/poe2/${encodeURIComponent(league)}`, {
      method: 'POST',
      body: query,
      gate: 'search',
      maxWaitMs: opts.maxWaitMs ?? MAX_WAIT_MS,
      forceAnonymous: !!opts.forceAnonymous,
      reserve: opts.reserve || 0,
      signal: opts.signal,
    }, opts.anonRetry !== false);
    return { id: j.id, result: j.result || [], total: j.total || 0, inexact: !!j.inexact };
  }

  async fetchListings(ids, queryId, opts = {}) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 10) throw new TradeError(tr('Lote inválido', 'Invalid batch'));
    if (!/^[A-Za-z0-9_-]+$/.test(queryId) || ids.some((i) => !/^[a-f0-9]+$/i.test(i))) throw new TradeError(tr('Consulta inválida', 'Invalid query'));
    const key = 'fetch:' + (opts.forceAnonymous ? 'anon:' : '') + (opts.weights || '') + ids.join(',');
    const hit = !opts.noCache && this.cached(key, CACHE_TTL_MS);
    if (hit) return hit;
    const j = await this.httpOrAnonymous(`${API}/fetch/${ids.join(',')}?query=${queryId}&realm=poe2`, {
      gate: 'fetch',
      maxWaitMs: opts.maxWaitMs ?? PAGE_WAIT_MS,
      forceAnonymous: !!opts.forceAnonymous,
      reserve: opts.reserve || 0,
      signal: opts.signal,
    }, opts.anonRetry !== false);
    // Diagnostics (no personal data).
    const rs = (j.result || []).filter(Boolean);
    this.log('preço: anúncios', { n: rs.length, sussurro: rs.filter((r) => r.listing && r.listing.whisper).length, token: rs.filter((r) => r.listing && r.listing.whisper_token).length, esconderijo: rs.filter((r) => r.listing && r.listing.hideout_token).length, online: rs.filter((r) => r.listing && r.listing.account && r.listing.account.online).length, imediata: rs.filter((r) => r.listing && r.listing.fee != null).length });
    const rows = (j.result || []).filter(Boolean);
    return opts.noCache ? rows : this.remember(key, rows);
  }

  // Live search may send one signed token for a batch of new listings; it dies in seconds, so it is fetched once and never cached.
  async fetchLiveBatch(token, queryId, signal) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9._-]{16,4096}$/.test(token) || !/^[A-Za-z0-9_-]+$/.test(String(queryId))) throw new TradeError(tr('Consulta inválida', 'Invalid query'));
    const j = await this.http(`${API}/fetch/${token}?query=${queryId}&realm=poe2`, { gate: 'fetch', ...LIVE_LIMITS, signal, requireLogin: true, fresh: true });
    return (j.result || []).filter(Boolean);
  }

  // A token works once and lasts a few minutes: a click on a used or expired one reads that listing again.
  async freshHideoutToken(token, { id, queryId, price }) {
    const exp = tokenExp(token);
    if (!this.spentTokens.has(token) && !(exp && exp <= Date.now())) return { token };
    // Checked first, so a click too soon does not spend a listing request.
    const wait = this.gates.travel.peekMs();
    if (wait > 0) {
      const s = Math.ceil(wait / 1000);
      throw new TradeError(tr(`Aguarde ${waitText(s)} e tente de novo.`, `Wait ${waitText(s)} and try again.`), { retry: s });
    }
    const rows = await this.fetchListings([String(id)], String(queryId), { noCache: true, anonRetry: false, maxWaitMs: MAX_WAIT_MS });
    const row = rows.find((r) => r.id === id);
    if (!row?.listing || row.gone) throw new TradeError(tr('Este item já foi vendido ou saiu da venda.', 'This item was already sold or is no longer for sale.'), { code: 'sold' });
    const fresh = row.listing.hideout_token;
    if (!fresh) throw new TradeError(tr('Anúncio sem viagem ao esconderijo.', 'This listing has no hideout travel.'));
    return { token: fresh, changed: priceChanged(price, row.listing.price) ? row : null };
  }

  // Same request as the site's "Travel to Hideout" button: one per player click, signed in only, no retry.
  // `listing.price` is the one on screen: with another one now, nothing is sent and the listing comes back in `changed`.
  async travelToHideout(asked, listing = null) {
    let token = asked;
    if (typeof token !== 'string' || !/^[A-Za-z0-9._~+/=-]{16,4096}$/.test(token)) throw new TradeError(tr('Anúncio sem viagem ao esconderijo.', 'This listing has no hideout travel.'));
    // Checked before the rate gate, so a click while signed out does not use up the next slot.
    if (!(await this.hasLogin())) throw new TradeError(tr('Entre na sua conta do trade em Configurações → Preço.', 'Sign in to the trade site in Settings → Price check.'), { code: 'login' });
    const held = this.inDemand.get(asked);
    const confirmed = held && held.until <= Date.now() ? null : held;
    // One confirmation per answer of the site goes without the pause between clicks.
    const confirming = !!confirmed?.quick;
    if (confirming) this.inDemand.set(asked, { ...confirmed, quick: false });
    if (confirmed) token = confirmed.token;
    else if (listing?.id && listing.queryId) {
      const read = await this.freshHideoutToken(token, listing);
      if (read.changed) {
        this.forgetListing(asked);
        return { success: false, changed: read.changed };
      }
      token = read.token;
    }
    const j = await this.http(`${API}/whisper`, {
      method: 'POST',
      body: confirmed ? { token, continue: confirmed.answer } : { token },
      gate: 'travel',
      confirming,
      maxWaitMs: 0,
      fresh: true,
      requireLogin: true,
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    }).catch((err) => {
      // Not in the seller's league: the token is still good once the player switches league.
      if (err.status === 400 && /same league/i.test(err.message))
        throw new TradeError(tr('Você precisa estar online na mesma liga do vendedor. Entre nessa liga e clique de novo.', 'You must be online in the same league as the seller. Join that league and click again.'), { status: 400, code: 'league' });
      // The site read the token and refused it: the next click and "search again" need a new one.
      if (err.status >= 400 && err.status < 500 && !TRAVEL_KEEP_STATUS.has(err.status)) this.spendToken(asked, token);
      // The site's own text here is a bare "Resource not found".
      if (err.status === 400 || err.status === 404) {
        this.log('esconderijo: viagem recusada', { status: err.status, msg: err.message });
        throw new TradeError(tr('O site recusou a viagem: o anúncio pode ter saído do ar. Pesquise de novo.', 'The site refused the trip: the listing may be gone. Search again.'), { status: err.status });
      }
      throw err;
    });
    this.log('esconderijo: viagem pedida', { ok: !!j.success, disputado: !!j.continue });
    // Like the site: an item in demand needs a second click, with the same token and the value of this answer.
    if (!j.success && j.continue) {
      const exp = tokenExp(token);
      // The site has just taken this token: one already past its time here means the PC's clock is ahead.
      const until = exp && Math.max(exp, Date.now() + CONFIRM_MS);
      this.inDemand.set(asked, { token, answer: j.continue, quick: !confirmed, until: until || Infinity });
      throw new TradeError(tr('O site diz que tem muita gente atrás deste item. Clique de novo para ir mesmo assim.', 'The site says this item is in demand. Click again to go anyway.'), { code: 'demand' });
    }
    this.spendToken(asked, token);
    return { success: !!j.success };
  }

  // `asked` is the one the screen still holds.
  spendToken(...tokens) {
    if (this.spentTokens.size > 500) this.spentTokens.clear();
    for (const token of new Set(tokens)) {
      this.inDemand.delete(token);
      this.spentTokens.add(token);
      this.forgetListing(token);
    }
  }

  forgetListing(token) {
    for (const [key, e] of this.cache) if (key.startsWith('fetch:') && e.value.some((r) => r?.listing?.hideout_token === token)) this.cache.delete(key);
  }

  // Signed in or out, the site answers other listings (hideout travel only comes with the login).
  forgetSearches() {
    for (const key of [...this.cache.keys()]) if (/^(search|fetch|exchange):/.test(key)) this.cache.delete(key);
  }

  async exchange(league, query, opts = {}) {
    const key = 'exchange:' + league + JSON.stringify(query);
    const hit = !opts.noCache && this.cached(key, CACHE_TTL_MS);
    if (hit) return hit;
    if (opts.maxWaitMs == null) await this.precheck(['exchange']);
    const j = await this.httpOrAnonymous(`${API}/exchange/poe2/${encodeURIComponent(league)}`, {
      method: 'POST',
      body: query,
      gate: 'exchange',
      maxWaitMs: opts.maxWaitMs ?? MAX_WAIT_MS,
      reserve: opts.reserve || 0,
      signal: opts.signal,
    }, opts.anonRetry !== false);
    const result = Array.isArray(j.result) ? j.result : Object.values(j.result || {});
    const out = { id: j.id, total: j.total || 0, result };
    return opts.noCache ? out : this.remember(key, out);
  }

  // Prices in Divine; a failed download keeps the old prices, but with `force` the failure is reported.
  // `watch: false` = a one-off read (net worth) that must not keep the page refreshing in the background.
  async ninja(league, type, force = false, { watch = true } = {}) {
    if (!NINJA_TYPES.has(type) && !NINJA_UNIQUE_TYPES.has(type)) return null;
    const key = `${league}:${type}`;
    let entry = this.prices.get(key);
    if (!entry) this.prices.set(key, (entry = { league, type, value: null, interest: 0, loading: null }));
    if (watch) {
      entry.interest = Date.now();
      this.watchPrices();
    }
    if (entry.value && !force && Date.now() - entry.value.at < PRICE_AGE_MS) return entry.value;
    // poe.ninja just failed: keep the old prices for a while instead of waiting on it at every check.
    if (entry.value && !force && Date.now() - (entry.failedAt || 0) < FAIL_TTL_MS) return entry.value;
    // Nothing saved yet: repeat the last failure for a moment instead of asking again on every keystroke.
    if (!entry.value && !force && entry.lastError && Date.now() - (entry.failedAt || 0) < NINJA_RETRY_MS) throw entry.lastError;
    try {
      return await this.downloadPrices(entry);
    } catch (err) {
      entry.failedAt = Date.now();
      entry.lastError = err;
      if (entry.value && !force) return entry.value;
      throw err;
    }
  }

  downloadPrices(entry) {
    entry.loading ??= this.fetchPrices(entry.league, entry.type)
      .then((value) => (entry.value = value))
      .finally(() => (entry.loading = null));
    return entry.loading;
  }

  watchPrices() {
    if (this.priceTimer) return;
    this.priceTimer = setInterval(() => {
      const now = Date.now();
      for (const e of this.prices.values()) {
        if (!e.value || now - e.value.at < PRICE_AGE_MS || now - e.interest > PRICE_INTEREST_MS) continue;
        void this.downloadPrices(e).catch(() => null);
      }
    }, PRICE_CHECK_MS);
    this.priceTimer.unref?.();
  }

  // Always revalidated: our memory is the cache, so `at` is the real time of the prices.
  ninjaPage(page, league, type) {
    return ninjaTurn(() => this.http(`${NINJA}/poe2/api/economy/${page}/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`, { fresh: true }));
  }

  async fetchPrices(league, type) {
    if (NINJA_UNIQUE_TYPES.has(type)) return this.fetchUniquePrices(league, type);
    const j = await this.ninjaPage('exchange/current', league, type);
    const names = new Map((j.items || []).map((i) => [i.id, i]));
    const lines = {};
    for (const l of j.lines || []) {
      const it = names.get(l.id);
      lines[l.id] = {
        name: it?.name || l.id,
        value: l.primaryValue,
        change: l.sparkline?.totalChange ?? null,
        volume: l.volumePrimaryValue ?? null,
        detailsId: it?.detailsId || '',
        image: it?.image || '',
        spark: Array.isArray(l.sparkline?.data) ? l.sparkline.data : [],
      };
    }
    // The main currency may have no line of its own: it enters with value 1.
    const primary = j.core?.primary || 'divine';
    const pit = names.get(primary);
    if (pit && !lines[primary]) lines[primary] = { name: pit.name, value: 1, change: null, volume: null, detailsId: pit.detailsId || '', image: pit.image || '', spark: [] };
    const own = type === 'Currency' ? { change: lines.divine?.change ?? null, spark: lines.divine?.spark ?? [] } : await this.divineMove(league, primary);
    const priced = pricesInDivine(j.core, lines, own);
    const unpriced = {};
    for (const [id, it] of names) if (!priced.lines[id]) unpriced[id] = { name: it.name || id, image: it.image || '' };
    return { ...priced, primary: 'divine', unpriced, divineMove: own, at: Date.now() };
  }

  // Only the Currency page has the Divine's line; needed when the league is not quoted in Divine.
  async divineMove(league, primary) {
    if (primary === 'divine') return null;
    const page = await this.ninja(league, 'Currency', false, { watch: false }).catch(() => null);
    return page?.divineMove ?? null;
  }

  // Keyed by detailsId: the same unique shows once per base (e.g. its Runemastered version).
  async fetchUniquePrices(league, type) {
    let j;
    try {
      j = await this.ninjaPage('stash/current/item', league, type);
    } catch (err) {
      if (err?.status !== 404) throw err;
      // poe.ninja does not know the league yet, or has no category with this name.
      this.log('preço: poe.ninja respondeu 404', { league, type });
      return { rates: {}, primary: 'divine', lines: {}, unpriced: {}, at: Date.now() };
    }
    const lines = {};
    for (const l of j.lines || []) {
      if (!l?.detailsId || typeof l.primaryValue !== 'number') continue;
      lines[l.detailsId] = {
        name: l.name || l.detailsId,
        base: l.baseType || '',
        value: l.primaryValue,
        change: l.sparkLine?.totalChange ?? null,
        volume: null,
        listings: typeof l.listingCount === 'number' ? l.listingCount : null,
        detailsId: l.detailsId,
        image: l.icon || '',
        spark: lastDays(l.sparkLine?.data),
      };
    }
    const primary = j.core?.primary || 'divine';
    return { ...pricesInDivine(j.core, lines, await this.divineMove(league, primary)), primary: 'divine', unpriced: {}, at: Date.now() };
  }
}

// Upgrader search (pages, weight and count adjustments) lives in its own file.
require('./trade-upgrade.cjs').addUpgradeSearch(TradeClient, TradeError);

module.exports = { TradeClient, TradeError, RateGate, LIVE_LIMITS };
