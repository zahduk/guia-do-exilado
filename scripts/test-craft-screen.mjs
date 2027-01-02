// Usage: npm run test:craft-screen
// The craft screen with its real state and components: what the player picks, sees and pays.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, collector, installTsHarness, provide } from './fixtures/test-harness.mjs';
import { useAngularSignals } from './fixtures/angular-signals.mjs';
import { transpileTs } from './fixtures/transpile-hook.mjs';

const t = collector('tela do craft');
globalThis.window = globalThis;
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) };

class CraftDataService {}
class DataService {}
class I18n {}
installTsHarness({
  virtual: {
    '@angular/common': { NgTemplateOutlet: class {} },
    '../background/data.service': { DataService },
    '../i18n/i18n': { I18n, TPipe: class {} },
    '../ui/click-outside.directive': { ClickOutsideDirective: class {} },
    '../ui/modal.component': { ModalComponent: class {} },
    '../ui/select.component': { SelectComponent: class {} },
    './craft-character-dialog.component': { CraftCharacterDialogComponent: class {} },
    './craft-data.service': { CraftDataService },
    './craft-price.component': { CraftPriceComponent: class {} },
    './trimmed-icon.directive': { TrimmedIconDirective: class {} },
  },
});
transpileTs();
const nothing = () => () => undefined;
Object.assign(globalThis.__harnessModules['@angular/core'], { HostListener: nothing, Input: nothing });
const { signal, flush } = useAngularSignals();

const PRICES = {};
const classes = new Map();
const cls = (slug) => classes.get(slug) ?? classes.set(slug, JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/public/data/craft/${slug}.json`), 'utf8'))).get(slug);
provide(CraftDataService, {
  index: signal({ classes: [] }),
  info: () => PRICES,
  info1: (name) => PRICES[name],
  exPerDivine: () => 100,
  iconOf: () => '',
  iconAny: () => '',
  loadIndex: async () => undefined,
  loadPrices: () => undefined,
  loadClass: async (slug) => cls(slug),
  pendingImport: signal(null),
  session: null,
  reveals: new Map(),
});
provide(I18n, { t: (k, p) => (p ? k + JSON.stringify(p) : k), locale: () => 'pt-BR' });
provide(DataService, { gameName: (n) => n, namesMode: () => 'en', term: (k) => k });

const web = '../renderer/src/web/craft/';
const { CraftState } = await import(web + 'craft.state.ts');
const { CURRENCIES, OMENS, addManual, apply, modText } = await import(web + 'craft-engine.ts');
const open = async (file, name) => new (await import(`${web}${file}.ts`))[name]();
const make = (slug) => {
  const state = new CraftState();
  provide(CraftState, state);
  state.classData.set(cls(slug));
  state.resetItem();
  return state;
};

// ---------- Materials: the chosen tab ----------
{
  const state = make('Ruby');
  const mats = await open('craft-materials.component', 'CraftMaterialsComponent');
  const shown = () => [mats.tab(), mats.sections().map((s) => s.id)];
  mats.pickTab('emotions');
  t.same(shown(), ['emotions', ['emotions']], 'materiais: a joia abre na aba escolhida');
  state.classData.set(cls('Bows'));
  t.same(shown(), ['currencies', ['currencies']], 'materiais: numa classe sem a aba escolhida, a lista mostra as moedas em vez de ficar vazia');
  state.classData.set(cls('Ruby'));
  t.same(shown(), ['emotions', ['emotions']], 'materiais: de volta à joia, a aba escolhida volta');
  mats.pickTab('all');
  t.ok(mats.sections().length === mats.tabs().length, 'materiais: "todos" continua mostrando todas as abas');
}

// ---------- Modifiers: the ones of other origins ----------
{
  const state = make('Bows');
  const pool = await open('craft-pool.component', 'CraftPoolComponent');
  const found = (id, q) => (state.query.set(q), pool.otherList().find((s) => s.id === id)?.rows.map((r) => r.text) ?? []);
  t.same(['Fire', 'Lightning', 'Cold'].flatMap((x) => found('destruction', `Explicit ${x} Modifier`)), ['Fire', 'Lightning', 'Cold'].map((x) => `#% increased Explicit ${x} Modifier magnitudes`), 'outras origens: a busca acha o modificador de cada elemento, não só o primeiro da família');
  state.classData.set(cls('Body_Armours_dex'));
  t.same([found('soul', 'Evasion').map((x) => x.replace('\n', ' | ')), found('soul', 'Armour')], [['#% increased Evasion Rating | +# to maximum Mana', '#% increased Evasion Rating | +# to Spirit'], []], 'outras origens: a armadura de evasão só mostra os modificadores que ela pode ter');
}

// ---------- Modifiers: the chances with an omen ----------
{
  const state = make('Rings');
  const pool = await open('craft-pool.component', 'CraftPoolComponent');
  const life = cls('Rings').mods.find((r) => r.fam === 'IncreasedLife');
  const one = addManual(state.item(), life, () => 0).item;
  for (const [rarity, orb, omen] of [['rare', 'exalt', 'om-hom-exal'], ['magic', 'regal', 'om-hom-coro']]) {
    state.item.set({ ...one, rarity });
    state.sel.set(CURRENCIES.find((m) => m.id === orb));
    state.omens.set([OMENS.find((o) => o.id === omen)]);
    // What the engine really gives, over evenly spread draws.
    const n = 4000;
    const came = {};
    for (let i = 0; i < n; i++) {
      const { fam } = apply(state.item(), state.data(), state.sel(), state.omens(), () => (i + 0.5) / n).added[0].row;
      came[fam] = (came[fam] ?? 0) + 1 / n;
    }
    const shown = Object.fromEntries(pool.poolShown().filter((g) => g.chance).map((g) => [g.fam, g.chance]));
    t.same(Object.keys(shown).sort(), Object.keys(came).sort(), `chances: com ${omen}, só aparecem os modificadores que podem vir`);
    t.ok(Object.keys(came).every((fam) => Math.abs((shown[fam] ?? 0) - came[fam]) < 0.002), `chances: com ${omen}, cada uma é a do jogo simulado`);
  }
  // Chaos: which modifier leaves is a draw of its own.
  state.classData.set(cls('Bows'));
  state.resetItem();
  let full = { ...state.item(), rarity: 'rare' };
  for (const gen of [1, 1, 1, 2, 2, 2]) full = addManual(full, cls('Bows').mods.find((r) => r.gen === gen && r.w > 0 && !full.mods.some((m) => m.row.fam === r.fam)), () => 0).item;
  state.item.set(full);
  state.sel.set(CURRENCIES.find((m) => m.id === 'chaos'));
  for (const omen of ['', 'om-sin-eras', 'om-whit']) {
    state.omens.set(OMENS.filter((o) => o.id === omen));
    const [out, n] = [6, 2000];
    const came = {};
    for (let i = 0; i < out * n; i++) {
      const draws = [((i % out) + 0.5) / out];
      const r = apply(full, state.data(), state.sel(), state.omens(), () => (omen === 'om-whit' ? null : draws.pop()) ?? (Math.floor(i / out) + 0.5) / n);
      const { fam, gen } = r.added[0].row;
      came[fam + gen] = (came[fam + gen] ?? 0) + 1 / (out * n);
    }
    const shown = pool.poolShown().filter((g) => g.chance);
    const off = Math.max(...Object.keys(came).map((k) => Math.abs((shown.find((g) => g.fam + g.gen === k)?.chance ?? 0) - came[k])));
    t.ok(off < 0.002 && shown.length === Object.keys(came).length, `chances: Chaos Orb ${omen || 'sem presságio'}, cada uma é a do jogo simulado (${off})`);
    const rows = pool.sides().flatMap((s) => s.rows);
    t.ok(rows.some((r) => r.g.onItem && r.g.chance) && rows.every((r, i) => !r.g.chance || !rows[i - 1] || rows[i - 1].g.gen !== r.g.gen || rows[i - 1].g.chance >= r.g.chance), 'chances: o modificador que pode sair e voltar fica na ordem das chances');
  }
}

// ---------- Modifiers: the chances of the Orb of Alchemy ----------
{
  const state = make('Bows');
  const pool = await open('craft-pool.component', 'CraftPoolComponent');
  const chances = () => pool.poolShown().map((g) => [g.fam, g.gen, g.chance]).sort();
  state.sel.set(CURRENCIES.find((m) => m.id === 'alchemy'));
  const normal = chances();
  let magic = state.item();
  for (const gen of [1, 2]) {
    magic = addManual(magic, cls('Bows').mods.find((r) => r.gen === gen && r.w > 0), () => 0).item;
    state.item.set(magic);
    t.same([magic.rarity, chances()], ['magic', normal], `chances: Orb of Alchemy em item mágico com ${magic.mods.length} modificador(es) sorteia tudo de novo, como no normal`);
  }
  // Prefixes that come, of the four, and what the panel says.
  const share = () => [1, 2].map((gen) => Math.round(pool.poolShown().reduce((s, g) => s + (g.gen === gen ? g.chance * 4 : 0), 0) * 1e6) / 1e6);
  for (const [slug, base] of [['Bows'], ['Ruby'], ['Rings', 'Dusk Ring'], ['Rings', 'Tenebrous Ring']]) {
    state.classData.set(cls(slug));
    state.resetItem(cls(slug).bases.find((b) => b.name === base));
    state.sel.set(CURRENCIES.find((m) => m.id === 'alchemy'));
    for (const omen of ['om-sin-alch', 'om-dex-alch']) {
      state.omens.set(OMENS.filter((o) => o.id === omen));
      const { mods } = apply(state.item(), state.data(), state.sel(), state.omens()).item;
      t.same(share(), [1, 2].map((gen) => mods.filter((m) => m.row.gen === gen).length), `chances: Orb of Alchemy com ${omen} em ${base ?? slug} mostra os dois lados que ela preenche`);
    }
  }
}

// ---------- What a side omen chooses ----------
{
  const state = make('Bows');
  const pool = await open('craft-pool.component', 'CraftPoolComponent');
  const says = (id) => {
    const o = OMENS.find((x) => x.id === id);
    state.sel.set(state.allMats().find((m) => m.action === o.actions[0]));
    state.omens.set([o]);
    return pool.limits().side;
  };
  const { PT_BR } = await import('../renderer/src/web/i18n/pt-BR.ts');
  t.same(['om-sin-alch', 'om-sin-eras', 'om-dex-ann', 'om-dex-crys', 'om-dex-exal', 'om-sin-coro', 'om-sin-necro', 'om-gr-exal'].map((id) => PT_BR[says(id)] ?? ''), ['o máximo de prefixos', 'remove só prefixos', 'remove só sufixos', 'remove só sufixos', 'só sufixos', 'só prefixos', 'só prefixos', ''], 'presságios de lado: o painel diz o que cada um escolhe, o que entra ou o que sai');
}

// ---------- Another screen and back ----------
{
  const visit = async () => {
    const state = new CraftState();
    provide(CraftState, state);
    const screen = await open('craft.component', 'CraftComponent');
    await screen.ngOnInit();
    flush();
    return { state, card: await open('craft-card.component', 'CraftCardComponent') };
  };
  const options = ({ state, card }) => (card.openReveal(), state.openReveal()?.opts.map((r) => r.id));
  const first = await visit();
  const rare = { ...first.state.item(), rarity: 'rare' };
  first.state.item.set(apply(rare, first.state.data(), first.state.bones().find((m) => m.name === 'Preserved Jawbone'), []).item);
  const seen = options(first);
  flush();
  t.same([seen.length, options(await visit())], [3, seen], 'revelar: sair do Craft e voltar mostra as mesmas opções, sem sorteio de graça');
}

// ---------- What the craft costs ----------
{
  Object.assign(PRICES, { 'Orb of Alchemy': { ex: 1 }, 'Chaos Orb': { ex: 3 }, 'Omen of Whittling': { ex: 10 }, 'Essence of the Abyss': { ex: 50 }, 'Omen of Sinistral Necromancy': { ex: 20 } });
  const state = make('Bows');
  const card = await open('craft-card.component', 'CraftCardComponent');
  const spending = await open('craft-spending.component', 'CraftSpendingComponent');
  const now = () => [state.item(), spending.usedList().map((x) => [x.name, x.n, x.total]), spending.usedCount(), spending.spent().ex ?? 0];
  const steps = [now()];
  const use = (name, omen, { keep = false, repeat = 1 } = {}) => {
    state.sel.set(state.allMats().find((m) => m.name === name));
    state.omens.set(OMENS.filter((o) => o.name === omen));
    state.keepOmens.set(keep);
    state.repeat.set(repeat);
    card.applyOnItem({});
    steps.push(now());
    return [...now().slice(1), state.omens().map((o) => o.name)];
  };
  use('Orb of Alchemy');
  t.same(use('Chaos Orb', 'Omen of Whittling', { keep: true, repeat: 5 }), [[['Chaos Orb', 5, 15], ['Omen of Whittling', 5, 50], ['Orb of Alchemy', 1, 1]], 11, 66, ['Omen of Whittling']], 'gasto: 5 usos com o presságio mantido contam 5 orbes e 5 presságios');
  t.same(use('Chaos Orb', 'Omen of Whittling', { repeat: 2 }), [[['Chaos Orb', 7, 21], ['Omen of Whittling', 6, 60], ['Orb of Alchemy', 1, 1]], 14, 82, []], 'gasto: sem manter, o presságio conta uma vez e sai');
  use('Essence of the Abyss');
  // No price: counted, and left out of the total.
  t.same(use('Preserved Jawbone', 'Omen of Sinistral Necromancy').slice(1), [16, 132, ['Omen of Sinistral Necromancy']], 'gasto: com a marca do Abismo no item, o presságio do osso não é gasto nem cobrado');
  t.ok(!spending.usedList().some((x) => x.name === 'Omen of Sinistral Necromancy') && state.item().mods.some((m) => m.unrevealed), 'gasto: o osso foi usado, sem o presságio na lista');
  steps.pop();
  while (steps.length) {
    const before = steps.pop();
    state.undo();
    t.ok(state.item() === before[0], 'desfazer: volta o item de antes do uso');
    t.same(now().slice(1), before.slice(1), 'desfazer: volta também o que tinha sido gasto');
  }
}

// ---------- Omens: another currency and undo ----------
{
  Object.assign(PRICES, { 'Exalted Orb': { ex: 1 }, 'Omen of Whittling': { ex: 10 }, 'Omen of Sinistral Exaltation': { ex: 5 } });
  const state = make('Bows');
  const card = await open('craft-card.component', 'CraftCardComponent');
  const pool = await open('craft-pool.component', 'CraftPoolComponent');
  const orb = (id) => state.sel.set(CURRENCIES.find((m) => m.id === id));
  const wear = (...ids) => state.omens.set(OMENS.filter((o) => ids.includes(o.id)));
  const on = () => state.omens().map((o) => o.id);
  let rare = { ...state.item(), rarity: 'rare' };
  for (const gen of [1, 2]) rare = addManual(rare, cls('Bows').mods.find((r) => r.gen === gen && r.w > 0), () => 0).item;
  state.item.set(rare);
  orb('exalt');
  const plain = pool.poolShown().map((g) => g.chance);
  wear('om-whit');
  t.same(pool.poolShown().map((g) => g.chance), plain, 'presságio de outra moeda: não mexe nas chances');
  state.repeat.set(2);
  card.applyOnItem({});
  state.repeat.set(1);
  t.same([state.item().mods.length, on(), state.used()], [4, ['om-whit'], { exalt: 2 }], 'presságio de outra moeda: a Exalted Orb funciona, e ele fica ativo sem ser cobrado');
  state.undo();
  wear('om-sin-exal', 'om-whit');
  orb('exalt');
  t.ok(pool.poolShown().every((g) => !g.chance || g.gen === 1), 'presságio de outra moeda: o da moeda em uso continua valendo nas chances');
  card.applyOnItem({});
  t.same([state.item().mods.at(-1).row.gen, on()], [1, ['om-whit']], 'presságio de outra moeda: só o da moeda usada é gasto');
  // Undo: the omens of before the step, as long as no other was chosen since.
  state.undo();
  t.same(on().sort(), ['om-sin-exal', 'om-whit'], 'desfazer: o presságio gasto volta a ficar ativo, junto com o que esperava');
  const spend = (id) => (wear(id), orb('exalt'), card.applyOnItem({}));
  spend('om-sin-exal');
  spend('om-dex-exal');
  const back = [on()];
  for (let i = 0; i < 2; i++) back.push((state.undo(), on()));
  t.same(back, [[], ['om-dex-exal'], ['om-sin-exal']], 'desfazer: passo a passo, volta o presságio de cada uso');
  spend('om-sin-exal');
  wear('om-gr-exal');
  state.undo();
  t.same(on(), ['om-gr-exal'], 'desfazer: o presságio escolhido depois do uso fica');
  state.keepOmens.set(true);
  spend('om-dex-exal');
  state.undo();
  t.same(on(), ['om-dex-exal'], 'desfazer: com "manter ativo", ele continua ativo');
  state.keepOmens.set(false);
  // Abyssal Echoes is spent on the options of a hidden modifier: it comes back with the bone, together with its cost.
  wear();
  state.used.set({});
  state.sel.set(state.allMats().find((m) => m.name === 'Preserved Jawbone'));
  card.applyOnItem({});
  const reveal = await open('craft-reveal.component', 'CraftRevealComponent');
  card.openReveal();
  wear('om-echoes');
  reveal.rerollReveal();
  reveal.pickReveal(state.openReveal().opts[0]);
  t.same([on(), state.used()['om-echoes']], [[], 1], 'desfazer: o presságio dos ecos foi gasto');
  state.undo();
  t.same([on(), state.used()['om-echoes']], [[], 1], 'desfazer a escolha: as opções trocadas continuam, e o presságio também');
  state.undo();
  t.same([on(), state.used()], [['om-echoes'], {}], 'desfazer o osso: o presságio dos ecos volta com o custo');
}

// ---------- Undo and an omen the player switched off ----------
{
  const state = make('Bows');
  const card = await open('craft-card.component', 'CraftCardComponent');
  const mats = await open('craft-materials.component', 'CraftMaterialsComponent');
  const click = (id) => mats.chooseOmen(OMENS.find((o) => o.id === id));
  const on = () => state.omens().map((o) => o.id);
  const exalt = () => (state.sel.set(CURRENCIES.find((m) => m.id === 'exalt')), card.applyOnItem({}));
  const restart = (keep) => (state.resetItem(), state.item.set({ ...state.item(), rarity: 'rare' }), state.keepOmens.set(keep));
  restart(true);
  click('om-sin-exal');
  exalt();
  exalt();
  click('om-sin-exal');
  state.undo();
  const first = on();
  state.undo();
  t.same([first, on(), state.item().mods.length], [[], [], 0], 'desfazer: o presságio desligado depois do uso não volta ligado, em nenhum passo');
  restart(false);
  click('om-sin-exal');
  exalt();
  state.undo();
  t.same(on(), ['om-sin-exal'], 'desfazer: o presságio gasto volta');
  exalt();
  exalt();
  state.undo();
  state.undo();
  click('om-sin-exal');
  t.same(on(), [], 'desfazer: o presságio que voltou pode ser desligado');
  restart(true);
  click('om-sin-exal');
  exalt();
  click('om-dex-exal');
  click('om-dex-exal');
  state.undo();
  t.same(on(), [], 'desfazer: o presságio trocado pelo do outro lado também não volta');
}

// ---------- Vaal Orb on a jewel: what the screen says ----------
{
  const state = make('Ruby');
  const orb = CURRENCIES.find((m) => m.id === 'vaal');
  state.item.set(apply(state.item(), state.data(), CURRENCIES.find((m) => m.id === 'alchemy'), []).item);
  let r;
  do r = apply(state.item(), state.data(), orb, []);
  while (r.outcome !== 'values');
  t.ok(state.resultText(orb, r).includes('craft.vaal.values'), 'Vaal Orb em joia: a tela diz que os valores mudaram');
  t.same(state.matDesc(orb), 'craft.desc.vaal', 'Vaal Orb em joia: a descrição é a mesma dos outros itens');
}

// ---------- Forgemarks and the Reforging Bench ----------
{
  const state = make('Bows');
  const card = await open('craft-card.component', 'CraftCardComponent');
  const take = (name) => state.sel.set(state.allMats().find((m) => m.name === name));
  const ev = { preventDefault: () => undefined, stopPropagation: () => undefined };
  take('Orb of Alchemy');
  card.applyOnItem(ev);
  const uids = state.item().mods.map((m) => m.uid);
  // The mark takes the line's place.
  const marked = () => state.item().mods.map((m, i) => m.uid !== uids[i] && !!m.mark);
  take('Sanguine Iron');
  card.onMod({ uid: uids[2] }, ev);
  t.same(marked(), [false, false, true, false], 'marca da forja: o clique marca a linha clicada, e só ela');
  take('Sanguine Iron');
  card.onModKey({ uid: uids[1] }, ev);
  t.same(marked(), [false, true, true, false], 'marca da forja: a tecla marca a linha em foco');
  const before = state.item();
  state.reforge();
  t.same([state.item().mods.filter((m) => m.mark).length, state.item().mods.filter((m) => m.fractured).length], [0, 2], 'bancada: as duas marcas viram modificadores fraturados');
  state.undo();
  t.ok(state.item() === before, 'bancada: desfazer devolve o item com as marcas');
}

// ---------- Vaal Orb: the special result ----------
for (const [slug, quality, what] of [['Body_Armours_str', { value: 20 }, 'craft.vaal.socket'], ['Body_Armours_str', undefined, 'craft.vaal.socket'], ['Wands', undefined, 'craft.quality']]) {
  const state = make(slug);
  const orb = CURRENCIES.find((m) => m.id === 'vaal');
  const from = { ...state.item(), sockets: 2, quality };
  let r;
  do r = apply(from, cls(slug), orb, []);
  while (r.outcome !== 'special');
  t.ok(state.resultText(orb, r).includes(what), `Vaal Orb: o resultado especial diz o que o item ganhou (${slug}${quality ? ' com qualidade' : ''}): ${state.resultText(orb, r)}`);
}

// ---------- Hinekora's Lock ----------
{
  const state = make('Bows');
  const card = await open('craft-card.component', 'CraftCardComponent');
  const life = cls('Bows').mods.find((r) => r.gen === 1 && r.w > 0);
  const rare = { ...addManual(state.item(), life, () => 0).item, rarity: 'rare' };
  const orb = (id) => state.sel.set(CURRENCIES.find((m) => m.id === id));
  // Several times: without the omen some previews would still match by luck.
  for (const [omen, gen] of Array(6).fill([['om-sin-exal', 1], ['om-dex-exal', 2]]).flat()) {
    state.item.set(rare);
    orb('lock');
    card.applyOnItem({});
    orb('exalt');
    state.omens.set([OMENS.find((o) => o.id === omen)]);
    const seen = state.foreseen();
    card.applyOnItem({});
    const mod = state.item().mods.at(-1);
    t.same([seen, mod.row.gen], ['craft.foreseen' + JSON.stringify({ what: 'craft.added' + JSON.stringify({ mod: modText(mod, 'en') }) }), gen], `trança de Hinekora: a prévia com ${omen} é o que vem`);
  }
}

t.done();
