'use strict';
/**
 * What every window shares: page address, messages and waiting for the page to be ready.
 *
 * Overlays (HUD, item info, macros) load from another origin (gde://overlay) because Chromium zoom
 * is per origin: with everything on file://, the overlay zoom also enlarged the main window.
 */
const { protocol, net } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('url');
const shared = require('../app/shared.cjs');
const { RENDERER_DIR, DEV_URL } = require('../app/constants.cjs');

function registerOverlayProtocol() {
  protocol.handle('gde', (req) => {
    let rel;
    try {
      rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '') || 'index.html';
    } catch {
      return new Response('', { status: 400 });
    }
    const file = path.normalize(path.join(RENDERER_DIR, rel));
    // With the trailing separator: a sibling folder with a similar name ("browser-x") does not pass the test.
    if (file !== RENDERER_DIR && !file.startsWith(RENDERER_DIR + path.sep)) return new Response('', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

function overlayUrl(hash, host = 'overlay') {
  if (DEV_URL) return `${DEV_URL.replace('localhost', host === 'item' ? '[::1]' : '127.0.0.1')}/#/${hash}`;
  return `gde://${host}/index.html#/${hash}`;
}

function rendererUrl(hash) {
  if (DEV_URL) return `${DEV_URL}/#/${hash}`;
  const file = path.join(RENDERER_DIR, 'index.html');
  return `file://${file.replace(/\\/g, '/')}#/${hash}`;
}

/** Whatever the overlay windows receive also goes to OBS (each overlay is redrawn there, live, with the same data). */
const OBS_CHANNELS = new Set(['hud:state', 'widgets:state', 'macros:show', 'regex:show', 'regex:key', 'item:show', 'compare:state']);

function send(win, channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  if (OBS_CHANNELS.has(channel) && shared.obs?.running && win && win !== shared.mainWin && win !== shared.priceWin) shared.obs.publish(channel, payload);
}

/**
 * Tells every window that keeps a copy of the config that it changed. All of them must hear it: they follow the
 * interface language, and the ones that save a setting write the whole config back (an old copy would undo the change).
 */
function broadcastConfig(except) {
  for (const w of appWindows()) if (w.webContents !== except) send(w, 'config:changed', shared.config);
}

/** The one list of the app's windows, as [name, window]; closed ones are left out. Add a new window here. */
function namedWindows() {
  const all = [['main', shared.mainWin], ['hud', shared.hudWin], ['item', shared.itemWin], ['compare', shared.compareWin], ['macros', shared.macroWin], ['regex', shared.regexWin], ['price', shared.priceWin], ['price-tip', shared.priceTipWin]];
  for (const [kind, w] of Object.entries(shared.widgetWins)) all.push(['widget-' + kind, w]);
  return all.filter(([, w]) => w && !w.isDestroyed());
}

/** Every open window of the app. */
function appWindows() {
  return namedWindows().map(([, w]) => w);
}

/** Every open window over the game (all but the main window). */
function overlayWindows() {
  return appWindows().filter((w) => w !== shared.mainWin);
}

/**
 * Rare overlays (macro and regex menus, price preview, widgets) are only created when they need to show up:
 * each window is a Chromium process (~80 MB). Waits for the page to mount (the component already registered its listeners)
 * before sending the first event. Returns false if the window is gone or the page was not ready within 6 s.
 */
function whenOverlayReady(win, selector) {
  return new Promise((resolve) => {
    if (win && win.__ready) return resolve(true);
    const t0 = Date.now();
    const check = () => {
      if (!win || win.isDestroyed() || Date.now() - t0 > 6000) return resolve(false);
      if (win.webContents.isLoading()) return void setTimeout(check, 40);
      win.webContents
        .executeJavaScript(`!!document.querySelector(${JSON.stringify(selector)})`)
        .then((ok) => (ok ? ((win.__ready = true), resolve(true)) : void setTimeout(check, 40)), () => setTimeout(check, 60));
    };
    check();
  });
}

Object.assign(exports, { namedWindows, appWindows, overlayWindows, send, rendererUrl, overlayUrl, broadcastConfig, whenOverlayReady, registerOverlayProtocol });
