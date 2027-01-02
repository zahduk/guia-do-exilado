import type { ApplyResult, CraftClassData, CraftItem, CraftMod, CraftRow, Material } from './craft-types';
import { MAX_CORRUPTED_QUALITY } from './craft-quality';
import { addRandom, clone, fail, makeMod, removeOne, rescale, sourceRows, variantOf } from './craft-core';

// Vaal Orb, Architect's Orb and the Orbs of Sacrifice. The odds are not published: every outcome counts the same.

export const VAAL: Material[] = [
  { id: 'vaal', action: 'vaal', name: 'Vaal Orb', minLvl: 0, tier: 'normal' },
  { id: 'architect', action: 'architect', name: "Architect's Orb", minLvl: 0, tier: 'normal' },
];

export function sacrificeMaterial(data: CraftClassData): Material {
  const who = data.group === 'jewel' ? "Yugul's" : data.group === 'jewellery' ? "Kamasa's" : data.group === 'weapon' || data.kind === 'quiver' ? "Yaomac's" : "Kopec's";
  return { id: 'sacrifice', action: 'sacrifice', name: who + ' Orb of Sacrifice', minLvl: 0, tier: 'normal' };
}

const CASTER = new Set(['wand', 'staff', 'sceptre']);
// The bonus of the Vaal Orb: quality on these, a socket on the others.
export const vaalGivesQuality = (data: CraftClassData): boolean => CASTER.has(data.kind);

type Outcome = 'nothing' | 'reroll' | 'enchant' | 'special' | 'values';
const OUTCOMES: Record<'jewel' | 'gear', Outcome[]> = { gear: ['nothing', 'reroll', 'enchant', 'special'], jewel: ['nothing', 'enchant', 'values', 'nothing'] };

const int = (n: number, rnd: () => number): number => Math.floor(rnd() * n);

function addEnchant(item: CraftItem, data: CraftClassData, rnd: () => number): CraftMod | null {
  const have = new Set((item.enchants ?? []).map((m) => variantOf(m.row)));
  const rows = sourceRows(data, 'corrupted').filter((r) => !have.has(variantOf(r)));
  if (!rows.length) return null;
  const m = makeMod(rows[int(rows.length, rnd)], rnd);
  item.enchants = [...(item.enchants ?? []), m];
  return m;
}

export function vaal(src: CraftItem, data: CraftClassData, rnd: () => number, always: boolean): ApplyResult {
  const item = clone(src);
  const added: CraftMod[] = [];
  const removed: CraftMod[] = [];
  const caster = vaalGivesQuality(data);
  const loose = src.mods.filter((m) => !m.fractured);
  // "Will always result in change": an outcome with nothing to act on doesn't count.
  const changes = (o: Outcome): boolean => (o === 'reroll' ? loose.length > 0 : o === 'values' ? loose.some((m) => m.vals.length) : o !== 'nothing');
  const list = OUTCOMES[data.group === 'jewel' ? 'jewel' : 'gear'].filter((o) => (!always || changes(o)) && (o !== 'special' || caster || src.sockets > 0));
  const outcome = list[int(list.length, rnd)];
  item.corrupted = true;
  if (outcome === 'reroll') {
    const n = 1 + int(3, rnd);
    for (let i = 0; i < n; i++) {
      const out = removeOne(item, rnd);
      if (out) removed.push(out);
    }
    for (let i = 0; i < removed.length; i++) {
      const m = addRandom(item, data, rnd, 0);
      if (m) added.push(m);
    }
  } else if (outcome === 'enchant') {
    const m = addEnchant(item, data, rnd);
    if (m) added.push(m);
  } else if (outcome === 'values') {
    for (const m of item.mods) if (!m.fractured) m.vals = rescale(m, rnd, Math.round);
  } else if (outcome === 'special') {
    if (caster) item.quality = { value: Math.min(MAX_CORRUPTED_QUALITY, Math.max(0, (src.quality?.value ?? 0) + int(21, rnd) - 10)) };
    else item.sockets++;
  }
  const idle = (outcome === 'reroll' || outcome === 'values') && !changes(outcome);
  return { ok: true, item, added, removed, rerolled: outcome === 'values' && !idle, outcome: idle ? 'nothing' : outcome };
}

export function architect(src: CraftItem, data: CraftClassData, rnd: () => number): ApplyResult {
  if (!src.corrupted) return fail('craft.err.needCorrupted');
  const item = clone(src);
  if (rnd() < 0.5) {
    item.destroyed = true;
    return { ok: true, item, added: [], removed: [], rerolled: false, outcome: 'destroyed' };
  }
  const m = addEnchant(item, data, rnd);
  return m ? { ok: true, item, added: [m], removed: [], rerolled: false, outcome: 'enchant' } : fail('craft.err.noPool');
}

// These two have another family once upgraded.
const UPGRADED_FAM: Record<string, string> = { IgniteChanceIncrease: 'IgniteEffect', ShockChanceIncrease: 'ShockEffect' };

function upgradeOf(row: CraftRow, data: CraftClassData): CraftRow | undefined {
  const same = sourceRows(data, 'sacrifice').filter((r) => r.fam === (UPGRADED_FAM[row.fam] ?? row.fam));
  return same.find((r) => variantOf(r) === variantOf(row)) ?? (same.length === 1 ? same[0] : undefined);
}

export function sacrifice(src: CraftItem, data: CraftClassData, rnd: () => number): ApplyResult {
  if (!src.corrupted) return fail('craft.err.needCorrupted');
  if (src.rarity !== 'rare') return fail('craft.err.needRare');
  const upgrades = (src.enchants ?? []).flatMap((m) => {
    const to = upgradeOf(m.row, data);
    return to && to.id !== m.row.id ? [{ uid: m.uid, to }] : [];
  });
  if (!upgrades.length) return fail('craft.err.noEnchant');
  const item = clone(src);
  const out = removeOne(item, rnd);
  if (!out) return fail('craft.err.noRemovable');
  const pick = upgrades[int(upgrades.length, rnd)];
  const m = makeMod(pick.to, rnd);
  item.enchants = item.enchants!.map((x) => (x.uid === pick.uid ? m : x));
  return { ok: true, item, added: [m], removed: [out], rerolled: false };
}
