import type { ParsedItem } from '../../../parser/item-parser';
import { augmentFactor } from '../../craft/craft-runes';
import { augCategoryOf } from '../filters/item-classes';
import { lineText } from '../filters/util';
import type { Augment } from '../trade/price-data.service';
import { socketedAugments } from './price-extraction';
import { effectLine, runeLines } from './rune-lines';

const MAX_RUNES = 6;
const TOLERANCE = 0.01;

const isTimes = (line: number[], rune: number[], k: number): boolean => line.length === rune.length && line.every((v, i) => Math.abs(v - rune[i] * k) <= TOLERANCE);

// Fewest runes (equal or not) that add up to the line; null = none do.
function fewest(line: number[], runes: number[][], from = 0, left = MAX_RUNES): number | null {
  if (line.every((v) => Math.abs(v) <= TOLERANCE)) return 0;
  if (!left) return null;
  let best: number | null = null;
  for (let i = from; i < runes.length; i++) {
    const rest = line.map((v, n) => v - runes[i][n]);
    if (rest.some((v) => v < -TOLERANCE)) continue;
    const more = fewest(rest, runes, i, left - 1);
    if (more !== null && (best === null || more + 1 < best)) best = more + 1;
  }
  return best;
}

// The game sums runes with the same effect in one line, and a rune with several effects fills several lines.
function socketedCount(item: ParsedItem, augments: Augment[]): number {
  const cats = augCategoryOf(item.itemClass);
  const pool = augments.map((a) => a.effects.filter((e) => e.cats.some((c) => cats?.includes(c))).map(effectLine));
  let lines = runeLines(item, pool.flat());
  let count = 0;
  for (const effects of pool.filter((e) => e.length > 1).sort((a, b) => b.length - a.length)) {
    for (let k = MAX_RUNES; k > 0; k--) {
      const used = effects.map((e) => lines.find((l) => l.key === e.key && isTimes(l.values, e.values, k)));
      if (used.some((l) => !l)) continue;
      lines = lines.filter((l) => !used.includes(l));
      count += k;
      break;
    }
  }
  const single = pool.flat();
  for (const line of lines) {
    // Negative effects add up the same way, turned around.
    const sign = line.values.some((v) => v < 0) ? -1 : 1;
    const turn = (values: number[]) => values.map((v) => v * sign);
    const runes = single.filter((e) => e.key === line.key && e.values.length === line.values.length).map((e) => turn(e.values)).filter((l) => l.some((v) => v > 0));
    // An unknown line, or one without a number, is one rune.
    count += (line.values.length ? fewest(turn(line.values), runes) : null) ?? 1;
  }
  return count;
}

// What is in each socket of a copied item, for the picture: the game only writes the effects. The ones nobody knows stay without a name.
export function socketNames(item: ParsedItem, augments: Augment[]): string[] {
  const total = (item.sockets?.match(/S/g) ?? []).length;
  // "increased effect of Socketed Augment Items" is already in the numbers of the item.
  const factor = augmentFactor(item.mods.filter((m) => m.kind !== 'rune').flatMap((m) => m.lines.map(lineText)));
  const pool = factor === 1 ? augments : augments.map((a) => ({ ...a, effects: a.effects.map((e) => ({ ...e, values: e.values.map((v) => Math.trunc(v * factor + 1e-6)) })) }));
  const known = socketedAugments(item, pool).flatMap(({ name, count }) => Array.from({ length: count }, () => name));
  return Array.from({ length: total }, (_, i) => known[i] ?? '');
}

export function emptySockets(item: ParsedItem, augments: Augment[]): number {
  // Only "S" takes runes ("J" holds jewels).
  const total = (item.sockets?.match(/S/g) ?? []).length;
  if (!item.mods.some((m) => m.kind === 'rune')) return total;
  return Math.max(0, total - socketedCount(item, augments));
}
