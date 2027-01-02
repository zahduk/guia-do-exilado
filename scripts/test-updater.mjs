// Usage: node --no-warnings scripts/test-updater.mjs
// Update check (main/src/app/updater.cjs): version comparison through check(), with GitHub faked. Nothing is downloaded.
// A failed install: what the footer and the settings say.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, collector, installTsHarness, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, throwsNot, done } = collector('atualização');

const electron = { app: { getVersion: () => '0.8.3', isPackaged: false, getPath: () => os.tmpdir(), quit: () => undefined } };
const { Updater } = requireMain('app/updater.cjs', { electron, real: ['app/lang.cjs', 'app/pending-update.cjs', 'app/update-key.cjs'] });
const { signedText } = requireMain('app/pending-update.cjs', {});

let reply = null;
let fetched = [];
globalThis.fetch = async (url, opts) => {
  fetched.push(String(url));
  if (reply instanceof Error) throw reply;
  return { status: reply.status ?? 200, ok: (reply.status ?? 200) < 400, json: async () => reply.body };
};

async function check(current, tag, extra = {}) {
  process.env.GDE_FAKE_VERSION = current;
  reply = { body: { tag_name: tag, html_url: 'https://github.com/x/releases/tag/' + tag, body: 'notas', assets: [], ...extra } };
  const events = [];
  const up = new Updater((s) => events.push(s));
  const st = await up.check();
  return { st, events, up };
}
const newer = async (current, tag) => (await check(current, tag)).st.state === 'available';

// Plain versions.
for (const [current, tag, want] of [
  ['0.8.3', '0.8.10', true],
  ['0.8.10', '0.8.3', false],
  ['0.8.3', '0.8.3', false],
  ['0.8.3', '0.8.4', true],
  ['0.8.3', '0.9.0', true],
  ['0.8.3', '1.0.0', true],
  ['0.9.0', '0.8.99', false],
  ['1.0.0', '0.99.99', false],
  ['0.8.9', '0.8.10', true],
  ['0.10.0', '0.9.9', false],
  ['0.8.3', 'v0.8.4', true],
  ['0.8.3', 'V0.8.4', true],
  ['v0.8.4', '0.8.4', false],
  ['0.8.3', 'v0.8.3', false],
  ['0.8.3', '0.9', true],
  ['0.9.0', '0.9', false],
  ['1.0.0', '1', false],
  ['0.8.3', '01.00.00', true],
  ['0.8.3', '0.8.3.1', false],
]) {
  same(await newer(current, tag), want, `versão: atual ${current}, GitHub ${tag}`);
}

// Pre-releases (semver: 1.0.0-beta < 1.0.0).
for (const [current, tag, want] of [
  ['0.8.3', '0.9.0-beta.1', true],
  ['0.8.3', '0.8.3-beta', false],
  ['0.9.0', '0.9.0-rc.1', false],
  ['0.9.0-beta.1', '0.9.0-beta.1', false],
  // Regression: the pre-release tag used to be dropped, so a beta build was never offered its final release.
  ['0.9.0-beta.1', '0.9.0', true],
  ['0.9.0-rc.2', 'v0.9.0', true],
]) {
  same(await newer(current, tag), want, `pré-lançamento: atual ${current}, GitHub ${tag}`);
}

// Garbage tags are never offered as an update.
for (const tag of ['', null, undefined, 'latest', 'nightly', 'abc.def.ghi', 'v', '...', '-1.-2.-3', ' ', '0.0.0', 'release-2026', 'build-99', 'v0.8.3-hotfix-for-12', { major: 1 }]) {
  // Regression: "release-2026" / "build-99" used to become 0.2026.0 / 0.99.0 and were offered as newer.
  same(await newer('0.8.3', tag), false, `tag estranha ${JSON.stringify(tag)} não é atualização`);
}
{
  // A two-part current version (only possible with GDE_FAKE_VERSION) still compares by numbers.
  // Regression: a missing third part used to compare as undefined, so 0.9 never saw 0.9.1.
  same(await newer('0.9', '0.9.1'), true, 'versão atual com duas partes vê 0.9.1');
}

// What the status carries.
{
  const { st, events } = await check('0.8.3', 'v0.8.10', { body: 'x'.repeat(10000) });
  same([st.state, st.latest, st.current, st.kind], ['available', '0.8.10', '0.8.3', 'dev'], 'status: disponível sem o "v"');
  same(st.notes.length, 4000, 'status: notas cortadas em 4000');
  same(events[0].state, 'checking', 'status: avisa que está conferindo');
  ok(typeof st.checkedAt === 'number', 'status: hora da conferência');
  same(fetched.at(-1), 'https://api.github.com/repos/zahduk/guia-do-exilado/releases/latest', 'status: consulta só o repositório do app');
}
{
  const { st } = await check('0.8.3', '0.8.4', { body: null });
  same(st.notes, '', 'status: release sem notas');
}
{
  process.env.GDE_FAKE_VERSION = '0.8.3';
  const up = new Updater(() => undefined);
  reply = { status: 404, body: {} };
  same((await up.check()).state, 'none', 'GitHub sem release (404) = nada novo');
  reply = { status: 500, body: {} };
  const st = await up.check();
  same(st.state, 'error', 'GitHub com erro 500 = erro');
  ok(/500/.test(st.error), 'erro mostra o código');
  reply = new Error('offline');
  same((await up.check()).state, 'error', 'sem internet = erro, sem quebrar');
  reply = { status: 200, body: null };
  const nul = await throwsNot(() => up.check(), 'resposta vazia');
  same(nul?.state, 'error', 'resposta vazia do GitHub = erro');
  reply = { status: 200, body: { tag_name: '0.8.4' } };
  same((await up.check()).state, 'available', 'depois de um erro, confere de novo normalmente');
}
{
  // Regression: up to date and then offline, the footer offered the version already installed.
  process.env.GDE_FAKE_VERSION = '0.8.4';
  const up = new Updater(() => undefined);
  reply = { body: { tag_name: 'v0.8.4', html_url: 'x', assets: [] } };
  await up.check();
  reply = new Error('offline');
  const st = await up.check();
  same([st.state, st.latest], ['error', undefined], 'em dia e depois sem internet: não oferece a versão que já tem');
  process.env.GDE_FAKE_VERSION = '0.8.3';
  const old = new Updater(() => undefined);
  reply = { body: { tag_name: 'v0.8.4', html_url: 'x', assets: [] } };
  await old.check();
  reply = new Error('offline');
  same((await old.check()).latest, '0.8.4', 'com versão nova e depois sem internet: continua oferecendo');
}
{
  process.env.GDE_FAKE_VERSION = '0.8.3';
  reply = { body: { tag_name: 'v0.8.3', html_url: 'x', assets: [] } };
  const byItself = async (mode) => {
    fetched = [];
    await new Updater(() => undefined, undefined, { mode: () => mode }).tick();
    return fetched.length;
  };
  same([await byItself('off'), await byItself('check'), await byItself('auto')], [0, 1, 1], 'não procurar atualização: o app não vai ao GitHub sozinho');
}
{
  process.env.GDE_FAKE_VERSION = '0.8.3';
  const up = new Updater(() => undefined);
  up.busy = true;
  fetched = [];
  await up.check();
  same(fetched.length, 0, 'baixando: não confere de novo');
}

// Asset choice and download guard (no network: these fail before fetching).
{
  process.env.GDE_FAKE_VERSION = '0.8.3';
  const up = new Updater(() => undefined);
  up.release = { assets: [{ name: 'Guia-0.8.4-portatil.exe' }, { name: 'Guia-0.8.4-instalador.exe' }, { name: 'notes.txt' }] };
  up.kind = 'installed';
  same(up.pickAsset()?.name, 'Guia-0.8.4-instalador.exe', 'instalado pega o instalador');
  up.kind = 'portable';
  same(up.pickAsset()?.name, 'Guia-0.8.4-portatil.exe', 'portátil pega o portátil');
  up.release = { assets: null };
  same(up.pickAsset(), undefined, 'release sem arquivos');
  up.release = null;
  same(up.pickAsset(), undefined, 'sem release');

  const dest = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gde-up-')), 'x.exe');
  fetched = [];
  for (const url of ['https://evil.example/x.exe', 'https://github.com.evil.example/x.exe', 'http://evil.example/github.com/x.exe', 'file:///C:/Windows/notepad.exe']) {
    let refused = false;
    try {
      await up.download({ browser_download_url: url, name: 'x.exe', size: 1 }, dest);
    } catch {
      refused = true;
    }
    ok(refused, `download de fora do GitHub recusado: ${url}`);
  }
  same(fetched.length, 0, 'nenhum download de fora foi pedido');
  ok(!fs.existsSync(dest) && !fs.existsSync(dest + '.part'), 'nada gravado no disco');
  fs.rmSync(path.dirname(dest), { recursive: true, force: true });

  const devUp = new Updater(() => undefined);
  fetched = [];
  await devUp.install();
  same([devUp.status.state, fetched.length], ['error', 0], 'modo dev: instalar só avisa');

  // A cached release that is not newer never gets downloaded (install is reachable without a fresh "available").
  for (const tag of ['0.8.3', '0.8.0', 'nightly']) {
    const old = new Updater(() => undefined);
    old.kind = 'portable';
    old.portableFile = path.join(os.tmpdir(), 'gde-fake-portable.exe');
    old.release = { tag_name: tag, assets: [{ name: 'Guia-portatil.exe', browser_download_url: 'https://github.com/x/Guia-portatil.exe', size: 1, digest: 'sha256:00' }] };
    fetched = [];
    await old.install();
    same(fetched.length, 0, `release ${tag} não é mais nova: não baixa`);
    ok(old.status.state !== 'downloading' && old.status.state !== 'installing', `release ${tag}: não instala`);
  }
}

// A failed install tells why; the footer used to just offer the update again, and the settings blamed the check.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-up-'));
  const file = Buffer.from('não é um programa');
  const asset = { name: 'Guia-0.8.4-portatil.exe', browser_download_url: 'https://github.com/x/Guia-0.8.4-portatil.exe', size: file.length, digest: 'sha256:' + crypto.createHash('sha256').update(file).digest('hex') };
  const keys = crypto.generateKeyPairSync('ed25519');
  const publicKey = keys.publicKey.export({ type: 'spki', format: 'pem' });
  const sigOf = (a) => crypto.sign(null, Buffer.from(signedText('0.8.4', a.digest.slice(7))), keys.privateKey).toString('base64');
  const sigFile = { name: asset.name + '.sig', browser_download_url: asset.browser_download_url + '.sig' };
  const release = { tag_name: 'v0.8.4', html_url: 'https://github.com/x/releases/tag/v0.8.4', assets: [asset, sigFile] };
  const github = globalThis.fetch;
  const cut = () =>
    new ReadableStream({
      start: (c) => c.enqueue(file.subarray(0, 3)),
      pull: (c) => c.error(new TypeError('terminated')),
    });
  // `give`: the answer to the download. `latest`: what GitHub says about the last version.
  const install = async (give, latest = release, folder = dir) => {
    reply = { body: latest };
    process.env.GDE_FAKE_VERSION = '0.8.3';
    const up = new Updater(() => undefined, undefined, { publicKey });
    up.kind = 'portable';
    up.portableFile = path.join(folder, 'Guia.exe');
    await up.check();
    globalThis.fetch = signedBefore(give, latest.assets[0]);
    await up.install();
    globalThis.fetch = github;
    return up;
  };
  const signedBefore = (give, a) => async (url) => (String(url).endsWith('.sig') ? new Response(sigOf(a)) : give(url));
  const down = (body, status = 200) => async () => new Response(body, { status });
  const other = { ...release, assets: [{ ...asset, digest: 'sha256:00' }, sigFile] };
  const why = async (...args) => (await install(...args)).status.installError;
  same(await why(down(file.subarray(0, 5))), 'Download incompleto', 'instalar: faltou um pedaço do arquivo');
  same(await why(down(file), other), 'Arquivo corrompido (SHA-256 diferente)', 'instalar: arquivo trocado');
  same(await why(down('', 404)), 'Falha no download (404)', 'instalar: arquivo não está no GitHub');
  same(await why(down(cut())), 'O download foi interrompido.', 'instalar: a conexão caiu no meio');
  same(await why(async () => Promise.reject(new TypeError('fetch failed'))), 'O download foi interrompido.', 'instalar: sem internet');
  same(await why(down(file), release, path.join(dir, 'sem-pasta')), 'Não foi possível salvar o arquivo no computador.', 'instalar: não deu para gravar');
  same(await why(down(file), { ...release, assets: [] }), 'A release não tem o EXE esperado.', 'instalar: release sem o EXE');
  // Text instead of a program: the system refuses to start it, as Windows does with a blocked file.
  const blocked = await install(down(file));
  same(blocked.status.installError, 'O Windows não deixou abrir o instalador.', 'instalar: o Windows ou o antivírus barrou');

  // The part of a screen with the failure text shows up only when its own condition is true.
  const shows = (template, up) => {
    const [, condition] = /@if \(([^)]*)\) \{(?:(?!@if)[\s\S])*?'update\.failed'/.exec(fs.readFileSync(path.join(ROOT, 'renderer/src/web', template), 'utf8')) ?? [];
    return !!condition && !!new Function('up', `return ${condition};`)(up);
  };
  const screens = (up) => ['shell/shell.component.html', 'settings/settings-version.component.html'].map((t) => shows(t, up.status));
  same([blocked.status.state, blocked.status.latest, screens(blocked)], ['error', '0.8.4', [true, true]], 'instalar falhou: o rodapé e as Configurações dizem o motivo, e a versão nova continua oferecida');
  reply = new Error('offline');
  await blocked.check();
  same([blocked.status.state, screens(blocked)], ['error', [false, false]], 'depois só a verificação falhou: não diz que a instalação falhou');
  globalThis.fetch = signedBefore(down(file.subarray(0, 5)), asset);
  await blocked.install();
  same(screens(blocked), [true, true], 'instalar de novo e falhar: diz outra vez');
  globalThis.fetch = github;
  reply = { body: release };
  await blocked.check();
  same([blocked.status.state, screens(blocked)], ['available', [false, false]], 'verificar de novo limpa o aviso');
  fs.rmSync(dir, { recursive: true, force: true });
}

// Regression: after updating by itself nothing on the screen led to what changed.
{
  const opened = [];
  let status = { state: 'idle', current: '0.14.0', kind: 'installed' };
  const bridge = { update: { onStatus: () => undefined, get: async () => status }, files: { openExternal: async (url) => void opened.push(url) } };
  const saved = new Map();
  globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, String(v)) };
  installTsHarness({ virtual: { './bridge': { bridge } }, only: { './bridge': ['background/update.service.ts', 'background/channel.service.ts'] } });
  const { UpdateService } = await import('../renderer/src/web/background/update.service.ts');
  const open = async (current, kind = 'installed') => {
    status = { state: 'idle', current, kind };
    const svc = new UpdateService();
    svc.start();
    await new Promise((resolve) => setImmediate(resolve));
    return svc;
  };
  same((await open('0.14.0')).justUpdated(), '', 'primeira vez que abre: nada a avisar');
  same((await open('0.14.0')).justUpdated(), '', 'mesma versão: nada a avisar');
  same((await open('0.15.0', 'dev')).justUpdated(), '', 'versão de desenvolvimento: nada a avisar');
  same((await open('0.15.0')).justUpdated(), '0.15.0', 'versão nova: avisa');
  const svc = await open('0.15.0');
  same(svc.justUpdated(), '0.15.0', 'continua avisando até o jogador ver');
  svc.openNotes('0.15.0');
  same([opened, svc.justUpdated()], [['https://github.com/zahduk/guia-do-exilado/releases/tag/v0.15.0'], ''], 'Novidades abre a página da versão e tira o aviso');
  same((await open('0.15.0')).justUpdated(), '', 'depois de visto, não volta');
  delete globalThis.localStorage;
}

// The installer of each update stayed in the temporary folder for good.
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-up-'));
  const temp = path.join(root, 'Temp');
  const elsewhere = path.join(root, 'fora');
  electron.app.getPath = () => temp;
  const write = (file) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'x');
  };
  const old = ['Guia-do-Exilado-0.8.2-instalador.exe', 'Guia.do.Exilado-0.8.3-beta.1-instalador.exe', 'Guia do Exilado-0.8.3-instalador.exe', 'Guia-do-Exilado-0.8.1-instalador.exe.part'];
  const keep = [
    'Guia-do-Exilado-0.8.4-instalador.exe',
    'Guia-do-Exilado-0.8.2-portatil.exe',
    'Guia-do-Exilado-instalador.exe',
    'cópia de Guia-do-Exilado-0.8.2-instalador.exe',
    'Outro-App-0.8.2-instalador.exe',
    'Guia-do-Exilado-0.8.2-instalador.exe.txt',
  ];
  for (const name of [...old, ...keep]) write(path.join(temp, name));
  write(path.join(temp, 'Guia-do-Exilado-0.7.0-instalador.exe', 'pasta.txt'));
  write(path.join(temp, 'pasta', old[0]));
  write(path.join(elsewhere, 'arquivo.txt'));
  fs.symlinkSync(elsewhere, path.join(temp, 'Guia-do-Exilado-0.6.0-instalador.exe'), 'junction');
  const all = fs.readdirSync(temp).sort();
  const clean = async (kind) => {
    process.env.GDE_FAKE_VERSION = '0.8.3';
    const up = new Updater(() => undefined);
    up.kind = kind;
    await throwsNot(() => up.cleanTemp(), `limpeza (${kind})`);
    return fs.existsSync(temp) && fs.readdirSync(temp).sort();
  };
  same([await clean('dev'), await clean('portable')], [all, all], 'limpeza: só a versão instalada apaga instaladores');
  same(await clean('installed'), all.filter((name) => !old.includes(name)), 'limpeza: saem só os instaladores do Guia até a versão atual, soltos na pasta temporária');
  ok(fs.existsSync(path.join(temp, 'pasta', old[0])) && fs.existsSync(path.join(elsewhere, 'arquivo.txt')), 'limpeza: não entra em pastas nem em atalhos de pasta');
  fs.rmSync(temp, { recursive: true, force: true });
  same(await clean('installed'), false, 'limpeza sem a pasta temporária: não faz nada');
  fs.rmSync(root, { recursive: true, force: true });
}

// The portable launcher unpacks the app into a new temporary folder each time; ended by force, it left the whole copy there.
{
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'gde-up-')));
  const temp = path.join(root, 'Temp');
  const elsewhere = path.join(root, 'fora');
  electron.app.getPath = () => temp;
  const node = process.execPath;
  const exe = path.basename(node);
  const DAY_S = 24 * 60 * 60;
  // `days`: how long ago the launcher made the folder.
  const unpack = (dir, days, program = exe) => {
    fs.mkdirSync(path.join(dir, 'app', 'resources'), { recursive: true });
    for (const file of [program, 'resources/app.asar']) fs.writeFileSync(path.join(dir, 'app', file), 'x');
    const made = Date.now() / 1000 - days * DAY_S;
    fs.utimesSync(dir, made, made);
    return dir;
  };
  const own = unpack(path.join(temp, 'nsa1B2C.tmp'), 3);
  const busy = unpack(path.join(temp, 'nsb1B2C.tmp'), 3);
  fs.copyFileSync(node, path.join(busy, 'app', exe));
  const linked = unpack(path.join(elsewhere, 'nsc1B2C.tmp'), 3);
  fs.symlinkSync(linked, path.join(temp, 'nsc1B2C.tmp'), 'junction');
  fs.lutimesSync(path.join(temp, 'nsc1B2C.tmp'), 0, 0);
  unpack(path.join(temp, 'nsd1B2C.tmp'), 0);
  unpack(path.join(temp, 'nse1B2C.tmp'), 3, 'outro.exe');
  unpack(path.join(temp, 'Jogos'), 3);
  unpack(path.join(temp, 'nsg1B2C.tmp', 'pasta'), 3);
  const all = fs.readdirSync(temp).sort();
  const dead = ['nsz9.tmp', 'nsyFFFF.tmp'];
  for (const name of dead) unpack(path.join(temp, name), 3);
  fs.symlinkSync(elsewhere, path.join(temp, dead[0], 'app', 'atalho'), 'junction');

  const running = spawn(path.join(busy, 'app', exe), ['-e', 'setTimeout(() => {}, 60000); console.log(1)'], { stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((r) => running.stdout.once('data', r));
  const clean = async (kind, from) => {
    process.execPath = from;
    const up = new Updater(() => undefined);
    up.kind = kind;
    await throwsNot(() => up.cleanTemp(), `limpeza da portátil (${kind})`);
    process.execPath = node;
    return fs.readdirSync(temp).sort();
  };
  const mine = path.join(own, 'app', exe);
  const before = [...all, ...dead].sort();
  same([await clean('installed', mine), await clean('portable', node), await clean('portable', path.join(temp, 'Jogos', 'app', exe))], [before, before, before], 'limpeza da portátil: só quando o app está aberto pela pasta do lançador');
  same(await clean('portable', mine), all, 'limpeza da portátil: saem só as cópias antigas e paradas do Guia');
  same([own, busy, linked].map((dir) => fs.existsSync(path.join(dir, 'app', 'resources', 'app.asar'))), [true, true, true], 'limpeza da portátil: a cópia em uso, outra ainda aberta e o que está atrás de um atalho ficam inteiros');
  running.kill();
  await new Promise((r) => running.once('exit', r));
  // Windows may hold the program's file for a moment after it ends, and the app tries again on its next start.
  let left = await clean('portable', mine);
  for (let tries = 0; tries < 50 && left.includes(path.basename(busy)); tries++) {
    await new Promise((r) => setTimeout(r, 100));
    left = await clean('portable', mine);
  }
  same(left, all.filter((name) => name !== path.basename(busy)), 'limpeza da portátil: a outra sai depois de fechada');
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}

done();
