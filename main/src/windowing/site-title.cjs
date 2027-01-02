'use strict';

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

// Windows showing an outside site have no address bar, so the title says which site is asking for the password.
function showSiteInTitle(win, title) {
  // A page could name itself after another site.
  win.on('page-title-updated', (ev) => ev.preventDefault());
  win.webContents.on('did-navigate', (_ev, url) => {
    const host = hostOf(url);
    if (host && !win.isDestroyed()) win.setTitle(`${host} · ${title}`);
  });
}

module.exports = { hostOf, showSiteInTitle };
