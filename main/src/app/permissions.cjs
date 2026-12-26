'use strict';
const shared = require('./shared.cjs');
const tradeCheck = require('../trade/trade-check-window.cjs');

// Copying, for every page of the app; reading the clipboard, only for the paste button of the main window.
function isAllowed(wc, permission) {
  // The trade site's check runs in this same session.
  if (!wc || tradeCheck.isCheckContents(wc)) return false;
  if (permission === 'clipboard-sanitized-write') return true;
  return permission === 'clipboard-read' && !!shared.mainWin && !shared.mainWin.isDestroyed() && shared.mainWin.webContents === wc;
}

// With no rule Electron grants everything a page asks for: camera, microphone, location, notifications.
function limitPermissions(ses) {
  ses.setPermissionRequestHandler((wc, permission, done) => done(isAllowed(wc, permission)));
  ses.setPermissionCheckHandler((wc, permission) => isAllowed(wc, permission));
}

module.exports = { limitPermissions };
