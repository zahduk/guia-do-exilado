'use strict';
// Faction war wiring: the watcher, today's history, the tab (/castelos), the card over the game and the Windows notification.
// Only reads GGG's public castle file: nothing from the game or the player is sent. The trade login is only read locally for the account name.
const { app, ipcMain, net } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const { notify } = require('../app/notify.cjs');
const { JsonStore } = require('../host-files/store.cjs');
const { leagueEnded } = require('../trade/league.cjs');
const mainWindow = require('../windowing/main-window.cjs');
const overlays = require('../windowing/overlays.cjs');
const castlesWindow = require('../windowing/castles-window.cjs');
const { CastlesWatcher, NotifyOnce, countFactions, pickNotifications, pickAlerts, isMine, cleanAccount, cleanFollowed, cleanLeague, LEAGUE_RE } = require('./castles.cjs');
const { CastlesHistory } = require('./castles-history.cjs');
const { castleName } = require('./castle-names.cjs');
const { WarReports } = require('./castles-report.cjs');

// The league the API answered for on 17/12/2026; used while the price check follows the suggested league.
const DEFAULT_LEAGUE = 'Conquerors of Wraeclast';

let watcher = null;
let history = null;
let reports = null;
let watching = false;
const notified = new NotifyOnce();

function cfg() {
  return shared.config?.castles || {};
}

function account() {
  return cleanAccount(cfg().account) || cleanAccount(shared.config?.price?.accountName);
}

function currentLeague() {
  const chosen = String(shared.config?.price?.league || '').trim();
  const price = leagueEnded(chosen, shared.trade?.leagueList?.value) ? '' : chosen;
  return String(cfg().league || '').trim() || price || DEFAULT_LEAGUE;
}

// The tab stays open in a window hidden in the tray, and its page cannot tell (see backgroundThrottling in main-window.cjs).
function tabOnScreen() {
  const win = shared.mainWin;
  return watching && !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized();
}

// Checks run only while something needs them: the tab, the card or a notification (about the player's account or a friend's).
function wants() {
  const c = cfg();
  if (tabOnScreen() || c.card === true) return true;
  return (!!account() && (c.notifyAttack !== false || c.notifyLost !== false)) || (c.notifyLost !== false && cleanFollowed(c.follow).length > 0);
}

function errorText(code) {
  switch (code) {
    case 'timeout':
    case 'network':
      return tr('Sem conexão com o site da GGG. O app tenta de novo em alguns minutos.', 'No connection to the GGG site. The app tries again in a few minutes.');
    case 'shape':
    case 'size':
      return tr('Os dados da guerra vieram num formato diferente. Mostrando a última leitura que deu certo.', 'The war data came in a different format. Showing the last reading that worked.');
    case 'league':
      return tr('Nome de liga inválido.', 'Invalid league name.');
    default:
      return tr('O site da GGG não respondeu agora. O app tenta de novo em alguns minutos.', 'The GGG site did not answer right now. The app tries again in a few minutes.');
  }
}

const named = (league, list) => list.map((c) => ({ ...c, name: castleName(league, c.index) }));

function state() {
  const v = watcher.view();
  const h = history.view(v.league);
  const s = { status: v.status, league: v.league, leagues: v.leagues, updatedAt: v.updatedAt, fetchedAt: v.fetchedAt, nextAt: v.nextAt, readyAt: v.readyAt, castles: named(v.league, v.castles), destroyed: named(v.league, v.destroyed), events: h.events, dayStart: h.dayStart, account: account(), known: history.has(v.league || cleanLeague(currentLeague())) };
  return v.status === 'error' ? { ...s, error: errorText(v.error) } : s;
}

function cardState() {
  const v = watcher.view();
  const me = account();
  const mine = me ? v.castles.filter((c) => isMine(c.account, me)).map((c) => ({ index: c.index, name: castleName(v.league, c.index), faction: c.faction, underAttack: c.underAttack, safe: !c.flags.length })) : [];
  return { status: v.status, counts: countFactions(v.castles), account: me, mine };
}

function push() {
  if (!watcher) return;
  overlays.send(shared.mainWin, 'castles:state', state());
  castlesWindow.updateCastlesCard(cardState());
}

function onUpdate({ league, castles, events, near = [], friends = [] }) {
  history.record(league, events, castles);
  if (league !== watcher.league) return;
  const list = pickNotifications(events, castles, cfg(), notified);
  if (events.some((e) => e.mine && e.kind !== 'captured')) castlesWindow.resetCastlesDismissed();
  for (const ev of list) notifyEvent(ev);
  for (const a of pickAlerts(near, 'near', cfg(), notified)) notifyNear(a);
  for (const a of pickAlerts(friends, 'friend', cfg(), notified)) notifyFriend(a);
}

const label = (index) => castleName(watcher.league, index) || tr(`Castelo ${index}`, `Castle ${index}`);
// Opens a sentence: only the generic name takes an article in Portuguese.
const theCastle = (index) => castleName(watcher.league, index) || tr(`O Castelo ${index}`, `Castle ${index}`);
const show = (title, body) => notify({ title, body }, openTab);

function notifyNear(a) {
  show(tr('A guerra chegou perto', 'The war is getting close'), tr(`${theCastle(a.index)}, vizinho do seu, agora é dos ${a.faction}.`, `${theCastle(a.index)}, next to yours, now belongs to the ${a.faction}.`));
}

function notifyFriend(a) {
  if (!a.faction) return show(tr(`${a.account} perdeu um castelo`, `${a.account} lost a castle`), tr(`${theCastle(a.index)} foi destruído.`, `${theCastle(a.index)} was destroyed.`));
  show(tr(`${a.account} perdeu um castelo`, `${a.account} lost a castle`), tr(`${theCastle(a.index)} agora é dos ${a.faction}.`, `${theCastle(a.index)} now belongs to the ${a.faction}.`));
}

function notifyEvent(ev) {
  if (ev.kind === 'lost') show(tr('Você perdeu um castelo', 'You lost a castle'), tr(`${theCastle(ev.index)} agora é dos ${ev.faction}.`, `${theCastle(ev.index)} now belongs to the ${ev.faction}.`));
  else if (ev.kind === 'destroyed') show(tr('Seu castelo foi destruído', 'Your castle was destroyed'), tr(`${theCastle(ev.index)} saiu da guerra.`, `${theCastle(ev.index)} is out of the war.`));
  else show(tr('Seu castelo está sob ataque', 'Your castle is under attack'), `${label(ev.index)} (${ev.faction}).`);
}

function openTab() {
  mainWindow.showMain();
  const wc = shared.mainWin && !shared.mainWin.isDestroyed() ? shared.mainWin.webContents : null;
  if (!wc) return;
  const go = () => void wc.executeJavaScript("location.hash = '#/castelos'").catch((err) => dlog('castelos: abrir a aba falhou', { msg: String(err?.message || err).slice(0, 120) }));
  // A notification clicked right after start-up: wait for the page, or the hash is lost.
  if (wc.isLoading()) wc.once('did-finish-load', go);
  else go();
}

async function candidateLeagues() {
  try {
    const r = await shared.trade?.leagues();
    return (r?.list || []).map((l) => String(l?.id || ''));
  } catch (err) {
    dlog('castelos: ligas do trade não vieram', { msg: String(err?.message || err).slice(0, 120) });
    return [];
  }
}

// Same path as the price window: saved by the main process and sent to every window.
function saveLeague(league) {
  shared.config = shared.config || {};
  shared.config.castles = { ...cfg(), league };
  shared.configStore?.write(shared.config);
  overlays.broadcastConfig();
}

// A reload or crash never sends watch(false): stop the tab-driven checks when the page goes away.
const watchedPages = new WeakSet();
function resetWatchOnReload(wc) {
  if (!wc || watchedPages.has(wc)) return;
  watchedPages.add(wc);
  const reset = () => {
    if (!watching) return;
    watching = false;
    watcher?.update();
  };
  wc.on('render-process-gone', reset);
  wc.on('destroyed', reset);
  wc.on('did-start-navigation', (details, _url, isInPlace, isMainFrame) => {
    const mainFrame = details?.isMainFrame ?? isMainFrame;
    const samePage = details?.isSameDocument ?? isInPlace;
    if (mainFrame && !samePage) reset();
  });
}

function registerCastlesIpc() {
  history = new CastlesHistory({ store: new JsonStore(app.getPath('userData'), 'castles-history', (p) => dlog('castelos: problema no histórico', p)), log: dlog });
  watcher = new CastlesWatcher({
    fetch: (url, opts) => net.fetch(url, opts),
    timers: { set: (fn, ms) => setTimeout(fn, ms), clear: (t) => clearTimeout(t) },
    log: dlog,
    getLeague: currentLeague,
    getAccount: account,
    getFollowed: () => cfg().follow,
    wants,
    onUpdate,
    onChange: push,
  });
  reports = new WarReports({ fetch: (url, opts) => net.fetch(url, opts), log: dlog });
  ipcMain.handle('castles:state', () => state());
  ipcMain.handle('castles:war', (_e, league, force) => reports.get(league, force === true));
  ipcMain.handle('castles:refresh', async () => {
    await watcher.refresh();
    return state();
  });
  ipcMain.handle('castles:set-league', (_e, league) => {
    const name = String(league ?? '').trim();
    if (name && !LEAGUE_RE.test(name)) throw new Error(tr('Nome de liga inválido.', 'Invalid league name.'));
    saveLeague(name);
    watcher.update();
    push();
    return state();
  });
  ipcMain.on('castles:watch', (e, on) => {
    watching = on === true;
    resetWatchOnReload(e.sender);
    watcher.update();
    if (!watching) return;
    void candidateLeagues().then((list) => watcher.checkLeagues(list));
  });
  ipcMain.on('castles:open-tab', () => openTab());
  castlesWindow.registerCastlesWindowIpc();
}

function startCastles() {
  // The chosen league may have ended: with the price check off, nobody else asks for the list.
  if (watcher && String(shared.config?.price?.league || '').trim()) void candidateLeagues();
  watcher?.start();
  for (const ev of ['show', 'hide', 'minimize', 'restore']) shared.mainWin?.on(ev, () => watcher?.update());
}

function stopCastles() {
  watcher?.stop();
}

// From config:set: the league, the account, the card or a notification switch may have changed.
function castlesConfigChanged(prev) {
  if (!watcher) return;
  const before = prev?.castles || {};
  const now = cfg();
  if (before.card !== true && now.card === true) castlesWindow.resetCastlesDismissed();
  const keys = ['account', 'league', 'card', 'notifyAttack', 'notifyLost'];
  const price = (c) => `${c?.price?.league ?? ''}|${c?.price?.accountName ?? ''}`;
  const friends = (c) => cleanFollowed(c.follow).join('|');
  if (keys.every((k) => before[k] === now[k]) && friends(before) === friends(now) && price(prev) === price(shared.config)) return;
  watcher.update();
  push();
}

Object.assign(exports, { registerCastlesIpc, startCastles, stopCastles, castlesConfigChanged });
