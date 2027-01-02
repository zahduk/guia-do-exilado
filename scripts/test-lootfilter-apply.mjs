// Usage: npm run test:lootfilter-apply
// The Filter tab against a game folder on disk and a fake game: what is written there, what is typed in the chat, what stays after a restart.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import { ROOT, collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('filtro no jogo');
const require = createRequire(import.meta.url);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-filtro-'));
process.on('exit', () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
// A computer that has the game must not lend its own folder to the test.
for (const name of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial', 'USERPROFILE']) delete process.env[name];

const documents = path.join(root, 'Documents');
const userData = path.join(root, 'app');
const gameDir = path.join(documents, 'My Games', 'Path of Exile 2');
const online = (file) => path.join(gameDir, 'OnlineFilters', file);
const LOCAL = path.join(gameDir, 'GuiaDoExilado.filter');
const V1 = fs.readFileSync(path.join(ROOT, 'scripts', 'fixtures', 'lootfilter-sample.filter'), 'utf8');
const V2 = V1.replace('#version:0.1', '#version:0.2.0').replace('"Divine Orb" "Mirror of Kalandra"', '"Divine Orb" "Mirror of Kalandra" "Hinekora\'s Lock"');
const read = (file) => fs.readFileSync(file, 'utf8');
const local = () => (fs.existsSync(LOCAL) ? read(LOCAL) : null);
const gameFiles = () => fs.readdirSync(gameDir).sort();
const backups = () => {
  const dir = path.join(userData, 'lootfilter-backups');
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort().map((f) => read(path.join(dir, f))) : [];
};

// ---------- The computer ----------
const pc = { front: 'guide', open: true, clip: '', broken: false, chat: [], updates: [], told: [], folder: null };
const clipboard = {
  read: async () => [],
  writeText: async (text) => {
    if (pc.broken) throw new Error('clipboard is locked');
    pc.clip = text;
  },
  clear() {},
};
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 11, 24, 12) });
const pass = async (ms) => {
  for (let t = 0; t < ms; t += 50) {
    mock.timers.tick(50);
    await new Promise((r) => setImmediate(r));
  }
};

let handlers = {};
let shared;
// Opens the app again: everything it knows comes from the disk.
function openApp() {
  for (const file of Object.keys(require.cache)) if (file.startsWith(path.join(ROOT, 'main', 'src'))) delete require.cache[file];
  handlers = {};
  const electron = {
    app: { getPath: (name) => (name === 'documents' ? documents : userData) },
    dialog: { showOpenDialog: async () => (pc.folder ? { canceled: false, filePaths: [pc.folder] } : { canceled: true, filePaths: [] }) },
    ipcMain: { handle: (channel, fn) => (handlers[channel] = fn) },
    clipboard,
    ClipboardItem: class {},
  };
  const inLootfilter = ['author-filters', 'filter-changes', 'filter-intents', 'filter-landing', 'filter-overrides', 'filter-parser', 'filter-paths', 'filter-store', 'filter-view'];
  const real = ['app/shared.cjs', 'shortcuts/chat.cjs', 'shortcuts/clip-content.cjs', 'host-files/store.cjs', ...inLootfilter.map((f) => `lootfilter/${f}.cjs`)];
  const stubs = {
    'app/win32.cjs': {
      clipboardSequence: () => null,
      foregroundInfo: () => ({ poeFocused: pc.front === 'game' }),
      focusGameWindow: () => void (pc.front = pc.open ? 'game' : pc.front),
      sendChatPaste: async () => !!pc.chat.push(pc.clip),
    },
    'host-files/store-problem.cjs': { report: (p) => pc.told.push([p.kind, path.basename(p.file)]) },
    'shortcuts/clipboard-watch.cjs': { noteOwnWrite: (writing) => writing, readClipboardText: async () => pc.clip },
    'windowing/overlays.cjs': { send: (_win, channel, data) => channel === 'lootfilter:update' && pc.updates.push(data.updateAvailable) },
  };
  requireMain('lootfilter/lootfilter-ipc.cjs', { electron, real, stubs }).registerLootfilterIpc();
  shared = require('../main/src/app/shared.cjs');
  shared.mainWin = { isDestroyed: () => false };
}
const ask = async (channel, ...args) => {
  const answer = handlers[`lootfilter:${channel}`]({}, ...args);
  await pass(1600);
  return answer;
};
// Clicks in the Guide, which takes the focus from the game.
const click = (channel, ...args) => ((pc.front = 'guide'), ask(channel, ...args));
const typed = () => pc.chat.splice(0);
const hide = (type, tier) => ({ type: 'set-visibility', target: { type, tier }, visibility: 'Hide' });
const hidden = (text, type, tier) => new RegExp(`^Hide [^\\n]*\\$type->${type} \\$tier->${tier}\\b`, 'm').test(text ?? '');
const COMMAND = '/itemfilter GuiaDoExilado';

// ---------- First time ----------
openApp();
same((await ask('status')).gameDir, null, 'sem a pasta do jogo: a aba diz que não achou');
fs.mkdirSync(path.dirname(online('x')), { recursive: true });
fs.writeFileSync(online('abc123'), V1);
fs.writeFileSync(online('def456'), V1.replace('#name:Sample Filter', '#name:Outro Filtro'));
same((await ask('status')).online.map((f) => f.name), ['Outro Filtro', 'Sample Filter'], 'os filtros que o jogador segue aparecem');
same([await click('apply'), local(), typed()], [{ error: 'no-filter' }, null, []], 'sem filtro escolhido: nada é gravado nem digitado');
await ask('select', 'abc123');
await ask('edit', hide('currency', 't3'));
same([(await ask('status')).pending, local(), typed()], [true, null, []], 'mudar o filtro na aba não mexe no jogo antes do Aplicar');

fs.writeFileSync(LOCAL, 'filtro que o jogador escreveu à mão');
const applied = await click('apply');
same([applied.written, applied.sent, typed()], [true, true, [COMMAND]], 'Aplicar: um clique, um comando no chat');
ok(hidden(local(), 'currency', 't3') && !hidden(local(), 'currency', 't2'), 'Aplicar: só a mudança do jogador entra no filtro do jogo');
ok(!/^#name:/m.test(local()), 'Aplicar: o filtro gravado não se passa por filtro online');
same(read(online('abc123')), V1, 'Aplicar: o filtro online fica como o jogo baixou');
same([backups(), gameFiles()], [['filtro que o jogador escreveu à mão'], ['GuiaDoExilado.filter', 'OnlineFilters']], 'Aplicar: o filtro que estava lá fica guardado, sem sobras na pasta do jogo');
same((await ask('status')).pending, false, 'Aplicar: não sobra mudança para aplicar');

// ---------- Clicks and a game that does not answer ----------
{
  pc.front = 'guide';
  await pass(3000);
  void handlers['lootfilter:apply']({});
  const second = await ask('apply');
  same([second.written, second.sent, typed()], [true, false, [COMMAND]], 'clique duplo em Aplicar: um comando só no chat');
  await pass(3000);
  pc.open = false;
  const closed = await click('apply');
  same([closed.written, closed.sent, closed.command, typed()], [true, false, COMMAND, []], 'jogo fechado: o filtro fica gravado e nada é digitado em outro programa');
  pc.open = true;
  same([(await click('apply')).sent, typed()], [true, [COMMAND]], 'jogo aberto de novo: o clique seguinte já vale');
  await pass(3000);
  pc.broken = true;
  const locked = await click('apply');
  same([locked.written, locked.sent, locked.command, typed()], [true, false, COMMAND, []], 'área de transferência presa por outro programa: diz que gravou e qual comando digitar');
  pc.broken = false;
}

// ---------- A write that fails ----------
{
  const before = local();
  await ask('edit', hide('currency', 't2'));
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (to === LOCAL) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
    return rename(from, to);
  };
  await pass(3000);
  const failed = await click('apply');
  fs.renameSync = rename;
  same([failed, typed()], [{ error: 'write-failed' }, []], 'arquivo preso pelo jogo: avisa e não digita nada');
  same([local() === before, gameFiles()], [true, ['GuiaDoExilado.filter', 'OnlineFilters']], 'arquivo preso pelo jogo: o filtro anterior continua inteiro');
  same((await ask('status')).pending, true, 'arquivo preso pelo jogo: a mudança continua esperando o Aplicar');
}

{
  for (let i = 1; i <= 7; i++) {
    fs.writeFileSync(LOCAL, `filtro ${i} do jogador`);
    await click('apply');
  }
  same(backups(), [3, 4, 5, 6, 7].map((i) => `filtro ${i} do jogador`), 'filtros guardados: ficam os cinco mais novos');
}

// ---------- A new version of the online filter ----------
{
  await pass(3000);
  await click('apply');
  await pass(3000);
  typed();
  pc.updates.length = 0;
  const asked = await click('fetch-update');
  same([asked.sent, typed()], [true, ['/itemfilter Sample Filter']], 'Buscar atualização: pede o filtro online ao jogo pelo nome');
  same([await click('fetch-update').then((r) => r.wait), typed()], [true, []], 'Buscar atualização: segundo clique logo em seguida espera');
  // The game takes a few seconds to download it.
  fs.writeFileSync(online('abc123'), V2);
  await pass(15000);
  same(pc.updates, [true], 'versão nova chegou: o app avisa sozinho, uma vez');
  ok(!/Hinekora/.test(local()), 'versão nova: o filtro do jogo só muda no Aplicar');
  await click('apply');
  ok(/Hinekora/.test(local()) && hidden(local(), 'currency', 't3') && hidden(local(), 'currency', 't2'), 'Aplicar na versão nova: traz as novidades e mantém as mudanças do jogador');
  same(pc.updates, [true, false], 'Aplicar na versão nova: o aviso some');
  typed();
}

// ---------- Another filter: the game's folder has a single copy ----------
{
  const uses = async () => (await ask('status')).inGame;
  same(await uses(), 'copy', 'filtro aplicado: o jogo está com ele');
  await ask('select', 'def456');
  await pass(3000);
  await click('fetch-update');
  await pass(15000);
  same(await uses(), null, 'filtro que nunca foi aplicado: nada a dizer sobre o jogo');
  await click('apply');
  await ask('select', 'abc123');
  const back = await ask('status');
  same([back.inGame, back.pending, back.updateAvailable, back.appliedAt > 0], ['other', false, false, true], 'voltar ao filtro de antes: diz que o jogo está com outro');
  await pass(3000);
  await click('apply');
  same(await uses(), 'copy', 'Aplicar de novo: o jogo volta a estar com ele');
  typed();
}

// ---------- Get update with no new version: the game stays on the original filter ----------
{
  const uses = async () => (await ask('status')).inGame;
  await pass(3000);
  pc.updates.length = 0;
  await click('fetch-update');
  same([await uses(), pc.updates], [null, []], 'Buscar atualização: enquanto a versão nova pode chegar, nada é dito');
  await pass(15000);
  same([await uses(), pc.updates], ['original', [false]], 'versão nova não veio: o app avisa que o jogo ficou com o filtro original');
  openApp();
  same(await uses(), 'original', 'e continua avisando depois de reabrir o app');
  await ask('select', 'def456');
  same(await uses(), 'other', 'com outro filtro escolhido: o jogo está com o original do primeiro, e não com a cópia dele');
  await ask('select', 'abc123');
  same(typed(), ['/itemfilter Sample Filter'], 'nenhum comando sai sem um clique');
  await click('apply');
  same([await uses(), typed()], ['copy', [COMMAND]], 'Aplicar: o aviso some');

  await pass(3000);
  await click('fetch-update');
  await pass(3000);
  await click('apply');
  await pass(15000);
  same(await uses(), 'copy', 'Aplicar antes de a versão nova chegar: nenhum aviso depois');
  typed();
}

// ---------- A hide saved by an older version on a tier with Continue ----------
{
  const file = path.join(userData, 'lootfilter.json');
  const saved = JSON.parse(read(file));
  const list = [...saved.intents['Sample Filter'], hide('decorators->rare', 'border')];
  saved.intents['Sample Filter'] = list;
  saved.applied['Sample Filter'].changes = createHash('sha1').update(JSON.stringify(list)).digest('hex');
  fs.writeFileSync(file, JSON.stringify(saved));
  openApp();
  const kept = () => JSON.parse(read(file)).intents['Sample Filter'];
  await ask('view');
  same([(await ask('status')).pending, kept()], [false, list], 'destaque que a versão antiga só escondia: abrir a tela não mexe no que está salvo nem pede para aplicar');
  const t2 = { type: 'set-visibility', target: { type: 'currency', tier: 'trash' }, visibility: 'Show' };
  await ask('edit', t2);
  same(kept().slice(0, list.length), list, 'mudar outra coisa também não');
  await ask('undo', list.length);
  await pass(3000);
  await click('apply');
  same([kept().at(-1), (await ask('status')).pending], [{ type: 'set-enabled', target: { type: 'decorators->rare', tier: 'border' }, enabled: false }, false], 'Aplicar: passa a valer como desligado, e não sobra nada para aplicar');
  ok(/^#Show # \$type->decorators->rare \$tier->border/m.test(local()), 'e no jogo o destaque deixa de valer');
  await ask('undo', list.length - 1);
  await pass(3000);
  await click('apply');
  typed();
}

// ---------- Another day ----------
{
  openApp();
  const status = await ask('status');
  same([status.active.name, status.changes, status.pending, status.updateAvailable], ['Sample Filter', 2, false, false], 'abrir o app de novo: filtro escolhido e mudanças continuam');
  fs.renameSync(online('abc123'), path.join(root, 'fora'));
  same([(await ask('status')).activeMissing, await click('apply'), typed()], [true, { error: 'filter-missing' }, []], 'filtro que o jogador deixou de seguir: avisa, sem mexer no jogo');
  fs.renameSync(path.join(root, 'fora'), online('abc123'));

  await ask('undo', 0);
  await ask('reset');
  await ask('edit', hide('gold', 'any'));
  const file = path.join(userData, 'lootfilter.json');
  fs.writeFileSync(file, read(file).slice(0, 200));
  pc.told.length = 0;
  openApp();
  same(pc.told, [['corrupt', 'lootfilter.json']], 'arquivo das mudanças danificado: o jogador é avisado');
  same((await ask('status')).active?.name, 'Sample Filter', 'arquivo das mudanças danificado: volta para a última cópia boa');
}

// ---------- Folder chosen by hand ----------
{
  const other = path.join(root, 'Outro Lugar');
  fs.mkdirSync(path.join(other, 'OnlineFilters'), { recursive: true });
  fs.writeFileSync(path.join(other, 'OnlineFilters', 'zzz'), V1);
  pc.folder = other;
  same((await ask('pick-folder')).gameDir, other, 'escolher a pasta: passa a valer');
  pc.folder = null;
  same((await ask('pick-folder')).gameDir, other, 'escolher de novo e desistir: continua a que estava');
  openApp();
  same((await ask('status')).gameDir, other, 'escolher a pasta: continua valendo depois de reabrir');
  fs.rmSync(other, { recursive: true, maxRetries: 5 });
  same((await ask('status')).gameDir, gameDir, 'pasta escolhida apagada: volta para a pasta do jogo');
}
done();
