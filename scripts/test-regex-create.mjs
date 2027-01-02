// Usage: npm run test:regex-create
// Regex, the Create screens (Vendor and Modifiers): the text that goes to the clipboard, what "Save" keeps, a list that does
// not load, picks that no longer make sense and the game's limit.
import { clipboard, config, net, price, saved, setRegex, state, turn } from './fixtures/regex-screens.mjs';
import { collector, provide } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('regex: criar e salvar');
const web = '../renderer/src/web/stash-search/';
const { ModRegexComponent } = await import(web + 'mod-regex.component.ts');
const { RegexVendorCreateComponent } = await import(web + 'regex-vendor-create.component.ts');
const { VENDOR_CLASSES, VENDOR_GROUPS } = await import(web + 'vendor-regex.ts');

// ---------- Modifiers: list that does not load, picks and game language ----------
const mods = new ModRegexComponent();
mods.kind.set('base');
{
  net.online = false;
  mods.groups();
  await turn();
  ok(mods.failed() && !mods.groups().length, 'lista que não carrega: a tela mostra o erro');
  net.online = true;
  mods.retry();
  mods.groups();
  await turn();
  ok(!mods.failed() && mods.groups().length === 2, 'tentar de novo: a lista aparece');
}
const line = (n, g = 0) => mods.groups()[g].rows[n].line;
// As the game does: every quoted part must be somewhere in the item's text.
const finds = (c, item) => c.result().text.match(/"[^"]+"/g).every((part) => new RegExp(part.slice(1, -1), 'i').test(item.replaceAll('#', '25')));
const playIn = (gameNames) => config.set({ ...config(), ui: { gameNames } });
{
  clipboard.text = 'do jogador';
  await mods.copyNow();
  mods.save(false);
  same([clipboard.text, saved().length], ['do jogador', 0], 'nada escolhido: não copia nem salva');
  const pick = line(3);
  mods.cycle(pick.key);
  const ring = { en: `Item Class: Rings\nRarity: Rare\n${pick.en}`, pt: `Classe do Item: Anéis\nRaridade: Raro\n${pick.pt}` };
  const plain = `Item Class: Rings\nRarity: Rare\n${line(6).en}`;
  same([finds(mods, ring.en), finds(mods, ring.pt), finds(mods, plain)], [true, false, false], 'jogo em inglês: a busca acha só o anel com a linha escolhida');
  await mods.copyNow();
  same([clipboard.text, mods.done()], [mods.result().text, 'copy'], 'copiar: vai a busca da tela');
  await turn(2000);
  same(mods.done(), '', 'o aviso de copiado some');
  playIn('pt');
  same([finds(mods, ring.en), finds(mods, ring.pt)], [false, true], 'jogo em português: a busca acha o mesmo anel em português');
  playIn('en');
}

const vendor = new RegexVendorCreateComponent();
{
  state.toggleClass('boots');
  const boots = ['Item Class: Boots\nRarity: Rare', 'Classe do Item: Botas\nRaridade: Raro'];
  const found = () => boots.map((item) => finds(vendor, item));
  const en = found();
  playIn('pt');
  same([en, found()], [[true, false], [false, true]], 'vendedor: a busca sai no idioma do jogo');
  playIn('en');
}

// ---------- Movement speed is named in the game's language, like the other modifiers ----------
{
  state.moveSpeed.set(30);
  state.toggleOption('defmods', 'life');
  const shown = () => [vendor.chips().map((c) => c.name), vendor.suggestedName()];
  const en = shown();
  playIn('pt');
  same([en, shown()], [
    [['Boots', 'Movement Speed ≥ 30%', 'Maximum Life'], 'Boots — Movement Speed ≥ 30% + Maximum Life'],
    [['Botas', 'Velocidade de movimento ≥ 30%', 'Vida máxima'], 'Botas — Velocidade de movimento ≥ 30% + Vida máxima'],
  ], 'vendedor: velocidade de movimento sai no idioma do jogo');
  playIn('en');
}

// ---------- Copy and "Save", the same on both Create screens ----------
const builders = {
  Vendedor: { c: vendor, done: state.done, name: state.saveName, pick: (n) => state.toggleClass(['boots', 'gloves', 'belts', 'rings'][n]), clear: () => state.resetVendor() },
  Modificadores: { c: mods, done: mods.done, name: mods.saveName, pick: (n) => mods.cycle(line(n + 6, 1).key), clear: () => mods.reset() },
};
for (const [label, { c, done, name, pick, clear }] of Object.entries(builders)) {
  setRegex({ saved: [] });
  clear();
  pick(0);
  await turn(3000);
  clipboard.works = false;
  await c.copyNow();
  same([done(), state.toast()], ['', 'regex.copyFail'], `${label}: área de transferência ocupada avisa e não diz que copiou`);
  clipboard.works = true;
  const suggested = c.suggestedName();
  c.save(false);
  await turn();
  same(saved().map((s) => [s.name, s.variants[0], s.fav]), [[suggested, c.result().text, false]], `${label}: salvar sem nome usa a sugestão`);
  name.set('  Minha busca ');
  c.save(true);
  await turn();
  same(saved().map((s) => [s.name, s.fav]), [['Minha busca', true]], `${label}: salvar a mesma busca de novo troca o nome e a estrela`);
  c.save(false);
  await turn();
  same(saved().map((s) => [s.name, s.fav]), [['Minha busca', true]], `${label}: e mais uma vez não perde o nome nem a estrela`);
  // Regression (Vendor): the name of the last save stayed in the box, so two searches had the same name in the F6 menu.
  pick(1);
  await turn();
  const other = c.suggestedName();
  c.save(false);
  await turn();
  same(saved().map((s) => s.name), [other, 'Minha busca'], `${label}: outra busca depois de salvar é nova, com nome próprio`);

  const [, first] = saved();
  clear();
  state.customizeSaved(first);
  await turn();
  same([name(), c.result().text], ['Minha busca', first.variants[0]], `${label}: abrir para editar traz o nome e as escolhas`);
  pick(2);
  await turn();
  c.save(false);
  await turn();
  const edited = saved()[1];
  same([saved().length, edited.id, edited.name, edited.fav, edited.variants[0]], [2, first.id, 'Minha busca', true, c.result().text], `${label}: salvar a editada muda a mesma busca`);
  ok(edited.variants[0] !== first.variants[0], `${label}: com o texto novo`);

  // The one just saved, opened again from the list, is an edit too and not a new search.
  state.customizeSaved(edited);
  pick(3);
  await turn();
  c.save(false);
  await turn();
  same(saved().map((s) => s.name), [other, 'Minha busca'], `${label}: abrir de novo a que acabou de salvar também muda a mesma busca`);
  state.customizeSaved(saved()[1]);
  await turn();
  clear();
  pick(0);
  await turn();
  const kept = saved()[1].variants[0];
  c.save(false);
  await turn();
  same([saved().map((s) => s.name), saved()[2].variants[0]], [[suggested, other, 'Minha busca'], kept], `${label}: depois de "Limpar", salvar cria outra e não passa por cima da que estava aberta`);
}

// ---------- Price ----------
{
  setRegex({ saved: [] });
  mods.reset();
  mods.cycle(line(6, 1).key);
  await turn();
  const plain = mods.result().text;
  price.set({ max: 8, currency: 'chaos' });
  ok(mods.result().text !== plain && mods.result().text.includes('"(/o|ice) [1-8] chao"'), 'preço: entra na busca da tela');
  mods.save(false);
  await turn();
  same([saved()[0].sel.price, saved()[0].variants[0]], [{ max: 8, currency: 'chaos' }, mods.result().text], 'preço: vai com a busca salva');
  mods.reset();
  same([price(), mods.canClear()], [null, false], 'preço: Limpar tira ele também');
  state.customizeSaved(saved()[0]);
  await turn();
  same(mods.result().text, plain, 'preço: não fica escondido nas escolhas');
  mods.save(false);
  await turn();
  ok(!('price' in saved()[0].sel), 'preço: salvar de novo sem ele tira da busca');
  mods.reset();
}

// ---------- Number fields show the value in use ----------
{
  const names = (...list) => Object.fromEntries(list.map((n) => [n, class {}]));
  Object.assign(globalThis.__harnessModules, {
    '../background/data.service': names('DataService'),
    '../map-check/waystone-trade.service': names('WaystoneTradeService'),
    '../ui/busy.directive': names('BusyDirective'),
  });
  provide(globalThis.__harnessModules['../background/data.service'].DataService, {});
  provide(globalThis.__harnessModules['../map-check/waystone-trade.service'].WaystoneTradeService, {});
  const { RegexSearchPanelComponent } = await import(web + 'regex-search-panel.component.ts');
  const panel = new RegexSearchPanelComponent();
  panel.chips.set(['a', 'b', 'c'].map((id) => ({ id, name: id, state: 'want' })));
  const typed = (value, use) => {
    const el = { value };
    use(el);
    return el.value;
  };
  same(['9', '0', '', '2'].map((v) => typed(v, (el) => panel.setN(el))), ['3', '1', '1', '2'], 'pelo menos N: o campo mostra o número corrigido');
  const level = { id: 'req', label: '', value: 0, max: 99 };
  same(['0', '150', '05', '-3', '12', ''].map((v) => typed(v, (el) => panel.typeNumber(level, el))), ['', '99', '5', '', '12', ''], 'nível: o campo mostra o número corrigido');
  const key = line(3).key;
  same(['-5', '99999', '0', '12'].map((v) => typed(v, (el) => mods.setMin(key, el))), ['', '9999', '', '12'], 'mínimo do modificador: o campo mostra o número corrigido');
  mods.reset();
}

// ---------- Too long for the game's search box ----------
{
  mods.setClass('jewels');
  mods.groups();
  await turn();
  mods.toggleGroup(mods.groups()[0]);
  const before = [clipboard.text, saved().length];
  ok(mods.result().cut.length > 0 && mods.cutNames().length === mods.result().cut.length && mods.result().text.length <= 250, 'escolhas demais: o que não cabe fica de fora e aparece na tela');
  state.resetVendor();
  for (const o of VENDOR_CLASSES.flatMap((g) => g.options)) state.toggleClass(o.id);
  for (const g of VENDOR_GROUPS) for (const o of g.options) state.toggleOption(g.id, o.id);
  ok(vendor.result().over, 'vendedor com tudo marcado passa do limite');
  await vendor.copyNow();
  vendor.save(true);
  same([clipboard.text, saved().length], before, 'busca acima do limite: não copia nem salva');
  mods.reset();
  mods.setClass('gloves');
  mods.groups();
  await turn();
  for (const b of mods.baseList()) mods.toggleBase(b.en);
  ok(mods.result().over, 'modificadores com todas as bases marcadas passam do limite');
  await mods.copyNow();
  mods.save(true);
  same([clipboard.text, saved().length], before, 'modificadores acima do limite: também não copia nem salva');
  mods.reset();
}

// ---------- Picks that no longer make sense ----------
{
  mods.setClass('gloves');
  mods.groups();
  await turn();
  const attrs = mods.usedAttrs();
  const all = mods.groups().flatMap((g) => g.rows.map((r) => r.line));
  const only = all.find((l) => l.subs.length === 1 && attrs.includes(l.subs[0]));
  mods.cycle(only.key);
  mods.setAttr(attrs.find((a) => a !== only.subs[0]));
  mods.setAttr('');
  same([mods.chips(), mods.result().text], [[], ''], 'trocar o tipo tira o que não sai nele, e não volta escondido');
  mods.reset();
  mods.setAllMods(true);
  mods.groups();
  await turn(60);
  const foreign = mods.groups().flatMap((g) => g.rows).find((r) => r.other);
  mods.cycle(foreign.line.key);
  same(mods.chips().length, 1, 'todos os equipamentos: dá para escolher de outra classe');
  mods.setAllMods(false);
  same([mods.chips(), mods.sel().mods], [[], {}], 'voltar para a classe tira o que era de outra');
}

done();
