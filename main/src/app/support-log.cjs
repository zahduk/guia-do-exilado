'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { screen, shell } = require('electron');
const { dlog, debugLogFile } = require('./debug-log.cjs');

// What decides most "the window is in the wrong place" and "nothing appears" reports.
function computerInfo(config) {
  return {
    windows: os.release(),
    screens: screen.getAllDisplays().map(({ bounds: b, scaleFactor }) => `${b.width}x${b.height} ${Math.round(scaleFactor * 100)}% (${b.x}, ${b.y})`),
    ultrawide: config?.display?.ultrawide ?? 'auto',
    appScale: config?.ui?.appScale ?? 1,
    gpu: config?.window?.disableGpu !== true,
    hud: config?.hud?.enabled !== false,
  };
}

// No names, paths or accounts: the player sends this file in a public channel.
function supportInfo(shared, logFound) {
  const ui = shared.config?.ui ?? {};
  return {
    version: shared.updater?.current ?? '?',
    kind: shared.updater?.kind ?? '?',
    lang: ui.lang ?? '?',
    gameNames: ui.gameNames ?? '?',
    game: shared.gameElevated ? 'administrator' : shared.gameMissing ? 'not found' : 'ok',
    log: logFound,
    refused: [...(shared.hotkeyConflicts ?? [])],
    ...computerInfo(shared.config),
  };
}

// True when the folder opened with the file selected.
function revealDebugLog(shared, logFound) {
  dlog('suporte', supportInfo(shared, logFound));
  const file = debugLogFile();
  const exists = fs.existsSync(file);
  if (exists) shell.showItemInFolder(file);
  else void shell.openPath(path.dirname(file));
  return exists;
}

Object.assign(exports, { computerInfo, supportInfo, revealDebugLog });
