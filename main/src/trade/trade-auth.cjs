'use strict';
// The app never sees the password; the session cookie only goes to the official trade site and is DPAPI-encrypted on disk.
const { BrowserWindow, session, shell } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog, logUrl } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const { sessionDays, sessionCookieChange } = require('../app/security.cjs');

const PARTITION = 'persist:ggg-trade';
const SITE = 'https://www.pathofexile.com';
// Anything else goes to the system browser. A sign-in that leaves this window midway breaks (the provider's cookie stays here),
// so the whole Steam and Microsoft/Xbox flows are allowed.
const LOGIN_HOSTS = [
  /(^|\.)pathofexile\.com$/i,
  /(^|\.)steamcommunity\.com$/i,
  /(^|\.)steampowered\.com$/i,
  /^(login|account|signup)\.live\.com$/i,
  /^login\.microsoftonline\.com$/i,
  /^login\.microsoft\.com$/i,
  /^account\.microsoft\.com$/i,
  /(^|\.)xboxlive\.com$/i,
  /^account\.xbox\.com$/i,
];
const STATUS_TTL_MS = 5 * 60 * 1000;
const UNKNOWN_TTL_MS = 60 * 1000;
const SESSION_COOKIE = 'POESESSID';
const isSiteDomain = (domain) => /(^|\.)pathofexile\.com$/i.test(domain || '');

let configured = false;
let loginWin = null;
let loginDone = null;
let state = { loggedIn: false, account: '', checkedAt: 0 };
// Set when the trade site refused the cookie; cleared only when the site confirms the login again.
let expired = false;

function authSession() {
  const ses = session.fromPartition(PARTITION);
  if (!configured) {
    configured = true;
    // Default user agent: changing it makes Cloudflare loop on its check.
    // Cloudflare marks cookies as Partitioned and fetch has no partition key, so drop it.
    ses.webRequest.onHeadersReceived((details, next) => {
      const headers = details.responseHeaders || {};
      for (const name of Object.keys(headers)) {
        if (name.toLowerCase() !== 'set-cookie') continue;
        headers[name] = headers[name].map((c) => c.split(';').filter((p) => p.trim().toLowerCase() !== 'partitioned').join(';'));
      }
      next({ responseHeaders: headers });
    });
    ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    // The session cookie has no expiry, so Chromium would drop it on close: it is saved for the days the player picked,
    // counted again whenever the site sends it.
    ses.cookies.on('changed', (_ev, cookie, _cause, removed) => {
      if (removed || !cookie.session || cookie.name !== SESSION_COOKIE || !isSiteDomain(cookie.domain)) return;
      const change = sessionCookieChange(cookie, sessionDays(shared.config), nowS(), true);
      if (change) writeCookie(ses, cookie, change.expirationDate).catch((err) => dlog('trade login: sessão não guardada', { msg: err.message }));
    });
    void applySessionDays(false);
  }
  return ses;
}

const nowS = () => Math.floor(Date.now() / 1000);

async function writeCookie(ses, cookie, expirationDate) {
  await ses.cookies.set({
    url: SITE,
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain,
    path: cookie.path,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite,
    // Left out: a session cookie, gone when the app closes.
    ...(expirationDate ? { expirationDate } : {}),
  });
  await ses.cookies.flushStore();
}

// On start (renew = false) the saved cookie is also written once more: sessions from before cookie encryption sit on
// disk as plain text.
async function applySessionDays(renew) {
  try {
    const ses = authSession();
    const cookie = (await ses.cookies.get({ url: SITE, name: SESSION_COOKIE })).find((c) => isSiteDomain(c.domain));
    if (!cookie) return;
    const change = sessionCookieChange(cookie, sessionDays(shared.config), nowS(), renew);
    if (change) await writeCookie(ses, cookie, change.expirationDate);
    else if (!cookie.session) await writeCookie(ses, cookie, cookie.expirationDate);
  } catch (err) {
    dlog('trade login: sessão não regravada', { msg: err.message });
  }
}

function openOutside(url) {
  if (/^(https|steam):/i.test(url)) void shell.openExternal(url);
  dlog('trade login: aberto fora da janela', { url: logUrl(url) });
}

function isLoginHost(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && LOGIN_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

// Only it and the site check window may leave the app's own pages (main.cjs blocks every other one); both have their own guard.
function isLoginContents(wc) {
  if (require('./trade-check-window.cjs').isCheckContents(wc)) return true;
  return !!loginWin && !loginWin.isDestroyed() && loginWin.webContents === wc;
}

async function hasSiteCookie() {
  const list = await authSession().cookies.get({ url: SITE, name: SESSION_COOKIE });
  return list.length > 0;
}

// A refused session is tried again after a while (a one-off 403 must not drop the login for good).
const EXPIRED_RETRY_MS = 5 * 60 * 1000;
let expiredAt = 0;

async function canSign() {
  if (expired && Date.now() - expiredAt > EXPIRED_RETRY_MS) expired = false;
  return !expired && (await hasSiteCookie());
}

// One page of the site, redirects not followed. Electron throws on a redirect instead of answering it (the request did
// reach the site), so it comes back as a plain 302.
async function openPage(ses, url, timeoutMs) {
  try {
    return await ses.fetch(url, { credentials: 'include', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    if (/redirect was cancelled/i.test(err?.message)) return new Response(null, { status: 302 });
    throw err;
  }
}

// 200 = signed in, 401 or /login redirect = not; anything else (Cloudflare 403, site down) = null, last state kept.
async function askSite() {
  const res = await openPage(authSession(), `${SITE}/my-account`, 10_000);
  if (res.status === 401 || (res.status >= 300 && res.status < 400)) return { loggedIn: false, account: '' };
  if (res.status !== 200) {
    dlog('trade login: estado desconhecido', { status: res.status });
    return null;
  }
  const html = await res.text().catch(() => '');
  const m = /\/account\/view-profile\/([^"'/?#<\s]+)/i.exec(html);
  let account = '';
  if (m) {
    try {
      account = decodeURIComponent(m[1]).slice(0, 64);
    } catch {
      account = '';
    }
  }
  return { loggedIn: true, account };
}

function publicState() {
  return { loggedIn: state.loggedIn, account: state.account };
}

// An unknown answer is kept for a short while only, so the next screen asks again soon but not every time.
const unknownCheckedAt = () => Date.now() - STATUS_TTL_MS + UNKNOWN_TTL_MS;

async function status(force = false) {
  if (!force && state.checkedAt && Date.now() - state.checkedAt < STATUS_TTL_MS) return publicState();
  try {
    if (!(await hasSiteCookie())) {
      state = { loggedIn: false, account: '', checkedAt: Date.now() };
    } else {
      const site = await askSite();
      if (site?.loggedIn) expired = false;
      state = site ? { ...site, checkedAt: Date.now() } : { ...state, checkedAt: unknownCheckedAt() };
    }
  } catch (err) {
    dlog('trade login: estado sem resposta', { msg: err.message });
    state = { ...state, checkedAt: unknownCheckedAt() };
  }
  if (expired) state = { ...state, loggedIn: false, account: '' };
  return publicState();
}

function markMaybeExpired() {
  if (state.loggedIn) state = { ...state, checkedAt: 0 };
}

function markExpired() {
  if (!expired) dlog('trade login: sessão recusada pelo site');
  expired = true;
  expiredAt = Date.now();
  state = { loggedIn: false, account: '', checkedAt: Date.now() };
}

function login() {
  if (loginWin && !loginWin.isDestroyed()) {
    loginWin.show();
    loginWin.focus();
    return loginDone;
  }
  authSession();
  const parent = shared.mainWin && !shared.mainWin.isDestroyed() ? shared.mainWin : undefined;
  const win = new BrowserWindow({
    width: 980,
    height: 760,
    parent,
    backgroundColor: '#181613',
    title: tr('Entrar no site de trade', 'Sign in to the trade site'),
    autoHideMenuBar: true,
    webPreferences: {
      partition: PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // No preload: the site gets nothing from the app.
    },
  });
  loginWin = win;
  win.removeMenu();
  // Login popups (Steam, Google...) stay in this window; other sites open in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isLoginHost(url)) void win.loadURL(url);
    else openOutside(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (ev, url) => {
    if (isLoginHost(url)) return;
    ev.preventDefault();
    openOutside(url);
  });
  // Server redirects are not blocked (a sign-in may pass through a host not listed yet), only noted, host alone.
  win.webContents.on('will-redirect', (_ev, url) => {
    if (isLoginHost(url)) return;
    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {
      host = '?';
    }
    dlog('trade login: redirecionado para site fora da lista', { host });
  });
  win.webContents.on('did-fail-load', (_ev, code, desc, url, isMain) => {
    if (isMain && code !== -3) dlog('trade login: página não abriu', { code, desc, url: logUrl(url) });
  });
  win.webContents.on('did-navigate', async (_ev, url) => {
    let u;
    try {
      u = new URL(url);
    } catch {
      return;
    }
    if (!/(^|\.)pathofexile\.com$/i.test(u.hostname) || /^\/login/i.test(u.pathname)) return;
    if (/^\/my-account/i.test(u.pathname)) {
      expired = false;
      state = { loggedIn: true, account: state.account, checkedAt: 0 };
    }
    const now = await status(true);
    if (now.loggedIn && !win.isDestroyed()) win.close();
  });
  loginDone = new Promise((resolve) => {
    win.on('closed', async () => {
      loginWin = null;
      resolve(await status(true));
    });
  });
  void win.loadURL(`${SITE}/login`);
  dlog('trade login: janela aberta');
  return loginDone;
}

const SIGN_OUT_TIMEOUT_MS = 8_000;

// A throwaway in-memory session holding a copy of the cookies.
async function withCookies(cookies, userAgent, work) {
  const ses = session.fromPartition(`gde-sign-out-${Date.now()}-${Math.random()}`);
  ses.setUserAgent(userAgent);
  const open = (url) => openPage(ses, url, SIGN_OUT_TIMEOUT_MS);
  try {
    for (const c of cookies) {
      await ses.cookies.set({ url: SITE, name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly, ...(c.hostOnly ? {} : { domain: c.domain }) });
    }
    return await work(open);
  } finally {
    await ses.clearStorageData().catch(() => {});
  }
}

// The account page's own sign-out link (it may carry a check value); /logout when the page does not show one.
function signOutLink(html) {
  const href = /href=["']([^"']*\/logout(?:[?/][^"']*)?)["']/i.exec(html)?.[1];
  try {
    const u = new URL(href.replace(/&amp;/g, '&'), SITE);
    if (u.origin === SITE) return u.href;
  } catch {
    /* no link on the page */
  }
  return `${SITE}/logout`;
}

/**
 * Ends the session on the site, so a copied cookie stops working, then tries the old cookies again to be sure.
 * true = the site refused them, false = they still work, null = could not tell (Cloudflare, no connection).
 */
async function endOnSite(cookies, userAgent) {
  try {
    await withCookies(cookies, userAgent, async (open) => {
      const page = await open(`${SITE}/my-account`);
      await open(signOutLink(page.status === 200 ? await page.text() : ''));
    });
    const after = await withCookies(cookies, userAgent, (open) => open(`${SITE}/my-account`));
    if (after.status === 200) return false;
    return after.status === 401 || (after.status >= 300 && after.status < 400) ? true : null;
  } catch (err) {
    dlog('trade login: saída no site sem resposta', { msg: err.message });
    return null;
  }
}

async function logout() {
  if (loginWin && !loginWin.isDestroyed()) loginWin.close();
  const ses = authSession();
  const cookies = (await ses.cookies.get({ url: SITE })).filter((c) => isSiteDomain(c.domain));
  // Cleared here first: a slow site or a closed app never leaves the login behind.
  await ses.clearStorageData();
  await ses.clearCache();
  state = { loggedIn: false, account: '', checkedAt: Date.now() };
  expired = false;
  const endedOnSite = cookies.some((c) => c.name === SESSION_COOKIE) ? await endOnSite(cookies, ses.getUserAgent()) : null;
  dlog('trade login: saiu', { site: endedOnSite });
  return { ...publicState(), endedOnSite };
}

Object.assign(exports, { authSession, status, login, logout, canSign, markMaybeExpired, markExpired, isLoginContents, applySessionDays });
