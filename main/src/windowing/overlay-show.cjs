'use strict';
const { foregroundHandle, restoreForeground, sameWindow } = require('../app/win32.cjs');
const { dlog } = require('../app/debug-log.cjs');
// Showing a window again with background throttling off makes Chromium drop every mousedown on that page;
// throttling on right before showInactive() keeps clicks working (after is too late).

function configureMacOverlay(win) {
  if (process.platform !== 'darwin' || !win || win.isDestroyed()) return;
  try {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.setFullScreenable(false);
    win.setAlwaysOnTop(true, 'screen-saver', 1);
  } catch {
    /* ignore if window is closing */
  }
}

function showOverlay(win) {
  if (!win || win.isDestroyed()) return;
  configureMacOverlay(win);
  win.webContents.setBackgroundThrottling(true);
  win.showInactive();
}

function hideOverlay(win) {
  if (!win || win.isDestroyed()) return;
  win.webContents.setBackgroundThrottling(false);
  win.hide();
}

// Electron's setFocusable(false) on a visible window deactivates it, and Chromium then hands the foreground to the next
// visible window below (often a taskbar), taking it from the game. The window in front keeps the foreground.
function dropFocusable(win) {
  if (!win || win.isDestroyed() || !win.isFocusable()) return;
  if (!win.isVisible()) return void win.setFocusable(false);
  const keep = win.isFocused() ? null : foregroundHandle();
  win.setFocusable(false);
  if (keep && !sameWindow(keep, foregroundHandle())) dlog('foco: protegido ao soltar janela', { ok: restoreForeground(keep) });
}

Object.assign(exports, { configureMacOverlay, showOverlay, hideOverlay, dropFocusable });
