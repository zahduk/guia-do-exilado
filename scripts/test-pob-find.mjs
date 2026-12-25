// Usage: npm run test:pob-find
// Path of Building 2 on the player's computer: found by the Windows registry, the Start menu or the usual folders, and its
// tree, gems and recipes read from there. The folders are real (temporary); what Windows answers is recorded text.
import childProcess from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { makePob, manifest, writeFiles } from './fixtures/fake-pob2.mjs';
import { collector } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('PoB2 no computador do jogador');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-pob2-'));
process.on('exit', () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

// ---------- The computer ----------
Object.defineProperty(process, 'platform', { value: 'win32' });
let pc = '';
let registry = [];
let asked = 0;
function newComputer() {
  pc = fs.mkdtempSync(path.join(root, 'pc-'));
  registry = [];
  const user = path.join(pc, 'Users', 'Jogador');
  const env = { USERPROFILE: user, APPDATA: path.join(user, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(user, 'AppData', 'Local'), PROGRAMDATA: path.join(pc, 'ProgramData'), ProgramFiles: path.join(pc, 'Program Files'), 'ProgramFiles(x86)': path.join(pc, 'Program Files (x86)'), OneDrive: path.join(user, 'OneDrive') };
  for (const name of ['POB2_PATH', 'OneDriveConsumer', 'OneDriveCommercial']) delete process.env[name];
  Object.assign(process.env, env);
  for (const dir of Object.values(env)) fs.mkdirSync(dir, { recursive: true });
}
const at = (...parts) => path.join(pc, ...parts);
const INSTALLED = ['Users', 'Jogador', 'AppData', 'Roaming', 'Path of Building Community (PoE2)'];
// reg.exe: `key` is part of the question the app asks; without a match it ends with an error, as Windows does.
const answer = (args) => registry.filter(([key]) => args.join(' ').includes(key)).map(([, text]) => text).join('\r\n');
const failed = () => Object.assign(new Error('Command failed: reg.exe'), { code: 1 });
childProcess.execFileSync = (_exe, args) => {
  asked++;
  if (!answer(args)) throw failed();
  return answer(args);
};
childProcess.execFile = (_exe, args, _opts, cb) => {
  asked++;
  const out = answer(args);
  setImmediate(() => cb(out ? null : failed(), out, ''));
  return { stdin: { end() {} } };
};
const uninstall = (name, values) => `HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${name}\r\n${Object.entries(values).map(([k, v]) => `    ${k}    REG_SZ    ${v}`).join('\r\n')}\r\n`;
// Start menu shortcut, as Windows writes it: header, link info, path in the Windows code page.
function shortcut(target) {
  const lnk = Buffer.alloc(0x4c + 0x1c + target.length + 1);
  lnk.writeUInt32LE(0x4c, 0);
  lnk.writeUInt32LE(0x02, 0x14);
  lnk.writeUInt32LE(0x01, 0x4c + 8);
  lnk.writeUInt32LE(0x1c, 0x4c + 16);
  lnk.write(target, 0x4c + 0x1c, 'latin1');
  return lnk;
}

const require = createRequire(import.meta.url);
const discovery = require('../main/src/pob/pob-discovery.cjs');
const pob2 = require('../main/src/pob/pob2-data.cjs');
// Both searches: the engine's process waits for Windows, the app's one must not. They have to agree.
async function find(saved = '') {
  const res = await discovery.discoverPobInstallationsAsync(saved);
  same(discovery.discoverPobInstallations(saved), res, 'as duas buscas acham a mesma coisa');
  return res;
}
const picked = async (saved) => {
  const { selected } = await find(saved);
  return selected && [path.relative(pc, selected.path), selected.version, selected.source];
};

// ---------- Where it is found ----------
{
  newComputer();
  same(await find(), { selected: null, candidates: [] }, 'sem o PoB2: nada é achado');
  ok(asked > 0, 'sem o PoB2: o registro do Windows foi consultado');

  makePob(at('Jogos', 'PoB1'), { game: 1, version: '2.55.0' });
  makePob(at('Jogos', 'PoB 2'));
  const programs = [
    ['Uninstall', uninstall('Steam App 2694490', { DisplayName: 'Path of Exile 2', InstallLocation: at('Jogos', 'Path of Exile 2') })],
    ['Uninstall', uninstall('Path of Building Community', { DisplayName: 'Path of Building Community', UninstallString: `"${at('Jogos', 'PoB1', 'Uninstall.exe')}"` })],
  ];
  const mine = uninstall('Path of Building Community (PoE2)', { DisplayIcon: `${at('Jogos', 'PoB 2', 'Path of Building-PoE2.exe')},0`, DisplayName: 'Path of Building Community (PoE2)', UninstallString: 'MsiExec.exe /X{0A1B2C3D}' });
  for (const [where, key] of [['só para o jogador', 'HKCU'], ['para todos', '/reg:64'], ['como programa de 32 bits', '/reg:32']]) {
    registry = [...programs, [key, mine]];
    same(await picked(), [path.join('Jogos', 'PoB 2'), '0.28.1', 'registry'], `instalado ${where} em outra pasta: achado pelo registro, sem confundir com o PoB1 nem com o jogo`);
  }

  // A Windows in Portuguese writes the name of the unnamed value in its language and in the old DOS letters.
  for (const name of ['(Default)', '(Padr\ufffdo)', '(padrão)']) {
    registry = [['App Paths', `HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\Path of Building-PoE2.exe\r\n    ${name}    REG_SZ    ${at('Jogos', 'PoB 2', 'Path of Building-PoE2.exe')}\r\n`]];
    same(await picked(), [path.join('Jogos', 'PoB 2'), '0.28.1', 'app_paths'], `Windows que chama o valor de ${name}: achado pelo caminho do programa`);
  }
}
{
  newComputer();
  makePob(at('Jogos', 'Ação', 'PoB2'));
  const menu = at('ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Path of Building Community (PoE2)');
  writeFiles(menu, { 'Path of Building Community (PoE2).lnk': shortcut(at('Jogos', 'Ação', 'PoB2', 'Path of Building-PoE2.exe')), 'PoB quebrado.lnk': 'nada' });
  same(await picked(), [path.join('Jogos', 'Ação', 'PoB2'), '0.28.1', 'shortcut'], 'atalho do menu Iniciar para uma pasta com acento, com outro atalho estragado ao lado');
}
for (const [where, folder] of [['Downloads', 'PathOfBuilding-PoE2-Portable'], ['Documents', 'meu pob2'], [path.join('OneDrive', 'Área de Trabalho'), 'PathOfBuilding-PoE2'], [path.join('OneDrive', 'Documentos'), 'PoB PoE2']]) {
  newComputer();
  makePob(at('Users', 'Jogador', where, folder));
  same(await picked(), [path.join('Users', 'Jogador', where, folder), '0.28.1', 'scan'], `versão portátil em ${where}: achada`);
}

// ---------- Which one ----------
{
  newComputer();
  const old = makePob(at('Users', 'Jogador', 'Downloads', 'PathOfBuilding-PoE2'), { version: '0.9.0' });
  const installed = makePob(at('Users', 'Jogador', 'Programas', 'PoB 2'));
  registry = [['Uninstall', uninstall('PoB2', { DisplayName: 'Path of Building Community (PoE2)', InstallLocation: installed })]];
  same((await picked())[1], '0.28.1', 'dois PoB2: vale o mais novo (0.28 vem depois de 0.9)');
  same(await picked(old), [path.relative(pc, old), '0.9.0', 'saved'], 'dois PoB2: vale a pasta que o jogador escolheu');
  writeFiles(old, { 'manifest.xml': manifest('0.28.1') });
  const res = await find();
  same([res.selected?.path, res.selected?.source], [installed, 'registry'], 'dois PoB2 da mesma versão: fica o instalado, em vez de dizer que não há nenhum');
  same(res.candidates.map((c) => c.path), [installed, old], 'dois PoB2: as configurações mostram cada pasta uma vez só, mesmo achada por mais de um caminho');
  makePob(at('Users', 'Jogador', 'Documents', 'PathOfBuilding-PoE2'), { version: '0.30.0', source: true });
  same((await find()).selected?.path, installed, 'cópia de quem mexe no código do PoB2: não passa na frente do instalado, mesmo mais nova');
  fs.rmSync(path.join(installed, 'lua51.dll'));
  same((await find()).selected?.path, old, 'instalação sem um dos arquivos: usa a outra');
}
{
  newComputer();
  const dev = makePob(at('dev', 'PathOfBuilding-PoE2'), { source: true });
  same([discovery.validatePobPath(dev).valid, discovery.validatePobPath(dev).layout], [true, 'source'], 'pasta de quem mexe no código do PoB2: aceita');
  const pob1 = makePob(at('PoB1'), { game: 1, files: { 'manifest.xml': 'cut' } });
  const pob1Code = makePob(at('PoB1 src'), { game: 1, source: true });
  writeFiles(at('vazia'), { 'leia.txt': '' });
  for (const [name, dir] of [['PoB1 com o manifesto estragado', pob1], ['código do PoB1', pob1Code], ['pasta qualquer', at('vazia')], ['pasta que não existe', at('nada')], ['nada escolhido', '  ']]) same(discovery.validatePobPath(dir).valid, false, `${name}: recusada`);
}

// ---------- What is read from it ----------
{
  newComputer();
  const lua = (recipe) => `-- made by PoB2\nreturn {\n\t["min_x"]= -10.5,\n\tmax_x= 2e3,\n\t["classes"]={\n\t\t{ ["name"]="Witch", ["integerId"]=1, ["ascendancies"]={ [1]={ ["id"]="Witch1", ["name"]="Infernalist" } } }\n\t},\n\t["groups"]={ [1]={ ["x"]=1.5, ["y"]=-2 }, [3]={ ["x"]=7, ["y"]=8 } },\n\t["nodes"]={\n\t\t[42]={ ["skill"]=42, ["group"]=3, ["name"]="Mind \\"Over\\" Matter", ["stats"]={ "First\\nline", [[long]] }, ["isNotable"]=true, ["connections"]={ { ["id"]=7, ["orbit"]=0 } }${recipe} },\n\t\t[7]={ ["skill"]=7, ["group"]=1, ["name"]="Start", ["classesStart"]={ "Witch" } }, --[[ quest ]]\n\t\t[8]={ ["skill"]=8, ["name"]="Quest", ["isQuestReward"]=true }\n\t}\n}\n`;
  const gems = (...names) => `return {\r\n${names.map((n) => `\t["Metadata/${n}"] = {\r\n\t\tname = "${n}",\r\n\t\treqStr = 50,\r\n\t},\r\n`).join('')}}\r\n`;
  // The newest tree came without recipes in 1.0, and one of the folders may be damaged.
  const files = { 'TreeData/1_0/tree.lua': lua(''), 'TreeData/0_10/tree.json': '{ cut', 'TreeData/0_9/tree.lua': lua(', ["recipe"]={ "Ire", "Fear", "Guilt" }'), 'TreeData/legion/tree.lua': 'return {}', 'Data/Gems.lua': gems('Arc') };
  const dir = makePob(at(...INSTALLED), { files });
  pob2.setBackgroundDiscovery(true);
  await pob2.preparePobFolder('');
  const { ok: read, data: tree } = pob2.treeJson('', '');
  same([read, tree?.version, tree?.versions], [true, '1_0', ['1_0', '0_10', '0_9']], 'árvore: abre a mais nova do PoB2 achado sozinho');
  same([tree.nodes[42].name, tree.nodes[42].stats, tree.nodes[42].notable, tree.groups, Object.keys(tree.nodes)], ['Mind "Over" Matter', ['First\nline', 'long'], true, { 1: { x: 1.5, y: -2 }, 3: { x: 7, y: 8 } }, ['7', '42']], 'árvore: nomes, efeitos e lugares lidos do arquivo Lua');
  same([tree.classes[0].startNode, tree.classes[0].ascendancies[0].name, tree.bounds.minX, tree.bounds.maxX], [7, 'Infernalist', -10.5, 2000], 'árvore: classe e onde ela começa');
  same([pob2.treeJson(dir, '0_9').data.version, pob2.treeJson(dir, '../../segredo').data.version, pob2.treeJson(dir, '0_10').code], ['0_9', '1_0', 'POB2_READ_FAILED'], 'árvore: a versão da build; desconhecida abre a nova; estragada avisa');
  const an = pob2.anointRecipes(dir);
  same([an.data.version, an.data.recipes.map((r) => [r.id, r.recipe])], ['0_9', [[42, ['Ire', 'Fear', 'Guilt']]]], 'Instill: usa a árvore mais nova que tem as receitas, mesmo com uma estragada no caminho');
  same(Object.keys(pob2.gemsInfo(dir).data), ['Arc'], 'gemas: lidas do PoB2');
  writeFiles(dir, { 'Data/Gems.lua': gems('Arc', 'Comet'), 'TreeData/1_0/tree.lua': lua(', ["recipe"]={ "Greed", "Greed", "Greed" }') });
  same([Object.keys(pob2.gemsInfo(dir).data), pob2.anointRecipes(dir).data.version], [['Arc', 'Comet'], '1_0'], 'PoB2 que se atualizou com o app aberto: gemas e receitas novas aparecem');
  // Moved to another folder while the app is open: found again without a restart.
  makePob(at('Users', 'Jogador', 'Documents', 'PathOfBuilding-PoE2'), { files });
  fs.rmSync(dir, { recursive: true, maxRetries: 5 });
  same(pob2.gemsInfo('').code, 'POB2_MISSING', 'PoB2 mudou de pasta: avisa que não achou');
  await pob2.preparePobFolder('');
  same(pob2.gemsInfo('').ok, true, 'PoB2 mudou de pasta: na próxima vez acha a nova');
}

done();
