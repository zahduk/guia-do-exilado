import type { ItemMod, ModPart, ParsedItem } from '../../parser/item-parser';
import { dataFor, defaultSockets, essenceRow, newUid, rareCap, sideMax, tierMap, tierOf, unrevealedMod, variantOf } from './craft-engine';
import { catalystQuality, raisedBy, raisedImplicit } from './craft-quality';
import { augmentFactor, solveRunes } from './craft-runes';
import type { CraftBase, CraftClassData, CraftItem, CraftMod, CraftRow, CraftSocket, Rarity } from './craft-types';

const RANGE = /\(([+-]?\d+(?:\.\d+)?)[—–-]([+-]?\d+(?:\.\d+)?)\)/g;
const RARITY: Record<string, Rarity> = { Normal: 'normal', Magic: 'magic', Rare: 'rare' };

export interface ImportResult {
  item: CraftItem;
  // Explicit modifiers that matched no row of this class (left out of the item).
  missed: number;
  // Anointments and unidentified runes of the copied item, which the simulator leaves out too.
  left: number;
  // How far the base is from the copied item (0 = the same).
  off: number;
}

// Classes that may hold this base: same item class title, or the base itself for jewels ("Ruby").
export function importCandidates(p: Pick<ParsedItem, 'itemClass' | 'base'>, classes: { slug: string; title: { en: string } }[]): string[] {
  const cls = p.itemClass.trim().toLowerCase();
  const base = p.base.trim().toLowerCase();
  return classes.filter((c) => c.title.en.toLowerCase() === cls || c.title.en.toLowerCase() === base).map((c) => c.slug);
}

export const canImport = (p: ParsedItem): boolean => !!RARITY[p.rarity] && !!p.base;

// Tablets, waystones, relics and flasks have no class in the simulator.
export const canSimulate = (p: ParsedItem, classes: Parameters<typeof importCandidates>[1]): boolean => canImport(p) && importCandidates(p, classes).length > 0;

const partText = (p: ModPart): string => p.text ?? p.shown ?? String(p.value ?? '');
const lineText = (l: ModPart[]): string => l.map(partText).join('');
const numbers = (t: string): string => (t.match(/\d+(?:\.\d+)?/g) ?? []).map(Number).join();
const lineKey = (m: ItemMod): string => m.lines.map((l) => l.map(partText).join('')).join('\n').replace(/\d+(?:\.\d+)?/g, '#');
const rolled = (m: ItemMod): number[] => m.lines.flat().filter((p) => p.min !== undefined && p.value !== undefined).map((p) => p.value!);

function fits(row: CraftRow, m: ItemMod): boolean {
  const vals = rolled(m);
  const rs = [...row.en.matchAll(RANGE)].map((x) => [Number(x[1]), Number(x[2])]);
  // Fixed numbers tell the tier too: "+3 to Level of all Minion Skills". Raised above it, the game writes the tier's own next to it: "+4(3)".
  if (!rs.length) return numbers(row.en) === numbers(m.lines.map((l) => l.map((x) => (x.min !== undefined && x.min === x.max ? String(x.min) : partText(x))).join('')).join('\n'));
  if (rs.length !== vals.length) return false;
  return rs.every(([a, b], i) => vals[i] >= Math.min(a, b) && vals[i] <= Math.max(a, b));
}

// The item prints the range of its tier: it names the row when corruption or quality left the value outside it.
const sameRanges = (row: CraftRow, m: ItemMod): boolean => {
  const own = m.lines.flat().filter((p) => p.min !== undefined && p.max !== undefined);
  const rs = [...row.en.matchAll(RANGE)];
  return !!rs.length && rs.length === own.length && rs.every((x, i) => Number(x[1]) === own[i].min && Number(x[2]) === own[i].max);
};

// Prefers a row whose ranges hold the rolled values in any source, then the row of the printed ranges, then the first source with that line.
function pickRow(m: ItemMod, data: CraftClassData, ilvl: number, tm: Map<string, number>): CraftRow | null {
  const gen = m.kind === 'prefix' ? 1 : m.kind === 'suffix' ? 2 : 0;
  if (!gen) return null;
  const key = lineKey(m);
  const essences = data.essences.map((r) => essenceRow(r, data));
  const crafted = [essences, data.alloys ?? [], data.liquids ?? []];
  const extra = (data.sources ?? []).map((s) => s.rows);
  const sources = m.origin === 'desecrated' ? [data.desecrated, data.mods, ...extra] : m.origin === 'essence' || m.origin === 'crafted' ? [...crafted, data.mods, ...extra] : [data.mods, data.desecrated, essences, ...extra, ...crafted.slice(1)];
  const lists = sources.map((list) => list.filter((r) => r.gen === gen && variantOf(r) === key)).filter((rows) => rows.length);
  for (const rows of lists) {
    const hit = rows.find((r) => m.tier && tierOf(tm, r) === m.tier && fits(r, m)) ?? rows.find((r) => fits(r, m));
    if (hit) return hit;
  }
  const printed = lists.flat().find((r) => sameRanges(r, m));
  if (printed) return printed;
  const rows = lists[0];
  if (!rows) return null;
  return rows.find((r) => m.tier && tierOf(tm, r) === m.tier) ?? [...rows].filter((r) => r.lvl <= ilvl).sort((a, b) => b.lvl - a.lvl)[0] ?? rows[0];
}

const SLOT = new RegExp(`${RANGE.source}|[+-]?\\d+(?:\\.\\d+)?`, 'g');
const numbersIn = (m: ItemMod): number[] => m.lines.flat().flatMap((p) => (p.value !== undefined ? [p.value] : (partText(p).match(/[+-]?\d+(?:\.\d+)?/g) ?? []).map(Number)));

// A row of fixed numbers has no roll to hold "+4" where its tier gives "+3": the item gets the row with its own numbers.
function withOwnNumbers(row: CraftRow, values: number[]): CraftRow {
  const slots = [...row.en.matchAll(SLOT)];
  if (slots.length !== values.length) return row;
  return slots.reduce((own, [text, low], i) => {
    if (low !== undefined || Number(text) === values[i]) return own;
    const swap = (t: string, at?: number): string => {
      let k = -1;
      let done = false;
      return t.replace(SLOT, (whole, from?: string) => {
        k++;
        if (done || from !== undefined || (at === undefined ? Number(whole) !== Number(text) : k !== at)) return whole;
        done = true;
        return `${whole.startsWith('+') && values[i] >= 0 ? '+' : ''}${values[i]}`;
      });
    };
    return { ...own, en: swap(own.en, i), pt: swap(own.pt) };
  }, row);
}

// The game allows one desecrated modifier: a second one is kept as a normal modifier. Reforged items have several fractured ones.
function toMod(m: ItemMod, row: CraftRow, mods: CraftMod[]): CraftMod {
  const ranges = [...row.en.matchAll(RANGE)];
  const all = numbersIn(m);
  const slots = [...row.en.matchAll(SLOT)];
  // The values of the ranges only: "+4(3)" is a fixed number.
  const vals = slots.length === all.length ? all.filter((_, i) => slots[i][1] !== undefined) : rolled(m);
  const desecrated = m.origin === 'desecrated' && !mods.some((x) => x.src === 'desecrated');
  const src: CraftMod['src'] = desecrated ? 'desecrated' : m.origin === 'essence' || m.origin === 'crafted' ? 'essence' : 'explicit';
  return {
    uid: newUid(),
    row: withOwnNumbers(row, all),
    vals: vals.length === ranges.length ? vals : ranges.map((x) => Math.round((Number(x[1]) + Number(x[2])) / 2)),
    src,
    fractured: m.origin === 'fractured' && !desecrated,
  };
}

const bare = (t: string): string => t.toLowerCase().replace(/^(grants skill: )level \d+ /, '$1').replace(RANGE, '0').replace(/[+-]?\d+(?:\.\d+)?/g, '#').replace(/\s+/g, ' ').trim();
const DEFENCES = ['Armour', 'Evasion Rating', 'Energy Shield'];

// A name can belong to several bases (Two-Stone Ring, the Runemastered ones). The implicit, the kind of defence and the attributes asked
// for tell them apart; a property modifiers can raise (damage, amount of defence) only breaks a tie.
function baseOff(p: ParsedItem, b: CraftBase): number {
  const own = new Set(p.mods.flatMap((m) => m.lines.map(lineText).filter((t) => m.kind === 'implicit' || /^Grants Skill: /.test(t)).map(bare)));
  const lines = b.implicit.filter((l) => !/hidden/i.test(l)).map(bare);
  const props = new Map(b.props.map((l) => [l.slice(0, l.indexOf(': ')), numbers(l)]));
  const shown = new Map(p.properties.map((x) => [x.label, numbers(x.value)]));
  const attr = (a: string): string => new RegExp(`(\\d+) ${a}`).exec(b.req)?.[1] ?? '';
  const wrong = lines.filter((l) => !own.has(l)).length + [...own].filter((l) => !lines.includes(l)).length + DEFENCES.filter((d) => props.has(d) !== shown.has(d)).length + ['Str', 'Dex', 'Int'].filter((a) => attr(a) !== (p.attrs.find((x) => x.label === a)?.value ?? '')).length;
  return wrong * 100 + [...props].filter(([k, v]) => shown.has(k) && shown.get(k) !== v).length;
}

// The rolls the copied item has on the ranges of its base; without one of them the card shows the ranges.
function implicitRolls(p: ParsedItem, b: CraftBase, kind?: string): number[] | undefined {
  const own = p.mods.filter((m) => m.kind === 'implicit').flatMap((m) => (m.baseLines && raisedImplicit(m.baseLines.map((l) => l.map(partText).join('')).join('\n'), kind) ? m.baseLines : m.lines).map((l) => ({ ...m, lines: [l] })));
  const vals = b.implicit.flatMap((line) => {
    const slots = [...line.matchAll(SLOT)];
    const mine = own.find((m) => bare(lineText(m.lines[0])) === bare(line));
    const all = mine ? numbersIn(mine) : [];
    return slots.flatMap((s, i) => (s[1] === undefined ? [] : [all[i]]));
  });
  return vals.length && vals.every((v) => v !== undefined) ? vals : undefined;
}

// `augments` are the ones the caller already knows by name; a copied item only shows their effects.
// Builds the simulator item from a copied item: base, item level, rarity, sockets and every modifier found in the class data.
export function importItem(p: ParsedItem, cls: CraftClassData, augments?: readonly CraftSocket[]): ImportResult | null {
  const [base] = cls.bases.filter((b) => b.name === p.base).sort((a, b) => baseOff(p, a) - baseOff(p, b));
  const rarity = RARITY[p.rarity];
  if (!base || !rarity) return null;
  const data = dataFor(cls, base);
  const ilvl = p.itemLevel ?? 82;
  const tm = tierMap(data);
  const cap = rareCap(data);
  const sockets = Math.max((p.sockets ?? '').split(/\s+/).filter(Boolean).length, 0) || defaultSockets(data);
  const runeLines = p.mods.filter((m) => m.kind === 'rune').flatMap((m) => m.lines.map((l) => l.map(partText).join(''))).filter((l) => !/^Bonded:/.test(l));
  const factor = augmentFactor(p.mods.filter((m) => m.kind !== 'rune').flatMap((m) => m.lines.map((l) => l.map(partText).join(''))));
  const solved = runeLines.length && !augments ? solveRunes(runeLines, data.sockets ?? [], sockets, factor) : [];
  const socketed = augments ? augments.slice(0, sockets) : (solved ?? []);
  // The rolls before the bonus: the card adds the one of the catalyst again.
  const before = (m: ItemMod): ItemMod => (m.baseLines ? { ...m, lines: m.baseLines } : m);
  const rowOf = new Map(p.mods.filter((m) => m.kind === 'prefix' || m.kind === 'suffix').map((m) => [m, pickRow(before(m), data, ilvl, tm)]));
  // Some bases, augments and modifiers hold more on one side ("+2 Prefix Modifiers allowed"), wherever they are on the list.
  const found = [...rowOf].flatMap(([m, row]) => (row ? [toMod(m, row, [])] : []));
  const sideCap = (gen: 1 | 2): number => sideMax({ slug: data.slug, base, ilvl, rarity: 'rare', mods: found, sockets, socketed, cap }, gen);
  const mods: CraftMod[] = [];
  const quality: CraftItem['quality'] | null = catalystQuality(p.properties) ?? (p.quality ? { value: p.quality } : null);
  const enchants = p.mods.flatMap((m) => {
    const rows = m.kind === 'enchant' ? (data.sources ?? []).filter((s) => s.id === 'corrupted' || s.id === 'sacrifice').flatMap((s) => s.rows.filter((r) => variantOf(r) === lineKey(m))) : [];
    const row = rows.find((r) => fits(r, m)) ?? rows.find((r) => sameRanges(r, m)) ?? rows[0];
    return row ? [toMod(m.baseLines && raisedBy(row, quality?.kind) ? { ...m, lines: m.baseLines } : m, row, [])] : [];
  });
  let missed = 0;
  for (const m of p.mods) {
    // Copied without the "{ Prefix Modifier }" lines: nothing tells which modifier it is. The skill of the base never has one.
    if (m.kind === 'explicit' && !m.lines.every((l) => lineText(l).startsWith('Grants Skill: '))) missed++;
    if (m.kind !== 'prefix' && m.kind !== 'suffix') continue;
    // A desecrated modifier the player has not revealed yet has no text, but takes a place.
    if (p.veiled && !m.lines.length) {
      const gen = m.kind === 'prefix' ? 1 : 2;
      if (mods.filter((x) => x.row.gen === gen).length < sideCap(gen)) mods.push(unrevealedMod(gen));
      else missed++;
      continue;
    }
    const row = rowOf.get(m);
    // Never more modifiers on a side than a rare item holds.
    if (!row || mods.some((x) => x.row.fam === row.fam) || mods.filter((x) => x.row.gen === row.gen).length >= sideCap(row.gen)) {
      missed++;
      continue;
    }
    mods.push(toMod(quality?.kind && raisedBy(row, quality.kind) ? before(m) : m, row, mods));
  }
  // What the simulator has no place for: anointments, and augments that could not be told from their effects.
  const unnamed = augments || solved ? 0 : p.mods.filter((m) => m.kind === 'rune').length;
  const left = p.mods.filter((m) => m.kind === 'enchant').length - enchants.length + unnamed;
  const implicitVals = implicitRolls(p, base, quality?.kind);
  const magicFits = mods.length <= 2 && ([1, 2] as const).every((g) => mods.filter((x) => x.row.gen === g).length <= 1);
  return {
    item: { slug: data.slug, base, ilvl, rarity: rarity === 'magic' && !magicFits ? 'rare' : rarity, mods, sockets, socketed, cap, corrupted: p.corrupted || undefined, ...(enchants.length ? { enchants } : {}), ...(implicitVals ? { implicitVals } : {}), sanctified: p.sanctified || undefined, ...(quality ? { quality } : {}) },
    missed,
    left,
    off: baseOff(p, base),
  };
}
