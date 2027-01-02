// Usage: npm run test:discord
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import { createRequire } from 'node:module';
import { ROOT, installTsHarness, provide, requireMain } from './fixtures/test-harness.mjs';
import { useAngularSignals } from './fixtures/angular-signals.mjs';
import { buildPresence, classImage, findHero } from '../renderer/src/web/background/discord-presence.ts';

const require = createRequire(import.meta.url);
const { OP, encode, decoder, connectDiscord } = require('../main/src/discord/discord-pipe.cjs');
const { RichPresence, cleanPresence } = require('../main/src/discord/rich-presence.cjs');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const t = (key, params) => [key, ...Object.values(params ?? {})].join('|');

// --- the profile text ---------------------------------------------------------------------------

const { classes } = JSON.parse(fs.readFileSync(new URL('../renderer/public/data/classes.json', import.meta.url), 'utf8'));
assert.deepEqual(findHero(classes, 'Monk'), { base: 'Monk', ascendancy: '' });
assert.deepEqual(findHero(classes, 'Bruxa'), { base: 'Witch', ascendancy: '' });
assert.deepEqual(findHero(classes, 'Maga Sangrenta'), { base: 'Witch', ascendancy: 'Blood Mage' });
assert.equal(findHero(classes, 'Ведьма'), null, 'idioma sem tabela');
assert.equal(findHero(classes, ''), null);
// Every class and ascendancy has an image name the main process lets through, each its own.
const images = classes.flatMap((c) => [c, ...c.ascendancies]).map((c) => classImage(c.en));
for (const key of images) assert.equal(cleanPresence({ state: 'xx', largeImage: key }).largeImage, key);
assert.equal(new Set(images).size, images.length);
for (const key of images) assert.ok(fs.existsSync(new URL(`../renderer/public/builds/${key}.webp`, import.meta.url)), `falta a arte ${key}.webp`);
assert.equal(classImage('Acolyte of Chayula'), 'acolyte-of-chayula');
assert.equal(classImage(''), 'app_logo');

const base = { atLogin: false, away: false, character: 'Fulana', level: 34, className: 'Witch', classLabel: 'Witch', classArt: 'Witch', area: { kind: 'other', name: 'Clearfell', level: 2, act: 1 } };
assert.deepEqual(buildPresence(base, t), { details: 'discord.level|34 Witch · Fulana', state: 'Clearfell · discord.act|1', largeImage: 'witch', largeText: 'Witch', smallImage: 'poe2_logo', smallText: 'Path of Exile 2' });
assert.equal(cleanPresence(buildPresence(base, t)).smallImage, 'poe2_logo');
const state = (area, extra) => buildPresence({ ...base, ...extra, area }, t).state;
assert.equal(state({ kind: 'map', name: 'Augury', level: 79, act: null }), 'Augury · discord.mapLevel|79');
assert.equal(state({ kind: 'other', name: '', level: 79, act: null }), 'discord.exploring · discord.areaLevel|79', 'área desconhecida não mostra o ID');
assert.equal(state({ kind: 'hideout', name: 'Overgrown Apex Hideout', level: 60, act: null }, { away: true }), 'Overgrown Apex Hideout · discord.away');
assert.equal(state({ kind: 'hideout', name: '', level: 60, act: null }), 'discord.hideout');
assert.equal(state({ kind: 'town', name: 'Cidade', level: 15, act: 1 }), 'Cidade · discord.act|1');
assert.equal(buildPresence({ ...base, area: null }, t), null, 'sem área, nada é publicado');
const unknown = buildPresence({ ...base, character: '', level: null, classArt: '', className: '', classLabel: '' }, t);
assert.deepEqual([unknown.details, unknown.largeImage, unknown.smallImage], [undefined, 'app_logo', 'poe2_logo']);
const login = buildPresence({ ...base, atLogin: true }, t);
assert.ok(!JSON.stringify(login).includes('Fulana'), 'na seleção de personagem o nome não sai');

// --- what may leave the PC ----------------------------------------------------------------------

assert.deepEqual(
  cleanPresence({ details: 'a'.repeat(200), state: 'x\ny', largeImage: 'https://evil.example/x.png', smallImage: 'monk', secret: 'no' }),
  { details: 'a'.repeat(128), state: 'x y', largeImage: undefined, largeText: undefined, smallImage: 'monk', smallText: undefined },
);
assert.equal(cleanPresence({ details: 'a', largeImage: 'monk' }), null, 'texto curto demais para o Discord');
assert.equal(cleanPresence('texto'), null);

const { sanitizeConfig, sanitizeStoredConfig } = require('../main/src/app/security.cjs');
assert.deepEqual(sanitizeStoredConfig({ discord: { presence: 'yes' } }).discord, { presence: false });
assert.deepEqual(sanitizeConfig({ discord: { presence: true, extra: 1 } }, {}).discord, { presence: true });
assert.deepEqual(sanitizeConfig({ discord: null }, {}).discord, { presence: false });

// Lines from a real Client.txt, in the two languages.
const { parseLine } = require('../main/src/host-files/log-watcher.cjs');
const line = (text) => parseLine(`2026/12/20 10:00:00 123 abc [INFO Client 1] : ${text}`)?.type;
assert.deepEqual(['AFK mode is now ON. Autoreply "x"', 'Modo LDT ativado. Resposta automática: "x"'].map(line), ['away', 'away']);
assert.deepEqual(['AFK mode is now OFF.', 'Modo LDT desativado.'].map(line), ['back', 'back']);

const { DISCORD_APP_ID } = require('../main/src/discord/discord-app.cjs');
assert.match(DISCORD_APP_ID, /^\d{17,20}$/);

// --- when it is sent ----------------------------------------------------------------------------

{
  const sent = [];
  let closed = 0;
  let enabled = false;
  let game = true;
  let now = 1000;
  let connects = 0;
  const rp = new RichPresence({
    appId: '1',
    connect: async () => (connects++, { setActivity: (a) => sent.push(a), close: () => closed++ }),
    enabled: () => enabled,
    gameOpen: () => game,
    now: () => now,
    gapMs: 30,
  });
  rp.set({ state: 'Clearfell' });
  await wait(0);
  assert.equal(connects, 0, 'desligado não conecta');
  enabled = true;
  rp.update();
  await wait(0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].state, 'Clearfell');
  assert.ok(!('buttons' in sent[0]), 'o app oficial não publica botões');
  rp.set({ state: 'Clearfell' });
  assert.equal(sent.length, 1, 'sem mudança não reenvia');
  rp.set({ state: 'Mud Burrow' });
  rp.set({ state: 'The Grelwood' });
  assert.equal(sent.length, 1, 'respeita o intervalo');
  now += 40;
  await wait(50);
  assert.deepEqual([sent.length, sent[1].state, sent[1].timestamps.start], [2, 'The Grelwood', 1000], 'manda só o mais novo, com o mesmo início');
  game = false;
  now += 40;
  rp.update();
  assert.equal(sent.at(-1), null, 'jogo fechado limpa o perfil');
  enabled = false;
  rp.update();
  assert.equal(closed, 1, 'desligar fecha a conexão');
  rp.stop();
}
{
  let connects = 0;
  const refused = Object.assign(new Error('Invalid Client ID'), { code: 4000 });
  const rp = new RichPresence({ appId: '1', connect: async () => (connects++, Promise.reject(refused)), enabled: () => true, gameOpen: () => true });
  rp.set({ state: 'Clearfell' });
  await wait(0);
  rp.update();
  await wait(0);
  assert.equal(connects, 1, 'recusado: não insiste');
  rp.stop();
}

// --- the pipe -----------------------------------------------------------------------------------

{
  const got = [];
  const feed = decoder((op, data) => got.push([op, data]), () => got.push('broken'));
  const two = Buffer.concat([encode(OP.FRAME, { a: 'ã' }), encode(OP.PING, {})]);
  for (const byte of two) feed(Buffer.from([byte]));
  assert.deepEqual(got, [[OP.FRAME, { a: 'ã' }], [OP.PING, {}]], 'quadros partidos');
  const empty = [];
  decoder(() => empty.push('frame'), () => empty.push('broken'))(encode(OP.FRAME, null));
  assert.deepEqual(empty, ['broken'], 'quadro vazio');

  const path = process.platform === 'win32' ? `\\\\?\\pipe\\gde-discord-test-${process.pid}` : `/tmp/gde-discord-test-${process.pid}`;
  const frames = [];
  const server = net.createServer((socket) =>
    socket.on(
      'data',
      decoder(
        (op, data) => {
          frames.push([op, data]);
          if (op !== OP.HANDSHAKE) return;
          if (data.client_id === 'bad') return socket.write(encode(OP.CLOSE, { code: 4000, message: 'Invalid Client ID' }));
          socket.write(encode(OP.FRAME, { cmd: 'DISPATCH', evt: 'READY' }));
          socket.write(encode(OP.PING, { n: 1 }));
        },
        () => socket.destroy(),
      ),
    ),
  );
  await new Promise((r) => server.listen(path, r));
  let ended = false;
  const conn = await connectDiscord('123', { onClose: () => (ended = true) }, [path + '-missing', path]);
  conn.setActivity({ state: 'Clearfell' });
  await wait(100);
  assert.deepEqual(frames[0], [OP.HANDSHAKE, { v: 1, client_id: '123' }]);
  assert.ok(frames.some(([op]) => op === OP.PONG));
  const activity = frames.find(([, d]) => d.cmd === 'SET_ACTIVITY')[1];
  assert.deepEqual(activity.args, { pid: process.pid, activity: { state: 'Clearfell' } });
  conn.close();
  await wait(100);
  assert.ok(ended);
  await assert.rejects(connectDiscord('bad', {}, [path]), { code: 4000 });
  await assert.rejects(connectDiscord('123', {}, [path + '-missing']));
  server.close();
}

// --- the main process: who may publish, and the option in the settings ----------------------------

{
  const handlers = new Map();
  const ipcMain = { handle: (name, fn) => handlers.set(name, fn), on: (name, fn) => handlers.set(name, fn) };
  const electron = { ipcMain, app: { getPath: () => ROOT }, clipboard: {}, shell: {} };
  const shared = require('../main/src/app/shared.cjs');
  const sent = [];
  let closed = 0;
  const discord = requireMain('discord/discord-ipc.cjs', {
    electron,
    real: ['app/shared.cjs', 'discord/rich-presence.cjs', 'discord/discord-app.cjs'],
    stubs: {
      'app/win32.cjs': { poe2WindowExists: () => true },
      'discord/discord-pipe.cjs': { connectDiscord: async () => ({ setActivity: (a) => sent.push(a && a.state), close: () => closed++ }) },
    },
  });
  const ipc = requireMain('app/ipc.cjs', {
    electron,
    real: ['app/shared.cjs', 'app/lang.cjs', 'app/security.cjs'],
    stubs: { 'windowing/overlays.cjs': { overlayWindows: () => [] }, 'discord/discord-ipc.cjs': discord },
  });
  const main = { setZoomFactor() {} };
  Object.assign(shared, { mainWin: { webContents: main, isDestroyed: () => false }, configStore: { write: () => true, save: async () => true }, config: { discord: { presence: false } } });
  // Past the gap Discord asks for between two updates.
  const realNow = Date.now;
  let later = 0;
  Date.now = () => realNow() + later;
  ipc.registerAppIpc();
  discord.registerDiscordIpc();
  const publish = (sender, state) => handlers.get('discord:presence')({ sender }, { state });
  const option = async (presence) => {
    await handlers.get('config:set')({ sender: main }, { ...shared.config, discord: { presence } });
    await wait(0);
  };

  publish(main, 'Clearfell');
  await wait(0);
  assert.deepEqual([sent, handlers.get('discord:status')()], [[], { connected: false }], 'desligado nada sai');
  await option(true);
  assert.deepEqual([sent, handlers.get('discord:status')()], [['Clearfell'], { connected: true }], 'ligar mostra na hora');
  await option(false);
  assert.deepEqual([sent, closed], [['Clearfell', null], 1], 'desligar limpa e fecha na hora');
  later = 60_000;
  publish({}, 'Outra janela');
  await option(true);
  assert.equal(sent.at(-1), 'Clearfell', 'só a janela principal publica');
  discord.stopDiscord();
  Date.now = realNow;
}

// --- only Path of Exile 1 open --------------------------------------------------------------------

{
  // Open windows by title, all with the class both games use.
  let titles = [];
  const koffiPath = require.resolve('koffi');
  const win32Path = require.resolve('../main/src/app/win32.cjs');
  const user32 = {
    FindWindowW: (_cls, title) => (title ? titles.find((x) => x === title) : titles[0]) ?? null,
    GetWindowTextW: (title, buf) => (buf.set([...title].map((c) => c.charCodeAt(0))), title.length),
  };
  const lib = { func: (sig) => user32[/(\w+)\(/.exec(sig)[1]] ?? (() => 0) };
  const saved = [koffiPath, win32Path].map((p) => [p, require.cache[p]]);
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  require.cache[koffiPath] = { id: koffiPath, filename: koffiPath, loaded: true, exports: { load: () => lib, struct: () => ({}) } };
  delete require.cache[win32Path];
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
  try {
    const { poe2WindowExists } = require(win32Path);
    const seen = (...open) => ((titles = open), poe2WindowExists());
    assert.equal(seen(), false, 'nenhum jogo');
    assert.equal(seen('Path of Exile'), false, 'só o 1');
    assert.equal(seen('Path of Exile 2'), true, 'só o 2');
    assert.equal(seen('Path of Exile', 'Path of Exile 2'), true, 'os dois');
  } finally {
    Object.defineProperty(process, 'platform', platform);
    for (const [p, m] of saved) if (m) require.cache[p] = m;
    else delete require.cache[p];
  }
}

// --- from the log to the profile (the page's side) ------------------------------------------------

{
  class ConfigService {}
  class DataService {}
  class I18n {}
  class Injector {}
  let onLog;
  let profile;
  const bridge = {
    isElectron: true,
    log: { onEvent: (f) => (onLog = f), restart: async () => ({ file: 'x' }) },
    env: { onUpdate: () => undefined },
    discord: { status: async () => ({ connected: false }), onStatus: () => undefined, setPresence: (p) => (profile = p) },
  };
  globalThis.localStorage = { getItem: () => null, setItem: () => undefined };
  const config = { './config.service': { ConfigService }, '../background/config.service': { ConfigService } };
  installTsHarness({ virtual: { ...config, './bridge': { bridge }, '../background/bridge': { bridge }, './data.service': { DataService }, '../background/data.service': { DataService }, '../i18n/i18n': { I18n } } });
  globalThis.__harnessModules['@angular/core'].Injector = Injector;
  const { signal, flush } = useAngularSignals();
  const web = '../renderer/src/web/';
  const { LogWatcherService } = await import(web + 'background/log-watcher.service.ts');
  const { MapTrackerService } = await import(web + 'map-check/map-tracker.service.ts');
  const { DiscordPresenceService } = await import(web + 'background/discord-presence.service.ts');
  const cfg = signal({ log: { character: 'Fulana' }, discord: { presence: false } });
  const names = { g1_2: 'Clearfell', g1_town: 'Clearfell Encampment' };
  provide(Injector, {});
  provide(ConfigService, { config: cfg });
  provide(I18n, { t });
  provide(DataService, { loaded: () => true, heroes: () => classes, gameName: (en) => en, area: (id) => (names[id] ? { id } : undefined), areaName: (id) => names[id], actOf: () => 1 });
  globalThis.fetch = async () => ({ json: async () => ({ maps: [{ id: 'augury', name: 'Augury', boss: null }], notRuns: ['hideout'] }) });
  const log = new LogWatcherService();
  provide(LogWatcherService, log);
  provide(MapTrackerService, new MapTrackerService());
  await new Promise((r) => setImmediate(r));
  log.start();
  new DiscordPresenceService().init();
  const after = (...events) => {
    for (const ev of events) onLog({ time: null, initial: false, ...ev });
    flush();
    return profile;
  };
  const area = (areaId, areaLevel) => ({ type: 'area', areaId, areaLevel, seed: null });
  const level = { type: 'level', character: 'Fulana', className: 'Witch', level: 34 };

  assert.equal(after(area('g1_2', 2), level), null, 'desligado: nem o processo principal recebe');
  cfg.update((c) => ({ ...c, discord: { presence: true } }));
  assert.deepEqual([after().state, profile.details], ['Clearfell · discord.act|1', 'discord.level|34 Witch · Fulana'], 'ligar publica na hora');
  assert.equal(after({ type: 'away' }).state, 'Clearfell · discord.act|1 · discord.away');
  assert.equal(after({ type: 'back' }).state, 'Clearfell · discord.act|1');
  assert.equal(after({ type: 'away', initial: true }).state, 'Clearfell · discord.act|1', 'ausência antiga do log não conta');
  assert.equal(after({ type: 'away' }, area('mapaugury', 79)).state, 'Augury · discord.mapLevel|79', 'mudar de área encerra a ausência');
  assert.equal(after(area('abyss_depths_1', 79), { type: 'scene', name: 'Abyssal Depths' }).state, 'Augury · discord.mapLevel|79', 'área dentro do mapa: continua o mapa');
  assert.equal(after(area('sanctum_4_foyer', 75), { type: 'scene', name: 'Trial of the Sekhemas' }).state.split(' · ')[0], 'Trial of the Sekhemas', 'área fora da lista: o nome do jogo, nunca o id');
  assert.equal(after(area('mapnewpatchmap', 80), { type: 'scene', name: 'New Patch Map' }).state, 'New Patch Map · discord.mapLevel|80', 'mapa que o app ainda não conhece');
  assert.equal(after(area('hideoutfelled', 60)).state, 'discord.hideout', 'carregando, sem o nome da área anterior');
  assert.equal(after({ type: 'scene', name: 'Felled Hideout' }).state, 'Felled Hideout', 'o nome que o jogo escreve ao carregar');
  assert.equal(after({ type: 'scene', name: 'Outro nome' }).state, 'Felled Hideout', 'vale o primeiro');
  assert.equal(after(area('g1_town', 15)).state, 'Clearfell Encampment · discord.act|1');
  const login = after({ type: 'away' }, { type: 'login' });
  assert.deepEqual([login.state, login.details], ['discord.login', undefined], 'na seleção de personagem só isso');
  assert.equal(after(area('g1_2', 2)).state, 'Clearfell · discord.act|1', 'de volta ao jogo, sem a ausência de antes');
  log.env.set({ ...log.env(), gameMissing: true });
  assert.equal(after(), null, 'jogo fechado');
  log.env.set({ ...log.env(), gameMissing: false });
  cfg.update((c) => ({ ...c, discord: { presence: false } }));
  assert.equal(after(), null, 'desligar limpa na hora');
}

console.log('Discord Rich Presence: testes OK');
