'use strict';
/**
 * Price check: access to the GGG trade site and poe.ninja (only the main process talks to the network).
 *
 * Follows the Exiled Exchange 2 model (MIT): public trade site query, one request per player action,
 * rate limits read from the `X-Rate-Limit-*` headers (if the wait exceeds 1.5 s it does not queue: it warns),
 * 5 minute cache for searches and a closed list of hosts. Nothing from the game is sent, only the item search query.
 */
const { app, net, session, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const GGG = 'https://www.pathofexile.com';
const NINJA = 'https://poe.ninja';
/** Only these hosts are accessed. */
const ALLOWED_HOSTS = new Set(['www.pathofexile.com', 'br.pathofexile.com', 'poe.ninja']);
/** Portuguese trade site: only the modifier list, to translate items copied from a Portuguese client. */
const GGG_PT = 'https://br.pathofexile.com';
const MAX_WAIT_MS = 1500;
/** Longest wait for one answer of the trade site or poe.ninja. */
const REQUEST_TIMEOUT_MS = 15000;
const CACHE_TTL_MS = 5 * 60 * 1000;
/** poe.ninja prices stay in memory only. Same rhythm as Awakened PoE Trade: checked every 4 min, downloaded
 *  again after 31 min and only for what was used in the last 20 min. */
const PRICE_CHECK_MS = 4 * 60 * 1000;
const PRICE_AGE_MS = 31 * 60 * 1000;
const PRICE_INTEREST_MS = 20 * 60 * 1000;
const DATA_TTL_MS = 12 * 60 * 60 * 1000;
/** poe.ninja types that have exchange prices (the trade "static" group id has the same name). */
const NINJA_TYPES = new Set(['Currency', 'Fragments', 'Abyss', 'UncutGems', 'LineageSupportGems', 'Essences', 'SoulCores', 'Idols', 'Runes', 'Ritual', 'Expedition', 'Delirium', 'Breach']);

const { tr } = require('../app/lang.cjs');

class TradeError extends Error {
  constructor(message, extra = {}) {
    super(message);
    Object.assign(this, extra);
  }
}

/**
 * Limits of a request family (search, fetch, exchange). Like the RateLimiter of Exiled Exchange 2,
 * each rule has its OWN request list: a single list made requests the server already counted
 * in a long window (6 h) look like requests made "now" in the short windows, blocking for minutes.
 */
class RateGate {
  constructor(rules) {
    this.rules = rules.map((r) => ({ max: r.max, period: r.period, hits: [] })); // the server corrects it on every response
    this.blockedUntil = 0;
  }

  prune(r, now) {
    r.hits = r.hits.filter((t) => now - t < r.period * 1000);
  }

  /** How many ms until one more request can be sent. */
  waitMs() {
    const now = Date.now();
    let wait = Math.max(0, this.blockedUntil - now);
    for (const r of this.rules) {
      this.prune(r, now);
      if (r.hits.length >= r.max) wait = Math.max(wait, r.hits[r.hits.length - r.max] + r.period * 1000 - now);
    }
    return wait;
  }

  record() {
    const now = Date.now();
    for (const r of this.rules) r.hits.push(now);
  }

  /** Adjusts limits and counts to what the server reported (e.g. "5:10:60,15:60:300" and the state "1:10:0,1:60:0"). */
  sync(headers) {
    const names = (headers.get('x-rate-limit-rules') || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (!names.length) return;
    const old = new Map(this.rules.map((r) => [`${r.max}:${r.period}`, r]));
    const next = [];
    const now = Date.now();
    for (const n of names) {
      const limits = (headers.get('x-rate-limit-' + n) || '').split(',');
      const states = (headers.get('x-rate-limit-' + n + '-state') || '').split(',');
      limits.forEach((part, i) => {
        const [max, period] = part.split(':').map(Number);
        if (!(max > 0 && period > 0)) return;
        // 1 s of slack in the window for the clock difference between us and the server.
        const key = `${max}:${period + 1}`;
        const r = old.get(key) ?? { max, period: period + 1, hits: [] };
        next.push(r);
        this.prune(r, now);
        const [hits, , restricted] = (states[i] || '').split(':').map(Number);
        // The server also counts requests from other programs on the same network: add the missing ones to this rule only.
        for (let k = r.hits.length; k < (hits || 0); k++) r.hits.push(now);
        if (restricted > 0) this.blockedUntil = Math.max(this.blockedUntil, now + restricted * 1000);
      });
    }
    if (next.length) this.rules = next;
  }
}

class TradeClient {
  constructor(log = () => {}) {
    this.log = log;
    this.gates = {
      search: new RateGate([{ max: 5, period: 10 }, { max: 15, period: 60 }]),
      fetch: new RateGate([{ max: 12, period: 4 }, { max: 16, period: 12 }]),
      exchange: new RateGate([{ max: 5, period: 15 }, { max: 10, period: 90 }]),
    };
    this.cache = new Map();
    /** poe.ninja prices by league and type: { value, interest, loading }. */
    this.prices = new Map();
    this.priceTimer = null;
    /** Leagues, kept for the whole session. */
    this.leagueList = null;
    this.dataDir = path.join(app.getPath('userData'), 'price-data');
    this.sessionFile = path.join(app.getPath('userData'), 'trade-session.bin');
    this.authPartition = 'poe-trade-api';
    this.sessionToken = '';
    this.authState = {
      hasSession: false,
      authenticated: false,
      expired: false,
      characters: [],
      lastError: '',
    };
    this._sessionReady = false;
  }

  _getSession() {
    return session.fromPartition(this.authPartition);
  }

  async _applyCookie(token) {
    const ses = this._getSession();
    try {
      await ses.cookies.remove(GGG, 'POESESSID');
    } catch {
      /* ignore */
    }
    if (!token) return;
    await ses.cookies.set({
      url: GGG,
      name: 'POESESSID',
      value: token,
      domain: '.pathofexile.com',
      path: '/',
      secure: true,
      httpOnly: true,
    });
  }

  async initAuth() {
    if (this._sessionReady) return this.getAuthStatus();
    this._sessionReady = true;
    try {
      if (fs.existsSync(this.sessionFile)) {
        const buf = fs.readFileSync(this.sessionFile);
        if (safeStorage.isEncryptionAvailable()) {
          const dec = safeStorage.decryptString(buf).trim();
          if (dec && !/\s/.test(dec)) {
            this.sessionToken = dec;
            this.authState.hasSession = true;
            await this._applyCookie(dec);
          }
        }
      }
    } catch {
      this.sessionToken = '';
      this.authState.hasSession = false;
    }
    if (this.sessionToken) {
      await this.getCharacters().catch(() => null);
    }
    return this.getAuthStatus();
  }

  getAuthStatus() {
    return {
      hasSession: this.authState.hasSession,
      authenticated: this.authState.authenticated,
      expired: this.authState.expired,
      characters: this.authState.characters,
      lastError: this.authState.lastError,
      encryptionAvailable: safeStorage.isEncryptionAvailable(),
    };
  }

  async saveSession(rawToken) {
    const token = String(rawToken || '').trim();
    if (!token || /[\s\r\n;]/.test(token) || token.length < 8 || token.length > 256) {
      throw new TradeError(tr('POESESSID inválido. Cole apenas o valor do cookie sem espaços.', 'Invalid POESESSID. Paste only the cookie value with no spaces.'));
    }
    if (!safeStorage.isEncryptionAvailable()) {
      throw new TradeError(tr('Criptografia local indisponível neste sistema.', 'Local encryption is unavailable on this system.'));
    }
    const enc = safeStorage.encryptString(token);
    fs.mkdirSync(path.dirname(this.sessionFile), { recursive: true });
    fs.writeFileSync(this.sessionFile, enc);
    this.sessionToken = token;
    this.authState = {
      hasSession: true,
      authenticated: false,
      expired: false,
      characters: [],
      lastError: '',
    };
    this._sessionReady = true;
    await this._applyCookie(token);
    this.clearSearchCache();
    await this.getCharacters();
    return this.getAuthStatus();
  }

  async clearSession() {
    try {
      if (fs.existsSync(this.sessionFile)) fs.unlinkSync(this.sessionFile);
    } catch {
      /* ignore */
    }
    this.sessionToken = '';
    this.authState = {
      hasSession: false,
      authenticated: false,
      expired: false,
      characters: [],
      lastError: '',
    };
    await this._applyCookie('');
    this.clearSearchCache();
    return this.getAuthStatus();
  }

  clearSearchCache() {
    for (const k of [...this.cache.keys()]) {
      if (k.startsWith('search:') || k.startsWith('fetch:') || k.startsWith('exchange:')) {
        this.cache.delete(k);
      }
    }
  }

  userAgent() {
    const base = (app.userAgentFallback || '').replace(/\s+Electron\/\S+/i, '').replace(/\s+guia-do-exilado\/\S+/i, '');
    return `${base} GuiaDoExilado/${app.getVersion()}`.trim();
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

  async http(url, { method = 'GET', body, gate, fresh, maxWaitMs = MAX_WAIT_MS, forceAnonymous = false } = {}) {
    const host = new URL(url).host;
    if (!ALLOWED_HOSTS.has(host)) throw new TradeError(tr('Host não permitido', 'Host not allowed'));
    const g = gate ? this.gates[gate] : null;
    if (g) {
      // Asks again after sleeping: another request waiting at the same time may have taken the free slot.
      let waited = 0;
      for (let wait = g.waitMs(); wait > 0; wait = g.waitMs()) {
        // Like Exiled Exchange 2: does not queue when the wait is long; warns the player.
        if (waited + wait > maxWaitMs) throw new TradeError(tr(`Aguarde ${Math.ceil(wait / 1000)} s para pesquisar de novo.`, `Wait ${Math.ceil(wait / 1000)} s before searching again.`), { retry: Math.ceil(wait / 1000) });
        await new Promise((r) => setTimeout(r, wait));
        waited += wait;
      }
      g.record(); // right after the check, with no await in between
    }
    let res;
    const t0 = Date.now();
    const useAuthSession = !forceAnonymous && host === 'www.pathofexile.com' && !!this.sessionToken;
    try {
      const fetchFn = useAuthSession ? (u, opt) => this._getSession().fetch(u, opt) : (u, opt) => net.fetch(u, opt);
      res = await fetchFn(url, {
        method,
        headers: { Accept: 'application/json', 'User-Agent': this.userAgent(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        ...(useAuthSession ? { credentials: 'include' } : {}),
        // `fresh`: do not accept a copy still kept by the browser engine.
        ...(fresh ? { cache: 'no-cache' } : {}),
        // A stalled answer must not leave the price window waiting forever (covers reading the body too).
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      throw new TradeError(tr('Sem conexão com o site de trade.', 'No connection to the trade site.'), { network: true, detail: String(err && err.message) });
    }
    this.log('preço: pedido', { path: new URL(url).pathname.slice(0, 40), ms: Date.now() - t0, status: res.status });
    if (g) g.sync(res.headers);
    if (res.status === 429) {
      const retry = Number(res.headers.get('retry-after')) || 10;
      if (g) g.blockedUntil = Date.now() + retry * 1000;
      throw new TradeError(tr(`Limite de pesquisas atingido. Aguarde ${retry} s.`, `Search limit reached. Wait ${retry} s.`), { retry });
    }
    let text = '';
    try {
      text = await res.text();
    } catch (err) {
      throw new TradeError(tr('Sem conexão com o site de trade.', 'No connection to the trade site.'), { network: true, detail: String(err && err.message) });
    }
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* response that is not JSON (e.g. a Cloudflare page) */
    }
    if (!res.ok || json === null) {
      const msg = json?.error?.message || (res.status === 403 ? tr('O site de trade recusou o acesso (403).', 'The trade site refused access (403).') : tr(`Resposta inesperada do site (${res.status}).`, `Unexpected response from the site (${res.status}).`));
      throw new TradeError(msg, { status: res.status });
    }
    if (json.error) throw new TradeError(json.error.message || tr('Erro do site de trade.', 'Trade site error.'), { code: json.error.code });
    return json;
  }

  /* ---------------------------------------------------------------- */

  /** Asked once per session, like Awakened PoE Trade; `force` (refresh button) asks again. */
  async leagues(force = false) {
    if (this.leagueList && !force) return this.leagueList;
    // Both requests go out together (poe.ninja tells which league is current).
    const [j, st] = await Promise.all([this.http(`${GGG}/api/trade2/data/leagues`, { fresh: force }), this.http(`${NINJA}/poe2/api/data/index-state`, { fresh: force }).catch((err) => { this.log('liga: index-state falhou, liga adivinhada', { msg: err.message }); return null; })]);
    const list = (j.result || []).map((l) => ({ id: l.id, text: l.text || l.id }));
    let suggested = '';
    try {
      const cur = (st?.economyLeagues || []).find((l) => l.indexed && !l.hardcore && l.name !== 'Standard' && list.some((x) => x.id === l.name));
      suggested = cur?.name || '';
    } catch {
      /* without poe.ninja, use the first item that is neither Standard nor Hardcore */
    }
    if (!suggested) suggested = list.find((l) => !/^(HC |Hardcore|Standard|SSF)/i.test(l.id))?.id || list[0]?.id || 'Standard';
    const result = { list, suggested };
    // An incomplete answer (poe.ninja down) is not kept: the next call tries again.
    if (list.length && st) this.leagueList = result;
    return result;
  }

  /** Loads data, league and exchange prices before first use (failures here do not matter). */
  async warmUp(league, pt = false) {
    // Players with the game in Portuguese: have the translation ready (the first request to the br site takes a few seconds).
    if (pt) void this.statsPt().catch(() => null);
    const [, l] = await Promise.allSettled([this.data(), this.leagues()]);
    const id = league || (l.status === 'fulfilled' ? l.value.suggested : '');
    if (id) await this.ninja(id, 'Currency').catch(() => null);
  }

  /** Site data (stats, items, static) in English: cached on disk for 12 h. */
  async data() {
    const mem = this.cached('data', DATA_TTL_MS);
    if (mem) return mem;
    const file = path.join(this.dataDir, 'trade-data-en.json');
    try {
      const st = fs.statSync(file);
      if (Date.now() - st.mtimeMs < DATA_TTL_MS) return this.remember('data', JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch {
      /* no disk cache */
    }
    const [stats, items, stat] = await Promise.all([this.http(`${GGG}/api/trade2/data/stats`), this.http(`${GGG}/api/trade2/data/items`), this.http(`${GGG}/api/trade2/data/static`)]);
    const data = { stats: stats.result, items: items.result, static: stat.result, at: Date.now() };
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data));
    } catch {
      /* just not saved to disk */
    }
    return this.remember('data', data);
  }

  /** Modifiers from the Portuguese (br) site: link the Portuguese text to the id, the same in both languages. Cached on disk for 12 h. */
  async statsPt() {
    const mem = this.cached('data-pt', DATA_TTL_MS);
    if (mem) return mem;
    const file = path.join(this.dataDir, 'trade-data-pt.json');
    try {
      const st = fs.statSync(file);
      if (Date.now() - st.mtimeMs < DATA_TTL_MS) return this.remember('data-pt', JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch {
      /* no disk cache */
    }
    // Modifiers, items and currencies in Portuguese: same lists in the same order as the English site (same ids).
    const [stats, items, stat] = await Promise.all([this.http(`${GGG_PT}/api/trade2/data/stats`), this.http(`${GGG_PT}/api/trade2/data/items`), this.http(`${GGG_PT}/api/trade2/data/static`)]);
    const data = { stats: stats.result, items: items.result, static: stat.result };
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data));
    } catch {
      /* just not saved to disk */
    }
    return this.remember('data-pt', data);
  }

  async search(league, query, opts = {}) {
    const key = 'search:' + (opts.forceAnonymous ? 'anon:' : (this.sessionToken ? 'auth:' : 'anon:')) + league + JSON.stringify(query);
    if (!opts.bypassCache) {
      const hit = this.cached(key, CACHE_TTL_MS);
      if (hit) return hit;
    }
    const j = await this.http(`${GGG}/api/trade2/search/poe2/${encodeURIComponent(league)}`, {
      method: 'POST',
      body: query,
      gate: 'search',
      maxWaitMs: opts.maxWaitMs ?? MAX_WAIT_MS,
      forceAnonymous: !!opts.forceAnonymous,
    });
    return this.remember(key, { id: j.id, result: j.result || [], total: j.total || 0, inexact: !!j.inexact });
  }

  async fetchListings(ids, queryId, opts = {}) {
    if (!ids.length || ids.length > 10) throw new TradeError(tr('Lote inválido', 'Invalid batch'));
    if (!/^[A-Za-z0-9_-]+$/.test(queryId) || ids.some((i) => !/^[a-f0-9]+$/i.test(i))) throw new TradeError(tr('Consulta inválida', 'Invalid query'));
    const key = 'fetch:' + ids.join(',');
    if (!opts.bypassCache) {
      const hit = this.cached(key, CACHE_TTL_MS);
      if (hit) return hit;
    }
    const j = await this.http(`${GGG}/api/trade2/fetch/${ids.join(',')}?query=${queryId}&realm=poe2`, {
      gate: 'fetch',
      maxWaitMs: opts.maxWaitMs ?? MAX_WAIT_MS,
      forceAnonymous: !!opts.forceAnonymous,
    });
    // Diagnostics (no personal data): how many listings came with a ready whisper, online or with instant buyout.
    const rs = (j.result || []).filter(Boolean);
    this.log('preço: anúncios', { n: rs.length, sussurro: rs.filter((r) => r.listing && r.listing.whisper).length, token: rs.filter((r) => r.listing && r.listing.whisper_token).length, online: rs.filter((r) => r.listing && r.listing.account && r.listing.account.online).length, imediata: rs.filter((r) => r.listing && r.listing.fee != null).length });
    return this.remember(key, (j.result || []).filter(Boolean));
  }

  async getCharacters() {
    if (!this.sessionToken) {
      this.authState = { hasSession: false, authenticated: false, expired: false, characters: [], lastError: '' };
      return this.getAuthStatus();
    }
    try {
      const data = await this.http(`${GGG}/character-window/get-characters?realm=poe2`);
      if (!Array.isArray(data)) {
        this.authState.authenticated = false;
        this.authState.expired = true;
        this.authState.characters = [];
        this.authState.lastError = tr('Sessão POESESSID inválida ou expirada.', 'POESESSID session invalid or expired.');
        return this.getAuthStatus();
      }
      this.authState.hasSession = true;
      this.authState.authenticated = true;
      this.authState.expired = false;
      this.authState.lastError = '';
      this.authState.characters = data.map((c) => ({
        name: String(c?.name || ''),
        class: String(c?.class || ''),
        league: String(c?.league || ''),
        level: Number(c?.level) || 0,
        current: !!c?.current,
      }));
    } catch (err) {
      if (err?.status === 401 || err?.status === 403) {
        this.authState.authenticated = false;
        this.authState.expired = true;
        this.authState.characters = [];
        this.authState.lastError = tr('Cookie POESESSID expirado ou inválido.', 'POESESSID cookie expired or invalid.');
      } else {
        this.authState.lastError = String(err?.message || err);
      }
    }
    return this.getAuthStatus();
  }

  _extractEntryWeight(entry) {
    const pm = entry?.item?.pseudoMods?.[0];
    const line = typeof pm === 'string' ? pm : pm?.description || '';
    const m = /Sum:\s*([+-]?\d+(?:\.\d+)?)/.exec(String(line));
    return m ? Number(m[1]) : 0;
  }

  _isComplexityError(err) {
    if (!err || err.status !== 400) return false;
    const msg = String(err.message || '');
    return /too complex|complexity|exceeds|too many/i.test(msg);
  }

  _isUnknownSortKeyError(err) {
    if (!err || err.status !== 400) return false;
    return /unknown sort key/i.test(String(err.message || ''));
  }

  _isAuthOrComplexityError(err) {
    if (!err) return false;
    if (err.status === 401 || err.status === 403 || this._isComplexityError(err)) return true;
    const msg = String(err.message || '');
    return /logging in|log in|logged in|too complex|complexity|exceeds|too many/i.test(msg);
  }

  _pickCountSort(filters) {
    const list = Array.isArray(filters) ? filters : [];
    const exp = list.find((f) => typeof f?.id === 'string' && f.id.startsWith('explicit.'));
    const topId = exp?.id || (typeof list[0]?.id === 'string' ? list[0].id : '');
    return topId ? { [`stat.${topId}`]: 'desc' } : { price: 'asc' };
  }

  _reduceStatQueryFilters(body, minFilters = 6) {
    const next = structuredClone(body);
    const stats = next?.query?.stats;
    if (!Array.isArray(stats) || !stats[0]) return null;
    const g0 = stats[0];
    if ((g0.type !== 'weight' && g0.type !== 'count') || !Array.isArray(g0.filters)) return null;
    const prevCount = g0.filters.length;
    if (prevCount <= minFilters) return null;

    const nextCount = Math.max(minFilters, Math.floor(prevCount / 2));
    g0.filters = g0.filters.slice(0, nextCount);
    if (g0.type === 'weight' && Number(g0.value?.min) > 0) {
      g0.value = { ...g0.value, min: Number(g0.value.min) * (nextCount / prevCount) };
    } else if (g0.type === 'count' && Number(g0.value?.min) > nextCount) {
      g0.value = { ...g0.value, min: nextCount };
    }

    next.query.stats = [
      g0,
      ...stats.slice(1).filter((grp) => grp && Array.isArray(grp.filters) && grp.filters.length > 0),
    ];

    if (next.sort && typeof next.sort === 'object') {
      const keptIds = new Set(g0.filters.map((f) => String(f?.id || '')));
      for (const key of Object.keys(next.sort)) {
        if (key.startsWith('stat.') && !keptIds.has(key.slice(5))) {
          next.sort = this._pickCountSort(g0.filters);
          break;
        }
      }
    }
    return next;
  }

  _convertWeightToAnonymousCount(body, maxFilters = 12) {
    const next = structuredClone(body);
    const stats = next?.query?.stats;
    if (!Array.isArray(stats) || stats[0]?.type !== 'weight' || !Array.isArray(stats[0].filters)) return null;

    const valid = stats[0].filters
      .filter((f) => f?.id && Math.abs(Number(f?.value?.weight) || 0) > 1e-4)
      .sort((a, b) => Math.abs(Number(b?.value?.weight) || 0) - Math.abs(Number(a?.value?.weight) || 0));

    const seen = new Set();
    const top = [];
    for (const f of valid) {
      if (top.length >= maxFilters) break;
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      top.push({ id: f.id });
    }
    if (!top.length) return null;

    const minMatch = Math.max(1, Math.min(3, top.length));
    next.query.stats = [
      { type: 'count', value: { min: minMatch }, filters: top },
      ...stats.slice(1).filter((grp) => grp && Array.isArray(grp.filters) && grp.filters.length > 0),
    ];
    next.sort = this._pickCountSort(top);
    return next;
  }

  async _fetchBatches(ids, queryId, maxFetch, opts, onProgress) {
    const slice = ids.slice(0, maxFetch);
    const totalPages = Math.max(1, Math.ceil(slice.length / 10));
    const items = [];
    for (let i = 0; i < slice.length; i += 10) {
      const batch = slice.slice(i, i + 10);
      if (typeof onProgress === 'function') {
        onProgress({ stage: 'fetching', page: Math.floor(i / 10) + 1, pages: totalPages, fetched: items.length, total: slice.length });
      }
      const block = await this.fetchListings(batch, queryId, { ...opts, maxWaitMs: 15000 });
      items.push(...block);
    }
    return items;
  }

  async searchUpgradesPaginated({ league, postBody, anonymousPostBody, isWeapon = false, fetchPages = 10, adjustWeight = true, onProgress } = {}) {
    await this.initAuth();
    const pages = Math.max(1, Math.min(10, Number(fetchPages) || 10));
    const maxFetch = pages * 10;

    let useAuth = !!(this.sessionToken && !this.authState.expired && postBody);
    let usedAnonymousFallback = false;
    let sessionExpired = !!(this.sessionToken && this.authState.expired);
    let activeBody = structuredClone(useAuth ? postBody : (anonymousPostBody || postBody));

    const runSearch = async (body, anon) => {
      let curBody = structuredClone(body);
      let convertedAnonWeight = false;
      for (let attempt = 0; attempt < 8; attempt++) {
        try {
          const r = await this.search(league, curBody, { maxWaitMs: 15000, forceAnonymous: anon });
          return { res: r, body: curBody };
        } catch (err) {
          // Weapon anonymous sort fallback: try dps if total.dps is rejected by API
          if (anon && isWeapon && curBody?.sort?.['total.dps']) {
            curBody = structuredClone(curBody);
            curBody.sort = { dps: 'desc' };
            continue;
          }
          // Unknown stat.* sort key fallback -> sort by price ascending
          if (this._isUnknownSortKeyError(err) && curBody?.sort && Object.keys(curBody.sort).some((k) => k.startsWith('stat.'))) {
            curBody = structuredClone(curBody);
            curBody.sort = { price: 'asc' };
            continue;
          }
          // Complexity error fallback: convert anonymous weight to count (12) or halve filters down to 6
          if (this._isComplexityError(err)) {
            if (anon && !convertedAnonWeight && curBody?.query?.stats?.[0]?.type === 'weight') {
              const converted = this._convertWeightToAnonymousCount(curBody, 12);
              if (converted) {
                convertedAnonWeight = true;
                this.log('pob-trader: anon weight->count', { filters: converted.query.stats[0].filters.length });
                curBody = converted;
                continue;
              }
            }
            const reduced = this._reduceStatQueryFilters(curBody, 6);
            if (reduced) {
              this.log('pob-trader: complexity retry', {
                prev: curBody?.query?.stats?.[0]?.filters?.length || 0,
                next: reduced?.query?.stats?.[0]?.filters?.length || 0,
                anon,
              });
              curBody = reduced;
              continue;
            }
          }
          throw err;
        }
      }
      throw new TradeError(tr('Consulta muito complexa para a API de Trade.', 'Query is too complex for the Trade API.'), { status: 400 });
    };

    let res;
    try {
      const out = await runSearch(activeBody, !useAuth);
      res = out.res;
      activeBody = out.body;
    } catch (err) {
      if (useAuth && this._isAuthOrComplexityError(err) && anonymousPostBody) {
        if (err.status === 401 || err.status === 403 || /logging in|log in|logged in/i.test(String(err.message || ''))) {
          this.authState.authenticated = false;
          this.authState.expired = true;
          sessionExpired = true;
        }
        useAuth = false;
        usedAnonymousFallback = true;
        activeBody = structuredClone(anonymousPostBody);
        const out = await runSearch(activeBody, true);
        res = out.res;
        activeBody = out.body;
      } else {
        throw err;
      }
    }

    if (!useAuth && !usedAnonymousFallback && postBody && anonymousPostBody) {
      usedAnonymousFallback = true;
    }

    // Port of PoB2 TradeQueryRequests.lua:SearchWithQueryWeightAdjusted
    const statType0 = activeBody?.query?.stats?.[0]?.type;
    const hasWeight = statType0 === 'weight';
    const hasCount = statType0 === 'count';
    let prevSearchId = null;
    let prevItemIds = null;
    let prevItems = null;
    const maxRecursion = 5;

    if (adjustWeight && hasWeight) {
      for (let step = 1; step < maxRecursion; step++) {
        const total = Number(res.total) || 0;
        const curMin = Number(activeBody.query.stats[0].value?.min) || 0;

        if (total > maxFetch && total < 10000) {
          break;
        }
        if (total === 0 || total < maxFetch) {
          if (curMin <= 0.5) break;
          activeBody.query.stats[0].value = { min: curMin / 2 };
          const out = await runSearch(activeBody, !useAuth);
          res = out.res;
          activeBody = out.body;
          if ((res.total || 0) >= maxFetch) break;
        } else if (total >= 10000 && Array.isArray(res.result) && res.result.length > 0) {
          prevSearchId = res.id;
          prevItemIds = res.result;
          const firstBatch = await this.fetchListings(res.result.slice(0, 10), res.id, { maxWaitMs: 15000, forceAnonymous: !useAuth });
          prevItems = firstBatch;
          const highestWeight = this._extractEntryWeight(firstBatch[0]);
          if (!(highestWeight > curMin)) break;
          activeBody.query.stats[0].value = { min: (highestWeight + curMin) / 2 };
          const out = await runSearch(activeBody, !useAuth);
          res = out.res;
          activeBody = out.body;
        } else {
          break;
        }
      }
    } else if (adjustWeight && hasCount) {
      const targetMinTotal = Math.min(20, maxFetch);
      for (let step = 0; step < 3; step++) {
        const total = Number(res.total) || 0;
        const curMin = Number(activeBody.query.stats[0].value?.min) || 1;
        if (total >= targetMinTotal || curMin <= 1) break;
        activeBody.query.stats[0].value = { min: curMin - 1 };
        const out = await runSearch(activeBody, !useAuth);
        res = out.res;
        activeBody = out.body;
      }
    }

    const resultIds = Array.isArray(res.result) ? res.result : [];
    let items = [];
    if (resultIds.length > 0) {
      items = await this._fetchBatches(resultIds, res.id, maxFetch, { forceAnonymous: !useAuth }, onProgress);
    }

    // Backfill from previous broader search if weight adjustment overshot below maxFetch
    if (prevItems && items.length < maxFetch && Array.isArray(prevItemIds)) {
      const seen = new Set(items.map((x) => x.id));
      for (const it of prevItems) {
        if (items.length >= maxFetch) break;
        if (it?.id && !seen.has(it.id)) {
          seen.add(it.id);
          items.push(it);
        }
      }
      const need = maxFetch - items.length;
      if (need > 0 && prevSearchId) {
        const remainingIds = prevItemIds.filter((id) => !seen.has(id)).slice(0, need);
        if (remainingIds.length > 0) {
          const extra = await this._fetchBatches(remainingIds, prevSearchId, need, { forceAnonymous: !useAuth }, onProgress);
          items.push(...extra);
        }
      }
    }

    return {
      queryId: res.id,
      total: Number(res.total) || items.length,
      fetchedCount: items.length,
      items,
      finalQuery: activeBody,
      usedAnonymousFallback,
      sessionExpired,
      authenticated: useAuth,
      league,
    };
  }

  async exchange(league, query) {
    const key = 'exchange:' + league + JSON.stringify(query);
    const hit = this.cached(key, CACHE_TTL_MS);
    if (hit) return hit;
    const j = await this.http(`${GGG}/api/trade2/exchange/poe2/${encodeURIComponent(league)}`, { method: 'POST', body: query, gate: 'exchange' });
    const result = Array.isArray(j.result) ? j.result : Object.values(j.result || {});
    return this.remember(key, { id: j.id, total: j.total || 0, result });
  }

  /**
   * poe.ninja exchange prices by type (Currency, Fragments...), in units of the primary currency (Divine).
   * `at` is when they were downloaded. If a new download fails, the old prices keep being used;
   * with `force` (refresh button) the failure is reported, so the player knows they were not updated.
   */
  async ninja(league, type, force = false) {
    if (!NINJA_TYPES.has(type)) return null;
    const key = `${league}:${type}`;
    let entry = this.prices.get(key);
    if (!entry) this.prices.set(key, (entry = { league, type, value: null, interest: 0, loading: null }));
    entry.interest = Date.now();
    this.watchPrices();
    if (entry.value && !force && Date.now() - entry.value.at < PRICE_AGE_MS) return entry.value;
    try {
      return await this.downloadPrices(entry);
    } catch (err) {
      if (entry.value && !force) return entry.value;
      throw err;
    }
  }

  /** One download at a time per entry: callers that arrive meanwhile wait for the same one. */
  downloadPrices(entry) {
    entry.loading ??= this.fetchPrices(entry.league, entry.type)
      .then((value) => (entry.value = value))
      .finally(() => (entry.loading = null));
    return entry.loading;
  }

  /** Background renewal while the prices are being used; stops costing anything when nobody asks for them. */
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

  async fetchPrices(league, type) {
    // Always revalidated with the site: our memory is the cache, so `at` is the real time of the prices.
    const j = await this.http(`${NINJA}/poe2/api/economy/exchange/current/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`, { fresh: true });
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
    // The primary currency (Divine) has no line of its own: it enters with value 1 for the converter and the cards.
    const primary = j.core?.primary || 'divine';
    const pit = names.get(primary);
    if (pit && !lines[primary]) lines[primary] = { name: pit.name, value: 1, change: null, volume: null, detailsId: pit.detailsId || '', image: pit.image || '', spark: [] };
    return { rates: j.core?.rates || {}, primary, lines, at: Date.now() };
  }
}

module.exports = { TradeClient, TradeError };
