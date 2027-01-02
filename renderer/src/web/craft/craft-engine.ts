import type { Action, ApplyResult, CraftBase, CraftClassData, CraftItem, CraftMod, CraftRow, Material, Omen, Rarity } from './craft-types';
import { ASTRID_FAM, INFLUENCE_RUNES, addRandom, aboveMinimum, clone, count, eligibleRows, essenceMax, fail, famsOf, fitsBase, fitsItem, genericText, hasSrc, held, isBound, keptOut, makeMod, modText, newUid, pickWeighted, poolOf, rangesOf, rareCap, removable, removeOne, rescale, roll, rollValues, SERLE_FAM, sideBonus, sideFull, sideMax, slotOpen, sourceRows, totalMax, unrevealedMod, variantKey, variantOf } from './craft-core';
import { VAAL, architect, sacrifice, sacrificeMaterial, vaal, vaalGivesQuality } from './craft-corrupt';
import { applyMark, markMaterials, markTargets, reforge } from './craft-league';
import { addQuality, catalysedWeight, catalystMaterials, maxQuality } from './craft-quality';

export { ASTRID_FAM, SERLE_FAM, catalystMaterials, essenceMax, genericText, isBound, markMaterials, markTargets, maxQuality, modText, newUid, poolOf, rareCap, reforge, sacrificeMaterial, sideBonus, sideMax, totalMax, unrevealedMod, vaalGivesQuality, variantOf };

// PoE2 craft rules (patch 1.0). Pure functions.

const PUTREFACTION_MAX = 6;

const orb = (id: string, action: Action, name: string, g = 0, p = 0): Material[] => {
  const list: Material[] = [{ id, action, name, minLvl: 0, tier: 'normal' }];
  if (g || p) {
    list.push({ id: id + ':greater', action, name: 'Greater ' + name.replace(/^Orb of /, 'Orb of '), minLvl: g, tier: 'greater' });
    list.push({ id: id + ':perfect', action, name: 'Perfect ' + name, minLvl: p, tier: 'perfect' });
  }
  return list;
};

export const CURRENCIES: Material[] = [
  ...orb('transmute', 'transmute', 'Orb of Transmutation', 44, 70),
  ...orb('augment', 'augment', 'Orb of Augmentation', 44, 70),
  ...orb('regal', 'regal', 'Regal Orb', 35, 50),
  ...orb('alchemy', 'alchemy', 'Orb of Alchemy'),
  ...orb('chaos', 'chaos', 'Chaos Orb', 35, 50),
  ...orb('exalt', 'exalt', 'Exalted Orb', 35, 50),
  ...orb('annul', 'annul', 'Orb of Annulment'),
  ...orb('divine', 'divine', 'Divine Orb'),
  ...orb('fracture', 'fracture', 'Fracturing Orb'),
  ...VAAL,
  ...orb('lock', 'lock', "Hinekora's Lock"),
];

// The Homogenising ones stopped dropping in 0.4; old ones still work.
export const OMENS: Omen[] = [
  { id: 'om-sin-alch', name: 'Omen of Sinistral Alchemy', effect: 'sinistral', actions: ['alchemy'] },
  { id: 'om-dex-alch', name: 'Omen of Dextral Alchemy', effect: 'dextral', actions: ['alchemy'] },
  { id: 'om-sin-coro', name: 'Omen of Sinistral Coronation', effect: 'sinistral', actions: ['regal'] },
  { id: 'om-dex-coro', name: 'Omen of Dextral Coronation', effect: 'dextral', actions: ['regal'] },
  { id: 'om-hom-coro', name: 'Omen of Homogenising Coronation', effect: 'homogenising', actions: ['regal'] },
  { id: 'om-sin-eras', name: 'Omen of Sinistral Erasure', effect: 'sinistral', actions: ['chaos'] },
  { id: 'om-dex-eras', name: 'Omen of Dextral Erasure', effect: 'dextral', actions: ['chaos'] },
  { id: 'om-whit', name: 'Omen of Whittling', effect: 'whittling', actions: ['chaos'] },
  { id: 'om-sin-exal', name: 'Omen of Sinistral Exaltation', effect: 'sinistral', actions: ['exalt'] },
  { id: 'om-dex-exal', name: 'Omen of Dextral Exaltation', effect: 'dextral', actions: ['exalt'] },
  { id: 'om-gr-exal', name: 'Omen of Greater Exaltation', effect: 'greater', actions: ['exalt'] },
  { id: 'om-cat-exal', name: 'Omen of Catalysing Exaltation', effect: 'catalysing', actions: ['exalt'] },
  { id: 'om-hom-exal', name: 'Omen of Homogenising Exaltation', effect: 'homogenising', actions: ['exalt'] },
  { id: 'om-sin-ann', name: 'Omen of Sinistral Annulment', effect: 'sinistral', actions: ['annul'] },
  { id: 'om-dex-ann', name: 'Omen of Dextral Annulment', effect: 'dextral', actions: ['annul'] },
  { id: 'om-gr-ann', name: 'Omen of Greater Annulment', effect: 'greater', actions: ['annul'] },
  { id: 'om-sin-crys', name: 'Omen of Sinistral Crystallisation', effect: 'sinistral', actions: ['essence'] },
  { id: 'om-dex-crys', name: 'Omen of Dextral Crystallisation', effect: 'dextral', actions: ['essence'] },
  { id: 'om-sanct', name: 'Omen of Sanctification', effect: 'sanctify', actions: ['divine'] },
  { id: 'om-blessed', name: 'Omen of the Blessed', effect: 'blessed', actions: ['divine'] },
  { id: 'om-corr', name: 'Omen of Corruption', effect: 'corruption', actions: ['vaal'] },
  { id: 'om-light', name: 'Omen of Light', effect: 'light', actions: ['annul'] },
  { id: 'om-sin-necro', name: 'Omen of Sinistral Necromancy', effect: 'sinistral', actions: ['desecrate'] },
  { id: 'om-dex-necro', name: 'Omen of Dextral Necromancy', effect: 'dextral', actions: ['desecrate'] },
  { id: 'om-putre', name: 'Omen of Putrefaction', effect: 'putrefaction', actions: ['desecrate'] },
  { id: 'om-black', name: 'Omen of the Blackblooded', effect: 'kurgal', actions: ['desecrate'] },
  { id: 'om-liege', name: 'Omen of the Liege', effect: 'amanamu', actions: ['desecrate'] },
  { id: 'om-sover', name: 'Omen of the Sovereign', effect: 'ulaman', actions: ['desecrate'] },
  { id: 'om-echoes', name: 'Omen of Abyssal Echoes', effect: 'echoes', actions: ['reveal'] },
];

// Bone per class, from the PoE2DB bone pages: weapon or quiver = Jawbone, armour = Rib, amulet/ring/belt = Collarbone, jewel = Cranium (Preserved only).
export function boneMaterials(data: CraftClassData): Material[] {
  // Classes without Abyss-only modifiers (Sceptres, Traps) still take bones: the reveal draws the base's normal modifiers.
  if (data.group === 'jewel') return [{ id: 'desecrate:Preserved Cranium', action: 'desecrate', name: 'Preserved Cranium', minLvl: 0, tier: 'normal' }];
  const part = data.group === 'jewellery' ? 'Collarbone' : data.group === 'weapon' || data.kind === 'quiver' ? 'Jawbone' : 'Rib';
  const altered: Material[] = data.group === 'jewellery' && (data.sources ?? []).some((s) => s.id === 'otherworldly') ? [{ id: 'desecrate:Altered Collarbone', action: 'desecrate', name: 'Altered Collarbone', minLvl: 0, tier: 'corrupted', altered: true }] : [];
  return [
    { id: 'desecrate:Gnawed ' + part, action: 'desecrate', name: 'Gnawed ' + part, minLvl: 0, tier: 'lesser', maxIlvl: 64 },
    { id: 'desecrate:Preserved ' + part, action: 'desecrate', name: 'Preserved ' + part, minLvl: 0, tier: 'normal' },
    { id: 'desecrate:Ancient ' + part, action: 'desecrate', name: 'Ancient ' + part, minLvl: 40, tier: 'greater' },
    ...altered,
  ];
}

// The word that tells one bone from the others: "Ancient Jawbone", but "Mandíbula Antiga".
export function boneWord(shown: string, name: string): string {
  const words = shown.split(' ');
  return shown === name ? words[0] : words[words.length - 1];
}

// PoE2DB describes the Infinite and Enhancement for every base at once ("+# to Strength, Dexterity or Intelligence"): the item gets the line
// its own modifiers have. The Perfect one gives a percentage no other modifier has.
const ONE_ATTRIBUTE: Record<string, [string, string]> = { PercentageStrength: ['Strength', 'Força'], PercentageDexterity: ['Dexterity', 'Destreza'], PercentageIntelligence: ['Intelligence', 'Inteligência'] };

export function essenceRow(r: CraftRow, data: CraftClassData): CraftRow {
  const same = data.mods.filter((m) => m.fam === r.fam && m.gen === r.gen && m.lvl === r.lvl);
  const one = ONE_ATTRIBUTE[r.fam];
  if (!same.length && one) return { ...r, en: r.en.replace('Strength, Dexterity or Intelligence', one[0]), pt: r.pt.replace('Força, Destreza ou Inteligência', one[1]) };
  return !same.length || same.some((m) => m.en === r.en) ? r : { ...r, en: same[0].en, pt: same[0].pt };
}

// Several bases can share a name (Two-Stone Ring, the Runemastered ones): the first line only this one has tells it apart.
export function baseHint(b: CraftBase, data: CraftClassData, lang: 'en' | 'pt'): string {
  const lines = (x: CraftBase): string[] => (lang === 'pt' ? [...x.ptImplicit, ...x.ptProps] : [...x.implicit, ...x.props]).filter((l) => !/hidden/i.test(l));
  const name = (x: CraftBase): string => (lang === 'pt' ? x.pt : x.name);
  const same = data.bases.filter((x) => x !== b && name(x) === name(b));
  const taken = new Set(same.flatMap(lines));
  return same.length ? (lines(b).find((l) => !taken.has(l)) ?? '') : '';
}

export function essenceMaterials(data: CraftClassData): Material[] {
  const out: Material[] = [];
  const byName = new Map<string, CraftRow[]>();
  for (const r of data.essences) {
    const name = r.essence?.en ?? '';
    if (!name || r.alloy) continue;
    // The lord's mark comes on either side: one essence, not two.
    const key = r.fam === ABYSS_MARK ? name : name + '|' + r.gen;
    (byName.get(key) ?? byName.set(key, []).get(key)!).push(r);
  }
  const canRoll = new Set(data.mods.map((r) => r.fam));
  for (const all of byName.values()) {
    // Same essence, other families: only the ones this base can have (no Strength on Intelligence boots).
    const own = all.filter((r) => canRoll.has(r.fam));
    const rows = own.length ? own : all;
    const r = rows[0];
    const name = r.essence?.en ?? '';
    // Corrupted essences (Hysteria, Delirium, Abyss...) act like Perfect ones: they remove a modifier and guarantee the new one.
    const tier = /^Lesser /.test(name) ? 'lesser' : /^Greater /.test(name) ? 'greater' : /^Perfect /.test(name) || r.perfect ? 'perfect' : r.removes ? 'corrupted' : 'normal';
    const several = new Set(rows.map((x) => x.fam + x.gen)).size > 1;
    out.push({ id: 'essence:' + name + (r.gen === 2 ? ':s' : ''), action: 'essence', name, minLvl: 0, tier, row: several ? r : essenceRow(r, data), ...(several ? { rows: rows.map((x) => essenceRow(x, data)) } : {}) });
  }
  return out;
}

export function alloyMaterials(data: CraftClassData): Material[] {
  const seen = new Set<string>();
  const out: Material[] = [];
  for (const r of data.alloys ?? []) {
    const name = r.essence?.en ?? '';
    const id = 'alloy:' + name + ':' + r.gen;
    if (!name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, action: 'essence', name, minLvl: 0, tier: 'alloy', row: r });
  }
  return out;
}

// Liquid Emotions on jewels: like a Perfect essence. Some give one modifier or another, on either side.
export function liquidMaterials(data: CraftClassData): Material[] {
  const byName = new Map<string, CraftRow[]>();
  for (const r of data.liquids ?? []) {
    const name = r.essence?.en ?? '';
    if (name) (byName.get(name) ?? byName.set(name, []).get(name)!).push(r);
  }
  return [...byName].map(([name, rows]) => ({ id: 'liquid:' + name, action: 'essence', name, minLvl: 0, tier: 'liquid', row: rows[0], ...(rows.length > 1 ? { rows } : {}) }));
}

export const FLUXES: Material[] = [
  { id: 'flux:fire', action: 'flux', name: 'Blazing Flux', minLvl: 0, tier: 'normal', flux: { from: ['ColdResistance', 'LightningResistance'], to: 'FireResistance' } },
  { id: 'flux:cold', action: 'flux', name: 'Chilling Flux', minLvl: 0, tier: 'normal', flux: { from: ['FireResistance', 'LightningResistance'], to: 'ColdResistance' } },
  { id: 'flux:lightning', action: 'flux', name: 'Crackling Flux', minLvl: 0, tier: 'normal', flux: { from: ['FireResistance', 'ColdResistance'], to: 'LightningResistance' } },
  { id: 'flux:chaos', action: 'flux', name: 'Void Flux', minLvl: 0, tier: 'normal', flux: { from: ['FireResistance', 'ColdResistance', 'LightningResistance'], to: 'ChaosResistance' } },
];

// Two-hand weapons, traps and body armours start with 2 sockets, the rest with 1. An Exceptional base has one more and corruption can add another (the PoB2 limits).
const TWO_HAND = new Set(['bow', 'crossbow', 'quarterstaff', 'staff', 'talisman', 'axe2', 'mace2', 'sword2']);
const TWO_SOCKETS = new Set([...TWO_HAND, 'body', 'trap']);
const ONE_TALL = new Set(['ring', 'amulet', 'belt']);
export const isSmall = (data: CraftClassData): boolean => ONE_TALL.has(data.kind) || data.group === 'jewel';
const EXTRA_SOCKETS = 2;
const NO_SOCKETS = new Set(['ring', 'amulet', 'belt', 'quiver', 'jewel']);

export type CraftCategory = 'weapon1' | 'weapon2' | 'offhand' | 'armour' | 'jewellery' | 'jewel';
export const CATEGORIES: CraftCategory[] = ['weapon1', 'weapon2', 'offhand', 'armour', 'jewellery', 'jewel'];
export const categoryOf = (c: { group: string; kind: string }): CraftCategory => (c.group === 'weapon' ? (TWO_HAND.has(c.kind) ? 'weapon2' : 'weapon1') : (c.group as CraftCategory));

export const defaultSockets = (data: CraftClassData): number => (NO_SOCKETS.has(data.kind) || data.group === 'jewel' ? 0 : TWO_SOCKETS.has(data.kind) ? 2 : 1);

export const maxSockets = (data: CraftClassData): number => {
  const n = defaultSockets(data);
  return n ? n + EXTRA_SOCKETS : 0;
};

export function socketMaterials(data: CraftClassData): Material[] {
  return (data.sockets ?? []).map((s, i) => {
    const n = s.name.en;
    const tier = /^Lesser /.test(n) ? 'lesser' : /^Greater /.test(n) ? 'greater' : /^Perfect /.test(n) ? 'perfect' : 'normal';
    return { id: 'socket:' + i, action: 'socket' as const, name: n, minLvl: 0, tier, socket: s };
  });
}

// PoE2DB: these add a "Fractured Crafted modifier". They also work on an item that already has a fractured one (seen on ladder items).
const FRACTURED_CRAFT = /Essence of the Breach$|Liquid Contempt$/;

export const essenceType = (name: string): string => name.replace(/^(Lesser|Greater|Perfect) /, '');

// By line and level: many essence rows have no id.
export type TierMap = Map<string, number>;

export const rollsRing = (b?: CraftBase): boolean => !!b?.implicit.includes('Can roll Ring Modifiers');

// The Grasping Mails have the modifiers of their class and of the rings, corruptions and Bloodmarks included, all but the flat evasion:
// a body armour never takes it (PoB2).
const RING_SOURCES = ['corrupted', 'sacrifice', 'bloodmark'];
export function withRingMods(data: CraftClassData, rings: CraftClassData): CraftClassData {
  const join = (own: CraftRow[], more: CraftRow[]): CraftRow[] => {
    const have = new Set(own.map(variantKey));
    return [...own, ...more.filter((r) => !have.has(variantKey(r)) && r.fam !== 'IncreasedEvasionRating')];
  };
  const sources = data.sources.map((s) => (RING_SOURCES.includes(s.id) ? { ...s, rows: join(s.rows, sourceRows(rings, s.id)) } : s));
  return { ...data, ring: { ...data, ringBase: true, mods: join(data.mods, rings.mods), desecrated: join(data.desecrated, rings.desecrated), sources } };
}

export const dataFor = (data: CraftClassData, base?: CraftBase): CraftClassData => (data.ring && rollsRing(base) ? data.ring : data);

// T1 = the line's highest level (as in game). Each source ranks on its own, so essence levels don't shift the base tiers;
// an essence that gives a modifier of the base pool keeps the tier it has there.
export function tierMap(data: CraftClassData): TierMap {
  const out: TierMap = new Map();
  for (const list of [data.mods, ...Object.values(INFLUENCE_RUNES).map((id) => sourceRows(data, id)), data.essences, data.desecrated]) {
    const byLine = new Map<string, Set<number>>();
    for (const r of list) {
      const k = variantKey(r);
      (byLine.get(k) ?? byLine.set(k, new Set()).get(k)!).add(r.lvl);
    }
    for (const [k, set] of byLine)
      [...set].sort((a, b) => b - a).forEach((lvl, i) => {
        if (!out.has(k + '|' + lvl)) out.set(k + '|' + lvl, i + 1);
      });
  }
  return out;
}

export const tierOf = (tm: TierMap, r: CraftRow): number => tm.get(variantKey(r) + '|' + r.lvl) ?? 1;

// The item a Chaos Orb rolls on with Whittling, which picks the one that leaves.
export function chaosPoolItem(item: CraftItem, side?: 1 | 2): CraftItem {
  const copy: CraftItem = { ...item, mods: [...item.mods] };
  removeOne(copy, () => 0, side, true);
  return copy;
}

// What a new modifier is drawn on, each as likely.
export interface Draw {
  item: CraftItem;
  side?: 1 | 2;
}

// Chaos removes any of them first.
export function chaosDraws(item: CraftItem, side?: 1 | 2, whittling = false): Draw[] {
  if (whittling) return [{ item: chaosPoolItem(item, side) }];
  return removable(item, side).map((out) => ({ item: { ...item, mods: item.mods.filter((m) => m !== out) } }));
}

// Alchemy: only a fractured modifier stays. Sinistral/Dextral: "the maximum number of prefix/suffix modifiers" (3, or what the base allows), the rest on the other side.
export function alchemyDraws(src: CraftItem, side?: 1 | 2): Draw[] {
  const item: CraftItem = { ...src, rarity: 'rare', mods: src.mods.filter((m) => m.fractured) };
  const most = side ? Math.min(sideMax(item, side), 4) - count(item, side) : 0;
  return Array.from({ length: 4 - item.mods.length }, (_, i) => ({ item, side: !side || i < most ? side : side === 1 ? 2 : 1 }));
}

export const sideOf = (omens: Omen[]): 1 | 2 | undefined => (omens.some((o) => o.effect === 'sinistral') ? 1 : omens.some((o) => o.effect === 'dextral') ? 2 : undefined);

const ABYSS_MARK = 'EssenceAbyss';
const ABYSS_MARK_LEVEL = 0.4;
// How often 1, 2 or 3 of the revealed options are Abyss-only: one for sure on a side that has them, 8% for each of the others.
export const ABYSS_SHARE = [0.8464, 0.1472, 0.0064];
const REVEAL_OPTIONS = 3;
export const waitsReveal = (o: Omen): boolean => o.actions.includes('reveal');
export const isLord = (o: Omen): boolean => ['kurgal', 'amanamu', 'ulaman'].includes(o.effect);

export function whyNot(item: CraftItem, data: CraftClassData, mat: Material, omen: Omen[]): { key: string; params?: Record<string, string | number> } | null {
  const target = mat.action === 'mark' ? markTargets(item, mat)[0]?.uid : undefined;
  const r = apply(item, data, mat, omen, () => 0.5, target);
  return r.ok ? null : { key: r.key, params: r.params };
}

export function apply(src: CraftItem, data: CraftClassData, mat: Material, omens: Omen[], rnd: () => number = Math.random, target?: number): ApplyResult {
  if (src.destroyed) return fail('craft.err.destroyed');
  // An omen waits for its own currency.
  const mine = omens.filter((o) => o.actions.includes(mat.action));
  const waiting = omens.filter((o) => !mine.includes(o)).map((o) => o.id);
  // Hinekora's Lock: whatever comes next was decided when it was used, and it is gone after that.
  const { lock, ...free } = src;
  const r = lock === undefined || mat.action === 'lock' ? use(src, data, mat, mine, rnd, target) : use(free, data, mat, mine, seeded(lock), target);
  return r.ok && waiting.length ? { ...r, unspent: [...(r.unspent ?? []), ...waiting] } : r;
}

// Without the minimum modifier level something would fit: what is missing is the item level.
function nothingFits(item: CraftItem, data: CraftClassData, min: number, side?: 1 | 2, sameTag = false): ApplyResult {
  const any = min > item.ilvl && addRandom(clone(item), data, () => 0, 0, side, sameTag);
  return any ? fail('craft.err.ilvlLow', { n: min }) : fail('craft.err.noPool');
}

// Why a lord omen cannot work on these sides.
function noLord(item: CraftItem, data: CraftClassData, lord: Omen, sides: (1 | 2)[]): ApplyResult | null {
  const lvls = data.desecrated.filter((r) => r.lord === lord.effect && sides.includes(r.gen)).map((r) => r.lvl);
  if (!lvls.length) return fail('craft.err.noDesecratedSide');
  const n = Math.min(...lvls);
  return item.ilvl < n ? fail('craft.err.ilvlLow', { n }) : null;
}

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function use(src: CraftItem, data: CraftClassData, mat: Material, omens: Omen[], rnd: () => number, target?: number): ApplyResult {
  const has = (e: Omen['effect']): boolean => omens.some((o) => o.effect === e);
  const lordOmen = omens.find(isLord);
  if (omens.filter(isLord).length > 1) return fail('craft.err.oneLord');
  if (mat.action === 'architect') return architect(src, data, rnd);
  if (mat.action === 'sacrifice') return sacrifice(src, data, rnd);
  // Runes, Soul Cores and Idols still go into the empty sockets of a corrupted item.
  if (src.corrupted && mat.action !== 'socket') return fail('craft.err.corrupted');
  if (src.sanctified) return fail('craft.err.sanctified');
  const item = clone(src);
  const added: CraftMod[] = [];
  const removed: CraftMod[] = [];
  const min = mat.minLvl;
  const side = sideOf(omens);
  switch (mat.action) {
    case 'mark':
      return applyMark(src, mat, target);
    case 'vaal':
      return vaal(src, data, rnd, has('corruption') || src.socketed.some((s) => /Corrupting will always result in change/.test(s.en)));
    case 'catalyst':
      return addQuality(src, mat, rnd);
    case 'lock': {
      if (src.lock !== undefined) return fail('craft.err.locked');
      item.lock = Math.floor(rnd() * 2 ** 31);
      return { ok: true, item, added, removed, rerolled: false };
    }
    case 'transmute': {
      if (src.rarity !== 'normal') return fail('craft.err.needNormal');
      item.rarity = 'magic';
      const m = addRandom(item, data, rnd, min);
      if (!m) return nothingFits(item, data, min);
      added.push(m);
      break;
    }
    case 'augment': {
      if (src.rarity !== 'magic') return fail('craft.err.needMagic');
      if (item.mods.length >= 2) return fail('craft.err.full');
      const m = addRandom(item, data, rnd, min);
      if (!m) return nothingFits(item, data, min);
      added.push(m);
      break;
    }
    case 'regal': {
      if (src.rarity !== 'magic') return fail('craft.err.needMagic');
      item.rarity = 'rare';
      if (side && !slotOpen(item, side)) return sideFull(item, side);
      const m = addRandom(item, data, rnd, min, side, has('homogenising'));
      if (!m) return nothingFits(item, data, min, side, has('homogenising'));
      added.push(m);
      break;
    }
    case 'alchemy': {
      // 1.0: normal or magic; the current modifiers are not kept (a fractured one stays: not confirmed in game).
      if (src.rarity === 'rare') return fail('craft.err.needNormalOrMagic');
      item.rarity = 'rare';
      item.mods = item.mods.filter((m) => m.fractured);
      for (const draw of alchemyDraws(item, side)) {
        const m = addRandom(item, data, rnd, min, draw.side);
        if (!m) return nothingFits(item, data, min, draw.side);
        added.push(m);
      }
      break;
    }
    case 'exalt': {
      if (src.rarity !== 'rare') return fail('craft.err.needRare');
      const weight = has('catalysing') ? catalysedWeight(src) : undefined;
      if (weight === null) return fail('craft.err.noQuality');
      if (weight) delete item.quality;
      const n = has('greater') ? 2 : 1;
      const free = totalMax(item) - item.mods.length;
      if (free < n) return fail(free > 0 ? 'craft.err.twoFree' : 'craft.err.full');
      for (let i = 0; i < n; i++) {
        if (side && !slotOpen(item, side)) return sideFull(item, side);
        const m = addRandom(item, data, rnd, min, side, has('homogenising'), weight);
        if (!m) return nothingFits(item, data, min, side, has('homogenising'));
        added.push(m);
      }
      break;
    }
    case 'chaos': {
      if (src.rarity !== 'rare') return fail('craft.err.needRare');
      const out = removeOne(item, rnd, side, has('whittling'));
      if (!out) return fail(side ? 'craft.err.noSideMods' : 'craft.err.noRemovable');
      removed.push(out);
      const m = addRandom(item, data, rnd, min);
      if (!m) return nothingFits(item, data, min);
      added.push(m);
      break;
    }
    case 'annul': {
      if (src.rarity === 'normal') return fail('craft.err.needMagicOrRare');
      const n = has('greater') ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const out = removeOne(item, rnd, side, false, has('light') ? 'desecrated' : undefined);
        if (!out) return fail(has('light') ? 'craft.err.noDesecrated' : side ? 'craft.err.noSideMods' : 'craft.err.noRemovable');
        removed.push(out);
      }
      break;
    }
    case 'divine': {
      const implicit = item.base.implicit.flatMap(rangesOf);
      if (has('blessed')) {
        if (has('sanctify')) return fail('craft.err.omen');
        if (!implicit.length) return fail('craft.err.noImplicit');
        item.implicitVals = implicit.map(([a, b]) => roll(a, b, rnd));
        return { ok: true, item, added, removed, rerolled: false };
      }
      if (!item.mods.length) return fail('craft.err.noMods');
      if (has('sanctify')) {
        if (src.rarity !== 'rare') return fail('craft.err.needRare');
        // Rounded up; the item can't be changed afterwards.
        for (const m of item.mods) m.vals = rescale(m, rnd, Math.ceil);
        item.sanctified = true;
        return { ok: true, item, added, removed, rerolled: true };
      }
      for (const m of item.mods) if (!m.fractured) m.vals = rollValues(m.row, rnd);
      if (implicit.length) item.implicitVals = implicit.map(([a, b]) => roll(a, b, rnd));
      return { ok: true, item, added, removed, rerolled: true };
    }
    case 'fracture': {
      if (src.mods.some((m) => m.fractured)) return fail('craft.err.alreadyFractured');
      // Since 1.0 desecrated modifiers (revealed or not) can't be fractured and don't count toward the 4.
      const cand = item.mods.filter((x) => x.src !== 'desecrated' && !x.unrevealed && !x.mark);
      if (src.rarity !== 'rare' || cand.length < 4) return fail('craft.err.fractureNeed4');
      const m = cand[Math.floor(rnd() * cand.length)];
      m.fractured = true;
      return { ok: true, item, added, removed, rerolled: false };
    }
    case 'desecrate': {
      if (src.rarity !== 'rare') return fail('craft.err.needRare');
      if (mat.maxIlvl && src.ilvl > mat.maxIlvl) return fail('craft.err.maxIlvl', { n: mat.maxIlvl });
      if (mat.minLvl > src.ilvl) return fail('craft.err.ilvlLow', { n: mat.minLvl });
      if (lordOmen && !['weapon', 'jewellery'].includes(data.group)) return fail('craft.err.omenLord');
      if (hasSrc(src, 'desecrated')) return fail('craft.err.hasDesecrated');
      if (has('putrefaction')) {
        // A fractured modifier is locked and keeps its place.
        item.mods = item.mods.filter((m) => m.fractured);
        const max = PUTREFACTION_MAX - item.mods.length;
        // Alternates sides so a base with an uneven cap (Penumbra 5+1) still fills every slot.
        for (let i = 0; i < PUTREFACTION_MAX * 2 && added.length < max; i++) {
          const gen = i % 2 ? 2 : 1;
          if (slotOpen(item, gen)) added.push(unrevealed(item, gen));
        }
        item.corrupted = true;
        return { ok: true, item, added, removed, rerolled: false, unspent: omens.filter((o) => o.effect !== 'putrefaction').map((o) => o.id) };
      }
      // The Mark of the Abyssal Lord gives its place to the bone, which then draws higher modifiers.
      const abyss = item.mods.find((m) => m.row.fam === ABYSS_MARK && !m.fractured);
      if (abyss) {
        const no = lordOmen && noLord(src, data, lordOmen, [abyss.row.gen]);
        if (no) return no;
        item.mods.splice(item.mods.indexOf(abyss), 1);
        removed.push(abyss);
        const u = unrevealed(item, abyss.row.gen);
        u.minLvl = Math.max(mat.minLvl, Math.floor(ABYSS_MARK_LEVEL * src.ilvl));
        if (lordOmen) u.lord = lordOmen.effect;
        if (mat.altered) u.altered = true;
        added.push(u);
        // The mark already tells the side: a Necromancy omen stays unspent.
        return { ok: true, item, added, removed, rerolled: false, unspent: omens.filter((o) => o.effect === 'sinistral' || o.effect === 'dextral').map((o) => o.id) };
      }
      let sides = ([1, 2] as const).filter((g) => !side || g === side);
      if (lordOmen) {
        const no = noLord(src, data, lordOmen, sides);
        if (no) return no;
        // The lord's modifier is guaranteed, so the bone lands on a side where that lord has one.
        sides = sides.filter((g) => data.desecrated.some((r) => r.lord === lordOmen.effect && r.gen === g));
      }
      // PoE2DB: "If modifiers are full then a random modifier is also removed."
      const free = sides.filter((g) => slotOpen(item, g));
      const open = free.filter((g) => revealRows(item, data, { gen: g, minLvl: mat.minLvl, altered: mat.altered }).length);
      if (free.length && !open.length) return fail('craft.err.noPool');
      let gen: 1 | 2;
      if (open.length) gen = open[Math.floor(rnd() * open.length)];
      else {
        const out = removeOne(item, rnd, sides.length === 1 ? sides[0] : undefined);
        if (!out) return side ? sideFull(item, side) : fail('craft.err.noRemovable');
        removed.push(out);
        gen = out.row.gen;
      }
      const u = unrevealed(item, gen);
      if (lordOmen) u.lord = lordOmen.effect;
      if (mat.altered) u.altered = true;
      if (mat.minLvl) u.minLvl = mat.minLvl;
      added.push(u);
      break;
    }
    case 'flux': {
      if (src.rarity === 'normal') return fail('craft.err.needMagicOrRare');
      const f = mat.flux;
      if (!f) return fail('craft.err.noPool');
      const targets = data.mods.filter((r) => r.fam === f.to && r.gen === 2).sort((a, b) => b.lvl - a.lvl);
      const todo = item.mods.filter((m) => f.from.includes(m.row.fam) && !m.fractured);
      if (!todo.length || !targets.length) return fail('craft.err.noResist');
      if (famsOf(item).has(f.to)) return fail('craft.err.sameFamily');
      // Since 1.0 a flux transforms a single random eligible modifier.
      const m = todo[Math.floor(rnd() * todo.length)];
      // Same tier as the source family (by level: an essence row is not in the base pool); the value keeps its position within the range.
      const from = data.mods.filter((r) => r.fam === m.row.fam && r.gen === 2).sort((a, b) => b.lvl - a.lvl);
      const idx = from.findIndex((r) => r.lvl <= m.row.lvl);
      const to = targets.at(Math.min(idx, targets.length - 1))!;
      const old = rangesOf(m.row.en)[0];
      // An imported value can be outside its range.
      const frac = old && old[1] > old[0] ? Math.min(1, Math.max(0, ((m.vals[0] ?? old[0]) - old[0]) / (old[1] - old[0]))) : 0.5;
      const nr = rangesOf(to.en)[0];
      const nm: CraftMod = { uid: newUid(), row: to, vals: nr ? [Math.round(nr[0] + frac * (nr[1] - nr[0]))] : [], src: m.src, fractured: false };
      item.mods.splice(item.mods.indexOf(m), 1, nm);
      removed.push(m);
      added.push(nm);
      break;
    }
    case 'socket': {
      if (src.sockets <= 0) return fail('craft.err.noSockets');
      if (src.socketed.length >= src.sockets) return fail('craft.err.socketsFull');
      if (!mat.socket) return fail('craft.err.noPool');
      if (mat.socket.limit && src.socketed.some((s) => s.limit === mat.socket!.limit)) return fail('craft.err.limited');
      item.socketed = [...item.socketed, mat.socket];
      return { ok: true, item, added, removed, rerolled: false };
    }
    case 'essence': {
      const removable = (g: 1 | 2): boolean => (!side || side === g) && item.mods.some((m) => !m.fractured && m.row.gen === g);
      // The essence that has to leave must be on the side that loses one.
      const underLimit = (g: 1 | 2): boolean => {
        const from = side ?? (slotOpen(item, g) ? undefined : g);
        return hasSrc(item, 'essence') < essenceMax(item) || item.mods.some((m) => !m.fractured && held(m).src === 'essence' && (!from || m.row.gen === from));
      };
      const free = mat.rows?.filter((r) => !famsOf(item).has(r.fam) && (slotOpen(item, r.gen, 'rare') || removable(r.gen)) && (!mat.row?.removes || underLimit(r.gen))) ?? [];
      const row = free.length ? free[Math.floor(rnd() * free.length)] : mat.row;
      if (!row) return fail('craft.err.noPool');
      const perfect = mat.tier === 'perfect' || mat.tier === 'corrupted' || mat.tier === 'alloy' || mat.tier === 'liquid' || !!row.removes;
      if (perfect ? src.rarity !== 'rare' : src.rarity !== 'magic') return fail(perfect ? 'craft.err.needRare' : 'craft.err.needMagic');
      // Crystallisation omens only work with the essences that remove a modifier.
      if (side && (!perfect || mat.tier === 'liquid')) return fail('craft.err.omen');
      if (famsOf(item).has(row.fam)) return fail('craft.err.sameFamily');
      if (row.lvl > item.ilvl) return fail('craft.err.ilvlLow', { n: row.lvl });
      if (perfect) {
        // If the side of the guaranteed modifier is full, the removal comes from that side (otherwise it would not fit).
        const from = side ?? (slotOpen(item, row.gen) ? undefined : row.gen);
        const full = hasSrc(item, 'essence') >= essenceMax(item);
        const out = removeOne(item, rnd, from, false, full ? 'essence' : undefined);
        if (!out && full) return fail(essenceMax(item) > 1 ? 'craft.err.essenceLimitMax' : 'craft.err.essenceLimit');
        if (!out) return fail(side ? 'craft.err.noSideMods' : 'craft.err.noRemovable');
        removed.push(out);
      } else item.rarity = 'rare';
      if (!slotOpen(item, row.gen)) return sideFull(item, row.gen);
      if (hasSrc(item, 'essence') >= essenceMax(item)) return fail(essenceMax(item) > 1 ? 'craft.err.essenceLimitMax' : 'craft.err.essenceLimit');
      const m = makeMod(row, rnd, 'essence');
      m.fractured = FRACTURED_CRAFT.test(mat.name);
      item.mods.push(m);
      added.push(m);
      break;
    }
  }
  return { ok: true, item, added, removed, rerolled: false };
}

function unrevealed(item: CraftItem, gen: 1 | 2): CraftMod {
  const m = unrevealedMod(gen);
  item.mods.push(m);
  return m;
}

// Pick a modifier straight from the pool (like Craft of Exile): rarity goes up only as far as the new mod needs.
// `as` lets the player set up a starting item: a fractured or desecrated modifier they already have.
export function addManual(src: CraftItem, row: CraftRow, rnd: () => number = Math.random, as: 'normal' | 'fractured' | 'desecrated' = 'normal'): ApplyResult {
  if (src.corrupted) return fail('craft.err.corrupted');
  if (as === 'fractured' && src.mods.some((m) => m.fractured)) return fail('craft.err.alreadyFractured');
  // Since 1.0 a desecrated modifier can't be fractured, and Abyss-only ones only come desecrated.
  if (as === 'fractured' && row.lord) return fail('craft.err.fractureDesecrated');
  if (src.sanctified) return fail('craft.err.sanctified');
  if (famsOf(src).has(row.fam)) return fail('craft.err.sameFamily');
  // Kept out only one way: the item exists, with the two rolled in the other order.
  if (src.mods.some((m) => keptOut(row, held(m).row) && keptOut(held(m).row, row))) return fail('craft.err.noMix');
  if (row.lvl > src.ilvl) return fail('craft.err.ilvlLow', { n: row.lvl });
  // Implicit and corruption lines never take a prefix or suffix place.
  if (row.gen !== 1 && row.gen !== 2) return fail('craft.err.noPool');
  const desecrated = as === 'desecrated' || !!row.lord;
  if (desecrated && hasSrc(src, 'desecrated')) return fail('craft.err.hasDesecrated');
  const order: Rarity[] = ['magic', 'rare'];
  const fits = (r: Rarity): boolean => ([1, 2] as const).every((g) => count(src, g) + (row.gen === g ? 1 : 0) <= sideMax(src, g, r));
  const rarity = order.slice(src.rarity === 'rare' ? 1 : 0).find(fits);
  if (!rarity) return sideFull(src, row.gen);
  const item = clone(src);
  item.rarity = rarity;
  const m = makeMod(row, rnd, desecrated ? 'desecrated' : 'explicit');
  m.fractured = as === 'fractured';
  item.mods.push(m);
  return { ok: true, item, added: [m], removed: [], rerolled: false };
}

export const firstUnrevealed = (item: CraftItem): CraftMod | undefined => item.mods.find((m) => m.unrevealed);

// Options roll by weight among normal and Abyss mods; a lord omen guarantees one option from that lord.
function revealRows(item: CraftItem, data: CraftClassData, hidden: { gen: 1 | 2; minLvl?: number; altered?: boolean }): CraftRow[] {
  const fams = famsOf(item);
  const other = hidden.altered ? sourceRows(data, 'otherworldly') : [];
  const ok = (r: CraftRow): boolean => r.w > 0 && fitsItem(item, r) && r.gen === hidden.gen && r.lvl <= item.ilvl && !fams.has(r.fam);
  return aboveMinimum([...poolOf(item, data), ...data.desecrated, ...other].filter(ok), hidden.minLvl ?? 0, item.ilvl);
}

const families = (rows: CraftRow[]): string[] => [...new Set(rows.map((r) => r.fam))];

// How many options can be Abyss-only, given the families each kind has left, and how often.
function abyssCounts(own: CraftRow[], rest: CraftRow[]): { n: number; w: number }[] {
  const [a, b] = [families(own).length, families(rest).length];
  const least = Math.min(a, REVEAL_OPTIONS - b);
  const out = ABYSS_SHARE.map((w, i) => ({ n: i + 1, w })).filter((x) => x.n <= a && x.n >= least);
  const sum = out.reduce((t, x) => t + x.w, 0);
  return out.map((x) => ({ n: x.n, w: x.w / sum }));
}

// Some options are Abyss-only, each family as likely as the others, and the base's modifiers fill the rest by weight. A lord omen guarantees one from that lord.
export function revealOptions(item: CraftItem, data: CraftClassData, rnd: () => number = Math.random): CraftRow[] {
  const u = firstUnrevealed(item);
  if (!u) return [];
  const pool = revealRows(item, data, { gen: u.row.gen, minLvl: u.minLvl, altered: u.altered });
  const own = pool.filter((r) => data.desecrated.includes(r));
  const rest = pool.filter((r) => !data.desecrated.includes(r));
  const out: CraftRow[] = [];
  const left = (rows: CraftRow[]): CraftRow[] => rows.filter((r) => !out.some((o) => o.fam === r.fam));
  const take = (rows: CraftRow[]): boolean => {
    const row = pickWeighted(left(rows), rnd);
    if (row) out.push(row);
    return !!row;
  };
  const takeOwn = (): boolean => {
    const fams = families(left(own));
    const fam = fams[Math.floor(rnd() * fams.length)];
    return take(own.filter((r) => r.fam === fam));
  };
  if (u.lord) take(own.filter((r) => r.lord === u.lord));
  const wanted = pickWeighted(abyssCounts(own, rest), rnd)?.n ?? 0;
  while (out.length < wanted && takeOwn());
  while (out.length < REVEAL_OPTIONS && take(rest));
  while (out.length < REVEAL_OPTIONS && takeOwn());
  return out;
}

export function reveal(src: CraftItem, row: CraftRow, rnd: () => number = Math.random): { item: CraftItem; added: CraftMod } | null {
  const item = clone(src);
  const u = firstUnrevealed(item);
  if (!u || u.row.gen !== row.gen) return null;
  const m: CraftMod = { uid: newUid(), row, vals: rollValues(row, rnd), src: 'desecrated', fractured: false };
  item.mods.splice(item.mods.indexOf(u), 1, m);
  return { item, added: m };
}

export interface PoolGroup {
  fam: string;
  gen: 1 | 2;
  rows: { row: CraftRow; chance: number }[];
  // Each distinct line of the family, with its top tier (PoE2DB lists them all in the group header).
  lines: { row: CraftRow; chance: number }[];
  // 0..1, sum of the eligible tiers.
  chance: number;
  onItem: boolean;
  total: number;
}

function groupRows(rows: CraftRow[], chanceOf: (r: CraftRow) => number, onItem: Set<string>): PoolGroup[] {
  const byKey = new Map<string, PoolGroup>();
  for (const r of rows) {
    if (r.w <= 0) continue;
    const k = r.fam + '|' + r.gen;
    let g = byKey.get(k);
    if (!g) byKey.set(k, (g = { fam: r.fam, gen: r.gen, rows: [], lines: [], chance: 0, onItem: onItem.has(r.fam), total: 0 }));
    const chance = chanceOf(r);
    g.rows.push({ row: r, chance });
    g.chance += chance;
    g.total += r.w;
    const v = variantOf(r);
    const line = g.lines.find((l) => variantOf(l.row) === v);
    if (!line) g.lines.push({ row: r, chance });
    else {
      line.chance += chance;
      if (r.lvl > line.row.lvl) line.row = r;
    }
  }
  for (const g of byKey.values()) {
    const order = g.lines.map((l) => variantOf(l.row));
    g.rows.sort((a, b) => order.indexOf(variantOf(a.row)) - order.indexOf(variantOf(b.row)) || b.row.lvl - a.row.lvl);
  }
  return [...byKey.values()].sort((a, b) => a.gen - b.gen || b.chance - a.chance || b.total - a.total);
}

// With no free slot, or kept out by a modifier on the item, the chance is 0 and the list still shows it.
// The chance is the average over the `draws`.
export function poolGroups(item: CraftItem, data: CraftClassData, opts: { minLvl?: number; side?: 1 | 2; rarity?: Rarity; weight?: (r: CraftRow) => number; draws?: Draw[] } = {}): { groups: PoolGroup[]; totalWeight: number } {
  const weight = opts.weight ?? ((r: CraftRow) => r.w);
  const draws = (opts.draws?.length ? opts.draws : [{ item, side: opts.side }]).map((x) => {
    const elig = new Set(eligibleRows(x.item, data, { ...opts, side: x.side }));
    return { elig, total: [...elig].reduce((s, r) => s + weight(r), 0) };
  });
  const mean = (of: (d: (typeof draws)[number]) => number): number => draws.reduce((s, d) => s + of(d), 0) / draws.length;
  const groups = groupRows(poolOf(item, data).filter((r) => fitsBase(item, r)), (r) => mean((d) => (d.elig.has(r) && d.total ? weight(r) / d.total : 0)), famsOf(item));
  return { groups, totalWeight: mean((d) => d.total) };
}

// Abyss-only modifiers, with the chance of each one being among the options of a reveal on its side.
export function desecratedGroups(item: CraftItem, data: CraftClassData): PoolGroup[] {
  const fams = famsOf(item);
  const ok = (r: CraftRow): boolean => r.w > 0 && fitsItem(item, r) && r.lvl <= item.ilvl && !fams.has(r.fam);
  const mine = data.desecrated.filter(ok);
  const normal = poolOf(item, data).filter(ok);
  const perFam = ([1, 2] as const).map((gen) => {
    const own = mine.filter((r) => r.gen === gen);
    return abyssCounts(own, normal.filter((r) => r.gen === gen)).reduce((t, x) => t + x.n * x.w, 0) / (families(own).length || 1);
  });
  return groupRows(data.desecrated, (r) => (ok(r) ? perFam[r.gen - 1] / mine.filter((x) => x.fam === r.fam && x.gen === r.gen).length : 0), fams);
}
