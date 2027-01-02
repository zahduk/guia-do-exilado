// Services tab Worker (Discord login, characters, services, requests, vouches) and the guides and builds sent from the app.
// Secrets live only in the Cloudflare dashboard.
// One file on purpose: it is pasted into the dashboard editor, with no build step.

const API = 'https://discord.com/api/v10';
const MAX_BODY = 4096;
const MAX_DISCORD_BODY = 65536;
const MINUTE = 60e3;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const STATE_TTL = 10 * MINUTE;
const SESSION_TTL = 30 * DAY;
const SERVICE_TTL = 7 * DAY;
const CODE_TTL = 30 * MINUTE;
const VOUCH_MIN = 15 * MINUTE;
const VOUCH_MAX = 14 * DAY;
const MAX_LINKS = 3;
// Active listings per person, by kind.
const MAX_ACTIVE = { service: 2, sell: 4 };
const LIST_MAX = 100;
const LIST_CACHE_MS = 60e3;
// The same person rates the same provider once in this time.
const VOUCH_REPEAT = DAY;
// How long a card Discord refuses to delete is still tried.
const CARD_QUEUE_TTL = 7 * DAY;
// Logins started in the last STATE_TTL; above this /oauth/start answers 429 instead of writing.
const MAX_OPEN_STATES = 2000;
// Voters need a verified character or a Discord account at least this old.
const MIN_VOTER_AGE = 90 * DAY;
// Counted vouches one provider can receive in a rolling day: slows down a farm of alts.
const MAX_VOUCHES_PER_DAY = 8;
const INTERACTION_SKEW_S = 300;
const DEFAULT_BASE = 'https://guia-servicos.zahduk.workers.dev';
// Matches the 60 s period of the [[ratelimits]] bindings.
const RETRY_AFTER_S = 60;
const LEAGUE_TTL = 60e3;
const EDGE_MAX_AGE_S = 60;
const DISCORD_TIMEOUT_MS = 5000;
// Discord may create the card and answer late: giving up early would lose its id, and nobody could delete it.
const POST_TIMEOUT_MS = 20e3;
// Longest pause asked by Discord that is worth waiting for. A card not deleted is tried again every day; a role or a message is not.
const MAX_RETRY_WAIT_S = 5;
const MAX_LAST_CHANCE_WAIT_S = 12;
// Discord asks bots to say who they are.
const BOT_AGENT = 'DiscordBot (https://github.com/zahduk/guia-do-exilado, 1.0)';
const VERIFIER_COOKIE = 'gde_v';
const DAILY = { service: 10, renew: 10, request: 20, vouch: 20, link: 5, login: 30, content: 20 };
const KINDS = ['service', 'sell'];
const SERVICE_TYPES = ['ascendancy', 'boss', 'atlas', 'maps', 'campaign', 'craft', 'other'];
const BULK_TYPES = ['abyss', 'gold', 'bases', 'expedition', 'relic', 'fragment', 'gem', 'tablet', 'trial', 'waystone', 'other'];
const CURRENCIES = { exalted: 'Exalted', chaos: 'Chaos', divine: 'Divine', mirror: 'Mirror' };
const ETAS = ['15m', '30m', '1h', 'deal'];
const CURRENCY_IMAGES = {
  exalted: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lBZGRNb2RUb1JhcmUiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/ad7c366789/CurrencyAddModToRare.png',
  chaos: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lSZXJvbGxSYXJlIiwic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/c0ca392a78/CurrencyRerollRare.png',
  divine: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lNb2RWYWx1ZXMiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/2986e220b3/CurrencyModValues.png',
  mirror: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lEdXBsaWNhdGUiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/26bc31680e/CurrencyDuplicate.png',
};
const TYPE_LABELS = {
  ascendancy: 'Ascensão',
  boss: 'Chefes',
  atlas: 'Atlas',
  maps: 'Mapas',
  campaign: 'Campanha',
  craft: 'Craft',
  abyss: 'Abismo',
  gold: 'Raros por ouro',
  bases: 'Bases',
  expedition: 'Expedição',
  relic: 'Relíquias',
  fragment: 'Fragmentos',
  gem: 'Gemas',
  tablet: 'Tábuas',
  trial: 'Chaves de provação',
  waystone: 'Waystones',
  other: 'Outros',
};
const ETA_LABELS = { '15m': 'Até 15 min', '30m': 'Até 30 min', '1h': 'Até 1 hora', deal: 'A combinar' };
const TIER_LABELS = { bronze: '🥉 Bronze', silver: '🥈 Prata', gold: '🥇 Ouro', platinum: '💎 Platina' };
const EMBED_COLOR = 0xc47a3a;
const MAX_AMOUNT = 1e6;
const MAX_QTY = 100000;
const TIERS = [
  ['platinum', 100, 'ROLE_PLATINUM'],
  ['gold', 40, 'ROLE_GOLD'],
  ['silver', 15, 'ROLE_SILVER'],
  ['bronze', 5, 'ROLE_BRONZE'],
];
const STATUS = { bad_input: 400, login: 401, banned: 403, not_found: 404, taken: 409, limit: 409, full_service: 409, full_sell: 409, too_soon: 409, young: 409, not_verified: 409, self: 409, already: 409, verified: 409, busy: 429, closed: 403, owner: 403, changed: 409, full_content: 409, discord: 502, server: 500 };
const RE = {
  // Some invisible characters count as letters: "Name" and "Name" + one of them would be two people.
  character: /^(?!.*\p{Default_Ignorable_Code_Point})[\p{L}\p{N}_]{3,23}$/u,
  account: /^[^#\s\p{Default_Ignorable_Code_Point}]{1,32}#\d{4}$/u,
  // Words separated by single spaces, starting with a letter or digit.
  league: /^(?=.{2,40}$)[\p{L}\p{N}][\p{L}\p{N}'\-]*(?: [\p{L}\p{N}'\-]+)*$/u,
  token: /^[A-Za-z0-9_-]{43}$/,
  snowflake: /^\d{17,20}$/,
};
// Same list as main/src/services/services-model.cjs.
// "T15.Me passa" is two sentences: an everyday word with a capital after the dot is not an address.
const LINK_RE =
  /https?:|[a-z][a-z0-9+-]*:\/\/|www\.|discord\s*\.\s*(?:gg|com|io)|bit\s*\.\s*ly|(?<![\p{L}\p{N}'’])t\s*\.\s*me(?![\p{L}\p{N}])|@(?:everyone|here)\b|(?<=\p{L}[\p{L}\p{N}_-]*)\.(?!(?-i:Me|To|Us|De|Top|Live|Online|Link|Shop|Store|Click|Fun|Pro|Ai)(?![\p{L}\p{N}/?#]|:\d))(?:com|net|org|gg|io|ly|me|br|xyz|co|app|shop|store|site|link|tv|info|ru|cn|top|live|online|club|dev|us|uk|to|cc|biz|gl|ws|sh|pw|click|icu|vip|fun|pro|ai|de)(?![\p{L}\p{N}])/iu;
// Zero-width and bidi marks too: they can hide a link inside a title.
const CONTROL_RE = /[\p{Cc}\u200b-\u200f\u202a-\u202e\u2066-\u2069]/gu;
const enc = new TextEncoder();

class ApiError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}
function fail(code, status = STATUS[code] || 400) {
  throw new ApiError(code, status);
}

// ---------- small helpers ----------

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });
}

function withHeaders(res, headers) {
  for (const [k, v] of Object.entries(headers)) res.headers.set(k, v);
  return res;
}

function redirect(location, headers = {}) {
  return new Response(null, { status: 302, headers: { location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', ...headers } });
}

function cookieOf(request, name) {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
// Discord IDs carry their creation time (ms since the 2015 Discord epoch, top 42 bits).
const snowflakeTime = (id) => Number(BigInt(id) >> 22n) + 1420070400000;
async function sha256(text) {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text))));
}
function hexBytes(hex) {
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) return null;
  return Uint8Array.from(hex.match(/../g), (x) => parseInt(x, 16));
}
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const isConstraint = (err) => /constraint/i.test(String(err && err.message));

// One IPv6 user usually owns a whole /64, so keying by the full address lets one machine rotate through billions.
function ipBucket(raw) {
  const ip = String(raw || '').trim().toLowerCase();
  if (!ip.includes(':')) return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip) ? ip : 'unknown';
  const v4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (v4) return v4[1];
  const halves = ip.split('::');
  if (halves.length > 2) return 'unknown';
  const parts = (h) => (h ? h.split(':') : []);
  const head = parts(halves[0]);
  const tail = halves.length === 2 ? parts(halves[1]) : [];
  const fill = 8 - head.length - tail.length;
  if (fill < 0 || (halves.length === 1 && fill !== 0)) return 'unknown';
  const all = [...head, ...Array(fill).fill('0'), ...tail];
  if (!all.every((h) => /^[0-9a-f]{1,4}$/.test(h))) return 'unknown';
  return `${all.slice(0, 4).map((h) => h.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

const missingColumn = (err) => /no such column|has no column/i.test(String(err && err.message));
const POST_COLS = ', post_channel, post_message';

// The Worker may be pasted before migrate-005 adds these columns; everything that deletes ads must keep working.
async function withNewCols(run, cols) {
  try {
    return await run(cols);
  } catch (err) {
    if (!missingColumn(err)) throw err;
    return run('');
  }
}

const clientBucket = (request) => ipBucket(request.headers.get('cf-connecting-ip'));

// Bindings are optional: the Worker is pasted in the dashboard and may run before they are added.
async function rateLimit(binding, key) {
  if (!binding || typeof binding.limit !== 'function') return;
  let ok = true;
  try {
    ok = (await binding.limit({ key })).success !== false;
  } catch (err) {
    console.error(`rate limit failed: ${err && err.message}`);
  }
  if (!ok) fail('busy');
}

async function readBody(request, max) {
  if (Number(request.headers.get('content-length') || 0) > max) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(size);
  let off = 0;
  for (const ch of chunks) {
    buf.set(ch, off);
    off += ch.byteLength;
  }
  return new TextDecoder().decode(buf);
}

async function readJson(request, max = MAX_BODY) {
  const text = await readBody(request, max);
  if (text == null) fail('bad_input');
  let value;
  try {
    value = JSON.parse(text || '{}');
  } catch {
    fail('bad_input');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('bad_input');
  return value;
}

// ---------- validation ----------

function field(value, re) {
  if (typeof value !== 'string' || value.length > 200) fail('bad_input');
  const s = value.normalize('NFC').trim();
  if (!re.test(s)) fail('bad_input');
  return s;
}

// What the reader or the browser ends up with: no invisible characters, look-alike dots as dots.
const folded = (s) => s.normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu, '').replaceAll('。', '.');

function cleanText(value, min, max) {
  if (value == null) value = '';
  if (typeof value !== 'string' || value.length > 2000) fail('bad_input');
  const s = value.normalize('NFC').replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim();
  const len = [...s].length;
  // Both forms: folding turns ™ into the letters TM, which would hide the end of an address.
  if (len < min || len > max || LINK_RE.test(s) || LINK_RE.test(folded(s)) || /^[/@]/.test(s)) fail('bad_input');
  return s;
}

function intId(value) {
  const n = typeof value === 'string' && /^\d{1,15}$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(n) || n < 1) fail('bad_input');
  return n;
}

const absent = (v) => v === undefined || v === null;
const blank = (v) => absent(v) || v === '';

function intIn(value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) fail('bad_input');
  return value;
}

function amountOf(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > MAX_AMOUNT) fail('bad_input');
  // Float error of value * 100 stays far below 1e-6 up to MAX_AMOUNT.
  if (Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) fail('bad_input');
  return Math.round(value * 100) / 100;
}

// All four or none: a partial schedule cannot be shown in the viewer's time zone.
function scheduleOf(input, required) {
  const parts = [input.days, input.fromMin, input.toMin, input.tz];
  if (parts.every(absent)) {
    if (required) fail('bad_input');
    return { days: null, fromMin: null, toMin: null, tz: null };
  }
  return { days: intIn(input.days, 1, 127), fromMin: intIn(input.fromMin, 0, 1439), toMin: intIn(input.toMin, 0, 1439), tz: intIn(input.tz, -720, 840) };
}

function adOf(input, fromApp) {
  const kind = input.kind;
  if (!KINDS.includes(kind)) fail('bad_input');
  const service = kind === 'service';
  if (!(service ? SERVICE_TYPES : BULK_TYPES).includes(input.type)) fail('bad_input');
  if (typeof input.currency !== 'string' || !Object.hasOwn(CURRENCIES, input.currency)) fail('bad_input');
  const ad = {
    kind,
    type: input.type,
    title: cleanText(input.title, 3, 60),
    amount: amountOf(input.amount),
    currency: input.currency,
    details: cleanText(input.details, 0, 300),
    ...scheduleOf(input, fromApp),
  };
  if (service) {
    if (!absent(input.qty) || !absent(input.minQty)) fail('bad_input');
    if (!blank(input.eta) && !ETAS.includes(input.eta)) fail('bad_input');
    return { ...ad, qty: null, minQty: null, eta: blank(input.eta) ? null : input.eta, needs: cleanText(input.needs, 0, 80) };
  }
  if (!blank(input.eta) || !blank(input.needs)) fail('bad_input');
  const qty = intIn(input.qty, 1, MAX_QTY);
  const minQty = absent(input.minQty) ? 1 : intIn(input.minQty, 1, qty);
  return { ...ad, qty, minQty, eta: null, needs: null };
}

function displayName(u) {
  const s = String((u && (u.global_name || u.username)) || 'user').replace(CONTROL_RE, '').trim();
  return [...s].slice(0, 32).join('') || 'user';
}

// ---------- reputation and shapes ----------

// Kept on users so lists never scan vouches. Each voter counts once per provider: their latest vouch.
// Recomputed for the users whose ids are in the bound JSON array.
const REP_RECOMPUTE =
  'UPDATE users SET (rep_total, rep_good, rep_sum) = (SELECT COUNT(*), COALESCE(SUM(v.stars >= 4), 0), COALESCE(SUM(v.stars), 0) FROM vouches v ' +
  'WHERE v.provider_id = users.discord_id AND v.request_id = (SELECT w.request_id FROM vouches w WHERE w.provider_id = v.provider_id AND w.voter_id = v.voter_id ' +
  'ORDER BY w.created_at DESC, w.request_id DESC LIMIT 1)) WHERE discord_id IN (SELECT value FROM json_each(?))';

function toRep(row) {
  const count = Number((row && row.rep_good) || 0);
  const total = Number((row && row.rep_total) || 0);
  const tier = (TIERS.find(([, min]) => count >= min) || ['none'])[0];
  const average = total >= 3 ? Math.round((Number(row.rep_sum) / total) * 10) / 10 : null;
  return { count, average, tier, total };
}

const repStmt = (c, id) => c.env.DB.prepare('SELECT rep_total, rep_good, rep_sum FROM users WHERE discord_id = ?').bind(id);

async function repOf(c, id) {
  return toRep(await repStmt(c, id).first());
}

const linkOut = (r) => ({
  id: r.id,
  character: r.character,
  account: r.account,
  league: r.league,
  verified: r.verified_at != null,
  verifiedAt: r.verified_at ?? null,
});

const SERVICE_COLS = 'id, kind, type, title, amount, currency, qty, min_qty, eta, needs, days, from_min, to_min, tz, details, league, created_at, expires_at';
const SERVICE_SELECT =
  `SELECT ${SERVICE_COLS.replace(/(\w+)/g, 's.$1')}, l.character, l.verified_at, ` +
  'u.discord_id AS owner_id, u.name AS owner_name, u.rep_total, u.rep_good, u.rep_sum ' +
  'FROM services s JOIN links l ON l.id = s.link_id JOIN users u ON u.discord_id = s.discord_id';

const serviceOut = (r, rep = toRep(r)) => ({
  id: r.id,
  kind: r.kind,
  type: r.type,
  title: r.title,
  amount: r.amount,
  currency: r.currency,
  qty: r.qty ?? null,
  minQty: r.min_qty ?? null,
  eta: r.eta ?? null,
  needs: r.needs ?? null,
  details: r.details,
  schedule: r.days == null ? null : { days: r.days, fromMin: r.from_min, toMin: r.to_min, tz: r.tz },
  league: r.league,
  character: r.character,
  verified: r.verified_at != null,
  owner: { id: r.owner_id, name: r.owner_name },
  rep,
  createdAt: r.created_at,
  expiresAt: r.expires_at,
});

// svc_kind comes from the joined ad; once the ad is gone, only sales carry a qty.
const requestKind = (r) => ((r.svc_kind ?? (r.qty == null ? 'service' : 'sell')) === 'sell' ? 'sale' : 'service');

function requestOut(r, now) {
  const age = now - r.created_at;
  const vouched = !!r.vouched;
  // On any request, in the last VOUCH_REPEAT: another rating would be refused.
  const ratedSeller = !!r.rated_seller;
  return {
    id: r.id,
    serviceId: r.service_id,
    kind: requestKind(r),
    character: r.character,
    title: r.title,
    qty: r.qty ?? null,
    createdAt: r.created_at,
    canVouch: !vouched && !ratedSeller && age >= VOUCH_MIN && age <= VOUCH_MAX,
    vouched,
    ratedSeller,
  };
}

const recentVouch = (c, providerId, voterId) =>
  c.env.DB.prepare('SELECT 1 AS x FROM vouches WHERE provider_id = ? AND voter_id = ? AND created_at > ? LIMIT 1').bind(providerId, voterId, c.now - VOUCH_REPEAT);

// ---------- limits and auth ----------

async function useLimit(c, userId, kind) {
  const row = await c.env.DB.prepare(
    'INSERT INTO limits (discord_id, day, kind, count) VALUES (?, ?, ?, 1) ' +
      'ON CONFLICT (discord_id, day, kind) DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count',
  )
    .bind(userId, utcDay(c.now), kind, DAILY[kind])
    .first();
  // No row: the day's limit was already reached, and nothing was written.
  if (!row) fail('limit', 429);
}

async function sessionUser(c, request) {
  const m = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') || '');
  if (!m) fail('login');
  const tokenHash = await sha256(m[1]);
  const user = await c.env.DB.prepare(
    'SELECT u.discord_id AS id, u.name, u.status FROM sessions s JOIN users u ON u.discord_id = s.discord_id WHERE s.token_hash = ? AND s.expires_at > ?',
  )
    .bind(tokenHash, c.now)
    .first();
  if (!user) fail('login');
  return { ...user, tokenHash };
}

function writer(user) {
  if (user.status !== 'ok') fail('banned');
  return user;
}

// ---------- Discord REST ----------

async function discordApi(env, method, path, body) {
  if (!env.DISCORD_BOT_TOKEN) return null;
  try {
    const res = await fetch(API + path, {
      method,
      headers: { authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'user-agent': BOT_AGENT, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(method === 'POST' ? POST_TIMEOUT_MS : DISCORD_TIMEOUT_MS),
    });
    // 404 means "not a member of the server", which is expected for many users.
    if (!res.ok && res.status !== 404) console.error(`discord ${method} ${path.split('/')[1]} -> ${res.status}`);
    return res;
  } catch (err) {
    console.error(`discord ${method} failed: ${err && err.message}`);
    return null;
  }
}

const pause = (s) => new Promise((done) => setTimeout(done, s * 1000));

// Seconds Discord asked to wait, or 0 when it did not ask or asked for more than `max`.
function shortWait(res, max) {
  const s = res && res.status === 429 ? Number(res.headers.get('retry-after')) : 0;
  return s > 0 && s <= max ? s : 0;
}

// For what nothing tries again later: a role left on a banned player, a rating never posted. Always runs after the player got the answer.
// Cloudflare stops that work about 30 s after the answer: two of these never run one after the other.
async function discordSure(env, method, path, body) {
  let res = await discordApi(env, method, path, body);
  for (let tries = 2; tries > 0; tries--) {
    const wait = shortWait(res, MAX_LAST_CHANCE_WAIT_S);
    if (!wait) break;
    await pause(wait);
    res = await discordApi(env, method, path, body);
  }
  return res;
}

async function setRole(env, userId, roleVar, on) {
  const roleId = env[roleVar];
  if (!roleId || !env.GUILD_ID) return;
  await discordSure(env, on ? 'PUT' : 'DELETE', `/guilds/${env.GUILD_ID}/members/${userId}/roles/${roleId}`);
}

// Returns the posted message id, or null.
async function postMessage(env, channelId, message) {
  if (!channelId) return null;
  const payload = typeof message === 'string' ? { content: message } : message;
  const res = await discordSure(env, 'POST', `/channels/${channelId}/messages`, { ...payload, allowed_mentions: { parse: [] } });
  if (!res || res.status !== 200) return null;
  try {
    const id = String((await res.json()).id || '');
    return RE.snowflake.test(id) ? id : null;
  } catch {
    return null;
  }
}

// Cards Discord did not delete wait in `limits` (discord_id = this key, count = tries), with nothing about the player.
const CARD = 'card:';
const cardKey = (r) => `${CARD}${r.post_channel}/messages/${r.post_message}`;
// 404: someone already deleted it.
const isGone = (res) => !!res && (res.ok || res.status === 404);

// Tries once more when Discord asks for a short pause; budget.calls caps the calls.
async function deleteCard(env, key, budget = { calls: 2 }) {
  const send = () => {
    budget.calls--;
    return discordApi(env, 'DELETE', `/channels/${key.slice(CARD.length)}`);
  };
  const res = await send();
  const wait = shortWait(res, MAX_RETRY_WAIT_S);
  if (!wait || budget.calls < 1) return res;
  await pause(wait);
  return send();
}

async function deleteCards(env, keys, now) {
  const left = [];
  await Promise.all(keys.map(async (key) => isGone(await deleteCard(env, key)) || left.push(key)));
  if (!left.length) return;
  await env.DB.prepare("INSERT OR IGNORE INTO limits (discord_id, day, kind, count) SELECT value, ?, 'card', 0 FROM json_each(?)")
    .bind(utcDay(now + CARD_QUEUE_TTL), JSON.stringify(left))
    .run();
}

// The card goes with the ad, whoever takes it down: it names the player, and a later "Pedir" click would only find nothing.
function deletePosts(c, rows) {
  const keys = rows.filter((r) => r.post_channel && r.post_message).map(cardKey);
  if (keys.length) c.ctx.waitUntil(deleteCards(c.env, keys, c.now));
}

async function postAd(c, channel, service) {
  const messageId = await postMessage(c.env, channel, serviceMessage(service, c.now));
  if (!messageId) return;
  try {
    const saved = await c.env.DB.prepare('UPDATE services SET post_channel = ?, post_message = ? WHERE id = ?').bind(channel, messageId, service.id).run();
    // The ad was deleted while its card was on the way.
    if (saved.meta && !saved.meta.changes) await deleteCards(c.env, [cardKey({ post_channel: channel, post_message: messageId })], c.now);
  } catch (err) {
    console.error(`post id not saved: ${err && err.message}`);
  }
}

// `<` too, so a title cannot render as a mention, channel or emoji in the post.
const md = (s) => String(s).replace(/[\\*_~`|>#<[\]]/g, '\\$&');

const priceText = (s) => `${s.amount} ${CURRENCIES[s.currency]}`;
const DAY_NAMES = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function utcLabel(tz) {
  const a = Math.abs(tz);
  const m = a % 60;
  return `UTC${tz < 0 ? '-' : '+'}${Math.floor(a / 60)}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}

// Discord shows <t:…:t> in each reader's own clock.
function scheduleText(sch, now) {
  const on = DAY_NAMES.filter((_, i) => sch.days & (1 << i));
  const days = on.length === 7 ? 'Todo dia' : on.join(' ');
  if (sch.fromMin === sch.toMin) return `${days}\nDia todo (${utcLabel(sch.tz)})`;
  const dayStart = Math.floor((now + sch.tz * MINUTE) / DAY) * DAY - sch.tz * MINUTE;
  const from = dayStart + sch.fromMin * MINUTE;
  const to = dayStart + sch.toMin * MINUTE + (sch.toMin < sch.fromMin ? DAY : 0);
  return `${days}\n<t:${Math.floor(from / 1000)}:t>–<t:${Math.floor(to / 1000)}:t>`;
}

const fmtNum = (n) => String(Math.round(n * 100) / 100);

function repText(rep) {
  if (!rep.total) return 'Novo';
  if (!rep.count && rep.average == null) return `${rep.total} ${rep.total === 1 ? 'avaliação' : 'avaliações'}, ainda sem média`;
  const avg = rep.average == null ? '' : ` ${'★'.repeat(Math.round(rep.average))} ${rep.average}`;
  const tier = TIER_LABELS[rep.tier] ? `\n${TIER_LABELS[rep.tier]}` : '';
  return `${rep.count} ${rep.count === 1 ? 'avaliação boa' : 'avaliações boas'}${avg}${tier}`;
}

// Channel post: a card with the price picture and a button that records the request (needed to rate later).
function serviceMessage(s, now) {
  const cur = CURRENCIES[s.currency];
  const service = s.kind === 'service';
  const fields = [];
  const add = (name, value, inline = true) => fields.push({ name, value: String(value).slice(0, 1024), inline });
  if (service) {
    add('Preço', `**${fmtNum(s.amount)}** ${cur}`);
    if (s.eta) add('Prazo', ETA_LABELS[s.eta]);
  } else {
    add('Por unidade', `**${fmtNum(s.amount)}** ${cur}`);
    add('Estoque', `${s.qty} (mín. ${s.minQty})`);
    add('Lote inteiro', `${fmtNum(s.amount * s.qty)} ${cur}`);
  }
  if (s.needs) add('Precisa de', md(s.needs), false);
  if (s.schedule) add('Horário', scheduleText(s.schedule, now));
  add(service ? 'Jogador' : 'Vendedor', `${md(s.character)}\n<@${s.owner.id}>`);
  add('Reputação', repText(s.rep));
  const embed = {
    color: EMBED_COLOR,
    author: { name: `${service ? 'Serviço' : 'Venda'} — ${TYPE_LABELS[s.type] || s.type}` },
    title: md(s.title).slice(0, 256),
    description: s.details ? md(s.details).slice(0, 1000) : undefined,
    thumbnail: { url: CURRENCY_IMAGES[s.currency] },
    fields,
    footer: { text: `${s.league} · ID ${s.id}` },
    timestamp: new Date(s.createdAt).toISOString(),
  };
  const button = { type: 2, style: 1, label: 'Pedir', emoji: { name: '💬' }, custom_id: `ask:${s.id}` };
  return { embeds: [embed], components: [{ type: 1, components: [button] }] };
}

const VOUCH_COLORS = [0xb54a3a, 0xb54a3a, 0xc9893a, 0xc9a23a, 0x6fa84a, 0x4fae6a];

async function afterVouch(env, v, before, after) {
  const stars = '★'.repeat(v.stars) + '☆'.repeat(5 - v.stars);
  const up = TIER_LABELS[after.tier] && after.tier !== before.tier ? `\n🎉 Subiu para **${TIER_LABELS[after.tier]}**` : '';
  const embed = {
    color: VOUCH_COLORS[v.stars],
    description: `<@${v.voterId}> avaliou <@${v.providerId}>\n**${stars}** · ${md(v.title)}${v.text ? `\n> ${md(v.text)}` : ''}${up}`,
    footer: { text: `Reputação: ${repText(after).replace(/\n/g, ' · ')} · ID ${v.id}` },
    timestamp: new Date().toISOString(),
  };
  await Promise.all([postMessage(env, env.CHANNEL_VOUCHES, { embeds: [embed] }), syncTier(env, v.providerId, before.tier, after.tier)]);
}

async function syncTier(env, userId, oldTier, newTier) {
  if (oldTier === newTier) return;
  // A blocked account has no roles: staff cleaning its fake ratings must not hand it a lower one.
  const user = await env.DB.prepare('SELECT status FROM users WHERE discord_id = ?').bind(userId).first();
  if (!user || user.status !== 'ok') return;
  const oldRole = TIERS.find(([t]) => t === oldTier);
  const newRole = TIERS.find(([t]) => t === newTier);
  await Promise.all([oldRole && setRole(env, userId, oldRole[2], false), newRole && setRole(env, userId, newRole[2], true)]);
}

const userRoles = (env, id, on, vars) => Promise.all(vars.map((r) => setRole(env, id, r, on)));
const ALL_ROLES = ['ROLE_LINKED', 'ROLE_VERIFIED', ...TIERS.map((t) => t[2])];

// The role says staff checked one of their characters: it goes with the last checked one.
async function dropVerifiedRole(c, userId) {
  const left = await c.env.DB.prepare('SELECT 1 AS ok FROM links WHERE discord_id = ? AND verified_at IS NOT NULL LIMIT 1').bind(userId).first();
  if (!left) await setRole(c.env, userId, 'ROLE_VERIFIED', false);
}

// ---------- list cache ----------

// Per-isolate copy that writes can clear. The edge copy (caches.default) is per data center and only for anonymous reads;
// the app always gets no-store, so its own HTTP cache never hides a player's change.
const listMemo = new Map();

// On Discord the player types the league: "standard" and "Standard" are one list.
const leagueKey = (league) => league.toLowerCase();
// With more spellings than are read, the list depends on the one asked for: `exact` keeps it apart.
const memoKey = (league, kind, exact = false) => `${kind}\n${leagueKey(league)}${exact ? `\n${league}` : ''}`;
// One canonical URL per list, so reordered or extra query parameters cannot dodge the edge copy.
const edgeKey = (c, league, kind, exact = false) =>
  new Request(`${c.origin}/v1/services?kind=${kind}&league=${encodeURIComponent(leagueKey(league))}${exact ? `&as=${encodeURIComponent(league)}` : ''}`);
const edgeCache = () => (typeof caches !== 'undefined' && caches.default) || null;

// Without a kind every list of that league goes (link moves and deletions touch all kinds).
// The edge delete only reaches this data center; others may serve their copy for up to 60 s.
function invalidate(c, league, kind) {
  const edge = edgeCache();
  for (const k of kind ? [kind] : KINDS) {
    const key = memoKey(league, k);
    for (const saved of [...listMemo.keys()]) if (saved === key || saved.startsWith(`${key}\n`)) listMemo.delete(saved);
    if (edge && c.origin) for (const exact of [false, true]) c.ctx.waitUntil(edge.delete(edgeKey(c, league, k, exact)).catch(() => false));
  }
}

// Leagues with live ads, refreshed once a minute: a made-up league answers empty without reaching D1.
let leagueMemo = { until: 0, set: new Set() };

function noteLeague(league) {
  leagueMemo.set.add(league);
}

// The spellings of this league in those ads: the asked one, then the most used. Anyone can invent spellings, so only a few are read.
const MAX_SPELLINGS = 10;
async function spellingsOf(c, league) {
  const allowed = String(c.env.LEAGUES || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowed.length && !allowed.includes(league)) fail('bad_input');
  if (leagueMemo.until <= c.now) {
    const rows = await c.env.DB.prepare('SELECT league, COUNT(*) AS n FROM services WHERE expires_at > ? GROUP BY league ORDER BY n DESC LIMIT 500').bind(c.now).all();
    leagueMemo = { until: c.now + LEAGUE_TTL, set: new Set(rows.results.map((r) => r.league)) };
  }
  const same = [...leagueMemo.set].filter((l) => leagueKey(l) === leagueKey(league));
  const names = same.sort((a, b) => Number(b === league) - Number(a === league)).slice(0, MAX_SPELLINGS);
  return { names, exact: same.length > names.length };
}

const listResponse = (body, cacheControl = 'no-store') =>
  new Response(body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cacheControl, 'x-content-type-options': 'nosniff' } });

async function listServices(c, request, url) {
  const league = field(url.searchParams.get('league') || '', RE.league);
  const kind = url.searchParams.get('kind') || 'service';
  if (!KINDS.includes(kind)) fail('bad_input');
  // The list is the same for everyone; a request that carries credentials is still kept out of the shared copy.
  const edge = !request.headers.has('authorization') && !request.headers.has('cookie') ? edgeCache() : null;
  const copyOf = async (exact) => {
    const memo = listMemo.get(memoKey(league, kind, exact));
    if (memo && memo.until > c.now) return memo.body;
    try {
      return (await (await edge?.match(edgeKey(c, league, kind, exact)))?.text()) ?? null;
    } catch (err) {
      console.error(`edge cache read failed: ${err && err.message}`);
      return null;
    }
  };
  const shared = await copyOf(false);
  if (shared != null) return listResponse(shared);
  const { names, exact } = await spellingsOf(c, league);
  if (!names.length) return listResponse(JSON.stringify({ services: [], at: c.now }));
  const own = exact ? await copyOf(true) : null;
  if (own != null) return listResponse(own);
  // One query per spelling: with several in one, the index no longer gives the order and every ad of the league is read.
  const lists = await c.env.DB.batch(
    names.map((l) =>
      c.env.DB.prepare(
        `${SERVICE_SELECT} WHERE s.league = ? AND s.kind = ? AND s.expires_at > ? AND u.status = 'ok' AND l.verified_at IS NOT NULL ORDER BY s.expires_at DESC LIMIT ${LIST_MAX}`,
      ).bind(l, kind, c.now),
    ),
  );
  const rows = lists.flatMap((l) => l.results).sort((a, b) => b.expires_at - a.expires_at).slice(0, LIST_MAX);
  const body = JSON.stringify({ services: rows.map((r) => serviceOut(r)), at: c.now });
  if (listMemo.size >= 192) listMemo.delete(listMemo.keys().next().value);
  listMemo.set(memoKey(league, kind, exact), { until: c.now + LIST_CACHE_MS, body });
  if (edge) c.ctx.waitUntil(edge.put(edgeKey(c, league, kind, exact), listResponse(body, `public, max-age=${EDGE_MAX_AGE_S}`)).catch(() => {}));
  return listResponse(body);
}

// ---------- core actions (shared by the app API and Discord commands) ----------

async function addLink(c, user, input) {
  writer(user);
  const character = field(input.character, RE.character);
  const account = field(input.account, RE.account);
  const league = field(input.league, RE.league);
  const key = character.toLowerCase();
  const DB = c.env.DB;
  const existing = await DB.prepare('SELECT id, discord_id, league, account, verified_at FROM links WHERE character_key = ?').bind(key).first();
  if (existing && existing.discord_id !== user.id) fail('taken');
  if (!existing) {
    const { n } = await DB.prepare('SELECT COUNT(*) AS n FROM links WHERE discord_id = ?').bind(user.id).first();
    if (n >= MAX_LINKS) fail('limit');
  }
  await useLimit(c, user.id, 'link');
  if (existing) {
    // A new account name means the old check no longer proves anything; its services follow it to the new league.
    const [links] = await DB.batch([
      DB.prepare(
        'UPDATE links SET character = ?, account = ?, league = ?, verified_at = CASE WHEN account = ? THEN verified_at END, ' +
          'verified_by = CASE WHEN account = ? THEN verified_by END WHERE id = ? AND discord_id = ? RETURNING id, character, account, league, verified_at',
      ).bind(character, account, league, account, account, existing.id, user.id),
      DB.prepare('UPDATE services SET league = ? WHERE link_id = ? AND discord_id = ? AND league <> ?').bind(league, existing.id, user.id, league),
    ]);
    // Staff gave it to its real owner meanwhile.
    if (!links.results.length) fail('taken');
    // A league move or a lost check changes what the public lists show.
    if (existing.league !== league || existing.account !== account) {
      noteLeague(league);
      invalidate(c, existing.league);
      invalidate(c, league);
    }
    if (existing.verified_at != null && links.results[0].verified_at == null) c.ctx.waitUntil(dropVerifiedRole(c, user.id));
    return linkOut(links.results[0]);
  }
  try {
    // The count inside the insert keeps two parallel adds from passing the cap together.
    const row = await DB.prepare(
      'INSERT INTO links (discord_id, character, character_key, account, league, created_at) SELECT ?, ?, ?, ?, ?, ? ' +
        'WHERE (SELECT COUNT(*) FROM links WHERE discord_id = ?) < ? RETURNING id, character, account, league, verified_at',
    )
      .bind(user.id, character, key, account, league, c.now, user.id, MAX_LINKS)
      .first();
    if (!row) fail('limit');
    return linkOut(row);
  } catch (err) {
    if (isConstraint(err)) fail('taken');
    throw err;
  }
}

async function removeLink(c, user, linkId) {
  const DB = c.env.DB;
  const [, services, links] = await withNewCols(
    (cols) =>
      DB.batch([
        DB.prepare('DELETE FROM verify_codes WHERE link_id IN (SELECT id FROM links WHERE id = ? AND discord_id = ?)').bind(linkId, user.id),
        DB.prepare(`DELETE FROM services WHERE link_id = ? AND discord_id = ? RETURNING league${cols}`).bind(linkId, user.id),
        DB.prepare('DELETE FROM links WHERE id = ? AND discord_id = ? RETURNING verified_at').bind(linkId, user.id),
      ]),
    POST_COLS,
  );
  if (!links.results.length) fail('not_found');
  for (const league of new Set(services.results.map((r) => r.league))) invalidate(c, league);
  deletePosts(c, services.results);
  if (links.results[0].verified_at != null) c.ctx.waitUntil(dropVerifiedRole(c, user.id));
}

// The same ad again within this time is a repeat of a post whose answer got lost, not a second ad.
const SAME_AD_MS = 5 * 60 * 1000;
const SAME_AD_WHERE =
  'discord_id = ? AND link_id = ? AND kind = ? AND type = ? AND title = ? AND amount = ? AND currency = ? AND qty IS ? AND min_qty IS ? AND eta IS ? AND needs IS ? ' +
  'AND days IS ? AND from_min IS ? AND to_min IS ? AND tz IS ? AND details IS ? AND created_at > ? AND expires_at > ?';

// fromApp: the app always sends the schedule; Discord's /servico has no fields for it.
async function createService(c, user, input, fromApp) {
  writer(user);
  const linkId = intId(input.linkId);
  const ad = adOf(input, fromApp);
  const DB = c.env.DB;
  const same = [user.id, linkId, ad.kind, ad.type, ad.title, ad.amount, ad.currency, ad.qty, ad.minQty, ad.eta, ad.needs, ad.days, ad.fromMin, ad.toMin, ad.tz, ad.details, c.now - SAME_AD_MS, c.now];
  const findSame = DB.prepare(`SELECT ${SERVICE_COLS} FROM services WHERE ${SAME_AD_WHERE} LIMIT 1`).bind(...same);
  const [links, active, twins] = await DB.batch([
    DB.prepare('SELECT id, character, league, verified_at FROM links WHERE id = ? AND discord_id = ?').bind(linkId, user.id),
    DB.prepare('SELECT COUNT(*) AS n FROM services WHERE discord_id = ? AND kind = ? AND expires_at > ?').bind(user.id, ad.kind, c.now),
    findSame,
  ]);
  const link = links.results[0];
  if (!link) fail('not_found');
  // Only a character proven by the in-game whisper may advertise; otherwise anyone could post as someone else.
  if (link.verified_at == null) fail('not_verified');
  const out = async (row) =>
    serviceOut({ ...row, character: link.character, verified_at: link.verified_at, owner_id: user.id, owner_name: user.name }, await repOf(c, user.id));
  if (twins.results[0]) return out(twins.results[0]);
  const full = `full_${ad.kind}`;
  if (active.results[0].n >= MAX_ACTIVE[ad.kind]) fail(full);
  await useLimit(c, user.id, 'service');
  // price is the old free-text column, kept NOT NULL for existing databases.
  const row = await DB.prepare(
    'INSERT INTO services (link_id, discord_id, kind, type, title, price, amount, currency, qty, min_qty, eta, needs, days, from_min, to_min, tz, details, league, created_at, expires_at) ' +
      "SELECT ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? " +
      `WHERE (SELECT COUNT(*) FROM services WHERE discord_id = ? AND kind = ? AND expires_at > ?) < ? AND NOT EXISTS (SELECT 1 FROM services WHERE ${SAME_AD_WHERE}) RETURNING ${SERVICE_COLS}`,
  )
    .bind(
      link.id,
      user.id,
      ad.kind,
      ad.type,
      ad.title,
      ad.amount,
      ad.currency,
      ad.qty,
      ad.minQty,
      ad.eta,
      ad.needs,
      ad.days,
      ad.fromMin,
      ad.toMin,
      ad.tz,
      ad.details,
      link.league,
      c.now,
      c.now + SERVICE_TTL,
      user.id,
      ad.kind,
      c.now,
      MAX_ACTIVE[ad.kind],
      ...same,
    )
    .first();
  if (!row) {
    // The repeat arrived at the same moment as the first one.
    const twin = await findSame.first();
    return twin ? out(twin) : fail(full);
  }
  const service = await out(row);
  noteLeague(link.league);
  invalidate(c, link.league, ad.kind);
  const channel = ad.kind === 'service' ? c.env[`CHANNEL_${ad.type}`] : c.env.CHANNEL_MARKET;
  c.ctx.waitUntil(postAd(c, channel, service));
  return service;
}

async function renewService(c, user, id) {
  writer(user);
  const DB = c.env.DB;
  const own = await DB.prepare('SELECT id FROM services WHERE id = ? AND discord_id = ? AND expires_at > ?').bind(id, user.id, c.now).first();
  if (!own) fail('not_found');
  await useLimit(c, user.id, 'renew');
  const [updated, rows] = await DB.batch([
    DB.prepare('UPDATE services SET expires_at = ? WHERE id = ? AND discord_id = ? AND expires_at > ? RETURNING league, kind').bind(c.now + SERVICE_TTL, id, user.id, c.now),
    DB.prepare(`${SERVICE_SELECT} WHERE s.id = ? AND s.discord_id = ?`).bind(id, user.id),
  ]);
  const row = updated.results[0];
  if (!row || !rows.results[0]) fail('not_found');
  invalidate(c, row.league, row.kind);
  return serviceOut(rows.results[0]);
}

async function deleteService(c, user, id) {
  const row = await withNewCols(
    (cols) => c.env.DB.prepare(`DELETE FROM services WHERE id = ? AND discord_id = ? RETURNING league, kind${cols}`).bind(id, user.id).first(),
    POST_COLS,
  );
  if (!row) fail('not_found');
  invalidate(c, row.league, row.kind);
  deletePosts(c, [row]);
}

async function createRequest(c, user, serviceId, qtyIn) {
  writer(user);
  const DB = c.env.DB;
  const s = await DB.prepare(`${SERVICE_SELECT} WHERE s.id = ? AND s.expires_at > ? AND u.status = 'ok' AND l.verified_at IS NOT NULL`).bind(serviceId, c.now).first();
  if (!s) fail('not_found');
  if (s.owner_id === user.id) fail('self');
  let qty = null;
  if (s.kind === 'service') {
    if (!absent(qtyIn)) fail('bad_input');
  } else {
    qty = intIn(qtyIn, s.min_qty ?? 1, s.qty ?? MAX_QTY);
  }
  const extra = { svc_kind: s.kind, rated_seller: (await recentVouch(c, s.owner_id, user.id).first()) != null };
  // One open request per service and requester. Rated, it is closed: buying again is another request.
  // `+vouched`: without the plus, SQLite picks requests_old and reads everybody's open requests.
  const prev = await DB.prepare(
    'SELECT id, service_id, character, title, qty, created_at, vouched FROM requests WHERE requester_id = ? AND created_at > ? AND service_id = ? AND +vouched = 0 ORDER BY created_at DESC LIMIT 1',
  )
    .bind(user.id, c.now - VOUCH_MAX, serviceId)
    .first();
  if (prev) return { request: requestOut({ ...prev, ...extra }, c.now), service: s };
  await useLimit(c, user.id, 'request');
  const row = await DB.prepare(
    'INSERT INTO requests (service_id, provider_id, requester_id, character, title, qty, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ' +
      'RETURNING id, service_id, character, title, qty, created_at, vouched',
  )
    .bind(s.id, s.owner_id, user.id, s.character, s.title, qty, c.now)
    .first();
  return { request: requestOut({ ...row, ...extra }, c.now), service: s };
}

// Vouches a provider got from voters with no verified character, since a time. Someone rating again takes no place from new voters.
const WEAK_TODAY =
  '(SELECT COUNT(*) FROM vouches w WHERE w.provider_id = ? AND w.created_at > ? ' +
  'AND NOT EXISTS (SELECT 1 FROM links l WHERE l.discord_id = w.voter_id AND l.verified_at IS NOT NULL) ' +
  'AND NOT EXISTS (SELECT 1 FROM vouches e WHERE e.provider_id = w.provider_id AND e.voter_id = w.voter_id AND e.created_at < w.created_at))';

async function vouchFor(c, user, requestId, starsIn, textIn, source) {
  writer(user);
  const stars = Number(starsIn);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) fail('bad_input');
  const text = cleanText(textIn, 0, 300);
  const DB = c.env.DB;
  const r = await DB.prepare('SELECT id, provider_id, requester_id, title, created_at, vouched FROM requests WHERE id = ?').bind(requestId).first();
  if (!r || r.requester_id !== user.id) fail('not_found');
  if (r.provider_id === user.id) fail('self');
  if (r.vouched) fail('already');
  if (c.now - r.created_at < VOUCH_MIN) fail('too_soon');
  if (c.now - r.created_at > VOUCH_MAX) fail('not_found');
  const [providers, recent, verified, weakToday] = await DB.batch([
    DB.prepare('SELECT status, rep_total, rep_good, rep_sum FROM users WHERE discord_id = ?').bind(r.provider_id),
    recentVouch(c, r.provider_id, user.id),
    DB.prepare('SELECT 1 AS x FROM links WHERE discord_id = ? AND verified_at IS NOT NULL LIMIT 1').bind(user.id),
    DB.prepare(`SELECT ${WEAK_TODAY} AS n`).bind(r.provider_id, c.now - DAY),
  ]);
  // Without a staff-checked character a voter is "weak": needs an old Discord account and shares a daily cap per provider.
  const weak = !verified.results.length;
  if (weak && c.now - snowflakeTime(user.id) < MIN_VOTER_AGE) fail('young');
  const provider = providers.results[0];
  if (!provider || provider.status !== 'ok') fail('not_found');
  // Reputation counts each voter once (REP_RECOMPUTE), so rating every day does not grow it.
  if (recent.results.length) fail('already');
  if (weak && weakToday.results[0].n >= MAX_VOUCHES_PER_DAY) fail('limit', 429);
  await useLimit(c, user.id, 'vouch');
  let inserted;
  let reps;
  try {
    [inserted, , , reps] = await DB.batch([
      DB.prepare(
        'INSERT INTO vouches (request_id, provider_id, voter_id, stars, text, source, created_at) SELECT ?, ?, ?, ?, ?, ?, ? ' +
          'WHERE NOT EXISTS (SELECT 1 FROM vouches WHERE provider_id = ? AND voter_id = ? AND created_at > ?) ' +
        `AND (? = 0 OR ${WEAK_TODAY} < ?) RETURNING request_id`,
      ).bind(r.id, r.provider_id, user.id, stars, text, source, c.now, r.provider_id, user.id, c.now - VOUCH_REPEAT, weak ? 1 : 0, r.provider_id, c.now - DAY, MAX_VOUCHES_PER_DAY),
      DB.prepare('UPDATE requests SET vouched = 1 WHERE id = ? AND vouched = 0 AND EXISTS (SELECT 1 FROM vouches WHERE request_id = ?)').bind(r.id, r.id),
      DB.prepare(REP_RECOMPUTE).bind(JSON.stringify([r.provider_id])),
      repStmt(c, r.provider_id),
    ]);
  } catch (err) {
    if (isConstraint(err)) fail('already');
    throw err;
  }
  if (!inserted.results.length) fail('already');
  const before = toRep(provider);
  const after = toRep(reps.results[0]);
  const v = { id: r.id, voterId: user.id, providerId: r.provider_id, stars, text, title: r.title };
  c.ctx.waitUntil(afterVouch(c.env, v, before, after));
  return after;
}

async function deleteUserData(c, id) {
  const DB = c.env.DB;
  const voted = await DB.prepare(
    'SELECT discord_id AS provider_id, rep_total, rep_good, rep_sum FROM users WHERE discord_id IN (SELECT provider_id FROM vouches WHERE voter_id = ? AND provider_id <> ?)',
  )
    .bind(id, id)
    .all();
  const votedIds = JSON.stringify(voted.results.map((r) => r.provider_id));
  // Ratings they received stay (with their requests): leaving must not wipe a bad history. Login recomputes them.
  const wipe = (cols) => [
    DB.prepare(`DELETE FROM services WHERE discord_id = ? RETURNING league${cols}`).bind(id),
    DB.prepare('DELETE FROM vouches WHERE voter_id = ? OR request_id IN (SELECT id FROM requests WHERE requester_id = ?)').bind(id, id),
    DB.prepare('DELETE FROM requests WHERE requester_id = ? OR (provider_id = ? AND id NOT IN (SELECT request_id FROM vouches WHERE provider_id = ?))').bind(id, id, id),
    DB.prepare('DELETE FROM verify_codes WHERE link_id IN (SELECT id FROM links WHERE discord_id = ?)').bind(id),
    DB.prepare('DELETE FROM links WHERE discord_id = ?').bind(id),
    DB.prepare('DELETE FROM sessions WHERE discord_id = ?').bind(id),
    DB.prepare('DELETE FROM oauth_states WHERE discord_id = ?').bind(id),
    // A ban that landed meanwhile stays.
    DB.prepare("DELETE FROM users WHERE discord_id = ? AND status = 'ok'").bind(id),
    DB.prepare(REP_RECOMPUTE).bind(votedIds),
  ];
  await wipeContent(c, id);
  const [ads] = await withNewCols((cols) => DB.batch(wipe(cols)), POST_COLS);
  for (const league of new Set(ads.results.map((r) => r.league))) invalidate(c, league);
  deletePosts(c, ads.results);
  if (voted.results.length) {
    listMemo.clear();
    // Losing this voter can drop a provider a tier; the Discord role must follow.
    const now = await DB.prepare('SELECT discord_id, rep_total, rep_good, rep_sum FROM users WHERE discord_id IN (SELECT value FROM json_each(?))')
      .bind(votedIds)
      .all();
    const after = new Map(now.results.map((r) => [r.discord_id, toRep(r).tier]));
    c.ctx.waitUntil(Promise.all(voted.results.map((r) => syncTier(c.env, r.provider_id, toRep(r).tier, after.get(r.provider_id) || 'none'))));
  }
}

// ---------- OAuth (app login) ----------

const PAGES = {
  done: ['Pronto!', 'Sua conta do Discord foi ligada. Pode fechar esta janela.', 'Done!', 'Your Discord account is linked. You can close this window.'],
  expired: [
    'Link vencido',
    'Esse link venceu ou já foi usado. Tente de novo pelo app ou pelo /ligar.',
    'Link expired',
    'This link expired or was already used. Try again from the app or with /ligar.',
  ],
  denied: ['Não deu certo', 'O Discord não confirmou o login. Tente de novo.', 'It did not work', 'Discord did not confirm the login. Try again.'],
  server: ['Algo deu errado', 'Tente de novo daqui a pouco.', 'Something went wrong', 'Try again in a moment.'],
  busy: [
    'Muita gente entrando',
    'Muitos logins agora. Tente de novo em alguns minutos.',
    'Too many sign-ins',
    'Too many sign-ins right now. Try again in a few minutes.',
  ],
};

function page(kind, status = 200) {
  const [tp, pp, te, pe] = PAGES[kind];
  const html =
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Guia do Exilado</title>' +
    '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#16110d;color:#e8d9c4;font:16px/1.5 Georgia,serif}' +
    'main{max-width:28rem;padding:2rem;text-align:center}h1{color:#d98a4a;font-size:1.4rem;margin:.2rem 0}p{margin:.2rem 0 1.4rem}.en{opacity:.7}</style></head>' +
    `<body><main><h1>${tp}</h1><p>${pp}</p><h1 class="en" lang="en">${te}</h1><p class="en" lang="en">${pe}</p></main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
    },
  });
}

async function oauthStart(c, request, url) {
  const challenge = url.searchParams.get('challenge');
  if (challenge !== null && !RE.token.test(challenge)) return page('expired', 400);
  // The secret also salts the IP hashes; without it they could be brute-forced back to addresses.
  if (!c.env.DISCORD_CLIENT_ID || !c.env.DISCORD_CLIENT_SECRET) return page('server', 500);
  // Per-address cap so one script cannot fill the global cap; only a salted hash is kept, for two days.
  const ipKey = `ip:${(await sha256(`${c.env.DISCORD_CLIENT_SECRET}:${clientBucket(request)}`)).slice(0, 22)}`;
  try {
    await useLimit(c, ipKey, 'login');
  } catch (err) {
    if (err instanceof ApiError) return page('busy', 429);
    throw err;
  }
  const state = randomToken();
  const DB = c.env.DB;
  // Anyone can open this page, so old states go first and the insert is capped.
  const [, added] = await DB.batch([
    DB.prepare('DELETE FROM oauth_states WHERE created_at <= ?').bind(c.now - STATE_TTL),
    DB.prepare(
      'INSERT INTO oauth_states (state, challenge, discord_id, created_at) SELECT ?, ?, NULL, ? WHERE (SELECT COUNT(*) FROM oauth_states WHERE created_at > ?) < ?',
    ).bind(state, challenge, c.now, c.now - STATE_TTL, MAX_OPEN_STATES),
  ]);
  if (!added.meta || !added.meta.changes) return page('busy', 429);
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: c.env.DISCORD_CLIENT_ID,
    scope: 'identify',
    redirect_uri: `${c.base}/oauth/callback`,
    state,
    prompt: 'consent',
  });
  return redirect(`https://discord.com/oauth2/authorize?${q}`);
}

async function discordIdentify(c, code) {
  const tokenRes = await fetch(`${API}/oauth2/token`, {
    method: 'POST',
    headers: { 'user-agent': BOT_AGENT, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: c.env.DISCORD_CLIENT_ID || '',
      client_secret: c.env.DISCORD_CLIENT_SECRET || '',
      grant_type: 'authorization_code',
      code,
      redirect_uri: `${c.base}/oauth/callback`,
    }),
  });
  if (!tokenRes.ok) return null;
  const tok = await tokenRes.json();
  if (!tok || typeof tok.access_token !== 'string') return null;
  const meRes = await fetch(`${API}/users/@me`, { headers: { authorization: `Bearer ${tok.access_token}`, 'user-agent': BOT_AGENT } });
  if (!meRes.ok) return null;
  const me = await meRes.json();
  if (!me || !RE.snowflake.test(String(me.id))) return null;
  return { id: String(me.id), name: displayName(me) };
}

async function oauthCallback(c, request, url) {
  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code') || '';
  if (!RE.token.test(state)) return page('expired', 400);
  if (!code || code.length > 200) return page('denied', 400);
  const DB = c.env.DB;
  const row = await DB.prepare('SELECT challenge FROM oauth_states WHERE state = ? AND discord_id IS NULL AND created_at > ?')
    .bind(state, c.now - STATE_TTL)
    .first();
  if (!row) return page('expired', 400);
  // An app login must finish in the window that started it: that window holds the verifier cookie, a shared link does not.
  if (row.challenge) {
    const verifier = cookieOf(request, VERIFIER_COOKIE);
    if (!RE.token.test(verifier) || (await sha256(verifier)) !== row.challenge) return page('expired', 400);
  }
  const me = await discordIdentify(c, code);
  if (!me) return page('denied', 400);
  const [users, , reps] = await DB.batch([
    DB.prepare(
      "INSERT INTO users (discord_id, name, status, created_at, updated_at) VALUES (?, ?, 'ok', ?, ?) " +
        'ON CONFLICT (discord_id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at RETURNING status',
    ).bind(me.id, me.name, c.now, c.now),
    DB.prepare(REP_RECOMPUTE).bind(JSON.stringify([me.id])),
    repStmt(c, me.id),
    row.challenge
      ? DB.prepare('UPDATE oauth_states SET discord_id = ? WHERE state = ?').bind(me.id, state)
      : DB.prepare('DELETE FROM oauth_states WHERE state = ?').bind(state),
  ]);
  if (users.results[0] && users.results[0].status === 'ok') {
    // Back after /desligar with the ratings that stayed: the tier's role comes back with them.
    const tier = TIERS.find(([t]) => t === toRep(reps.results[0]).tier);
    c.ctx.waitUntil(userRoles(c.env, me.id, true, ['ROLE_LINKED', ...(tier ? [tier[2]] : [])]));
  }
  return redirect(`${c.base}/oauth/done?state=${encodeURIComponent(state)}`, {
    'set-cookie': `${VERIFIER_COOKIE}=; Max-Age=0; Path=/oauth; Secure; HttpOnly; SameSite=Lax`,
  });
}

async function oauthClaim(c, request) {
  const body = await readJson(request);
  if (typeof body.state !== 'string' || !RE.token.test(body.state)) fail('bad_input');
  if (typeof body.verifier !== 'string' || !RE.token.test(body.verifier)) fail('bad_input');
  const DB = c.env.DB;
  const challenge = await sha256(body.verifier);
  // Deleting with RETURNING makes the claim single-use even with two racing calls.
  const row = await DB.prepare(
    'DELETE FROM oauth_states WHERE state = ? AND challenge = ? AND discord_id IS NOT NULL AND created_at > ? RETURNING discord_id',
  )
    .bind(body.state, challenge, c.now - STATE_TTL)
    .first();
  if (!row) fail('login');
  const token = randomToken();
  const [, users] = await DB.batch([
    DB.prepare('INSERT INTO sessions (token_hash, discord_id, expires_at) VALUES (?, ?, ?)').bind(await sha256(token), row.discord_id, c.now + SESSION_TTL),
    DB.prepare('SELECT discord_id AS id, name FROM users WHERE discord_id = ?').bind(row.discord_id),
  ]);
  const user = users.results[0];
  if (!user) fail('login');
  return json({ token, user: { id: user.id, name: user.name } });
}

// ---------- guides and builds sent from the app ----------
// D1 only holds what is being written and approved. What is approved goes to a GitHub repository as signed files, and the apps read those:
// a reader never reaches this Worker. Publishing takes two steps by the owner: asking in the app and confirming on Discord.

// --- content rules: start ---
const CONTENT_LANGS = ['pt-BR', 'en'];
const GUIDE_CATS = ['campanha', 'endgame', 'farm', 'crafting', 'economia'];
const GUIDE_LVLS = ['iniciante', 'intermediario', 'avancado'];
const CALLOUTS = ['good', 'bad', 'info', 'warn'];
const PURPOSES = ['league-start', 'endgame'];
const RARITIES = ['normal', 'magic', 'rare', 'unique'];
// Screens of the app a guide may open.
const GUIDE_ROUTES = ['/filtro', '/ferramentas?tab=craft', '/regex?type=maps', '/regex?type=tablet'];
const CLASS_NAMES = ['Druid', 'Duelist', 'Huntress', 'Mercenary', 'Monk', 'Ranger', 'Shadow', 'Sorceress', 'Warrior', 'Witch'];
const CONTENT_MAX = { chapters: 15, blocks: 60, allBlocks: 250, about: 20, images: 8, rows: 40, cols: 4, links: 6, buildLinks: 4, bytes: 96 * 1024 };
// Link sites, without "www.", and what each one is in a build.
const LINK_SITES = {
  'youtube.com': 'video',
  'm.youtube.com': 'video',
  'youtu.be': 'video',
  'twitch.tv': 'video',
  'clips.twitch.tv': 'video',
  'mobalytics.gg': 'mobalytics',
  'maxroll.gg': 'maxroll',
  'poe-vault.com': 'vault',
  'poe.ninja': 'pob',
  'pobb.in': 'pob',
  'pob.codes': 'pob',
  'poe2db.tw': 'site',
  'pathofexile.com': 'site',
  'filterblade.xyz': 'site',
  'craftofexile.com': 'site',
  'poe2.re': 'site',
};
// Only in what the author of the app sends: anyone can put a file to download on some of these.
const OWN_SITES = { 'github.com': 'site', 'boostmatch.gg': 'site', 'vulkk.com': 'site' };
const HASH_RE = /^[0-9a-f]{64}$/;
const PUBLIC_ID_RE = /^[a-z0-9][a-z0-9-]{2,59}$/;
const CREATOR_RE = /^[a-z0-9_-]{2,30}$/;
// Hidden and direction marks too: they can make a text read differently from what it is.
const HIDDEN_RE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u115f\u1160\u3164\uffa0]/gu;

// `where` tells the editor which field to point at: "title", "block:2:5" (chapter 2, block 5)...
function badContent(where) {
  throw Object.assign(new Error('bad_content'), { where });
}

function proseOf(value, min, max, where) {
  if (value == null) value = '';
  if (typeof value !== 'string' || value.length > max * 4 + 200) badContent(where);
  const s = value.normalize('NFC').replace(HIDDEN_RE, ' ').replace(/\s+/g, ' ').trim();
  if (s.length < min || s.length > max) badContent(where);
  return s;
}

function pickOf(value, allowed, where) {
  if (!allowed.includes(value)) badContent(where);
  return value;
}

// Left out when it was not sent: an empty text and no text are not the same thing.
const maybe = (key, value, max, where) => (value == null ? {} : { [key]: proseOf(value, 0, max, where) });

function matchOf(value, re, where) {
  if (typeof value !== 'string' || !re.test(value)) badContent(where);
  return value;
}

function countOf(value, min, max, where) {
  if (!Number.isInteger(value) || value < min || value > max) badContent(where);
  return value;
}

function listOf(value, min, max, where) {
  if (!Array.isArray(value) || value.length < min || value.length > max) badContent(where);
  return value;
}

// → { url, type } of a link to one of the known sites.
function linkOf(value, where, own) {
  const sites = own ? { ...LINK_SITES, ...OWN_SITES } : LINK_SITES;
  let u;
  try {
    u = new URL(typeof value === 'string' && value.length <= 400 ? value.trim() : '');
  } catch {
    badContent(where);
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !Object.hasOwn(sites, host)) badContent(where);
  // These YouTube addresses send the reader on to any other site, also when written as "//redirect" or "/%72edirect".
  let path = '';
  try {
    path = decodeURIComponent(u.pathname);
  } catch {
    badContent(where);
  }
  if (/^[\\/]+(?:redirect|attribution_link)/i.test(path)) badContent(where);
  if (u.href.length > 400) badContent(where);
  return { url: u.href, type: sites[host] };
}

const hashOf = (value, where) => matchOf(value, HASH_RE, where);

const cardOf = (c, w) => ({
  name: proseOf(c && c.name, 1, 80, w),
  rarity: pickOf(c.rarity, RARITIES, w),
  mods: listOf(c.mods, 0, 8, w).map((m) => proseOf(m, 1, 160, w)),
  ...maybe('empty', c.empty, 80, w),
});

const BLOCK_RULES = {
  p: (b, w) => ({ t: 'p', text: proseOf(b.text, 1, 2000, w) }),
  h: (b, w) => ({ t: 'h', text: proseOf(b.text, 1, 100, w) }),
  callout: (b, w) => ({ t: 'callout', kind: pickOf(b.kind, CALLOUTS, w), text: proseOf(b.text, 1, 1000, w) }),
  table: (b, w) => {
    const head = listOf(b.head, 2, CONTENT_MAX.cols, w).map((c) => proseOf(c, 0, 120, w));
    const rows = listOf(b.rows, 1, CONTENT_MAX.rows, w).map((r) => listOf(r, head.length, head.length, w).map((c) => proseOf(c, 0, 400, w)));
    return { t: 'table', head, rows };
  },
  code: (b, w) => ({ t: 'code', label: proseOf(b.label, 1, 80, w), pattern: proseOf(b.pattern, 1, 250, w), ...maybe('patternPt', b.patternPt, 250, w), note: proseOf(b.note, 0, 240, w) }),
  image: (b, w) => ({ t: 'image', src: hashOf(b.src, w), alt: proseOf(b.alt, 0, 160, w), caption: proseOf(b.caption, 0, 200, w) }),
  links: (b, w, own) => ({ t: 'links', items: listOf(b.items, 1, CONTENT_MAX.links, w).map((l) => ({ label: proseOf(l && l.label, 1, 80, w), url: linkOf(l && l.url, w, own).url })) }),
  video: (b, w) => {
    const { url, type } = linkOf(b.url, w);
    if (type !== 'video') badContent(w);
    const thumb = b.thumb ? { thumb: hashOf(b.thumb, w) } : {};
    return { t: 'video', url, title: proseOf(b.title, 1, 120, w), ...thumb, ...maybe('meta', b.meta, 160, w), ...maybe('label', b.label, 80, w) };
  },
  rarity: (b, w) => ({
    t: 'rarity',
    items: listOf(b.items, 1, 4, w).map((i) => ({ cls: pickOf(i && i.cls, RARITIES, w), name: proseOf(i.name, 1, 60, w), desc: proseOf(i.desc, 1, 240, w) })),
  }),
  cur: (b, w) => ({
    t: 'cur',
    items: listOf(b.items, 1, 12, w).map((i) => ({ cur: proseOf(i && i.cur, 1, 80, w), name: proseOf(i.name, 1, 80, w), desc: proseOf(i.desc, 0, 400, w) })),
  }),
  flow: (b, w) => ({ t: 'flow', before: cardOf(b.before, w), cur: proseOf(b.cur, 1, 80, w), curName: proseOf(b.curName, 1, 60, w), after: cardOf(b.after, w), note: proseOf(b.note, 0, 400, w) }),
  tree: () => ({ t: 'tree' }),
  goto: (b, w) => ({ t: 'goto', label: proseOf(b.label, 1, 80, w), route: pickOf(b.route, GUIDE_ROUTES, w) }),
};

function blockOf(b, where, own) {
  if (!b || typeof b !== 'object' || !Object.hasOwn(BLOCK_RULES, b.t)) badContent(where);
  return BLOCK_RULES[b.t](b, where, own);
}

// The part of a guide that is written once per language. `at` goes before the field in what is wrong.
function guideText(g, at, own) {
  const out = {
    title: proseOf(g.title, 4, 80, `${at}title`),
    desc: proseOf(g.desc, 10, 180, `${at}desc`),
    about: listOf(g.about ?? [], 0, CONTENT_MAX.about, `${at}about`).map((b, i) => blockOf(b, `${at}about:${i + 1}`, own)),
    chapters: listOf(g.chapters, 1, CONTENT_MAX.chapters, `${at}chapters`).map((c, i) => {
      const n = i + 1;
      const here = `${at}chapter:${n}`;
      if (!c || typeof c !== 'object') badContent(here);
      return {
        id: `c${n}`,
        title: proseOf(c.title, 2, 80, here),
        intro: proseOf(c.intro, 0, 240, here),
        blocks: listOf(c.blocks, 1, CONTENT_MAX.blocks, here).map((b, j) => blockOf(b, `${at}block:${n}:${j + 1}`, own)),
      };
    }),
  };
  if (out.chapters.reduce((n, c) => n + c.blocks.length, out.about.length) > CONTENT_MAX.allBlocks) badContent('size');
  return out;
}

// Only the author of the app may send this part (the Worker checks who it is): a fixed address, the place in the list and another person's credit.
function ownOf(o, more) {
  const by = o && o.by;
  if (!by || typeof by !== 'object') badContent('own');
  const site = (k) => [k, by[k] ? linkOf(by[k], 'own').url : ''];
  return {
    id: matchOf(o.id, PUBLIC_ID_RE, 'own'),
    order: countOf(o.order, 0, 99999, 'own'),
    by: { id: matchOf(by.id, CREATOR_RE, 'own'), name: proseOf(by.name, 1, 40, 'own'), ...Object.fromEntries(['twitch', 'youtube', 'mobalytics', 'maxroll'].map(site)) },
    ...more(o),
  };
}

function guideOf(g) {
  const { title, desc, about, chapters } = guideText(g, '', !!g.own);
  return {
    v: 1,
    kind: 'guide',
    lang: pickOf(g.lang, CONTENT_LANGS, 'lang'),
    title,
    category: pickOf(g.category, GUIDE_CATS, 'category'),
    level: pickOf(g.level, GUIDE_LVLS, 'level'),
    desc,
    cover: g.cover ? hashOf(g.cover, 'cover') : '',
    about,
    chapters,
    // The same guide in the other language.
    ...(g.other && { other: guideText(g.other, 'other:', !!g.own) }),
    ...(g.own && { own: ownOf(g.own, (o) => ({ readMin: countOf(o.readMin, 1, 60, 'own') })) }),
  };
}

const BUILD_DETAILS = ['league', 'playstyle', 'damage', 'difficulty'];

function buildOf(b) {
  const links = listOf(b.links, 1, CONTENT_MAX.buildLinks, 'links').map((l) => ({
    ...linkOf(l && l.url, 'links'),
    ...maybe('label', l.label, 60, 'links'),
    ...maybe('labelOther', l.labelOther, 60, 'links'),
  }));
  // The app follows a build by its page: a video alone is not one.
  if (!links.some((l) => l.type !== 'video' && l.type !== 'site') || links.some((l) => l.type === 'site')) badContent('links');
  const details = (o) => ({
    languages: CONTENT_LANGS.filter((l) => listOf(o.languages, 1, CONTENT_LANGS.length, 'own').includes(l)),
    ...Object.assign({}, ...BUILD_DETAILS.map((k) => maybe(k, o[k], 60, 'own'))),
  });
  return {
    v: 1,
    kind: 'build',
    lang: pickOf(b.lang, CONTENT_LANGS, 'lang'),
    name: proseOf(b.name, 2, 60, 'name'),
    class: pickOf(b.class, CLASS_NAMES, 'class'),
    ascendancy: typeof (b.ascendancy ?? '') === 'string' && /^[A-Za-z' ]{0,40}$/.test(b.ascendancy ?? '') ? (b.ascendancy ?? '').trim() : badContent('ascendancy'),
    skill: proseOf(b.skill, 2, 60, 'skill'),
    summary: proseOf(b.summary, 10, 200, 'summary'),
    purposes: PURPOSES.filter((p) => listOf(b.purposes, 1, PURPOSES.length, 'purposes').includes(p)),
    links,
    ...(b.other && { other: { summary: proseOf(b.other.summary, 10, 200, 'other:summary'), ...(b.own && maybe('difficulty', b.other.difficulty, 60, 'own')) } }),
    ...(b.own && { own: ownOf(b.own, details) }),
  };
}

// → the content with only the known fields, always in the same order: its text is what gets hashed and approved.
function contentOf(raw) {
  if (!raw || typeof raw !== 'object') badContent('kind');
  const out = raw.kind === 'guide' ? guideOf(raw) : raw.kind === 'build' ? buildOf(raw) : badContent('kind');
  if (out.kind === 'build' && !out.purposes.length) badContent('purposes');
  if (new TextEncoder().encode(JSON.stringify(out)).length > CONTENT_MAX.bytes) badContent('size');
  if (imagesOf(out).length > CONTENT_MAX.images) badContent('images');
  return out;
}

const blocksOf = (body) => [...(body.about ?? []), ...(body.chapters ?? []).flatMap((c) => c.blocks), ...(body.other ? blocksOf(body.other) : [])];
const imagesOf = (body) => [...new Set([body.cover, ...blocksOf(body).map((b) => (b.t === 'image' ? b.src : b.thumb))].filter(Boolean))];

function readMinutes(body) {
  const words = (v) => (typeof v === 'string' ? v.split(/\s+/).length : Array.isArray(v) ? v.reduce((n, x) => n + words(x), 0) : v && typeof v === 'object' ? words(Object.values(v)) : 0);
  return Math.min(60, Math.max(1, Math.round(words([body.about, body.chapters]) / 200)));
}
const MAX_SIDE = 4096;
const MAX_PROFILE = 4096;

// A whole still WebP and nothing else: the parts add up to the size of the file, none carries other data, and it opens without taking the memory of the computer.
function isPicture(b) {
  const tag = (at) => String.fromCharCode(...b.subarray(at, at + 4));
  const num = (at, n) => Array.from(b.subarray(at, at + n)).reduce((sum, x, i) => sum + x * 256 ** i, 0);
  if (b.length < 30 || tag(0) !== 'RIFF' || tag(8) !== 'WEBP' || num(4, 4) !== b.length - 8) return false;
  const seen = new Set();
  let at = 12;
  while (at + 18 <= b.length) {
    const type = tag(at);
    const size = num(at + 4, 4);
    const d = at + 8;
    // Each part once and with its own size: a loose one could carry anything.
    if (seen.has(type)) return false;
    seen.add(type);
    let sides = [1];
    if (type === 'VP8X' && at === 12 && size === 10) sides = [num(d + 4, 3) + 1, num(d + 7, 3) + 1];
    else if (type === 'VP8 ' && num(d + 3, 3) === 0x2a019d) sides = [num(d + 6, 2) % 16384, num(d + 8, 2) % 16384];
    else if (type === 'VP8L' && b[d] === 0x2f) sides = [(num(d + 1, 4) % 16384) + 1, (Math.floor(num(d + 1, 4) / 16384) % 16384) + 1];
    else if (!seen.has('VP8X') || !((type === 'ALPH' && !seen.has('VP8 ')) || (type === 'ICCP' && size <= MAX_PROFILE))) return false;
    if (sides.some((s) => s < 1 || s > MAX_SIDE)) return false;
    at = d + size + (size % 2);
  }
  return at === b.length && seen.has('VP8 ') !== seen.has('VP8L') && !(seen.has('ALPH') && seen.has('VP8L'));
}
// --- content rules: end ---

// The app keeps each image near 150 KB; the text goes along.
const MAX_CONTENT_BODY = 1_800_000;
const MAX_IMAGE = 240 * 1024;
const APPROVAL_TTL = 30 * MINUTE;
const CONTENT_WAITING = { owner: 100, partner: 5, community: 1 };
const CONTENT_ROWS = { owner: 1000, partner: 60, community: 10 };
const DEFAULT_CONTENT_REPO = 'zahduk/guia-do-exilado-conteudo';
// Without an author, GitHub signs the public commit with the account's own e-mail.
const COMMIT_AUTHOR = { name: 'zahduk', email: '21095867+zahduk@users.noreply.github.com' };
// Cloudflare stops the work after an answer at about 30 s: a lock older than this was left by a run that died.
const FEED_LOCK = 60e3;
// The free plan allows 50 database queries per run, and each upload takes two; the rest of the run needs the others.
const UPLOADS_PER_RUN = 14;
const SIGN_PREFIX = 'guia-do-exilado content v1\n';
const missingTable = (err) => /no such table/i.test(String(err && err.message));

const isOwner = (env, id) => RE.snowflake.test(String(env.OWNER_ID || '').trim()) && String(env.OWNER_ID).trim() === id;

// By Discord id, never by a server role: other people can hand out roles.
function requireOwner(c, id) {
  if (!isOwner(c.env, id)) fail('owner');
}

const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256Hex = async (bytes) => toHex(await crypto.subtle.digest('SHA-256', bytes));

// A rule that refuses something throws its own error: here it is a plain bad_input.
function checked(run) {
  try {
    return run();
  } catch (err) {
    if (err && err.message === 'bad_content') fail('bad_input');
    throw err;
  }
}

function bytesOf(base64) {
  try {
    // The native one spends far less of the free plan's CPU time on images.
    return Uint8Array.fromBase64 ? Uint8Array.fromBase64(base64) : Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
  } catch {
    return fail('bad_input');
  }
}

// → { hash, data } of a WebP image within the size limit.
async function imageIn(image) {
  const data = image && image.data;
  if (typeof data !== 'string' || data.length > Math.ceil(MAX_IMAGE / 3) * 4) fail('bad_input');
  const bytes = bytesOf(data);
  if (bytes.length > MAX_IMAGE || !isPicture(bytes)) fail('bad_input');
  return { hash: await sha256Hex(bytes), data };
}

const creatorRow = (c, id) => c.env.DB.prepare('SELECT slug, name, role, twitch, youtube FROM creators WHERE discord_id = ?').bind(id).first();

function roleOf(c, user, creator) {
  if (isOwner(c.env, user.id)) return 'owner';
  if (creator && creator.role === 'partner') return 'partner';
  return c.env.CONTENT_OPEN === '1' && c.now - snowflakeTime(user.id) >= MIN_VOTER_AGE ? 'community' : 'none';
}

const contentOut = (r) => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  state: r.state,
  hash: r.hash,
  note: r.note,
  live: r.is_live === 1,
  liveAt: r.live_at,
  updatedAt: r.updated_at,
});
const CONTENT_LIST = 'c.id, c.kind, c.title, c.state, c.hash, c.note, c.live_body IS NOT NULL AS is_live, c.live_at, c.updated_at';

async function contentHome(c, request, user) {
  if (!c.env.OWNER_ID) fail('closed');
  const DB = c.env.DB;
  const creator = await creatorRow(c, user.id);
  const role = roleOf(c, user, creator);
  const [mine, waiting] = await DB.batch([
    DB.prepare(`SELECT ${CONTENT_LIST} FROM content c WHERE c.owner_id = ? ORDER BY c.updated_at DESC LIMIT 100`).bind(user.id),
    DB.prepare(
      role === 'owner'
        ? "SELECT COUNT(*) AS n FROM content c JOIN users u ON u.discord_id = c.owner_id AND u.status = 'ok' WHERE c.state = 'pending'"
        : 'SELECT 0 AS n',
    ),
  ]);
  return json({
    role: user.status === 'ok' ? role : 'none',
    name: creator ? creator.name : user.name,
    items: mine.results.map(contentOut),
    waiting: waiting.results[0].n,
  });
}

async function contentQueue(c, request, user) {
  requireOwner(c, user.id);
  const DB = c.env.DB;
  const rows = await DB.prepare(
    `SELECT ${CONTENT_LIST}, c.owner_id, c.message, u.name AS discord_name, r.name AS creator_name, r.role, ` +
      '(SELECT COUNT(*) FROM content l WHERE l.owner_id = c.owner_id AND l.live_body IS NOT NULL) AS published, ' +
      '(SELECT MAX(a.expires_at) FROM content_approvals a WHERE a.content_id = c.id AND a.hash = c.hash AND a.expires_at > ?) AS asked_until ' +
      "FROM content c JOIN users u ON u.discord_id = c.owner_id AND u.status = 'ok' LEFT JOIN creators r ON r.discord_id = c.owner_id " +
      "WHERE c.state = 'pending' ORDER BY c.updated_at LIMIT 100",
  )
    .bind(c.now)
    .all();
  const live = await DB.prepare(
    "SELECT c.id, c.kind, COALESCE(json_extract(c.live_meta, '$.entry.title'), json_extract(c.live_meta, '$.entry.name')) AS title, c.live_at, r.name AS by_name " +
      'FROM content c JOIN creators r ON r.discord_id = c.owner_id WHERE c.live_body IS NOT NULL ORDER BY c.live_at DESC LIMIT 2000',
  ).all();
  const feed = await DB.prepare('SELECT done_seq >= seq AS done, lock_until > ? AS running FROM content_feed WHERE id = 1').bind(c.now).first();
  return json({
    sync: !feed || feed.done ? 'done' : feed.running ? 'busy' : 'failed',
    live: live.results.map((r) => ({ id: r.id, kind: r.kind, title: r.title, liveAt: r.live_at, by: r.by_name })),
    items: rows.results.map((r) => ({
      ...contentOut(r),
      message: r.message,
      askedUntil: r.asked_until || 0,
      by: {
        name: r.creator_name || r.discord_name,
        discord: r.discord_name,
        partner: r.role === 'partner',
        since: snowflakeTime(r.owner_id),
        published: r.published,
      },
    })),
  });
}

// The person's own content; the owner opens anyone's.
async function contentRowOf(c, user, id) {
  const row = await c.env.DB.prepare('SELECT * FROM content WHERE id = ?').bind(id).first();
  if (!row || (row.owner_id !== user.id && !isOwner(c.env, user.id))) fail('not_found');
  return row;
}

async function readContent(c, user, id) {
  const row = await contentRowOf(c, user, id);
  const body = JSON.parse(row.body);
  const live = row.live_body && row.live_hash !== row.hash ? JSON.parse(row.live_body) : null;
  // Also the ones a change takes out: who approves sees what leaves.
  const images = await c.env.DB.prepare('SELECT hash, data FROM content_images WHERE content_id = ? AND hash IN (SELECT value FROM json_each(?))')
    .bind(id, JSON.stringify([...imagesOf(body), ...(live ? imagesOf(live) : [])]))
    .all();
  return json({
    item: { ...contentOut({ ...row, is_live: row.live_body ? 1 : 0 }), message: row.message },
    body,
    live,
    images: images.results,
  });
}

const PUBLIC_ID_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const publicId = () => `c-${[...crypto.getRandomValues(new Uint8Array(12))].map((b) => PUBLIC_ID_LETTERS[b % PUBLIC_ID_LETTERS.length]).join('')}`;

async function sendContent(c, user, input) {
  if (!c.env.OWNER_ID) fail('closed');
  writer(user);
  const DB = c.env.DB;
  const creator = await creatorRow(c, user.id);
  const role = roleOf(c, user, creator);
  if (role === 'none') fail('closed');
  const clean = checked(() => contentOf(input.body));
  if (clean.own && role !== 'owner') fail('owner');
  const body = JSON.stringify(clean);
  const hash = await sha256Hex(enc.encode(body));
  const title = clean.kind === 'guide' ? clean.title : clean.name;
  const message = checked(() => proseOf(input.message, 0, 300, 'message'));
  const needed = imagesOf(clean);
  if (!Array.isArray(input.images) || input.images.length > CONTENT_MAX.images) fail('bad_input');
  const given = await Promise.all(input.images.map(imageIn));
  if (given.some((i) => !needed.includes(i.hash))) fail('bad_input');

  const old =
    input.id == null
      ? null
      : await DB.prepare('SELECT id, slug, kind, live_body, live_hash FROM content WHERE id = ? AND owner_id = ?').bind(intId(input.id), user.id).first();
  if (input.id != null && (!old || old.kind !== clean.kind)) fail('not_found');
  // Sent again because the answer to the first one got lost.
  const twin = old || clean.own ? null : await DB.prepare("SELECT id FROM content WHERE owner_id = ? AND hash = ? AND state = 'pending'").bind(user.id, hash).first();
  if (twin) return json({ id: twin.id });
  // The address never changes: the players' favourites use it.
  const slug = old ? old.slug : clean.own ? clean.own.id : publicId();
  if (clean.own && clean.own.id !== slug) fail('bad_input');
  if (!old && clean.own && (await DB.prepare('SELECT 1 AS x FROM content WHERE slug = ?').bind(slug).first())) fail('already');
  if (old && old.live_hash === hash) fail('already');
  const stored = old ? await DB.prepare('SELECT hash FROM content_images WHERE content_id = ?').bind(old.id).all() : { results: [] };
  const have = new Set([...given.map((i) => i.hash), ...stored.results.map((r) => r.hash)]);
  if (needed.some((h) => !have.has(h))) fail('bad_input');

  const { total, waiting } = await DB.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(state = 'pending'), 0) AS waiting FROM content WHERE owner_id = ? AND id <> ?")
    .bind(user.id, old ? old.id : 0)
    .first();
  if (waiting >= CONTENT_WAITING[role] || (!old && total >= CONTENT_ROWS[role])) fail('full_content');
  if (role !== 'owner') await useLimit(c, user.id, 'content');

  const itsId = '(SELECT id FROM content WHERE slug = ?)';
  const saved = await DB.batch([
    old
      ? DB.prepare(
          "UPDATE content SET state = 'pending', body = ?, hash = ?, title = ?, message = ?, note = '', updated_at = ? WHERE id = ? AND owner_id = ? RETURNING id",
        ).bind(body, hash, title, message, c.now, old.id, user.id)
      : DB.prepare(
          'INSERT INTO content (slug, owner_id, kind, state, body, hash, title, message, created_at, updated_at) ' +
            "VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?) RETURNING id",
        ).bind(slug, user.id, clean.kind, body, hash, title, message, c.now, c.now),
    ...given.map((i) => DB.prepare('INSERT OR IGNORE INTO content_images (content_id, hash, data) SELECT id, ?, ? FROM content WHERE slug = ?').bind(i.hash, i.data, slug)),
    // What is on the air is read here and not before: it may have been published while this was arriving.
    DB.prepare(
      `DELETE FROM content_images WHERE content_id = ${itsId} AND hash NOT IN (SELECT value FROM json_each(?)) ` +
        "AND hash NOT IN (SELECT i.value FROM content c, json_each(c.live_meta, '$.images') i WHERE c.slug = ?)",
    ).bind(slug, JSON.stringify(needed), slug),
    // What was asked to be published is not this version.
    DB.prepare(`DELETE FROM content_approvals WHERE content_id = ${itsId}`).bind(slug),
    DB.prepare('INSERT OR IGNORE INTO creators (discord_id, slug, name, updated_at) VALUES (?, ?, ?, ?)').bind(user.id, publicId(), user.name, c.now),
  ]);
  if (!saved[0].results.length) fail('not_found');
  const sent = json({ id: saved[0].results[0].id });
  // No notice of what the owner sent.
  if (role === 'owner') return sent;
  const guide = clean.kind === 'guide';
  const embed = {
    color: EMBED_COLOR,
    author: { name: `${guide ? 'Guia' : 'Build'} para conferir${old && old.live_body ? ' (atualização)' : ''}` },
    title: md(title).slice(0, 256),
    description: `De **${md(creator ? creator.name : user.name)}** (<@${user.id}>)\nAbra o app em ${guide ? 'Guias' : 'Builds'} › Para aprovar.`,
  };
  c.ctx.waitUntil(postMessage(c.env, c.env.CHANNEL_CONTENT, { embeds: [embed] }));
  return sent;
}

// Drops what waits for approval; what is on the air stays.
async function withdrawContent(c, user, id) {
  const row = await contentRowOf(c, writer(user), id);
  if (row.owner_id !== user.id) fail('not_found');
  const DB = c.env.DB;
  const approvals = DB.prepare('DELETE FROM content_approvals WHERE content_id = ?').bind(id);
  if (!row.live_body) {
    await DB.batch([
      approvals,
      DB.prepare('DELETE FROM content_images WHERE content_id = (SELECT id FROM content WHERE id = ? AND live_body IS NULL)').bind(id),
      DB.prepare('DELETE FROM content WHERE id = ? AND live_body IS NULL').bind(id),
    ]);
    return json({ ok: true });
  }
  if (row.state === 'clear') return json({ ok: true });
  const live = JSON.parse(row.live_body);
  await DB.batch([
    approvals,
    DB.prepare(
      "UPDATE content SET state = 'clear', body = live_body, hash = live_hash, title = ?, message = '', note = '', updated_at = ? WHERE id = ? AND live_hash = ? AND state <> 'clear'",
    ).bind(live.title || live.name, c.now, id, row.live_hash),
  ]);
  return json({ ok: true });
}

const nextSeq = (DB) => DB.prepare('UPDATE content_feed SET seq = seq + 1 WHERE id = 1');
// Only when the person has something on the air: otherwise the published files stay the same.
const nextSeqOf = (DB, ownerId) =>
  DB.prepare('UPDATE content_feed SET seq = seq + 1 WHERE id = 1 AND EXISTS (SELECT 1 FROM content WHERE owner_id = ? AND live_body IS NOT NULL)').bind(ownerId);

// Only the owner takes something off the air. Nothing is lost: it goes back to the creator, who can send it again.
async function takeDownContent(c, user, id) {
  requireOwner(c, user.id);
  const row = await contentRowOf(c, writer(user), id);
  if (!row.live_body) fail('already');
  const DB = c.env.DB;
  await DB.batch([
    DB.prepare(
      "UPDATE content SET state = 'returned', live_body = NULL, live_hash = NULL, live_meta = NULL, live_sha = NULL, live_at = NULL, updated_at = ? WHERE id = ?",
    ).bind(c.now, id),
    // GitHub may drop files nothing points to: they are uploaded again if it comes back.
    DB.prepare('UPDATE content_images SET sha = NULL WHERE content_id = ?').bind(id),
    DB.prepare('DELETE FROM content_approvals WHERE content_id = ?').bind(id),
    // Some also come inside the app: this tells it not to show that copy either.
    DB.prepare('INSERT OR IGNORE INTO content_gone (slug) VALUES (?)').bind(row.slug),
    nextSeq(DB),
  ]);
  const synced = syncOrWarn(c);
  c.ctx.waitUntil(synced);
  // The app waits 10 s for an answer; after that the warning on Discord is what tells.
  const state = await Promise.race([synced, new Promise((r) => setTimeout(r, 8000))]);
  return json({ ok: true, late: state === 'failed' || state === 'more' });
}

async function returnContent(c, user, id, input) {
  requireOwner(c, user.id);
  const note = checked(() => proseOf(input.note, 3, 500, 'note'));
  const DB = c.env.DB;
  const [done] = await DB.batch([
    DB.prepare("UPDATE content SET state = 'returned', note = ?, updated_at = ? WHERE id = ? AND hash = ? AND state = 'pending' RETURNING id").bind(
      note,
      c.now,
      id,
      String(input.hash || ''),
    ),
    DB.prepare('DELETE FROM content_approvals WHERE content_id = ?').bind(id),
  ]);
  if (!done.results.length) fail('changed');
  return json({ ok: true });
}

// First step of publishing: a message on Discord that only the owner can confirm. A stolen app session stops here.
async function askToPublish(c, user, id, input) {
  requireOwner(c, user.id);
  const DB = c.env.DB;
  const row = await DB.prepare(
    'SELECT c.kind, c.title, c.hash, c.owner_id, c.live_body IS NOT NULL AS is_live, COALESCE(r.name, u.name) AS by_name FROM content c ' +
      "JOIN users u ON u.discord_id = c.owner_id AND u.status = 'ok' LEFT JOIN creators r ON r.discord_id = c.owner_id WHERE c.id = ? AND c.state = 'pending'",
  )
    .bind(id)
    .first();
  if (!row) fail('not_found');
  // The hash of what was on the screen: a version sent meanwhile was not read.
  if (row.hash !== input.hash) fail('changed');
  const code = newCode();
  const until = c.now + APPROVAL_TTL;
  const [, asked] = await DB.batch([
    DB.prepare('DELETE FROM content_approvals WHERE expires_at <= ? OR (content_id = ? AND hash <> ?)').bind(c.now, id, row.hash),
    DB.prepare(
      'INSERT INTO content_approvals (code, content_id, hash, expires_at) SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM content_approvals WHERE content_id = ?) RETURNING code',
    ).bind(code, id, row.hash, until, id),
  ]);
  // Clicked again: the message already on Discord still works, so no other one goes.
  if (!asked.results.length) {
    const open = await DB.prepare('SELECT expires_at FROM content_approvals WHERE content_id = ?').bind(id).first();
    return json({ until: open ? open.expires_at : 0 });
  }
  const embed = {
    color: EMBED_COLOR,
    author: { name: 'Confirmar publicação' },
    title: md(row.title).slice(0, 256),
    description:
      `${row.kind === 'guide' ? 'Guia' : 'Build'} de **${md(row.by_name)}** (<@${row.owner_id}>)${row.is_live ? ' · substitui a versão no ar' : ''}\n` +
      'Se não foi você que pediu no app, clique em Cancelar.',
    footer: { text: `Versão ${row.hash.slice(0, 8)} · vale por 30 minutos` },
  };
  const buttons = [
    { type: 2, style: 3, label: 'Publicar', custom_id: `pub:${code}` },
    { type: 2, style: 2, label: 'Cancelar', custom_id: `pubno:${code}` },
  ];
  if (!(await postMessage(c.env, c.env.CHANNEL_CONTENT, { embeds: [embed], components: [{ type: 1, components: buttons }] }))) {
    await DB.prepare('DELETE FROM content_approvals WHERE code = ?').bind(code).run();
    fail('discord');
  }
  return json({ until });
}

function publicEntry(row, body, now) {
  const { v: _v, kind, ...fields } = body;
  const { own, other, title, category, level, desc, cover } = body;
  const base = { id: row.slug, creator: own ? own.by.id : row.creator_slug, lang: body.lang, at: now };
  if (kind === 'build') return { ...fields, ...base };
  const titles = (g) => g.chapters.map((ch) => ch.title);
  return {
    ...base,
    title,
    category,
    level,
    desc,
    cover,
    readMin: own ? own.readMin : readMinutes(body),
    chapters: titles(body),
    hash: row.hash,
    ...(other && { other: { title: other.title, desc: other.desc, chapters: titles(other) } }),
    ...(own && { order: own.order }),
  };
}

const SYNC_TEXT = {
  done: 'Publicado. Aparece no app em alguns minutos.',
  failed: 'Aprovado, mas ainda não foi para o GitHub. Clique em Tentar de novo.',
  more: 'Aprovado. São muitos arquivos e parte já foi enviada. Clique em Continuar para enviar o resto.',
  busy: 'Aprovado. Outra publicação está em andamento e leva esta junto. Se não aparecer no app, clique em Tentar de novo.',
};
const syncButton = (label) => [{ type: 1, components: [{ type: 2, style: 1, label, custom_id: 'pubsync' }] }];
const SYNC_AGAIN = syncButton('Tentar de novo');
const SYNC_MORE = syncButton('Continuar');

// Second step: a click signed by Discord, from the owner's account.
async function publishButton(c, who, customId, token) {
  if (!isOwner(c.env, who.id)) return ephemeral(tr(who, MSG.owner));
  // Discord waits 3 s for an answer and GitHub takes longer: the message changes when it is done.
  const finish = async (title) => {
    const state = await syncFeed(c.env, c.now);
    await discordApi(c.env, 'PATCH', `/webhooks/${c.env.DISCORD_CLIENT_ID}/${encodeURIComponent(token)}/messages/@original`, {
      content: `${title ? `**${title}**\n` : ''}${SYNC_TEXT[state]}`,
      embeds: [],
      components: state === 'done' ? [] : state === 'more' ? SYNC_MORE : SYNC_AGAIN,
      allowed_mentions: { parse: [] },
    });
  };
  if (customId === 'pubsync') {
    c.ctx.waitUntil(finish(''));
    return { type: 6 };
  }
  const m = /^(pub|pubno):([A-Z]{8})$/.exec(customId);
  if (!m) fail('not_found');
  const DB = c.env.DB;
  const changeTo = (content) => ({ type: 7, data: { content, embeds: [], components: [] } });
  // Deleting with RETURNING makes the confirmation single-use.
  const ask = await DB.prepare('DELETE FROM content_approvals WHERE code = ? AND expires_at > ? RETURNING content_id, hash').bind(m[2], c.now).first();
  if (!ask) return changeTo('Essa confirmação venceu ou já foi usada. Aprove de novo no app.');
  if (m[1] === 'pubno') return changeTo('Cancelado. Nada foi publicado.');
  const stale = 'O envio mudou depois da sua leitura. Confira de novo no app.';
  const row = await DB.prepare(
    'SELECT c.slug, c.body, c.hash, c.title, r.slug AS creator_slug FROM content c JOIN creators r ON r.discord_id = c.owner_id ' +
      "JOIN users u ON u.discord_id = c.owner_id AND u.status = 'ok' WHERE c.id = ? AND c.hash = ? AND c.state = 'pending'",
  )
    .bind(ask.content_id, ask.hash)
    .first();
  if (!row) return changeTo(stale);
  const body = JSON.parse(row.body);
  const meta = JSON.stringify({ kind: body.kind, entry: publicEntry(row, body, c.now), by: body.own ? body.own.by : null, images: imagesOf(body) });
  const [done] = await DB.batch([
    DB.prepare(
      "UPDATE content SET live_body = body, live_hash = hash, live_meta = ?, live_sha = NULL, live_at = ?, approved_by = ?, state = 'clear', note = '', message = '' " +
        "WHERE id = ? AND hash = ? AND state = 'pending' RETURNING id",
    ).bind(meta, c.now, who.id, ask.content_id, ask.hash),
    DB.prepare('DELETE FROM content_gone WHERE slug IN (SELECT slug FROM content WHERE id = ? AND live_hash = ?)').bind(ask.content_id, ask.hash),
    nextSeq(DB),
  ]);
  if (!done.results.length) return changeTo(stale);
  c.ctx.waitUntil(finish(md(row.title)));
  return { type: 6 };
}

// ---------- signed files on GitHub ----------

class GitHubError extends Error {
  constructor(status) {
    super(`github HTTP ${status}`);
    this.status = status;
  }
}

async function github(env, method, path, body) {
  const repo = env.CONTENT_REPO || DEFAULT_CONTENT_REPO;
  if (!/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(repo)) throw new Error('CONTENT_REPO is not valid');
  const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${env.GITHUB_CONTENT_TOKEN}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'guia-servicos',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15e3),
  });
  if (!res.ok) throw new GitHubError(res.status);
  return res.json();
}

async function signedIndex(env, index) {
  const pkcs8 = bytesOf(String(env.CONTENT_SIGN_KEY || '').replace(/-----[^-]+-----|\s/g, ''));
  const key = await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, false, ['sign']);
  const payload = JSON.stringify(index);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, key, enc.encode(SIGN_PREFIX + payload)));
  return JSON.stringify({ payload, sig: btoa(String.fromCharCode(...sig)) });
}

// → [[path, sha]] of every file on the air, sending the ones GitHub does not have yet. null: not all of them fit in this run.
async function liveFiles(env, live) {
  const DB = env.DB;
  const files = [];
  let uploads = 0;
  const upload = async (content, encoding) => (await github(env, 'POST', '/git/blobs', { content, encoding })).sha;
  for (const r of live) {
    if (r.kind !== 'guide') continue;
    let sha = r.live_sha;
    if (!sha) {
      if (uploads++ >= UPLOADS_PER_RUN) return null;
      const row = await DB.prepare('SELECT live_body FROM content WHERE id = ? AND live_hash = ?').bind(r.id, r.live_hash).first();
      // Changed or taken down meanwhile: the next run has the new list.
      if (!row) return null;
      sha = await upload(row.live_body, 'utf-8');
      await DB.prepare('UPDATE content SET live_sha = ? WHERE id = ? AND live_hash = ?').bind(sha, r.id, r.live_hash).run();
    }
    files.push([`guides/${r.live_hash}.json`, sha]);
  }
  const { results: images } = await DB.prepare(
    'SELECT content_id, hash, sha FROM content_images WHERE content_id IN (SELECT id FROM content WHERE live_body IS NOT NULL)',
  ).all();
  const onAir = new Map(live.map((r) => [r.id, r.images]));
  for (const i of images) {
    // An image of a version still waiting is not public.
    if (!onAir.get(i.content_id)?.includes(i.hash)) continue;
    let sha = i.sha;
    if (!sha) {
      if (uploads++ >= UPLOADS_PER_RUN) return null;
      const row = await DB.prepare('SELECT data FROM content_images WHERE content_id = ? AND hash = ?').bind(i.content_id, i.hash).first();
      if (!row) return null;
      sha = await upload(row.data, 'base64');
      await DB.prepare('UPDATE content_images SET sha = ? WHERE content_id = ? AND hash = ?').bind(sha, i.content_id, i.hash).run();
    }
    files.push([`images/${i.hash}.webp`, sha]);
  }
  return [...new Map(files)];
}

// → true | false | 'more' (part of the files went, the next run sends the rest).
// Files are named by their hash and the signed index lists the hashes: nobody can swap one without breaking the signature.
async function uploadFeed(env, seq, now, stillMine) {
  const DB = env.DB;
  const [rows, people, gone] = await DB.batch([
    DB.prepare('SELECT id, live_meta, live_hash, live_sha FROM content WHERE live_body IS NOT NULL ORDER BY live_at DESC, id DESC'),
    DB.prepare('SELECT slug, name, role, twitch, youtube FROM creators WHERE discord_id IN (SELECT owner_id FROM content WHERE live_body IS NOT NULL)'),
    DB.prepare('SELECT slug FROM content_gone'),
  ]);
  const live = rows.results.map(({ live_meta: meta, ...r }) => ({ ...r, ...JSON.parse(meta) }));
  const files = await liveFiles(env, live);
  if (!files) return 'more';
  const entries = (kind) => live.filter((r) => r.kind === kind).map((r) => r.entry);
  const used = new Set(live.map((r) => r.entry.creator));
  const accounts = people.results.filter((p) => used.has(p.slug)).map((p) => ({
    id: p.slug,
    name: p.name,
    twitch: p.twitch,
    youtube: p.youtube,
    partner: p.role === 'partner',
  }));
  // A credited creator may have no account here; the account wins when there is one.
  const credited = live.filter((r) => r.by).map((r) => ({ ...r.by, partner: false }));
  const creators = [...new Map([...credited, ...accounts].map((p) => [p.id, p])).values()];
  const index = await signedIndex(env, { v: 1, seq, at: now, creators, gone: gone.results.map((r) => r.slug), guides: entries('guide'), builds: entries('build') });
  const blob = (path, rest) => ({ path, mode: '100644', type: 'blob', ...rest });
  let tree;
  try {
    tree = await github(env, 'POST', '/git/trees', { tree: [blob('index.json', { content: index }), ...files.map(([path, sha]) => blob(path, { sha }))] });
  } catch (err) {
    // GitHub cleaned up a file that was out of use: everything goes up again on the next try.
    if (err instanceof GitHubError && (err.status === 404 || err.status === 422)) {
      await DB.batch([DB.prepare('UPDATE content SET live_sha = NULL'), DB.prepare('UPDATE content_images SET sha = NULL')]);
    }
    throw err;
  }
  // One parentless commit, force-pushed: what is taken down does not stay in a history.
  const commit = await github(env, 'POST', '/git/commits', {
    message: 'Conteúdo',
    tree: tree.sha,
    parents: [],
    author: COMMIT_AUTHOR,
    committer: COMMIT_AUTHOR,
  });
  // Slower than the lock: another run took over, and its list is newer.
  if (!(await stillMine())) return false;
  await github(env, 'PATCH', '/git/refs/heads/main', { sha: commit.sha, force: true });
  return true;
}

// → done | more | failed | busy. One run at a time; a change that lands meanwhile is taken by the same run.
async function syncFeed(env, now) {
  const DB = env.DB;
  const lock = now + FEED_LOCK;
  const unlock = (done) => DB.prepare('UPDATE content_feed SET lock_until = 0, done_seq = MAX(done_seq, ?) WHERE id = 1 AND lock_until = ? RETURNING id').bind(done, lock).first();
  const stillMine = () => DB.prepare('SELECT 1 AS x FROM content_feed WHERE id = 1 AND lock_until = ?').bind(lock).first();
  for (let turn = 0; turn < 3; turn++) {
    const claim = await DB.prepare('UPDATE content_feed SET lock_until = ? WHERE id = 1 AND lock_until <= ? AND done_seq < seq RETURNING seq')
      .bind(lock, now)
      .first();
    if (!claim) {
      const feed = await DB.prepare('SELECT seq, done_seq FROM content_feed WHERE id = 1').first();
      return feed && feed.done_seq >= feed.seq ? 'done' : 'busy';
    }
    let ok = false;
    try {
      if (!env.GITHUB_CONTENT_TOKEN || !env.CONTENT_SIGN_KEY) throw new Error('secrets are missing');
      ok = await uploadFeed(env, claim.seq, now, stillMine);
    } catch (err) {
      // 401 or 403: the GitHub token expired or lost the repository.
      console.error(`content not published: ${err && err.message}`);
    }
    if (!(await unlock(ok === true ? claim.seq : 0))) return 'busy';
    if (ok === 'more') return 'more';
    if (!ok) return 'failed';
  }
  return 'busy';
}

// For what has no message on Discord to say that it failed.
async function syncOrWarn(c) {
  const state = await syncFeed(c.env, c.now);
  if (state === 'failed') {
    await postMessage(c.env, c.env.CHANNEL_CONTENT, { content: 'O GitHub não respondeu: a última mudança ainda não chegou ao app de todos.', components: SYNC_AGAIN });
  }
  if (state === 'more') {
    await postMessage(c.env, c.env.CHANNEL_CONTENT, { content: 'A última mudança tem muitos arquivos e parte já foi enviada. Clique em Continuar para enviar o resto.', components: SYNC_MORE });
  }
  return state;
}

// Before migrate-007 the tables do not exist, and the rest of the Worker must keep working.
async function withContentTables(run) {
  try {
    await run();
  } catch (err) {
    if (!missingTable(err)) throw err;
  }
}

const dailyContent = (env, now) =>
  withContentTables(async () => {
    await env.DB.prepare('DELETE FROM content_approvals WHERE expires_at <= ?').bind(now).run();
    await syncFeed(env, now);
  });

// /desligar: what was never published goes away with the account. What is on the air stays, without the Discord id: only the owner takes it down.
const wipeContent = (c, id) =>
  withContentTables(async () => {
    const DB = c.env.DB;
    await DB.batch([
      DB.prepare('DELETE FROM content_approvals WHERE content_id IN (SELECT id FROM content WHERE owner_id = ?)').bind(id),
      DB.prepare('DELETE FROM content_images WHERE content_id IN (SELECT id FROM content WHERE owner_id = ? AND live_body IS NULL)').bind(id),
      DB.prepare('DELETE FROM content WHERE owner_id = ? AND live_body IS NULL').bind(id),
      DB.prepare(
        'DELETE FROM content_images WHERE content_id IN (SELECT id FROM content WHERE owner_id = ?) ' +
          "AND hash NOT IN (SELECT i.value FROM content c, json_each(c.live_meta, '$.images') i WHERE c.id = content_images.content_id)",
      ).bind(id),
      DB.prepare(
        "UPDATE content SET state = 'clear', body = live_body, hash = live_hash, message = '', note = '', " +
          "title = COALESCE(json_extract(live_body, '$.title'), json_extract(live_body, '$.name')), " +
          "owner_id = (SELECT 'gone:' || slug FROM creators WHERE discord_id = ?1) WHERE owner_id = ?1",
      ).bind(id),
      DB.prepare("UPDATE creators SET discord_id = 'gone:' || slug WHERE discord_id = ? AND EXISTS (SELECT 1 FROM content WHERE owner_id = 'gone:' || creators.slug)").bind(id),
      DB.prepare('DELETE FROM creators WHERE discord_id = ?').bind(id),
    ]);
  });

const PARTNER_FIELDS = {
  nome: ['O nome precisa de 2 a 40 letras.', 'The name needs 2 to 40 letters.'],
  perfil: ['O perfil precisa de 2 a 30 letras minúsculas ou números, sem espaço nem acento.', 'The profile needs 2 to 30 lowercase letters or numbers, with no spaces or accents.'],
  twitch: ['O link da Twitch não vale. Exemplo: `https://www.twitch.tv/zahduk`', 'The Twitch link is not valid. Example: `https://www.twitch.tv/zahduk`'],
  youtube: ['O link do YouTube não vale. Exemplo: `https://www.youtube.com/@zahduk`', 'The YouTube link is not valid. Example: `https://www.youtube.com/@zahduk`'],
};
const PARTNER_HOSTS = { twitch: /^https:\/\/(?:www\.)?twitch\.tv\/./i, youtube: /^https:\/\/(?:(?:www|m)\.)?youtube\.com\/./i };

// /parceiro: the owner says who may send, straight from the person's Discord account.
async function partnerCommand(c, who, data) {
  requireOwner(c, who.id);
  const { sub: action, o } = readOptions(data);
  const id = String(o.usuario || '');
  if (!RE.snowflake.test(id)) fail('bad_input');
  const DB = c.env.DB;
  if (action === 'remover') {
    await DB.batch([DB.prepare("UPDATE creators SET role = 'community', updated_at = ? WHERE discord_id = ?").bind(c.now, id), nextSeqOf(DB, id)]);
    c.ctx.waitUntil(syncOrWarn(c));
    return ephemeral(
      tr(who, [`<@${id}> não envia mais como parceiro. O que já está no ar continua.`, `<@${id}> can no longer send as a partner. What is already up stays.`]),
    );
  }
  // Every wrong field is named at once.
  const wrong = [];
  const read = (key, run) => {
    try {
      return run();
    } catch (err) {
      if (!err || (err.message !== 'bad_content' && err.code !== 'bad_input')) throw err;
      wrong.push(tr(who, PARTNER_FIELDS[key]));
      return '';
    }
  };
  const name = read('nome', () => proseOf(o.nome, 2, 40, 'name'));
  const profile = o.perfil == null ? null : read('perfil', () => field(String(o.perfil).toLowerCase(), CREATOR_RE));
  // null keeps the saved link; "-" removes it.
  const linkIn = (k) => {
    const text = String(o[k] ?? '').trim();
    if (!text) return null;
    return text === '-' ? '' : read(k, () => field(linkOf(text, k).url, PARTNER_HOSTS[k]));
  };
  const links = ['twitch', 'youtube'].map(linkIn);
  if (wrong.length) return ephemeral(wrong.join('\n'));
  // Someone who left with /desligar and came back: what stayed on the air is theirs again.
  const left = `gone:${profile}`;
  try {
    await DB.batch([
      ...(profile
        ? [
            DB.prepare('UPDATE content SET owner_id = ? WHERE owner_id = ?').bind(id, left),
            // The row that stayed has the links, so it takes the place of a newer one.
            DB.prepare('DELETE FROM creators WHERE discord_id = ?1 AND EXISTS (SELECT 1 FROM creators WHERE discord_id = ?2)').bind(id, left),
            DB.prepare('UPDATE creators SET discord_id = ? WHERE discord_id = ?').bind(id, left),
          ]
        : []),
      DB.prepare(
        "INSERT INTO creators (discord_id, slug, name, role, twitch, youtube, updated_at) VALUES (?1, ?2, ?3, 'partner', COALESCE(?4, ''), COALESCE(?5, ''), ?6) ON CONFLICT (discord_id) DO UPDATE SET " +
          "name = excluded.name, role = 'partner', twitch = COALESCE(?4, twitch), youtube = COALESCE(?5, youtube), updated_at = excluded.updated_at" +
          (profile ? ', slug = excluded.slug' : ''),
      ).bind(id, profile || publicId(), name, ...links, c.now),
      ...(profile
        ? // Not what goes under someone else's name.
          [DB.prepare("UPDATE content SET live_meta = json_set(live_meta, '$.entry.creator', ?) WHERE owner_id = ? AND json_extract(live_meta, '$.entry.creator') IS NOT NULL AND json_extract(live_meta, '$.by') IS NULL").bind(profile, id)]
        : []),
      nextSeqOf(DB, id),
    ]);
  } catch (err) {
    if (isConstraint(err)) return ephemeral(tr(who, ['Esse perfil já é de outra conta.', 'That profile belongs to another account.']));
    throw err;
  }
  c.ctx.waitUntil(syncOrWarn(c));
  return ephemeral(
    tr(who, [
      `<@${id}> agora é parceiro como **${md(name)}**. No app: Guias › Meus envios.`,
      `<@${id}> is now a partner as **${md(name)}**. In the app: Guides › My submissions.`,
    ]),
  );
}

const contentRoute = (method, end, run, hasBody = false) => [
  method,
  new RegExp(`^/v1/content/(\\d{1,15})${end}$`),
  async (c, req, user, m) => run(c, user, intId(m[1]), hasBody ? await readJson(req) : null),
];
const CONTENT_ROUTES = [
  ['GET', /^\/v1\/content$/, contentHome],
  ['GET', /^\/v1\/content\/queue$/, contentQueue],
  ['POST', /^\/v1\/content$/, async (c, req, user) => sendContent(c, user, await readJson(req, MAX_CONTENT_BODY))],
  contentRoute('GET', '', readContent),
  contentRoute('POST', '/withdraw', withdrawContent),
  contentRoute('POST', '/take-down', takeDownContent),
  contentRoute('POST', '/return', returnContent, true),
  contentRoute('POST', '/approve', askToPublish, true),
];

// ---------- app API ----------

async function getMe(c, request, user) {
  const DB = c.env.DB;
  const [links, services, rep] = await DB.batch([
    DB.prepare('SELECT id, character, account, league, verified_at FROM links WHERE discord_id = ? ORDER BY id').bind(user.id),
    DB.prepare(`${SERVICE_SELECT} WHERE s.discord_id = ? AND s.expires_at > ? ORDER BY s.created_at DESC`).bind(user.id, c.now),
    repStmt(c, user.id),
  ]);
  const r = toRep(rep.results[0]);
  return json({
    user: { id: user.id, name: user.name },
    links: links.results.map(linkOut),
    services: services.results.map((s) => serviceOut(s, r)),
    rep: r,
    verifyUrl: /^https:\/\/(discord\.com|discord\.gg)\//.test(c.env.VERIFY_URL || '') ? c.env.VERIFY_URL : null,
  });
}

async function getRequests(c, request, user) {
  const rows = await c.env.DB.prepare(
    'SELECT r.id, r.service_id, r.character, r.title, r.qty, r.created_at, r.vouched, s.kind AS svc_kind, ' +
      'EXISTS (SELECT 1 FROM vouches v WHERE v.provider_id = r.provider_id AND v.voter_id = r.requester_id AND v.created_at > ?) AS rated_seller FROM requests r ' +
      'LEFT JOIN services s ON s.id = r.service_id WHERE r.requester_id = ? AND r.created_at > ? ORDER BY r.created_at DESC LIMIT 100',
  )
    .bind(c.now - VOUCH_REPEAT, user.id, c.now - VOUCH_MAX)
    .all();
  return json({ requests: rows.results.map((r) => requestOut(r, c.now)) });
}

const ROUTES = [
  ['GET', /^\/v1\/me$/, getMe],
  ['POST', /^\/v1\/links$/, async (c, req, user) => json({ link: await addLink(c, user, await readJson(req)) })],
  ['DELETE', /^\/v1\/links\/(\d{1,15})$/, async (c, req, user, m) => (await removeLink(c, writer(user), intId(m[1])), json({ ok: true }))],
  ['POST', /^\/v1\/services$/, async (c, req, user) => json({ service: await createService(c, user, await readJson(req), true) })],
  ['POST', /^\/v1\/services\/(\d{1,15})\/renew$/, async (c, req, user, m) => json({ service: await renewService(c, user, intId(m[1])) })],
  ['DELETE', /^\/v1\/services\/(\d{1,15})$/, async (c, req, user, m) => (await deleteService(c, writer(user), intId(m[1])), json({ ok: true }))],
  [
    'POST',
    /^\/v1\/requests$/,
    async (c, req, user) => {
      const body = await readJson(req);
      return json({ request: (await createRequest(c, user, intId(body.serviceId), body.qty)).request });
    },
  ],
  ['GET', /^\/v1\/requests$/, getRequests],
  ...CONTENT_ROUTES,
  [
    'POST',
    /^\/v1\/vouches$/,
    async (c, req, user) => {
      const body = await readJson(req);
      return json({ ok: true, rep: await vouchFor(c, user, intId(body.requestId), body.stars, body.text, 'app') });
    },
  ],
  [
    'POST',
    /^\/v1\/logout$/,
    async (c, req, user) => {
      // Signing out takes the ads down: nobody can answer for them anymore.
      const DB = c.env.DB;
      const [, gone] = await withNewCols(
        (cols) =>
          DB.batch([
            DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(user.tokenHash),
            DB.prepare(`DELETE FROM services WHERE discord_id = ? RETURNING league, kind${cols}`).bind(user.id),
          ]),
        POST_COLS,
      );
      for (const r of gone.results) invalidate(c, r.league, r.kind);
      deletePosts(c, gone.results);
      return json({ ok: true });
    },
  ],
];

async function route(c, request, url) {
  const { pathname: p } = url;
  const m = request.method;
  // Discord's own servers call /discord (signed), so it is not keyed by address.
  if (p.startsWith('/oauth/')) await rateLimit(c.env.RL_OAUTH, clientBucket(request));
  else if (p !== '/discord' && !ROUTES.some(([method, re]) => method === m && re.test(p))) await rateLimit(c.env.RL_PUBLIC, clientBucket(request));
  if (m === 'GET' && p === '/oauth/start') return oauthStart(c, request, url);
  if (m === 'GET' && p === '/oauth/callback') return url.searchParams.has('error') ? page('denied', 400) : oauthCallback(c, request, url);
  if (m === 'GET' && p === '/oauth/done') return page('done');
  if (m === 'POST' && p === '/oauth/claim') return oauthClaim(c, request);
  if (m === 'POST' && p === '/discord') return discordInteraction(c, request);
  if (m === 'GET' && p === '/v1/services') return listServices(c, request, url);
  const rep = m === 'GET' && /^\/v1\/rep\/(\d{17,20})$/.exec(p);
  if (rep) return json({ rep: await repOf(c, rep[1]) });
  const hit = ROUTES.find(([method, re]) => method === m && re.test(p));
  if (!hit) fail('not_found');
  // The session lookup reads D1, so the address goes first; then each account gets its own budget.
  await rateLimit(c.env.RL_AUTH, `ip:${clientBucket(request)}`);
  const user = await sessionUser(c, request);
  await rateLimit(c.env.RL_AUTH, `u:${user.id}`);
  return hit[2](c, request, user, hit[1].exec(p));
}

// ---------- Discord interactions ----------

let keyCache = { hex: '', key: null };

async function verifyDiscord(env, headers, raw) {
  const sig = hexBytes(headers.get('x-signature-ed25519') || '');
  const ts = headers.get('x-signature-timestamp') || '';
  const hex = env.DISCORD_PUBLIC_KEY || '';
  if (!sig || sig.length !== 64 || !/^\d{1,13}$/.test(ts) || !hex) return false;
  // A captured signed click (an approval, say) must not be replayable later.
  if (Math.abs(Date.now() / 1000 - Number(ts)) > INTERACTION_SKEW_S) return false;
  try {
    if (keyCache.hex !== hex) {
      const bytes = hexBytes(hex);
      if (!bytes || bytes.length !== 32) return false;
      keyCache = { hex, key: await crypto.subtle.importKey('raw', bytes, { name: 'Ed25519' }, false, ['verify']) };
    }
    return await crypto.subtle.verify({ name: 'Ed25519' }, keyCache.key, sig, enc.encode(ts + raw));
  } catch {
    return false;
  }
}

const MSG = {
  bad_input: ['Algum campo está inválido. Confira e tente de novo.', 'Some field is invalid. Check it and try again.'],
  login: [
    'Você ainda não entrou no Guia do Exilado. Abra o app, vá em Serviços e clique em Entrar com o Discord (ou use /ligar aqui).',
    'You have not signed in to Guia do Exilado yet. Open the app, go to Services and click Sign in with Discord (or use /ligar here).',
  ],
  banned: ['Sua conta está bloqueada aqui.', 'Your account is blocked here.'],
  not_found: ['Não encontrei isso.', 'I could not find that.'],
  taken: ['Esse personagem já está ligado a outra pessoa.', 'That character is already linked to someone else.'],
  limit: ['Você chegou ao limite. Tente mais tarde.', 'You reached the limit. Try again later.'],
  full_service: ['Você já tem 2 serviços no ar. Apague um para anunciar outro.', 'You already have 2 services up. Delete one to post another.'],
  full_sell: ['Você já tem 4 vendas no ar. Apague uma para anunciar outra.', 'You already have 4 sales up. Delete one to post another.'],
  too_soon: ['Ainda é cedo: espere 15 minutos depois do pedido.', 'Too soon: wait 15 minutes after the request.'],
  young: ['Sua conta do Discord é muito nova para avaliar.', 'Your Discord account is too new to rate.'],
  not_verified: [
    'Esse personagem ainda não foi conferido. Abra um ticket na sala # 🛡️ | suporte para a equipe conferir.',
    'This character is not verified yet. Open a ticket in the # 🛡️ | suporte channel so the team can verify it.',
  ],
  self: ['Isso não vale para você mesmo.', 'You cannot do that to yourself.'],
  already: ['Isso já foi feito.', 'That was already done.'],
  server: ['Algo deu errado. Tente de novo.', 'Something went wrong. Try again.'],
  staff: ['Só a equipe pode usar isso.', 'Only staff can use this.'],
  noVouch: ['Não achei um pedido seu para essa pessoa nos últimos 14 dias.', 'I found no request of yours to that person in the last 14 days.'],
  verified: ['Esse personagem já foi conferido; não dá para liberar.', 'That character is already verified; it cannot be released.'],
  busy: ['Muitos pedidos agora. Espere um minuto.', 'Too many requests right now. Wait a minute.'],
  owner: ['Só o autor do app pode usar isso.', 'Only the author of the app can use this.'],
};
const TIER_NAMES = {
  none: ['Sem selo', 'No tier'],
  bronze: ['Bronze', 'Bronze'],
  silver: ['Prata', 'Silver'],
  gold: ['Ouro', 'Gold'],
  platinum: ['Platina', 'Platinum'],
};

const tr = (who, pair) => (String(who.locale || '').startsWith('pt') ? pair[0] : pair[1]);
const ephemeral = (content, extra = {}) => ({ type: 4, data: { content, flags: 64, allowed_mentions: { parse: [] }, ...extra } });
const publicReply = (content, extra = {}) => ({ type: 4, data: { content, allowed_mentions: { parse: [] }, ...extra } });

function readOptions(data) {
  let list = (data && data.options) || [];
  let sub = null;
  if (list[0] && list[0].type === 1) {
    sub = list[0].name;
    list = list[0].options || [];
  }
  return { sub, o: Object.fromEntries(list.map((x) => [x.name, x.value])) };
}

function isStaff(env, who) {
  const ids = String(env.STAFF_ROLES || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return ids.length > 0 && who.roles.some((r) => ids.includes(r));
}

function requireStaff(c, who) {
  if (!isStaff(c.env, who)) throw new ApiError('staff', 403);
}

async function linkedUser(c, who) {
  const user = await c.env.DB.prepare('SELECT discord_id AS id, name, status FROM users WHERE discord_id = ?').bind(who.id).first();
  if (!user) fail('login');
  return user;
}

async function linkByName(c, name, ownerId) {
  const key = field(name, RE.character).toLowerCase();
  const sql = 'SELECT id, discord_id, character, league, verified_at FROM links WHERE character_key = ?' + (ownerId ? ' AND discord_id = ?' : '');
  const link = await c.env.DB.prepare(sql)
    .bind(...(ownerId ? [key, ownerId] : [key]))
    .first();
  if (!link) fail('not_found');
  return link;
}

function resolvedName(data, id) {
  const u = data && data.resolved && data.resolved.users && data.resolved.users[id];
  return displayName(u);
}

function repCard(who, name, rep) {
  const avg = rep.average == null ? '' : ` · ${tr(who, ['média', 'average'])} ${rep.average}`;
  return {
    embeds: [
      {
        title: name,
        color: 0xd98a4a,
        description: `${tr(who, ['Reputação', 'Reputation'])}: **${rep.count}** · ${tr(who, TIER_NAMES[rep.tier])}${avg}`,
      },
    ],
  };
}

function newCode() {
  const out = [];
  while (out.length < 8) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      // 234 = 9 * 26: drop the tail so every letter is equally likely.
      if (b < 234 && out.length < 8) out.push(String.fromCharCode(65 + (b % 26)));
    }
  }
  return out.join('');
}

const COMMAND_HANDLERS = {
  async ligar(c, who) {
    const url = `${c.base}/oauth/start`;
    return ephemeral(tr(who, ['Clique para ligar sua conta do Discord ao Guia do Exilado.', 'Click to link your Discord account to Guia do Exilado.']), {
      components: [{ type: 1, components: [{ type: 2, style: 5, label: tr(who, ['Ligar conta', 'Link account']), url }] }],
    });
  },

  async personagem(c, who, data) {
    const { sub, o } = readOptions(data);
    const user = await linkedUser(c, who);
    if (sub === 'adicionar') {
      const link = await addLink(c, user, { character: o.nome, account: o.conta, league: o.liga });
      return ephemeral(tr(who, [`Personagem **${md(link.character)}** ligado.`, `Character **${md(link.character)}** linked.`]));
    }
    writer(user);
    const link = await linkByName(c, o.nome, user.id);
    await removeLink(c, user, link.id);
    return ephemeral(tr(who, [`Personagem **${md(link.character)}** removido.`, `Character **${md(link.character)}** removed.`]));
  },

  async servico(c, who, data) {
    const { o } = readOptions(data);
    const user = writer(await linkedUser(c, who));
    const link = await linkByName(c, o.personagem, user.id);
    const s = await createService(
      c,
      user,
      { linkId: link.id, kind: 'service', type: o.tipo, title: o.titulo, amount: o.preco, currency: o.moeda, details: o.detalhes },
      false,
    );
    return ephemeral(tr(who, [`Serviço anunciado (ID ${s.id}). Ele some em 7 dias.`, `Service posted (ID ${s.id}). It expires in 7 days.`]));
  },

  async pedir(c, who, data) {
    const { o } = readOptions(data);
    const user = writer(await linkedUser(c, who));
    const key = field(o.personagem, RE.character).toLowerCase();
    const row = await c.env.DB.prepare(
      "SELECT s.id FROM services s JOIN links l ON l.id = s.link_id WHERE l.character_key = ? AND l.verified_at IS NOT NULL AND s.kind = 'service' AND s.expires_at > ? ORDER BY s.created_at DESC LIMIT 1",
    )
      .bind(key, c.now)
      .first();
    if (!row) fail('not_found');
    const { service: s } = await createRequest(c, user, row.id);
    const whisper = tr(who, [
      `@${s.character} Olá! Quero o seu serviço "${s.title}" (${priceText(s)}).`,
      `@${s.character} Hi! I would like your service "${s.title}" (${priceText(s)}).`,
    ]);
    return ephemeral(`${tr(who, ['Pedido anotado. Copie e mande no jogo:', 'Request saved. Copy and send it in game:'])}\n\`\`\`\n${whisper.replace(/`/g, "'")}\n\`\`\``);
  },

  async vouch(c, who, data) {
    const { o } = readOptions(data);
    const user = writer(await linkedUser(c, who));
    const providerId = String(o.usuario || '');
    if (!RE.snowflake.test(providerId)) fail('bad_input');
    if (providerId === user.id) fail('self');
    const rows = await c.env.DB.prepare(
      'SELECT id, created_at FROM requests WHERE requester_id = ? AND created_at > ? AND provider_id = ? AND +vouched = 0 ORDER BY created_at DESC LIMIT 20',
    )
      .bind(user.id, c.now - VOUCH_MAX, providerId)
      .all();
    if (!rows.results.length) return ephemeral(tr(who, MSG.noVouch));
    const open = rows.results.find((r) => c.now - r.created_at >= VOUCH_MIN);
    if (!open) fail('too_soon');
    const rep = await vouchFor(c, user, open.id, o.estrelas, o.texto, 'discord');
    return ephemeral(tr(who, [`Avaliação enviada. Reputação de <@${providerId}>: ${rep.count}.`, `Rating sent. <@${providerId}> reputation: ${rep.count}.`]));
  },

  async rep(c, who, data) {
    const { sub, o } = readOptions(data);
    let id;
    let name;
    let verified = true;
    if (sub === 'personagem') {
      const link = await linkByName(c, o.nome, null);
      id = link.discord_id;
      name = link.character;
      verified = !!link.verified_at;
    } else {
      id = String(o.usuario || '');
      if (!RE.snowflake.test(id)) fail('bad_input');
      const row = await c.env.DB.prepare('SELECT name FROM users WHERE discord_id = ?').bind(id).first();
      name = row ? row.name : resolvedName(data, id);
    }
    const card = repCard(who, name, await repOf(c, id));
    // Anyone can type a famous seller's character, or a friend's, before the team checks it.
    if (!verified) card.embeds[0].footer = { text: tr(who, ['Personagem ainda não conferido: a equipe não confirmou que é dessa pessoa.', 'Character not verified yet: the team has not confirmed it belongs to this person.']) };
    return publicReply('', card);
  },

  async desligar(c, who) {
    const user = writer(await linkedUser(c, who));
    await deleteUserData(c, user.id);
    c.ctx.waitUntil(userRoles(c.env, user.id, false, ALL_ROLES));
    return ephemeral(tr(who, ['Seus dados foram apagados. As avaliações que você recebeu e o que já foi publicado em Guias e Builds continuam.', 'Your data was deleted. Ratings you received and what was already published in Guides and Builds are kept.']));
  },

  async conferir(c, who, data) {
    requireStaff(c, who);
    const { o } = readOptions(data);
    const target = String(o.usuario || '');
    if (!RE.snowflake.test(target)) fail('bad_input');
    let link;
    try {
      link = await linkByName(c, o.personagem, null);
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== 'not_found') throw err;
      const name = md(String(o.personagem));
      return ephemeral(
        tr(who, [
          `**${name}** ainda não está cadastrado no app. A pessoa precisa entrar com o Discord no app e cadastrar o personagem em Meus personagens. Depois, use /conferir de novo.`,
          `**${name}** is not registered in the app yet. The person needs to sign in with Discord in the app and add the character in My characters. Then use /conferir again.`,
        ]),
      );
    }
    // Someone else holding the name without proof: approving this check hands the character to the target.
    let claim = null;
    if (link.discord_id !== target) {
      if (link.verified_at != null) fail('taken');
      const user = await c.env.DB.prepare('SELECT status FROM users WHERE discord_id = ?').bind(target).first();
      // MSG.login talks to the caller; here the staff member needs to hear about the target.
      if (!user)
        return ephemeral(
          tr(who, [
            `<@${target}> ainda não entrou no app com o Discord. Peça para entrar em Serviços e depois use /conferir de novo.`,
            `<@${target}> has not signed in to the app with Discord yet. Ask them to sign in under Services, then use /conferir again.`,
          ]),
        );
      if (user.status !== 'ok') fail('banned');
      claim = { id: target, account: field(o.conta, RE.account) };
    }
    const code = newCode();
    // Only a takeover needs the migrate-005 columns; a plain check works on the old table too.
    const insert = claim
      ? c.env.DB.prepare('INSERT INTO verify_codes (code, link_id, staff_id, expires_at, claimant_id, account) VALUES (?, ?, ?, ?, ?, ?)').bind(
          code,
          link.id,
          who.id,
          c.now + CODE_TTL,
          claim.id,
          claim.account,
        )
      : c.env.DB.prepare('INSERT INTO verify_codes (code, link_id, staff_id, expires_at) VALUES (?, ?, ?, ?)').bind(code, link.id, who.id, c.now + CODE_TTL);
    await insert.run();
    const ch = md(link.character);
    // The whisper needs an in-game name: the staff member's own declared character, if any.
    const mine = await c.env.DB.prepare('SELECT character FROM links WHERE discord_id = ? ORDER BY id LIMIT 1').bind(who.id).first();
    // Ready to paste in the game chat; without a staff character only the code goes.
    const line = mine ? `@${mine.character} GDE ${code}` : `GDE ${code}`;
    const to = mine ? ` (<@${who.id}>)` : ` para <@${who.id}>`;
    // Public in the ticket, so Portuguese for everyone, like the button.
    const text = `<@${target}>, falta pouco:\n1. Entre no jogo com **${ch}**.\n2. Copie a linha abaixo e cole no chat do jogo${to}.\n3. Avise aqui quando mandar.\nA linha vale por 30 minutos.\n\`\`\`\n${line}\n\`\`\``;
    return publicReply(text, {
      allowed_mentions: { parse: [], users: [target] },
      components: [{ type: 1, components: [{ type: 2, style: 3, label: 'Aprovar', custom_id: `approve:${code}` }] }],
    });
  },

  async banir(c, who, data) {
    requireStaff(c, who);
    const { o } = readOptions(data);
    const id = String(o.usuario || '');
    if (!RE.snowflake.test(id) || isOwner(c.env, id)) fail('bad_input');
    const reason = cleanText(o.motivo, 1, 300);
    const DB = c.env.DB;
    // A ban also ends their sessions and takes their ads (and the channel cards) down, not just future writes.
    const [, , gone] = await withNewCols(
      (cols) =>
        DB.batch([
          DB.prepare(
            "INSERT INTO users (discord_id, name, status, ban_reason, created_at, updated_at) VALUES (?, ?, 'banned', ?, ?, ?) " +
              "ON CONFLICT (discord_id) DO UPDATE SET status = 'banned', ban_reason = excluded.ban_reason, updated_at = excluded.updated_at",
          ).bind(id, resolvedName(data, id), reason, c.now, c.now),
          DB.prepare('DELETE FROM sessions WHERE discord_id = ?').bind(id),
          DB.prepare(`DELETE FROM services WHERE discord_id = ? RETURNING league, kind${cols}`).bind(id),
        ]),
      POST_COLS,
    );
    listMemo.clear();
    for (const r of gone.results) invalidate(c, r.league, r.kind);
    deletePosts(c, gone.results);
    c.ctx.waitUntil(userRoles(c.env, id, false, ALL_ROLES));
    return ephemeral(tr(who, [`<@${id}> bloqueado.`, `<@${id}> banned.`]));
  },

  parceiro: partnerCommand,

  async desbanir(c, who, data) {
    requireStaff(c, who);
    const { o } = readOptions(data);
    const id = String(o.usuario || '');
    const row = await c.env.DB.prepare(
      "UPDATE users SET status = 'ok', ban_reason = NULL, updated_at = ? WHERE discord_id = ? " +
        'RETURNING discord_id, rep_total, rep_good, rep_sum, EXISTS (SELECT 1 FROM links WHERE links.discord_id = users.discord_id AND verified_at IS NOT NULL) AS verified',
    )
      .bind(c.now, id)
      .first();
    if (!row) fail('not_found');
    listMemo.clear();
    const tier = TIERS.find(([t]) => t === toRep(row).tier);
    c.ctx.waitUntil(userRoles(c.env, id, true, ['ROLE_LINKED', ...(row.verified ? ['ROLE_VERIFIED'] : []), ...(tier ? [tier[2]] : [])]));
    return ephemeral(tr(who, [`<@${id}> desbloqueado.`, `<@${id}> unbanned.`]));
  },

  async apagar(c, who, data) {
    requireStaff(c, who);
    const { o } = readOptions(data);
    const id = intId(o.servico_id);
    const row = await withNewCols((cols) => c.env.DB.prepare(`DELETE FROM services WHERE id = ? RETURNING league, kind${cols}`).bind(id).first(), POST_COLS);
    if (!row) fail('not_found');
    invalidate(c, row.league, row.kind);
    deletePosts(c, [row]);
    return ephemeral(tr(who, ['Serviço apagado.', 'Service deleted.']));
  },

  // By rating id (the request id), or every rating one voter gave one provider.
  async 'remover-avaliacao'(c, who, data) {
    requireStaff(c, who);
    const { o } = readOptions(data);
    const DB = c.env.DB;
    let where;
    if (o.avaliacao_id != null) {
      where = DB.prepare('DELETE FROM vouches WHERE request_id = ? RETURNING provider_id').bind(intId(o.avaliacao_id));
    } else {
      const provider = String(o.prestador || '');
      const voter = String(o.avaliador || '');
      if (!RE.snowflake.test(provider) || !RE.snowflake.test(voter)) fail('bad_input');
      where = DB.prepare('DELETE FROM vouches WHERE provider_id = ? AND voter_id = ? RETURNING provider_id').bind(provider, voter);
    }
    // The request stays marked as rated, so the same request cannot be rated again.
    const [gone] = await DB.batch([where]);
    if (!gone.results.length) fail('not_found');
    const providerId = gone.results[0].provider_id;
    // users.rep_* still hold the totals from before the delete.
    const before = await repOf(c, providerId);
    const [, reps] = await DB.batch([DB.prepare(REP_RECOMPUTE).bind(JSON.stringify([providerId])), repStmt(c, providerId)]);
    const after = toRep(reps.results[0]);
    listMemo.clear();
    c.ctx.waitUntil(syncTier(c.env, providerId, before.tier, after.tier));
    const n = gone.results.length;
    return ephemeral(
      tr(who, [`${n} ${n === 1 ? 'avaliação removida' : 'avaliações removidas'}. Reputação de <@${providerId}>: ${after.count}.`, `${n} rating(s) removed. <@${providerId}> reputation: ${after.count}.`]),
    );
  },

  // Frees a character someone linked without proving it, so the real owner can link and verify it.
  async liberar(c, who, data) {
    requireStaff(c, who);
    const { o } = readOptions(data);
    const key = field(o.personagem, RE.character).toLowerCase();
    const DB = c.env.DB;
    const link = await DB.prepare('SELECT id, discord_id, character, verified_at FROM links WHERE character_key = ?').bind(key).first();
    if (!link) fail('not_found');
    if (link.verified_at != null) fail('verified');
    const gone = await releaseLink(c, link.id);
    if (!gone) fail('not_found');
    return ephemeral(tr(who, [`**${md(link.character)}** liberado de <@${link.discord_id}>.`, `**${md(link.character)}** released from <@${link.discord_id}>.`]));
  },
};

// Deletes an unverified link with its codes and ads; false when it was verified or gone meanwhile.
async function releaseLink(c, linkId) {
  const DB = c.env.DB;
  const [, services, links] = await withNewCols(
    (cols) =>
      DB.batch([
        DB.prepare('DELETE FROM verify_codes WHERE link_id IN (SELECT id FROM links WHERE id = ? AND verified_at IS NULL)').bind(linkId),
        DB.prepare(`DELETE FROM services WHERE link_id IN (SELECT id FROM links WHERE id = ? AND verified_at IS NULL) RETURNING league, kind${cols}`).bind(linkId),
        DB.prepare('DELETE FROM links WHERE id = ? AND verified_at IS NULL RETURNING id').bind(linkId),
      ]),
    POST_COLS,
  );
  for (const r of services.results) invalidate(c, r.league, r.kind);
  deletePosts(c, services.results);
  return links.results.length > 0;
}

// "Pedir" on a channel post: records the request (so it can be rated) and hands back the whisper.
async function askButton(c, who, customId) {
  const id = Number(/^ask:(\d{1,12})$/.exec(customId)?.[1]);
  if (!id) fail('not_found');
  const user = await linkedUser(c, who);
  const ad = await c.env.DB.prepare('SELECT kind, min_qty FROM services WHERE id = ? AND expires_at > ?').bind(id, c.now).first();
  if (!ad) fail('not_found');
  const bulk = ad.kind !== 'service';
  const { service: s, request } = await createRequest(c, user, id, bulk ? ad.min_qty ?? 1 : undefined);
  const qty = request.qty ?? ad.min_qty ?? 1;
  const cur = CURRENCIES[s.currency];
  const price = s.amount > 0 && cur ? ` por ${fmtNum(s.amount)} ${cur}` : '';
  const whisper = (
    bulk
      ? `@${s.character} Olá, quero comprar ${qty}x ${s.title} por ${fmtNum(s.amount * qty)} ${cur} (Guia do Exilado).`
      : `@${s.character} Olá, quero contratar seu serviço "${s.title}"${price} (Guia do Exilado).`
  ).replace(/`/g, "'");
  return ephemeral(
    `Pedido anotado. Copie e cole no chat do jogo:\n\`\`\`\n${whisper}\n\`\`\`\nDaqui a 15 minutos você pode avaliar com \`/vouch\` ou no app.`,
  );
}

async function approveButton(c, who, customId) {
  if (!isStaff(c.env, who)) return ephemeral(tr(who, MSG.staff));
  const m = /^approve:([A-Z]{8})$/.exec(customId);
  if (!m) fail('not_found');
  const DB = c.env.DB;
  const row = await withNewCols(
    (cols) =>
      DB.prepare(`SELECT v.link_id${cols}, l.discord_id, l.character, l.verified_at FROM verify_codes v JOIN links l ON l.id = v.link_id WHERE v.code = ? AND v.expires_at > ?`)
        .bind(m[1], c.now)
        .first(),
    ', v.claimant_id, v.account',
  );
  if (!row) return ephemeral(tr(who, ['Esse código venceu. Use /conferir de novo.', 'This code expired. Use /conferir again.']));
  let owner = row.discord_id;
  if (row.claimant_id && row.claimant_id !== row.discord_id) {
    if (row.verified_at != null) return ephemeral(tr(who, ['Esse personagem já foi conferido para outra pessoa.', 'That character was already verified for someone else.']));
    owner = await evictTo(c, row, who.id, m[1]);
    if (!owner)
      return ephemeral(
        tr(who, [
          'Não deu para passar o personagem (limite de personagens, conta bloqueada ou já mudou). Use /conferir de novo.',
          'Could not move the character (character limit, blocked account or it already changed). Use /conferir again.',
        ]),
      );
  } else {
    const [done] = await DB.batch([
      DB.prepare("UPDATE links SET verified_at = ?, verified_by = ? WHERE id = ? AND discord_id IN (SELECT discord_id FROM users WHERE status = 'ok') RETURNING id").bind(c.now, who.id, row.link_id),
      DB.prepare('DELETE FROM verify_codes WHERE code = ?').bind(m[1]),
    ]);
    if (!done.results.length)
      return ephemeral(tr(who, ['Essa conta está bloqueada. Use /desbanir antes e depois /conferir de novo.', 'That account is blocked. Use /desbanir first, then /conferir again.']));
  }
  c.ctx.waitUntil(setRole(c.env, owner, 'ROLE_VERIFIED', true));
  const ch = md(row.character);
  return {
    type: 7,
    data: {
      content: `**${ch}** de <@${owner}> foi conferido por <@${who.id}>. <@${owner}>, abra o app em Serviços e clique em Atualizar para liberar seus anúncios.`,
      allowed_mentions: { parse: [], users: [owner] },
      components: [],
    },
  };
}

// Moves an unverified link to the person who proved the character; the old holder's ads on it go only if the move happened.
async function evictTo(c, row, staffId, code) {
  const DB = c.env.DB;
  const moved = await DB.prepare(
    'UPDATE links SET discord_id = ?, account = ?, verified_at = ?, verified_by = ? WHERE id = ? AND verified_at IS NULL ' +
      "AND (SELECT COUNT(*) FROM links WHERE discord_id = ?) < ? AND EXISTS (SELECT 1 FROM users WHERE discord_id = ? AND status = 'ok') RETURNING id",
  )
    .bind(row.claimant_id, row.account, c.now, staffId, row.link_id, row.claimant_id, MAX_LINKS, row.claimant_id)
    .first();
  if (!moved) return null;
  const [, services] = await withNewCols(
    (cols) =>
      DB.batch([
        DB.prepare('DELETE FROM verify_codes WHERE link_id = ? OR code = ?').bind(row.link_id, code),
        DB.prepare(`DELETE FROM services WHERE link_id = ? AND discord_id <> ? RETURNING league, kind${cols}`).bind(row.link_id, row.claimant_id),
      ]),
    POST_COLS,
  );
  for (const r of services.results) invalidate(c, r.league, r.kind);
  deletePosts(c, services.results);
  return row.claimant_id;
}

async function discordInteraction(c, request) {
  const raw = await readBody(request, MAX_DISCORD_BODY);
  if (raw == null || !(await verifyDiscord(c.env, request.headers, raw))) return json({ error: 'login' }, 401);
  let i;
  try {
    i = JSON.parse(raw);
  } catch {
    fail('bad_input');
  }
  if (i.type === 1) return json({ type: 1 });
  const user = (i.member && i.member.user) || i.user || {};
  const who = { id: String(user.id || ''), roles: (i.member && i.member.roles) || [], locale: i.locale || i.guild_locale || '' };
  try {
    if (!RE.snowflake.test(who.id)) fail('not_found');
    if (i.type === 2) {
      const handler = Object.hasOwn(COMMAND_HANDLERS, i.data && i.data.name) ? COMMAND_HANDLERS[i.data.name] : null;
      if (!handler) fail('not_found');
      return json(await handler(c, who, i.data));
    }
    if (i.type === 3) {
      const id = String((i.data && i.data.custom_id) || '');
      if (id.startsWith('pub')) return json(await publishButton(c, who, id, String(i.token || '')));
      return json(await (id.startsWith('ask:') ? askButton(c, who, id) : approveButton(c, who, id)));
    }
    fail('not_found');
  } catch (err) {
    if (err instanceof ApiError && MSG[err.code]) return json(ephemeral(tr(who, MSG[err.code])));
    console.error(`interaction failed: ${err && err.message}`);
    return json(ephemeral(tr(who, MSG.server)));
  }
}

// ---------- slash command definitions ----------

const STRING = 3;
const INTEGER = 4;
const USER = 6;
const NUMBER = 10;
const SUB = 1;

function opt(type, name, pt, en, extra = {}) {
  return { type, name, description: pt, description_localizations: { 'en-US': en }, required: true, ...extra };
}
function sub(name, pt, en, options) {
  return { type: SUB, name, description: pt, description_localizations: { 'en-US': en }, options };
}
function command(name, pt, en, options = []) {
  return { name, type: 1, description: pt, description_localizations: { 'en-US': en }, options };
}

const charOpt = (name = 'personagem') => opt(STRING, name, 'Nome do personagem', 'Character name', { max_length: 23 });
const userOpt = () => opt(USER, 'usuario', 'Pessoa no Discord', 'Person on Discord');

export const COMMANDS = [
  command('ligar', 'Liga sua conta do Discord ao Guia do Exilado', 'Link your Discord account to Guia do Exilado'),
  command('personagem', 'Seus personagens', 'Your characters', [
    sub('adicionar', 'Liga um personagem seu', 'Link one of your characters', [
      charOpt('nome'),
      opt(STRING, 'conta', 'Sua conta do jogo (Nome#1234)', 'Your game account (Name#1234)', { max_length: 37 }),
      opt(STRING, 'liga', 'Liga do jogo', 'Game league', { max_length: 40 }),
    ]),
    sub('remover', 'Tira um personagem seu', 'Remove one of your characters', [charOpt('nome')]),
  ]),
  command('servico', 'Anuncia um serviço', 'Post a service', [
    opt(STRING, 'tipo', 'Tipo do serviço', 'Service type', {
      choices: [
        { name: 'Ascensão', name_localizations: { 'en-US': 'Ascendancy' }, value: 'ascendancy' },
        { name: 'Chefe', name_localizations: { 'en-US': 'Boss' }, value: 'boss' },
        { name: 'Atlas', name_localizations: { 'en-US': 'Atlas' }, value: 'atlas' },
        { name: 'Mapas', name_localizations: { 'en-US': 'Maps' }, value: 'maps' },
        { name: 'Campanha', name_localizations: { 'en-US': 'Campaign' }, value: 'campaign' },
        { name: 'Craft', name_localizations: { 'en-US': 'Craft' }, value: 'craft' },
        { name: 'Outro', name_localizations: { 'en-US': 'Other' }, value: 'other' },
      ],
    }),
    opt(STRING, 'titulo', 'O que você faz', 'What you offer', { min_length: 3, max_length: 60 }),
    opt(NUMBER, 'preco', 'Quanto custa (até 2 casas decimais)', 'How much it costs (up to 2 decimals)', { min_value: 0.01, max_value: MAX_AMOUNT }),
    opt(STRING, 'moeda', 'Moeda do preço', 'Price currency', {
      choices: Object.entries(CURRENCIES).map(([value, name]) => ({ name, value })),
    }),
    charOpt(),
    opt(STRING, 'detalhes', 'Mais detalhes (opcional)', 'More details (optional)', { required: false, max_length: 300 }),
  ]),
  command('pedir', 'Pede o serviço de um personagem', "Request a character's service", [charOpt()]),
  command('vouch', 'Avalia quem fez um serviço para você', 'Rate someone who did a service for you', [
    userOpt(),
    opt(INTEGER, 'estrelas', 'De 1 a 5', 'From 1 to 5', { min_value: 1, max_value: 5 }),
    opt(STRING, 'texto', 'Comentário (opcional)', 'Comment (optional)', { required: false, max_length: 300 }),
  ]),
  command('rep', 'Mostra a reputação', 'Show reputation', [
    sub('usuario', 'De uma pessoa', 'Of a person', [userOpt()]),
    sub('personagem', 'De um personagem', 'Of a character', [charOpt('nome')]),
  ]),
  command('desligar', 'Apaga seus dados do Guia do Exilado', 'Delete your Guia do Exilado data'),
  command('conferir', 'Equipe: confere o personagem de alguém', "Staff: verify someone's character", [
    userOpt(),
    charOpt(),
    opt(STRING, 'conta', 'Conta do jogo (Nome#1234), se o personagem está com outra pessoa', 'Game account (Name#1234), if someone else holds the character', {
      required: false,
      max_length: 37,
    }),
  ]),
  command('banir', 'Equipe: bloqueia alguém', 'Staff: ban someone', [
    userOpt(),
    opt(STRING, 'motivo', 'Motivo', 'Reason', { max_length: 300 }),
  ]),
  command('desbanir', 'Equipe: desbloqueia alguém', 'Staff: unban someone', [userOpt()]),
  command('apagar', 'Equipe: apaga um serviço', 'Staff: delete a service', [
    opt(INTEGER, 'servico_id', 'ID do serviço', 'Service ID', { min_value: 1 }),
  ]),
  command('remover-avaliacao', 'Equipe: remove uma avaliação (pelo ID ou prestador + avaliador)', 'Staff: remove a rating (by ID or provider + voter)', [
    opt(INTEGER, 'avaliacao_id', 'ID da avaliação (número do pedido)', 'Rating ID (request number)', { required: false, min_value: 1 }),
    opt(USER, 'prestador', 'Quem recebeu a avaliação', 'Who received the rating', { required: false }),
    opt(USER, 'avaliador', 'Quem deu a avaliação', 'Who gave the rating', { required: false }),
  ]),
  command('parceiro', 'Autor do app: quem pode enviar guias e builds', 'App author: who can send guides and builds', [
    sub('adicionar', 'Libera uma pessoa ou muda os dados dela', 'Allow a person or change their details', [
      userOpt(),
      opt(STRING, 'nome', 'Nome que aparece no guia', 'Name shown in the guide', { min_length: 2, max_length: 40 }),
      opt(STRING, 'perfil', 'Perfil que já existe no app (ex.: zahduk)', 'Profile already in the app (e.g. zahduk)', { required: false, max_length: 30 }),
      opt(STRING, 'twitch', 'Link da Twitch (- para tirar)', 'Twitch link (- to remove)', { required: false, max_length: 200 }),
      opt(STRING, 'youtube', 'Link do YouTube (- para tirar)', 'YouTube link (- to remove)', { required: false, max_length: 200 }),
    ]),
    sub('remover', 'A pessoa não pode mais enviar', 'The person can no longer send', [userOpt()]),
  ]),
  command('liberar', 'Equipe: solta um personagem ligado sem conferir', 'Staff: release a character linked without verification', [charOpt()]),
];

async function registerCommands(env) {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_CLIENT_ID || !env.GUILD_ID) return;
  await discordApi(env, 'PUT', `/applications/${env.DISCORD_CLIENT_ID}/guilds/${env.GUILD_ID}/commands`, COMMANDS);
}

// Discord calls per daily run to delete cards, retries included: the Worker has a cap on outside calls.
const CARDS_PER_RUN = 200;

// Fewest tries first, so a card Discord always refuses does not hold the others.
async function deleteQueuedCards(env) {
  const DB = env.DB;
  const { results } = await DB.prepare(`SELECT discord_id AS card FROM limits WHERE discord_id GLOB '${CARD}*' ORDER BY count, day LIMIT ?`).bind(CARDS_PER_RUN).all();
  const budget = { calls: CARDS_PER_RUN };
  const gone = [];
  const failed = [];
  for (const { card } of results) {
    if (budget.calls < 1) break;
    const res = await deleteCard(env, card, budget);
    (isGone(res) ? gone : failed).push(card);
    // No answer or a long pause: the rest waits for the next run.
    if (!res || res.status === 429) break;
  }
  if (!results.length) return;
  await DB.batch([
    DB.prepare('DELETE FROM limits WHERE discord_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(gone)),
    DB.prepare('UPDATE limits SET count = count + 1 WHERE discord_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(failed)),
  ]);
}

async function cleanup(env, now) {
  const DB = env.DB;
  const queueExpired = DB.prepare(
    `INSERT OR IGNORE INTO limits (discord_id, day, kind, count) SELECT '${CARD}' || post_channel || '/messages/' || post_message, ?, 'card', 0 FROM services ` +
      'WHERE expires_at <= ? AND post_channel IS NOT NULL AND post_message IS NOT NULL',
  ).bind(utcDay(now + CARD_QUEUE_TTL), now);
  const clean = [
    DB.prepare('DELETE FROM services WHERE expires_at <= ?').bind(now),
    DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
    DB.prepare('DELETE FROM oauth_states WHERE created_at < ?').bind(now - DAY),
    DB.prepare('DELETE FROM verify_codes WHERE expires_at <= ?').bind(now),
    DB.prepare('DELETE FROM limits WHERE day < ?').bind(utcDay(now - 2 * DAY)),
    // Past VOUCH_MAX an unrated request can never be rated again.
    DB.prepare('DELETE FROM requests WHERE vouched = 0 AND created_at < ?').bind(now - VOUCH_MAX - DAY),
  ];
  await withNewCols((cols) => DB.batch(cols ? [queueExpired, ...clean] : clean), POST_COLS);
  await deleteQueuedCards(env);
  await dailyContent(env, now);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // A fixed base: redirect_uri must not follow whatever Host the request came in on.
    const base = String(env.BASE_URL || DEFAULT_BASE).replace(/\/+$/, '');
    const c = { env, ctx, now: Date.now(), base, origin: url.origin };
    try {
      return await route(c, request, url);
    } catch (err) {
      if (err instanceof ApiError) {
        const headers = err.code === 'busy' ? { 'retry-after': String(RETRY_AFTER_S) } : {};
        if (err.code === 'busy' && url.pathname.startsWith('/oauth/') && request.method === 'GET') return withHeaders(page('busy', 429), headers);
        return json({ error: err.code }, err.status, headers);
      }
      console.error(`request failed: ${err && err.message}`);
      // Pages a person sees in the sign-in window.
      if (url.pathname.startsWith('/oauth/') && request.method === 'GET') return page('server', 500);
      return json({ error: 'server' }, 500);
    }
  },

  async scheduled(event, env, ctx) {
    try {
      await cleanup(env, Date.now());
    } catch (err) {
      console.error(`cleanup failed: ${err && err.message}`);
    }
    await registerCommands(env);
  },
};
