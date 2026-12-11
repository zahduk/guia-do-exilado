'use strict';
// The app never sees the password; the session cookie only goes to the official trade site and is DPAPI-encrypted on disk.
// By default it is a session cookie (gone when the app closes); "keep me signed in" saves it for a few days, with a hard cap.
const { app, BrowserWindow, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const { JsonStore } = require('../host-files/store.cjs');
const { sessionExpiry } = require('../app/security.cjs');

const PARTITION = 'persist:ggg-trade';
const SITE = 'https://www.pathofexile.com';
// Anything else goes to the system browser.
const LOGIN_HOSTS = [/(^|\.)pathofexile\.com$/i, /(^|\.)steamcommunity\.com$/i, /(^|\.)steampowered\.com$/i];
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

// Older versions kept the session for 90 days, at first without encryption: SQLite keeps old copies in free pages
// even after the cookie is rewritten. Once, before the partition opens, the cookie file is deleted (sign in again once).
const PURGE_VERSION = 1;
function purgeOldCookieFile() {
  if ((Number(readMeta().purged) || 0) >= PURGE_VERSION) return;
  const root = path.join(app.getPath('userData'), 'Partitions', PARTITION.replace(/^persist:/, ''));
  for (const dir of [path.join(root, 'Network'), root]) {
    for (const name of ['Cookies', 'Cookies-journal', 'Cookies-wal', 'Cookies-shm']) {
      try {
        fs.rmSync(path.join(dir, name), { force: true });
      } catch (err) {
        dlog('trade login: arquivo antigo de cookies não apagado', { code: err.code });
      }
    }
  }
  writeMeta({ purged: PURGE_VERSION });
  dlog('trade login: cookies antigos apagados (entre de novo uma vez)');
}

function authSession() {
  if (!configured) purgeOldCookieFile();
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
    // The site sends a session cookie (no expiry). Only with "keep me signed in" it gets one, short and capped.
    ses.cookies.on('changed', (_ev, cookie, _cause, removed) => {
      if (removed || !cookie.session || cookie.name !== SESSION_COOKIE || !isSiteDomain(cookie.domain)) return;
      const exp = currentExpiry();
      if (exp === null) return; // stays a session cookie
      const write = exp === 0 ? ses.cookies.remove(SITE, SESSION_COOKIE).then(() => markExpired()) : writeCookie(ses, cookie, exp);
      write.catch((err) => dlog('trade login: sessão não guardada', { msg: err.message }));
    });
    void applySessionPolicy();
  }
  return ses;
}

// --- session lifetime ---------------------------------------------------------------------------

let metaStore = null;
function meta() {
  metaStore ??= new JsonStore(app.getPath('userData'), 'trade-session');
  return metaStore;
}
const readMeta = () => meta().read() || {};
function writeMeta(patch) {
  meta().write({ ...readMeta(), ...patch });
}
const readLoginAt = () => Number(readMeta().loginAt) || 0;
function writeLoginAt(loginAt) {
  writeMeta({ loginAt });
}

const keepSignedIn = () => shared.config?.price?.keepSignedIn === true;

function currentExpiry() {
  const nowS = Math.floor(Date.now() / 1000);
  let loginAt = readLoginAt();
  // Signed in before this version: the cap counts from now.
  if (keepSignedIn() && !loginAt) writeLoginAt((loginAt = nowS));
  return sessionExpiry({ keep: keepSignedIn(), loginAt, nowS });
}

/**
 * Applies the current "keep me signed in" choice to the saved cookie: off turns it back into a session cookie
 * (also the 90-day cookies saved by older versions), on clamps it to the cap. Rewriting also encrypts old plain-text cookies.
 */
async function applySessionPolicy() {
  try {
    const ses = authSession();
    const cookie = (await ses.cookies.get({ url: SITE, name: SESSION_COOKIE })).find((c) => isSiteDomain(c.domain));
    if (!cookie) return;
    const exp = currentExpiry();
    if (exp === 0) {
      await ses.cookies.remove(SITE, SESSION_COOKIE);
      await ses.cookies.flushStore();
      markExpired();
      dlog('trade login: sessão passou do prazo máximo');
      return;
    }
    if (exp === null && cookie.session) return;
    if (exp !== null && !cookie.session && cookie.expirationDate && cookie.expirationDate <= exp) return;
    await writeCookie(ses, cookie, exp ?? undefined);
  } catch (err) {
    dlog('trade login: prazo da sessão não aplicado', { msg: err.message });
  }
}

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
    // Left out: a session cookie, dropped when the app closes.
    ...(expirationDate ? { expirationDate } : {}),
  });
  await ses.cookies.flushStore();
}

function openOutside(url) {
  if (/^(https|steam):/i.test(url)) void shell.openExternal(url);
  dlog('trade login: aberto fora da janela', { url: String(url).slice(0, 80) });
}

function isLoginHost(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && LOGIN_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

// Only it may leave the app's own pages (main.cjs blocks every other one).
function isLoginContents(wc) {
  return !!loginWin && !loginWin.isDestroyed() && loginWin.webContents === wc;
}

async function hasSiteCookie() {
  const list = await authSession().cookies.get({ url: SITE, name: 'POESESSID' });
  return list.length > 0;
}

// A refused session is tried again after a while (a one-off 403 must not drop the login for good).
const EXPIRED_RETRY_MS = 5 * 60 * 1000;
let expiredAt = 0;

async function canSign() {
  if (expired && Date.now() - expiredAt > EXPIRED_RETRY_MS) expired = false;
  return !expired && (await hasSiteCookie());
}

// 200 = signed in, 401 or /login redirect = not; anything else (Cloudflare 403, site down) = null, last state kept.
async function askSite() {
  const res = await authSession().fetch(`${SITE}/my-account`, {
    credentials: 'include',
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  });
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
  win.webContents.on('did-fail-load', (_ev, code, desc, url, isMain) => {
    if (isMain && code !== -3) dlog('trade login: página não abriu', { code, desc, url: String(url).slice(0, 80) });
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
    if (now.loggedIn) {
      // A new sign-in restarts the "keep me signed in" cap.
      writeLoginAt(Math.floor(Date.now() / 1000));
      await applySessionPolicy();
    }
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

// --- sign-out -----------------------------------------------------------------------------------

const LOGOUT_TIMEOUT_MS = 10_000;

// The site's own sign-out link (it may carry a check value); /logout when the page does not show one.
async function logoutUrl(ses) {
  try {
    const res = await ses.fetch(`${SITE}/my-account`, { credentials: 'include', redirect: 'manual', signal: AbortSignal.timeout(LOGOUT_TIMEOUT_MS) });
    if (res.status === 200) {
      const m = /href=["']([^"']*\/logout[^"']*)["']/i.exec(await res.text());
      if (m) {
        const u = new URL(m[1].replace(/&amp;/g, '&'), SITE);
        if (u.protocol === 'https:' && isSiteDomain(u.hostname)) return u.toString();
      }
    }
  } catch {
    /* fall back to the plain address */
  }
  return `${SITE}/logout`;
}

/**
 * Whether the old cookies still open the account page, tried in a throwaway in-memory session.
 * true = still valid, false = refused, null = could not tell (Cloudflare, no connection).
 */
async function stillSignedIn(cookies, userAgent) {
  const probe = session.fromPartition(`gde-logout-check-${Date.now()}`);
  try {
    for (const c of cookies) {
      await probe.cookies.set({ url: SITE, name: c.name, value: c.value, domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly });
    }
    const res = await probe.fetch(`${SITE}/my-account`, {
      credentials: 'include',
      redirect: 'manual',
      headers: { 'User-Agent': userAgent },
      signal: AbortSignal.timeout(LOGOUT_TIMEOUT_MS),
    });
    if (res.status === 200) return true;
    if (res.status === 401 || (res.status >= 300 && res.status < 400)) return false;
    return null;
  } catch {
    return null;
  } finally {
    await probe.clearStorageData().catch(() => {});
  }
}

/**
 * Ends the session on the site too (a copied cookie stops working), then clears everything saved locally.
 * serverLogout: true = the site confirmed, false = the old cookie still works, null = could not confirm.
 */
async function serverSignOut(ses) {
  const cookies = (await ses.cookies.get({ url: SITE })).filter((c) => isSiteDomain(c.domain));
  if (!cookies.some((c) => c.name === SESSION_COOKIE)) return null;
  const userAgent = ses.getUserAgent();
  try {
    await ses.fetch(await logoutUrl(ses), { credentials: 'include', redirect: 'manual', signal: AbortSignal.timeout(LOGOUT_TIMEOUT_MS) });
  } catch (err) {
    dlog('trade login: saída no site falhou', { msg: err.message });
  }
  const still = await stillSignedIn(cookies, userAgent);
  return still === null ? null : !still;
}

async function logout() {
  if (loginWin && !loginWin.isDestroyed()) loginWin.close();
  const ses = authSession();
  let serverLogout = null;
  try {
    serverLogout = await serverSignOut(ses);
  } catch (err) {
    dlog('trade login: saída no site falhou', { msg: err.message });
  }
  await ses.clearStorageData();
  await ses.clearCache();
  writeLoginAt(0);
  state = { loggedIn: false, account: '', checkedAt: Date.now() };
  expired = false;
  dlog('trade login: saiu', { site: serverLogout });
  return { ...publicState(), serverLogout };
}

Object.assign(exports, { authSession, status, login, logout, canSign, markMaybeExpired, markExpired, isLoginContents, applySessionPolicy });
