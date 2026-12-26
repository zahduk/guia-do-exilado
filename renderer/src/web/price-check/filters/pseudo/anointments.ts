import type { StatFilter } from '../interfaces';
import type { StatName } from '../../../../parser/item-lang';
import type { ParsedItem } from '../../../../parser/item-parser';

// Isolation, Ferocity and Contempt (their order in data/anoints.json): the only oils that make an anoint worth paying for.
const HIGH_VALUE_OILS = new Set([9, 11, 12]);

// Like EE2: on an amulet or ring that can still be changed, a cheap anoint is off and hidden (the buyer can redo it); a costly one counts.
export function applyAnointRules(item: ParsedItem, stats: StatFilter[], oilsOf: (text: string) => number[] | undefined): StatFilter[] {
  if (!/^(Amulets|Rings)$/.test(item.itemClass)) return stats;
  if (item.corrupted || item.mirrored || item.sanctified) return stats;
  return stats.map((s) => {
    if (s.tag !== 'enchant' || s.origin === 'corrupted') return s;
    const oils = oilsOf(s.text);
    if (!oils) return s;
    return isCostly(oils) ? { ...s, enabled: true } : { ...s, enabled: false, hidden: true };
  });
}

const isCostly = (oils: number[] | undefined): boolean => !!oils?.some((i) => HIGH_VALUE_OILS.has(i));

// A passive with the name of another one (most of them only in Portuguese) is searched together with it, and counts when either is costly.
export function addNamesakes(stats: StatFilter[], namesakes: (tradeId: string) => StatName[], oilsOf: (text: string) => number[] | undefined): StatFilter[] {
  return stats.map((s) => {
    const others = s.kind === 'stat' ? namesakes(s.tradeId) : [];
    if (!others.length) return s;
    const both = { ...s, twins: [...(s.twins ?? []), ...others.map((o) => o.id)] };
    return s.tag === 'enchant' && s.hidden && others.some((o) => isCostly(oilsOf(o.text))) ? { ...both, enabled: true, hidden: undefined } : both;
  });
}
