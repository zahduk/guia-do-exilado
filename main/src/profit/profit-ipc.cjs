'use strict';
// IPC handlers for Profit & Stash tracking (authenticated via trade-auth.cjs session).

const { ipcMain } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const overlays = require('../windowing/overlays.cjs');
const tradeAuth = require('../trade/trade-auth.cjs');
const { readAccountItems } = require('./profit-reader.cjs');
const profitStore = require('./profit-store.cjs');

const ACCOUNT_RE = /^[^#\s]{2,40}#\d{3,6}$/;

let activeRun = null;

function normalizeAccount(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (ACCOUNT_RE.test(s)) return s;
  const converted = s.replace(/-(\d{3,6})$/, '#$1');
  return ACCOUNT_RE.test(converted) ? converted : '';
}

async function resolveLeague() {
  const saved = shared.config?.price?.league;
  if (saved) return saved;
  if (!shared.trade) return 'Standard';
  try {
    const l = await Promise.race([shared.trade.leagues(), new Promise((r) => setTimeout(() => r(null), 4000))]);
    if (l?.suggested) return l.suggested;
  } catch {
    /* fallback */
  }
  return 'Standard';
}

function startRead(account, known, kind) {
  const ctrl = new AbortController();
  const run = { account, kind, ctrl, last: { stage: 'search', searches: 0 }, promise: null };
  run.promise = (async () => {
    try {
      const league = await resolveLeague();
      let waiting = false;
      const res = await readAccountItems(shared.trade, league, account, {
        known,
        signal: ctrl.signal,
        onProgress: (p) => {
          run.last = p;
          if (p.stage === 'wait' && !waiting) dlog('profit: pausa de rate-limit', { seg: Math.ceil((p.wait || 0) / 1000) });
          waiting = p.stage === 'wait';
          overlays.send(shared.mainWin, 'profit:progress', p);
        },
      });
      dlog('profit: leitura concluída', { total: res.total, itens: res.items.length, buscas: res.searches, parcial: res.partial.length });
      return res;
    } catch (err) {
      dlog('profit: leitura parou', { msg: String(err?.message || err) });
      return { error: String(err?.message || err), wait: Number(err?.retry || 0) * 1000 };
    } finally {
      if (activeRun === run) activeRun = null;
    }
  })();
  activeRun = run;
  return run.promise;
}

function registerProfitIpc() {
  ipcMain.handle('profit:read', async (_e, opts) => {
    const auth = await tradeAuth.status(false).catch(() => ({ loggedIn: false, account: '' }));
    if (!auth?.loggedIn) {
      return { error: tr('Entre na sua conta do site de trade para ler o baú.', 'Sign in to your trade site account to read your stash.') };
    }
    const account = normalizeAccount(opts?.account) || normalizeAccount(auth.account) || normalizeAccount(shared.config?.price?.accountName);
    if (!account) {
      return {
        error: tr(
          'Não foi possível identificar sua conta (Nome#1234). Verifique o login do trade.',
          'Could not detect your account (Name#1234). Check your trade sign-in.',
        ),
      };
    }
    if (activeRun && activeRun.account === account) return activeRun.promise;
    if (activeRun) {
      activeRun.ctrl.abort();
      await activeRun.promise.catch(() => {});
    }
    const known = Array.isArray(opts?.known) ? opts.known.filter((x) => typeof x === 'string').slice(0, 20000) : [];
    const kind = String(opts?.kind || '');
    return startRead(account, known, kind);
  });

  ipcMain.on('profit:cancel', () => {
    if (activeRun) activeRun.ctrl.abort();
  });

  ipcMain.handle('profit:status', () => {
    if (!activeRun) return { running: false };
    return { running: true, account: activeRun.account, kind: activeRun.kind, last: activeRun.last };
  });

  ipcMain.handle('profit:league', () => resolveLeague().catch(() => 'Standard'));

  ipcMain.handle('profit:prices', async (_e, force) => {
    try {
      const league = await resolveLeague();
      return await shared.trade.ninjaAll(league, force === true);
    } catch (err) {
      return { error: String(err?.message || err) };
    }
  });

  ipcMain.handle('profit:state-get', () => profitStore.readState());
  ipcMain.handle('profit:state-set', (_e, data) => profitStore.writeState(data));
  ipcMain.handle('profit:session-save', (_e, id, data) => profitStore.saveSession(id, data));
  ipcMain.handle('profit:session-load', (_e, id) => profitStore.loadSession(id));
  ipcMain.handle('profit:session-delete', (_e, id) => profitStore.deleteSession(id));
}

function stopProfit() {
  if (activeRun) activeRun.ctrl.abort();
}

Object.assign(exports, { registerProfitIpc, stopProfit });
