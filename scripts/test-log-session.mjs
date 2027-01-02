// Usage: node --no-warnings scripts/test-log-session.mjs
// log-session.cjs (main process): which log is watched, the game state it keeps, restart and auto-detect.
// Electron, Win32 and the windows are faked; the real LogWatcher reads fake files in a temp folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const hostDir = path.resolve(import.meta.dirname, '..', 'main', 'src', 'host-files');
const realPaths = require(path.join(hostDir, 'poe-paths.cjs'));

const fake = { running: null, folders: [], gameFolders: async () => fake.folders, sent: [], played: [], portuguese: 0, idle: 0, areaChanges: 0, dlogs: [], handlers: {}, dialog: { canceled: true, filePaths: [] } };
const stubs = {
  electron: {
    ipcMain: { handle: (ch, fn) => (fake.handlers[ch] = fn) },
    dialog: { showOpenDialog: async (_win, opts) => ((fake.dialogOpts = opts), fake.dialog) },
    powerMonitor: { getSystemIdleTime: () => fake.idle },
  },
  '../app/win32.cjs': { runningGameFolder: () => fake.running },
  '../app/lang.cjs': { tr: (pt) => pt },
  '../app/game-lang.cjs': { gameIsPortuguese: () => fake.portuguese++ },
  '../app/debug-log.cjs': { dlog: (...args) => fake.dlogs.push(args) },
  '../windowing/overlays.cjs': { send: (_win, ch, ev) => fake.sent.push({ ch, ev }) },
  '../patrimony/stash-setup-ipc.cjs': { onAreaEntered: () => undefined },
  '../windowing/layout-window.cjs': { onAreaChanged: () => fake.areaChanges++ },
  '../shortcuts/controller-play.cjs': { play: { action: (idle) => fake.played.push(idle), away: () => fake.played.push('away') } },
  './poe-paths.cjs': { findClientLogs: (folders) => realPaths.findClientLogs(folders), gameFolders: () => fake.gameFolders() },
};
const originalLoad = Module._load;
Module._load = function (request, parent, ...rest) {
  if (parent?.filename?.startsWith(hostDir) && Object.hasOwn(stubs, request)) return stubs[request];
  return originalLoad.call(this, request, parent, ...rest);
};
const session = require(path.join(hostDir, 'log-session.cjs'));
const shared = require('../main/src/app/shared.cjs');

// Timers are captured so the 15 s auto-detect and the 500 ms poll run only when the test says so.
const timers = new Map();
let nextTimer = 1;
const realSetInterval = globalThis.setInterval;
const realClearInterval = globalThis.clearInterval;
globalThis.setInterval = (cb, ms) => {
  const id = nextTimer++;
  timers.set(id, { cb, ms });
  return id;
};
globalThis.clearInterval = (id) => (timers.has(id) ? timers.delete(id) : realClearInterval(id));
const timersOf = (ms) => [...timers.values()].filter((t) => t.ms === ms);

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = '2026/12/10 14:00:00 1000 abc';
const AREA = (id) => `${T} [DEBUG Client 2772] Generating level 5 area "${id}" with seed 7`;
const LOGIN = `${T} [INFO Client 2772] Connected to sao.login.pathofexile2.com in 16ms.`;

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-session-'));
// Two fake installs, each with its own logs folder.
function install(name, lines) {
  const game = path.join(root, name);
  fs.mkdirSync(path.join(game, 'logs'), { recursive: true });
  const file = path.join(game, 'logs', 'Client.txt');
  fs.writeFileSync(file, lines.map((l) => l + '\n').join(''));
  return { game, file };
}
const touch = (file, ms) => fs.utimesSync(file, new Date(ms), new Date(ms));
const events = () => fake.sent.filter((s) => s.ch === 'log:event').map((s) => s.ev);
async function settle() {
  for (let i = 0; i < 50; i++) await sleep(5);
}
function reset() {
  fake.sent = [];
  fake.areaChanges = 0;
  shared.game = { atLogin: false, hasArea: false, campaign: false, area: null };
  shared.config = {};
  fake.running = null;
  fake.folders = [];
}

session.createWatcher();
session.registerLogIpc();

const A = install('Steam', [AREA('g2_3')]);
const B = install('Standalone', [AREA('g1_town')]);
touch(A.file, Date.now() - 60_000);
touch(B.file, Date.now() - 120_000);

await test('IPC channels are registered', () => {
  assert.deepEqual(Object.keys(fake.handlers).sort(), ['log:candidates', 'log:last-level', 'log:pick', 'log:restart', 'log:status']);
});

await test('automatic mode: the most recent install is watched and the game state follows its history', async () => {
  reset();
  fake.folders = [A.game, B.game];
  const res = await fake.handlers['log:restart']();
  await settle();
  assert.equal(res.file, A.file);
  assert.deepEqual(shared.game.area, { areaId: 'g2_3', seed: '7' });
  assert.equal(shared.game.hasArea, true);
  assert.equal(shared.game.campaign, true);
  assert.equal(fake.areaChanges, 1);
  assert.deepEqual(events().map((e) => e.type), ['status', 'area']);
  assert.equal(timersOf(15000).length, 1, 'auto-detect is on');
  assert.deepEqual(await fake.handlers['log:status'](), { file: A.file });
});

await test('the open game folder comes first, even outside the usual places', async () => {
  reset();
  fake.folders = [A.game];
  fake.running = B.game;
  const list = await fake.handlers['log:candidates']();
  assert.deepEqual(list.map((f) => f.file).sort(), [A.file, B.file].sort());
  const res = await fake.handlers['log:restart']();
  await settle();
  // A is newer, so it still wins the ranking; the running folder is only added to the search.
  assert.equal(res.file, A.file);
  fake.folders = [];
  assert.equal((await fake.handlers['log:restart']()).file, B.file);
  await settle();
});

await test('manual file in the settings wins over auto-detect, and turns auto-detect off', async () => {
  reset();
  fake.folders = [A.game];
  shared.config = { log: { file: B.file, character: '' } };
  const res = await fake.handlers['log:restart']();
  await settle();
  assert.equal(res.file, B.file);
  assert.equal(timersOf(15000).length, 0);
  assert.equal(shared.game.area.areaId, 'g1_town');
});

await test('manual file still missing at start: watched as soon as the game creates it', async () => {
  reset();
  fake.folders = [A.game];
  const chosen = path.join(root, 'recriado', 'Client.txt');
  shared.config = { log: { file: chosen } };
  assert.equal((await fake.handlers['log:restart']()).file, A.file);
  await settle();
  assert.equal(timersOf(15000).length, 1, 'keeps looking for the chosen file');
  fs.mkdirSync(path.dirname(chosen), { recursive: true });
  fs.writeFileSync(chosen, AREA('g1_2') + '\n');
  timersOf(15000)[0].cb();
  await settle();
  assert.equal((await fake.handlers['log:status']()).file, chosen);
  assert.equal(shared.game.area.areaId, 'g1_2');
});

await test('manual file that no longer exists falls back to auto-detect', async () => {
  reset();
  fake.folders = [A.game];
  shared.config = { log: { file: path.join(root, 'apagado', 'Client.txt') } };
  const res = await fake.handlers['log:restart']();
  await settle();
  assert.equal(res.file, A.file);
});

await test('no log anywhere: not-found status, no area, auto-detect keeps looking and picks it up later', async () => {
  reset();
  fake.folders = [];
  const res = await fake.handlers['log:restart']();
  await settle();
  assert.equal(res.file, null);
  assert.equal(shared.game.area, null);
  assert.equal(shared.game.hasArea, false);
  assert.deepEqual(events().at(-1), { type: 'status', file: null, ok: false, error: 'not-found' });
  fake.folders = [B.game];
  timersOf(15000)[0].cb();
  await settle();
  assert.equal((await fake.handlers['log:status']()).file, B.file);
  assert.equal(shared.game.area.areaId, 'g1_town');
});

await test('auto-detect switches to another install that became more recent, and forgets the old area', async () => {
  reset();
  fake.folders = [A.game, B.game];
  touch(A.file, Date.now() - 60_000);
  touch(B.file, Date.now() - 120_000);
  await fake.handlers['log:restart']();
  await settle();
  assert.equal(shared.game.area.areaId, 'g2_3');
  fs.writeFileSync(B.file, '');
  touch(B.file, Date.now());
  fake.sent = [];
  timersOf(15000)[0].cb();
  await settle();
  assert.equal((await fake.handlers['log:status']()).file, B.file);
  // The new log has no area yet: the old one must not keep saying where the player is.
  assert.equal(shared.game.area, null);
  assert.equal(shared.game.hasArea, false);
  fs.writeFileSync(B.file, AREA('g1_town') + '\n');
});

await test('auto-detect with the same log on top does nothing', async () => {
  reset();
  fake.folders = [A.game];
  await fake.handlers['log:restart']();
  await settle();
  fake.sent = [];
  timersOf(15000)[0].cb();
  await settle();
  assert.deepEqual(events(), []);
});

await test('restart on the same file keeps the known area until the history is read again', async () => {
  reset();
  fake.folders = [A.game];
  await fake.handlers['log:restart']();
  await settle();
  fake.sent = [];
  const pending = fake.handlers['log:restart']();
  assert.equal(shared.game.area?.areaId, 'g2_3');
  await pending;
  await settle();
  assert.equal(shared.game.area.areaId, 'g2_3');
});

await test('two restarts in a row (settings saved twice): only the last one owns the watcher and the timer', async () => {
  reset();
  fake.folders = [A.game];
  shared.config = { log: { file: B.file } };
  const first = fake.handlers['log:restart']();
  shared.config = { log: { file: null } };
  const second = fake.handlers['log:restart']();
  const [r1, r2] = await Promise.all([first, second]);
  await settle();
  assert.equal(r2.file, A.file);
  assert.ok(r1);
  assert.equal(timersOf(15000).length, 1);
  assert.equal(timersOf(500).length, 1, 'only one poll timer is alive');
});

await test('stop clears the auto-detect timer and a search already running is discarded', async () => {
  reset();
  fake.folders = [A.game];
  await fake.handlers['log:restart']();
  await settle();
  const cb = timersOf(15000)[0].cb;
  fake.folders = [B.game];
  touch(B.file, Date.now() + 1000);
  cb();
  session.stopWatcher();
  await settle();
  assert.equal(timersOf(15000).length, 0);
  assert.equal(timersOf(500).length, 0);
  assert.equal((await fake.handlers['log:status']()).file, A.file, 'no switch after stop');
});

await test('campaign flag: acts 1 to 6 count, endgame, hideout, maps and old interludes do not', async () => {
  reset();
  const cases = [
    ['g1_1', true], ['g4_town', true], ['g5_2', true], ['g6_1', true], ['c_g2_9_2_', true],
    ['g7_1', false], ['g_endgame_town', false], ['HideoutFelled', false], ['MapCrypt', false], ['p1_1', false],
  ];
  const file = path.join(root, 'flags.txt');
  fs.writeFileSync(file, '');
  shared.config = { log: { file } };
  await fake.handlers['log:restart']();
  await settle();
  for (const [id, want] of cases) {
    fs.appendFileSync(file, AREA(id) + '\n');
    for (const t of timersOf(500)) t.cb();
    await settle();
    assert.equal(shared.game.campaign, want, id);
  }
});

await test('login screen: atLogin on, an area turns it off; the status after a read error keeps hasArea honest', async () => {
  reset();
  const file = path.join(root, 'login.txt');
  fs.writeFileSync(file, [AREA('g3_1'), LOGIN].join('\n') + '\n');
  shared.config = { log: { file } };
  await fake.handlers['log:restart']();
  await settle();
  assert.equal(shared.game.atLogin, true, 'history ends at the character selection');
  assert.equal(shared.game.hasArea, true);
  fs.appendFileSync(file, AREA('g3_town') + '\n');
  for (const t of timersOf(500)) t.cb();
  await settle();
  assert.equal(shared.game.atLogin, false);
  assert.equal(shared.game.area.areaId, 'g3_town');
});

await test('every log event is forwarded to the main window and resets the cached env key', async () => {
  reset();
  const file = path.join(root, 'fwd.txt');
  fs.writeFileSync(file, AREA('g1_2') + '\n');
  shared.config = { log: { file } };
  shared.lastEnvKey = 'old';
  await fake.handlers['log:restart']();
  await settle();
  assert.ok(events().length >= 2);
  assert.ok(fake.sent.every((s) => s.ch === 'log:event'));
  assert.equal(shared.lastEnvKey, '');
});

await test('controller: only new lines of the player count, never the history, and they stay out of the windows', async () => {
  reset();
  const file = path.join(root, 'pad.txt');
  const PASSIVE = `${T} [INFO Client 2772] Successfully allocated passive skill id: str12`;
  const AFK = `${T} [INFO Client 2772] : AFK mode is now ON. Autoreply "x"`;
  fs.writeFileSync(file, [AREA('g1_2'), PASSIVE, AFK].join('\n') + '\n');
  shared.config = { log: { file } };
  fake.played.length = 0;
  fake.idle = 900;
  await fake.handlers['log:restart']();
  await settle();
  assert.deepEqual(fake.played, []);
  fs.appendFileSync(file, [AREA('g1_4'), PASSIVE, `${T} [INFO Client 2772] #Fulano: oi`, `${T} [INFO Client 2772] : Fulano (Monk) is now level 9`, `${T} [INFO Client 2772] : Fulano has been slain.`, AFK].join('\n') + '\n');
  for (const t of timersOf(500)) t.cb();
  await settle();
  assert.deepEqual(fake.played, [900, 900, 'away']);
  fake.played.length = 0;
  fs.appendFileSync(file, [`${T} [INFO Client 2772] : AFK mode is now OFF.`, LOGIN].join('\n') + '\n');
  for (const t of timersOf(500)) t.cb();
  await settle();
  assert.deepEqual(fake.played, [900, 'away']);
  assert.deepEqual(events().filter((e) => ['passive', 'away', 'back'].includes(e.type)).map((e) => e.type), ['away', 'back']);
});

await test('a live level line in Portuguese says the game is in Portuguese; an old one or one in English does not', async () => {
  reset();
  fake.portuguese = 0;
  const LEVEL = (text) => `${T} [INFO Client 2772] : ${text}`;
  const { game, file } = install('Idioma', [AREA('g1_1'), LEVEL('Fulano (Druida) chegou ao nível 2')]);
  fake.folders = [game];
  await session.startWatcher();
  await settle();
  assert.equal(fake.portuguese, 0, 'history');
  const add = async (line) => {
    fs.appendFileSync(file, line + '\n');
    for (const t of timersOf(500)) t.cb();
    await settle();
  };
  await add(LEVEL('Fulano (Druid) is now level 3'));
  assert.equal(fake.portuguese, 0, 'English');
  await add(LEVEL('Fulano (Druida) chegou ao nível 4'));
  assert.equal(fake.portuguese, 1, 'Portuguese');
});

await test('pick dialog: canceled gives null, a chosen file gives its path', async () => {
  fake.dialog = { canceled: true, filePaths: [] };
  assert.equal(await fake.handlers['log:pick'](), null);
  assert.deepEqual(fake.dialogOpts.filters[0].extensions, ['txt']);
  fake.dialog = { canceled: false, filePaths: ['D:\\Jogos\\Path of Exile 2\\logs\\Client.txt'] };
  assert.deepEqual(await fake.handlers['log:pick'](), { file: 'D:\\Jogos\\Path of Exile 2\\logs\\Client.txt', problem: '' });
  // Regression: a file the config refuses changed nothing and said nothing.
  for (const [file, problem] of [['D:\\logs\\Client - Copia.txt', 'name'], ['\\\\NAS\\PoE2\\logs\\Client.txt', 'network'], ['Z:\\PoE2\\logs\\LatestClient.txt', '']]) {
    fake.dialog = { canceled: false, filePaths: [file] };
    assert.deepEqual(await fake.handlers['log:pick'](), { file, problem }, file);
  }
});

await test('a failing search is logged, not thrown', async () => {
  reset();
  fake.gameFolders = async () => {
    throw new Error('disco dormindo');
  };
  const res = await fake.handlers['log:restart']();
  await settle();
  assert.equal(res.file, null);
  assert.ok(fake.dlogs.some((a) => String(a[1]).includes('disco dormindo')));
  fake.gameFolders = async () => fake.folders;
});

session.stopWatcher();
globalThis.setInterval = realSetInterval;
globalThis.clearInterval = realClearInterval;
fs.rmSync(root, { recursive: true, force: true });
console.log(errors ? `\n${errors} de ${checked} testes falharam.` : `sessão do log: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
