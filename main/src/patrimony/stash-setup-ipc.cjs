'use strict';
// "Set up stashes" of the Stash Tracker: brings the game to the front and shows the card over it (stash-setup-window.cjs).
// The Stash Tracker screen shows the same steps, from the same state.
// The player renames and publishes every tab; the app only copies the name and asks the trade site which tabs are listed.
const { app, clipboard, ipcMain } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { foregroundInfo, gameWindowExists } = require('../app/win32.cjs');
const { bringGame } = require('../anoints/anoints-ipc.cjs');
const { JsonStore } = require('../host-files/store.cjs');
const storeProblem = require('../host-files/store-problem.cjs');
const overlays = require('../windowing/overlays.cjs');
const setupWindow = require('../windowing/stash-setup-window.cjs');
const { listStashes } = require('./patrimony.cjs');
const { ACTIONS, createSetup } = require('./stash-setup.cjs');
const { account, currentLeague, stopReason, takeTurn, endTurn } = require('./stash-source.cjs');
const patrimonyIpc = require('./patrimony-ipc.cjs');

let setup = null;

// The whole check holds the turn, so the session's own reading does not spend the same limit in between.
// An update the player asked for ends first.
async function hold(controller) {
  await patrimonyIpc.whenIdle(controller.signal);
  if (!controller.signal.aborted) takeTurn(controller, { first: true });
  return () => endTurn(controller);
}

async function ask(stashes, signal) {
  try {
    const r = await listStashes({ trade: shared.trade, league: await currentLeague(), account: account(), stashes, signal });
    dlog('configurar baús: conferência', { pedidos: stashes.length, achados: r.listed.length, parou: r.error?.status ?? r.error?.code });
    return r;
  } catch (err) {
    dlog('configurar baús: conferência parou', { code: err?.code, status: err?.status, retry: err?.retry, msg: String(err?.message || err).slice(0, 120) });
    throw err;
  }
}

// null = no setup under way.
const state = () => (setup.isActive() ? setup.view() : null);

function push() {
  const now = state();
  setupWindow.updateSetupCard(now);
  overlays.send(shared.mainWin, 'stash-setup:state', now);
}

async function open() {
  if (!account()) return { ok: false, error: 'account' };
  if (!foregroundInfo().poeFocused && !gameWindowExists()) return { ok: false, error: 'no-game' };
  setup.open();
  // The card shows as soon as the game is in front, also when Windows does not let the app bring it.
  if (await bringGame()) setupWindow.setSetupGameFocus(true);
  return { ok: true };
}

function onAreaEntered() {
  void setup?.onArea();
}

function registerStashSetupIpc() {
  const store = new JsonStore(app.getPath('userData'), 'stash-setup', storeProblem.report);
  setup = createSetup({
    saved: store.read(),
    hold,
    ask,
    reason: stopReason,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    copy: (text) => clipboard.writeText(text),
    save: (s) => store.write(s),
    onChange: push,
    onFound: () => void patrimonyIpc.refreshNow(),
  });
  ipcMain.handle('stash-setup:open', () => open());
  ipcMain.handle('stash-setup:state', () => state());
  setupWindow.registerSetupWindowIpc({ onAct: (action) => ACTIONS.includes(action) && void setup.act(action) });
}

Object.assign(exports, { registerStashSetupIpc, onAreaEntered });
