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
const lootfilter = ['ipc', 'store', 'paths', 'parser', 'intents', 'changes', 'view', 'overrides', 'landing'].map((n) => `lootfilter/${n === 'ipc' ? 'lootfilter' : 'filter'}-${n}.cjs`);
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
const PT = { 'Divine Orb': 'Orbe Divino', 'Mirror of Kalandra': 'Espelho de Kalandra', 'Vaal Gloves': 'Luvas Vaal', 'Vaal Mitts': 'Luvas Vaal' };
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

// ---------- A tier with Continue only decorates: hiding it would not hide its items ----------
{
  const decor = (name) => tier(s, name, 'decorators->rare');
  const before = s.view().intents.length;
  await s.setVisibility(decor('border'), 'Hide');
  const off = [decor('border').enabled, decor('border').visibility, s.view().intents.at(-1).type];
  await s.setVisibility(decor('border'), 'Show');
  same([off, decor('border').enabled, s.view().intents.length], [[false, 'Show', 'set-enabled'], true, before], 'desmarcar um destaque desliga ele no filtro, e marcar de novo não deixa mudança');
  // As an older version saved it.
  await app.lootfilter.edit({ type: 'set-visibility', target: { type: 'decorators->rare', tier: 'border' }, visibility: 'Hide' });
  await s.refresh();
  const old = [decor('border').visibility, s.view().intents.length];
  await s.setVisibility(decor('border'), 'Show');
  same([old, decor('border').visibility, s.view().intents.length], [['Hide', before + 1], 'Show', before], 'destaque escondido por uma versão antiga: marcar de novo desfaz a mudança');
  await s.setVisibility(decor('large'), 'Show');
  const on = decor('large').enabled;
  await s.setVisibility(decor('large'), 'Hide');
  same([on, decor('large').enabled, s.view().intents.length], [true, false, before], 'destaque que vem desligado no filtro liga e desliga na mesma caixa');
}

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
// The rechecks after the click, with the same file in the folder.
const waiting = s.status().inGame;
for (const { fn } of later.filter((t) => [3000, 8000, 15000].includes(t.ms))) fn();
await settle();
same([waiting, s.status().inGame, s.status().updateAvailable, chat.length], ['copy', 'original', false, 1], 'versão nova não veio: a tela passa a dizer que o jogo ficou com o filtro original, sem mandar outra mensagem');
await s.apply();
same(s.status().inGame, 'copy', 'e Aplicar volta ao seu filtro');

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
{
  const asked = [];
  s.api = Object.fromEntries(Object.entries(app.lootfilter).map(([name, fn]) => [name, (...args) => (asked.push(name), fn(...args))]));
  for (const file of ['bbb', 'aaa']) await s.select(file);
  same(asked, ['select', 'view', 'select', 'view'], 'escolher o filtro só lê: nada é mudado nem aplicado');
  s.api = app.lootfilter;
}
s = await open();
same([s.view().name, s.view().intents.length], ['Meu Filtro', mine + 1], 'fechar e abrir a tela: o filtro e as mudanças continuam');
fs.renameSync(path.join(online, 'aaa'), path.join(online, 'ccc'));
await s.refresh();
same([s.status().active.file, s.view().intents.length], ['ccc', mine + 1], 'o jogo baixou o filtro em outro arquivo: as mudanças seguem o nome');
fs.writeFileSync(path.join(online, 'ccc'), filterText('Filtro Renomeado'));
await s.refresh();
same([s.view().name, s.view().intents.length], ['Filtro Renomeado', mine + 1], 'e, com outro nome no site, seguem o arquivo');

// ---------- The changes of one filter in another ----------
{
  const kept = s.view().intents;
  same([s.view().bring, s.offerBring()], [null, false], 'filtro com mudanças: nada a oferecer');
  await s.select('bbb');
  same([s.view().bring.name, s.view().bring.total, s.offerBring()], ['Filtro Renomeado', kept.length, true], 'trocar para um filtro sem mudanças oferece as do outro');
  const refused = await app.lootfilter.bring('Não existe');
  same([refused, s.view().intents], [{ error: 'invalid' }, []], 'um nome que não existe não traz nada');
  await s.bring();
  const brought = s.view().intents;
  ok(brought.length > 0 && brought.length <= kept.length && !s.unresolved().size, `as mudanças que cabem vêm (${brought.length} de ${kept.length})`);
  ok(/O outro continua como estava/.test(s.toast()), 'e a tela diz que o outro filtro não mudou: ' + s.toast());
  same([s.view().bring, await app.lootfilter.bring('Filtro Renomeado')], [null, { error: 'invalid' }], 'depois disso não oferece de novo, nem mistura duas listas');
  await s.resetAll();
  await s.select('ccc');
  same(s.view().intents, kept, 'e o primeiro filtro continua com todas as mudanças dele');
}

// ---------- Where an item goes when it leaves a tier ----------
{
  const ladder = `${filterText('Escada').split('\n').slice(0, 4).join('\n')}

Show # $type->currency $tier->c
	Class == "Stackable Currency"
	BaseType == "Exalted Orb" "Divine Orb" "Vaal Orb"

Hide # $type->currency $tier->exhide
	Class == "Stackable Currency"
	BaseType == "Exalted Orb"

Show # $type->currency $tier->restex
	Class == "Stackable Currency"
`;
  fs.writeFileSync(path.join(online, 'ddd'), ladder);
  await s.refresh();
  await s.select('ddd');
  s.offerBring.set(false);
  await s.removeBase(tier(s, 'c'), 'Exalted Orb');
  same(s.toast(), 'Exalted Orb: agora fica escondido na maior parte das vezes, pela regra "Restante".', 'tirar um item que o filtro esconde mais abaixo: a tela avisa que ele some do jogo');
  await s.removeBase(tier(s, 'c'), 'Divine Orb');
  same(s.toast(), 'Orbe Divino: agora usa a regra "Fora da lista".', 'e avisa quando ele passa a usar o visual de item fora da lista');
  same([0, 1, 9].map((n) => s.landingText(n)), ['agora fica escondido na maior parte das vezes, pela regra "Restante".', 'agora usa a regra "Fora da lista".', ''], 'o mesmo texto fica em "Minhas mudanças"');
  await s.resetAll();
  await s.select('ccc');
}
answer = false;
await s.resetAll();
same(s.view().intents.length, mine + 1, 'Cancelar em "Voltar tudo ao original" não apaga nada');
answer = true;
await s.setVisibility(tier(s, 'exceptions', 'uniques'), 'Hide');
await s.resetGroup(s.current());
same([s.view().intents.map((i) => i.target.type), tier(s, 't2').visibility, tier(s, 'exceptions', 'uniques').visibility], [['uniques'], 'Show', 'Hide'], 'voltar a categoria ao original apaga só as mudanças dela');
fs.rmSync(path.join(online, 'ccc'));
await s.refresh();
same([s.status().active, s.status().activeMissing, s.view()], [null, true, null], 'o filtro sumiu da pasta: a tela pede para escolher outro, sem mostrar os tiers do antigo');

// ---------- A patch took an item out of the filter ----------
await s.select('bbb');
await s.moveBase(tier(s, 't3'), 'Regal Orb', 'currency|t2');
const offered = s.baseNamesFor(tier(s, 't1')).includes('Regal Orb');
fs.writeFileSync(path.join(online, 'bbb'), filterText('Outro').replace(' "Regal Orb"', ''));
await s.refresh();
same([offered, s.unresolved().get(0), s.baseNamesFor(tier(s, 't1')).includes('Regal Orb')], [true, 'base-gone', false], 'item que saiu do filtro: a mudança fica marcada em Suas mudanças, e "Adicionar item" não oferece mais ele');
now += 5000;
await s.apply();
same([/Regal Orb/.test(fs.readFileSync(local, 'utf8')), /1 mudança\(s\) não couberam/.test(s.toast())], [false, true], 'e Aplicar não grava o nome que o jogo recusaria, avisando que a mudança não coube');

// ---------- A copy further down that the game never reaches ----------
{
  await s.resetAll();
  const uncut = (id, rule, gem = 'Skill') => `Show # $type->gems $tier->${id}\n\tAreaLevel ${rule}\n\tBaseType == "Uncut ${gem} Gem"\n\n`;
  fs.writeFileSync(path.join(online, 'bbb'), filterText('Outro').replace('"Scroll of Wisdom"', '"Scroll of Wisdom" "Chaos Orb"').replace('Show # $type->uniques', uncut('top', '>= 80', 'Spirit') + uncut('low', '<= 64') + uncut('high', '>= 65') + 'Show # $type->uniques'));
  await s.refresh();
  const found = (q) => (s.query.set(q), s.shownHits().map((h) => h.tier.tier));
  const first = found('chaos orb');
  await s.moveBase(tier(s, 'trash'), 'Chaos Orb', 'currency|t3');
  same([first, tier(s, 't2').bases.includes('Chaos Orb'), found('chaos orb')], [['t2'], false, ['t3']], 'item repetido no tier que esconde o resto: a pesquisa mostra só o que vale, e mover a cópia de baixo tira ele do tier de cima');
  same(await s.moveBase(tier(s, 'trash'), 'Chaos Orb', 'currency|t3'), false, 'mover a cópia para onde o item já está não cria mudança');
  await s.removeBase(tier(s, 't3'), 'Chaos Orb');
  same(found('chaos orb'), ['trash'], 'sem o tier de cima, a cópia passa a valer e aparece');
  const both = found('uncut skill');
  await s.moveBase(tier(s, 'high', 'gems'), 'Uncut Skill Gem', 'gems|top');
  same([both, found('uncut skill')], [['low', 'high'], ['top', 'low']], 'tiers com regras diferentes pegam drops diferentes: os dois aparecem, e mover um não mexe no outro');
  s.query.set('');
}

// ---------- Two bases with the same Portuguese name ----------
{
  await s.resetAll();
  const gloves = (id, list) => `Show # $type->endgame->normalcraft->any $tier->${id}\n\tRarity Normal\n\tBaseType ${list}\n\n`;
  fs.writeFileSync(path.join(online, 'bbb'), filterText('Outro').replace('Show # $type->uniques', gloves('best', '"Vaal Gloves" "Vaal Mitts"') + gloves('good', '"Plate Belt"') + 'Show # $type->uniques'));
  await s.refresh();
  s.query.set('luvas vaal');
  same(s.shownHits().map((h) => s.displayName(h.base)), ['Luvas Vaal (Vaal Gloves)', 'Luvas Vaal (Vaal Mitts)'], 'nome igual em português: o inglês entre parênteses separa os dois');
  s.query.set('');
  const good = () => tier(s, 'good', 'endgame->normalcraft->any');
  const best = () => tier(s, 'best', 'endgame->normalcraft->any');
  await s.removeBase(best(), 'Vaal Mitts');
  same([best().bases, s.baseNamesFor(best()).filter((n) => n.startsWith('Luvas')), s.displayName('Vaal Gloves')], [['Vaal Gloves'], ['Luvas Vaal (Vaal Gloves)', 'Luvas Vaal (Vaal Mitts)'], 'Luvas Vaal (Vaal Gloves)'], 'um deles tirado: a caixa ainda diz qual é qual');
  await s.addBase(best(), 'Luvas Vaal (Vaal Mitts)');
  const offered = s.baseNamesFor(good()).filter((n) => n.startsWith('Luvas'));
  for (const name of offered) await s.addBase(good(), name);
  same([offered.length, good().bases], [2, ['Plate Belt', 'Vaal Gloves', 'Vaal Mitts']], 'e os dois entram pelo nome que a caixa sugere');
}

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
