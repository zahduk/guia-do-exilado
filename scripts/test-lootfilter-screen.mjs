// Usage: npm run test:lootfilter-screen
// The Loot Filter tab from the click to the files: the real screen state talks, through the real preload and main process,
// to a game folder made here. Only the game window, its chat and the Windows dialogs are stand-ins.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, collector, installTsHarness, provide, requireMain, signal } from './fixtures/test-harness.mjs';
import { transpileTs } from './fixtures/transpile-hook.mjs';

const { ok, same, done } = collector('tela do Filtro de Loot');
const SAMPLE = fs.readFileSync(path.join(ROOT, 'scripts/fixtures/lootfilter-sample.filter'), 'utf8').replace(/\r\n/g, '\n');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-lootfilter-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }));
for (const name of ['USERPROFILE', 'OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) process.env[name] = path.join(tmp, 'ninguem');
const gameDir = path.join(tmp, 'My Games', 'Path of Exile 2');
const online = path.join(gameDir, 'OnlineFilters');
const local = path.join(gameDir, 'GuiaDoExilado.filter');
fs.mkdirSync(online, { recursive: true });

// Short waits run at once and move the clock; the long ones (messages, checks later) wait in `later`.
let now = Date.UTC(2026, 11, 20, 12);
Date.now = () => now;
const later = [];
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms = 0) => {
  if (ms > 100) later.push({ fn, ms });
  else realTimeout(() => ((now += ms), fn()));
  return { unref: () => undefined };
};
globalThis.clearTimeout = () => undefined;

// ---------- Main process ----------
const handlers = new Map();
const heard = new Map();
const chat = [];
const game = { focused: true, folder: null };
const app = {};
const electron = {
  app: { getPath: (name) => (name === 'documents' ? tmp : path.join(tmp, 'app')) },
  dialog: { showOpenDialog: async () => ({ canceled: !game.folder, filePaths: [game.folder].filter(Boolean) }) },
  ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
  // As over IPC: both sides only get copies.
  ipcRenderer: {
    invoke: async (channel, ...args) => structuredClone(await handlers.get(channel)({}, ...structuredClone(args))),
    on: (channel, fn) => heard.set(channel, [...(heard.get(channel) ?? []), fn]),
    removeListener: (channel, fn) => heard.set(channel, heard.get(channel).filter((x) => x !== fn)),
    send: () => undefined,
  },
  contextBridge: { exposeInMainWorld: (_name, api) => Object.assign(app, api) },
};
const shared = { onGameFocused: [], mainWin: { isDestroyed: () => false } };
const lootfilter = ['ipc', 'store', 'paths', 'parser', 'intents', 'changes', 'view', 'overrides'].map((n) => `lootfilter/${n === 'ipc' ? 'lootfilter' : 'filter'}-${n}.cjs`);
requireMain('preload.cjs', { electron });
requireMain('lootfilter/lootfilter-ipc.cjs', {
  electron,
  real: [...lootfilter, 'lootfilter/alert-sounds.cjs', 'lootfilter/author-filters.cjs', 'host-files/store.cjs'],
  stubs: {
    'app/shared.cjs': shared,
    'app/win32.cjs': { foregroundInfo: () => ({ poeFocused: game.focused }), focusGameWindow: () => undefined },
    'shortcuts/chat.cjs': { sendChatCommand: async (text) => (chat.push(text), true) },
    'host-files/poe-paths.cjs': { gameFolders: async () => [] },
    'windowing/overlays.cjs': { send: (_win, channel, payload) => (heard.get(channel) ?? []).forEach((fn) => fn({}, payload)) },
  },
}).registerLootfilterIpc();

// ---------- Screen ----------
class ConfigService {}
class DataService {}
const played = [];
globalThis.Audio = class {
  constructor(src) {
    played.push(src);
  }
  play = async () => undefined;
  pause = () => played.push('pausa');
};
URL.createObjectURL = (blob) => `som:${blob.size}`;
URL.revokeObjectURL = () => undefined;
globalThis.document = { documentElement: {} };
globalThis.fetch = async () => ({ ok: true, json: async () => ({ names: {} }) });
const questions = [];
let answer = true;
globalThis.confirm = (text) => (questions.push(text), answer);
installTsHarness({
  virtual: { '../background/bridge': { bridge: app }, '../background/config.service': { ConfigService }, '../background/data.service': { DataService }, '../ui/icon.component': { IconComponent: class {} }, '../ui/select.component': { SelectComponent: class {} } },
});
transpileTs();
const core = globalThis.__harnessModules['@angular/core'];
Object.assign(core, { Pipe: () => () => undefined });
let leave = () => undefined;
provide(core.DestroyRef, { onDestroy: (fn) => (leave = fn) });
const PT = { 'Divine Orb': 'Orbe Divino', 'Mirror of Kalandra': 'Espelho de Kalandra' };
provide(ConfigService, { config: () => ({ ui: { lang: 'pt-BR' } }) });
provide(DataService, { namesMode: () => 'pt', ptName: (en) => PT[en], gameName: (en) => PT[en] ?? en });
const web = '../renderer/src/web/';
const given = async (file, name) => {
  const Service = (await import(web + file))[name];
  provide(Service, new Service());
};
await given('i18n/i18n.ts', 'I18n');
await given('background/icons.service.ts', 'IconsService');
await given('lootfilter/lootfilter-icons.service.ts', 'LootfilterIconsService');
await given('lootfilter/lootfilter-notice.service.ts', 'LootfilterNoticeService');
await given('lootfilter/lootfilter-place.store.ts', 'LootfilterPlaceStore');
const { inject } = await import('@angular/core');
const { LootfilterNoticeService } = await import(web + 'lootfilter/lootfilter-notice.service.ts');
const { LootfilterState } = await import(web + 'lootfilter/lootfilter.state.ts');
// The player opens the tab (again).
const open = async () => {
  leave();
  const s = new LootfilterState();
  await s.start();
  return s;
};
const filterText = (name, body = SAMPLE) => body.replace('#name:Sample Filter', `#name:${name}`);
const tier = (s, name, type = 'currency') => s.findTier(type, name);
const settle = () => new Promise((r) => setTimeout(r));

// ---------- First visit ----------
let s = await open();
same([s.status().online, s.status().active, s.view(), s.error()], [[], null, null, ''], 'sem filtro online ainda: a tela abre sem erro');
fs.writeFileSync(path.join(online, 'aaa'), filterText('Meu Filtro'));
fs.writeFileSync(path.join(online, 'bbb'), filterText('Outro'));
await s.refresh();
same(s.status().online.map((f) => f.name), ['Meu Filtro', 'Outro'], '"Procurar de novo" acha os filtros que o jogo baixou');
await s.select('aaa');
same([s.view().name, s.current().id, tier(s, 't1').bases], ['Meu Filtro', 'currency', ['Divine Orb', 'Mirror of Kalandra']], 'escolher o filtro mostra os tiers dele');

// ---------- A change, and Apply ----------
await s.setVisibility(tier(s, 't3'), 'Hide');
same([tier(s, 't3').visibility, s.status().pending, s.groupChanges().get('currency'), fs.existsSync(local)], ['Hide', true, 1, false], 'esconder um tier fica guardado, e o arquivo do jogo só muda no Aplicar');
await s.apply();
const applied = fs.readFileSync(local, 'utf8');
ok(/^Hide # \$type->currency \$tier->t3/m.test(applied) && !/^#name:/m.test(applied), 'Aplicar grava a cópia com a mudança e sem o cabeçalho de filtro online');
same([chat, fs.readFileSync(path.join(online, 'aaa'), 'utf8') === filterText('Meu Filtro'), s.status().pending], [['/itemfilter GuiaDoExilado'], true, false], 'um clique manda uma mensagem só ao jogo, e o filtro online fica intacto');
ok(/já está usando/.test(s.toast()), 'e a tela diz que o jogo já está usando: ' + s.toast());
now += 5000;
game.focused = false;
await s.apply();
same([chat.length, /digite \/itemfilter GuiaDoExilado/.test(s.toast()), s.busy()], [1, true, false], 'com o jogo fechado: salva, não digita nada em outra janela e ensina o comando');
game.focused = true;
fs.rmSync(local);
fs.mkdirSync(path.join(local, 'x'), { recursive: true });
now += 5000;
await s.apply();
same([s.error(), chat.length, s.busy()], ['write-failed', 1, false], 'sem poder gravar o arquivo: avisa e não manda o jogo recarregar');
fs.rmSync(local, { recursive: true });

// ---------- Items ----------
s.query.set('orbe div');
same(s.shownHits().map((h) => [h.base, h.tier.tier]), [['Divine Orb', 't1']], 'a pesquisa acha pelo nome em português');
s.query.set('');
same(await s.addBase(tier(s, 't2'), ' espelho de kalandra '), true, 'item escrito em português é aceito');
same([tier(s, 't1').bases, tier(s, 't2').bases], [['Divine Orb'], ['Exalted Orb', 'Chaos Orb', 'Mirror of Kalandra']], 'e muda de tier em vez de ficar em dois');
answer = false;
same([await s.removeBase(tier(s, 't1'), 'Divine Orb'), tier(s, 't1').enabled, questions.length], [false, true, 1], 'tirar o último item pergunta antes, e Cancelar não muda nada');
answer = true;
same([await s.moveBase(tier(s, 't1'), 'Divine Orb', 'currency|t3'), tier(s, 't1').enabled, tier(s, 't3').bases.includes('Divine Orb')], [true, false, true], 'aceitar move o item e desliga o tier vazio, que não passa a pegar tudo');
same(s.moveTargets(tier(s, 't3'), 'Divine Orb').map((t) => t.tier), ['t2', 'trash'], 'tier desligado não aparece como destino');
s.dragging.set({ base: 'Regal Orb', from: tier(s, 't3') });
await s.dropOn(tier(s, 'exceptions', 'uniques'));
same([tier(s, 't3').bases.includes('Regal Orb'), s.dragging()], [true, null], 'soltar o item num tier de outra categoria não faz nada');
same([await s.addBase(tier(s, 't2'), 'Orbe Inventado'), tier(s, 't2').bases.length], [true, 3], 'nome que não existe no filtro não entra: quebraria o filtro no jogo');
const changes = s.view().intents.length;
await s.undo(changes - 1);
same([s.view().intents.length, tier(s, 't1').bases], [changes - 1, ['Divine Orb']], 'desfazer a última mudança liga o tier de volta com o item');
await s.removeBase(tier(s, 't1'), 'Divine Orb');
const emptied = tier(s, 't1').enabled;
await s.turnOn(tier(s, 't1'));
same([emptied, tier(s, 't1').enabled, tier(s, 't1').bases, s.view().intents.length], [false, true, ['Divine Orb'], changes - 1], '"Ligar" no tier que perdeu o último item liga ele com o item de volta');

// ---------- Look: a slider sends many values while the first one is being saved ----------
{
  const edits = [];
  s.api = { ...s.api, edit: (i) => (edits.push(i), app.lootfilter.edit(i)) };
  const target = { type: 'currency', tier: 't2' };
  const size = (v) => s.setLook([{ type: 'set-action', target, action: 'SetFontSize', values: [String(v)] }]);
  const color = s.setLook.bind(s, [{ type: 'set-action', target, action: 'SetTextColor', values: ['1', '2', '3', '255'] }]);
  const saved = await Promise.all([size(30), size(31), size(32), size(33), color(), size(34), size(35)]);
  same([saved.every(Boolean), tier(s, 't2').style.fontSize, tier(s, 't2').style.text, edits.length], [true, 35, [1, 2, 3, 255], 3], 'arrastar o tamanho da letra grava o último valor sem perder a cor, e sem um salvamento por passo');
  s.api = app.lootfilter;
  s.copyLook(tier(s, 't2'));
  await s.resetLook(tier(s, 't2'));
  same([tier(s, 't2').style.fontSize, tier(s, 't2').bases.length, s.lookClipboard().fontSize], [42, 3, 35], 'voltar a aparência original mantém os itens que você moveu e a aparência copiada');
}

// ---------- The online filter got a new version ----------
await s.apply();
fs.writeFileSync(path.join(online, 'aaa'), filterText('Meu Filtro').replace('"Orb of Augmentation" ', '').replace('#version:0.1', '#version:0.2'));
now += 20_000;
const notice = inject(LootfilterNoticeService);
notice.init();
for (const fn of shared.onGameFocused) fn();
await settle();
await settle();
same([notice.updateAvailable(), s.view().version, tier(s, 't3').visibility], [true, '0.2', 'Hide'], 'voltar ao jogo com uma versão nova: avisa, e as suas mudanças continuam nela');
now += 5000;
await s.apply();
same([notice.updateAvailable(), /Orb of Augmentation/.test(fs.readFileSync(local, 'utf8'))], [false, false], 'Aplicar usa a versão nova e o aviso some');
now += 5000;
chat.length = 0;
await s.fetchUpdate();
const first = s.toast();
await s.fetchUpdate();
same([chat, /Pedimos a versão nova/.test(first), /Espere 2 segundos/.test(s.toast())], [['/itemfilter Meu Filtro'], true, true], '"Buscar atualização" clicado duas vezes manda uma mensagem só');

leave();
fs.writeFileSync(path.join(online, 'aaa'), filterText('Meu Filtro').replace('#version:0.1', '#version:0.33'));
now += 20_000;
for (const fn of shared.onGameFocused) fn();
same(notice.updateAvailable(), true, 'com a tela fechada, a versão nova também avisa');
s = await open();

// ---------- Another filter, and back in the app ----------
const mine = s.view().intents.length;
await s.select('bbb');
same([s.view().name, s.view().intents, tier(s, 't3').visibility], ['Outro', [], 'Show'], 'outro filtro abre sem as mudanças do primeiro');
s.api = { ...s.api, view: async () => ({ error: 'unexpected' }) };
await s.select('aaa');
same([s.view(), s.error()], [null, 'unexpected'], 'filtro que não abre: avisa, sem mostrar os tiers do outro com o nome dele');
s.api = app.lootfilter;
await s.refresh();
await s.setVisibility(tier(s, 't2'), 'Hide');
s = await open();
same([s.view().name, s.view().intents.length], ['Meu Filtro', mine + 1], 'fechar e abrir a tela: o filtro e as mudanças continuam');
fs.renameSync(path.join(online, 'aaa'), path.join(online, 'ccc'));
await s.refresh();
same([s.status().active.file, s.view().intents.length], ['ccc', mine + 1], 'o jogo baixou o filtro em outro arquivo: as mudanças seguem o nome');
fs.writeFileSync(path.join(online, 'ccc'), filterText('Filtro Renomeado'));
await s.refresh();
same([s.view().name, s.view().intents.length], ['Filtro Renomeado', mine + 1], 'e, com outro nome no site, seguem o arquivo');
answer = false;
await s.resetAll();
same(s.view().intents.length, mine + 1, 'Cancelar em "Voltar tudo ao original" não apaga nada');
answer = true;
await s.resetGroup(s.current());
same([s.view().intents, tier(s, 't2').visibility], [[], 'Show'], 'voltar a categoria ao original apaga as mudanças dela');
fs.rmSync(path.join(online, 'ccc'));
await s.refresh();
same([s.status().active, s.status().activeMissing, s.view()], [null, true, null], 'o filtro sumiu da pasta: a tela pede para escolher outro, sem mostrar os tiers do antigo');

// ---------- Sounds ----------
fs.writeFileSync(path.join(gameDir, 'moeda.mp3'), Buffer.alloc(7));
fs.writeFileSync(path.join(gameDir, 'lento.wav'), Buffer.alloc(9));
await s.loadSounds();
same(s.sounds().custom, ['lento.wav', 'moeda.mp3'], 'os sons da pasta do filtro aparecem na lista');
let release;
const held = new Promise((r) => (release = r));
s.api = { ...s.api, sound: async (pick) => (pick.file === 'lento.wav' && (await held), app.lootfilter.sound(pick)) };
const slow = s.preview({ kind: 'custom', file: 'lento.wav' }, 100);
await s.preview({ kind: 'custom', file: 'moeda.mp3' }, 100);
release();
await slow;
same(played, ['som:7'], 'um som que demora a ler não corta o que você escolheu depois');
s.toast.set('');
await s.preview({ kind: 'custom', file: 'sumiu.mp3' }, 100);
ok(/não está mais na pasta/.test(s.toast()), 'som que sumiu da pasta avisa: ' + s.toast());
fs.writeFileSync(path.join(gameDir, 'sumiu.mp3'), Buffer.alloc(5));
await s.preview({ kind: 'custom', file: 'sumiu.mp3' }, 100);
same(played.at(-1), 'som:5', 'e toca quando o arquivo volta');
{
  const { LootfilterSoundComponent } = await import(web + 'lootfilter/lootfilter-sound.component.ts');
  provide(LootfilterState, s);
  const chosen = (file) => {
    const c = new LootfilterSoundComponent();
    c.tier.set({ ...tier(s, 't1'), style: { customSound: { file, volume: 300 } } });
    return c.options().find((o) => o.value === c.value())?.label;
  };
  same([chosen('Moeda.MP3'), chosen('moeda.mp3'), chosen('Outro.mp3')], ['Seu som: moeda.mp3', 'Seu som: moeda.mp3', 'Outro.mp3 (arquivo não encontrado)'], 'o som do tier aparece escolhido na lista, mesmo com maiúsculas diferentes das do arquivo');
}
leave();

done();
