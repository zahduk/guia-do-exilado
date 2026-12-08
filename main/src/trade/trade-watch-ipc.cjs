'use strict';
// Trade watch: up to 5 live searches, recent finds kept in memory only.
// A new batch shows a card over the game (with a sound); the system notification is only for when the game is not in front.
const { ipcMain, Notification } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const overlays = require('../windowing/overlays.cjs');
const mainWindow = require('../windowing/main-window.cjs');
const watchWindow = require('../windowing/watch-window.cjs');
const priceWindow = require('../windowing/price-window.cjs');
const { foregroundInfo } = require('../app/win32.cjs');
const tradeAuth = require('./trade-auth.cjs');
const { TradeWatch } = require('./trade-watch.cjs');

const MAX_FOUND = 30;
// Same gap as the price check whisper: one click, one message.
const ACTION_GAP_MS = 3000;
const CARD_ROWS = 3;
// A listing with no token (online seller, chat whisper) stays on the card this long.
const CARD_NO_TOKEN_MS = 2 * 60 * 1000;
const CARD_TICK_MS = 5000;

let watch = null;
let found = [];
let lastActionAt = 0;
// Listings closed on the card (×) or already acted on; they stay in the tab list.
const dismissed = new Set();
let cardTimer = null;

// Created on first use: shared.trade only exists after the IPC handlers are registered.
function getWatch() {
  if (!watch) watch = new TradeWatch({ trade: shared.trade, auth: tradeAuth, onChange: push, onFound, log: dlog });
  return watch;
}

// The renderer never receives the listing tokens.
function view({ hideoutToken, whisperToken, ...row }) {
  return { ...row, canWhisper: !!whisperToken };
}

function state() {
  return { watches: watch ? watch.list() : [], found: found.map(view) };
}

function cardRows() {
  const now = Date.now();
  return found.filter((r) => !dismissed.has(r.key) && (r.tokenExp ? r.tokenExp > now : now - r.at < CARD_NO_TOKEN_MS));
}

function refreshCard(ding) {
  const rows = cardRows();
  if (!rows.length && cardTimer) {
    clearInterval(cardTimer);
    cardTimer = null;
  } else if (rows.length && !cardTimer) {
    cardTimer = setInterval(() => refreshCard(false), CARD_TICK_MS);
  }
  const tw = shared.config?.tradeWatch || {};
  void watchWindow
    .showWatchCard({ rows: rows.slice(0, CARD_ROWS).map(view), more: Math.max(0, rows.length - CARD_ROWS), ding, sound: tw.sound !== false, volume: Number.isFinite(tw.volume) ? tw.volume : 0.6 })
    .catch((err) => dlog('vigia: card falhou', { msg: err.message }));
}

// The price window shows whether the watch it started still runs; the card lists the watches when opened by its key.
function push() {
  const s = state();
  overlays.send(shared.mainWin, 'watch:state', s);
  overlays.send(shared.priceWin, 'watch:state', s);
  overlays.send(shared.watchWin, 'watch:state', s);
}

function openWatchTab() {
  mainWindow.showMain();
  if (shared.mainWin && !shared.mainWin.isDestroyed()) void shared.mainWin.webContents.executeJavaScript("location.hash = '#/ferramentas?tab=watch'").catch(() => null);
}

function tokenExp(token) {
  try {
    return Number(JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url')).exp) * 1000 || 0;
  } catch {
    return 0;
  }
}

function toRow(w, r, at) {
  const l = r.listing || {};
  const it = r.item || {};
  const hideout = typeof l.hideout_token === 'string' ? l.hideout_token : '';
  const whisperToken = typeof l.whisper_token === 'string' ? l.whisper_token : '';
  return {
    key: String(r.id || ''),
    watchId: w.id,
    watchName: w.name || w.league,
    at,
    name: String(it.name || ''),
    typeLine: String(it.typeLine || it.baseType || ''),
    icon: /^https:\/\/web\.poecdn\.com\//.test(it.icon || '') ? it.icon : '',
    rarity: String(it.rarity || ''),
    ilvl: Number(it.ilvl) || 0,
    price: l.price ? { amount: Number(l.price.amount) || 0, currency: String(l.price.currency || ''), type: String(l.price.type || '') } : null,
    fee: l.fee != null ? Number(l.fee) || 0 : null,
    instant: !!hideout,
    online: !!l.account?.online,
    account: String(l.account?.name || ''),
    whisper: typeof l.whisper === 'string' ? l.whisper : '',
    hideoutToken: hideout,
    whisperToken,
    tokenExp: tokenExp(hideout || whisperToken),
    searchUrl: `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(w.league)}/${w.searchId}`,
    // The site's item object, drawn as a tooltip by the renderer.
    item: r.item && typeof r.item === 'object' ? r.item : null,
  };
}

function onFound(watchId, listings) {
  const w = watch.list().find((x) => x.id === watchId);
  if (!w) return;
  const at = Date.now();
  const rows = listings.map((r) => toRow(w, r, at)).filter((r) => r.key);
  const keys = new Set(rows.map((r) => r.key));
  found = [...rows, ...found.filter((r) => !keys.has(r.key))].slice(0, MAX_FOUND);
  push();
  refreshCard(true);
  if (!foregroundInfo().poeFocused) notify(w, rows);
}

function notify(w, rows) {
  if (!rows.length || !Notification.isSupported()) return;
  const first = rows[0];
  const item = first.name ? `${first.name} ${first.typeLine}` : first.typeLine;
  const price = first.price ? ` · ${first.price.amount} ${first.price.currency}` : '';
  const kind = first.instant ? tr(' (compra imediata)', ' (instant buyout)') : '';
  const title = rows.length > 1 ? tr(`${rows.length} anúncios novos: ${w.name || w.league}`, `${rows.length} new listings: ${w.name || w.league}`) : tr(`Anúncio novo: ${w.name || w.league}`, `New listing: ${w.name || w.league}`);
  const n = new Notification({ title, body: `${item}${price}${kind}` });
  n.on('click', openWatchTab);
  n.show();
}

function registerTradeWatchIpc() {
  const call = (fn) => async (_e, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      dlog('vigia: erro', { msg: err.message, status: err.status });
      return { ok: false, error: String(err.message || err), retry: err.retry || 0 };
    }
  };
  ipcMain.handle('watch:state', call(() => state()));
  // `replaceId`: a pasted-link watch given a new link keeps its place.
  ipcMain.handle('watch:add', call(async (url, name, replaceId) => {
    if (replaceId) await getWatch().replace(String(replaceId), String(url ?? ''), String(name ?? ''), null);
    else await getWatch().add(String(url ?? ''), String(name ?? ''));
    return state();
  }));
  // From the price check: its filters plus the player's maximum price become one new site search, then a watch.
  // `replaceId`: the watch being edited keeps its place; a refused search leaves it as it was.
  ipcMain.handle('watch:add-query', call(async (league, query, name, source, replaceId) => {
    const lg = String(league ?? '');
    if (!lg || !query || typeof query !== 'object') throw new Error(tr('Busca inválida.', 'Invalid search.'));
    const src = checkSource(source);
    const s = await shared.trade.search(lg, query);
    const url = `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(lg)}/${s.id}`;
    if (replaceId) await getWatch().replace(String(replaceId), url, String(name ?? ''), src);
    else await getWatch().add(url, String(name ?? ''), src);
    return state();
  }));
  // poe.ninja's daily price of a unique: the watch's item when it has a fixed name.
  ipcMain.handle('watch:history', call(async (league, name, base) => {
    const lg = String(league ?? '');
    if (!lg || !name) throw new Error(tr('Item sem nome.', 'Item without a name.'));
    return shared.trade.uniqueHistory(lg, String(name), String(base ?? ''));
  }));
  ipcMain.handle('watch:edit', call((id) => {
    const src = getWatch().source(String(id ?? ''));
    if (!src) throw new Error(tr('Só buscas criadas pela checagem de preço podem ser editadas.', 'Only searches made from the price check can be edited.'));
    priceWindow.showPrice(src.text, true, { watchId: String(id), plan: src.plan, listing: src.listing, max: src.max, currency: src.currency });
    return true;
  }));
  // A pasted-link watch is edited in the app's tab.
  ipcMain.handle('watch:open-tab', call(() => {
    openWatchTab();
    return true;
  }));
  ipcMain.handle('watch:remove', call((id) => {
    getWatch().remove(String(id ?? ''));
    return state();
  }));
  ipcMain.handle('watch:renew', call(async (id) => {
    await getWatch().renew(String(id ?? ''));
    return state();
  }));
  ipcMain.handle('watch:clear-found', call(() => {
    found = [];
    dismissed.clear();
    push();
    refreshCard(false);
    return state();
  }));
  // kind 'hideout' = Visit Hideout, 'whisper' = Direct Whisper; the token never leaves the main process.
  ipcMain.handle('watch:act', call(async (key, kind) => {
    const row = found.find((r) => r.key === key);
    const token = row && (kind === 'hideout' ? row.hideoutToken : kind === 'whisper' ? row.whisperToken : '');
    if (!token) throw new Error(tr('Anúncio não encontrado.', 'Listing not found.'));
    if (row.tokenExp && Date.now() > row.tokenExp) throw new Error(tr('O anúncio expirou. Abra a busca no site.', 'The listing expired. Open the search on the site.'));
    if (Date.now() - lastActionAt < ACTION_GAP_MS) throw new Error(tr('Aguarde um instante.', 'Wait a moment.'));
    lastActionAt = Date.now();
    await shared.trade.listingAction(token);
    dismissed.add(key);
    refreshCard(false);
    return true;
  }));
  watchWindow.registerWatchWindowIpc({
    onClose: () => {
      for (const r of cardRows()) dismissed.add(r.key);
      refreshCard(false);
    },
  });
}

const SOURCE_MAX_CHARS = 200_000;

// The renderer's copy of the price check; stored as given and only sent back to the price window.
function checkSource(src) {
  if (src == null) return null;
  const ok =
    typeof src === 'object' &&
    typeof src.text === 'string' &&
    src.plan &&
    typeof src.plan === 'object' &&
    typeof src.listing === 'string' &&
    Number.isFinite(src.max) &&
    src.max > 0 &&
    typeof src.currency === 'string' &&
    (src.preview == null || (typeof src.preview === 'object' && Array.isArray(src.preview.title) && Array.isArray(src.preview.sections))) &&
    JSON.stringify(src).length <= SOURCE_MAX_CHARS;
  if (!ok) throw new Error(tr('Busca inválida.', 'Invalid search.'));
  return { text: src.text, plan: src.plan, listing: src.listing, max: src.max, currency: src.currency, preview: src.preview ?? null };
}

function stopTradeWatch() {
  if (watch) watch.stopAll();
  if (cardTimer) clearInterval(cardTimer);
}

Object.assign(exports, { registerTradeWatchIpc, stopTradeWatch });
