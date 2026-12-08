'use strict';
// Trade site live search, the same socket a browser tab opens: alerts only, the player buys by hand.
// Each watch pauses after WATCH_TTL_MS and the player renews it, so no search stays open unattended.
const zlib = require('node:zlib');
const { tr } = require('../app/lang.cjs');

const SITE = 'https://www.pathofexile.com';
const LIVE_BASE = 'wss://www.pathofexile.com/api/trade2/live/poe2/';
const MAX_WATCHES = 5;
const WATCH_TTL_MS = 30 * 60 * 1000;
const BACKOFF_MS = [5_000, 15_000, 30_000, 60_000];
// A socket open this long counts as healthy, so the next drop starts the backoff again.
const STABLE_MS = 2 * 60 * 1000;
const URL_RE = /^https:\/\/www\.pathofexile\.com\/trade2\/search\/poe2\/([^/?#]+)\/([A-Za-z0-9_-]+)(?:\/live)?\/?(?:[?#].*)?$/;

function parseTradeUrl(url) {
  const m = URL_RE.exec(String(url || '').trim());
  if (!m) return null;
  let league;
  try {
    league = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  if (!league || league.length > 64) return null;
  return { league, searchId: m[2] };
}

// Node's WebSocket takes extra headers; the login cookies and user agent are the ones the trade site already accepted.
async function defaultOpenSocket(url, auth) {
  const ses = auth.authSession();
  const cookies = await ses.cookies.get({ url: SITE });
  const headers = {
    Origin: SITE,
    'User-Agent': ses.getUserAgent(),
    Cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; '),
  };
  return new WebSocket(url, { headers });
}

const QUERY_MAX_BYTES = 200_000;

// A trade2 search id is the query itself: gzip, then base64url. Other ids (or a broken one) give null.
function decodeSearchId(id) {
  try {
    const raw = zlib.gunzipSync(Buffer.from(String(id), 'base64url'), { maxOutputLength: QUERY_MAX_BYTES });
    const q = JSON.parse(raw.toString('utf8'));
    return q && typeof q === 'object' && !Array.isArray(q) ? q : null;
  } catch {
    return null;
  }
}

// The max price the watch searches for: the price check's, or the one in a pasted link's query.
function limitOf(w) {
  if (w.source) return { max: w.source.max, currency: w.source.currency };
  const p = w.query?.filters?.trade_filters?.filters?.price;
  return Number.isFinite(p?.max) && typeof p?.option === 'string' ? { max: p.max, currency: p.option } : null;
}

class TradeWatch {
  constructor({ trade, auth, onChange = () => {}, onFound = () => {}, log = () => {}, openSocket = defaultOpenSocket, now = Date.now, timers = { set: setTimeout, clear: clearTimeout } }) {
    Object.assign(this, { trade, auth, onChange, onFound, log, openSocket, now, timers });
    this.watches = new Map();
    this.seq = 0;
  }

  list() {
    return [...this.watches.values()].map((w) => ({ id: w.id, name: w.name, league: w.league, searchId: w.searchId, status: w.status, error: w.error, found: w.found, expiresAt: w.expiresAt, editable: !!w.source, preview: w.source?.preview ?? null, query: w.query, limit: limitOf(w) }));
  }

  // `source`: what the price check had (item text, filters, max price), so the watch can be edited there later.
  async add(url, name = '', source = null) {
    const parsed = this.parse(url, null);
    if (this.watches.size >= MAX_WATCHES) throw new Error(tr(`Limite de ${MAX_WATCHES} buscas ao vivo.`, `Limit of ${MAX_WATCHES} watched searches.`));
    const id = `w${++this.seq}`;
    const w = { id, name: String(name).slice(0, 60), ...parsed, source, query: source ? null : decodeSearchId(parsed.searchId), status: 'connecting', error: '', found: 0, expiresAt: 0, socket: null, timer: null, ttlTimer: null, attempt: 0, openedAt: 0 };
    this.watches.set(id, w);
    await this.start(w);
    return id;
  }

  // Keeps the id and the place in the list; a refused search leaves the old one running.
  async replace(id, url, name, source) {
    const w = this.watches.get(id);
    if (!w) throw new Error(tr('Essa busca não está mais nas buscas ao vivo.', 'This search is not found in the watch anymore.'));
    const parsed = this.parse(url, w);
    Object.assign(w, { name: String(name).slice(0, 60), ...parsed, source, query: source ? null : decodeSearchId(parsed.searchId), found: 0, error: '', attempt: 0 });
    await this.start(w);
  }

  source(id) {
    return this.watches.get(id)?.source ?? null;
  }

  parse(url, except) {
    const parsed = parseTradeUrl(url);
    if (!parsed) throw new Error(tr('Link de busca do trade inválido.', 'Invalid trade search link.'));
    if ([...this.watches.values()].some((w) => w !== except && w.searchId === parsed.searchId && w.league === parsed.league)) throw new Error(tr('Essa busca já está sendo acompanhada.', 'This search is already being watched.'));
    return parsed;
  }

  remove(id) {
    const w = this.watches.get(id);
    if (!w) return;
    this.halt(w);
    this.watches.delete(id);
    this.changed();
  }

  async renew(id) {
    const w = this.watches.get(id);
    if (!w || w.status === 'live' || w.status === 'connecting') return;
    w.attempt = 0;
    await this.start(w);
  }

  stopAll() {
    for (const w of this.watches.values()) this.halt(w);
    this.watches.clear();
  }

  async start(w) {
    this.halt(w);
    if (!(await this.auth.canSign())) return this.pause(w, 'auth', tr('Entre no site de trade para acompanhar buscas.', 'Sign in to the trade site to watch searches.'));
    w.expiresAt = this.now() + WATCH_TTL_MS;
    w.ttlTimer = this.timers.set(() => this.pause(w, 'expired', tr('Busca pausada após 30 min. Renove para continuar.', 'Watch paused after 30 min. Renew to continue.')), WATCH_TTL_MS);
    await this.connect(w);
  }

  async connect(w) {
    if (!this.watches.has(w.id)) return;
    w.status = 'connecting';
    w.error = '';
    this.changed();
    let socket;
    try {
      socket = await this.openSocket(LIVE_BASE + encodeURIComponent(w.league) + '/' + w.searchId, this.auth);
    } catch (err) {
      this.log('vigia: socket não abriu', { msg: String(err && err.message) });
      return this.retry(w);
    }
    // The watch may have been removed or paused while the socket was opening.
    if (!this.watches.has(w.id) || w.status !== 'connecting') return socket.close();
    w.socket = socket;
    socket.onopen = () => {
      w.status = 'live';
      w.openedAt = this.now();
      this.changed();
    };
    socket.onmessage = (ev) => void this.message(w, ev.data);
    socket.onclose = (ev) => {
      if (w.socket !== socket) return;
      w.socket = null;
      this.log('vigia: socket fechou', { code: ev && ev.code });
      if (w.openedAt && this.now() - w.openedAt >= STABLE_MS) w.attempt = 0;
      w.openedAt = 0;
      this.retry(w);
    };
    socket.onerror = () => {};
  }

  retry(w) {
    if (!this.watches.has(w.id) || w.status === 'expired' || w.status === 'auth') return;
    const wait = BACKOFF_MS[Math.min(w.attempt, BACKOFF_MS.length - 1)];
    w.attempt++;
    w.status = 'reconnecting';
    this.changed();
    w.timer = this.timers.set(() => {
      w.timer = null;
      void this.connect(w);
    }, wait);
  }

  async message(w, data) {
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    if (typeof msg?.result !== 'string' || !msg.result) {
      this.log('vigia: mensagem desconhecida', { keys: Object.keys(msg || {}).slice(0, 5) });
      return;
    }
    let listings;
    try {
      listings = await this.trade.fetchLive(msg.result, w.searchId);
    } catch (err) {
      // The token expires in seconds: a failed fetch is lost, the next push brings new ones.
      this.log('vigia: anúncios não vieram', { msg: err.message, status: err.status });
      if (err.authExpired) this.pause(w, 'auth', tr('Sessão do trade expirou. Entre de novo.', 'Trade session expired. Sign in again.'));
      return;
    }
    if (!listings.length || !this.watches.has(w.id)) return;
    w.found += listings.length;
    this.changed();
    this.onFound(w.id, listings);
  }

  pause(w, status, error) {
    this.halt(w);
    w.status = status;
    w.error = error;
    this.changed();
  }

  halt(w) {
    if (w.timer) this.timers.clear(w.timer);
    if (w.ttlTimer) this.timers.clear(w.ttlTimer);
    w.timer = null;
    w.ttlTimer = null;
    const s = w.socket;
    w.socket = null;
    if (s) {
      try {
        s.close();
      } catch {
        /* already closed */
      }
    }
  }

  changed() {
    this.onChange(this.list());
  }
}

module.exports = { TradeWatch, parseTradeUrl, decodeSearchId, MAX_WATCHES, WATCH_TTL_MS, BACKOFF_MS };
