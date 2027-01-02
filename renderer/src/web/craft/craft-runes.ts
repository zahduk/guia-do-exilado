// What is in the sockets of an item copied from the game: the text has the effects, not the names, and sums equal runes into one line. Pure.
import type { CraftClassData, CraftSocket } from './craft-types';

const NUMBER = /\d+(?:\.\d+)?/g;
// Several effects come in one text ("+30 to Armour, +30 to Evasion Rating"), where the game writes one line for each.
export const linesOf = (text: string): string[] => text.split(/\n|, (?!\w+,? and )(?=[-+\d\p{Lu}])/u);
// PoE2DB ends some augments with the name of a hidden stat: "+1 Suffix Modifier allowed, local maximum mods allowed + [1]".
const HIDDEN_STAT = /, (?:local|display) [^,]*\[\d+\]$/;

export function withoutHiddenStats(data: CraftClassData): CraftClassData {
  for (const s of data.sockets ?? []) {
    s.en = s.en.replace(HIDDEN_STAT, '');
    s.pt = s.pt.replace(HIDDEN_STAT, '');
  }
  return data;
}

const EFFECT = /(\d+)% increased effect of Socketed (?:Augment )?(?:Items|Augments|Runes)/i;

// "60% increased effect of Socketed Augment Items" on the item makes every augment that much stronger.
export const augmentFactor = (lines: readonly string[]): number => 1 + lines.reduce((n, l) => n + Number(EFFECT.exec(l)?.[1] ?? 0), 0) / 100;

// The game drops the fraction.
export const boosted = (line: string, factor: number): string => (factor === 1 ? line : line.replace(NUMBER, (n) => {
  const places = n.includes('.') ? 100 : 1;
  return String(Math.trunc(Number(n) * factor * places + 1e-6) / places);
}));

export interface RuneLine {
  name: string;
  count: number;
  text: string;
}

const numbersIn = (text: string): string[] => text.match(NUMBER) ?? [];
// "Adds 4 to 6" adds up; "+1 per 10 Ward" and "Convert 100%" do not.
const addsUp = (line: string): boolean => !/^Convert /.test(line) && (numbersIn(line).length < 2 || /^\D*\d+ to \d+\D*$/.test(line));

// What the augments give, for the card: equal ones are one line with the sum, as on the item in the game.
export function runeLines(socketed: readonly CraftSocket[], factor: number, lang: 'en' | 'pt'): RuneLine[] {
  return [...new Set(socketed)].flatMap((s) => {
    const count = socketed.filter((x) => x === s).length;
    const text = boosted((lang === 'pt' && s.pt) || s.en, factor);
    const line = { name: s.name.en, count: 1, text };
    if (count === 1) return [line];
    if (!linesOf(s.en).every(addsUp) || numbersIn(text).length !== numbersIn(s.en).length) return Array.from({ length: count }, () => line);
    return [{ ...line, count, text: text.replace(NUMBER, (n) => String(Math.round(Number(n) * count * 100) / 100)) }];
  });
}

type Sums = Map<string, number[]>;

// The game writes "an additional Arrow" where the data has "1 additional Arrows".
const worded = (line: string): string => line.replace(/\ban additional\b/gi, '1 additional').replace(/(additional [A-Za-z]+?)s?\b/gi, '$1');

function sumLines(lines: readonly string[], into: Sums = new Map()): Sums {
  const out = new Map(into);
  for (const line of lines.map(worded)) {
    const key = line.replace(NUMBER, '#').toLowerCase();
    const values = (line.match(NUMBER) ?? []).map(Number);
    const had = out.get(key);
    out.set(key, had ? had.map((v, i) => Math.round((v + values[i]) * 100) / 100) : values);
  }
  return out;
}

const same = (a: Sums, b: Sums): boolean => a.size === b.size && [...a].every(([k, v]) => b.get(k)?.join() === v.join());

// The augments that add up to these lines; null when none does. Of several ways, the one with fewer different runes, then fewer sockets.
export function solveRunes(lines: readonly string[], options: readonly CraftSocket[], sockets: number, factor: number): CraftSocket[] | null {
  const want = sumLines(lines);
  const usable = options
    .map((s) => ({ s, lines: linesOf(s.en).map((l) => boosted(l, factor)) }))
    .filter((o) => [...sumLines(o.lines).keys()].every((k) => want.has(k)));
  let best: CraftSocket[] | null = null;
  let bestCost = Infinity;
  const search = (from: number, used: CraftSocket[], sums: Sums): void => {
    if (used.length && same(sums, want)) {
      const cost = new Set(used).size * 100 + used.length;
      if (cost < bestCost) [best, bestCost] = [used, cost];
      return;
    }
    if (used.length >= sockets) return;
    for (let i = from; i < usable.length; i++) {
      const { s } = usable[i];
      if (s.limit && used.some((u) => u.limit === s.limit)) continue;
      const next = sumLines(usable[i].lines, sums);
      // Past the printed value: more runes only add to it.
      if ([...next].some(([k, v]) => v.some((x, j) => x > want.get(k)![j]))) continue;
      search(i, [...used, s], next);
    }
  };
  search(0, [], new Map());
  return best;
}
