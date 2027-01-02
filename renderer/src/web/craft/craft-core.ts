import type { ApplyResult, CraftClassData, CraftItem, CraftMod, CraftRow, Rarity } from './craft-types';

// What every craft rule leans on: how many modifiers fit, which ones can roll and how they are picked.

export const MAX_PER_SIDE: Record<Rarity, number> = { normal: 0, magic: 1, rare: 3 };
// Jewels hold up to 4 modifiers (2 prefixes + 2 suffixes).
export const JEWEL_RARE_PER_SIDE = 2;

export const rareCap = (data: CraftClassData): number => (data.group === 'jewel' ? JEWEL_RARE_PER_SIDE : MAX_PER_SIDE.rare);

// +1 suffix allowed.
export const SERLE_FAM = 'SerlesTriumph';
// +1 crafted modifier allowed.
export const ASTRID_FAM = 'AstridsCreativity';
export const isBound = (s: { bound?: boolean }): boolean => !!s.bound;

// A Sanguar mark still holds the modifier it will raise: its family and its kind stay taken.
export const held = (m: CraftMod): CraftMod => m.mark?.from ?? m;
export const famsOf = (item: Pick<CraftItem, 'mods'>): Set<string> => new Set(item.mods.map((m) => held(m).row.fam));
export const hasSrc = (item: CraftItem, src: CraftMod['src']): number => item.mods.filter((m) => held(m).src === src).length;

export const essenceMax = (item: CraftItem): number => 1 + ((item.socketed ?? []).some((s) => s.fam === ASTRID_FAM) ? 1 : 0);

// Base implicits (Dusk Ring, Twisted Amulet...), augments (Serle's Triumph) and Liquid Contempt read "+1 Prefix Modifier allowed".
export function sideBonus(item: CraftItem, gen: 1 | 2): number {
  const lines = [...(item.base?.implicit ?? []), ...(item.socketed ?? []).map((s) => s.en), ...(item.mods ?? []).map((m) => m.row.en)];
  let n = 0;
  for (const line of lines) for (const m of line.matchAll(/([+-]\d+) (Prefix|Suffix) Modifiers? allowed/gi)) if ((m[2].toLowerCase() === 'prefix') === (gen === 1)) n += Number(m[1]);
  return n;
}

// The shift applies to the rare cap; a magic item only loses its slot when the rare cap reaches 0 (not confirmed in game).
export const sideMax = (item: CraftItem, gen: 1 | 2, rarity: Rarity = item.rarity): number => {
  const rare = Math.max(0, (item.cap ?? MAX_PER_SIDE.rare) + sideBonus(item, gen));
  return rarity === 'rare' ? rare : Math.min(MAX_PER_SIDE[rarity], rare);
};

export const totalMax = (item: CraftItem): number => sideMax(item, 1, 'rare') + sideMax(item, 2, 'rare');

export const RANGE = /\(([+-]?\d+(?:\.\d+)?)[—–-]([+-]?\d+(?:\.\d+)?)\)/g;

export function rangesOf(text: string): [number, number][] {
  return [...text.matchAll(RANGE)].map((m) => [Number(m[1]), Number(m[2])]);
}

export const decimalsOf = (...values: number[]): number => Math.max(...values.map((v) => String(v).split('.')[1]?.length ?? 0));

// Some texts write the range from high to low ("(5—3)% less").
export const roll = (a: number, b: number, rnd: () => number): number => {
  const min = Math.min(a, b);
  const max = Math.max(a, b);
  const dec = decimalsOf(min, max);
  if (dec) return Math.round((min + rnd() * (max - min)) * 10 ** dec) / 10 ** dec;
  return Math.floor(min + rnd() * (max - min + 1));
};

export const rollValues = (row: CraftRow, rnd: () => number): number[] => rangesOf(row.en).map(([a, b]) => roll(a, b, rnd));

// Each value by its own 78%..122% (1% steps), with the decimals of its range.
export function rescale(m: CraftMod, rnd: () => number, round: (n: number) => number): number[] {
  const ranges = rangesOf(m.row.en);
  return m.vals.map((v, i) => {
    const one = 10 ** decimalsOf(...(ranges[i] ?? [v]));
    return round((Math.round(v * one) * (78 + Math.floor(rnd() * 45))) / 100) / one;
  });
}

export function modText(m: CraftMod, lang: 'en' | 'pt'): string {
  const t = lang === 'pt' && m.row.pt ? m.row.pt : m.row.en;
  let i = 0;
  return t.replace(RANGE, () => String(m.vals[i++] ?? ''));
}

export const genericText = (row: CraftRow, lang: 'en' | 'pt'): string => (lang === 'pt' && row.pt ? row.pt : row.en).replace(RANGE, '#');

// One family can hold several lines (staff "+# to Level of all Spell Skills" and "... Fire Spell Skills"): each line has its own tiers.
export const variantOf = (row: CraftRow): string => row.en.replace(RANGE, '#').replace(/\d+(?:\.\d+)?/g, '#');
// "Loads an additional bolt" and "Loads 2 additional bolts" are tiers of the same line.
export const variantKey = (r: CraftRow): string => r.fam + '|' + r.gen + '|' + variantOf(r).replace(/\ban additional (\w+)$/, '# additional $1s');

// Each of these runes adds a group of modifiers to what the item can roll.
export const INFLUENCE_RUNES: Record<string, string> = { KolrsHunt: 'marksman', KatlasGloom: 'decay', VoranasCarnage: 'berserking', UhtredsSidereus: 'chronomancy', MedvedsTending: 'soul', ThrudsMight: 'destruction' };

export const sourceRows = (data: CraftClassData, id: string): CraftRow[] => (data.sources ?? []).find((s) => s.id === id)?.rows ?? [];

export function poolOf(item: Pick<CraftItem, 'socketed'>, data: CraftClassData): CraftRow[] {
  const socketed = item.socketed ?? [];
  // Thrud's Might also keeps speed and critical damage out.
  const own = socketed.some((s) => s.fam === 'ThrudsMight') ? data.mods.filter((r) => !r.tags.includes('speed') && r.fam !== 'CriticalStrikeMultiplier') : data.mods;
  const extra = socketed.flatMap((s) => (INFLUENCE_RUNES[s.fam] ? sourceRows(data, INFLUENCE_RUNES[s.fam]) : []));
  return extra.length ? [...own, ...extra.filter((r) => r.w > 0)] : own;
}

let uidSeq = 1;
export const newUid = (): number => uidSeq++;

export const count = (item: CraftItem, gen: 1 | 2): number => item.mods.filter((m) => m.row.gen === gen).length;

export const slotOpen = (item: CraftItem, gen: 1 | 2, rarity: Rarity = item.rarity): boolean => count(item, gen) < sideMax(item, gen, rarity);

// Minimum Modifier Level (Greater, Perfect, Ancient): a type with no tier that high keeps its best one. Not usable on an item below that level.
export function aboveMinimum(rows: CraftRow[], min: number, ilvl: number): CraftRow[] {
  if (!min) return rows;
  if (min > ilvl) return [];
  const best = new Map<string, number>();
  for (const r of rows) {
    const k = variantKey(r);
    best.set(k, Math.max(best.get(k) ?? 0, r.lvl));
  }
  return rows.filter((r) => r.lvl >= Math.min(min, best.get(variantKey(r))!));
}

// A base that grants a skill of one damage type never rolls the spell modifiers of the others.
export const fitsBase = (item: CraftItem, r: CraftRow): boolean => !r.no?.some((t) => item.base.no?.includes(t));
export const keptOut = (r: CraftRow, by: CraftRow): boolean => !!r.no?.some((t) => by.adds?.includes(t));
// On a base with no type, the first modifier of one type keeps the others out.
export const fitsItem = (item: CraftItem, r: CraftRow): boolean => fitsBase(item, r) && !item.mods.some((m) => keptOut(r, held(m).row));

export function eligibleRows(item: CraftItem, data: CraftClassData, opts: { minLvl?: number; side?: 1 | 2; rarity?: Rarity } = {}): CraftRow[] {
  const fams = famsOf(item);
  const rarity = opts.rarity ?? item.rarity;
  const open = { 1: slotOpen(item, 1, rarity), 2: slotOpen(item, 2, rarity) };
  const rows = poolOf(item, data).filter((r) => r.w > 0 && fitsItem(item, r) && r.lvl <= item.ilvl && !fams.has(r.fam) && (!opts.side || r.gen === opts.side) && open[r.gen]);
  return aboveMinimum(rows, opts.minLvl ?? 0, item.ilvl);
}

export function pickWeighted<T extends { w: number }>(rows: T[], rnd: () => number): T | null {
  const total = rows.reduce((s, r) => s + r.w, 0);
  if (!total) return null;
  let x = rnd() * total;
  for (const r of rows) {
    x -= r.w;
    if (x < 0) return r;
  }
  return rows[rows.length - 1];
}

export const clone = (item: CraftItem): CraftItem => ({ ...item, mods: item.mods.map((m) => ({ ...m, vals: [...m.vals] })), socketed: [...(item.socketed ?? [])], sockets: item.sockets ?? 0 });
export const fail = (key: string, params?: Record<string, string | number>): ApplyResult => ({ ok: false, key, params });
export const sideFull = (item: CraftItem, gen: 1 | 2): ApplyResult => fail(gen === 1 ? 'craft.err.noPrefix' : 'craft.err.noSuffix', { n: sideMax(item, gen) });

export const makeMod = (row: CraftRow, rnd: () => number, src: CraftMod['src'] = 'explicit'): CraftMod => ({ uid: newUid(), row, vals: rollValues(row, rnd), src, fractured: false });

export function addRandom(item: CraftItem, data: CraftClassData, rnd: () => number, minLvl: number, side?: 1 | 2, sameTag = false, weight?: (r: CraftRow) => number): CraftMod | null {
  let rows = eligibleRows(item, data, { minLvl, side });
  if (sameTag) {
    // Homogenising: only modifiers that share some tag with the ones the item already has.
    const tags = new Set(item.mods.flatMap((m) => m.row.tags));
    rows = rows.filter((r) => r.tags.some((t) => tags.has(t)));
  }
  const picked = pickWeighted(weight ? rows.map((row) => ({ row, w: weight(row) })) : rows.map((row) => ({ row, w: row.w })), rnd);
  if (!picked) return null;
  const m = makeMod(picked.row, rnd);
  item.mods.push(m);
  return m;
}

export const removable = (item: CraftItem, side?: 1 | 2): CraftMod[] => item.mods.filter((m) => !m.fractured && (!side || m.row.gen === side));

export function removeOne(item: CraftItem, rnd: () => number, side?: 1 | 2, lowest = false, onlySrc?: CraftMod['src']): CraftMod | null {
  const cand = removable(item, side).filter((m) => !onlySrc || held(m).src === onlySrc);
  if (!cand.length) return null;
  const m = lowest ? cand.reduce((a, b) => (b.row.lvl < a.row.lvl ? b : a)) : cand[Math.floor(rnd() * cand.length)];
  item.mods.splice(item.mods.indexOf(m), 1);
  return m;
}

export function unrevealedMod(gen: 1 | 2): CraftMod {
  const uid = newUid();
  const row: CraftRow = { id: 'unrevealed-' + uid, fam: '__unrevealed_' + uid, gen, lvl: 0, w: 0, tags: [], en: '', pt: '' };
  return { uid, row, vals: [], src: 'desecrated', fractured: false, unrevealed: true };
}
