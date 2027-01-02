// Usage: npm run test:craft-min-level
// Craft simulator: what Ancient bones and Perfect orbs can roll. The minimum level picks the better tiers and never takes a whole kind of modifier away.
import fs from 'node:fs';
import { collector } from './fixtures/test-harness.mjs';
import { E } from './fixtures/craft-engine.mjs';

const { ok, same, done } = collector('nível mínimo no craft');

// A small ring: Strength goes past every minimum; Light Radius and the Abyss modifier have no tier that high.
const row = (id, fam, lvl, en) => ({ id, fam, gen: 2, lvl, w: 100, tags: [], en, pt: '' });
const ring = {
  slug: 'Rings',
  group: 'jewellery',
  kind: 'ring',
  mods: [
    row('forca-1', 'Strength', 1, '+(5—8) to Strength'),
    row('forca-44', 'Strength', 44, '+(17—20) to Strength'),
    row('forca-66', 'Strength', 66, '+(25—27) to Strength'),
    row('luz-8', 'LightRadius', 8, '5% increased Light Radius'),
    row('luz-30', 'LightRadius', 30, '15% increased Light Radius'),
  ],
  desecrated: [row('abismo-25', 'AbyssMana', 25, '(5—9)% increased Mana Cost Efficiency')],
  essences: [],
  alloys: [],
  sockets: [],
  sources: [],
};
const item = (mods = []) => ({ slug: 'Rings', base: { name: 'Test Ring', implicit: [] }, ilvl: 82, rarity: 'rare', mods, sockets: 0, socketed: [] });
const withMod = (id) => ({ uid: 1, row: ring.mods.find((r) => r.id === id), vals: [6], src: 'explicit', fractured: false });
const bone = (name) => E.boneMaterials(ring).find((b) => b.name === name);
const orb = (id) => E.CURRENCIES.find((m) => m.id === id);

let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
// Everything seen in many tries; each one starts from the same item.
const seen = (once) => [...new Set(Array.from({ length: 200 }, once).flat())].sort();

// Bones: the options of the reveal window.
const reveals = (name) => {
  const used = E.apply(item(), ring, bone(name), [], rnd);
  ok(used.ok && used.item.mods.length === 1 && used.item.mods[0].unrevealed, `${name}: deixa um modificador para revelar`);
  return () => E.revealOptions(used.item, ring, rnd).map((r) => r.id);
};
const ancient = reveals('Ancient Collarbone');
const kinds = () => ancient().map((id) => id.split('-')[0]).sort().join();
same(seen(kinds), ['abismo,forca,luz'], 'Ancient: a janela mostra sempre uma opção de cada um dos três tipos, mesmo os que não chegam ao nível 40');
same(seen(ancient), ['abismo-25', 'forca-44', 'forca-66', 'luz-30'], 'Ancient: tiers acima do nível 40, e só o melhor dos tipos que não chegam lá');
const every = ['abismo-25', 'forca-1', 'forca-44', 'forca-66', 'luz-30', 'luz-8'];
same(seen(reveals('Preserved Collarbone')), every, 'Preserved: sem nível mínimo, qualquer tier');

const early = E.apply({ ...item(), ilvl: 39 }, ring, bone('Ancient Collarbone'), [], rnd);
same([early.ok, early.key, early.params], [false, 'craft.err.ilvlLow', { n: 40 }], 'Ancient: item abaixo do nível 40 não aceita o osso, e o aviso diz o nível');

// Orbs: the modifier that lands on the item.
const lands = (it, id) => () => {
  const r = E.apply(it, ring, orb(id), [], rnd);
  return r.ok ? r.added.map((m) => m.row.id) : r.key;
};
same(seen(lands(item(), 'exalt:perfect')), ['forca-66', 'luz-30'], 'Perfect Exalted: só os tiers altos, e o melhor dos tipos baixos');
same(seen(lands(item([withMod('forca-1')]), 'exalt:perfect')), ['luz-30'], 'Perfect Exalted: funciona quando só sobram tipos de tier baixo');
same(seen(lands(item([withMod('forca-1')]), 'exalt')), ['luz-30', 'luz-8'], 'Exalted comum: qualquer tier');
same(seen(lands({ ...item(), ilvl: 45 }, 'exalt:perfect')), ['craft.err.ilvlLow'], 'Perfect Exalted: abaixo do nível 50 o aviso é o nível do item');
const low = (id, it) => E.apply({ ...item(), ilvl: 34, ...it }, ring, orb(id), [], rnd);
same(['transmute:greater', 'augment:greater', 'regal:greater', 'chaos:greater'].map((id, i) => low(id, [{ rarity: 'normal' }, { rarity: 'magic' }, { rarity: 'magic' }, { mods: [withMod('forca-1')] }][i]).params?.n), [44, 44, 35, 35], 'Greater: cada moeda diz o nível que pede');
same(low('exalt:perfect', { mods: [withMod('forca-1'), { ...withMod('luz-8'), uid: 2 }] }).key, 'craft.err.noPool', 'sem nenhum tipo sobrando, o motivo não é o nível do item');

// The letter on each bone's picture, with the names the game uses in Portuguese.
const names = JSON.parse(fs.readFileSync(new URL('../renderer/public/data/names-pt.json', import.meta.url), 'utf8'));
const pt = Object.assign({}, ...Object.values(names).filter((v) => v && typeof v === 'object'));
for (const group of ['weapon', 'armour', 'jewellery']) {
  const bones = E.boneMaterials({ ...ring, group, kind: '' }).map((b) => b.name);
  ok(bones.length === 3 && bones.every((b) => pt[b]), `${group}: os três ossos têm nome em português`);
  same(bones.map((b) => E.boneWord(pt[b], b)[0]), ['R', 'C', 'A'], `${group}: letras em português`);
  same(bones.map((b) => E.boneWord(b, b)[0]), ['G', 'P', 'A'], `${group}: letras em inglês`);
}

done();
