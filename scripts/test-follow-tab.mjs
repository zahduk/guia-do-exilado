// Usage: npm run test:follow-tab
// The Build tab of the guide from the page's side: following a build by code or link, the copy edited in PoB2, the check when the
// app starts, the update button, and saved files that are damaged, busy or gone. Real files in a temporary folder; the sites are faked.
import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { mock } from 'node:test';
import zlib from 'node:zlib';
import { makePob } from './fixtures/fake-pob2.mjs';
import { collector } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('aba Build do guia');
const require = createRequire(import.meta.url);
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-build-'));
process.on('exit', () => fs.rmSync(userData, { recursive: true, force: true, maxRetries: 5 }));
const shared = require('../main/src/app/shared.cjs');
const { setLang } = require('../main/src/app/lang.cjs');

// ---------- The app, the sites and PoB2 around it ----------
const handlers = {};
const listeners = {};
const load = Module._load;
const electron = { app: { getPath: () => userData }, ipcMain: { handle: (channel, fn) => (handlers[channel] = fn), on: (channel, fn) => (listeners[channel] = fn) } };
Module._load = (name, ...rest) => (name === 'electron' ? electron : load(name, ...rest));
const stub = (file, exports) => {
  const id = require.resolve(`../main/src/${file}`);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};
const heard = [];
stub('windowing/overlays.cjs', { send: (win, channel, data) => win === shared.mainWin && heard.push([channel, data]), broadcastConfig: () => heard.push(['config']) });
stub('app/win32.cjs', {});
// What each link gives: a code, an HTTP status, or a promise that the test settles. Cloudflare sites go through a window of the app.
const sites = {};
let requests = 0;
const answer = async (url) => {
  requests++;
  const got = await sites[url];
  if (got instanceof Error) throw got;
  return typeof got === 'number' ? { status: got, body: '' } : { status: 200, body: got };
};
stub('follow/page-window.cjs', {
  pageFetch: (_site, url) => answer(url),
  pageCopy: (_site, url) => answer(url).then(({ body }) => ({ text: body, seen: null })),
});
globalThis.fetch = async (url) => answer(url).then(({ status, body }) => new Response(body, { status }));
mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 0, 1) });
const watched = new Map();
mock.method(fs, 'watchFile', (file, _opts, fn) => watched.set(file, fn));
mock.method(fs, 'unwatchFile', (file) => watched.delete(file));

const frame = {};
shared.mainWin = { isDestroyed: () => false, webContents: { mainFrame: frame } };
const ask = (channel, ...args) => handlers[channel]({ sender: shared.mainWin.webContents, senderFrame: frame }, ...args);
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};
let saved = {};
shared.configStore = { write: (config) => (saved = structuredClone(config)) };
const ipcFile = require.resolve('../main/src/follow/follow-ipc.cjs');
const startApp = () => {
  delete require.cache[ipcFile];
  shared.config = structuredClone(saved);
  heard.length = 0;
  const app = require(ipcFile);
  app.registerFollowIpc();
  return app;
};
const changes = () => heard.splice(0).filter(([channel]) => channel === 'follow:changed').map(([, build]) => build);

const pob = (titles, node = 100) => {
  const specs = titles.map((title, i) => `<Spec title="${title}" nodes="${node + i}" treeVersion="0_5" classId="2"/>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<PathOfBuilding2><Build className="Ranger" ascendClassName="Deadeye" level="90"/><Skills/><Tree activeSpec="1">${specs}</Tree></PathOfBuilding2>`;
};
const code = (xml) => zlib.deflateSync(xml).toString('base64').replaceAll('+', '-').replaceAll('/', '_');
const STAGES = ['Campanha', 'Ramo de gelo', 'Mapas'];
const RAW = 'https://pobb.in/abcDEF123/raw';
const LINK = 'https://pobb.in/abcDEF123';
const pobDir = path.join(userData, 'pob-builds');
const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);
const marks = (build) => build.stages.map((s) => [s.title, s.userLevel, s.skipped]);
// The player saves the build in PoB2: Windows tells the app.
let clock = Date.now();
const saveInPob = (file, xml) => {
  fs.writeFileSync(file, xml);
  clock += 5000;
  fs.utimesSync(file, new Date(clock), new Date(clock));
  watched.get(file)?.();
};
let app = startApp();
mock.timers.tick(8_000);

// ---------- Following a build ----------
{
  const errors = [];
  for (const input of ['', 'https://example.com/build', 'x'.repeat(80), '<PathOfBuilding><Build/></PathOfBuilding>']) errors.push((await ask('follow:import', input)).code);
  same([errors, saved, files(pobDir), changes()], [['empty', 'unsupported', 'invalid', 'invalid'], {}, [], []], 'texto que não é build: diz o motivo e nada muda');
  setLang('en');
  same((await ask('follow:import', ' ')).error, 'Paste a PoB code or a build link.', 'app em inglês: o motivo em inglês');
  setLang('pt-BR');
  const { ok: done1, data } = await ask('follow:import', code(pob(STAGES)));
  same([done1, data.ascendancy, marks(data)], [true, 'Deadeye', STAGES.map((t) => [t, null, false])], 'código do PoB colado: as etapas da build');
  same([changes().map((b) => b.id), saved.follow.activeId], [[data.id], data.id], 'código do PoB colado: passa a ser a build seguida, na tela e nas configurações');
  same([data.pob.profileId, fs.readFileSync(data.pob.xmlPath, 'utf8')], [data.id, pob(STAGES)], 'código do PoB colado: o arquivo que o Upgrader abre é o mesmo PoB');

  const strangers = [{ sender: {}, senderFrame: frame }, { sender: shared.mainWin.webContents, senderFrame: {} }];
  const calls = [['follow:import', code(pob(['X']))], ['follow:refresh'], ['follow:stage-level', '1', 5], ['follow:stage-skip', '1', true], ['follow:from-profile', 'x'], ['follow:site-builds'], ['follow:site-build', 'x'], ['follow:remove-site-build', 'x'], ['follow:stop']];
  const refused = [];
  for (const from of strangers) for (const [channel, ...args] of calls) refused.push((await handlers[channel](from, ...args))?.ok ?? null);
  same([[...new Set(refused)], marks((await ask('follow:active')).data)], [[false, null], marks(data)], 'só a janela principal troca, muda ou para a build');
  ask('follow:stop');
  same([changes(), saved.follow.activeId, (await ask('follow:active')).data, watched.size], [[null], '', null, 0], 'parar: nenhuma build seguida, e o arquivo dela não é mais vigiado');
}

// ---------- The same link again, and the copy the player edited in PoB2 ----------
{
  sites[RAW] = code(pob(STAGES));
  const first = (await ask('follow:import', LINK)).data;
  await ask('follow:stage-level', '3', 65);
  const skipped = (await ask('follow:stage-skip', '2', true)).data;
  same(marks(skipped), [['Campanha', null, false], ['Ramo de gelo', null, true], ['Mapas', 65, false]], 'etapa pulada e nível de começo escolhidos pelo jogador');
  const wrong = [];
  for (const [id, level] of [['1', 0], ['1', 101], ['1', 7.5], ['1', 'x'], ['9', 5]]) wrong.push((await ask('follow:stage-level', id, level)).code);
  same([wrong, (await ask('follow:stage-skip', '9', true)).code, marks((await ask('follow:active')).data)], [['invalid', 'invalid', 'invalid', 'invalid', 'not-found'], 'not-found', marks(skipped)], 'nível impossível ou etapa que não existe: recusados, os escolhidos ficam');

  const file = first.pob.xmlPath;
  changes();
  saveInPob(file, pob(['Comece aqui', ...STAGES]));
  same(changes().map(marks), [[['Comece aqui', null, false], ...marks(skipped)]], 'salvou no PoB2: a tela recebe as etapas novas com a pulada e o nível no lugar certo');
  saveInPob(file, '<PathOfBuil');
  same([changes(), (await ask('follow:active')).data.stages.length], [[], 4], 'PoB2 ainda gravando: a build fica como estava');
  const mine = [1, 2, 3, 4].map((n) => pob(STAGES, n * 1000));
  for (const xml of mine) {
    saveInPob(file, xml);
    mock.timers.tick(10);
    const again = (await ask('follow:import', LINK)).data;
    if (again.id !== first.id) ok(false, 'mesmo link de novo: atualiza a mesma build');
  }
  const old = files(pobDir).filter((f) => f.startsWith(`follow-${first.id}.old-`)).sort();
  same(old.map((f) => fs.readFileSync(path.join(pobDir, f), 'utf8')), mine.slice(1), 'mesmo link de novo: o que o jogador fez no PoB2 fica guardado ao lado, as 3 últimas');
  same([fs.readFileSync(file, 'utf8'), marks((await ask('follow:active')).data)], [pob(STAGES), marks(skipped)], 'mesmo link de novo: a build do site com as marcas do jogador');
  await ask('follow:import', LINK);
  same(files(pobDir).filter((f) => f.includes('.old-')).sort(), old, 'mesmo link sem mexer no PoB2: nada a guardar');

  // The PC clock went back one day.
  saveInPob(file, pob(STAGES, 9000));
  const day = mock.method(Date, 'now', () => Number.parseInt(old[0].split('.old-')[1], 10) - 86_400_000);
  await ask('follow:import', LINK);
  day.mock.restore();
  const newest = files(pobDir).filter((f) => f.includes('.old-')).sort().at(-1);
  same(fs.readFileSync(path.join(pobDir, newest), 'utf8'), pob(STAGES, 9000), 'relógio do computador atrasado: a última versão do jogador é a que fica');
}

// ---------- Imports that fail, cross or are cancelled ----------
{
  const before = (await ask('follow:active')).data;
  const codes = [];
  for (const res of [404, 403, 500, new Error('offline'), 'x'.repeat(80)]) {
    sites[RAW] = res;
    codes.push((await ask('follow:import', LINK)).code);
  }
  same([codes, (await ask('follow:active')).data], [['not-found', 'blocked', 'network', 'network', 'invalid'], before], 'site fora do ar ou sem a build: o motivo certo e a build de antes continua');
  let arrive;
  const OTHER = 'https://pobb.in/outra1';
  sites[`${OTHER}/raw`] = new Promise((r) => (arrive = r));
  const slow = ask('follow:import', OTHER);
  const second = await ask('follow:import', LINK);
  same([second.ok, second.error], [false, 'Já tem uma build sendo importada. Espere ela terminar.'], 'duas importações ao mesmo tempo: a segunda espera');
  const kept = files(pobDir);
  ask('follow:stop');
  arrive(code(pob(['Outra'])));
  same([(await slow).code, saved.follow.activeId, files(pobDir)], ['cancelled', '', kept], 'parou no meio da importação: a build não volta e nenhum arquivo sobra');
  sites[RAW] = code(pob(STAGES));
  // A power cut soon after: the check on start finds "no change" and would leave an empty PoB file to the Upgrader for good.
  const { fsyncSync } = fs;
  const onDisk = [];
  fs.fsyncSync = (fd) => (onDisk.push(fs.fstatSync(fd).ino), fsyncSync(fd));
  const { ok: again, data } = await ask('follow:import', LINK);
  fs.fsyncSync = fsyncSync;
  ok(again, 'depois de falhar ou cancelar: importar de novo funciona');
  same(onDisk, [data.pob.xmlPath, path.join(userData, 'follow', `${data.id}.json`)].map((f) => fs.statSync(f).ino), 'queda de energia: o arquivo do PoB vai para o disco antes da build que aponta para ele');
}

// ---------- Check when the app starts ----------
{
  const open = async (site) => {
    sites[RAW] = site;
    app = startApp();
    requests = 0;
    mock.timers.tick(7_000);
    await settle();
    const early = requests;
    mock.timers.tick(1_000);
    await settle();
    return [early, requests, changes().map((b) => b && b.stages.map((s) => s.title))];
  };
  const before = (await ask('follow:active')).data;
  same(await open(code(pob(STAGES))), [0, 1, []], 'app aberto: confere a build no site uma vez, depois de assentar, e sem mudança não avisa nada');
  same(await open(new Error('offline')), [0, 1, []], 'app aberto sem internet: a build salva continua, sem erro na tela');
  const now = ['Campanha', 'Ramo de fogo', 'Mapas'];

  // Antivirus holding the PoB file while the app writes it.
  const rename = fs.renameSync;
  const file = before.pob.xmlPath;
  const lock = (times = Infinity) =>
    mock.method(fs, 'renameSync', (from, to) => {
      if (to === file && times-- > 0) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      return rename(from, to);
    });
  let locked = lock();
  await open(code(pob(now)));
  same([(await ask('follow:active')).data.pob?.xmlPath, files(pobDir).filter((f) => f.endsWith('.tmp'))], [file, []], 'arquivo do PoB ocupado na hora de atualizar: o Upgrader não perde a build, e não sobra arquivo');
  locked.mock.restore();
  same(await open(code(pob(now))), [0, 1, [now]], 'a build mudou no site: atualiza sozinha');
  const { data } = await ask('follow:active');
  same([data.id, data.importedAt, fs.readFileSync(file, 'utf8')], [before.id, before.importedAt, pob(now)], 'atualizada sozinha: a mesma build, com o arquivo do Upgrader em dia');
  locked = lock();
  sites[RAW] = code(pob(STAGES));
  const byHand = (await ask('follow:import', LINK)).data;
  locked.mock.restore();
  same([byHand.id, byHand.stages.map((s) => s.title), byHand.pob?.xmlPath], [before.id, STAGES, file], 'arquivo do PoB ocupado ao importar o link de novo: etapas novas, e o Upgrader não perde a build');
  locked = lock(2);
  sites[RAW] = code(pob(now));
  await ask('follow:import', LINK);
  same(fs.readFileSync(file, 'utf8'), pob(now), 'arquivo ocupado só por um instante: grava mesmo assim');
  sites[RAW] = code(pob(STAGES));
  await ask('follow:import', LINK);
  locked.mock.restore();

  saveInPob(file, pob(['Minha']));
  same(await open(code(pob(STAGES))), [0, 0, []], 'build mexida no PoB2: abrir o app não desfaz o que o jogador fez');
  await ask('follow:import', LINK);
  let arrive;
  await open(new Promise((r) => (arrive = r)));
  const picked = (await ask('follow:import', code(pob(['Colada agora'])))).data;
  arrive(code(pob(now)));
  await settle();
  same([changes().map((b) => b.id), saved.follow.activeId], [[picked.id], picked.id], 'jogador troca de build durante a conferência: a escolha dele fica');
  same(await open(code(pob(now))), [0, 0, []], 'build de código colado: não há site para conferir');

  // More skill groups than the saved file keeps.
  const big = pob(STAGES).replace('<Skills/>', `<Skills><SkillSet id="1" title="Campanha">${'<Skill enabled="true"><Gem nameSpec="Fireball"/></Skill>'.repeat(50)}</SkillSet></Skills>`);
  sites[RAW] = code(big);
  await ask('follow:import', LINK);
  same(await open(code(big)), [0, 1, []], 'build maior que o limite guardado: abrir o app não a troca por ela mesma');
}

// ---------- Update button: a poe.ninja character ----------
{
  const NINJA = 'https://poe.ninja/poe2/profile/Conta-1/liga/character/Arqueira';
  const character = (xml) => code(xml);
  same((await ask('follow:refresh')).code, 'unsupported', 'atualizar: código colado não tem de onde atualizar');
  sites[NINJA] = character(pob(['Personagem']));
  await ask('follow:import', NINJA);
  mock.timers.tick(30_000);
  const same1 = await ask('follow:refresh');
  sites[NINJA] = character(pob(['Personagem'], 200));
  requests = 0;
  same([same1.data.changed, (await ask('follow:refresh')).code, requests], [false, 'wait', 0], 'atualizar: diz que nada mudou, e o clique logo depois não vai ao site');
  mock.timers.tick(30_000);
  same((await ask('follow:refresh')).data?.changed, true, 'atualizar 30 segundos depois: o personagem mudou');

  // PoB2 or the antivirus holding a file for the whole click.
  const rename = fs.renameSync;
  const hold = (file) => mock.method(fs, 'renameSync', (from, to) => {
    if (to === file) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    return rename(from, to);
  });
  const before = (await ask('follow:active')).data;
  const record = path.join(userData, 'follow', `${before.id}.json`);
  sites[NINJA] = character(pob(['Personagem novo'], 300));
  mock.timers.tick(30_000);
  changes();
  let held = hold(before.pob.xmlPath);
  const refused = await ask('follow:refresh');
  held.mock.restore();
  same([refused.ok, refused.code, changes(), (await ask('follow:active')).data], [false, 'not-saved', [], before], 'atualizar com o arquivo do PoB preso: diz que não gravou, e a build fica como estava');
  mock.timers.tick(30_000);
  same((await ask('follow:refresh')).data?.changed, true, 'arquivo solto: atualizar grava');

  held = hold(record);
  const codes = [(await ask('follow:stage-level', '1', 40)).code, (await ask('follow:stage-skip', '1', false)).code, (await ask('follow:import', NINJA)).code];
  held.mock.restore();
  same(codes, ['not-saved', 'not-saved', 'not-saved'], 'arquivo da build preso: diz que não gravou, e não que o link está errado');

  const PLANNER = 'https://maxroll.gg/poe2/planner/abc12345';
  const planner = (...nodes) => JSON.stringify({ name: 'Guia', data: JSON.stringify({ items: {}, profiles: [{ name: 'Mapas', ascendancy: 'Witch3', passives: { variants: [{ name: 'Mapas', history: nodes }] } }] }) });
  sites['https://planners.maxroll.gg/profiles/poe2/abc12345'] = planner(10, 20);
  await ask('follow:import', PLANNER);
  await ask('follow:stage-level', '1.1', 65);
  mock.timers.tick(30_000);
  const guide = await ask('follow:refresh');
  sites['https://planners.maxroll.gg/profiles/poe2/abc12345'] = planner(10, 20, 30);
  mock.timers.tick(30_000);
  const edited = await ask('follow:refresh');
  same([guide.data?.changed, edited.data?.changed, edited.data?.build.stages[0].tree.nodes, edited.data?.build.stages[0].userLevel], [false, true, [10, 20, 30], 65], 'atualizar um guia do Maxroll: diz se mudou e guarda o nível digitado');
}

// ---------- Change build > saved builds ----------
{
  const own = (name, xml) => (fs.writeFileSync(path.join(userData, name), xml), path.join(userData, name));
  const profiles = [{ id: 'p1', name: 'Arqueira', xmlPath: own('minha.xml', pob(STAGES)) }, { id: 'p2', name: 'Outra', xmlPath: own('notas.xml', 'nada') }, { id: 'character', name: 'Personagem', xmlPath: own('personagem.xml', pob(['Eu'])) }];
  shared.config.pob = { profiles };
  const { data: first } = await ask('follow:from-profile', 'p1');
  same([first.name, marks(first), saved.follow.activeId], ['Arqueira', STAGES.map((t) => [t, null, false]), first.id], 'build salva escolhida: passa a ser a seguida');
  profiles[0].name = 'Arqueira de gelo';
  const { data: renamed } = await ask('follow:from-profile', 'p1');
  same([renamed.id, renamed.name], [first.id, 'Arqueira de gelo'], 'build salva com outro nome: a mesma, com o nome novo');
  const codes = [];
  for (const id of ['p2', 'character', 'nada']) codes.push((await ask('follow:from-profile', id)).code);
  same([codes, saved.follow.activeId], [['invalid', 'invalid', 'not-found'], first.id], 'arquivo que não é build, o próprio personagem ou uma apagada da lista: a seguida continua');

  // The Maxroll guide followed before has no PoB: it is in the list, and comes back without the site.
  const listed = async () => (await ask('follow:site-builds')).data;
  const [guide, ...others] = await listed();
  same([guide.name, guide.ascendancy, guide.kind, others], ['Guia', 'Lich', 'maxroll', []], 'builds salvas: a do site, que não tem PoB, também aparece');
  requests = 0;
  const { data: back } = await ask('follow:site-build', guide.id);
  same([back.id, back.stages[0].userLevel, saved.follow.activeId, requests], [guide.id, 65, guide.id, 0], 'build de site escolhida: volta com o nível digitado, sem ir ao site');
  same([(await ask('follow:site-build', first.id)).code, (await ask('follow:remove-site-build', first.id)).code], ['not-found', 'not-found'], 'a build com PoB não é escolhida nem apagada por este caminho');
  await ask('follow:remove-site-build', guide.id);
  same([await listed(), saved.follow.activeId, (await ask('follow:active')).data], [[], '', null], 'apagar a build de site seguida: sai da lista e o app para de seguir');
}

// ---------- Files that are gone, busy or damaged ----------
{
  const { data } = await ask('follow:import', LINK);
  fs.rmSync(data.pob.xmlPath);
  changes();
  watched.get(data.pob.xmlPath)();
  same([changes().map((b) => [b.id, b.pob]), (await ask('follow:active')).data.stages.length], [[[data.id, null]], 3], 'arquivo do PoB apagado: as etapas ficam, só o Upgrader perde a build');
  const record = path.join(userData, 'follow', `${data.id}.json`);
  const read = fs.readFileSync;
  const busy = mock.method(fs, 'readFileSync', (file, ...rest) => {
    if (file === record) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    return read(file, ...rest);
  });
  const during = (await ask('follow:active')).data;
  busy.mock.restore();
  same([during, (await ask('follow:active')).data?.id], [null, data.id], 'arquivo da build ocupado por um instante: ela volta sozinha');
  fs.writeFileSync(record, '{ "format": 1, "stages": [');
  app = startApp();
  same([(await ask('follow:active')).data?.id, saved.follow.activeId], [data.id, data.id], 'arquivo da build estragado: ela volta da cópia');
  fs.writeFileSync(record.replace('.json', '.bak'), '');
  app = startApp();
  same([(await ask('follow:active')).data, saved.follow.activeId], [null, ''], 'arquivo e cópia estragados: a aba abre vazia, sem travar');
  const none = app.followBuildData();
  setLang('en');
  same([none.code, none.error, app.followBuildData().error], ['NO_BUILD', 'Você ainda não escolheu a sua build. Escolha uma na aba Build do guia.', 'You have not picked your build yet. Pick one in the Guide build tab.'], 'Alt+T sem build: diz o que fazer, nas duas línguas');
  setLang('pt-BR');
}

// ---------- Caps on a gem and Alt+T read the followed build ----------
{
  const tree = { classes: [{ integerId: 1, name: 'Witch', ascendancies: [] }, { integerId: 4, name: 'Druid', ascendancies: [{ id: 'Druid2', name: 'Shaman' }, { id: 'Druid1', name: 'Oracle' }] }], nodes: {}, groups: [] };
  shared.config.pob = { pobPath: makePob(path.join(userData, 'PoB2'), { files: { 'TreeData/0_5/tree.json': JSON.stringify(tree) } }) };
  const { registerFollowWindowIpc } = require('../main/src/windowing/follow-window.cjs');
  registerFollowWindowIpc();
  const { id } = (await ask('follow:import', code(pob(['', 'Ramo', 'Mapas'])))).data;
  const { data: build } = await ask('follow:stage-skip', '2', true);
  listeners['follow:publish']({ sender: shared.mainWin.webContents }, { build: { ...build, stages: build.stages.filter((s) => !s.skipped) }, current: 1, starts: [1, 65], bases: [0, 0] });
  const { data } = app.followBuildData();
  same([data.profileId, data.treeSpecs.map((t) => [t.title, t.active, t.classId])], [id, [['Etapa 1', false, 2], ['Mapas', true, 2]]], 'Alt+T: abre na etapa mostrada na aba, sem a etapa pulada');
  sites['https://planners.maxroll.gg/profiles/poe2/exemplo1'] = fs.readFileSync(new URL('./fixtures/follow/maxroll-planner.json', import.meta.url), 'utf8');
  await ask('follow:import', 'https://maxroll.gg/poe2/planner/exemplo1');
  const [spec] = app.followBuildData().data.treeSpecs;
  same([spec.treeVersion, spec.classId, spec.ascendClassId], ['0_5', 4, 2], 'Alt+T com build do Maxroll: a árvore da classe certa, que o site não diz');

  // The tree files of 0.1 to 0.3 have no class numbers, and PoB numbered the classes in another way at the time.
  const names = ['Ranger', 'Huntress', 'Warrior', 'Mercenary', 'Witch', 'Sorceress', 'Monk'];
  const old = { classes: names.map((name) => ({ name, ascendancies: [] })), nodes: names.map((name, i) => ({ skill: 10 + i, classesStart: [name] })), groups: [] };
  shared.config.pob = { pobPath: makePob(path.join(userData, 'PoB2 antigo'), { files: { 'TreeData/0_3/tree.json': JSON.stringify(old) } }) };
  const { treeJson } = require('../main/src/pob/pob2-data.cjs');
  const { classIds } = await import('../renderer/src/web/passive-tree/tree-diff.ts');
  const starts = (build) => {
    const { classes } = treeJson(shared.config.pob.pobPath, '0_3').data;
    const ids = [app.followBuildData().data.treeSpecs[0].classId, classIds(classes, build.stages[0].tree, build.className, build.ascendancy).classId];
    return ids.map((id) => classes.find((c) => c.id === id)?.name ?? null);
  };
  const huntress = (attrs) => code(pob(['']).replace('treeVersion="0_5" classId="2"', `treeVersion="0_3" ${attrs}`).replace('"Ranger" ascendClassName="Deadeye"', '"Huntress" ascendClassName="None"'));
  const found = [];
  for (const attrs of ['classId="1"', 'classId="8" classInternalId="8"']) found.push(starts((await ask('follow:import', huntress(attrs))).data));
  same(found, [['Huntress', 'Huntress'], ['Huntress', 'Huntress']], 'PoB com a árvore 0.3: o começo da classe certa no Alt+T e na aba, salvo na época ou agora');
  const file = path.join(userData, 'follow', saved.follow.activeId + '.json');
  const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
  kept.stages[0].tree.classId = 1;
  fs.writeFileSync(file, JSON.stringify(kept));
  saved.pob = shared.config.pob;
  app = startApp();
  same(starts((await ask('follow:active')).data), ['Huntress', 'Huntress'], 'build com a árvore 0.3 que já estava salva: também');
}

// ---------- A PoB kept on Maxroll, edited in PoB2 ----------
{
  sites['https://maxroll.gg/poe2/api/pob/abcDEF123'] = code(pob(STAGES));
  const { data } = await ask('follow:import', 'https://maxroll.gg/poe2/pob/abcDEF123');
  await ask('follow:stage-skip', '2', true);
  saveInPob(data.pob.xmlPath, pob([...STAGES, 'Chefes'], 500));
  const { data: after } = await ask('follow:active');
  same([marks(after).map(([title, , skipped]) => [title, skipped]), after.stages[2].tree.nodes, after.source.kind], [[['Campanha', false], ['Ramo de gelo', true], ['Mapas', false], ['Chefes', false]], [502], 'maxroll'], 'PoB hospedado no Maxroll: o que o jogador salva no PoB2 aparece nas etapas');
}

done();
