'use strict';
// Pure security rules (no Electron here, so the tests run them in plain Node).
const path = require('node:path');
const { fileURLToPath } = require('node:url');

// --- navigation ---------------------------------------------------------------------------------

// Development: the Angular dev server, splash (data:) and the built files.
const DEV_NAV = /^(gde:\/\/|file:\/\/|data:|https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\/)/i;

/**
 * Whether an app window (one with the preload bridge) may navigate to `url`.
 * The installed app only moves between its own pages: `gde://` and the built renderer folder.
 * A local web server (another program, or the app's own OBS server) never gets the bridge.
 */
function isAllowedNavigation(url, { packaged, rendererDir }) {
  if (!packaged) return DEV_NAV.test(String(url));
  let u;
  try {
    u = new URL(String(url));
  } catch {
    return false;
  }
  if (u.protocol === 'gde:') return true;
  if (u.protocol !== 'file:' || !rendererDir) return false;
  let file;
  try {
    file = path.normalize(fileURLToPath(u));
  } catch {
    return false;
  }
  const root = path.normalize(rendererDir);
  return file === root || file.toLowerCase().startsWith((root + path.sep).toLowerCase());
}

// Test switches that loosen checks or fake data; a release build ignores them.
const TEST_ENV = ['GDE_SNAPSHOT_DIR', 'GDE_FAKE_ELEVATED', 'GDE_FAKE_LIVE', 'GDE_FAKE_VERSION', 'GDE_USER_DATA'];

function stripTestEnv(env) {
  for (const name of Object.keys(env)) if (TEST_ENV.includes(name) || name.startsWith('GDE_SNAPSHOT_')) delete env[name];
  return env;
}

// --- IPC senders ---------------------------------------------------------------------------------

// Channels only the main window uses: sign-in to the trade site and folder pickers.
const MAIN_WINDOW_ONLY = new Set(['trade:auth-login', 'trade:auth-logout', 'pob:pick-folder', 'pob:pick-xml', 'shell:openExports']);

/**
 * Whether an IPC message may be handled: it must come from the top frame of an app page
 * (the same rule as navigation), and a few channels only from the main window.
 */
function isTrustedSender({ channel, frameUrl, isTopFrame, isMainWindow }, rules) {
  if (!isTopFrame || !frameUrl) return false;
  if (!isAllowedNavigation(frameUrl, rules)) return false;
  if (MAIN_WINDOW_ONLY.has(channel) && !isMainWindow) return false;
  return true;
}

// --- config written by the page ------------------------------------------------------------------

const MAX_CONFIG_BYTES = 2 * 1024 * 1024;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const LOG_FILE = /(^|[\\/])(latest)?client\.txt$/i;
const OBS_KEY = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * Checks the fields the main process acts on before a config from the page is saved.
 * Returns the config to save (fields that fail fall back to the previous value), or null to refuse it.
 */
function sanitizeConfig(next, prev) {
  if (!isObj(next)) return null;
  let size = 0;
  try {
    size = JSON.stringify(next).length;
  } catch {
    return null;
  }
  if (size > MAX_CONFIG_BYTES) return null;
  const out = { ...next };
  const before = isObj(prev) ? prev : {};

  // Log file: only a Client.txt (the picker and the auto-detection only find those).
  if (out.log !== undefined) {
    if (!isObj(out.log)) out.log = before.log;
    else {
      const file = out.log.file;
      if (file !== null && file !== undefined && file !== '' && (typeof file !== 'string' || file.length > 1024 || !LOG_FILE.test(file))) {
        out.log = { ...out.log, file: before.log?.file ?? null };
      }
    }
  }

  // OBS: the server only starts with a strong key.
  if (isObj(out.obs) && out.obs.enabled === true && !OBS_KEY.test(String(out.obs.key || ''))) {
    out.obs = { ...out.obs, enabled: false };
  }

  // Booleans the main process reads with === true stay real booleans.
  if (isObj(out.price) && out.price.keepSignedIn !== undefined) out.price = { ...out.price, keepSignedIn: out.price.keepSignedIn === true };
  if (isObj(out.channel) && out.channel.liveStatus !== undefined) out.channel = { ...out.channel, liveStatus: out.channel.liveStatus !== false };

  // The PoB folder is a plain path (whether it may run is decided by PobTrust).
  if (isObj(out.pob) && out.pob.pobPath !== undefined && (typeof out.pob.pobPath !== 'string' || out.pob.pobPath.length > 1024)) {
    out.pob = { ...out.pob, pobPath: before.pob?.pobPath ?? '' };
  }
  return out;
}

// --- secrets in logs ----------------------------------------------------------------------------

const SECRET_COOKIES = 'POESESSID|cf_clearance|__cf_bm|_cfuvid|PHPSESSID';
const REDACTIONS = [
  // name=value inside a Cookie/Set-Cookie header or any string.
  [new RegExp(`\\b(${SECRET_COOKIES})(\\s*[=:]\\s*)(\\\\?["']?)[^;,\\s"'\\\\]+`, 'gi'), '$1$2$3[redacted]'],
  // JSON keys holding a cookie or token: "POESESSID":"...", "hideout_token":"...", "token":"...".
  [new RegExp(`(\\\\?"(?:${SECRET_COOKIES}|[a-z_]*token|cookie|authorization)\\\\?"\\s*:\\s*\\\\?")[^"\\\\]*`, 'gi'), '$1[redacted]'],
  // Raw headers.
  [/\b((?:set-)?cookie|authorization)(\s*:\s*)[^\r\n"]+/gi, '$1$2[redacted]'],
  // Signed one-shot tokens in trade URLs (live fetch batches, hideout travel).
  [/(\/api\/trade2\/(?:fetch|whisper)\/)[A-Za-z0-9._~+/=-]{40,}/gi, '$1[redacted]'],
];

/** Removes session cookies and signed tokens from a log line (logs are sent for support). */
function redactSecrets(line) {
  let out = String(line);
  for (const [re, to] of REDACTIONS) out = out.replace(re, to);
  return out;
}

// --- live search socket -------------------------------------------------------------------------

const LIVE_ORIGIN = 'wss://www.pathofexile.com';
const LIVE_PATH = '/api/trade2/live/';
// Only what the site needs on the socket: the session and Cloudflare's cookies.
const isLiveCookie = (name) => name === 'POESESSID' || /^(cf_|__cf|_cf)/i.test(name);

function assertLiveSocketUrl(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    throw new Error('live socket: invalid URL');
  }
  if (u.origin !== LIVE_ORIGIN || !u.pathname.startsWith(LIVE_PATH)) throw new Error('live socket: unexpected address');
  return u.toString();
}

function liveCookieHeader(cookies, now = Date.now()) {
  return (cookies || [])
    .filter((c) => c && isLiveCookie(String(c.name)) && !(c.expirationDate && c.expirationDate * 1000 <= now))
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
}

// --- trade session lifetime ---------------------------------------------------------------------

const DAY_S = 24 * 60 * 60;
/** "Keep me signed in": each renewal lasts this long... */
const KEEP_RENEW_S = 7 * DAY_S;
/** ...and never past this long after the sign-in itself. */
const KEEP_MAX_S = 14 * DAY_S;

/**
 * When the saved session cookie should expire, in seconds since epoch.
 * Returns null when it must stay a session cookie (gone when the app closes).
 */
function sessionExpiry({ keep, loginAt, nowS }) {
  if (!keep) return null;
  const start = Number(loginAt) > 0 ? Math.floor(Number(loginAt)) : nowS;
  const cap = start + KEEP_MAX_S;
  if (nowS >= cap) return 0; // already past the cap: drop it
  return Math.min(nowS + KEEP_RENEW_S, cap);
}

module.exports = {
  isAllowedNavigation,
  isTrustedSender,
  MAIN_WINDOW_ONLY,
  sanitizeConfig,
  stripTestEnv,
  TEST_ENV,
  redactSecrets,
  assertLiveSocketUrl,
  liveCookieHeader,
  sessionExpiry,
  KEEP_RENEW_S,
  KEEP_MAX_S,
};
