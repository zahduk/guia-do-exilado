// Usage: npm run test:search-accents
// Every search box of these screens, in Portuguese: a word typed without its accent finds the same as with it.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, collector, installTsHarness, provide, signal } from './fixtures/test-harness.mjs';
import { transpileTs } from './fixtures/transpile-hook.mjs';

const { ok, same, done } = collector('busca sem acento');
const web = '../renderer/src/web/';
const names = (...list) => Object.fromEntries(list.map((n) => [n, class {}]));
const services = {
  '../background/config.service': names('ConfigService'),
  '../background/data.service': names('DataService'),
  '../background/icons.service': names('IconsService'),
  '../i18n/i18n': names('I18n', 'TPipe'),
  '../tools/tools.service': { ...names('ToolsService'), noteTemplates: () => [] },
  './craft.state': { CraftState: class { static group = (list, keyOf) => [...Map.groupBy(list, keyOf)].map(([key, l]) => ({ key, list: l })); }, MAX_HISTORY: 1 },
  './map-info.service': names('MapInfoService'),
  './map-tracker.service': names('MapTrackerService'),
  './maps.state': names('MapsState'),
  './patrimony.service': names('PatrimonyService'),
  './regex.state': names('RegexState'),
  '../price-check.state': names('PriceCheckState'),
  '../trade/price-data.service': names('PriceDataService'),
  '../game-text.service': names('GamePipe', 'GameTextService'),
};
installTsHarness({
  virtual: {
    ...services,
    '@angular/common': names('NgTemplateOutlet'),
    '../../i18n/i18n': services['../i18n/i18n'],
    '../text-focus': { startTyping: () => undefined, stopTyping: () => undefined },
    '../ui/icon.component': names('IconComponent'),
    './icon.component': names('IconComponent'),
    '../ui/click-outside.directive': names('ClickOutsideDirective'),
    '../../ui/click-outside.directive': names('ClickOutsideDirective'),
    './craft-price.component': names('CraftPriceComponent'),
    './maps-panel.component': names('MapsPanelComponent'),
    './trimmed-icon.directive': names('TrimmedIconDirective'),
  },
});
transpileTs();
const core = globalThis.__harnessModules['@angular/core'];
Object.assign(core, names('Injector'), { HostListener: () => () => undefined, afterNextRender: () => undefined });
const give = (file, name, value) => provide(services[file][name], value);
const load = async (file, name) => (await import(`${web}${file}.ts`))[name];

give('../i18n/i18n', 'I18n', { t: (k) => k, lang: () => 'pt-BR', locale: () => 'pt-BR' });
provide(core.DestroyRef, { onDestroy: () => undefined });
provide(core.ElementRef, { nativeElement: {} });
provide(core.Injector, {});

// `find(text)` = the names on the screen after typing it; `other` = something that must not be there.
function check(screen, find, typed, plain, other) {
  const want = find(typed);
  ok(want.length && !want.includes(other), `${screen}: "${typed}" acha ${JSON.stringify(want)}`);
  same(find(plain), want, `${screen}: "${plain}" acha o mesmo que "${typed}"`);
  same(find(plain.toUpperCase()), want, `${screen}: "${plain.toUpperCase()}" também`);
}

{
  const select = new (await load('ui/select.component', 'SelectComponent'))();
  select.options.set(['Arcos', 'Bastões', 'Cajados', 'Luvas', 'Varinhas'].map((label) => ({ value: label, label })));
  const find = (q) => (select.onQuery(q), select.shown().map((o) => o.label));
  check('lista de escolha', find, 'bastões', 'bastoes', 'Arcos');
  same(find('Luvás'), ['Luvas'], 'lista de escolha: acento a mais também não atrapalha');
}

{
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/public/data/craft/Bows.json'), 'utf8'));
  const { CURRENCIES, essenceMaterials } = await import(web + 'craft/craft-engine.ts');
  const PT = { 'Essence of Abrasion': 'Essência de Abrasão', 'Chaos Orb': 'Orbe do Caos', 'Orb of Transmutation': 'Orbe da Transmutação', 'Lesser Essence of Abrasion': 'Essência Menor de Abrasão' };
  const base = { slug: data.slug, base: data.bases.at(-1), ilvl: 82, rarity: 'normal', mods: [], sockets: 0, socketed: [] };
  const query = signal('');
  const state = {
    query,
    matQuery: query,
    matTab: () => 'all',
    onlyUsable: () => false,
    blocked: () => new Set(),
    lang: () => 'pt',
    item: () => base,
    data: () => data,
    sel: () => null,
    omens: () => [],
    tm: () => new Map(),
    open: signal(new Set()),
    icon: () => '',
    shown: (n) => PT[n] ?? n,
    rowText: (r) => r.pt ?? r.en,
    tierLabel: () => '',
    essenceMats: () => essenceMaterials(data),
    alloyMats: () => [],
    socketMats: () => [],
    bones: () => [],
    marks: () => [],
    emotions: () => [],
    catalysts: () => [],
    currencies: () => CURRENCIES,
  };
  give('./craft.state', 'CraftState', state);
  const pool = new (await load('craft/craft-pool.component', 'CraftPoolComponent'))();
  const of = (list) => (q) => (query.set(q), list());
  check('craft, mods da base', of(() => pool.poolShown().map((g) => g.fam)), 'dano físico', 'dano fisico', 'IncreasedAttackSpeed');
  check('craft, essências', of(() => pool.essenceList().map((g) => g.name)), 'essência de abrasão', 'essencia de abrasao', 'Essence of Haste');
  check('craft, outras origens', of(() => pool.otherList().flatMap((s) => s.rows.map((r) => r.text))), 'físico', 'fisico', '');
  const mats = new (await load('craft/craft-materials.component', 'CraftMaterialsComponent'))();
  check('craft, moedas', of(() => mats.sections().flatMap((s) => s.groups.map((g) => g.key))), 'transmutação', 'transmutacao', 'chaos');
}

{
  const speed = signal(0);
  give('./regex.state', 'RegexState', { modQuery: signal(''), classes: () => new Set(), isOn: () => false, moveSpeed: speed });
  const mods = new (await load('stash-search/regex-vendor-mods.component', 'RegexVendorModsComponent'))();
  check('regex do vendedor', (q) => (mods.state.modQuery.set(q), mods.modsFiltered().flatMap((g) => g.options.map((o) => o.id))), 'crítico', 'critico', 'life');
  const found = (q) => (mods.state.modQuery.set(q), mods.modsFiltered().flatMap((g) => g.options.map((o) => `${g.id}:${o.id}`)));
  same(found('resistência'), ['fire', 'cold', 'light', 'chaos', 'allres'].map((id) => 'res:' + id), 'regex do vendedor: o nome do grupo também acha');
  same([found('resistência a fogo'), found('fire resistance')], [['res:fire'], ['res:fire']], 'regex do vendedor: grupo e modificador na mesma busca');
  same(found('vida'), ['defmods:life'], 'regex do vendedor: grupo com um modificador achado mostra só ele');
  const findsSame = (typed, official) => ok(found(typed).length > 0 && found(official).every((id) => found(typed).includes(id)), `regex do vendedor: "${typed}" acha o mesmo que "${official}"`);
  for (const [typed, official] of [['gelo', 'frio'], ['raio', 'elétric'], ['feitiço', 'mágic'], ['feitiços', 'magia'], ['Soquete', 'encaixe']]) findsSame(typed, official);
  const move = (q) => (mods.state.modQuery.set(q), mods.moveShown());
  same(['', 'velocidade de mov', 'MOVIMENTO', 'movement', 'movement speed', 'vida'].map(move), [true, true, true, true, true, false], 'regex do vendedor: velocidade de movimento aparece na busca nos dois idiomas');
  mods.onlyMarked.set(true);
  same([move('movimento'), (speed.set(30), move('movimento')), move('vida')], [false, true, false], 'regex do vendedor: em Marcados só aparece com um valor escolhido');
}

{
  const row = (id, label, example = '') => ({ id, label, example, type: 'monsters', mark: '', legacy: false });
  give('./maps.state', 'MapsState', { rows: () => [row('crit', 'Chance de acerto crítico'), row('phys', 'Dano extra', 'Monstros causam 20% de dano físico adicional'), row('fast', 'Velocidade')] });
  give('./map-info.service', 'MapInfoService', { names: (id) => (id === 'fast' ? 'Monstros velozes / Fast monsters' : '') });
  const maps = new (await load('map-check/maps-editor.component', 'MapsEditorComponent'))();
  const find = (q) => (maps.query.set(q), maps.groups().flatMap((g) => g.rows.map((r) => r.id)));
  check('regex de mapas, nome', find, 'crítico', 'critico', 'fast');
  same([find('velozes'), find('fast mon')], [['fast'], ['fast']], 'regex de mapas: acha nos dois idiomas');
  check('regex de mapas, texto do jogo', find, 'físico', 'fisico', 'fast');
}

{
  const item = (name, tab) => ({ name, tab, qty: 1, price: 1, icon: '', unique: false, cat: 'Currency' });
  const items = [item('Greater Essence', 'Loja'), item('Divine Orb', 'Loja'), item('Chaos Orb', 'Promoção')];
  give('../background/data.service', 'DataService', { gameName: (n) => (n === 'Greater Essence' ? 'Essência Maior' : n) });
  give('../background/config.service', 'ConfigService', {});
  give('../background/icons.service', 'IconsService', { load: async () => {}, get: () => '' });
  give('./patrimony.service', 'PatrimonyService', { state: signal({ account: '', readyAt: 0, saved: { items, off: [], history: [], at: 0 } }), progress: signal(null), reading: signal(false), error: signal(null), query: signal(''), showUnpriced: signal(true), kind: signal(''), tab: signal(''), load: async () => {}, clearError() {} });
  const stash = new (await load('patrimony/patrimony.component', 'PatrimonyComponent'))();
  const find = (q) => (stash.query.set(q), stash.rows().map((it) => it.name));
  check('stash tracker, item', find, 'essência', 'essencia', 'Divine Orb');
  check('stash tracker, aba', find, 'promoção', 'promocao', 'Divine Orb');
}

{
  const augment = (name, text) => ({ name, text, kind: 'rune', icon: '', tier: '', effects: [{ id: name, cats: ['weapon'], text, values: [10] }] });
  give('../price-check.state', 'PriceCheckState', { plan: signal({ augCategory: ['weapon'], stats: [] }), emptySockets: () => 1, augQuery: signal(''), augAll: signal([augment('Runa de Ferro', '#% de Dano Físico aumentado'), augment('Runa da Visão', '+# de Precisão'), augment('Runa do Corpo', '+# de Vida')]), dirty: signal(false) });
  give('../trade/price-data.service', 'PriceDataService', {});
  give('../game-text.service', 'GameTextService', { pt: () => true, name: (en) => (en === 'Runa de Ferro' ? 'Nome traduzido' : en), stat: (t) => t });
  const aug = new (await load('price-check/item-editor/augment-editor.component', 'AugmentEditorComponent'))();
  const find = (q) => (aug.state.augQuery.set(q), aug.augRows().map((r) => r.name));
  check('runas no price check, nome', find, 'visão', 'visao', 'Runa do Corpo');
  same(find('traduzido'), ['Runa de Ferro'], 'runa achada pelo nome no idioma do jogo');
  check('runas no price check, efeito', find, 'físico', 'fisico', 'Runa do Corpo');
}

{
  const note = (id, title, text, tasks = []) => ({ id, title, text, tasks: tasks.map((t) => ({ text: t })) });
  give('../tools/tools.service', 'ToolsService', { notes: () => [note('1', 'Líquidos', 'usar'), note('2', 'Lista', 'poção de vida'), note('3', 'Hoje', '', ['fazer os três atos']), note('4', 'Outra', 'nada')] });
  const notes = new (await load('notes/notes.component', 'NotesComponent'))();
  const find = (q) => (notes.search.set(q), notes.shown().map((n) => n.id));
  check('notas, título', find, 'líquidos', 'liquidos', '4');
  check('notas, texto', find, 'poção', 'pocao', '4');
  check('notas, tarefa', find, 'três', 'tres', '4');
}
done();
