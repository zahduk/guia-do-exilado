'use strict';
// Net worth tab (/patrimonio): reads the player's public stash tabs ONLY on the Update click (session-stash-ipc.cjs has its own, automatic readings).
// Only the account name goes to the trade site; prices come from poe.ninja and are saved with the items.
const fs = require('node:fs');
const { app, ipcMain } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const { JsonStore } = require('../host-files/store.cjs');
const storeProblem = require('../host-files/store-problem.cjs');
const overlays = require('../windowing/overlays.cjs');
const { waitText } = require('../trade/rate-gate.cjs');
const { readStash, buildPriceIndex, aggregate, fillPrices, PatrimonyError } = require('./patrimony.cjs');
const { cleanSaved, nextSaved, withTabs, readyAt, MAX_FILE_BYTES, MAX_TABS } = require('./patrimony-store.cjs');
const { CURRENCY_PAGES, UNIQUE_PAGES, account, chosenLeague, currentLeague, loadPrices, siteItems, stopReason, takeTurn, endTurn } = require('./stash-source.cjs');

const PRICE_PAGES = [...CURRENCY_PAGES, ...UNIQUE_PAGES];

let store = null;
let saved = null;
let reading = null;
let readingFor = '';
let ended = Promise.resolve();
let progress = null;

function loadSaved() {
  try {
    if (fs.statSync(store.file).size > MAX_FILE_BYTES) {
      dlog('patrimônio: arquivo grande demais, ignorado');
      return null;
    }
  } catch {
    return null; // first time
  }
  return cleanSaved(store.read());
}

// Another account's reading is never shown as this one's: the screen asks for an Update instead.
function current() {
  return saved?.account && saved.account === account() ? saved : null;
}

const readingMine = () => !!reading && readingFor === account();
// The account changed in the middle: the old one's reading stops and never shows as the new one's.
function stopOther() {
  if (reading && !readingMine()) reading.abort();
}

function state() {
  const mine = current();
  const busy = readingMine();
  return { account: account(), league: chosenLeague(shared.trade?.leagueList?.value) || mine?.league || '', reading: busy, progress: busy ? progress : null, saved: mine && { ...mine, others: undefined }, noTabs: !!saved?.noTabs && saved.noTabs === account(), readyAt: readyAt(saved?.lockAt || 0) };
}

function sendProgress(p) {
  if (!readingMine()) return stopOther();
  progress = p;
  overlays.send(shared.mainWin, 'patrimony:progress', p);
}

function errorResult(err) {
  const code = err instanceof PatrimonyError ? err.code : err?.code === 'cancelled' ? 'cancelled' : err?.retry ? 'wait' : err?.authExpired ? 'login' : typeof err?.code === 'string' && /^(login|blocked)$/.test(err.code) ? err.code : 'error';
  const error =
    code === 'account'
      ? tr('Escreva o nome da sua conta (Nome#1234).', 'Type your account name (Name#1234).')
      : code === 'cancelled'
        ? tr('Leitura cancelada.', 'Reading cancelled.')
        : code === 'wait'
          ? tr(`Limite do site de trade: espere ${waitText(err.retry)}.`, `Trade site limit: wait ${waitText(err.retry)}.`)
          : code === 'prices'
            ? tr('Preços indisponíveis agora; tente de novo.', 'Prices are unavailable right now; try again.')
            : code === 'login' && err?.authExpired
              ? tr('Seu login do trade venceu. Entre de novo em Configurações → Preço.', 'Your trade login expired. Sign in again in Settings → Price check.')
              : code === 'cooldown'
                ? tr(`Dá para atualizar de novo em ${Math.ceil(err.retry / 60)} min.`, `You can update again in ${Math.ceil(err.retry / 60)} min.`)
                : String(err?.message || err).slice(0, 300);
  return { ok: false, code, error, ...(code === 'wait' || code === 'cooldown' ? { retry: Number(err.retry) || 0 } : {}), data: state() };
}

// The site's exchange allows 10 requests in 90 s.
const EXCHANGE_WINDOW_MS = 95_000;

// `now`: the setup card just ended: no 30 min lock, and the reading waits for the requests its check used up.
async function refresh(sender, { now = false } = {}) {
  if (reading && !readingMine()) {
    stopOther();
    await ended;
  }
  if (reading) return { ok: false, code: 'busy', error: tr('Já está lendo suas abas.', 'Already reading your tabs.'), data: state() };
  const wait = readyAt(saved?.lockAt || 0) - Date.now();
  if (wait > 0 && !now) return errorResult(new PatrimonyError('cooldown', '', { retry: Math.ceil(wait / 1000) }));
  const acc = account();
  if (!acc) return errorResult(new PatrimonyError('account'));
  const controller = new AbortController();
  let end;
  reading = controller;
  readingFor = acc;
  ended = new Promise((resolve) => (end = resolve));
  takeTurn(controller, { first: true });
  shared.trade.forgetFailures(); // the app repeats a failed answer for 3 minutes; a click asks the site again
  cancelOnReload(sender);
  let failure = null;
  try {
    sendProgress({ stage: 'prices', cat: '', step: 0, steps: 0, items: 0, itemsTotal: 0, etaS: 0 });
    const league = await currentLeague();
    const prices = await loadPrices(league, controller.signal, PRICE_PAGES);
    if (controller.signal.aborted) throw new PatrimonyError('cancelled');
    // Without prices the reading would be worth nothing: stop before any trade request.
    if (!prices.ok) throw new PatrimonyError('prices');
    const r = await readStash({ trade: shared.trade, league, account: acc, signal: controller.signal, onProgress: sendProgress, pages: prices.pages, names: await siteItems(), hasTracked: current()?.tracked === true, ...(now ? { trackedWaitMs: EXCHANGE_WINDOW_MS } : {}) });
    const index = buildPriceIndex(prices.pages);
    const last = saved?.league === league ? saved : null;
    const { items, used, lost } = fillPrices([...r.rows, ...aggregate(r.listings, index)], prices.failed, last);
    const partial = r.partial ? stopReason(r.error) : lost ? { code: 'prices', retry: 0 } : null;
    const pricesAt = used ? Math.min(prices.at, last.pricesAt) : prices.at;
    saved = nextSaved(saved, { league, account: acc, at: Date.now(), pricesAt, exPerDiv: index.exPerDiv, unread: r.unread, capped: r.capped, tracked: r.rows.length > 0, missed: r.missed, partial, items });
    store.write(saved);
    dlog('patrimônio: leitura', { itens: items.length, configurados: r.rows.length, trocaErro: r.skipped?.status ?? r.skipped?.code ?? r.skipped?.message, pedidos: r.requests, naoLidos: r.unread, comPreco: r.missed, teto: r.capped, parcial: partial?.code, status: r.error?.status });
    return { ok: true, data: state() };
  } catch (err) {
    dlog('patrimônio: leitura parou', { code: err?.code, status: err?.status, retry: err?.retry, msg: String(err?.message || err).slice(0, 120) });
    failure = errorResult(err);
    return failure;
  } finally {
    if (!readingMine()) failure = null;
    reading = null;
    endTurn(controller);
    progress = null;
    overlays.send(shared.mainWin, 'patrimony:progress', { stage: 'done', cat: '', step: 0, steps: 0, items: 0, itemsTotal: 0, etaS: 0, failure });
    end();
  }
}

const RETRY_MS = 1000;
async function whenIdle(signal) {
  while (reading && !signal?.aborted) await new Promise((r) => setTimeout(r, RETRY_MS));
}

// After the setup card. A reading already under way began before the tabs existed.
async function refreshNow() {
  reading?.abort();
  await whenIdle();
  return refresh(null, { now: true });
}

// A reload or a closed window never sends cancel: the reading stops with the page.
const watchedPages = new WeakSet();
function cancelOnReload(wc) {
  if (!wc || watchedPages.has(wc)) return;
  watchedPages.add(wc);
  const stop = () => reading?.abort();
  wc.on('render-process-gone', stop);
  wc.on('destroyed', stop);
  wc.on('did-start-navigation', (details, _url, isInPlace, isMainFrame) => {
    const mainFrame = details?.isMainFrame ?? isMainFrame;
    const samePage = details?.isSameDocument ?? isInPlace;
    if (mainFrame && !samePage) stop();
  });
}

function registerPatrimonyIpc() {
  store = new JsonStore(app.getPath('userData'), 'patrimony', storeProblem.report);
  saved = loadSaved();
  ipcMain.handle('patrimony:state', () => {
    stopOther();
    return state();
  });
  ipcMain.handle('patrimony:refresh', (e) => refresh(e.sender));
  ipcMain.on('patrimony:cancel', () => reading?.abort());
  ipcMain.handle('patrimony:set-tabs', (_e, off) => {
    if (!current()) return state();
    saved = withTabs(saved, Array.isArray(off) ? off.slice(0, MAX_TABS) : []);
    store.write(saved);
    return state();
  });
}

Object.assign(exports, { registerPatrimonyIpc, refreshNow, whenIdle });
