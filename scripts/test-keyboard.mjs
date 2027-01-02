// Usage: npm run test:keyboard
// The keyboard on the app's own controls: the select with its search box, the item card of the craft simulator and the "new listing" window.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, collector, installTsHarness, provide, signal } from './fixtures/test-harness.mjs';

const t = collector('teclado');
globalThis.window = globalThis;
// `bar` and `topbar`: height of the bars of the main window.
let bar = 0;
let topbar = 0;
globalThis.document = { activeElement: null, querySelector: (css) => { const height = css === '.statusbar' ? bar : css === '.topbar' ? topbar : 0; return height ? { getBoundingClientRect: () => ({ height }) } : null; } };
// Timers and "after the screen is drawn" callbacks run only when the test says so.
const later = [];
globalThis.setTimeout = (fn) => later.push(fn);
const drawn = () => {
  while (later.length) later.shift()();
};

class CraftDataService {}
class DataService {}
class I18n {}
class ServicesState {}
class CharacterService {}
installTsHarness({
  virtual: {
    '@angular/common': { NgTemplateOutlet: class {} },
    '../background/data.service': { DataService },
    '../i18n/i18n': { I18n, TPipe: class {} },
    '../ui/busy.directive': { BusyDirective: class {} },
    './craft-data.service': { CraftDataService },
    './services.state': { ServicesState },
    '../my-character/character.service': { CharacterService },
    '../ui/icon.component': { IconComponent: class {} },
  },
});
class Injector {}
const output = () => {
  const sent = [];
  return { sent, emit: (v) => sent.push(v) };
};
Object.assign(globalThis.__harnessModules['@angular/core'], { Injector, output, HostListener: null, afterNextRender: (fn) => later.push(fn) });
const { ElementRef } = await import('@angular/core');
provide(Injector, {});
provide(CharacterService, { shown: () => false });
provide(I18n, { t: (k) => k, lang: () => 'pt-BR' });
provide(DataService, { gameName: (n) => n, namesMode: () => 'pt' });
// Name of what has the focus; the components move it with focus().
let focused = '';
const focusable = (name) => ({ focus: () => (focused = name), getBoundingClientRect: () => ({}) });
const web = '../renderer/src/web/';

// ---------- Select ----------
{
  const { SelectComponent } = await import(web + 'ui/select.component.ts');
  const make = (labels) => {
    let select = null;
    const search = () => (select.open() && select.searchable() ? focusable('busca') : null);
    provide(ElementRef, { nativeElement: { querySelector: (css) => (/input/.test(css) ? search() : /^button/.test(css) ? focusable('botão') : null) } });
    select = new SelectComponent();
    select.options.set(labels.map((label) => ({ value: label, label })));
    focused = 'botão';
    return select;
  };
  const press = (select, key) => {
    let prevented = false;
    select.onKey({ key, preventDefault: () => (prevented = true), stopPropagation: () => undefined });
    drawn();
    // The search box leaves the page with the list, and a focus still on it is lost.
    if (focused === 'busca' && !select.open()) focused = 'nada';
    else if (key === 'Tab' && !prevented) focused = 'próximo campo';
    return [select.open(), focused];
  };
  const classes = ['Arcos', 'Botas', 'Cintos', 'Elmos', 'Luvas', 'Varinhas'];

  const long = make(classes);
  t.same(press(long, 'Enter'), [true, 'busca'], 'lista comprida abre já na caixa de busca');
  t.same(press(long, 'Tab'), [false, 'botão'], 'Tab na busca fecha a lista e volta para o botão, sem perder o lugar na tela');
  t.same(press(long, 'Tab'), [false, 'próximo campo'], 'com a lista fechada, Tab segue para o próximo campo');
  focused = 'botão';
  press(long, 'ArrowDown');
  t.same(press(long, 'Escape'), [false, 'botão'], 'Esc na busca também volta para o botão');
  press(long, 'Enter');
  long.onQuery('lu');
  t.same([press(long, 'Enter'), long.valueChange.sent], [[false, 'botão'], ['Luvas']], 'Enter escolhe o que a busca achou');

  // A button near the bottom: with the bar in the way the list opens upwards.
  globalThis.innerHeight = 547;
  const opensUp = (height) => {
    bar = height;
    provide(ElementRef, { nativeElement: { querySelector: (css) => (/^button/.test(css) ? { getBoundingClientRect: () => ({ top: 300, bottom: 340, left: 0, width: 100 }), focus: () => undefined } : null) } });
    const low = new SelectComponent();
    low.options.set(classes.slice(0, 4).map((label) => ({ value: label, label })));
    press(low, 'Enter');
    return low.pos().top === null;
  };
  t.same([opensUp(0), opensUp(45)], [false, true], 'lista perto da barra de baixo abre para cima, sem ficar atrás dela');
  // Opening upwards, the list ends below the bar at the top.
  const heightWith = (height) => {
    topbar = height;
    const low = new SelectComponent();
    low.options.set(Array.from({ length: 20 }, (_, i) => ({ value: `${i}`, label: `${i}` })));
    press(low, 'Enter');
    return low.pos().maxH;
  };
  t.same([heightWith(0), heightWith(52)], [288, 236], 'lista que abre para cima não passa por trás da barra do topo');
  bar = topbar = 0;

  // The wheel scrolls the page unless it is over this list: cards of the Craft page are ".panel" too.
  const list = { contains: (el) => el === 'opção' };
  provide(ElementRef, { nativeElement: { querySelector: (css) => (css === '.panel' ? list : /^button/.test(css) ? focusable('botão') : null) } });
  const rolled = (target) => {
    const el = new SelectComponent();
    el.options.set(classes.slice(0, 3).map((label) => ({ value: label, label })));
    press(el, 'Enter');
    el.wheelOutside({ target });
    return el.open();
  };
  t.same([rolled('opção'), rolled({ closest: () => ({}) })], [true, false], 'rolar a página fecha a lista; rolar a lista, não');

  const short = make(classes.slice(0, 3));
  t.same(press(short, 'Enter'), [true, 'botão'], 'lista curta abre sem busca');
  t.same(press(short, 'Tab'), [false, 'próximo campo'], 'Tab na lista curta fecha e segue para o próximo campo');
}

// ---------- Craft simulator: the item card ----------
{
  provide(CraftDataService, { reveals: new Map() });
  const { CraftState } = await import(web + 'craft/craft.state.ts');
  const { CraftCardComponent } = await import(web + 'craft/craft-card.component.ts');
  const state = new CraftState();
  provide(CraftState, state);
  const card = new CraftCardComponent();
  state.classData.set(JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/public/data/craft/Bows.json'), 'utf8')));
  state.resetItem();
  const take = (id) => state.sel.set(state.allMats().find((m) => m.id === id));
  // The options of a hidden modifier are rolled once: closing and opening again is no free second roll.
  {
    const item = state.item();
    let rolls = 0;
    const show = (it) => (state.showReveal(it, () => [{ en: `roll ${++rolls}` }]), state.revealing().opts[0].en);
    const first = show(item);
    state.closeReveal();
    const again = show(item);
    state.closeReveal();
    const clickedAgain = (show(item), show(item));
    state.keepReveal({ opts: [{ en: 'echoes' }], rerolled: true, for: item });
    state.item.set({ ...item });
    state.revealing.set(null);
    const undone = [show(item), state.revealing().rerolled];
    const socketed = show({ ...item, sockets: item.sockets + 1 });
    const other = [show({ ...item, ilvl: 70 }), show({ ...item, mods: [{ uid: -1 }] })];
    state.resetItem();
    t.same([first, again, clickedAgain, ...other], ['roll 1', 'roll 1', 'roll 1', 'roll 2', 'roll 3'], 'revelar: fechar e abrir, ou clicar de novo, mostra as mesmas opções');
    t.same([undone, socketed], [['echoes', true], 'echoes'], 'revelar: depois do segundo sorteio, desfazer ou mexer nos encaixes mantém as opções do segundo');
  }
  // Every change to an item with runes can be undone: the Sockets field never takes a full one away.
  {
    const { CraftSetupComponent } = await import(web + 'craft/craft-setup.component.ts');
    const setup = new CraftSetupComponent();
    const type = (value) => {
      const field = { value };
      setup.setSockets(field);
      return [field.value, state.item().sockets, state.item().socketed.length];
    };
    const rune = state.socketMats().find((m) => !m.socket.limit).socket;
    state.item.set({ ...state.item(), sockets: 3, socketed: [rune, rune] });
    t.same([type('0'), type('3'), type('9')], [['2', 2, 2], ['3', 3, 2], ['4', 4, 2]], 'encaixes: diminuir para no que está ocupado, sem apagar runa');
    state.resetItem();
    t.same(type('0'), ['0', 0, 0], 'encaixes: sem runa dá para tirar todos');
    state.resetItem();
  }
  // An item brought in says when a part of it was left out.
  {
    const said = async (file) => {
      const read = (slug) => JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/public/data/craft', slug + '.json'), 'utf8'));
      provide(CraftDataService, { reveals: new Map(), loadIndex: async () => undefined, index: () => read('index'), loadClass: async (slug) => read(slug) });
      const other = new CraftState();
      await other.importText(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/items', file), 'utf8'));
      return other.toast();
    };
    t.same(await said('behemoth-suit-rune-res.txt'), { text: 'craft.import.ok', kind: 'ok' }, 'item trazido com runa: a runa vem junto, sem aviso');
    t.same(await said('amulet-anointed-normal.txt'), { text: 'craft.import.missed', kind: 'err' }, 'item trazido com unção: avisa que ficou de fora');
    t.same(await said('trarthan-cannon.txt'), { text: 'craft.import.ok', kind: 'ok' }, 'item trazido inteiro: não avisa nada');
    later.length = 0;
  }
  // What the browser does: the key goes up to the card, and on a socket (a real button) it then becomes a click, which goes up too.
  const press = (on) => {
    let prevented = false;
    card.onKey({ target: on, currentTarget: 'card', preventDefault: () => (prevented = true) });
    if (on === 'card' || prevented) return prevented;
    let stopped = false;
    card.onSocketClick(0, { stopPropagation: () => (stopped = true) });
    if (!stopped) card.applyOnItem({});
    return prevented;
  };
  const item = () => [state.item().rarity, state.item().mods.length];

  press('card');
  t.same([item(), state.history().length], [['normal', 0], 0], 'sem moeda escolhida, a tecla no item não muda nada');
  take('transmute');
  const scrolls = !press('card');
  t.same([item(), state.used()], [['magic', 1], { transmute: 1 }], 'Enter ou Espaço no item usa a moeda escolhida');
  t.same([scrolls, state.sel()], [false, null], 'Espaço não rola a página, e a moeda sai da mão');

  const rune = state.socketMats()[0];
  state.sel.set(rune);
  press('card');
  t.same(state.item().socketed.length, 1, 'a runa entra no encaixe pelo teclado');
  take('regal');
  press('socket');
  t.same([item(), state.used().regal, state.item().socketed.length], [['rare', 2], 1, 1], 'com moeda na mão, a tecla num encaixe usa a moeda e a runa fica');
  press('socket');
  t.same([item(), state.item().socketed.length], [['rare', 2], 0], 'sem moeda, a tecla no encaixe só tira a runa');

  // Abyssal Echoes waits for the reveal, however many currencies go first.
  const { OMENS } = await import(web + 'craft/craft-engine.ts');
  const { CraftPoolComponent } = await import(web + 'craft/craft-pool.component.ts');
  const omen = (id) => OMENS.find((o) => o.id === id);
  state.omens.set([omen('om-echoes')]);
  state.repeat.set(2);
  take('exalt');
  press('card');
  t.same([state.used().exalt, state.used()['om-echoes'], state.omens().map((o) => o.id)], [2, undefined, ['om-echoes']], 'Repetir não gasta o Abyssal Echoes');
  const pool = new CraftPoolComponent();
  state.item.update((it) => ({ ...it, mods: it.mods.slice(0, 1) }));
  const exaltSide = OMENS.find((o) => o.actions.includes('exalt') && o.effect === 'sinistral');
  const sides = () => [...new Set(pool.pool().groups.filter((g) => g.chance > 0).map((g) => g.gen))];
  take('exalt');
  state.omens.set([exaltSide]);
  const alone = sides();
  state.omens.set([omen('om-echoes'), exaltSide]);
  t.same([alone.length, sides()], [1, alone], 'com o Echoes ligado, a lista ainda segue o presságio de lado');
}

// ---------- "New listing" window ----------
{
  const busy = signal(false);
  provide(ServicesState, { view: () => 'services', fullKinds: () => ({}), verifiedLinks: () => [], creatingFrom: () => null, busy });
  provide(ElementRef, { nativeElement: { querySelector: (css) => (css === '.modal' ? focusable('janela') : null) } });
  const { ServicesCreateComponent } = await import(web + 'services/services-create.component.ts');
  focused = 'botão da página';
  document.activeElement = { isConnected: true, focus: () => (focused = 'botão da página') };
  const dialog = new ServicesCreateComponent();
  drawn();
  t.same(focused, 'janela', 'novo anúncio: o foco entra na janela, e Tab não anda pela página de trás');
  busy.set(true);
  dialog.escape();
  t.same(dialog.closed.sent, [], 'novo anúncio: Esc durante o envio não esconde o resultado');
  busy.set(false);
  dialog.escape();
  t.same(dialog.closed.sent, [false], 'novo anúncio: Esc fecha a janela');
  dialog.ngOnDestroy();
  t.same(focused, 'botão da página', 'novo anúncio: ao fechar, o foco volta para o botão que abriu');
}

t.done();
