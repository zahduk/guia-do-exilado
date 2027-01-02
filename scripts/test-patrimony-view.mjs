// Usage: npm run test:patrimony-view
import assert from 'node:assert/strict';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { installTsHarness, provide, signal } from './fixtures/test-harness.mjs';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (spec.startsWith('./') && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const v = await import('../renderer/src/web/patrimony/patrimony-view.ts');

let checked = 0;
let errors = 0;
function test(name, fn) {
  checked++;
  try {
    fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
}

const row = (name, qty, price, tab, kind, extra = {}) => ({ name, base: name, icon: '', qty, price, tab, kind, unique: false, ...extra });
const ITEMS = [
  row('Divine Orb', 10, 1, 'Moedas', 'Currency', { icon: 'div.png' }),
  row('Exalted Orb', 230, 1 / 115, 'Moedas', 'Currency', { icon: 'ex.png' }),
  row('Essence of Abrasion', 20, 0.25, 'Essências', 'Essences', { icon: 'ess.png' }),
  row('Glacier Coil', 1, null, 'Venda', ''),
  row('Storm Bite', 1, null, 'Essências', ''),
];

test('itemTotal: preço vezes quantidade, sem preço vale 0', () => {
  assert.equal(v.itemTotal(ITEMS[0]), 10);
  assert.equal(v.itemTotal(ITEMS[3]), 0);
});

test('kindGroup: sem preço ou sem tipo cai em sem preço', () => {
  assert.equal(v.kindGroup(ITEMS[0]), 'Currency');
  assert.equal(v.kindGroup(ITEMS[3]), v.UNPRICED);
  assert.equal(v.kindGroup(row('X', 1, 2, 'T', '')), v.UNPRICED);
});

test('tabRows: soma por aba, ícone do item mais valioso e aba desmarcada', () => {
  const t = v.tabRows(ITEMS, ['Venda']);
  assert.deepEqual(t.map((x) => x.name), ['Moedas', 'Essências', 'Venda']);
  assert.equal(t[0].value, 12);
  assert.equal(t[0].icon, 'div.png');
  assert.equal(t[0].top, 'Divine Orb');
  assert.equal(t[2].top, '');
  assert.equal(t[1].items, 2);
  assert.equal(t[1].unpriced, 1);
  assert.equal(t[2].on, false);
  assert.ok(t.every((x) => !('best' in x)));
});

test('tabRows: a dica só cita o mais valioso quando é ele na imagem', () => {
  const t = v.tabRows([row('Caro', 1, 9, 'T', 'Currency'), row('Barato', 1, 1, 'T', 'Currency', { icon: 'b.png' })], []);
  assert.equal(t[0].icon, 'b.png');
  assert.equal(t[0].top, '');
});

test('tabRows: empate de valor ordena pelo nome', () => {
  const t = v.tabRows([row('A', 1, 1, 'Zeta', 'Currency'), row('B', 1, 1, 'Alfa', 'Currency')], []);
  assert.deepEqual(t.map((x) => x.name), ['Alfa', 'Zeta']);
});

test('chips: aba desmarcada fica fora do total e dos tipos', () => {
  const all = v.chips(ITEMS, []);
  assert.equal(all.total, 17);
  const off = v.chips(ITEMS, ['Essências']);
  assert.equal(off.total, 12);
  assert.deepEqual(off.kinds.map((c) => c.id), ['Currency']);
  assert.equal(off.kinds[0].count, 2);
});

test('chips: sem preço conta só as abas marcadas', () => {
  assert.equal(v.chips(ITEMS, []).unpriced, 2);
  assert.equal(v.chips(ITEMS, ['Venda']).unpriced, 1);
  assert.equal(v.chips(ITEMS, ['Venda', 'Essências']).unpriced, 0);
});

test('chips: cada tipo com a imagem do item mais valioso dele', () => {
  const k = v.chips(ITEMS, []).kinds;
  assert.deepEqual(k.map((c) => c.icon), ['div.png', 'ess.png']);
  assert.ok(k.every((c) => !('best' in c)));
});

test('chips: tipos do mais valioso para o menos', () => {
  assert.deepEqual(v.chips(ITEMS, []).kinds.map((c) => c.id), ['Currency', 'Essences']);
});

const names = (list) => list.map((x) => x.name);
const ALL = { tab: '', kind: '', showUnpriced: false };

test('visibleItems: tudo mostra só as abas do total, do mais caro ao mais barato', () => {
  assert.deepEqual(names(v.visibleItems(ITEMS, [], ALL)), ['Divine Orb', 'Essence of Abrasion', 'Exalted Orb']);
  assert.deepEqual(names(v.visibleItems(ITEMS, ['Moedas'], ALL)), ['Essence of Abrasion']);
  assert.deepEqual(names(v.visibleItems(ITEMS, ['Venda'], { ...ALL, showUnpriced: true })), ['Divine Orb', 'Essence of Abrasion', 'Exalted Orb', 'Storm Bite']);
});

test('visibleItems: aba aberta mostra tudo dela, sem preço no fim, mesmo fora do total', () => {
  assert.deepEqual(names(v.visibleItems(ITEMS, [], { ...ALL, tab: 'Essências' })), ['Essence of Abrasion', 'Storm Bite']);
  assert.deepEqual(names(v.visibleItems(ITEMS, ['Venda'], { ...ALL, tab: 'Venda' })), ['Glacier Coil']);
});

test('visibleItems: o tipo filtra dentro da aba aberta', () => {
  assert.deepEqual(names(v.visibleItems(ITEMS, [], { ...ALL, tab: 'Essências', kind: 'Essences' })), ['Essence of Abrasion']);
  assert.deepEqual(names(v.visibleItems(ITEMS, ['Essências'], { ...ALL, tab: 'Essências', kind: v.UNPRICED })), ['Storm Bite']);
  assert.deepEqual(names(v.visibleItems(ITEMS, [], { ...ALL, tab: 'Essências', kind: 'Currency' })), []);
});

test('visibleItems: tipo e sem preço', () => {
  assert.deepEqual(names(v.visibleItems(ITEMS, [], { ...ALL, kind: 'Essences' })), ['Essence of Abrasion']);
  assert.deepEqual(names(v.visibleItems(ITEMS, [], { ...ALL, kind: v.UNPRICED })), ['Glacier Coil', 'Storm Bite']);
});

const OLD = [{ at: 1, div: 45 }, { at: 2, div: 50 }];
const NEW = [{ at: 3, div: 52, tabs: [['A', 40], ['B', 12]] }, { at: 4, div: 55, tabs: [['A', 41], ['B', 14]] }];

test('valueHistory: tirar uma aba compara sempre as mesmas abas', () => {
  assert.deepEqual(v.valueHistory(NEW, ['A']), [{ at: 3, div: 12 }, { at: 4, div: 14 }]);
  assert.deepEqual(v.valueHistory(NEW, []), [{ at: 3, div: 52 }, { at: 4, div: 55 }]);
});

test('valueHistory: pontos antigos ficam enquanto as abas do total forem as mesmas', () => {
  assert.deepEqual(v.valueHistory([...OLD, ...NEW], []).map((p) => p.div), [45, 50, 52, 55]);
  assert.deepEqual(v.valueHistory([...OLD, ...NEW], ['A']).map((p) => p.at), [3, 4]);
});

test('valueHistory: histórico só antigo ou vazio não muda', () => {
  assert.deepEqual(v.valueHistory(OLD, ['A']), OLD);
  assert.deepEqual(v.valueHistory([], []), []);
});

test('sparkPoints: 0 e 1 ponto não desenham', () => {
  assert.equal(v.sparkPoints([]), '');
  assert.equal(v.sparkPoints([5]), '');
});

test('sparkPoints: 2 pontos vão de uma ponta à outra', () => {
  assert.equal(v.sparkPoints([1, 3]), '0,54 400,4');
  assert.equal(v.sparkPoints([3, 1]), '0,4 400,54');
});

test('sparkPoints: valores iguais ficam embaixo (sem dividir por zero)', () => {
  assert.equal(v.sparkPoints([7, 7, 7]), '0,54 200,54 400,54');
});

test('activeKind: tipo que sumiu volta para todos', () => {
  const on = v.chips(ITEMS, []);
  assert.equal(v.activeKind('Essences', on), 'Essences');
  assert.equal(v.activeKind('Essences', v.chips(ITEMS, ['Essências'])), '');
  assert.equal(v.activeKind('', on), '');
});

test('activeKind: sem preço só fica marcado enquanto houver item sem preço', () => {
  assert.equal(v.activeKind(v.UNPRICED, v.chips(ITEMS, [])), v.UNPRICED);
  assert.equal(v.activeKind(v.UNPRICED, v.chips(ITEMS, ['Venda', 'Essências'])), '');
});

test('variação só quando a leitura na tela é o último ponto do histórico', () => {
  const values = [{ at: 1, div: 10 }, { at: 2, div: 12.34 }];
  assert.deepEqual(v.valueDelta(values, 2), { div: 2.3, at: 1 });
  assert.equal(v.valueDelta(values, 3), null, 'leitura incompleta ou acima do limite: o total é de outra leitura');
  assert.equal(v.valueDelta([{ at: 1, div: 10 }], 1), null);
  assert.equal(Object.is(v.valueDelta([{ at: 1, div: 10 }, { at: 2, div: 9.99 }], 2).div, 0), true, 'sem "-0,0"');
});

test('variação some quando uma das duas leituras não alcançou todos os itens com preço', () => {
  const [a, b] = NEW;
  assert.ok(v.valueDelta(v.valueHistory([a, b], []), 4));
  assert.equal(v.valueDelta(v.valueHistory([a, { ...b, missed: 90 }], []), 4), null, 'os itens de fora pareceriam vendidos');
  assert.equal(v.valueDelta(v.valueHistory([{ ...a, missed: 90 }, b], []), 4), null, 'os itens que voltaram pareceriam lucro');
});

test('gráfico: leitura que deixou item com preço de fora não entra no meio das completas', () => {
  const [a, b] = NEW;
  const short = { ...a, at: 3.5, missed: 90 };
  assert.deepEqual(v.valueHistory([a, short, b], []).map((p) => p.at), [a.at, b.at], 'a linha não desce por causa do que ficou de fora');
  assert.equal(v.valueHistory([short, { ...short, at: 3.6 }], []).length, 2, 'baú que nunca cabe inteiro: as leituras se comparam entre si');
  assert.equal(v.chartNote({ history: [a, short], capped: false }), 'pat.chart.capped');
});

test('texto no lugar do gráfico', () => {
  const s = (points, capped = false) => ({ history: Array.from({ length: points }, () => ({ at: 1, div: 1 })), capped });
  assert.equal(v.chartNote(s(1)), 'pat.chart.first');
  assert.equal(v.chartNote(s(0)), 'pat.chart.first');
  assert.equal(v.chartNote(s(0, true)), 'pat.chart.capped', 'baú grande nunca ganha ponto');
  assert.equal(v.chartNote(s(1, true)), 'pat.chart.capped');
  assert.equal(v.chartNote(s(3)), 'pat.chart.none');
});

// ---------- The screen: type menu and the "no price" count ----------
{
  class ConfigService {}
  class DataService {}
  class IconsService {}
  class I18n {}
  class PatrimonyService {}
  installTsHarness({
    virtual: {
      '../background/config.service': { ConfigService },
      '../background/data.service': { DataService },
      '../background/icons.service': { IconsService },
      '../i18n/i18n': { I18n, TPipe: class {} },
      '../ui/icon.component': { IconComponent: class {} },
      '../ui/select.component': { SelectComponent: class {} },
      './patrimony.service': { PatrimonyService },
      './stash-setup-list.component': { StashSetupListComponent: class {} },
    },
  });
  Object.assign(globalThis.__harnessModules['@angular/core'], { Injector: class Injector {}, afterNextRender: () => undefined });
  const { Injector, DestroyRef } = await import('@angular/core');
  const items = [...ITEMS, row('Chaos Orb', 3, 1, 'Fora', 'Currency')];
  provide(I18n, { t: (k) => k, locale: () => 'en-US' });
  provide(ConfigService, {});
  provide(DataService, { gameName: (n) => n });
  provide(IconsService, { load: async () => undefined, get: () => '' });
  provide(Injector, {});
  provide(DestroyRef, { onDestroy: () => undefined });
  const tab = signal('');
  const kind = signal('');
  provide(PatrimonyService, { state: signal({ saved: { items, off: ['Fora'] } }), progress: signal(null), reading: signal(false), error: signal(''), setup: signal(null), setupProblem: signal(''), query: signal(''), showUnpriced: signal(false), kind, tab, load: async () => undefined });
  const { PatrimonyComponent } = await import('../renderer/src/web/patrimony/patrimony.component.ts');
  const screen = new PatrimonyComponent();
  const menu = () => screen.kindOptions().map((o) => [o.value, o.note]);

  test('menu de tipos: a soma dos tipos bate com o total, sem a aba desmarcada', () => {
    assert.deepEqual(menu(), [['', '17.0'], ['Currency', '12.0'], ['Essences', '5.0'], [v.UNPRICED, '2']]);
  });

  test('menu de tipos: com uma aba aberta conta só o que é dela, mesmo fora do total', () => {
    tab.set('Essências');
    assert.deepEqual(menu(), [['', '5.0'], ['Essences', '5.0'], [v.UNPRICED, '1']]);
    tab.set('Fora');
    assert.deepEqual(menu(), [['', '3.0'], ['Currency', '3.0']]);
  });

  test('clicar em "sem preço": fecha a aba aberta e filtra; o segundo clique volta a tudo', () => {
    tab.set('Essências');
    kind.set(v.UNPRICED);
    screen.pickUnpriced();
    assert.deepEqual([tab(), kind()], ['', v.UNPRICED]);
    screen.pickUnpriced();
    assert.deepEqual([tab(), kind()], ['', '']);
  });
}

console.log(`${checked - errors}/${checked} ok`);
if (errors) process.exit(1);
