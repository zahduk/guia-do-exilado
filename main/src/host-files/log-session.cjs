'use strict';
const fs = require('node:fs');
const { findClientLogs, gameFolders } = require('./poe-paths.cjs');
const { runningGameFolder } = require('../app/win32.cjs');
const { LogWatcher } = require('./log-watcher.cjs');
const { lastLevel } = require('./last-level.cjs');
const { ipcMain, dialog, powerMonitor } = require('electron');
const { tr } = require('../app/lang.cjs');
const { logFileProblem } = require('../app/security.cjs');
const { gameIsPortuguese } = require('../app/game-lang.cjs');
const { dlog } = require('../app/debug-log.cjs');
const shared = require('../app/shared.cjs');
const overlays = require('../windowing/overlays.cjs');
const layoutWindow = require('../windowing/layout-window.cjs');
const { play } = require('../shortcuts/controller-play.cjs');

let watcher;
let autoDetectTimer = null;
let detecting = false;
let startRun = 0;

// Acts 1-6; atlas, hideout and endgame towns are left out.
function isCampaignArea(id) {
  return /^g[1-6]_/.test(id || '');
}

// The open game's folder comes first: it covers installs outside the usual places.
async function candidateLogs() {
  const running = runningGameFolder();
  return findClientLogs([...new Set([...(running ? [running] : []), ...(await gameFolders())])]);
}

async function resolveLogFile() {
  const manual = shared.config?.log?.file;
  if (manual && (await fs.promises.access(manual).then(() => true, () => false))) return manual;
  const found = await candidateLogs();
  return found.length ? found[0].file : null;
}

// Deaths and level-ups are left out: the log also has the ones of the party.
const PLAYED = ['area', 'passive', 'back'];
function trackPlay(ev) {
  if (ev.initial) return;
  if (PLAYED.includes(ev.type)) play.action(powerMonitor.getSystemIdleTime());
  else if (ev.type === 'away' || ev.type === 'login') play.away();
}

function createWatcher() {
  watcher = new LogWatcher((ev) => {
    // Whispers go only to the trade requests card: chat stays out of the other windows.
    if (ev.type === 'whisper') return void require('../trade/trade-requests-ipc.cjs').onWhisper(ev);
    trackPlay(ev);
    // Live lines only: an old one may be from before the player changed the game's language.
    if (ev.portuguese && !ev.initial) gameIsPortuguese();
    // 'away' and 'back' go on to the page: the Discord profile shows AFK.
    if (ev.type === 'passive') return;
    if (ev.type === 'area') {
      shared.game.hasArea = true;
      shared.game.atLogin = false;
      shared.game.campaign = isCampaignArea(ev.areaId);
      shared.game.area = { areaId: ev.areaId, seed: ev.seed || '' };
      layoutWindow.onAreaChanged();
      if (!ev.initial) require('../patrimony/stash-setup-ipc.cjs').onAreaEntered();
    } else if (ev.type === 'login') {
      shared.game.atLogin = true;
    } else if (ev.type === 'status') {
      // Reading recovered after an error: the area the player is in has not changed.
      shared.game.hasArea = ev.ok && !!shared.game.area;
    }
    overlays.send(shared.mainWin, 'log:event', ev);
    shared.lastEnvKey = '';
  });
}

// Another log file: the area read from the previous one no longer says where the player is.
function watchFile(file) {
  if (file !== watcher.file) {
    shared.game.area = null;
    shared.game.hasArea = false;
  }
  watcher.start(file);
}

function stopWatcher() {
  startRun++;
  if (autoDetectTimer) clearInterval(autoDetectTimer);
  watcher?.stop();
}

async function autoDetect() {
  if (detecting) return;
  detecting = true;
  const run = startRun;
  try {
    const file = await resolveLogFile();
    if (run === startRun && file && file !== watcher.file) watchFile(file);
  } catch (err) {
    dlog('log: busca falhou', String(err?.message || err));
  } finally {
    detecting = false;
  }
}

async function startWatcher() {
  const run = ++startRun;
  if (autoDetectTimer) clearInterval(autoDetectTimer);
  autoDetectTimer = null;
  watcher.setCharacter(shared.config?.log?.character || '');
  let file = null;
  try {
    file = await resolveLogFile();
  } catch (err) {
    dlog('log: busca falhou', String(err?.message || err));
  }
  // A newer start (config changed meanwhile) owns the watcher and the timer.
  if (run !== startRun) return;
  try {
    watchFile(file);
  } catch (err) {
    dlog('log: falha ao iniciar', String(err?.message || err));
  }
  // Automatic mode: if another install's log becomes the most recent one, switch to it.
  // The file the player chose may still be missing (deleted, drive not ready): it is picked up once it exists.
  if (!shared.config?.log?.file || file !== shared.config.log.file) autoDetectTimer = setInterval(() => void autoDetect(), 15000);
}

function registerLogIpc() {
  ipcMain.handle('log:status', () => ({ file: watcher.file }));
  ipcMain.handle('log:restart', async () => {
    await startWatcher();
    return { file: watcher.file };
  });
  ipcMain.handle('log:candidates', () => candidateLogs());
  ipcMain.handle('log:last-level', (_e, character) =>
    lastLevel(watcher.file, String(character ?? '').trim().slice(0, 64)).catch((err) => {
      dlog('log: último nível não lido', String(err?.message || err));
      return null;
    }),
  );
  ipcMain.handle('log:pick', async () => {
    const res = await dialog.showOpenDialog(shared.mainWin, {
      title: tr('Selecione o Client.txt, na pasta logs do Path of Exile 2', 'Select Client.txt, in the Path of Exile 2 logs folder'),
      filters: [{ name: tr('Log do PoE', 'PoE log'), extensions: ['txt'] }],
      properties: ['openFile'],
    });
    const file = res.canceled ? null : res.filePaths[0];
    return file ? { file, problem: logFileProblem(file) } : null;
  });
}

const hasLogFile = () => !!watcher?.file;

Object.assign(exports, { hasLogFile, createWatcher, stopWatcher, startWatcher, registerLogIpc });
