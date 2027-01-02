// Usage: npm run test:tools (Macros, Alarms and Notes screens and the alarm card over the game, with the real components)
import { collector, installTsHarness, provide } from './fixtures/test-harness.mjs';
import { transpileTs } from './fixtures/transpile-hook.mjs';

const t = collector('ferramentas');
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) };
globalThis.window = globalThis;
const ticks = [];
globalThis.setInterval = (fn) => (ticks.push(fn), 0);
let asked = [];
let answer = true;
globalThis.confirm = (text) => {
  asked.push(text);
  return answer;
};

class ConfigService {}
class I18n {}
class IconsService {}
const ui = { '../ui/icon.component': { IconComponent: class {} }, '../ui/click-outside.directive': { ClickOutsideDirective: class {} }, '../ui/hotkey-field.component': { HotkeyFieldComponent: class {} } };
// The card over the game: what the main window sends to it and the buttons it sends back.
const overlay = { shown: null, ask: () => undefined, press: () => undefined };
const ninja = {};
const bridge = {
  price: { leagues: async () => ninja.leagues ?? { ok: true, data: { list: [{ id: 'Dawn' }, { id: 'Nova' }], suggested: 'Dawn' } }, ninja: async (...args) => ninja.answer(...args) },
  widgets: { sendState: (s) => (overlay.shown = s), onRequestState: (cb) => (overlay.ask = cb), onCommand: (cb) => (overlay.press = cb) },
};
installTsHarness({
  virtual: { '../background/config.service': { ConfigService }, '../i18n/i18n': { I18n, TPipe: class {} }, '../background/bridge': { bridge }, '../background/icons.service': { IconsService }, ...ui },
  only: { '../background/bridge': ['tools/widget-sync.service.ts', 'craft/craft-data.service.ts'] },
});
transpileTs();
const effects = [];
globalThis.__harnessModules['@angular/core'].effect = (fn) => (effects.push(fn), { destroy: () => undefined });
const { DestroyRef } = await import('@angular/core').catch(() => ({}));
const items = [
  { id: 'a', label: 'Hideout', command: '/hideout' },
  { id: 'b', label: 'Sair', command: '/exit' },
];
const cfg = { macros: { items } };
provide(ConfigService, { config: () => cfg, loaded: () => true, update: (fn) => Object.assign(cfg, fn(cfg)) });
provide(I18n, { t: (k, p) => k + (p?.name ? ':' + p.name : ''), lang: () => 'pt-BR', locale: () => 'pt-BR' });
if (DestroyRef) provide(DestroyRef, { onDestroy: () => undefined });

const web = '../renderer/src/web/';
const { ToolsService, nextAt } = await import(web + 'tools/tools.service.ts');
const { MacrosComponent } = await import(web + 'macros/macros.component.ts');
const { staysOnMacros, tabOf } = await import(web + 'tools/tool-tabs.ts');
const { NotesComponent } = await import(web + 'notes/notes.component.ts');
const { AlarmsComponent } = await import(web + 'alarms/alarms.component.ts');
const { WidgetSyncService } = await import(web + 'tools/widget-sync.service.ts');
const { amountText } = await import(web + 'live-search/live-view.ts');

// --- Macros: an edit is never lost without asking
{
  const m = new MacrosComponent();
  m.pick(items[0]);
  m.pick(items[1]);
  t.same([asked.length, m.editing()], [0, 'b'], 'sem mudança não pergunta');
  m.patch('label', 'Outro nome');
  m.pick(items[1]);
  t.same([asked.length, m.draft().label], [0, 'Outro nome'], 'clicar na macro já aberta não mexe na edição');
  answer = false;
  m.pick(items[0]);
  t.same([asked, m.editing(), m.draft().label], [['macros.discardConfirm:Sair'], 'b', 'Outro nome'], 'Cancelar mantém a edição');
  m.startNew();
  t.same([asked.length, m.editing()], [2, 'b'], 'Nova macro também pergunta');
  answer = true;
  m.pick(items[0]);
  t.same([m.editing(), m.draft().label], ['a', 'Hideout'], 'OK descarta e abre a outra');
  m.patch('label', 'Casa');
  asked = [];
  m.commit();
  m.pick(items[1]);
  t.same([asked.length, cfg.macros.items[0].label], [0, 'Casa'], 'depois de salvar não pergunta');
}

// --- Macros: the place in the list is the number that sends it
{
  cfg.macros = { items: ['Um', 'Dois', 'Três'].map((label, i) => ({ id: 'm' + (i + 1), label, command: '/cmd' + (i + 1) })) };
  const labels = () => cfg.macros.items.map((x) => x.label).join();
  const m = new MacrosComponent();
  m.startNew();
  m.patch('label', 'Quatro');
  m.patch('command', '/cmd4');
  m.commit();
  const added = labels();
  m.move(1, -1);
  const up = labels();
  m.move(0, -1);
  m.move(2, 1);
  t.same([added, up, labels()], ['Um,Dois,Três,Quatro', 'Dois,Um,Três,Quatro', 'Dois,Um,Quatro,Três'], 'macro nova entra no fim, e as setas movem para o lado delas');
  m.remove('m1');
  m.remove('m2');
  const asking = labels();
  m.remove('m2');
  t.same([asking, labels()], ['Dois,Um,Quatro,Três', 'Um,Quatro,Três'], 'apagar pergunta antes, e só apaga a macro clicada duas vezes');
}

// --- Tools: which changes of screen leave the Macros tab
{
  const stays = (tab, url = '/ferramentas' + (tab ? '?tab=' + tab : '')) => staysOnMacros(url, tab);
  t.same([stays(null), stays('macros'), stays('nada')], [true, true, true], 'ficar em Macros não pergunta');
  t.same([stays('craft'), stays(null, '/campanha'), stays('macros', '/regex?tab=macros')], [false, false, false], 'outra aba ou outra tela pergunta');
  t.same([tabOf('notes'), tabOf('pob')], ['notes', 'macros'], 'aba desconhecida abre Macros');
}

// --- Notes
{
  const tools = new ToolsService();
  provide(ToolsService, tools);
  const n = new NotesComponent();
  const first = tools.addNote({ icon: 'target', title: 'Objetivos da liga', text: '', tasks: ['Comprar uma arma melhor'] });
  const second = tools.addNote({ icon: 'edit', title: 'Outra', text: 'texto livre', tasks: [] });
  const found = (q) => {
    n.search.set(q);
    const ids = n.shown().map((x) => x.id);
    n.search.set('');
    return ids;
  };
  t.same(found('ARMA melhor'), [first], 'a pesquisa olha as tarefas');
  t.same(found('livre'), [second], 'e continua olhando o texto');
  t.same(found('nada disso'), [], 'sem resultado');
  const note = (id) => tools.notes().find((x) => x.id === id);
  n.selected.set(first);
  n.setTaskDraft(note(first), 'meta da primeira');
  t.same([n.taskDraft(note(second)), n.taskDraft(note(first))], ['', 'meta da primeira'], 'a tarefa em digitação fica na nota dela');
  n.addTask(note(second));
  t.same(note(second).tasks.length, 0, 'Enter na outra nota não grava nada');
  n.addTask(note(first));
  t.same([note(first).tasks.at(-1).text, n.taskDraft(note(first))], ['meta da primeira', ''], 'grava na nota certa e limpa o campo');
  // Changing a task's text: the field saves on Enter and on losing focus, once.
  const [task] = note(first).tasks;
  tools.toggleTask(first, task.id);
  const typed = (id, value) => (n.editTask(id), n.saveTask(note(first), id, { target: { value } }));
  typed(task.id, ' Arma com 60% ');
  n.saveTask(note(first), task.id, { target: { value: 'de novo' } });
  t.same(note(first).tasks[0], { ...task, text: 'Arma com 60%', done: true }, 'mudar o texto da tarefa: fica no lugar e continua marcada');
  typed(task.id, '   ');
  t.same(note(first).tasks[0].text, 'Arma com 60%', 'mudar o texto da tarefa: vazio não muda nada');
}

// --- Alarms
{
  const tools = new ToolsService();
  provide(ToolsService, tools);
  const a = new AlarmsComponent();
  a.editPreset(tools.presets()[0]);
  a.setDraftMin(50000);
  a.savePreset();
  t.same(tools.presets()[0].secs, 999 * 60, 'alarme salvo: até 999 min, como no alarme novo');
  a.editPreset(tools.presets()[0]);
  a.setDraftMin('');
  t.same(a.draft().min, null, 'campo vazio continua vazio enquanto a pessoa digita');
  a.savePreset();
  t.same(tools.presets()[0].secs, 999 * 60, 'salvo vazio: fica o tempo que já estava');
  const rename = (preset, edit) => {
    tools.savePreset({ label: '', icon: 'hourglass', ...preset });
    a.editPreset(tools.presets().at(-1));
    edit();
    a.savePreset();
    return tools.presets().at(-1).label;
  };
  t.same(
    [rename({ secs: 600 }, () => a.setDraftMin(40)), rename({ secs: 60, at: 900 }, () => a.draftAtHour(21)), rename({ secs: 600 }, () => a.patchDraft({ label: 'Chá', min: 5 }))],
    ['40:00', '21:00', 'Chá'],
    'alarme salvo sem nome: o nome acompanha o tempo novo; nome digitado fica',
  );
  const field = (value, max) => {
    const target = { value };
    a.fixField({ target }, max);
    return target.value;
  };
  t.same([field('99999', 999), field('-5', 999), field('77', 59), field('05', 59), field('', 59), field('999', 999)], ['999', '0', '59', '05', '', '999'], 'o campo mostra o número que vale');

  for (let i = 0; i < 4; i++) tools.addAlarm(60_000 * (i + 1), 'alarme ' + (i + 1));
  tools.alarms.update((l) => l.map((x, i) => (i === 3 ? { ...x, state: 'ringing', endsAt: null, left: 0 } : x)));
  t.same(tools.hudAlarms().map((x) => [x.label, x.ringing]), [['alarme 4', true], ['alarme 1', false], ['alarme 2', false]], 'HUD: o quarto alarme tocando aparece');

  const [last] = tools.alarms().slice(-1);
  const now = () => tools.alarms().find((x) => x.id === last.id);
  tools.snoozeAlarm(last.id);
  t.same([now().left, now().total, Math.round(a.pct(now()))], [300_000, 240_000, 0], '"Mais 5 min" conta 5 minutos e guarda a duração do alarme');
  tools.restartAlarm(last.id);
  t.same([now().left, Math.round(a.pct(now()))], [240_000, 0], 'recomeçar volta para a duração original');
  tools.addAlarmAt(0, 'pela hora');
  const [clock] = tools.alarms().slice(-1);
  tools.snoozeAlarm(clock.id);
  tools.restartAlarm(clock.id);
  t.same(tools.alarms().slice(-1)[0].left, 300_000, 'alarme pela hora recomeça com os 5 minutos');
}

// --- Alarms: how much of the time has passed, on the screen and on the card over the game
{
  const tools = new ToolsService();
  provide(ToolsService, tools);
  tools.alarms.set([]);
  const screen = new AlarmsComponent();
  new WidgetSyncService();
  tools.addAlarm(240_000, 'chá');
  const alarm = () => tools.alarms()[0];
  const passed = () => {
    overlay.ask();
    return [Math.round(screen.pct(alarm())), overlay.shown.alarms[0].pct];
  };
  const leaves = (ms) => tools.now.set(alarm().endsAt - ms);
  leaves(60_000);
  t.same(passed(), [75, 75], 'alarme de 4 min com 1 min pela frente: três quartos do círculo');
  tools.alarms.update((l) => l.map((x) => ({ ...x, state: 'ringing', endsAt: null, left: 0 })));
  t.same(passed(), [100, 100], 'tocando: círculo completo');
  // Regression: the 5 minutes were measured against the 4 of the alarm, so the circle started below zero.
  overlay.press({ type: 'alarm-snooze', id: alarm().id });
  t.same(passed(), [0, 0], '"Mais 5 min" num alarme de 4 min começa o círculo do zero');
  leaves(150_000);
  t.same(passed(), [50, 50], 'metade dos 5 minutos a mais: metade do círculo');
  overlay.press({ type: 'alarm-restart', id: alarm().id });
  leaves(120_000);
  t.same(passed(), [50, 50], 'recomeçar volta a contar pelos 4 minutos do alarme');
  const name = () => {
    overlay.ask();
    return overlay.shown.alarms[0].label;
  };
  tools.alarms.set([]);
  tools.addAlarm(900_000, '');
  t.same(name(), '15:00', 'alarme sem nome mostra a duração');
  tools.alarms.set([]);
  tools.addAlarmAt(19 * 60, '');
  t.same(name(), 'tools.alarm1', 'pela hora e sem nome: não mostra quanto faltava quando foi criado');
  tools.alarms.update((l) => l.map((x) => ({ ...x, state: 'ringing', endsAt: null, left: 0 })));
  t.same(name(), 'tools.alarm1', 'nem quando toca');
}

// --- Alarms: nothing else is counting, so the clock of the screen stopped when the alarm did
{
  const tools = new ToolsService();
  tools.alarms.set([]);
  const realNow = Date.now;
  let time = realNow();
  Date.now = () => time;
  tools.addAlarm(300_000, 'poção');
  const [{ id }] = tools.alarms();
  time += 60_000;
  tools.pauseAlarm(id);
  time += 600_000;
  // Regression: the time left jumped up by the ten minutes of the pause until the next tick.
  tools.resumeAlarm(id);
  t.same(tools.hudAlarms()[0], { label: 'poção', time: '04:00', ringing: false, paused: false }, 'alarme parado por 10 minutos continua dos 4 que faltavam');
  tools.pauseAlarm(id);
  time += 600_000;
  tools.restartAlarm(id);
  t.same(tools.hudAlarms()[0].time, '05:00', 'e recomeçar mostra os 5 minutos inteiros');
  Date.now = realNow;
}

// --- Alarms and notes: the app is closed and opened again
{
  store.clear();
  const realNow = Date.now;
  const at = (hour, day = 10) => new Date(2026, 5, day, hour).getTime();
  let time = at(10);
  Date.now = () => time;
  const tools = new ToolsService();
  const save = effects.at(-1);
  tools.addNote({ icon: 'edit', title: 'Compras', text: 'Runas', tasks: ['Anel'] });
  tools.savePreset({ label: 'Chefe', secs: 90, icon: 'flame' });
  tools.addAlarm(60_000, 'chá');
  save();
  const next = new ToolsService();
  const tick = ticks.at(-1);
  const [note] = next.notes();
  const [alarm] = next.alarms();
  t.same(
    [note?.title, note?.text, note?.tasks[0].text, next.presets().at(-1).label, alarm?.label, alarm?.endsAt - time],
    ['Compras', 'Runas', 'Anel', 'Chefe', 'chá', 60_000],
    'fechar e abrir o app: a nota, o alarme salvo e o que está contando continuam lá',
  );
  const state = (service) => service.alarms()[0]?.state;
  time += 59_000;
  tick();
  t.same(state(next), 'running', 'alarme de 1 min: antes da hora continua contando');
  time += 2_000;
  tick();
  t.same(state(next), 'ringing', 'alarme de 1 min: toca na hora');
  t.same(state(new ToolsService()), 'ringing', 'alarme que venceu com o app fechado: toca ao abrir');

  const eight = (now) => nextAt(8 * 60, now).endsAt;
  t.same([eight(at(10)), eight(at(8)), eight(at(7))], [at(8, 11), at(8, 11), at(8)], 'alarme das 08:00: depois dessa hora fica para amanhã, antes dela é hoje');
  Date.now = realNow;
}

// --- Crafting prices: the league is changed in Settings while a category waits to be asked again
{
  provide(IconsService, { load: async () => undefined, get: () => '' });
  cfg.price = { league: 'Dawn' };
  const waits = [];
  const realTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms) => (ms ? waits.push([fn, ms]) : realTimeout(fn));
  const settle = () => new Promise((r) => realTimeout(r));
  let busy = true;
  let retry = 10;
  let asks = 0;
  ninja.answer = async (league, kind) => {
    asks++;
    if (kind === 'Essences' && busy) return { ok: false, error: 'limite', retry };
    const value = league === 'Dawn' ? 1 : 3;
    return { ok: true, data: { rates: { exalted: 100 }, lines: { [kind]: { name: kind === 'Currency' ? 'Chaos Orb' : kind, value, image: '' } } } };
  };
  const { answer } = ninja;
  const { CraftDataService } = await import(web + 'craft/craft-data.service.ts');
  const craft = new CraftDataService();
  craft.loadPrices();
  await settle();
  t.same([craft.info1('Chaos Orb').ex, waits[0][1], store.has('gde.craft.prices.v1')], [100, 10_000, false], 'crafting: mostra os preços que já chegaram e espera o tempo que o site pediu');
  const once = asks;
  busy = false;
  cfg.price = { league: 'Nova' };
  craft.loadPrices();
  await settle();
  t.same(asks, once, 'abrir o Craft de novo durante a espera não pede tudo outra vez');
  waits[0][0]();
  await settle();
  // Regression: the prices of the old league stayed on screen until the next visit.
  t.same([craft.info1('Chaos Orb').ex, craft.pricesLoading(), JSON.parse(store.get('gde.craft.prices.v1')).league], [300, false, 'Nova'], 'trocar a liga nas Configurações durante a espera: os preços são os da liga nova');
  // Saved prices are of Nova; the player now follows another league and the site does not answer.
  ninja.answer = async () => ({ ok: false, error: 'fora' });
  const stale = [];
  for (const [league, leagues] of [['Dawn', { ok: false, error: 'sem internet' }], ['', undefined]]) {
    cfg.price = { league };
    ninja.leagues = leagues;
    const next = new CraftDataService();
    const saved = next.info1('Chaos Orb').ex;
    next.loadPrices();
    await settle();
    stale.push([saved, next.info1('Chaos Orb').ex]);
  }
  t.same(stale, [[300, null], [300, null]], 'preços guardados de outra liga somem mesmo sem resposta do site');
  ninja.answer = answer;
  cfg.price = { league: 'Nova' };
  retry = 600;
  const visit = async (stillBusy) => {
    store.clear();
    busy = true;
    const next = new CraftDataService();
    next.loadPrices();
    await settle();
    busy = stillBusy;
    const [ask, wait] = waits.at(-1);
    ask();
    await settle();
    return [next.info1('Essences')?.ex, store.has('gde.craft.prices.v1'), wait];
  };
  t.same([await visit(false), await visit(true)], [[300, true, 15_000], [undefined, false, 15_000]], 'a categoria que falhou é pedida de novo, em até 15 s; se não vier, nada fica guardado e a próxima visita pergunta outra vez');
  globalThis.setTimeout = realTimeout;
}

// --- Live search prices
t.same([amountText(7.5, 'pt-BR'), amountText(7.5, 'en-US'), amountText(1500, 'pt-BR'), amountText(0.0125, 'pt-BR')], ['7,5', '7.5', '1500', '0,0125'], 'preço no formato do idioma');

t.done();
