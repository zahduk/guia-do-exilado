'use strict';
const { BrowserWindow } = require('electron');
const { splashHtml } = require('./splash-page.cjs');

// The app may start hidden in the tray, so this screen may be the only sign it opened.
let splashWin = null;

let splashAt = 0;
let splashShown = false;
let splashFinishWanted = false;
let appLoaded = false;
let splashSkipped = false; // the player clicked before the end
let splashLeaving = false;
const SPLASH_HOLD_MS = 600; // the still banner stays on screen at least this long before the name animation starts
const SPLASH_PLAY_MS = 2200; // duration of the name animation

function showSplash() {
  if (process.env.GDE_SNAPSHOT_DIR) return;
  try {
    splashWin = new BrowserWindow({
      width: 520, height: 330, frame: false, transparent: true, resizable: false, movable: false, skipTaskbar: true, alwaysOnTop: true,
      show: false, focusable: false, backgroundColor: '#00000000', center: true, hasShadow: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    });
    endOnClick(splashWin.webContents);
    splashWin.once('ready-to-show', () => {
      if (!splashWin || splashWin.isDestroyed()) return;
      splashWin.showInactive();
      splashShown = true;
      splashAt = Date.now();
      if (splashFinishWanted) finishSplash();
    });
    void splashWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(splashHtml()));
    setTimeout(closeSplash, 15000);
  } catch {
    splashWin = null;
  }
}

function finishSplash() {
  if (!splashWin || splashWin.isDestroyed()) return;
  if (!splashShown) {
    splashFinishWanted = true; // the UI loaded before the splash appeared: wait for it to appear
    return;
  }
  splashFinishWanted = false;
  appLoaded = true;
  if (splashSkipped) return void leaveSplash();
  const wait = Math.max(0, SPLASH_HOLD_MS - (Date.now() - splashAt));
  setTimeout(() => {
    if (!splashWin || splashWin.isDestroyed() || splashLeaving) return;
    void splashWin.webContents.executeJavaScript("document.body.classList.add('go')").catch(() => undefined);
    setTimeout(leaveSplash, SPLASH_PLAY_MS);
  }, wait);
}

function leaveSplash() {
  if (!splashWin || splashWin.isDestroyed() || splashLeaving) return;
  splashLeaving = true;
  // It keeps the clicks while it fades: the second one of a double click would press what is still covered.
  void splashWin.webContents.executeJavaScript("document.body.classList.add('out')").catch(() => undefined);
  setTimeout(closeSplash, 340);
}

// It covers the middle of the app: a player who clicks (on it or on the app) wants the app now, not the rest of the animation.
function endOnClick(wc) {
  if (!splashWin || splashWin.isDestroyed()) return;
  const onInput = (_e, input) => {
    if (input.type !== 'mouseDown') return;
    splashSkipped = true;
    if (appLoaded) leaveSplash(); // still loading: it is the only sign that the app opened, and leaves when the app is there
  };
  wc.on('input-event', onInput);
  splashWin.once('closed', () => {
    if (!wc.isDestroyed()) wc.off('input-event', onInput);
  });
}

function closeSplash() {
  if (splashWin && !splashWin.isDestroyed()) splashWin.destroy();
  splashWin = null;
}

Object.assign(exports, { endOnClick, finishSplash, showSplash });
