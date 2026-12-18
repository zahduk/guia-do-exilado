// Usage: npm run test:trade-auth
// Trade login kept on disk and sign-out, with a fake Electron session and a fake site.
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, requireMain } from './fixtures/test-harness.mjs';

const require = createRequire(import.meta.url);
const AUTH_FILE = path.join(ROOT, 'main', 'src', 'trade', 'trade-auth.cjs');
const DAY = 24 * 60 * 60;
const SITE = 'https://www.pathofexile.com';
let checked = 0;
let errors = 0;
async function test(name, fn) {
  checked++;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
}
// What Electron's session.fetch does with a redirect under redirect: 'manual'.
const redirected = () => {
  throw new Error('Redirect was cancelled');
};
const settle = () => new Promise((r) => setTimeout(r, 5));
const nowS = () => Math.floor(Date.now() / 1000);

function setup({ days, saved, answer, endsSession = true } = {}) {
  const log = [];
  const valid = new Set(['secret']);
  const requests = [];
  const sessions = new Map();
  const makeSession = (partition) => {
    const jar = new Map();
    const listeners = [];
    return {
      partition,
      jar,
      webRequest: { onHeadersReceived: () => {} },
      setPermissionRequestHandler: () => {},
      getUserAgent: () => 'UA',
      setUserAgent: () => {},
      clearCache: async () => {},
      clearStorageData: async () => jar.clear(),
      cookies: {
        on: (_ev, fn) => listeners.push(fn),
        get: async ({ name }) => [...jar.values()].filter((c) => !name || c.name === name),
        flushStore: async () => {},
        set: async ({ url: _url, ...c }) => {
          const cookie = { domain: 'www.pathofexile.com', hostOnly: !c.domain, ...c, session: !c.expirationDate };
          jar.set(c.name, cookie);
          for (const fn of listeners) fn({}, cookie, 'explicit', false);
        },
      },
      fetch: async (url) => {
        requests.push({ url, partition });
        if (answer) return answer(url);
        const id = jar.get('POESESSID')?.value;
        if (/\/logout/.test(url)) {
          if (endsSession) valid.delete(id);
          return redirected();
        }
        return valid.has(id) ? new Response('<a href="/logout?check=1&amp;x=2">', { status: 200 }) : redirected();
      },
    };
  };
  const fromPartition = (p) => sessions.get(p) ?? sessions.set(p, makeSession(p)).get(p);
  const main = fromPartition('persist:ggg-trade');
  if (saved) main.jar.set('POESESSID', { name: 'POESESSID', value: 'secret', domain: '.pathofexile.com', path: '/', secure: true, httpOnly: true, ...saved });
  const shared = { config: { price: days === undefined ? {} : { sessionDays: days } } };
  // A fresh copy for each test: the module keeps its session state.
  delete require.cache[AUTH_FILE];
  const auth = requireMain('trade/trade-auth.cjs', {
    electron: { session: { fromPartition }, BrowserWindow: class {}, shell: {} },
    real: ['app/security.cjs'],
    stubs: { 'app/shared.cjs': shared, 'app/debug-log.cjs': { dlog: (...a) => log.push(JSON.stringify(a)) }, 'app/lang.cjs': { tr: (a) => a } },
  });
  return { auth, main, shared, requests, sessions, log, cookie: () => main.jar.get('POESESSID') };
}
const near = (got, days) => assert.ok(Math.abs(got - (nowS() + days * DAY)) < 5, `${(got - nowS()) / DAY} dias, esperado ${days}`);

await test('by default the login is saved for 90 days', async () => {
  const t = setup();
  const ses = t.auth.authSession();
  await ses.cookies.set({ name: 'POESESSID', value: 'secret', domain: '.pathofexile.com', path: '/' });
  await settle();
  near(t.cookie().expirationDate, 90);
});

await test('"until the app closes" keeps a session cookie, also one saved before', async () => {
  const t = setup({ days: 0, saved: { session: false, expirationDate: nowS() + 80 * DAY } });
  t.auth.authSession();
  await settle();
  assert.equal(t.cookie().expirationDate, undefined);
  assert.equal(t.cookie().session, true);
});

await test('opening the app does not extend the saved login', async () => {
  const at = nowS() + 3 * DAY;
  const t = setup({ saved: { session: false, expirationDate: at } });
  t.auth.authSession();
  await settle();
  assert.equal(t.cookie().expirationDate, at);
});

await test('picking another time applies to the login already saved', async () => {
  const t = setup({ days: 7, saved: { session: false, expirationDate: nowS() + 80 * DAY } });
  t.auth.authSession();
  await settle();
  near(t.cookie().expirationDate, 7);
  t.shared.config.price.sessionDays = 30;
  await t.auth.applySessionDays(true);
  near(t.cookie().expirationDate, 30);
});

await test('sign-out ends the session on the site with its own link and checks it', async () => {
  const t = setup({ saved: { session: true } });
  const r = await t.auth.logout();
  assert.deepEqual(r, { loggedIn: false, account: '', endedOnSite: true });
  assert.equal(t.main.jar.size, 0);
  assert.deepEqual(t.requests.map((q) => q.url), [`${SITE}/my-account`, `${SITE}/logout?check=1&x=2`, `${SITE}/my-account`]);
  for (const s of t.sessions.values()) assert.equal(s.jar.size, 0, 'no copy of the cookies left');
  assert.ok(!t.log.join('').includes('secret'));
});

await test('a login the site no longer accepts shows as signed out', async () => {
  const t = setup({ saved: { session: true } });
  assert.equal((await t.auth.status(true)).loggedIn, true);
  t.cookie().value = 'old';
  assert.equal((await t.auth.status(true)).loggedIn, false);
});

await test('sign-out says so when the old session still works', async () => {
  const r = await setup({ saved: { session: true }, endsSession: false }).auth.logout();
  assert.equal(r.endedOnSite, false);
});

await test('sign-out without an answer from the site still clears the login here', async () => {
  for (const answer of [() => Promise.reject(new Error('offline')), () => new Response('', { status: 403 })]) {
    const t = setup({ saved: { session: true }, answer });
    const r = await t.auth.logout();
    assert.equal(r.endedOnSite, null);
    assert.equal(t.main.jar.size, 0);
  }
});

await test('a sign-out link to another site is ignored', async () => {
  const urls = [];
  const t = setup({
    saved: { session: true },
    answer: (url) => {
      urls.push(url);
      return new Response('<a href="https://evil.example/logout">', { status: 200 });
    },
  });
  await t.auth.logout();
  assert.equal(urls[1], `${SITE}/logout`);
});

console.log(errors ? `conta do trade: ${errors} de ${checked} testes falharam.` : `conta do trade: ${checked} testes OK`);
if (errors) process.exit(1);
