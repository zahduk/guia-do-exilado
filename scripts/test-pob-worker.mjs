// Usage: npm run test:worker
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import os from 'node:os';

const require = createRequire(import.meta.url);
const { PobWorker } = require('../main/src/pob/pob-worker.cjs');

let checked = 0;
let errors = 0;
const test = async (name, fn) => {
  checked++;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.error(`FALHOU: ${name}\n  ${err.message}`);
  }
};

function fakeWorker(answers, crashAfterMs = 0) {
  let spawned = 0;
  class FakeWorker extends PobWorker {
    _spawnHostProcess() {
      const n = ++spawned;
      const child = new EventEmitter();
      child.send = (msg) => {
        if (answers(n)) setTimeout(() => child.emit('message', { id: msg.id, ok: true, data: {} }), 20);
        if (crashAfterMs) setTimeout(() => child.emit('exit', 1, null), crashAfterMs);
      };
      child.kill = () => setTimeout(() => child.emit('exit', null, 'SIGTERM'), 5);
      return child;
    }
  }
  return new FakeWorker(os.tmpdir());
}

const stopIdle = (w) => w.idleTimer && clearTimeout(w.idleTimer);

await test('the late exit of a killed host does not fail the next request', async () => {
  const w = fakeWorker((n) => n > 1);
  const first = w.request('ping', {}, 50);
  const second = w.request('ping', {}, 1000);
  assert.equal((await first).ok, false);
  assert.equal((await second).ok, true);
  stopIdle(w);
});

await test('a host that really crashes still fails its request', async () => {
  const w = fakeWorker(() => false, 10);
  const res = await w.request('ping', {}, 1000);
  assert.equal(res.ok, false);
  assert.equal(res.code, 'WORKER_UNHEALTHY');
  stopIdle(w);
});

await test('a network path never reaches the host', async () => {
  let asked = 0;
  const w = fakeWorker(() => ++asked);
  for (const [method, params] of [
    ['validate_pob', { pob_path: '\\\\server\\share' }],
    ['discover_pob', { saved_path: '//server/share' }],
    ['load_build', { build_path: ' \\\\server\\b.xml' }],
  ]) {
    const res = await w.request(method, params, 200);
    assert.equal(res.code, 'POB_PATH_INVALID', method);
  }
  assert.equal(asked, 0);
  assert.equal((await w.request('validate_pob', { pob_path: 'C:\\PoB' }, 1000)).ok, true);
  stopIdle(w);
});

const { deflateFor, inflateAny } = require('../main/src/pob/pob-zip.cjs');
// Search id as the trade site returns it (20/12/2026): gzip of the bare query, base64url without padding.
const SITE_ID = 'H4sIAAAAAAAAA1WPQQqEMAxF75K1zAF6FZEh1jgUnKaTpIhI7z5VN-0uIe-_8E9Yw2YkCu6Eb1D_bvYlKM4bLeBW3JSGnhVhuW4ncLLAERzcGJRSBrAjUetqRo9GH5aji-6EieNr5h1qWlCC9UDkmGP45dtfETW0qhsb9Tg9fyuNcYEyPVTWTqTks1y9qugP_fenCf8AAAA';

await test('Inflate reads the gzip search id of the new trade site', async () => {
  const q = JSON.parse(inflateAny(Buffer.from(SITE_ID, 'base64url')).toString('utf8'));
  assert.equal(q.status.option, 'securable');
  assert.equal(q.filters.type_filters.filters.category.option, 'weapon.bow');
});

await test('Deflate(str, true) makes gzip like the site; without the flag build codes stay zlib', async () => {
  const raw = Buffer.from('{"status":{"option":"any"}}');
  assert.ok(deflateFor(raw, true).toString('base64url').startsWith('H4sI'));
  assert.ok(deflateFor(raw).toString('base64url').startsWith('eJ'));
  assert.deepEqual(inflateAny(deflateFor(raw, true)), raw);
  assert.deepEqual(inflateAny(deflateFor(raw)), raw);
});

console.log(errors ? `\n${errors} de ${checked} testes falharam.` : `motor do PoB2: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
