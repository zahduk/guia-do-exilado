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
installTsHarness({
  virtual: {
    '../background/bridge': { bridge: () => ({}) },
    '../background/config.service': { ConfigService },
    '../background/data.service': { DataService },
    '../background/icons.service': { IconsService },
    '../i18n/i18n': { I18n, TPipe: class {} },
    '../ui/select.component': { SelectComponent: class {} },
  },
});
transpileTs();
globalThis.localStorage = { getItem: () => null, setItem: () => undefined };
globalThis.fetch = async (url) => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/public', url), 'utf8')) });
let lang = 'en';
provide(I18n, { t: (k) => k });
provide(DataService, { gameName: (n) => n, namesMode: () => lang });
provide(ConfigService, { config: () => ({}) });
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
const { defaultSockets, isNarrow, poolGroups } = await import(web + 'craft-engine.ts');
const state = new CraftState();
provide(CraftState, state);
const setup = new CraftSetupComponent();
const picked = () => [state.item().base.name, ...state.item().base.implicit];
const bodyOf = ({ name, implicit, props, req }) => JSON.stringify([name, implicit, props, req]);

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

const mail = classes.get('Body_Armours_str_dex_int').bases.find((b) => b.name === 'Grasping Mail');
await state.importText(copied('Body Armours', mail, [['Prefix', '+92(85-99) to maximum Life'], ['Prefix', '16(16-19)% increased Rarity of Items found'], ['Suffix', '10(9-12)% increased Cast Speed']]));
same([picked()[0], state.item().mods.length, state.toast()?.text], ['Grasping Mail', 3, 'craft.import.ok'], 'Grasping Mail copiada fica com os modificadores de anel');

// Sockets go one under the other only where the picture of the game is one square wide.
const widthOf = (file) => {
  const b = fs.readFileSync(path.join(ROOT, 'renderer/public', file));
  const kind = b.toString('latin1', 12, 16);
  return kind === 'VP8X' ? b.readUIntLE(24, 3) + 1 : kind === 'VP8L' ? (b.readUInt32LE(21) & 0x3fff) + 1 : b.readUInt16LE(26) & 0x3fff;
};
for (const [slug, d] of classes) {
  if (!defaultSockets(d)) continue;
  const slim = d.bases.filter((b) => b.img && widthOf(b.img) < 120).length > d.bases.length / 2;
  same(isNarrow(d), slim, `${slug}: sockets ${slim ? 'um em cima do outro' : 'lado a lado'}`);
}

done();
