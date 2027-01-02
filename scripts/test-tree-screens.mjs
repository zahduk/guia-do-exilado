// Usage: npm run test:tree-screens
// The passive tree on the screens that show it: the followed build, the comparison with my character and the Alt+T overlay.
import { collector, installTsHarness, provide, signal } from './fixtures/test-harness.mjs';

const t = collector('árvore nas telas');
globalThis.window = globalThis;
globalThis.addEventListener = () => undefined;
globalThis.document = { body: { classList: { add: () => undefined } } };
globalThis.ResizeObserver = class {
  observe() {}
  disconnect() {}
};
globalThis.Path2D = class {};

class CharacterService {}
class ConfigService {}
class DataService {}
class FollowGemData {}
class FollowService {}
class I18n {}
class ObsAppViewService {}
class PobService {}
class Router {}
class CraftDataService {}
class UpgraderGearService {}
const overlay = {};
const bridge = {
  isElectron: true,
  tree: { onShow: (cb) => (overlay.show = cb), onKey: (cb) => (overlay.key = cb), onPan: () => undefined },
  character: { stage: async () => null },
};
const screen = (name) => ({ [name]: class {} });
installTsHarness({
  virtual: {
    '@angular/common': screen('NgTemplateOutlet'),
    '@angular/router': { ...screen('RouterLink'), Router },
    '../background/bridge': { bridge },
    '../../background/bridge': { bridge },
    '../background/config.service': { ConfigService },
    '../background/data.service': { DataService },
    '../../background/data.service': { DataService },
    '../background/obs-app-view.service': { ObsAppViewService },
    '../../background/obs-app-view.service': { ObsAppViewService },
    '../background/pob.service': { PobService, CHARACTER_PROFILE_ID: 'character' },
    '../../background/pob.service': { PobService },
    '../builds/follow/card/follow-gem-data': { FollowGemData },
    '../builds/follow/follow-doll.component': screen('FollowDollComponent'),
    '../builds/follow/follow-gems.component': screen('FollowGemsComponent'),
    '../builds/follow/follow.service': { FollowService },
    '../i18n/i18n': { I18n, TPipe: class {} },
    '../../i18n/i18n': { I18n, TPipe: class {} },
    '../craft/craft-data.service': { CraftDataService },
    '../upgrader/upgrader-gear.service': { UpgraderGearService },
    './item-menu.component': screen('ItemMenuComponent'),
    './level-box.component': screen('LevelBoxComponent'),
    './character-paste.component': screen('CharacterPasteComponent'),
    './character.service': { CharacterService },
  },
});
// Effects, paints and loads run only when the test calls settle().
let pending = [];
const settle = async () => {
  for (let i = 0; i < 2; i++) {
    for (const run of pending) await run();
    await new Promise((r) => setImmediate(r));
  }
};
const parts = {};
const viewChild = (name) => () => parts[name];
viewChild.required = viewChild;
const resource = ({ params, loader }) => {
  const value = signal(undefined);
  pending.push(async () => value.set(params() === undefined ? undefined : await loader({ params: params() })));
  return { value, hasValue: () => value() !== undefined };
};
const effect = (fn) => pending.push(fn);
// AfterViewInit and OnDestroy are interfaces the components import without "type".
Object.assign(globalThis.__harnessModules['@angular/core'], { AfterViewInit: null, OnDestroy: null, viewChild, resource, effect, afterRenderEffect: effect });
const { DestroyRef } = await import('@angular/core');

// Two classes; some passives have another name and effect for the Witch or for the Lich.
const node = (id, x, extra = {}) => ({ id, group: x, orbit: 0, orbitIndex: 0, connections: [], name: '', ...extra });
const TREE = {
  constants: { orbitRadii: [0], skillsPerOrbit: [1] },
  classes: [
    { id: 1, name: 'Witch', startNode: 1, ascendancies: [{ id: 'Infernalist', name: 'Infernalist' }, { id: 'Lich', name: 'Lich' }] },
    { id: 2, name: 'Ranger', startNode: 2, ascendancies: [{ id: 'Deadeye', name: 'Deadeye' }] },
  ],
  groups: Object.fromEntries([-1000, 0, 100, 200, 1000].map((x) => [x, { x, y: 0 }])),
  nodes: {
    1: node(1, -1000, { classesStart: ['Witch'] }),
    2: node(2, 1000, { classesStart: ['Ranger'] }),
    10: node(10, 0, { notable: true, name: 'Vida', stats: ['10% de vida'], byClass: { Witch: { name: 'Lacaios', stats: ['10% de dano de lacaio'] } } }),
    11: node(11, 100, { notable: true, name: 'Mana', stats: ['10% de mana'], byClass: { Lich: { name: 'Mana do Lich' } } }),
    12: node(12, 200, { notable: true, name: 'Força', stats: ['+10 de Força'] }),
  },
  quest: [77],
};
const pob = { pob2Tree: async () => ({ ok: true, data: TREE }), buildData: async () => ({ ok: false }) };
provide(PobService, pob);
provide(DataService, { load: async () => undefined, loaded: () => true, gameName: (n) => n });
provide(I18n, { t: (k) => k });
provide(DestroyRef, { onDestroy: () => undefined });
provide(ObsAppViewService, { copyCanvas: () => ({ src: () => '', update: () => undefined }) });
const web = '../renderer/src/web/';

// ---------- Followed build: names, class start and ascendancy ----------
{
  const { FollowTreeComponent } = await import(web + 'builds/follow/follow-tree.component.ts');
  const open = async (tree, className = '', ascendancy = '') => {
    const drawn = new Set();
    const ctx = { arc: (x) => drawn.add(x) };
    for (const k of ['setTransform', 'clearRect', 'beginPath', 'fill', 'stroke']) ctx[k] = () => undefined;
    parts.box = { nativeElement: { clientWidth: 600, clientHeight: 400 } };
    parts.cv = { nativeElement: { getContext: () => ctx } };
    pending = [];
    const c = new FollowTreeComponent();
    c.tree.set({ version: '9_9', nodes: [10, 11, 12], ...tree });
    c.className.set(className);
    c.ascName.set(ascendancy);
    await settle();
    const tip = (id) => {
      c.hover.set({ id, left: 0, top: 0, x: 0, y: 0 });
      return [c.tipInfo()?.name, c.tipInfo()?.stats[0]];
    };
    const setOf = (id) => (tip(id), c.tipInfo()?.set);
    // Of the two class starts, only the build's own is drawn.
    return { other: c.otherTree(), tips: [10, 11, 12].map(tip), start: [-1000, 1000].filter((x) => drawn.has(x)), ascendancy: c.ascLabel(), sets: [10, 11, 12].map(setOf) };
  };
  const lich = [['Lacaios', '10% de dano de lacaio'], ['Mana do Lich', '10% de mana'], ['Força', '+10 de Força']];
  const common = [['Vida', '10% de vida'], ['Mana', '10% de mana'], ['Força', '+10 de Força']];

  const pobTree = await open({ classId: 1, ascendClassId: 2 });
  t.same(pobTree.tips, lich, 'build do PoB: cada ponto com o nome e o efeito que tem para a classe e a ascendência');
  t.same([pobTree.start, pobTree.ascendancy], [[-1000], 'Lich'], 'build do PoB: o começo da classe e o botão da ascendência continuam aparecendo');
  const site = await open({}, 'Witch', 'Lich');
  t.same(site.tips, lich, 'build do Maxroll ou do Mobalytics: a classe vem do nome da build');
  t.same(site.start, [-1000], 'build de site: a árvore marca o começo da classe da build');
  t.same(site.ascendancy, 'Lich', 'build de site sem ponto de ascendência: o botão da ascendência aparece');
  t.same((await open({ set1: [10], set3: [12] }, 'Witch')).sets, [1, 0, 3], 'o ponto diz de qual conjunto de arma ele é, também o 3º');
  const ranger = await open({}, 'Ranger', 'Deadeye');
  t.same([ranger.tips, ranger.start, ranger.ascendancy], [common, [1000], 'Deadeye'], 'outra classe: textos comuns e o começo dela');
  const unknown = await open({});
  t.same([unknown.tips, unknown.start, unknown.ascendancy], [common, [], ''], 'build sem classe: textos comuns, sem marcar começo nenhum');
  t.same([unknown.other, (await open({ nodes: [10, 13] })).other, (await open({ nodes: [10, 77] })).other], [false, true, false], 'build com um ponto que a árvore do PoB2 não tem: avisa; recompensa de missão não conta');
}

// ---------- My character: what is missing in the tree ----------
{
  provide(CharacterService, { shown: () => true, info: () => ({ pastedAt: 1, className: 'Witch', ascendancy: 'Lich' }), pastedDate: () => '' });
  provide(FollowService, { current: () => 0, build: () => ({ source: { kind: 'pob' }, stages: [{ groups: [], tree: { nodes: [10, 11, 12] } }] }) });
  provide(FollowGemData, { load: () => undefined, icon: () => '' });
  for (const service of [Router, CraftDataService, UpgraderGearService]) provide(service, {});
  const { MyCharacterComponent } = await import(web + 'my-character/my-character.component.ts');
  const missing = async (classId, ascendClassId) => {
    pob.buildData = async () => ({ ok: true, data: { skillSets: [], treeSpecs: [{ active: true, nodes: [1], treeVersion: '9_9', classId, ascendClassId }] } });
    pending = [];
    const c = new MyCharacterComponent();
    await settle();
    return c.rows().find((r) => r.id === 'notables')?.names;
  };
  t.same(await missing(1, 2), 'Força, Lacaios, Mana do Lich', 'meu personagem: os notáveis que faltam têm o nome que o jogo mostra para a classe');
  t.same(await missing(2, 1), 'Força, Mana, Vida', 'meu personagem: outra classe vê os nomes comuns');
}

// ---------- My character: an item taken to another screen ----------
{
  const wand = (name) => ({ name, base: 'Attuned Wand', rarity: 'RARE', raw: 'Rarity: RARE\n' + name + '\nAttuned Wand' });
  const stage = { groups: [], tree: null, items: [{ slot: 'weapon', ...wand('A') }, { slot: 'helmet', name: 'H', base: 'H', rarity: 'NORMAL' }], otherWeapons: [{ slotName: 'Weapon 1 Swap', item: wand('B') }] };
  const went = [];
  provide(Router, { navigate: (path, { queryParams }) => went.push([path[0], queryParams]) });
  provide(CraftDataService, { pendingImport: { set: (raw) => went.push(raw) } });
  provide(UpgraderGearService, { open: (...a) => went.push(a) });
  const { MyCharacterComponent } = await import(web + 'my-character/my-character.component.ts');
  const page = async (st) => {
    bridge.character.stage = async () => st;
    pending = [];
    const c = new MyCharacterComponent();
    await settle();
    went.length = 0;
    return c;
  };
  const weapon = (c) => c.worn().items.find((i) => i.slot === 'weapon');
  const c = await page(stage);
  c.craft(weapon(c));
  t.same(went.splice(0), [{ raw: wand('A').raw, confirm: true }, ['/ferramentas', { tab: 'craft' }]], 'meu personagem: o item vai para o Craft com o texto dele');
  c.better(weapon(c));
  t.same(went.splice(0), [['weapon', 1], ['/upgrader', { sub: 'gear' }]], 'meu personagem: Achar um melhor abre com as armas 1');
  c.switchWeapons(2);
  c.craft(weapon(c));
  c.better(weapon(c));
  t.same(went.splice(0), [{ raw: wand('B').raw, confirm: true }, ['/ferramentas', { tab: 'craft' }], ['weapon', 2], ['/upgrader', { sub: 'gear' }]], 'meu personagem: com as armas 2 na tela, vai a arma 2 e o Upgrader abre nela');
  const one = await page({ ...stage, otherWeapons: [] });
  one.better(weapon(one));
  t.same(went[0], ['weapon', 0], 'meu personagem: com um conjunto só, o Upgrader fica como está');
  bridge.character.stage = async () => null;
}

// ---------- Alt+T: which stage opens ----------
{
  provide(ConfigService, { config: () => ({ hotkeys: {}, tree: { pos: null } }) });
  const { TreeOverlayComponent } = await import(web + 'passive-tree/tree-overlay.component.ts');
  pending = [];
  const c = new TreeOverlayComponent();
  // Alt+T with the player at the stage `at` of the build.
  const open = async (at, profileId = 'a', nodes = [10]) => {
    const treeSpecs = ['Ato 1', 'Ato 2', 'Ato 3', 'Endgame'].map((title, i) => ({ id: i + 1, title, active: i === at, treeVersion: '9_9', classId: 1, ascendClassId: 0, nodes }));
    pob.buildData = async () => ({ ok: true, data: { profileId, treeSpecs } });
    overlay.show({ zoom: 1, gameHeight: 1080 });
    await new Promise((r) => setImmediate(r));
    return c.title();
  };
  t.same(await open(1), 'Ato 2', 'Alt+T abre na etapa do personagem');
  overlay.key('next');
  overlay.key('next');
  t.same([c.title(), await open(1)], ['Endgame', 'Endgame'], 'Alt+T: a etapa escolhida na mão continua ao abrir de novo');
  t.same(await open(2), 'Ato 3', 'Alt+T: ao mudar de etapa, abre na etapa nova, não na que ficou escolhida');
  overlay.key('prev');
  t.same(await open(2), 'Ato 2', 'Alt+T: na etapa nova, a escolha na mão volta a valer');
  t.same(await open(0, 'b'), 'Ato 1', 'Alt+T: outra build abre na etapa do personagem');
  const said = async (...nodes) => (await open(0, 'b', nodes), c.message());
  t.same([await said(10, 77), await said(10, 13), await said(13)], ['', 'treeov.otherVersion', 'treeov.otherVersion'], 'Alt+T: build de outra versão da árvore avisa em vez de só faltar ponto');
}

t.done();
