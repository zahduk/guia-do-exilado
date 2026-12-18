// Usage: npm run test:follow-library
// Build library by character: the pure part, then the IPC handlers over a temporary folder with a fake Electron.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const lib = require('../main/src/follow/follow-library.cjs');

// --- pure ---
// Config from before the library: the followed build stays, under "no character".
let f = { enabled: true, activeId: 'a1' };
assert.deepEqual(lib.readLibrary(f), { character: '', characters: [{ name: '', activeId: 'a1' }] });
f = lib.addCharacter(f, '  Arqueira ');
assert.deepEqual([f.character, f.activeId, f.enabled], ['Arqueira', '', true]);
f = lib.setActive(f, 'arqueira', 'b1');
assert.equal(f.activeId, 'b1');
f = lib.selectCharacter(f, '');
assert.equal(f.activeId, 'a1');
assert.equal(lib.selectCharacter(f, 'ARQUEIRA').activeId, 'b1');
assert.equal(lib.addCharacter(f, 'ARQUEIRA').characters.length, 2);
assert.equal(lib.addCharacter(f, ' \n '), null);
assert.equal(lib.selectCharacter(f, 'Ninguém'), null);
assert.equal(lib.removeCharacter(f, ''), null);
assert.equal(lib.forgetBuild(lib.selectCharacter(f, 'Arqueira'), 'b1').activeId, '');
const odd = lib.readLibrary({ character: 'x', activeId: '../fora', characters: [null, { name: 5 }, { name: 'A', activeId: '../../x' }, { name: 'a' }] });
assert.deepEqual(odd, { character: '', characters: [{ name: '', activeId: '' }, { name: 'A', activeId: '' }] });
let full = {};
for (let i = 0; i < lib.MAX_CHARACTERS; i++) full = lib.addCharacter(full, `p${i}`);
assert.equal(lib.addCharacter(full, 'mais um'), null);
assert.equal(lib.readLibrary(full).characters.length, lib.MAX_CHARACTERS + 1);

// --- handlers ---
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-lib-'));
const handlers = new Map();
const sent = [];
const frame = {};
const contents = { mainFrame: frame };
const load = Module._load;
Module._load = function (id, ...rest) {
  if (id === 'electron') return { app: { getPath: () => tmp }, ipcMain: { handle: (c, fn) => handlers.set(c, fn), on() {} } };
  if (id === '../windowing/overlays.cjs') return { send: (_w, channel, data) => sent.push([channel, data]), broadcastConfig() {} };
  return load.call(this, id, ...rest);
};
const realTimeout = globalThis.setTimeout;
try {
  const shared = require('../main/src/app/shared.cjs');
  const store = require('../main/src/follow/follow-store.cjs');
  shared.mainWin = { isDestroyed: () => false, webContents: contents };
  shared.configStore = { write() {} };
  shared.config = { follow: { enabled: true, activeId: 'velha' }, pob: { profiles: [] } };
  // No check-on-start in the test.
  globalThis.setTimeout = () => 0;
  require('../main/src/follow/follow-ipc.cjs').registerFollowIpc();
  globalThis.setTimeout = realTimeout;
  const raw = (channel, ...args) => handlers.get(channel)({ sender: contents, senderFrame: frame }, ...args);
  const call = async (channel, ...args) => {
    const r = await raw(channel, ...args);
    assert.ok(r.ok, `${channel}: ${r.code}`);
    return r.data;
  };
  const owners = (l) => Object.fromEntries(l.builds.map((b) => [b.id, b.character]));
  const active = async () => (await call('follow:active'))?.id ?? '';

  const stage = { id: 's1', title: 'Etapa', groups: [{ label: '', enabled: true, gems: [{ name: 'Spark' }] }] };
  const build = (id) => ({ format: 1, id, name: id, source: { kind: 'maxroll', url: '' }, importedAt: 1, stages: [stage] });
  for (const id of ['velha', 'outra']) assert.ok(store.saveBuild(build(id)));

  let l = await call('follow:library');
  assert.deepEqual([l.character, owners(l)], ['', { outra: '', velha: '' }]);
  assert.equal(await active(), 'velha');

  // A new character starts with no build; a build moved to it is followed only once opened.
  await call('follow:character-add', 'Bruxa');
  assert.equal(await active(), '');
  l = await call('follow:build-move', 'outra', 'Bruxa');
  assert.deepEqual([owners(l), await active()], [{ outra: 'Bruxa', velha: '' }, '']);
  await call('follow:build-open', 'outra');
  assert.equal(await active(), 'outra');
  await call('follow:character-select', '');
  assert.equal(await active(), 'velha');
  assert.equal(sent.filter(([c]) => c === 'follow:changed').at(-1)[1].id, 'velha');
  await call('follow:character-select', 'bruxa');
  assert.equal(await active(), 'outra');

  // Opening a build of another character goes to it.
  l = await call('follow:build-open', 'velha');
  assert.equal(l.character, '');

  l = await call('follow:build-rename', 'outra', 'Faísca');
  assert.equal(l.builds.find((b) => b.id === 'outra').name, 'Faísca');
  assert.equal((await raw('follow:build-rename', 'outra', ' ')).code, 'empty');

  // "Stop following" keeps the build in the library.
  await raw('follow:stop');
  assert.equal(await active(), '');
  assert.equal((await call('follow:library')).builds.length, 2);

  // Moving the followed build away: its old character follows nothing.
  await call('follow:build-open', 'outra');
  await call('follow:build-move', 'outra', '');
  assert.equal(await active(), '');
  await call('follow:build-move', 'outra', 'Bruxa');

  l = await call('follow:character-remove', 'Bruxa');
  assert.deepEqual([l.character, l.characters.length, owners(l)], ['', 1, { outra: '', velha: '' }]);

  // The Upgrader settings go with the last build that uses them.
  const xmlPath = path.join(tmp, 'pob-builds', 'x.xml');
  const linked = (id, profileId) => store.saveBuild({ ...build(id), pob: { profileId, xmlPath, mtimeMs: 1 } });
  linked('imp', 'imp');
  linked('mesma', 'imp');
  linked('upg', 'pob-9');
  linked('so', 'so');
  assert.equal((await call('follow:build-delete', 'imp')).profileId, '');
  assert.equal((await call('follow:build-delete', 'so')).profileId, 'so');
  assert.equal((await call('follow:build-delete', 'upg')).profileId, 'pob-9');
  assert.equal((await raw('follow:build-delete', 'so')).code, 'not-found');
  assert.equal((await raw('follow:build-delete', '../config')).code, 'not-found');

  // Only the main window's own page.
  for (const c of handlers.keys()) {
    if (/library|character|build-/.test(c)) assert.equal((await handlers.get(c)({ sender: {}, senderFrame: {} }, 'velha')).ok, false, c);
  }
  assert.ok(store.loadBuild('velha'));

  // The same code for two characters: each one has its own copy, and importing again updates only its own.
  const xml = fs.readFileSync(new URL('./fixtures/follow/pob-zahduk.xml', import.meta.url), 'utf8');
  fs.mkdirSync(path.dirname(xmlPath), { recursive: true });
  fs.writeFileSync(xmlPath, xml);
  shared.config = { ...shared.config, pob: { profiles: [{ id: 'pob-1', name: 'Do Upgrader', xmlPath }] } };
  await call('follow:character-add', 'Um');
  const one = await call('follow:from-profile', 'pob-1');
  await call('follow:build-rename', one.id, 'Nome meu');
  await call('follow:character-add', 'Dois');
  const two = await call('follow:from-profile', 'pob-1');
  assert.notEqual(one.id, two.id);
  assert.deepEqual([one.character, two.character], ['Um', 'Dois']);
  // The PoB file changed: read again, the typed name and the character stay.
  fs.utimesSync(xmlPath, new Date(), new Date(Date.now() + 5000));
  await call('follow:character-select', 'Um');
  const again = await call('follow:from-profile', 'pob-1');
  assert.deepEqual([again.id, again.name, again.renamed, again.character], [one.id, 'Nome meu', true, 'Um']);
  await raw('follow:stop');

  // The Upgrader's old list joins the library on the first read of a run: no duplicates, its typed name wins, an unreadable file is left alone.
  const ipcPath = require.resolve('../main/src/follow/follow-ipc.cjs');
  const restart = () => {
    delete require.cache[ipcPath];
    globalThis.setTimeout = () => 0;
    require(ipcPath).registerFollowIpc();
    globalThis.setTimeout = realTimeout;
  };
  for (const b of store.listBuilds()) store.removeBuild(b.id);
  const broken = path.join(tmp, 'quebrada.xml');
  fs.writeFileSync(broken, '<nada/>');
  linked('seguida', 'pob-2');
  const profiles = [
    { id: 'pob-1', name: 'So no Upgrader', xmlPath, updatedAt: 42 },
    { id: 'pob-2', name: 'Nome do Upgrader', xmlPath },
    { id: 'pob-3', name: 'Sem arquivo', xmlPath: path.join(tmp, 'sumiu.xml') },
    { id: 'pob-4', name: 'Quebrada', xmlPath: broken },
    null,
  ];
  shared.config = { follow: { enabled: true, activeId: 'seguida' }, pob: { profiles } };
  restart();
  l = await call('follow:library');
  assert.deepEqual(l.builds.map((b) => [b.name, b.character, b.hasPob]).sort(), [['Nome do Upgrader', '', true], ['So no Upgrader', '', true]]);
  assert.equal(l.builds.find((b) => b.name === 'So no Upgrader').importedAt, 42);
  assert.equal(shared.config.follow.activeId, 'seguida');
  restart();
  assert.equal((await call('follow:library')).builds.length, 2);
  // Once in the library, its name is the one that counts.
  await call('follow:build-rename', 'seguida', 'Nome da biblioteca');
  restart();
  assert.ok((await call('follow:library')).builds.some((b) => b.name === 'Nome da biblioteca'));
  await raw('follow:stop');
} finally {
  globalThis.setTimeout = realTimeout;
  Module._load = load;
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('biblioteca de builds: OK');
