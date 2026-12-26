import type { ApplyResult, CraftClassData, CraftItem, CraftMod, CraftRow, Material } from './craft-types';
import { aboveMinimum, clone, fail, famsOf, fitsItem, makeMod, newUid, pickWeighted, poolOf, slotOpen, sourceRows, variantKey } from './craft-core';

// Forgemarks and Bloodmarks: the player picks a modifier, it becomes a mark, and the Reforging Bench turns every mark into a fractured modifier.

// The game caps a basic mark at this item level, and an upgrade at the lower one.
const BASIC_MAX_ILVL = 64;
const UPGRADE_MAX_ILVL = 35;
const VIAL_MIN_ILVL = 65;

type MarkGroup = 'weapon' | 'armour' | 'jewellery' | 'jewel';
const MARKS: Record<MarkGroup, { marks: string[]; upgrade?: string }> = {
  weapon: { marks: ['Crimson Iron', 'Sanguine Iron', 'Sovereign Iron'], upgrade: 'Sanguar Resin' },
  armour: { marks: ['Scarlet Hide', 'Incurable Hide', 'Undying Hide'], upgrade: 'Sanguar Thread' },
  jewellery: { marks: ['Vermilion Gold', 'Auric Gold', 'Eternal Gold'], upgrade: 'Sanguar Oil' },
  jewel: { marks: ['Raw Bloodstone'] },
};
const TIERS = [
  { tier: 'normal', minLvl: 0 },
  { tier: 'greater', minLvl: 35 },
  { tier: 'perfect', minLvl: 50 },
] as const;

const markGroup = (d: CraftClassData): MarkGroup => (d.group === 'jewel' ? 'jewel' : d.group === 'weapon' || d.kind === 'quiver' ? 'weapon' : d.kind === 'ring' || d.kind === 'amulet' ? 'jewellery' : 'armour');

export function markMaterials(data: CraftClassData): Material[] {
  const g = MARKS[markGroup(data)];
  const vials = [...new Set(sourceRows(data, 'bloodmark').flatMap((r) => r.vials ?? []))].sort();
  return [
    ...g.marks.map((name, i): Material => ({ id: 'mark:' + name, action: 'mark', name, minLvl: TIERS[i].minLvl, tier: TIERS[i].tier, ...(i === 0 && data.group !== 'jewel' ? { maxIlvl: BASIC_MAX_ILVL } : {}) })),
    ...vials.map((name): Material => ({ id: 'mark:' + name, action: 'mark', name, minLvl: 0, tier: 'normal', vial: name })),
    ...(g.upgrade ? [{ id: 'mark:' + g.upgrade, action: 'mark', name: g.upgrade, minLvl: 0, tier: 'normal', upgrade: true, maxIlvl: UPGRADE_MAX_ILVL } satisfies Material] : []),
  ];
}

// The modifiers the material in hand can replace.
export const markTargets = (item: CraftItem, mat: Material): CraftMod[] => item.mods.filter((m) => !m.unrevealed && !m.mark && (!mat.vial || m.row.gen === 2));

export function applyMark(src: CraftItem, mat: Material, target?: number): ApplyResult {
  if (src.rarity !== 'rare') return fail('craft.err.needRare');
  if (src.mods.some((m) => m.fractured)) return fail('craft.err.markFractured');
  if (mat.maxIlvl && src.ilvl > mat.maxIlvl) return fail('craft.err.maxIlvl', { n: mat.maxIlvl });
  const min = mat.vial ? VIAL_MIN_ILVL : mat.minLvl;
  if (src.ilvl < min) return fail('craft.err.ilvlLow', { n: min });
  if (mat.vial && src.mods.some((m) => m.mark?.vial)) return fail('craft.err.oneBloodmark');
  const can = markTargets(src, mat);
  if (!can.length) return fail(mat.vial ? 'craft.err.noSuffixToMark' : 'craft.err.noRemovable');
  const old = can.find((m) => m.uid === target);
  if (!old) return fail(target === undefined ? 'craft.err.pickMod' : mat.vial ? 'craft.err.vialSuffix' : 'craft.err.cannotMark');
  const item = clone(src);
  const uid = newUid();
  const row: CraftRow = { id: 'mark-' + uid, fam: '__mark_' + uid, gen: old.row.gen, lvl: Math.max(1, mat.minLvl), w: 0, tags: [], en: '', pt: '' };
  const m: CraftMod = { uid, row, vals: [], src: 'explicit', fractured: false, mark: { name: mat.name, minLvl: mat.minLvl, ...(mat.vial ? { vial: mat.vial } : {}), ...(mat.upgrade ? { from: old } : {}) } };
  item.mods.splice(
    item.mods.findIndex((x) => x.uid === old.uid),
    1,
    m,
  );
  return { ok: true, item, added: [m], removed: [old], rerolled: false };
}

const nextTier = (row: CraftRow, rows: CraftRow[]): CraftRow | undefined => rows.filter((r) => variantKey(r) === variantKey(row) && r.lvl > row.lvl).sort((a, b) => a.lvl - b.lvl)[0];

// What one mark can become, given what is on the item without the marks.
export function markRows(item: CraftItem, data: CraftClassData, m: CraftMod): CraftRow[] {
  const fams = famsOf(item);
  const ok = (r: CraftRow): boolean => r.gen === m.row.gen && r.lvl <= item.ilvl && !fams.has(r.fam) && r.w > 0;
  if (m.mark?.vial) return sourceRows(data, 'bloodmark').filter((r) => r.vials?.includes(m.mark!.vial!) && ok(r));
  return aboveMinimum(poolOf(item, data).filter((r) => ok(r) && fitsItem(item, r)), m.mark?.minLvl ?? 0, item.ilvl);
}

// Every mark at once. A mark nothing can replace stays on the item.
export function reforge(src: CraftItem, data: CraftClassData, rnd: () => number = Math.random): ApplyResult {
  if (src.corrupted) return fail('craft.err.corrupted');
  if (src.sanctified) return fail('craft.err.sanctified');
  // The upgrades first: what they hold is not free for the others.
  const marks = src.mods.filter((m) => m.mark).sort((a, b) => Number(!!b.mark?.from) - Number(!!a.mark?.from));
  if (!marks.length) return fail('craft.err.noMarks');
  const item = clone(src);
  item.mods = item.mods.filter((m) => !m.mark);
  const added: CraftMod[] = [];
  const kept: CraftMod[] = [];
  for (const m of marks) {
    const from = m.mark?.from;
    const better = from && nextTier(from.row, [...poolOf(item, data), ...data.desecrated]);
    const row = from ? (better ?? from.row) : slotOpen(item, m.row.gen) ? pickWeighted(markRows(item, data, m), rnd) : null;
    if (!row) {
      kept.push(m);
      continue;
    }
    const made: CraftMod = { ...makeMod(row, rnd, from?.src), ...(from && !better ? { vals: from.vals } : {}), fractured: true };
    item.mods.push(made);
    added.push(made);
  }
  if (!added.length) return fail('craft.err.noPool');
  item.mods.push(...kept);
  return { ok: true, item, added, removed: marks.filter((m) => !kept.includes(m)), rerolled: false };
}
