// Usage: npm run test:regex-create
// Regex, the Create screens (Vendor and Modifiers): the text that goes to the clipboard, what "Save" keeps, a list that does
// not load, picks that no longer make sense and the game's limit.
import { clipboard, config, net, saved, setRegex, state, turn } from './fixtures/regex-screens.mjs';
import { collector } from './fixtures/test-harness.mjs';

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
