// Usage: npm run test:worker
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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

await test('of several quick choices, only the one running and the newest are worked out', async () => {
  const w = fakeWorker(() => true);
  const sent = [];
  const send = w._sendToChild.bind(w);
  w._sendToChild = (child, msg) => (sent.push(msg.params.weapon_set), send(child, msg));
  w.pobPath = 'PoB2';
  const first = w.setPreset({ weaponSet: 1 });
  await new Promise((r) => setTimeout(r, 5));
  const replies = await Promise.all([first, w.setPreset({ weaponSet: 2 }), w.setPreset({ weaponSet: 0 }), w.setPreset({ weaponSet: 2 })]);
  assert.deepEqual(sent, [1, 2]);
  assert.deepEqual(replies.map((r) => r.code ?? 'ok'), ['ok', 'SUPERSEDED', 'SUPERSEDED', 'ok']);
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

await test('every call about a build says which build, set and skill it is about', async () => {
  const w = new PobWorker(os.tmpdir());
  let sent;
  w.request = async (_method, params) => ((sent = params), { ok: false });
  const build = { build_path: 'b.xml', pob_path: 'C:\\PoB', context: 'BOSS', item_set: '2', tree_set: '3', loadout: 'Fim', skill: '4' };
  const asked = { buildPath: 'b.xml', pobPath: 'C:\\PoB', context: 'BOSS', itemSet: '2', treeSet: '3', loadout: 'Fim', skill: '4' };
  const calls = ['loadBuild', 'damageSkills', 'evaluateItem', 'traderGetMeta', 'traderDetectSlot', 'traderListSlotMods', 'traderGenerateQuery', 'traderEvaluateResults', 'traderRankUniques', 'traderParseUrl'];
  for (const method of calls) {
    await w[method](asked);
    for (const [key, value] of Object.entries(build)) assert.equal(sent[key], value, `${method}: ${key}`);
    // Not said: loading goes back to the build's own choices, the others keep what is open.
    const loads = method === 'loadBuild' || method === 'damageSkills';
    const choices = ['item_set', 'tree_set', 'loadout', 'skill'];
    const sentChoices = () => choices.map((key) => sent[key]);
    await w[method]({});
    assert.deepEqual(sentChoices(), choices.map(() => (loads ? '' : undefined)), method);
    assert.equal(sent.context, loads ? 'MAP' : undefined, method);
    // Empty is a choice too, "the build's own", and it reaches the engine as it is.
    await w[method]({ itemSet: '', treeSet: '', loadout: '', skill: '' });
    assert.deepEqual(sentChoices(), ['', '', '', ''], method);
  }
});

await test('a problem the Lua side reports reaches the app log, the rest of its output does not', async () => {
  const logs = [];
  const child = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), send: (msg) => child.emit('message', { id: msg.id, ok: true, data: {} }) });
  class LoggingWorker extends PobWorker {
    _spawnHostProcess() {
      return child;
    }
  }
  const w = new LoggingWorker(os.tmpdir(), (...a) => logs.push(a));
  await w.request('ping', {}, 1000);
  child.stderr.emit('data', '[pob-lua] Unable to match\n[pob-lua] [upgrader] mods of Buckler: broken\n');
  assert.deepEqual(logs, [['pob-lua', { msg: 'mods of Buckler: broken' }]]);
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

await test('a request nobody waits for any more never reaches the engine, and the next one goes right away', async () => {
  const sent = [];
  let release;
  const first = new Promise((resolve) => (release = resolve));
  class QueueWorker extends PobWorker {
    _spawnHostProcess() {
      const child = Object.assign(new EventEmitter(), {
        kill() {},
        send: (msg) => {
          sent.push(msg.params.item_raw);
          const answer = () => child.emit('message', { id: msg.id, ok: true, result: { item: msg.params.item_raw } });
          if (sent.length === 1) first.then(answer);
          else setTimeout(answer, 1);
        },
      });
      return child;
    }
  }
  const w = new QueueWorker(os.tmpdir());
  // As in the app, where every request goes through the question about the folder first.
  w.trust = { allow: async () => true };
  w.pobPath = path.resolve('pob');
  let onScreen = 'a';
  const press = (itemRaw) => {
    onScreen = itemRaw;
    return w.evaluateItem({ itemRaw, wanted: () => onScreen === itemRaw });
  };
  const replies = [press('a')];
  while (!sent.length) await new Promise((r) => setTimeout(r, 1));
  replies.push(press('b'), press('c'), press('d'));
  // From a page over IPC there is no function, whatever comes in its place.
  replies.push(w.evaluateItem({ itemRaw: 'e', wanted: 'x' }));
  release();
  const got = await Promise.all(replies);
  assert.deepEqual(got.map((r) => (r.ok ? r.data.item : r.code)), ['a', 'SUPERSEDED', 'SUPERSEDED', 'd', 'e']);
  assert.deepEqual(sent, ['a', 'd', 'e']);
  stopIdle(w);
});

const { HostState } = require('../main/src/pob/pob-host-process.cjs');

function fakeEngine(setMainSkill) {
  const calls = [];
  let loaded = false;
  const info = (reloaded) => ({ reloaded, metrics: { CombinedDPS: 0, FullDPS: 0 }, build: { main_skill_identity: { skill_id: 'Own' }, full_dps_skills: [] } });
  const answers = {
    unload_build: () => ((loaded = false), {}),
    load_build: () => {
      const reloaded = !loaded;
      loaded = true;
      return info(reloaded);
    },
    get_build_info: () => info(false),
    set_main_skill: setMainSkill,
    measure_skills: () => ({ skills: [] }),
  };
  const state = new HostState();
  state.pobPath = path.resolve('pob');
  state.host = {
    _booted: true,
    close() {},
    dispatchBridge(method, params) {
      calls.push(method);
      return answers[method]?.(params) ?? {};
    },
  };
  return { state, count: (method) => calls.filter((c) => c === method).length };
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-worker-'));
const buildFile = path.join(dir, 'build.xml');
fs.writeFileSync(buildFile, '<PathOfBuilding2/>');
const muteBuild = { build_path: buildFile, item_set: '2', skill: 'Spark|gem||Spark' };

await test('a chosen skill PoB cannot calculate gives way to the own skill, without a new try at each load', async () => {
  const { state, count } = fakeEngine(() => {
    throw Object.assign(new Error('no'), { code: 'CALC_FAILED' });
  });
  assert.equal(state.loadBuild(muteBuild).build.chosen_skill, '');
  assert.deepEqual([count('load_build'), count('set_active_item_set')], [2, 2], 'read again, with the same set');
  assert.equal(state.loadBuild(muteBuild).build.chosen_skill, '');
  assert.equal(count('set_main_skill'), 1);
});

await test('another failure while choosing the skill is not hidden', async () => {
  const { state } = fakeEngine(() => {
    throw Object.assign(new Error('no'), { code: 'LUA_RUNTIME_ERROR' });
  });
  assert.throws(() => state.loadBuild(muteBuild), { code: 'LUA_RUNTIME_ERROR' });
});

await test('a build PoB refuses closes the engine: left halfway, it would refuse the good ones after it too', async () => {
  for (const [code, stays] of [['BUILD_PARSE_FAILED', false], ['LUA_RUNTIME_ERROR', true]]) {
    const { state } = fakeEngine(({ id }) => ({ id }));
    let closed = 0;
    const { host } = state;
    host.close = () => closed++;
    host.dispatchBridge = (method) => {
      if (method === 'load_build') throw Object.assign(new Error('no'), { code });
      return {};
    };
    assert.throws(() => state.loadBuild({ build_path: buildFile }), { code });
    assert.deepEqual([state.host === host, closed], stays ? [true, 0] : [false, 1], code);
  }
});

await test('closing the engine drops the measured skills', async () => {
  const { state } = fakeEngine(({ id }) => ({ id }));
  assert.equal(state.loadBuild(muteBuild).build.chosen_skill, muteBuild.skill);
  state.listDamageSkills();
  assert.ok(state.damageSkills);
  state.closeHost();
  assert.equal(state.damageSkills, null);
});

await test('PoB2 updated itself with the app open: the old engine is closed', async () => {
  const pob = path.join(dir, 'pob');
  fs.mkdirSync(pob);
  const manifest = path.join(pob, 'manifest.xml');
  fs.writeFileSync(manifest, '<PoBVersion><Version number="0.28.1"/></PoBVersion>');
  // The folder of this test has only the manifest: an engine that just says when it opens and closes.
  const log = [];
  class LuaHost {
    boot = () => log.push('abre');
    close = () => log.push('fecha');
  }
  const lua = require.resolve('../main/src/pob/lua-host.cjs');
  const hostFile = require.resolve('../main/src/pob/pob-host-process.cjs');
  const kept = [lua, hostFile].map((id) => [id, require.cache[id]]);
  require.cache[lua] = { ...require.cache[lua], exports: { ...require(lua), LuaHost } };
  delete require.cache[hostFile];
  const state = new (require(hostFile).HostState)();
  for (const [id, mod] of kept) require.cache[id] = mod;
  const host = state.ensureHost(pob);
  assert.equal(state.ensureHost(pob), host);
  assert.equal(state.ensureHost(), host);
  assert.deepEqual(log, ['abre']);
  fs.writeFileSync(manifest, '<PoBVersion><Version number="0.28.2"/> </PoBVersion>');
  assert.notEqual(state.ensureHost(pob), host);
  assert.deepEqual(log, ['abre', 'fecha', 'abre']);
});

await test('every method of the two Lua files has a caller, and every call has a method', () => {
  const src = path.resolve(import.meta.dirname, '../main/src/pob');
  const read = (file) => fs.readFileSync(path.join(src, file), 'utf8');
  const code = fs.readdirSync(src).filter((file) => file.endsWith('.cjs')).map(read).join('\n');
  const names = (text, pattern) => [...new Set([...text.matchAll(pattern)].map((m) => m[1]))].sort();
  // Only for test-pob-lean.mjs: PoB's own frame next to the lean one, in each context.
  const forTests = ['engine_info', 'set_context'];
  const calls = [
    ['bridge.lua', /^\tif method == "(\w+)"/gm, [...names(code, /dispatchBridge\('(\w+)'/g), ...names(read('lua/worker_init.lua'), /"method":"(\w+)"/g), ...forTests]],
    ['trader_bridge.lua', /^\t\tif method == "(\w+)"/gm, names(code, /dispatchTrader\((?:state, )?'(\w+)'/g)],
  ];
  for (const [file, pattern, used] of calls) {
    assert.ok(used.length > 5, file);
    assert.deepEqual(names(read(`lua/${file}`), pattern), used.sort(), file);
  }
});

console.log(errors ? `\n${errors} de ${checked} testes falharam.` : `motor do PoB2: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
