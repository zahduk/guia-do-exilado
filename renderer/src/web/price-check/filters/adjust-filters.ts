import type { PricePlan, StatFilter } from './interfaces';
import { DECIMAL_PROPS } from './item-classes';
import { propRange, totalRange, uniqueRange, withRange } from './util';

// Counts (uses remaining, empty affixes, charm slots, repeated legacies) are always searched at the exact value.
const isCount = (s: StatFilter): boolean => !!s.variant || s.tradeId.startsWith('pseudo.pseudo_number_of_') || /charm slot/i.test(s.key);
// The number of a timeless jewel only picks its tree: a higher one is not better, so only the name in the line is searched.
const isSeed = (s: StatFilter): boolean => /passives in radius are conquered by/i.test(s.key);

// 0 = exact match, 10 = broad (-10%).
export function applyRange(plan: PricePlan, percent: number): PricePlan {
  if (plan.fixedRange) return plan;
  const pct = Math.min(percent, plan.maxRange ?? percent);
  const unique = plan.rarity === 'Unique';
  const stats = plan.stats.map((s) => {
    if (s.added || s.value === null || s.option !== undefined || s.edited || isCount(s)) return s;
    if (isSeed(s)) return { ...s, min: null, max: null };
    const b = s.lo !== undefined && s.hi !== undefined ? { lo: s.lo, hi: s.hi } : null;
    if (s.kind === 'prop' && !b && s.propKey && DECIMAL_PROPS.has(s.propKey))
      return { ...s, ...propRange(s.propKey, s.value, pct) };
    if (s.kind === 'prop') return { ...s, ...totalRange(s.propKey ?? '', s.value, pct, b, unique) };
    const r = unique && s.kind === 'stat' && b && b.hi > b.lo ? uniqueRange(s.value, pct, b, s.lowerBetter) : withRange(s.value, pct, b, s.lowerBetter);
    return { ...s, min: r.min, max: r.max };
  });
  return { ...plan, stats };
}

// The same item with another catalyst: what the player ticked, typed and chose stays; its quality is the catalyst's.
export function keepChoices(prev: PricePlan, next: PricePlan): PricePlan {
  const id = (s: StatFilter): string => s.tradeId + '|' + s.key;
  const old = new Map(prev.stats.map((s) => [id(s), s]));
  const stats = next.stats.map((s) => {
    const was = old.get(id(s));
    if (!was) return s;
    return { ...s, enabled: was.enabled, anyOrigin: was.anyOrigin, ...(was.edited ? { min: was.min, max: was.max, edited: true } : {}) };
  });
  const quality = { ...next.filters.quality, enabled: prev.filters.quality.enabled };
  return { ...next, stats, filters: { ...prev.filters, quality } };
}
