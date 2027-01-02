'use strict';
const zlib = require('node:zlib');
const { SITE, LIVE_ORIGIN, LIVE_PATH, SEARCH_LINK_PREFIX } = require('./trade-site.cjs');
// Trade site live search: the same socket a browser tab opens with "Live". It only warns; buying is always a player click.
// Each search pauses after RUN_MS (warned WARN_MS before) and only a click renews it, so nothing stays open unattended.
// Every search is kept on disk, but one read back at start-up stays off until the player turns it on.

const LIVE_URL = `${LIVE_ORIGIN}${LIVE_PATH}poe2/`;
// Running at the same time (GGG rule in POLITICAS_GGG_INTERNO); MAX_SAVED counts the turned-off ones too.
const MAX_SEARCHES = 10;
const MAX_SAVED = 30;
const RUN_MS = 60 * 60 * 1000;
const WARN_MS = 2 * 60 * 1000;
const RETRY_MS = [5_000, 15_000, 30_000, 60_000];
// Between looks while the site's limit holds the connection.
const WAITING_MS = 30_000;
const MAX_RETRIES = 6;
// A socket open this long counts as healthy: the next drop starts the retries again.
const STABLE_MS = 2 * 60 * 1000;
// Reconnections go one at a time: how long one may take, and how often the others look if it is done.
const TURN_MS = 4_000;
const QUEUE_MS = 200;
// A site that never answers leaves the socket opening forever.
const OPEN_MS = 20_000;
// What the trade page does with these: it stops for good (account limited) or waits (server restarting).
const CLOSE_LIMITED = 1013;
const CLOSE_RESTART = 1012;
const RESTART_MS = 30_000;
const SEEN_MAX = 300;
const FETCH_BATCH = 10;
const MAX_PUSH_IDS = 30;
// Failed fetches in a row before the search pauses (the site restricts access after many errors).
const MAX_FETCH_FAILS = 3;
// Several batches failing together are one failure of the site.
const SAME_FAIL_MS = 5_000;
// A search turned on during a wait shorter than this just takes a moment to connect.
const HELD_MS = 6_000;
const NAME_MAX = 60;
const LINK_RE = new RegExp(`^${SEARCH_LINK_PREFIX}poe2\\/([^/?#]{1,80})(?:\\/([A-Za-z0-9_-]{4,16000}={0,2}))?(?:\\/live)?\\/?(?:\\?([^#]*))?(?:#.*)?$`, 'i');
// The site's search ids are now the gzipped query itself, so big searches give ids of thousands of characters.
const SEARCH_ID_RE = /^[A-Za-z0-9_-]{4,16000}$/;
// Links made by PoB and the site's share button carry the whole query, gzipped and base64url-encoded ("H4sI" is the gzip header).
const PACKED_PREFIX = 'H4sI';
const QUERY_MAX_CHARS = 50_000;
const ITEM_ID_RE = /^[a-f0-9]{16,128}$/i;
const TOKEN_RE = /^[A-Za-z0-9._-]{16,4096}$/;
const LEAGUE_RE = /^[\w .'()-]{1,80}$/;
const CURRENCIES = new Set(['exalted', 'divine', 'chaos']);

class LiveError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

// { league, searchId } for a saved search, { league, query } when the link carries the query itself (it must be registered first).
function parseLink(url) {
  const m = LINK_RE.exec(String(url ?? '').trim());
  if (!m) return null;
  try {
    const league = decodeURIComponent(m[1]).trim();
    if (!league) return null;
    const [, , id, params] = m;
    if (id && id.startsWith(PACKED_PREFIX)) return withQuery(league, unpackQuery(id));
    if (id) return SEARCH_ID_RE.test(id) ? { league, searchId: id } : null;
    const q = new URLSearchParams(params ?? '').get('q');
    return q ? withQuery(league, JSON.parse(q)) : null;
  } catch {
    return null;
  }
}

function unpackQuery(packed) {
  const json = zlib.gunzipSync(Buffer.from(packed, 'base64url'), { maxOutputLength: QUERY_MAX_CHARS }).toString('utf8');
  return JSON.parse(json);
}

// The query inside a search id of the site; null for the short ones.
function queryOf(searchId) {
  try {
    return searchId.startsWith(PACKED_PREFIX) ? withQuery('', unpackQuery(searchId))?.query ?? null : null;
  } catch {
    return null;
  }
}

// The link may hold the full request body or only its "query" part.
function withQuery(league, obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const body = obj.query && typeof obj.query === 'object' ? obj : { query: obj, sort: { price: 'asc' } };
  return JSON.stringify(body).length <= QUERY_MAX_CHARS ? { league, query: body } : null;
}

// Site categories whose last part does not read well alone; the others do ("accessory.ring" is "Ring").
const CATEGORY_NAMES = {
  chest: 'Body Armour', towershield: 'Tower Shield', crestshield: 'Crest Shield', warstaff: 'Quarterstaff',
  onemace: 'One Hand Mace', twomace: 'Two Hand Mace', onesword: 'One Hand Sword', twosword: 'Two Hand Sword', oneaxe: 'One Hand Axe', twoaxe: 'Two Hand Axe',
  life: 'Life Flask', mana: 'Mana Flask', activegem: 'Skill Gem', supportgem: 'Support Gem', metagem: 'Meta Gem',
};

const optionOf = (v) => String((v && typeof v === 'object' ? v.option : v) ?? '').trim();

// What a search without a name looks for, read from its own query: the item, else the kind of item. The price only when it is in one currency.
function describeQuery(body) {
  const q = body?.query ?? body;
  const kind = optionOf(q?.filters?.type_filters?.filters?.category).split('.').pop() ?? '';
  const name = optionOf(q?.name) || optionOf(q?.type) || optionOf(q?.term) || (CATEGORY_NAMES[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1));
  const price = q?.filters?.trade_filters?.filters?.price;
  return { name: name.slice(0, NAME_MAX), maxPrice: validPrice({ amount: price?.max, currency: price?.option }) };
}

function validPrice(p) {
  const amount = Number(p?.amount);
  return amount > 0 && amount < 1e7 && CURRENCIES.has(p?.currency) ? { amount, currency: p.currency } : null;
}

const validTime = (t, fallback) => (Number.isFinite(t) && t > 0 ? t : fallback);

// The saved file is read back with the same rules as a new search; anything else is dropped.
function readSaved(data, now = Date.now()) {
  const list = Array.isArray(data?.searches) ? data.searches : [];
  const out = [];
  for (const e of list) {
    if (out.length >= MAX_SAVED) break;
    if (!e || typeof e !== 'object' || typeof e.league !== 'string' || typeof e.searchId !== 'string') continue;
    if (!LEAGUE_RE.test(e.league) || !SEARCH_ID_RE.test(e.searchId)) continue;
    if (out.some((x) => x.league === e.league && x.searchId === e.searchId)) continue;
    const savedAt = validTime(e.savedAt, now);
    out.push({ league: e.league, searchId: e.searchId, name: typeof e.name === 'string' ? e.name.trim().slice(0, NAME_MAX) : '', maxPrice: e.maxPrice == null ? null : validPrice(e.maxPrice), savedAt, lastUsedAt: validTime(e.lastUsedAt, savedAt) });
  }
  return out;
}

function searchUrl(league, searchId) {
  return `${SITE}/trade/search/poe2/${encodeURIComponent(league)}/${searchId}`;
}

// What a socket message asks for: listing ids to fetch, a signed batch token, or a refused login.
function readMessage(data) {
  let msg;
  try {
    msg = JSON.parse(String(data));
  } catch {
    return null;
  }
  if (!msg || typeof msg !== 'object') return null;
  if (msg.auth === false) return { kind: 'login' };
  if (Array.isArray(msg.new)) {
    const ids = msg.new.filter((x) => typeof x === 'string' && ITEM_ID_RE.test(x));
    return ids.length ? { kind: 'ids', ids } : null;
  }
  if (typeof msg.result === 'string' && TOKEN_RE.test(msg.result)) return { kind: 'token', token: msg.result };
  return null;
}

// The same listing with another price is news.
const priceText = (r) => `${r.listing?.price?.amount ?? ''} ${r.listing?.price?.currency ?? ''}`;

class LiveSearches {
  // fetchNew(search, { ids } | { token }) returns the site's listings; openSocket(url) returns a WebSocket.
  // onSave(entries) gets the list to keep on disk whenever it changes.
  constructor({ openSocket, fetchNew, canSign, onChange = () => {}, onFound = () => {}, onWarn = () => {}, onStop = () => {}, onSave = () => {}, log = () => {}, now = Date.now, timers = { set: setTimeout, clear: clearTimeout }, jitter = () => Math.random() }) {
    Object.assign(this, { openSocket, fetchNew, canSign, onChange, onFound, onWarn, onStop, onSave, log, now, timers, jitter });
    this.searches = new Map();
    this.seq = 0;
    this.closed = false;
    // Shared by all: refused connections in a row, until when nobody reconnects, and whose turn it is.
    this.refusals = 0;
    this.holdUntil = 0;
    this.turn = null;
    this.turnEnds = 0;
    // The site's limit is one for every search.
    this.heldUntil = 0;
    this.asked = 0;
    this.heldAsk = 0;
  }

  list() {
    return [...this.searches.values()].map((s) => ({
      id: s.id,
      name: s.name,
      league: s.league,
      searchId: s.searchId,
      url: searchUrl(s.league, s.searchId),
      status: s.status,
      reason: s.reason,
      expiresAt: s.expiresAt,
      heldUntil: s.status !== 'paused' && this.heldUntil > this.now() ? this.heldUntil : 0,
      found: s.found,
      maxPrice: s.maxPrice ?? s.linkPrice,
    }));
  }

  get(id) {
    return this.searches.get(id) ?? null;
  }

  running() {
    return [...this.searches.values()].filter((s) => s.status !== 'paused').length;
  }

  // Throws before the site is asked for a new search id that could not be used.
  checkRoom() {
    if (this.searches.size >= MAX_SAVED) throw new LiveError('saved-full');
    if (this.running() >= MAX_SEARCHES) throw new LiveError('full');
  }

  find(league, searchId) {
    return [...this.searches.values()].find((s) => s.searchId === searchId && s.league === league) ?? null;
  }

  // maxPrice: { amount, currency } when the search came from the price check (shown only, the site filters by it).
  async add({ league, searchId, name = '', maxPrice = null }) {
    if (this.closed) throw new LiveError('closed');
    if (!league || !SEARCH_ID_RE.test(String(searchId))) throw new LiveError('invalid');
    const same = this.find(String(league), String(searchId));
    if (same && same.status !== 'paused') throw new LiveError('duplicate');
    // Already saved but off: adding it again turns it on.
    if (same) {
      if (String(name).trim()) same.name = String(name).trim().slice(0, NAME_MAX);
      await this.renew(same.id);
      return same.id;
    }
    this.checkRoom();
    const s = this.entry({ league, searchId, name, maxPrice, savedAt: this.now(), lastUsedAt: this.now() });
    s.status = 'connecting';
    this.save();
    await this.start(s);
    return s.id;
  }

  // Searches read from disk come back off: nothing connects without a click.
  restore(entries) {
    if (this.closed) return;
    for (const e of entries) {
      if (this.searches.size >= MAX_SAVED || this.find(e.league, e.searchId)) continue;
      this.entry(e);
    }
    this.changed();
  }

  entry({ league, searchId, name = '', maxPrice = null, savedAt, lastUsedAt }) {
    const id = `s${++this.seq}`;
    const body = queryOf(String(searchId));
    const own = body && describeQuery(body);
    const title = String(name).trim().slice(0, NAME_MAX) || own?.name || '';
    const s = { id, league: String(league), searchId: String(searchId), name: title, maxPrice, linkPrice: own?.maxPrice ?? null, savedAt, lastUsedAt, status: 'paused', reason: 'saved', expiresAt: 0, found: 0, socket: null, retryTimer: null, endTimer: null, warnTimer: null, retries: 0, refused: 0, dueAt: 0, triedAt: 0, openedAt: 0, seen: new Map(), inflight: new Set(), fails: 0, failedAt: 0, gen: 0, stop: new AbortController() };
    this.searches.set(id, s);
    return s;
  }

  async renew(id) {
    if (this.closed) throw new LiveError('closed');
    const s = this.searches.get(id);
    if (!s) throw new LiveError('missing');
    if (s.status !== 'paused') {
      // A running search only gets its full hour back.
      this.arm(s);
      return this.changed();
    }
    if (this.running() >= MAX_SEARCHES) throw new LiveError('full');
    s.retries = 0;
    s.fails = 0;
    s.lastUsedAt = this.now();
    this.save();
    await this.start(s);
  }

  // Turned off by the player: it stays on the list.
  stop(id) {
    const s = this.searches.get(id);
    if (!s) throw new LiveError('missing');
    if (s.status !== 'paused') this.pause(s, 'saved');
  }

  // Turns on the stopped ones, last used first (then last added), until MAX_SEARCHES run; returns how many started.
  async startAll(skip = () => false) {
    if (this.closed) return 0;
    const off = [...this.searches.values()]
      .filter((s) => s.status === 'paused' && !skip(s))
      .reverse()
      .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
      .slice(0, Math.max(0, MAX_SEARCHES - this.running()));
    if (!off.length) return 0;
    for (const s of off) {
      s.retries = 0;
      s.fails = 0;
      s.lastUsedAt = this.now();
    }
    this.save();
    await Promise.all(off.map((s) => this.start(s)));
    return off.length;
  }

  remove(id) {
    const s = this.searches.get(id);
    if (!s) return;
    this.halt(s);
    this.searches.delete(id);
    this.save();
    this.changed();
  }

  // After stopAll the list is empty on purpose: writing it would wipe the saved file.
  save() {
    if (this.closed) return;
    this.onSave([...this.searches.values()].map((s) => ({ league: s.league, searchId: s.searchId, name: s.name, maxPrice: s.maxPrice, savedAt: s.savedAt, lastUsedAt: s.lastUsedAt })));
  }

  // The game closed: every running search stops until the player renews it.
  pauseAll(reason) {
    let any = false;
    for (const s of this.searches.values()) {
      if (s.status === 'paused') continue;
      this.pause(s, reason, false);
      any = true;
    }
    if (any) this.changed();
  }

  stopAll() {
    this.closed = true;
    for (const s of this.searches.values()) this.halt(s);
    this.searches.clear();
  }

  async start(s) {
    if (this.closed) return;
    this.halt(s);
    if (![...this.searches.values()].some((x) => x.status === 'retrying')) this.refusals = 0;
    s.status = 'connecting';
    s.reason = '';
    s.refused = 0;
    const gen = s.gen;
    const signed = await this.signedIn();
    // Paused, removed or started again while waiting.
    if (!this.searches.has(s.id) || s.gen !== gen) return;
    if (signed === null) return this.pause(s, 'failed');
    if (!signed) return this.pause(s, 'login');
    this.arm(s);
    await this.connect(s);
  }

  arm(s) {
    for (const t of ['endTimer', 'warnTimer']) if (s[t]) this.timers.clear(s[t]);
    s.expiresAt = this.now() + RUN_MS;
    s.warnTimer = this.timers.set(() => {
      s.warnTimer = null;
      this.onWarn(s.id);
    }, RUN_MS - WARN_MS);
    s.endTimer = this.timers.set(() => {
      s.endTimer = null;
      this.pause(s, 'time');
    }, RUN_MS);
  }

  async connect(s) {
    if (!this.searches.has(s.id) || s.status === 'paused') return;
    s.status = 'connecting';
    this.changed();
    const gen = s.gen;
    let socket;
    try {
      socket = await this.openSocket(LIVE_URL + encodeURIComponent(s.league) + '/' + s.searchId);
    } catch (err) {
      if (s.gen !== gen) return;
      this.log('busca ao vivo: conexão não abriu', { msg: String(err?.message || err) });
      if (err?.code === 'limited') return this.limited(s, err.waitMs);
      return this.refused(s);
    }
    // Removed or paused while the socket was opening.
    if (!this.searches.has(s.id) || s.gen !== gen || s.status !== 'connecting') return closeQuietly(socket);
    s.socket = socket;
    s.openTimer = this.timers.set(() => {
      s.openTimer = null;
      s.socket = null;
      this.log('busca ao vivo: conexão sem resposta', { id: s.id });
      closeQuietly(socket);
      this.refused(s);
    }, OPEN_MS);
    socket.onopen = () => {
      if (s.socket !== socket) return;
      this.opened(s);
      s.status = 'live';
      s.refused = 0;
      s.openedAt = this.now();
      this.refusals = 0;
      this.holdUntil = 0;
      if (this.turn === s) this.turn = null;
      this.log('busca ao vivo: conectada', { id: s.id });
      this.changed();
    };
    socket.onmessage = (ev) => void this.message(s, socket, ev?.data);
    socket.onerror = () => {};
    socket.onclose = (ev) => {
      if (s.socket !== socket) return;
      s.socket = null;
      this.opened(s);
      this.log('busca ao vivo: conexão fechou', { id: s.id, code: ev?.code });
      const opened = s.openedAt;
      if (opened && this.now() - opened >= STABLE_MS) s.retries = 0;
      s.openedAt = 0;
      if (ev?.code === CLOSE_LIMITED) return this.giveUp(s, 'limit');
      if (!opened) return this.refused(s);
      this.retry(s, ev?.code === CLOSE_RESTART ? RESTART_MS : 0);
    };
  }

  // It answered, for better or worse.
  opened(s) {
    if (s.openTimer) this.timers.clear(s.openTimer);
    s.openTimer = null;
  }

  // The site's limit holds the connection: that is not a failed try. A long wait is checked now and then: every try goes to the log.
  limited(s, waitMs) {
    if (this.turn === s) this.turn = null;
    if (waitMs >= HELD_MS) this.hold(waitMs);
    this.wait(s, this.retryWait(s.retries, Math.min(waitMs || 0, WAITING_MS)));
  }

  retry(s, atLeast = 0) {
    if (!this.searches.has(s.id) || s.status === 'paused') return;
    if (s.retries >= MAX_RETRIES) return this.stopped(s, 'failed');
    const wait = this.retryWait(s.retries, atLeast);
    s.retries++;
    this.wait(s, wait);
  }

  // The connection never opened (a site that limits the account looks the same as no network here).
  // What refuses one mostly refuses them all, so the searches share the tries.
  refused(s) {
    if (!this.searches.has(s.id) || s.status === 'paused') return;
    if (++s.refused > MAX_RETRIES) return this.stopped(s, 'failed');
    // Refused together, they count once.
    if (this.turn === s || this.now() >= this.holdUntil) {
      if (this.turn === s) this.turn = null;
      if (++this.refusals > MAX_RETRIES) return this.giveUp(s, 'failed', (x) => x.refused > 0 || x.dueAt <= this.now());
      this.holdUntil = this.now() + this.retryWait(this.refusals - 1);
    }
    this.wait(s, this.holdUntil - this.now());
  }

  // Those waiting to reconnect stop too: all of them, or the ones in `which` (not one that dropped just now). A silent site keeps them connecting: those stop as well. The connected ones stay.
  giveUp(s, reason, which = () => true) {
    for (const x of [...this.searches.values()]) if (x === s || (x.status === 'retrying' && which(x)) || (x.status === 'connecting' && x.refused)) this.stopped(x, reason);
    // Whoever is left has one try, after the same wait.
    const left = [...this.searches.values()].some((x) => x.status === 'retrying');
    this.refusals = left ? MAX_RETRIES : 0;
    this.holdUntil = left ? this.now() + this.retryWait(MAX_RETRIES) : 0;
  }

  // Up to 20% more, so several searches do not reconnect at the same moment.
  retryWait(n, atLeast = 0) {
    return Math.round(Math.max(atLeast, RETRY_MS[Math.min(n, RETRY_MS.length - 1)]) * (1 + 0.2 * this.jitter()));
  }

  wait(s, ms, dueAt = this.now() + ms) {
    s.dueAt = dueAt;
    if (s.status !== 'retrying') {
      s.status = 'retrying';
      this.changed();
    }
    s.retryTimer = this.timers.set(() => {
      s.retryTimer = null;
      void this.reconnect(s);
    }, ms);
  }

  async reconnect(s) {
    const now = this.now();
    const wait = Math.max(this.holdUntil, this.turn ? this.turnEnds : 0) - now;
    if (wait > 0) return this.wait(s, Math.min(wait, QUEUE_MS), s.dueAt);
    // The one that waits longest since its last try goes first: a search the site always refuses must not hold the others back.
    const first = [...this.searches.values()].some((x) => x.status === 'retrying' && x.dueAt <= now && x.triedAt < s.triedAt);
    if (first) return this.wait(s, QUEUE_MS, s.dueAt);
    s.triedAt = now;
    this.turn = s;
    this.turnEnds = this.now() + TURN_MS;
    const gen = s.gen;
    const signed = await this.signedIn();
    if (!this.searches.has(s.id) || s.gen !== gen) return;
    if (signed === null) return this.stopped(s, 'failed');
    if (!signed) return this.stopped(s, 'login');
    await this.connect(s);
  }

  // null when the check itself failed: the search pauses instead of waiting forever.
  async signedIn() {
    try {
      return !!(await this.canSign());
    } catch (err) {
      this.log('busca ao vivo: login não conferido', { msg: String(err?.message || err) });
      return null;
    }
  }

  async message(s, socket, data) {
    if (s.socket !== socket) return;
    const msg = readMessage(data);
    if (!msg) return;
    if (msg.kind === 'login') return this.stopped(s, 'login');
    if (msg.kind === 'token') return this.fetchBatch(s, null, msg.token);
    // The site fetches at most 10 per request: a bigger push goes in batches instead of losing the rest.
    const ids = msg.ids.filter((x) => !s.seen.has(x) && !s.inflight.has(x)).slice(0, MAX_PUSH_IDS);
    for (const x of ids) s.inflight.add(x);
    try {
      for (let i = 0; i < ids.length; i += FETCH_BATCH) {
        if (!this.searches.has(s.id) || s.status === 'paused') return;
        await this.fetchBatch(s, ids.slice(i, i + FETCH_BATCH), null);
      }
    } finally {
      // Whatever stops the loop, no id stays marked as in flight (it could never be fetched again).
      for (const x of ids) s.inflight.delete(x);
    }
  }

  async fetchBatch(s, ids, token) {
    const arrived = this.now();
    const ask = ++this.asked;
    let listings;
    try {
      listings = await this.fetchNew(s, { ...(ids ? { ids } : { token }), signal: s.stop.signal });
      s.fails = 0;
      // A batch asked for before the site said to wait does not end that wait.
      if (ask > this.heldAsk) this.heldUntil = 0;
    } catch (err) {
      // The batch is lost (its token dies in seconds); the next push brings the new ones.
      this.log('busca ao vivo: anúncios não vieram', { msg: err?.message, status: err?.status });
      this.fetchFailed(s, err);
      return;
    } finally {
      if (ids) for (const x of ids) s.inflight.delete(x);
    }
    if (!this.searches.has(s.id) || s.status === 'paused') return;
    const fresh = (Array.isArray(listings) ? listings : []).filter((r) => r && !r.gone && typeof r.id === 'string' && s.seen.get(r.id) !== priceText(r));
    if (!fresh.length) return;
    for (const r of fresh) s.seen.set(r.id, priceText(r));
    if (s.seen.size > SEEN_MAX) s.seen = new Map([...s.seen].slice(-SEEN_MAX / 2));
    s.found += fresh.length;
    this.changed();
    this.onFound(s.id, fresh);
    this.log('busca ao vivo: anúncio mostrado', { itens: fresh.length, ms: this.now() - arrived });
  }

  // Blocked or erroring: the search stops instead of asking again on every push. A 429 only makes every search wait what the site asked.
  fetchFailed(s, err) {
    if (!this.searches.has(s.id) || s.status === 'paused' || err?.code === 'cancelled') return;
    if (err?.authExpired || err?.code === 'login') return this.stopped(s, 'login');
    if (err?.blocked || err?.status === 403) return this.stopped(s, 'failed');
    // Our own wait between requests: nothing reached the site, but these listings are lost, so even a short one is told.
    if (err?.retry && !err?.status) return this.hold(err.retry * 1000);
    const limited = err?.status === 429;
    if (limited && err.retry) this.hold(err.retry * 1000);
    if (this.now() - s.failedAt < SAME_FAIL_MS) return;
    s.failedAt = this.now();
    if (++s.fails >= MAX_FETCH_FAILS) this.stopped(s, limited ? 'limit' : 'failed');
  }

  hold(ms) {
    this.heldAsk = this.asked;
    this.heldUntil = this.now() + ms;
    this.changed();
  }

  // Stopped by the site, not by the player.
  stopped(s, reason) {
    this.pause(s, reason);
    this.onStop(s.id, reason);
  }

  pause(s, reason, notify = true) {
    this.halt(s);
    s.status = 'paused';
    s.reason = reason;
    s.expiresAt = 0;
    this.log('busca ao vivo: pausada', { id: s.id, motivo: reason });
    if (notify) this.changed();
  }

  halt(s) {
    s.gen++;
    if (this.turn === s) this.turn = null;
    // Batches still waiting for room would be downloaded for nobody.
    s.stop.abort();
    s.stop = new AbortController();
    for (const t of ['retryTimer', 'endTimer', 'warnTimer', 'openTimer']) {
      if (s[t]) this.timers.clear(s[t]);
      s[t] = null;
    }
    const socket = s.socket;
    s.socket = null;
    s.openedAt = 0;
    if (socket) closeQuietly(socket);
  }

  changed() {
    this.onChange(this.list());
  }
}

function closeQuietly(socket) {
  try {
    socket.close();
  } catch {
    // already closed
  }
}

module.exports = { searchUrl, LiveSearches, LiveError, parseLink, describeQuery, queryOf, readMessage, readSaved, validPrice, LEAGUE_RE, MAX_SEARCHES, MAX_SAVED, RUN_MS, WARN_MS, RETRY_MS, MAX_RETRIES, MAX_FETCH_FAILS };
