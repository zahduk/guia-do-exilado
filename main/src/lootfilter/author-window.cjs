'use strict';
// Site windows for the author's filters, on the trade login session: the profile list and one filter page.
// The player clicks Follow on the site; the app never follows anything by itself.
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const tradeAuth = require('../trade/trade-auth.cjs');
const { PROFILE_URL, MAX_HTML } = require('./author-filters.cjs');

const FETCH_TIMEOUT_MS = 15000;
const CHECK_TIMEOUT_MS = 15 * 60 * 1000;
const POLL_MS = 1000;
const SITE_HOSTS = [/(^|\.)pathofexile\.com$/i, /^challenges\.cloudflare\.com$/i];

const windows = new Set();

function isSiteUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && SITE_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

// The app-wide navigation guard skips these windows: they keep to the site on their own.
const isAuthorContents = (wc) => [...windows].some((w) => !w.isDestroyed() && w.webContents === wc);

// → { html } or { error: 'login' | 'blocked' | 'network' }.
async function fetchProfile() {
  let res;
  try {
    res = await tradeAuth.authSession().fetch(PROFILE_URL, {
      credentials: 'include',
      redirect: 'manual',
      headers: { accept: 'text/html' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    // Electron fails with this instead of giving back the redirect: the site only redirects this page to the sign-in.
    if (/redirect was cancelled/i.test(err?.message)) return { error: 'login' };
    dlog('filtros do autor: sem resposta', { msg: String(err?.message || err).slice(0, 80) });
    return { error: 'network' };
  }
  if (res.status === 401) return { error: 'login' };
  if (res.status === 403 || res.status === 503) return { error: 'blocked' };
  if (res.status !== 200) {
    dlog('filtros do autor: resposta inesperada', { status: res.status });
    return { error: 'network' };
  }
  if (Number(res.headers.get('content-length')) > MAX_HTML) return { error: 'network' };
  const html = await res.text().catch(() => '');
  return html.length > MAX_HTML ? { error: 'network' } : { html };
}

function openSiteWindow(url, title) {
  const { BrowserWindow } = require('electron');
  const parent = shared.mainWin && !shared.mainWin.isDestroyed() ? shared.mainWin : undefined;
  const win = new BrowserWindow({
    width: 1000,
    height: 760,
    parent,
    backgroundColor: '#181613',
    title,
    autoHideMenuBar: true,
    webPreferences: { session: tradeAuth.authSession(), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  windows.add(win);
  win.removeMenu();
  // The site's own title would hide the instruction.
  win.on('page-title-updated', (ev) => ev.preventDefault());
  // Page scripts can navigate without a click too, so nothing from here reaches the system browser.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // The old site has a sign-in of its own, which goes through the page of the provider the player picks.
  const guard = (ev, target) => {
    if (!isSiteUrl(target) && !tradeAuth.isLoginHost(target)) ev.preventDefault();
  };
  win.webContents.on('will-navigate', guard);
  win.webContents.on('will-redirect', guard);
  // Electron shows an empty page when the address does not load: closes instead.
  let failed = false;
  win.webContents.on('did-fail-load', (_ev, code, _desc, _url, isMainFrame) => {
    // -3: another page took its place, which is not a failure.
    if (!isMainFrame || code === -3) return;
    failed = true;
    dlog('filtros do autor: página não abriu', { code });
    if (!win.isDestroyed()) win.close();
  });
  const closed = new Promise((resolve) => win.on('closed', () => {
    windows.delete(win);
    resolve({ failed });
  }));
  void win.loadURL(url).catch(() => {});
  return { win, closed };
}

async function pageHtml(win) {
  if (win.isDestroyed()) return null;
  try {
    const html = await win.webContents.executeJavaScript(
      `document.querySelector('.item-filters-list-view') ? document.documentElement.outerHTML : null`,
      true,
    );
    return typeof html === 'string' && html.length <= MAX_HTML ? html : null;
  } catch {
    return null;
  }
}

const PROFILE_PATH = new URL(PROFILE_URL).pathname;
const BACK_TO_PROFILE_MAX = 3;

// After signing in, the site lands on another page: the window goes back to the profile (a few times at most).
function backToProfile(win, state) {
  if (win.isDestroyed() || state.back >= BACK_TO_PROFILE_MAX) return;
  let u;
  try {
    u = new URL(win.webContents.getURL());
  } catch {
    return;
  }
  // Only where a sign-in lands (home or account pages), never a page the player opened on purpose.
  const landing = u.pathname === '/' || /^\/(my-account|account)(\/|$)/i.test(u.pathname);
  if (!/(^|\.)pathofexile\.com$/i.test(u.hostname) || u.pathname === PROFILE_PATH || !landing) return;
  state.back++;
  void win.loadURL(PROFILE_URL).catch(() => {});
}

let checking = null;

// The player passes the Cloudflare check (or signs in) in a visible window; the list is read from it → { html } or { error: 'cancelled' | 'network' }.
function checkProfile() {
  if (checking) return checking;
  const { win, closed } = openSiteWindow(PROFILE_URL, tr('Filtros do Zahduk: verificação do site', "Zahduk's filters: site check"));
  checking = (async () => {
    const until = Date.now() + CHECK_TIMEOUT_MS;
    let gone = null;
    const nav = { back: 0 };
    void closed.then((end) => (gone = end));
    while (!gone && Date.now() < until) {
      // A window closed before its page loads never answers.
      const html = await Promise.race([pageHtml(win), closed.then(() => null)]);
      if (html) {
        if (!win.isDestroyed()) win.close();
        return { html };
      }
      if (!win.isDestroyed() && !win.webContents.isLoading()) backToProfile(win, nav);
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
    if (!win.isDestroyed()) win.close();
    return { error: gone?.failed ? 'network' : 'cancelled' };
  })().finally(() => (checking = null));
  return checking;
}

let following = null;

// Resolves when the player closes the window; { failed: true } when the page did not open.
function openFilter(url) {
  if (following && !following.win.isDestroyed()) {
    following.win.show();
    following.win.focus();
    return following.closed;
  }
  following = openSiteWindow(url, tr('Clique em Follow para seguir este filtro e depois feche esta janela', 'Click Follow to follow this filter, then close this window'));
  dlog('filtros do autor: página do filtro aberta');
  return following.closed;
}

Object.assign(exports, { fetchProfile, checkProfile, openFilter, isAuthorContents, isSiteUrl });
