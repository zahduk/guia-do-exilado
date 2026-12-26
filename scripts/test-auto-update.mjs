// Usage: node --no-warnings scripts/test-auto-update.mjs
// Automatic update: download ahead, signature, install on quit or on the next start. GitHub and the installer are faked.
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('atualização automática');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-auto-'));
const updates = path.join(userData, 'updates');

const spawned = [];
let spawnWorks = true;
const cp = createRequire(import.meta.url)('node:child_process');
const realSpawn = cp.spawn;
cp.spawn = (file, args) => {
  spawned.push([path.basename(file), ...args]);
  const child = new EventEmitter();
  child.pid = spawnWorks ? 123 : undefined;
  child.unref = () => undefined;
  setImmediate(() => child.emit(spawnWorks ? 'spawn' : 'error', new Error('blocked')));
  return child;
};

let quits = 0;
const electron = { app: { getVersion: () => '0.14.0', isPackaged: true, getPath: (k) => (k === 'userData' ? userData : os.tmpdir()), quit: () => void quits++ } };
const real = ['app/lang.cjs', 'app/pending-update.cjs', 'app/update-key.cjs', 'app/update-mode.cjs'];
const { Updater, INSTALL_GUID } = requireMain('app/updater.cjs', { electron, real });
const { signedText } = requireMain('app/pending-update.cjs', { real });
const { updateMode } = requireMain('app/update-mode.cjs', { real });

const pair = () => {
  const k = crypto.generateKeyPairSync('ed25519');
  return { publicKey: k.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: k.privateKey };
};
const mine = pair();
const thief = pair();
const file = Buffer.from('instalador de mentira');
const sha = crypto.createHash('sha256').update(file).digest('hex');
const sign = (version, key = mine, hash = sha) => crypto.sign(null, Buffer.from(signedText(version, hash)), key.privateKey).toString('base64');

let web = {};
let asked = [];
globalThis.fetch = async (url) => {
  asked.push(String(url));
  if (web.offline) throw new TypeError('fetch failed');
  if (String(url).startsWith('https://api.github.com/')) return { status: web.release ? 200 : 404, ok: !!web.release, json: async () => web.release };
  if (String(url).endsWith('.sig')) return new Response(web.sig);
  return new Response(web.file ?? file);
};
const release = (version, extra = {}) => {
  const name = `Guia-do-Exilado-${version}-instalador.exe`;
  const url = `https://github.com/x/${name}`;
  return { tag_name: 'v' + version, html_url: 'https://github.com/x', assets: [{ name, browser_download_url: url, size: file.length, digest: 'sha256:' + sha, ...extra }, { name: name + '.sig', browser_download_url: url + '.sig', size: 88 }] };
};
const publish = (version, sig = sign(version)) => (web = { release: release(version), sig });

function start({ current = '0.14.0', mode = 'auto', kind = 'installed', key = mine.publicKey, perUser = true, now } = {}) {
  process.env.GDE_FAKE_VERSION = current;
  const events = [];
  const set = { mode };
  const up = new Updater((s) => events.push(s.state), () => undefined, { mode: () => set.mode, publicKey: key, perUser: () => perUser, now });
  up.kind = kind;
  asked = [];
  spawned.length = 0;
  return { up, events, set };
}
const reset = () => {
  spawnWorks = true;
  fs.rmSync(updates, { recursive: true, force: true });
};
const installers = () => (fs.existsSync(updates) ? fs.readdirSync(updates).filter((f) => f.endsWith('.exe')) : []);

// Who had the old switch on now updates by itself; who had it off stays without looking.
same([updateMode(undefined), updateMode({}), updateMode({ updates: { autoCheck: true } }), updateMode({ updates: { autoCheck: false } })], ['auto', 'auto', 'auto', 'off'], 'opção antiga: ligada vira automático, desligada continua sem procurar');
same(['auto', 'check', 'off', 'x'].map((mode) => updateMode({ updates: { mode, autoCheck: false } })), ['auto', 'check', 'off', 'off'], 'opção nova vale mais que a antiga');

{
  reset();
  publish('0.15.0');
  const { up, events } = start();
  await up.tick();
  same([up.status.state, up.status.latest, installers()], ['ready', '0.15.0', ['Guia-do-Exilado-0.15.0-instalador.exe']], 'automático: baixa e deixa pronta');
  ok(events.includes('downloading'), 'automático: mostra que está baixando');
  same([spawned.length, quits], [0, 0], 'automático: não instala nem fecha com o app aberto');
  await up.tick();
  same([up.status.state, asked.filter((u) => u.endsWith('.exe')).length], ['ready', 1], 'procurar de novo não baixa outra vez');
  web.offline = true;
  await up.tick();
  same(up.status.state, 'ready', 'sem internet depois: continua pronta');
  up.installOnQuit();
  same(spawned, [['Guia-do-Exilado-0.15.0-instalador.exe', '/S', '--updated']], 'ao sair: instala em silêncio e não reabre');
  up.installOnQuit();
  same(spawned.length, 1, 'ao sair: uma vez só');

  const after = start({ current: '0.15.0' });
  same([after.up.installOnStart(), installers()], ['', []], 'depois de instalar: apaga o instalador');
}
{
  reset();
  publish('0.15.0');
  await start().up.tick();
  const { up } = start();
  same([up.installOnStart(), spawned], ['started', [['Guia-do-Exilado-0.15.0-instalador.exe', '/S', '--updated', '--force-run']]], 'PC desligado antes: instala ao abrir e reabre');
  const again = start();
  same([again.up.installOnStart(), spawned.length, installers()], ['', 0, []], 'não deu certo: o app abre normal e não tenta de novo');
  await again.up.tick();
  same([again.up.status.state, installers()], ['available', []], 'não deu certo: volta para o botão, sem baixar de novo sozinho');
  publish('0.15.1');
  await again.up.tick();
  same([again.up.status.state, again.up.status.latest], ['ready', '0.15.1'], 'a versão seguinte volta a ser automática');
}
{
  reset();
  publish('0.15.0');
  await start().up.tick();
  spawnWorks = false;
  same(start().up.installOnStart(), '', 'Windows barrou o instalador: o app abre normal');
}
// The app opened again while the installer still works: it leaves, or it would hold the files being replaced.
{
  reset();
  publish('0.15.0');
  const first = start();
  await first.up.tick();
  first.up.installOnQuit();
  const open = fs.openSync;
  fs.openSync = (f, flags, ...rest) => {
    if (String(f).endsWith('.exe') && flags === 'r+') throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    return open(f, flags, ...rest);
  };
  const again = start();
  same([again.up.installOnStart(), spawned.length, installers().length], ['running', 0, 1], 'instalador ainda trabalhando: o app sai e não mexe em nada');
  const late = start({ now: () => Date.now() + 10 * 60 * 1000 });
  same(late.up.installOnStart(), '', 'instalador preso há minutos: o app abre normal');
  fs.openSync = open;
}
{
  reset();
  publish('0.15.0');
  const { up } = start();
  await up.tick();
  fs.rmSync(path.join(updates, installers()[0]));
  await up.check();
  same(up.status.state, 'available', 'antivírus apagou o instalador: não promete instalar');
  await up.tick();
  same([up.status.state, installers().length], ['ready', 1], 'antivírus apagou o instalador: baixa de novo na próxima vez');
}
for (const [name, opts, state, downloads] of [
  ['só procurar', { mode: 'check' }, 'available', 0],
  ['não procurar', { mode: 'off' }, 'idle', 0],
  ['portátil', { kind: 'portable' }, 'available', 0],
  ['instalado para todos os usuários', { perUser: false }, 'available', 0],
  ['app sem a chave', { key: '' }, 'available', 0],
]) {
  reset();
  publish('0.15.0');
  const { up } = start(opts);
  await up.tick();
  up.installOnQuit();
  same([up.status.state, asked.filter((u) => u.endsWith('.exe')).length, spawned.length], [state, downloads, 0], `${name}: nada é baixado nem instalado sozinho`);
}
for (const [name, sig] of [
  ['de outra chave', sign('0.15.0', thief)],
  ['de outra versão', sign('0.13.0')],
  ['de outro arquivo', sign('0.15.0', mine, 'ab'.repeat(32))],
  ['que não é assinatura', '<html>'],
]) {
  reset();
  publish('0.15.0', sig);
  const { up } = start();
  await up.tick();
  same([up.status.state, asked.filter((u) => u.endsWith('.exe')).length], ['available', 0], `assinatura ${name}: não baixa sozinho`);
}
{
  reset();
  publish('0.15.0');
  web.release.assets.pop();
  const { up } = start();
  await up.tick();
  same(up.status.state, 'available', 'versão sem assinatura: só o botão');
}
{
  reset();
  publish('0.15.0');
  web.file = Buffer.from('instalador trocado!!!');
  const { up } = start();
  await up.tick();
  same([up.status.state, up.status.installError, installers()], ['available', undefined, []], 'arquivo diferente do assinado: descarta sem aviso e deixa o botão');
}
{
  reset();
  publish('0.15.0');
  const { up } = start();
  await up.tick();
  fs.writeFileSync(path.join(updates, installers()[0]), 'trocado no disco');
  up.installOnQuit();
  same(spawned.length, 0, 'arquivo trocado no disco depois de baixado: não instala');
}
{
  reset();
  publish('0.15.0');
  const { up } = start();
  await up.tick();
  const note = path.join(updates, 'pending.json');
  fs.writeFileSync(note, JSON.stringify({ ...JSON.parse(fs.readFileSync(note, 'utf8')), file: '..\\..\\fora.exe' }));
  up.installOnQuit();
  same(spawned.length, 0, 'anotação apontando para fora da pasta: não instala');
  fs.mkdirSync(updates, { recursive: true });
  fs.writeFileSync(note, '{quebrado');
  same(start().up.installOnStart(), '', 'anotação quebrada: o app abre normal');
}
{
  reset();
  publish('0.15.0');
  const { up } = start();
  await up.tick();
  publish('0.14.0');
  await up.tick();
  up.installOnQuit();
  same([up.status.state, installers(), spawned.length], ['none', [], 0], 'versão tirada do ar: quem já baixou não instala');
}
{
  reset();
  publish('0.15.0');
  const { up, set } = start();
  await up.tick();
  set.mode = 'check';
  await up.modeChanged();
  same(up.status.state, 'available', 'mudou para só procurar: volta o botão');
  up.installOnQuit();
  same(spawned.length, 0, 'mudou para só procurar: não instala ao sair');
  set.mode = 'auto';
  await up.modeChanged();
  same([up.status.state, asked.filter((u) => u.endsWith('.exe')).length], ['ready', 1], 'voltou para automático: usa o que já baixou');
}
{
  reset();
  publish('0.15.0');
  const { up } = start();
  await up.tick();
  await up.install();
  same([spawned, up.status.state, asked.filter((u) => u.endsWith('.exe')).length], [[['Guia-do-Exilado-0.15.0-instalador.exe', '/S', '--force-run']], 'installing', 1], 'instalar agora: usa o que já baixou e reabre');
  up.installOnQuit();
  same(spawned.length, 1, 'instalar agora: não abre o instalador duas vezes ao fechar');
}

cp.spawn = realSpawn;

// The signing script, in a copy of the project with its own key.
{
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-key-'));
  const app = path.join(copy, 'main/src/app');
  fs.mkdirSync(app, { recursive: true });
  fs.mkdirSync(path.join(copy, 'scripts'));
  fs.copyFileSync(path.join(ROOT, 'scripts/update-key.mjs'), path.join(copy, 'scripts/update-key.mjs'));
  fs.copyFileSync(path.join(ROOT, 'main/src/app/pending-update.cjs'), path.join(app, 'pending-update.cjs'));
  const publicFile = path.join(app, 'update-key.cjs');
  const noKey = fs.readFileSync(path.join(ROOT, 'main/src/app/update-key.cjs'), 'utf8').replace(/`[^`]*`/, '``');
  fs.writeFileSync(publicFile, noKey);
  const setup = path.join(copy, 'x.exe');
  fs.writeFileSync(setup, file);
  const env = { ...process.env, GDE_UPDATE_KEY: path.join(copy, 'privada', 'update-key.pem') };
  const run = (...args) => cp.spawnSync(process.execPath, [path.join(copy, 'scripts/update-key.mjs'), ...args], { encoding: 'utf8', env });
  ok(run('sign', setup, '0.15.0').status !== 0, 'assinar sem chave: erro');
  same(run('new').status, 0, 'cria a chave');
  ok(run('new').status !== 0, 'não cria outra por cima');
  const signed = run('sign', setup, '0.15.0');
  same(signed.status, 0, 'assina o instalador');
  reset();
  publish('0.15.0', signed.stdout);
  const { up } = start({ key: createRequire(import.meta.url)(publicFile).PUBLIC_KEY });
  await up.tick();
  same(up.status.state, 'ready', 'o app aceita o que o script assinou');
  fs.writeFileSync(publicFile, noKey.replace('``', () => '`' + mine.publicKey + '`'));
  ok(run('sign', setup, '0.15.0').status !== 0, 'chave do PC diferente da do app: não assina');
  fs.rmSync(copy, { recursive: true, force: true });
}
fs.rmSync(userData, { recursive: true, force: true });

// Same formula as electron-builder: a new appId would leave everybody without the automatic update.
{
  const { UUID } = createRequire(import.meta.url)('builder-util-runtime');
  const { appId } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).build;
  same(INSTALL_GUID, UUID.v5(appId, UUID.parse('50e065bc-3134-11e6-9bab-38c9862bdaf3')), 'código da instalação no registro');
}
done();
