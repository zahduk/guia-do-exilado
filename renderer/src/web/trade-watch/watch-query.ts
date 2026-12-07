import type { TradeWatchPreview, TradeWatchQuery } from '../background/bridge';

// One stat filter of a decoded trade query; `gi`/`fi` locate it in query.stats for the edit.
export interface QueryStat {
  gi: number;
  fi: number;
  id: string;
  text: string;
  kind: string;
  min: number | null;
  max: number | null;
  on: boolean;
}

export interface QueryPrice {
  max: number | null;
  option: string;
}

const TIP_KINDS = new Set([
  'implicit',
  'enchant',
  'rune',
  'fractured',
  'desecrated',
  'crafted',
  'explicit',
]);

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const kindOf = (id: string): string => {
  const prefix = id.split('.')[0];
  return TIP_KINDS.has(prefix) ? prefix : 'prop';
};

export function queryStats(q: TradeWatchQuery, textOf: (id: string) => string | undefined): QueryStat[] {
  return (q.stats ?? []).flatMap((g, gi) =>
    (g.filters ?? []).map((f, fi) => ({
      gi,
      fi,
      id: f.id,
      // The site's wording with "#" where the number goes.
      text: textOf(f.id) ?? f.id,
      kind: kindOf(f.id),
      min: num(f.value?.min),
      max: num(f.value?.max),
      on: !g.disabled && !f.disabled,
    })),
  );
}

// A filter the player adds in the editor; gi/fi -1 = not in the query yet.
export function newStat(id: string, textOf: (id: string) => string | undefined): QueryStat {
  return { gi: -1, fi: -1, id, text: textOf(id) ?? id, kind: kindOf(id), min: null, max: null, on: true };
}

export function queryPrice(q: TradeWatchQuery): QueryPrice {
  const p = q.filters?.['trade_filters']?.filters?.['price'] as { max?: unknown; option?: unknown } | undefined;
  return { max: num(p?.max), option: typeof p?.option === 'string' ? p.option : '' };
}

// "accessory.ring" → "Ring"; the item name and base when the search names them.
export function queryTitle(q: TradeWatchQuery): string[] {
  const named = [q.name, q.type]
    .map((x) => (typeof x === 'string' ? x : (x as { option?: string } | undefined)?.option))
    .filter((x): x is string => !!x);
  if (named.length) return named;
  const cat = q.filters?.['type_filters']?.filters?.['category'] as { option?: string } | undefined;
  const last = cat?.option?.split('.').at(-1);
  return last ? [last.charAt(0).toUpperCase() + last.slice(1)] : [];
}

// `emptyLine` stands in for the mods when no filter is on, so the tooltip is never an empty box.
export function queryPreview(q: TradeWatchQuery, stats: QueryStat[], priceLine: string, emptyLine: string): TradeWatchPreview {
  const range = (s: QueryStat): string | undefined =>
    s.min != null && s.max != null ? `${s.min}–${s.max}` : s.min != null ? `≥ ${s.min}` : s.max != null ? `≤ ${s.max}` : undefined;
  const lines = stats
    .filter((s) => s.on)
    .map((s) => ({ kind: s.kind, text: s.text.replace('#', String(s.min ?? s.max ?? '#')), ...(range(s) ? { tier: range(s) } : {}) }));
  const sections = [lines.length ? lines : [{ kind: 'prop', text: emptyLine }]];
  if (priceLine) sections.push([{ kind: 'prop', text: priceLine }]);
  return { icon: '', title: queryTitle(q), rarity: q.name ? 'unique' : 'normal', sections };
}

// A copy of the query with the edited filters and price; everything else stays as the site made it.
// A filter missing from `stats` was removed; one with gi -1 goes into the first "and" group.
export function applyEdit(q: TradeWatchQuery, stats: QueryStat[], price: QueryPrice): TradeWatchQuery {
  const out = structuredClone(q);
  const value = (s: QueryStat, old: Record<string, unknown> = {}): Record<string, unknown> => {
    const v = { ...old };
    if (s.min == null) delete v['min'];
    else v['min'] = s.min;
    if (s.max == null) delete v['max'];
    else v['max'] = s.max;
    return v;
  };
  const groups = out.stats ?? [];
  groups.forEach((g, gi) => {
    g.filters = (g.filters ?? []).flatMap((f, fi) => {
      const s = stats.find((x) => x.gi === gi && x.fi === fi);
      if (!s) return [];
      if (s.on && g.disabled) g.disabled = false;
      return [{ ...f, value: value(s, f.value), disabled: !s.on }];
    });
  });
  const added = stats.filter((s) => s.gi < 0);
  if (added.length) {
    let and = groups.find((g) => g.type === 'and');
    if (!and) groups.unshift((and = { type: 'and', filters: [] }));
    if (and.disabled) and.disabled = false;
    and.filters = [...(and.filters ?? []), ...added.map((s) => ({ id: s.id, value: value(s), disabled: !s.on }))];
  }
  out.stats = groups;
  const filters = (out.filters ??= {});
  const trade = (filters['trade_filters'] ??= { filters: {} });
  const tf = (trade.filters ??= {});
  if (price.max == null) delete tf['price'];
  else tf['price'] = { ...((tf['price'] as object) ?? {}), option: price.option || 'exalted', max: price.max };
  return out;
}
