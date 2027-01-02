// Usage: npm run test:content-feed
// The app only shows guides and builds signed by the author's server, and never goes back to an older list.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { build, guide, webp } from './fixtures/content-samples.mjs';

const require = createRequire(import.meta.url);
const { ContentFeed, BASE_URL } = require('../main/src/content/content-feed.cjs');
const { SIGN_PREFIX, readIndex } = require('../main/src/content/content-model.cjs');
const { contentOf } = require('../main/src/content/content-rules.cjs');
const workerSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../cloudflare/servicos/worker.js'), 'utf8');
assert.ok(workerSrc.includes(`const SIGN_PREFIX = '${SIGN_PREFIX.replace('\n', '\\n')}';`), 'same text signed by the Worker');

const keys = crypto.generateKeyPairSync('ed25519');
const publicKey = keys.publicKey.export({ type: 'spki', format: 'pem' });
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const sign = (payload, key = keys.privateKey) => JSON.stringify({ payload, sig: crypto.sign(null, Buffer.from(SIGN_PREFIX + payload), key).toString('base64') });

const pic = webp(1);
const body = Buffer.from(JSON.stringify(contentOf(guide({ cover: pic.hash }))));
const hash = sha(body);
const { links, name, class: cls, ascendancy, skill, summary, purposes } = contentOf(build());
const creators = [{ id: 'nyx', name: 'Nyx', twitch: 'https://www.twitch.tv/nyx', youtube: '', partner: true }];
const entry = { id: 'c-abcdefghjk', creator: 'nyx', lang: 'pt-BR', at: 1 };
const g = { ...entry, title: 'Breach', category: 'farm', level: 'iniciante', desc: 'Um guia.', cover: pic.hash, readMin: 5, chapters: ['Tablets'], hash };
const b = { ...entry, id: 'c-buildbuild', name, class: cls, ascendancy, skill, summary, purposes, links };
const index = (over = {}) => JSON.stringify({ v: 1, seq: 5, at: 1, creators, guides: [g], builds: [b], ...over });

const site = new Map();
let online = true;
let asked = [];
let clock = 0;
const dirs = [];
const feedOf = (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-content-')), key = publicKey) => {
  dirs.push(dir);
  return new ContentFeed({
    dir,
    publicKey: key,
    now: () => clock,
    fetch: async (url) => {
      assert.ok(url.startsWith(BASE_URL));
      asked.push(url.slice(BASE_URL.length));
      if (!online) throw new Error('offline');
      const file = site.get(url.slice(BASE_URL.length));
      return file ? new Response(file) : new Response('404', { status: 404 });
    },
  });
};

// Without a key the app asks nobody.
assert.deepEqual((await feedOf(undefined, '').list()).index.guides, []);
assert.equal(asked.length, 0);

site.set('index.json', sign(index()));
site.set(`guides/${hash}.json`, body);
site.set(`images/${pic.hash}.webp`, pic.bytes);
const feed = feedOf();
const first = await feed.list();
assert.equal(first.offline, false);
assert.deepEqual([first.index.guides[0].title, first.index.builds[0].name, first.index.builds[0].links[0].type], ['Breach', 'Ice Shot', 'mobalytics']);
assert.equal((await feed.guide(hash)).title, guide().title);
assert.ok((await feed.image(pic.hash)).startsWith('data:image/webp;base64,'));

// Second time from this computer.
asked = [];
await Promise.all([feed.list(), feed.guide(hash), feed.image(pic.hash)]);
assert.deepEqual(asked, []);
clock += 11 * 60_000;
await Promise.all([feed.list(), feed.list()]);
assert.deepEqual(asked, ['index.json'], 'one request for two callers');

// Wrong signature, changed text, older list, another key: the good list stays.
const other = crypto.generateKeyPairSync('ed25519').privateKey;
const evil = index({ seq: 9, guides: [{ ...g, title: 'Trocado' }] });
const goodSig = JSON.parse(sign(index())).sig;
for (const [what, text, offline] of [
  ['another key', sign(evil, other), true],
  ['changed payload', JSON.stringify({ payload: evil, sig: goodSig }), true],
  ['no signature', JSON.stringify({ payload: evil }), true],
  ['not JSON', '<html>', true],
  ['over 3 MB', sign(index({ seq: 9, guides: [{ ...g, title: 'Grande' }], pad: 'x'.repeat(3 * 1024 * 1024) })), true],
  ['older list', sign(index({ seq: 4, guides: [{ ...g, title: 'Velho' }] })), false],
]) {
  site.set('index.json', text);
  const r = await feed.list(true);
  assert.equal(r.index.guides[0].title, 'Breach', what);
  assert.equal(r.offline, offline, what);
}
// Also after the app is opened again.
assert.equal((await feedOf(feed.dir).list()).index.guides[0].title, 'Breach');

// A file that is not the one in the signed list is refused, from the site or from the disk.
const swapped = Buffer.from(JSON.stringify(contentOf(guide({ title: 'Trocado aqui' }))));
fs.writeFileSync(path.join(feed.dir, 'guides', `${hash}.json`), swapped);
assert.equal((await feed.guide(hash)).title, guide().title, 'a changed copy is downloaded again');
const clean = feedOf();
site.set(`guides/${hash}.json`, swapped);
site.set(`images/${pic.hash}.webp`, webp(2).bytes);
await assert.rejects(clean.guide(hash));
await assert.rejects(clean.image(pic.hash));
for (const bad of ['../index', '', 'a'.repeat(63), `${hash}/../x`]) assert.equal(await clean.guide(bad), null);

// No internet: the last list and what was opened still show.
online = false;
const again = feedOf(feed.dir);
const r = await again.list();
assert.deepEqual([r.offline, r.index.guides.length], [true, 1]);
assert.equal((await again.guide(hash)).title, guide().title);
online = true;

// Taken down: gone from the list and from this computer.
site.set('index.json', sign(index({ seq: 6, guides: [] })));
assert.equal((await feed.list(true)).index.guides.length, 0);
assert.deepEqual([fs.readdirSync(path.join(feed.dir, 'guides')), fs.readdirSync(path.join(feed.dir, 'images'))], [[], []]);
site.delete(`guides/${hash}.json`);
assert.equal(await feed.guide(hash), null);

// A bad entry is left out, the others stay.
const mixed = readIndex(sign(index({ guides: [g, { ...g, id: '../x' }, { ...g, creator: 'ninguem' }, { ...g, hash: '../x' }, null], builds: [b, { ...b, links: [{ url: 'https://evil.example/' }] }] })), publicKey);
assert.deepEqual([mixed.guides.length, mixed.builds.length], [1, 1]);

// The computer's clock went back: the list is still asked for again.
{
  let now = 1e12;
  let calls = 0;
  let stuck = false;
  const fetch = (_url, init) => {
    calls++;
    if (!stuck) return Promise.resolve(new Response(sign(index({ seq: 5 + calls }))));
    return new Promise((_ok, no) => init.signal.addEventListener('abort', () => no(init.signal.reason)));
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-content-'));
  dirs.push(dir);
  const make = () => new ContentFeed({ dir, publicKey, now: () => now, fetch });
  const back = make();
  now += 864e5;
  await back.list();
  now -= 864e5;
  assert.equal((await back.list()).index.seq, 7);
  // A network that never answers does not hold the saved list.
  stuck = true;
  const start = performance.now();
  const saved = await make().list();
  assert.deepEqual([saved.offline, saved.index.seq], [true, 7]);
  assert.ok(performance.now() - start < 5000);
}

for (const d of new Set(dirs)) fs.rmSync(d, { recursive: true, force: true });
console.log('content-feed: OK');
