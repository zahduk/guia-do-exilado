import type { ParsedItem } from '../../../parser/item-parser';
import { augCategoryOf } from '../filters/item-classes';
import type { Augment } from '../trade/price-data.service';
import { effectLine, runeLines } from './rune-lines';

export interface SocketedAugment {
  name: string;
  count: number;
}

// Two equal runes show summed ("+18", not "+9" twice), so a line value may be an integer multiple of the rune value.
export function socketedAugments(item: ParsedItem, augments: Augment[]): SocketedAugment[] {
  const cats = augCategoryOf(item.itemClass);
  if (!cats) return [];
  const fits = (e: Augment['effects'][number]) => e.cats.some((c) => cats.includes(c));
  const pool = augments.filter((a) => (a.kind === 'rune' || a.kind === 'soulcore') && a.effects.some(fits));
  const found = new Map<string, { lines: number; effects: number }>();
  for (const { key, values } of runeLines(item, pool.flatMap((a) => a.effects.filter(fits).map(effectLine)))) {
    let best: { aug: Augment; k: number; effects: number } | null = null;
    for (const a of pool) {
      const effs = a.effects.filter(fits).map(effectLine);
      for (const { key: k0, values: ev } of effs) {
        if (k0 !== key || ev.length !== values.length) continue;
        const k = ev.length ? Math.round(values[0] / (ev[0] || 1)) : 1;
        if (k < 1 || k > 6 || ev.some((v, i) => Math.abs(v * k - values[i]) > 0.01)) continue;
        if (!best || k < best.k) best = { aug: a, k, effects: effs.length };
      }
    }
    if (!best) continue;
    const cur = found.get(best.aug.name) ?? { lines: 0, effects: best.effects };
    cur.lines += best.k;
    found.set(best.aug.name, cur);
  }
  // A core with several effects produces several lines: the number of runes is lines ÷ effects.
  return [...found.entries()].map(([name, v]) => ({ name, count: Math.max(1, Math.round(v.lines / v.effects)) }));
}
