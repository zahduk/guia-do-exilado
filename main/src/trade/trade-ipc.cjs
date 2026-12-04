'use strict';
/**
 * Price check messages that talk to the trade site, poe.ninja or the seller.
 */
const { ipcMain, shell } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const chat = require('../shortcuts/chat.cjs');

function registerTradeIpc() {
  const priceCall = (fn) => async (_e, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      dlog('preço: erro', { msg: err.message, status: err.status, network: err.network, detail: err.detail });
      return { ok: false, error: String(err.message || err), retry: err.retry || 0 };
    }
  };
  // Whisper to the seller: one chat message per player click, only with PoE2 focused (same rule as /hideout).
  // Only the text the trade site provides is accepted ('@account ...'); never '/' commands.
  let lastWhisperAt = 0;
  ipcMain.on('price:whisper', (_e, text) => {
    const msg = String(text || '').split(/\r?\n/)[0].trim();
    if (!/^@\S+ \S/.test(msg) || msg.length > 256 || Date.now() - lastWhisperAt < 3000) return;
    lastWhisperAt = Date.now();
    chat.sendChatCommand(msg).catch((err) => dlog('whisper: erro', { msg: err.message }));
  });
  ipcMain.handle('price:leagues', priceCall((force) => shared.trade.leagues(force === true)));
  ipcMain.handle('price:data', priceCall(() => shared.trade.data()));
  ipcMain.handle('price:stats-pt', priceCall(() => shared.trade.statsPt()));
  ipcMain.handle('price:search', priceCall((league, query) => shared.trade.search(String(league), query)));
  ipcMain.handle('price:fetch', priceCall((ids, queryId) => shared.trade.fetchListings(ids, String(queryId))));
  ipcMain.handle('price:exchange', priceCall((league, query) => shared.trade.exchange(String(league), query)));
  ipcMain.handle('price:ninja', priceCall((league, type, force) => shared.trade.ninja(String(league), String(type), force === true)));

  ipcMain.handle('trade:auth-status', priceCall(() => shared.trade.initAuth()));
  ipcMain.handle('trade:auth-set', priceCall((token) => shared.trade.saveSession(String(token || ''))));
  ipcMain.handle('trade:auth-clear', priceCall(() => shared.trade.clearSession()));
  ipcMain.handle('trade:auth-characters', priceCall(async () => {
    await shared.trade.initAuth();
    return shared.trade.getCharacters();
  }));
  ipcMain.handle('trade:open-login', () => {
    shell.openExternal('https://www.pathofexile.com/login');
    return true;
  });
}

Object.assign(exports, { registerTradeIpc });
