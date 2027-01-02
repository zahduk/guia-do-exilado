// Usage: npm run test:craft-bases
// Craft simulator, picked from the list and taken from a copied item: bases that share a name (Two-Stone Ring, the Runeforged and
// Runemastered ones) and the base that also takes the modifiers of another class (Grasping Mail).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, collector, installTsHarness, provide } from './fixtures/test-harness.mjs';
import { transpileTs } from './fixtures/transpile-hook.mjs';

const { ok, same, done } = collector('bases do craft');

class DataService {}
class I18n {}
class ConfigService {}
class IconsService {}
class CharacterService {}
installTsHarness({
  virtual: {
    '@angular/common': { NgTemplateOutlet: class {} },
    '../background/bridge': { bridge: () => ({}) },
    '../background/config.service': { ConfigService },
    '../background/data.service': { DataService },
    '../background/icons.service': { IconsService },
    '../i18n/i18n': { I18n, TPipe: class {} },
    '../my-character/character.service': { CharacterService },
    '../ui/icon.component': { IconComponent: class {} },
    '../ui/select.component': { SelectComponent: class {} },
    '../ui/modal.component': { ModalComponent: class {} },
    '../ui/weapon-sets.component': { WeaponSetsComponent: class {} },
    '@angular/router': { RouterLink: class {} },
    '../builds/follow/follow-art.service': { FollowArtService: class FollowArtService {} },
    '../builds/follow/follow-doll.component': { FollowDollComponent: class {} },
    '../builds/follow/follow-item-tip.service': { FollowItemTips: class FollowItemTips {}, followRarity: () => 'rare' },
    ...Object.fromEntries(['CharacterDialog', 'History', 'Item', 'Materials', 'Pool', 'Price', 'Setup', 'Spending'].map((n) => [`./craft-${n.replace('D', '-d').toLowerCase()}.component`, { [`Craft${n}Component`]: class {} }])),
  },
});
// The effects of the screens are kept, so a test can run one.
const effects = [];
Object.assign(globalThis.__harnessModules['@angular/core'], { effect: (fn) => effects.push(fn), resource: () => ({ hasValue: () => false }), HostListener: () => () => undefined });
transpileTs();
globalThis.localStorage = { getItem: () => null, setItem: () => undefined };
globalThis.fetch = async (url) => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/public', url), 'utf8')) });
let lang = 'en';
provide(I18n, { t: (k) => k });
provide(DataService, { gameName: (n) => n, namesMode: () => lang });
provide(ConfigService, { config: () => ({}) });
provide(CharacterService, { shown: () => false });
provide(IconsService, { load: async () => undefined });
const web = '../renderer/src/web/craft/';
const { CraftDataService } = await import(web + 'craft-data.service.ts');
const cd = new CraftDataService();
provide(CraftDataService, cd);
await cd.loadIndex();
const index = cd.index();
const classes = new Map(await Promise.all(index.classes.map(async (c) => [c.slug, await cd.loadClass(c.slug)])));
const { CraftState } = await import(web + 'craft.state.ts');
const { CraftSetupComponent } = await import(web + 'craft-setup.component.ts');
const { CURRENCIES, apply, defaultSockets, poolGroups, sacrificeMaterial } = await import(web + 'craft-engine.ts');
const { isOneWide } = await import('../renderer/src/web/ui/socket-art.ts');
const state = new CraftState();
provide(CraftState, state);
const setup = new CraftSetupComponent();
const picked = () => [state.item().base.name, ...state.item().base.implicit];
const bodyOf = ({ name, implicit, props, req }) => JSON.stringify([name, implicit, props, req]);

// ---------- Texts ----------
same([...new Set([...classes.values()].flatMap((d) => d.sockets.flatMap((s) => [s.en, s.pt])))].filter((t) => /, .*\[\d+\]$/.test(t)), [], 'nenhum augment mostra o nome interno de uma linha escondida');
const textsOf = (d) => [...d.bases.flatMap((b) => [...b.implicit, ...b.ptImplicit]), ...[d.mods, d.essences, d.alloys ?? [], d.liquids ?? [], d.desecrated, d.sockets, ...d.sources.map((s) => s.rows)].flat().flatMap((r) => [r.en, r.pt])];
// The "hidden" ones stay in the data and the screen leaves them out.
same([...new Set([...classes.values()].flatMap(textsOf).flatMap((t) => t.split('\n')))].filter((l) => /^[a-z][^A-Z]*\[[-\d,.]+\]$/.test(l) && !/hidden/.test(l)), [], 'nenhum texto do craft é o nome interno de um atributo do jogo');

// ---------- The list ----------
await state.pickClass('Rings');
const twoStone = setup.baseOptions().filter((o) => o.label.startsWith('Two-Stone Ring'));
const resists = ['Fire and Cold', 'Fire and Lightning', 'Cold and Lightning'];
same(twoStone.map((o) => o.label).sort(), resists.map((r) => `Two-Stone Ring · +12–16% to ${r} Resistances`).sort(), 'o rótulo diz qual anel é');
for (const r of resists) {
  setup.pickBase(twoStone.find((o) => o.label.includes(r)).value);
  same(picked(), ['Two-Stone Ring', `+(12—16)% to ${r} Resistances`], `escolher ${r}`);
  same(setup.baseOptions().find((o) => o.value === setup.baseValue())?.label.includes(r), true, `a lista mostra ${r} escolhido`);
}
state.resetItem();
same(picked(), ['Two-Stone Ring', '+(12—16)% to Cold and Lightning Resistances'], 'recomeçar mantém a base escolhida');
same(setup.baseOptions().find((o) => o.label.startsWith('Ruby Ring')).label, 'Ruby Ring (8)', 'base de nome único continua só com o nome e o nível');

for (lang of ['en', 'pt'])
  for (const [slug, data] of classes) {
    await state.pickClass(slug);
    const labels = new Map();
    let wrong = 0;
    for (const o of setup.baseOptions()) {
      setup.pickBase(o.value);
      const base = bodyOf(state.item().base);
      if (labels.has(o.label) && labels.get(o.label) !== base) wrong++;
      labels.set(o.label, base);
    }
    same([wrong, new Set(labels.values()).size], [0, new Set(data.bases.map(bodyOf)).size], `${slug} (${lang}): toda base diferente tem o seu rótulo e pode ser escolhida`);
  }
lang = 'en';

// ---------- The quality field ----------
{
  const type = (value) => {
    const field = { value: String(value) };
    setup.setQuality(field);
    return [field.value, state.item().quality];
  };
  await state.pickClass('Bows');
  same([type(99), type(-3), type(12)], [['20', { value: 20 }], ['0', undefined], ['12', { value: 12 }]], 'qualidade digitada fica entre 0 e o máximo');
  const steps = state.history().length;
  type(12);
  same(state.history().length, steps, 'a mesma qualidade não vira outro passo');
  state.undo();
  state.undo();
  same([state.item().quality, state.history().map((h) => h.label)], [{ value: 20 }, ['quality']], 'desfazer volta a qualidade');
  await state.pickClass('Rings');
  same(setup.kindOptions().length, 14, 'anel: nenhuma e os 13 tipos');
  setup.setKind('life');
  same([type(8), (setup.setKind('fire'), state.item().quality)], [['8', { kind: 'life', value: 8 }], { kind: 'fire', value: 8 }], 'anel: tipo novo começa no máximo, trocar de tipo mantém o número');
  setup.setKind('');
  same(state.item().quality, undefined, 'anel: Nenhuma tira a qualidade');
  await state.pickClass('Belts');
  same(setup.qualityUse(), '', 'cinto não tem qualidade');
}

// ---------- A copied item ----------
const REQ = /\d+ (?:Str|Dex|Int)/g;
const copied = (cls, base, mods = []) =>
  [
    `Item Class: ${cls}\nRarity: Rare\nDoom Song\n${base.name}`,
    base.props.filter((p) => !p.startsWith('Base Movement Speed')).join('\n'),
    // The level asked can come from a modifier, the attributes only from the base.
    `Requires: ${['Level 78', ...(base.req.match(REQ) ?? [])].join(', ')}`,
    'Item Level: 80',
    ...base.implicit.filter((l) => !/hidden/.test(l)).map((l) => (l.startsWith('Grants Skill: ') ? l.replace(': ', ': Level 19 ') : `{ Implicit Modifier }\n${l.replace(/\(([\d.]+)—([\d.]+)\)/g, '$1($1-$2)')}`)),
    mods.map(([side, text]) => `{ ${side} Modifier "X" (Tier: 1) }\n${text}`).join('\n'),
  ]
    .filter(Boolean)
    .join('\n--------\n');

await state.importText(copied('Rings', { name: 'Two-Stone Ring', props: [], req: '', implicit: ['+(12—16)% to Cold and Lightning Resistances'] }, [['Prefix', '+92(85-99) to maximum Life'], ['Suffix', '+40(36-40)% to Fire Resistance']]));
same([picked(), state.item().mods.length], [['Two-Stone Ring', '+(12—16)% to Cold and Lightning Resistances'], 2], 'anel copiado: o implícito diz qual base é, não os modificadores');

// Every base that shares its name, in its class or in another one of the same kind.
const byName = new Map();
for (const c of index.classes) for (const base of classes.get(c.slug).bases) byName.set(`${c.title.en}|${base.name}`, [...(byName.get(`${c.title.en}|${base.name}`) ?? []), { slug: c.slug, title: c.title.en, base }]);
const shared = [...byName.values()].filter((list) => list.length > 1).flat();
ok(shared.length > 80, `bases de nome repetido: ${shared.length}`);
for (const { slug, title, base } of shared) {
  await state.importText(copied(title, base, [['Prefix', '+92(85-99) to maximum Life']]));
  same([state.slug(), bodyOf(state.item().base)], [slug, bodyOf(base)], `importar ${base.name} (${base.req})`);
}

// ---------- "Can roll Ring Modifiers" ----------
const RING = ['increased Rarity of Items found', 'increased Cast Speed', 'to all Elemental Resistances'];
const FLAT_EVASION = /^\+\(?[\d—]+\)? to Evasion Rating$/;
const flat = (r) => r.fam === 'IncreasedEvasionRating' && FLAT_EVASION.test(r.en);
const pool = () => poolGroups(state.item(), state.data(), { rarity: 'rare' }).groups;
ok(classes.get('Rings').mods.some(flat), 'o anel tem evasão fixa');
let mails = 0;
for (const { slug } of index.classes.filter((c) => c.slug.startsWith('Body_Armours_'))) {
  await state.pickClass(slug);
  const wrong = [];
  for (const o of setup.baseOptions()) {
    setup.pickBase(o.value);
    const mail = /Grasping Mail/.test(state.item().base.name);
    mails += mail ? 1 : 0;
    const groups = pool();
    const found = RING.filter((t) => groups.some((g) => g.chance > 0 && g.lines.some((l) => l.row.en.includes(t))));
    const sum = groups.reduce((n, g) => n + g.chance, 0);
    if (found.length !== (mail ? RING.length : 0) || Math.abs(sum - 1) > 1e-9 || groups.some((g) => g.rows.some((r) => flat(r.row)))) wrong.push([state.item().base.name, found, sum]);
  }
  same(wrong, [], `${slug}: só a Grasping Mail recebe os modificadores de anel, menos a evasão fixa`);
}
ok(mails >= 9, `Grasping Mail: ${mails}`);

// Corruption and Bloodmarks follow the same rule.
const RING_ENCHANT = /to maximum Mana$|to all Elemental Resistances$|increased Skill Speed$|Rarity of Items found$/;
const vaal = CURRENCIES.find((m) => m.id === 'vaal');
await state.pickClass('Body_Armours_str_dex_int');
for (const o of setup.baseOptions().filter((x) => /Grasping Mail|Golden Mantle/.test(x.label))) {
  setup.pickBase(o.value);
  const mail = /Grasping Mail/.test(state.item().base.name);
  const got = new Set();
  let better = 0;
  for (let i = 0; i < 1500; i++) {
    const r = apply({ ...state.item(), rarity: 'rare', mods: [{ uid: 1, row: state.data().mods[0], vals: [], src: 'explicit', fractured: false }] }, state.data(), vaal, []);
    const line = r.item.enchants?.[0].row.en;
    if (!line || got.has(line)) continue;
    got.add(line);
    if (r.item.mods.length && apply(r.item, state.data(), sacrificeMaterial(state.data()), []).ok) better++;
  }
  same([[...got].filter((l) => RING_ENCHANT.test(l)).length, got.size, better], mail ? [4, 19, 19] : [0, 8, 8], `${o.label}: encantamentos da Vaal Orb`);
  same(state.marks().filter((m) => m.vial).map((m) => m.name), ['Bloodvial of Eldra', ...(mail ? ['Bloodvial of Rithva'] : [])], `${o.label}: Bloodvials`);
}

const mail = classes.get('Body_Armours_str_dex_int').bases.find((b) => b.name === 'Grasping Mail');
await state.importText(copied('Body Armours', mail, [['Prefix', '+92(85-99) to maximum Life'], ['Prefix', '16(16-19)% increased Rarity of Items found'], ['Suffix', '10(9-12)% increased Cast Speed']]));
same([picked()[0], state.item().mods.length, state.toast()?.text], ['Grasping Mail', 3, 'craft.import.ok'], 'Grasping Mail copiada fica com os modificadores de anel');

// Two items pasted one after the other: the first one takes longer to load, and the last one stays.
{
  const load = state.loadClass;
  const slow = Promise.withResolvers();
  state.loadClass = async (slug) => (/^Rings/.test(slug) && (await slow.promise), load.call(state, slug));
  const ring = classes.get('Rings').bases[0];
  const first = state.importText(copied('Rings', ring, []));
  await state.importText(copied('Body Armours', mail, []));
  slow.resolve();
  same([await first, state.item().base.name], [true, 'Grasping Mail'], 'colar outro item enquanto o primeiro abre: fica o último');

  const wait = Promise.withResolvers();
  state.loadClass = async (slug) => (/^Rings/.test(slug) && (await wait.promise), load.call(state, slug));
  const late = state.importText(copied('Rings', ring, []));
  await state.pickClass('Belts');
  wait.resolve();
  await late;
  same([state.slug(), state.loading()], ['Belts', false], 'escolher outra classe enquanto o item abre: fica a classe escolhida');

  const picked = Promise.withResolvers();
  state.loadClass = async (slug) => (slug === 'Belts' && (await picked.promise), load.call(state, slug));
  const pick = state.pickClass('Belts');
  await state.importText(copied('Body Armours', mail, []));
  picked.resolve();
  await pick;
  same([state.item().base.name, state.loading()], ['Grasping Mail', false], 'colar um item enquanto a classe abre: o aviso de carregando sai');
  state.loadClass = load;
}

// Sockets go one under the other only on what takes one square of width in the inventory (the size is the game's, not the picture's).
for (const [slug, wide] of [['Wands', false], ['Staves', false], ['Spears', false], ['Daggers', false], ['Quarterstaves', true], ['Bows', true], ['Two_Hand_Swords', true], ['Helmets_int', true]]) {
  const d = classes.get(slug);
  const base = d.bases[0].name;
  same(isOneWide(base), !wide, `${slug}: ${base} ocupa ${wide ? 'dois quadrados' : 'um quadrado'} de largura`);
}
same([isOneWide('Heavy Obsidian Dagger of Skill'), isOneWide('Heavy Crude Bow of Skill'), isOneWide('')], [true, false, false], 'item mágico: a base vem no meio do nome');
same(isOneWide('Runic Fork'), false, 'a varinha larga do jogo tem os encaixes lado a lado');

// Leaving the tab makes a new CraftState: the options of a hidden modifier stay the ones already rolled, and so does the used Abyssal Echoes.
const hidden = state.item();
state.showReveal(hidden, () => ['a']);
state.keepReveal({ ...state.openReveal(), opts: ['b'], rerolled: true });
const back = new CraftState();
back.item.set(hidden);
back.showReveal(hidden, () => ['c']);
same([back.openReveal().opts, back.openReveal().rerolled], [['b'], true], 'trocar de aba não sorteia outras opções');
await back.pickClass('Rings');
same(cd.reveals.size, 0, 'item novo começa sem opções guardadas');

// ---------- An item of the character over a craft in progress ----------
{
  const ring = copied('Rings', { name: 'Ruby Ring', props: [], req: '', implicit: ['+(20—30)% to Fire Resistance'] }, [['Prefix', '+92(85-99) to maximum Life']]);
  await state.pickClass('Bows');
  await state.requestImport(ring);
  same([state.slug(), state.item().mods.length, state.replaceAsk()], ['Rings', 1, null], 'sem ações no histórico, o item do personagem entra direto');
  await state.pickClass('Bows');
  const bow = state.item();
  state.history.set([{ item: bow, used: {}, label: 'x' }]);
  state.used.set({ chaos: 1 });
  await state.requestImport(ring);
  same([state.item() === bow, state.history().length, state.used().chaos, state.replaceAsk() === ring], [true, 1, 1, true], 'com ações no histórico, pergunta antes e não mexe em nada');
  await state.importText(state.replaceAsk());
  same([state.slug(), state.history().length, Object.keys(state.used()).length, state.replaceAsk()], ['Rings', 0, 0, null], 'depois do sim, o item entra e o histórico e o gasto são zerados');
}

// ---------- The item sent from another screen, and the character's window ----------
{
  const { CraftComponent } = await import(web + 'craft.component.ts');
  provide(CraftDataService, cd);
  provide(CraftState, state);
  const ring = copied('Rings', { name: 'Ruby Ring', props: [], req: '', implicit: ['+(20—30)% to Fire Resistance'] }, [['Prefix', '+92(85-99) to maximum Life']]);
  const send = async (confirm, raw = ring) => {
    effects.length = 0;
    const screen = new CraftComponent();
    screen.ready.set(true);
    cd.pendingImport.set({ raw, confirm });
    effects[0]();
    await new Promise((r) => setImmediate(r));
    return screen;
  };
  const busy = async () => {
    await state.pickClass('Bows');
    state.history.set([{ item: state.item(), used: {}, label: 'x' }]);
  };
  await busy();
  await send(true);
  same([state.slug(), state.replaceAsk() === ring, cd.pendingImport()], ['Bows', true, null], 'item enviado com confirmação, com craft em andamento: pergunta antes de trocar');
  await busy();
  const screen = await send(false);
  same([state.slug(), state.replaceAsk(), state.history().length], ['Rings', null, 0], 'item enviado sem confirmação: entra direto');

  state.picking.set(true);
  screen.pickItem(ring);
  same(state.picking(), false, 'escolher um item na janela do personagem fecha a janela');

  const { CraftCharacterDialogComponent } = await import(web + 'craft-character-dialog.component.ts');
  const { FollowArtService } = await import('../builds/follow/follow-art.service');
  const { FollowItemTips } = await import('../builds/follow/follow-item-tip.service');
  provide(FollowArtService, { load: () => undefined });
  provide(FollowItemTips, {});
  const dialog = new CraftCharacterDialogComponent();
  const sent = [];
  dialog.picked = { emit: (raw) => sent.push(raw) };
  dialog.pick({ mods: [] });
  same(sent, [], 'item sem o texto para abrir: nada é enviado e a janela continua aberta');
  dialog.pick({ mods: [], raw: ring });
  same(sent, [ring], 'item com o texto: vai para o simulador');
}

done();
