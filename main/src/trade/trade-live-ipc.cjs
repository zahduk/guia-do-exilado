'use strict';
// Live search wiring: the searches, the recent listings (memory only), the card over the game and the Windows notification.
// Listing tokens never leave this process; every action on a listing is one player click.
const { app, ipcMain } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr, getLang } = require('../app/lang.cjs');
const { notify } = require('../app/notify.cjs');
const { foregroundInfo } = require('../app/win32.cjs');
const mainWindow = require('../windowing/main-window.cjs');
const liveWindow = require('../windowing/live-window.cjs');
const tradeAuth = require('./trade-auth.cjs');
const { assertLiveSocketUrl, liveCookieHeader } = require('../app/security.cjs');
const { sendWhisper } = require('./trade-ipc.cjs');
const { JsonStore } = require('../host-files/store.cjs');
const { LIVE_LIMITS } = require('./trade.cjs');
const { pickItem } = require('./request-item.cjs');
const { tokenExp } = require('./hideout-token.cjs');
const { leagueEnded } = require('./league.cjs');
const { LiveSearches, LiveError, parseLink, describeQuery, queryOf, readSaved, validPrice, LEAGUE_RE, WARN_MS, MAX_SEARCHES, MAX_SAVED, RUN_MS } = require('./trade-live.cjs');

const { SITE } = require('./trade-site.cjs');
const MAX_FOUND = 30;
const CARD_ROWS = 4;
// A listing with no hideout token stays on the card this long.
const CARD_ROW_MS = 2 * 60 * 1000;
const CARD_TICK_MS = 5000;
const INVITE_MS = 5 * 60 * 1000;
// The warning timer may fire a little early.
const WARN_SLACK_MS = 5000;
const QUERY_MAX_CHARS = 50_000;
// A click this soon after the card appeared (or a row arrived) may have been meant for the game.
const MISCLICK_MS = 700;
const DISMISSED_MAX = 200;
// Searches that stop together give one notice.
const STOP_NOTICE_MS = 1500;

let live = null;
// The last write of the saved searches failed (the tab shows a short warning).
let saveFailed = false;
// Currency id → name and picture, from the site data the price check already keeps.
let currencies = new Map();
let currencyLoad = null;
let found = [];
const dismissed = new Set();
let tick = null;
// Searches the site stopped: id → when.
const stops = new Map();
// Stops the Windows notice has not told yet.
const untold = new Set();
let stopTimer = null;

// Created on first use: shared.trade exists only after start-up. The saved searches come back turned off.
function getLive() {
  if (live) return live;
  let store = null;
  try {
    store = new JsonStore(app.getPath('userData'), 'live-searches', (p) => dlog('busca ao vivo: problema no arquivo', p));
  } catch (err) {
    // The searches still work, only in memory until the app closes.
    dlog('busca ao vivo: arquivo indisponível', { msg: String(err?.message || err) });
    saveFailed = true;
  }
  live = new LiveSearches({ openSocket, fetchNew, canSign: () => tradeAuth.canSign(), onChange: push, onFound, onWarn, onStop, onSave: (searches) => saveSearches(store, searches), log: dlog });
  live.restore(readSaved(store?.read() ?? null));
  return live;
}

function saveSearches(store, searches) {
  let ok = false;
  try {
    ok = !!store?.write({ version: 1, searches });
  } catch (err) {
    dlog('busca ao vivo: buscas não gravaram', { msg: String(err?.message || err) });
  }
  if (ok === !saveFailed) return;
  saveFailed = !ok;
  // State replies already carry the flag; push covers changes nobody asked for.
  push();
}

// The same cookies and user agent the login window got from the site (Cloudflare ties its pass to them).
async function openSocket(url) {
  // The site asked to wait (429): the socket waits too.
  const waitMs = (shared.trade?.liveBlockedUntil() || 0) - Date.now();
  if (waitMs > 0) throw Object.assign(new Error('rate limited'), { code: 'limited', waitMs });
  // The session only ever goes to the official live search address, with only the cookies it needs.
  const target = assertLiveSocketUrl(url);
  const ses = tradeAuth.authSession();
  const cookies = await ses.cookies.get({ url: SITE });
  return new WebSocket(target, { headers: { Origin: SITE, 'User-Agent': ses.getUserAgent(), Cookie: liveCookieHeader(cookies) } });
}

function fetchNew(search, { ids, token, signal }) {
  if (ids) return shared.trade.fetchListings(ids, search.searchId, { ...LIVE_LIMITS, signal });
  return shared.trade.fetchLiveBatch(token, search.searchId, signal);
}

const inOrder = (v) => (Array.isArray(v) ? v.map(inOrder) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, inOrder(v[k])])) : v);

// The saved search with this same query, price and currency included: found without asking the site.
function savedWatch(league, query) {
  const key = (q) => JSON.stringify(inOrder(q?.query ?? null));
  const wanted = key(query);
  return [...getLive().searches.values()].find((s) => {
    const own = s.league === league && queryOf(s.searchId);
    return own && key(own) === wanted;
  });
}

function loadCurrencies() {
  currencyLoad ??= readCurrencies().finally(() => (currencyLoad = null));
  return currencyLoad;
}

async function readCurrencies() {
  try {
    const data = await shared.trade.data();
    const next = new Map();
    for (const g of data?.static ?? []) {
      for (const e of g.entries ?? []) {
        if (typeof e.id === 'string' && !next.has(e.id)) next.set(e.id, { text: String(e.text || e.id), image: typeof e.image === 'string' && e.image.startsWith('/') ? 'https://web.poecdn.com' + e.image : '' });
      }
    }
    currencies = next;
    // Rows already on screen get their currency pictures.
    if (live && next.size) push();
  } catch (err) {
    dlog('busca ao vivo: moedas não carregaram', { msg: err?.message });
  }
}

// Looked up when shown, so rows that came before the currency data still get it; a failed load is tried again.
function priceOf(p) {
  if (!p || !Number.isFinite(Number(p.amount))) return null;
  if (!currencies.size) void loadCurrencies();
  const id = String(p.currency || '');
  const c = currencies.get(id);
  return { amount: Number(p.amount), currency: id, text: c?.text || id, image: c?.image || '' };
}

const samePrice = (a, b) => a?.amount === b?.amount && a?.currency === b?.currency;

function tipItem(it) {
  const out = pickItem(it);
  if (out.icon && !/^https:\/\/web\.poecdn\.com\//.test(out.icon)) delete out.icon;
  return out;
}

// A listing that just arrived is always new: an invite already over, or almost, means the PC clock is ahead.
function inviteEnd(token, at) {
  const exp = tokenExp(token);
  return exp && exp - at < 60 * 1000 ? at + INVITE_MS : exp;
}

function toRow(search, r, at) {
  const l = r.listing || {};
  const it = r.item || {};
  const travelToken = typeof l.hideout_token === 'string' ? l.hideout_token : '';
  const whisper = typeof l.whisper === 'string' && /^@\S+ \S/.test(l.whisper) && !/[\x00-\x09\x0b\x0c\x0e-\x1f\x7f]/.test(l.whisper) ? l.whisper.split(/\r?\n/)[0].slice(0, 256) : '';
  return {
    key: String(r.id),
    searchId: search.id,
    queryId: search.searchId,
    searchName: search.name || search.league,
    at,
    name: String(it.name || '').slice(0, 80),
    typeLine: String(it.typeLine || it.baseType || '').slice(0, 80),
    rarity: String(it.rarity || ''),
    icon: /^https:\/\/web\.poecdn\.com\//.test(it.icon || '') ? it.icon : '',
    ilvl: Number(it.ilvl) || 0,
    price: l.price && Number.isFinite(Number(l.price.amount)) ? { amount: Number(l.price.amount), currency: String(l.price.currency || '') } : null,
    online: !!l.account?.online,
    travelToken,
    whisper,
    tokenExp: inviteEnd(travelToken, at),
    item: tipItem(it),
  };
}

// The renderer never receives the hideout token.
function view({ travelToken, whisper, queryId, ...row }) {
  return { ...row, price: priceOf(row.price), canTravel: !!travelToken, canWhisper: !!whisper };
}

// A hideout token lasts until its own expiry; without one (or unreadable), the row stays CARD_ROW_MS.
function onCard(r, now) {
  return r.travelToken && r.tokenExp ? r.tokenExp > now : now - r.at < CARD_ROW_MS;
}

function cardRows(now) {
  return found.filter((r) => !dismissed.has(r.key) && onCard(r, now));
}

// Keeps only the keys that still point at something.
function pruneDismissed() {
  if (dismissed.size <= DISMISSED_MAX) return;
  const alive = new Set([...found.map((r) => r.key), ...(live ? live.list().map(warnKey) : [])]);
  for (const k of dismissed) if (!alive.has(k)) dismissed.delete(k);
}

function warnKey(s) {
  return `warn:${s.id}:${s.expiresAt}`;
}

function warnings(now) {
  return (live ? live.list() : [])
    .filter((s) => (s.status === 'paused' ? now - stops.get(s.id) < CARD_ROW_MS : s.expiresAt && s.expiresAt - now <= WARN_MS + WARN_SLACK_MS && !dismissed.has(warnKey(s))))
    .map((s) => ({ id: s.id, name: s.name || s.league, expiresAt: s.expiresAt, reason: s.reason }));
}

// Unknown while the site's league list is not loaded: then no search counts as ended.
function ended(s) {
  return leagueEnded(s.league, shared.trade?.leagueList?.value);
}

// The max price gets the currency's name and picture too.
function searchList() {
  return live ? live.list().map((s) => ({ ...s, ended: ended(s), maxPrice: s.maxPrice ? priceOf(s.maxPrice) : null })) : [];
}

function state() {
  return { searches: searchList(), found: found.map(view), max: MAX_SEARCHES, maxSaved: MAX_SAVED, runMs: RUN_MS, warnMs: WARN_MS, saveFailed };
}

function cardPayload() {
  const now = Date.now();
  const rows = cardRows(now);
  const cfg = shared.config?.live || {};
  return {
    searches: searchList(),
    rows: rows.slice(0, CARD_ROWS).map(view),
    more: Math.max(0, rows.length - CARD_ROWS),
    warnings: warnings(now),
    sound: cfg.sound !== false,
    volume: Number.isFinite(cfg.volume) ? Math.max(0, Math.min(1, cfg.volume)) : 0.6,
  };
}

// While the card has something that expires, it is refreshed so old rows and warnings leave on their own.
function refreshCard(opts) {
  pruneDismissed();
  const payload = cardPayload();
  const busy = payload.rows.length || payload.warnings.length;
  if (busy && !tick) tick = setInterval(() => refreshCard(), CARD_TICK_MS);
  else if (!busy && tick) {
    clearInterval(tick);
    tick = null;
  }
  liveWindow.updateLive(payload, opts);
}

function push() {
  const s = state();
  for (const x of s.searches) {
    if (x.status === 'paused') continue;
    stops.delete(x.id);
    untold.delete(x.id);
  }
  if (shared.mainWin && !shared.mainWin.isDestroyed()) shared.mainWin.webContents.send('live:state', s);
  // The price window only shows the search list: no item boxes.
  if (shared.priceWin && !shared.priceWin.isDestroyed()) shared.priceWin.webContents.send('live:state', { ...s, found: s.found.map(({ item, ...r }) => r) });
  refreshCard();
}

function cardWanted() {
  return shared.config?.live?.card !== false && !!foregroundInfo().poeFocused;
}

function describe(row) {
  const item = [row.name, row.typeLine].filter(Boolean).join(' ');
  const price = priceOf(row.price);
  const amount = price?.amount.toLocaleString(getLang(), { useGrouping: false, maximumFractionDigits: 6 });
  return price ? `${item} · ${amount} ${price.text}` : item;
}

function tell(title, body) {
  notify({ title, body, silent: shared.config?.live?.sound === false }, openTab);
}

function onFound(searchId, listings) {
  const s = getLive().get(searchId);
  if (!s) return;
  const at = Date.now();
  // Two searches can find the same item: the second one says nothing new, unless the trip of the first has expired.
  const rows = listings.map((r) => toRow(s, r, at)).filter((r) => r.key && !found.some((f) => f.key === r.key && samePrice(f.price, r.price) && !(f.tokenExp && f.tokenExp <= at)));
  if (!rows.length) return;
  const keys = new Set(rows.map((r) => r.key));
  for (const k of keys) dismissed.delete(k);
  found = [...rows, ...found.filter((r) => !keys.has(r.key))].slice(0, MAX_FOUND);
  push();
  if (cardWanted() && cardRows(at).length) return refreshCard({ show: true, ding: true });
  const title = rows.length > 1 ? tr(`${rows.length} anúncios novos`, `${rows.length} new listings`) : tr('Anúncio novo', 'New listing');
  tell(`${title} · ${s.name || s.league}`, describe(rows[0]));
}

function stopText(reason) {
  if (reason === 'login') return tr('Entre de novo na sua conta do trade e ligue a busca.', 'Sign in to the trade site again and turn the search on.');
  if (reason === 'limit') return tr('O limite do site de trade acabou. Espere um pouco e ligue de novo.', 'The trade site limit ran out. Wait a little and turn it on again.');
  return tr('O site de trade não respondeu. Ligue de novo na aba Busca ao vivo.', 'The trade site did not answer. Turn it on again in the Live search tab.');
}

function onWarn(searchId) {
  const s = getLive().get(searchId);
  if (!s) return;
  dlog('busca ao vivo: aviso de pausa', { id: s.id });
  if (cardWanted()) return refreshCard({ show: true, ding: false });
  refreshCard();
  const name = s.name || s.league;
  tell(tr('Busca ao vivo pausa em 2 min', 'Live search pauses in 2 min'), tr(`${name}: renove na aba Busca ao vivo.`, `${name}: renew it in the Live search tab.`));
}

// The site stopped a search: without a notice the player would keep waiting for listings.
function onStop(searchId) {
  stops.set(searchId, Date.now());
  untold.add(searchId);
  stopTimer ??= setTimeout(tellStops, STOP_NOTICE_MS);
}

function tellStops() {
  stopTimer = null;
  // Turned on again or deleted meanwhile: nothing to tell.
  const list = getLive().list().filter((s) => untold.has(s.id));
  untold.clear();
  if (!list.length) return;
  // Away from the game, the card keeps the line for when the player comes back.
  refreshCard({ show: shared.config?.live?.card !== false, ding: false });
  const title = list.length > 1 ? tr(`${list.length} buscas ao vivo pararam`, `${list.length} live searches stopped`) : tr(`Busca ao vivo parou · ${list[0].name || list[0].league}`, `Live search stopped · ${list[0].name || list[0].league}`);
  tell(title, stopText(list[0].reason));
}

function openTab() {
  mainWindow.showMain();
  const wc = shared.mainWin && !shared.mainWin.isDestroyed() ? shared.mainWin.webContents : null;
  if (wc) void wc.executeJavaScript("location.hash = '#/ferramentas?tab=live'").catch(() => null);
}

function liveMessage(err) {
  switch (err?.code) {
    case 'full':
      return tr(`Limite de ${MAX_SEARCHES} buscas ligadas. Desligue ou apague uma antes.`, `Limit of ${MAX_SEARCHES} searches on. Turn one off or delete it first.`);
    case 'ended':
      return tr('As buscas desligadas são de uma liga que já acabou.', 'The searches that are off belong to a league that has ended.');
    case 'saved-full':
      return tr(`Limite de ${MAX_SAVED} buscas guardadas. Apague uma para adicionar outra.`, `Limit of ${MAX_SAVED} saved searches. Delete one to add another.`);
    case 'duplicate':
      return tr('Essa busca já está na lista.', 'This search is already on the list.');
    case 'missing':
      return tr('Essa busca não está mais na lista.', 'This search is no longer on the list.');
    case 'invalid':
      return tr('Link de busca do trade inválido.', 'Invalid trade search link.');
    case 'query':
      return tr('Essa busca não pode virar busca ao vivo.', 'This search cannot become a live search.');
    case 'price':
      return tr('Preço máximo inválido.', 'Invalid maximum price.');
    case 'complex':
      return tr('Busca grande demais para o site. Entre na conta do trade ou tire alguns filtros.', 'Search too big for the site. Sign in to the trade site or remove some filters.');
    case 'item':
      return tr('O site de trade não conhece este item. Ele pode ter mudado de nome.', 'The trade site does not know this item. It may have been renamed.');
    case 'refused':
      return tr('O site não aceitou esta busca. Confira o link ou mude os filtros.', 'The site did not accept this search. Check the link or change the filters.');
    case 'login':
      return tr('Entre na sua conta do trade para usar a busca ao vivo.', 'Sign in to the trade site to use live search.');
    case 'game':
      return tr('Abra o jogo para usar a busca ao vivo.', 'Open the game to use live search.');
    default:
      return String(err?.message || err);
  }
}

// From the price check: its search plus the player's maximum price (already inside the query).
function checkQuery(league, query, maxPrice) {
  if (typeof league !== 'string' || !LEAGUE_RE.test(league)) throw new LiveError('query');
  if (!query || typeof query !== 'object' || Array.isArray(query) || JSON.stringify(query).length > QUERY_MAX_CHARS) throw new LiveError('query');
  const price = validPrice(maxPrice);
  if (!price) throw new LiveError('price');
  return price;
}

// The site explains a search it refuses in English only.
function newSearch(league, query) {
  return shared.trade.search(league, query).catch((err) => {
    if (shared.trade._isComplexityError(err)) throw new LiveError('complex');
    if (err.status === 400) throw new LiveError(/^unknown item/i.test(err.message) ? 'item' : 'refused');
    throw err;
  });
}

function rowOf(key) {
  const row = found.find((r) => r.key === String(key ?? ''));
  if (!row) throw new Error(tr('Esse anúncio não está mais na lista.', 'This listing is no longer on the list.'));
  return row;
}

function checkClick(row) {
  const now = Date.now();
  if (now - row.at < MISCLICK_MS || now - liveWindow.liveShownAt() < MISCLICK_MS) throw new Error(tr('O anúncio acabou de aparecer: clique de novo.', 'The listing just showed up: click again.'));
}

// Searches only run with the game open (they pause when it closes).
function needGame() {
  if (shared.gameMissing) throw new LiveError('game');
}

function registerTradeLiveIpc() {
  const call = (fn) => async (_e, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      dlog('busca ao vivo: erro', { msg: err?.message, code: err?.code, status: err?.status });
      return { ok: false, error: liveMessage(err), retry: err?.retry || 0 };
    }
  };
  ipcMain.handle(
    'live:state',
    call(() => {
      getLive();
      return state();
    }),
  );
  ipcMain.handle(
    'live:add-link',
    call(async (url, name) => {
      const parsed = parseLink(url);
      if (!parsed || !LEAGUE_RE.test(parsed.league)) throw new LiveError('invalid');
      needGame();
      if (!(await tradeAuth.canSign())) throw new LiveError('login');
      // A link that carries the query needs a search id from the site before the live socket can open.
      let searchId = parsed.searchId;
      if (parsed.query) {
        getLive().checkRoom();
        searchId = (await newSearch(parsed.league, parsed.query)).id;
      }
      const own = parsed.query ? describeQuery(parsed.query) : null;
      await getLive().add({ league: parsed.league, searchId, name: String(name ?? '').trim() || own?.name || '' });
      return state();
    }),
  );
  ipcMain.handle(
    'live:add-query',
    call(async (league, query, name, maxPrice) => {
      const price = checkQuery(league, query, maxPrice);
      needGame();
      if (!(await tradeAuth.canSign())) throw new LiveError('login');
      const same = savedWatch(league, query);
      if (same) {
        if (same.status !== 'paused') throw new LiveError('duplicate');
        await getLive().renew(same.id);
        return state();
      }
      getLive().checkRoom();
      const s = await newSearch(league, query);
      await getLive().add({ league, searchId: s.id, name: String(name ?? ''), maxPrice: price });
      return state();
    }),
  );
  ipcMain.handle(
    'live:renew',
    call(async (id) => {
      needGame();
      await getLive().renew(String(id ?? ''));
      return state();
    }),
  );
  // Turning on a stopped search: same rules as adding it (game open, signed in, at most MAX_SEARCHES on).
  ipcMain.handle(
    'live:start',
    call(async (id) => {
      needGame();
      if (!(await tradeAuth.canSign())) throw new LiveError('login');
      await getLive().renew(String(id ?? ''));
      return state();
    }),
  );
  ipcMain.handle(
    'live:start-all',
    call(async () => {
      needGame();
      if (!(await tradeAuth.canSign())) throw new LiveError('login');
      if (!(await getLive().startAll(ended))) {
        const off = getLive().list().filter((s) => s.status === 'paused');
        if (off.length) throw new LiveError(off.every(ended) ? 'ended' : 'full');
      }
      return state();
    }),
  );
  ipcMain.handle(
    'live:stop',
    call((id) => {
      getLive().stop(String(id ?? ''));
      return state();
    }),
  );
  ipcMain.handle(
    'live:remove',
    call((id) => {
      getLive().remove(String(id ?? ''));
      return state();
    }),
  );
  ipcMain.handle(
    'live:clear-found',
    call(() => {
      found = [];
      dismissed.clear();
      push();
      return state();
    }),
  );
  // The site's "Travel to Hideout": the existing request, with its one-per-5-s limit.
  ipcMain.handle(
    'live:travel',
    call(async (key) => {
      const row = rowOf(key);
      checkClick(row);
      const r = await shared.trade.travelToHideout(row.travelToken, { id: row.key, queryId: row.queryId, price: row.price }).catch((err) => {
        if (err.code === 'sold') {
          row.travelToken = '';
          push();
        }
        throw err;
      });
      if (r.changed) {
        const { price, whisper, travelToken, tokenExp } = toRow({}, r.changed, row.at);
        Object.assign(row, { price, whisper, travelToken, tokenExp });
        push();
        throw new Error(tr('O vendedor mudou o preço. Confira o valor novo e clique de novo para ir.', 'The seller changed the price. Check the new one and click again to go.'));
      }
      if (r.success) dismissed.add(row.key);
      refreshCard();
      return r;
    }),
  );
  // Sent in the game's chat, like the price check whisper.
  ipcMain.handle(
    'live:whisper',
    call(async (key) => {
      const row = rowOf(key);
      if (!row.whisper) throw new Error(tr('Esse anúncio não tem sussurro.', 'This listing has no whisper.'));
      if (!foregroundInfo().poeFocused) throw new Error(tr('Abra o jogo para sussurrar.', 'Open the game to whisper.'));
      checkClick(row);
      const sent = await sendWhisper(row.whisper);
      if (sent === 'invalid') throw new Error(tr('Este anúncio não tem um sussurro que caiba no chat.', 'This listing has no whisper that fits the chat.'));
      if (sent === 'busy') throw new Error(tr('Aguarde um instante.', 'Wait a moment.'));
      if (sent === 'failed') throw new Error(tr('O jogo saiu da frente antes do sussurro. Clique de novo.', 'The game lost focus before the whisper. Click again.'));
      dismissed.add(row.key);
      refreshCard();
      return true;
    }),
  );
  ipcMain.on('live:dismiss', (_e, key) => {
    const k = String(key ?? '');
    if (found.some((r) => r.key === k) || k.startsWith('warn:')) dismissed.add(k.slice(0, 120));
    refreshCard();
  });
  ipcMain.on('live:open-tab', () => openTab());
  liveWindow.registerLiveWindowIpc({
    // The saved searches are only read on first use.
    payload: () => {
      getLive();
      return cardPayload();
    },
    running: () => !!live?.running(),
    // Closing the card drops what it showed; the listings stay in the tab.
    onClose: () => {
      const now = Date.now();
      for (const r of cardRows(now)) dismissed.add(r.key);
      for (const w of warnings(now)) dismissed.add(warnKey(w));
      stops.clear();
      refreshCard();
    },
  });
  // The game closed: live searches stop until the player renews them.
  shared.onGameGone.push(() => {
    if (live) live.pauseAll('game');
  });
}

function stopTradeLive() {
  if (live) live.stopAll();
  if (tick) clearInterval(tick);
  tick = null;
  clearTimeout(stopTimer);
  stopTimer = null;
}

// Signed out: open sockets would keep the old cookie until they drop.
function pauseLiveForLogout() {
  if (live) live.pauseAll('login');
}

Object.assign(exports, { registerTradeLiveIpc, stopTradeLive, pauseLiveForLogout });
