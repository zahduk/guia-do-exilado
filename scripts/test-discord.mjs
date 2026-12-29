// Usage: npm run test:discord
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import { createRequire } from 'node:module';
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

// --- the application ID -------------------------------------------------------------------------

const { readAppId } = require('../main/src/discord/discord-app.cjs');
const ID = '123456789012345678';
assert.equal(readAppId({ GDE_DISCORD_APP_ID: ID }, {}), ID);
assert.equal(readAppId({}, { discordAppId: ID }), ID, 'instalador: o ID gravado na montagem');
assert.equal(readAppId({ GDE_DISCORD_APP_ID: 'abc' }, {}), '');
assert.equal(readAppId({}, {}), '', 'sem a variável, a opção fica indisponível');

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
  const rp = new RichPresence({ appId: '', connect: async () => connects++, enabled: () => true, gameOpen: () => true });
  rp.set({ state: 'Clearfell' });
  await wait(0);
  assert.deepEqual([connects, rp.status()], [0, { configured: false, connected: false }], 'sem Client ID nada conecta');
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

console.log('Discord Rich Presence: testes OK');
