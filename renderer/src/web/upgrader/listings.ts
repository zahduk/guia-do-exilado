import type { PobTraderResultItem, PobTraderSearchResult } from '../background/bridge';
import type { FetchedItem } from '../price-check/trade/price.models';
import type { SortMode } from './pob-upgrade.store';

export const SORT_MODES: readonly SortMode[] = ['statValue', 'statValuePrice', 'price', 'dps', 'ehp', 'weight'];

// PoB2's "value for money": a small penalty per order of magnitude of the price in Divine.
const forTheMoney = (x: PobTraderResultItem): number =>
  x.price_div && x.price_div > 0 ? x.stat_value - 0.1 * Math.log10(Math.max(x.price_div, 1e-4)) : x.stat_value - 10;

type Order = (a: PobTraderResultItem, b: PobTraderResultItem) => number;
// Divine value first; then, currency by currency, the ones poe.ninja has no price for.
const cheapest: Order = (a, b) => {
  if (a.price_div != null && b.price_div != null) return a.price_div - b.price_div;
  if (a.price_div != null || b.price_div != null) return a.price_div != null ? -1 : 1;
  return (a.price_currency ?? '').localeCompare(b.price_currency ?? '') || (a.price_amount ?? Infinity) - (b.price_amount ?? Infinity) || 0;
};
// PoB2 stops counting a stat at twice what it was: past that, the bigger gain comes first instead of any of them.
// Copies of a unique often are all the same for the build: then the cheapest.
const best: Order = (a, b) => b.stat_value - a.stat_value || b.dps_pct + b.ehp_pct - (a.dps_pct + a.ehp_pct) || cheapest(a, b);
const ORDER: Record<Exclude<SortMode, 'weight'>, Order> = {
  statValue: best,
  statValuePrice: (a, b) => forTheMoney(b) - forTheMoney(a),
  price: (a, b) => cheapest(a, b) || best(a, b),
  dps: (a, b) => b.dps_pct - a.dps_pct || best(a, b),
  ehp: (a, b) => b.ehp_pct - a.ehp_pct || best(a, b),
};

export const cannotWear = (x: PobTraderResultItem): boolean => !!x.wear_warnings?.length;
export const isBetter = (x: PobTraderResultItem): boolean => x.score_percent > 0 && !cannotWear(x);

// 'weight' = the site's own order; in the others, what the character cannot wear goes last.
export function sortListings(items: readonly PobTraderResultItem[], mode: SortMode): PobTraderResultItem[] {
  if (mode === 'weight') return [...items];
  return [...items].sort((a, b) => Number(cannotWear(a)) - Number(cannotWear(b)) || ORDER[mode](a, b));
}

// The site has another price for this listing now; its value in Divine comes from the others in the same currency.
export function repriced(items: readonly PobTraderResultItem[], id: string, { listing }: FetchedItem): PobTraderResultItem[] {
  const { amount, currency } = listing.price!;
  const like = items.find((x) => x.price_currency === currency && x.price_div && x.price_amount);
  const price_div = currency === 'divine' ? amount : like ? (like.price_div! / like.price_amount!) * amount : null;
  return items.map((x) => (x.id === id ? { ...x, price_amount: amount, price_currency: currency, price_div, whisper: listing.whisper ?? '', hideout_token: listing.hideout_token } : x));
}

// More copies of a unique of the ranking: the new ones replace the same listings already on screen.
export function joinCopies(shown: PobTraderSearchResult, more: PobTraderSearchResult): PobTraderSearchResult {
  const fresh = new Set(more.items.map((x) => x.id));
  const kept = shown.items.filter((x) => !fresh.has(x.id));
  const items = [...kept, ...more.items];
  const uniquesFound = { ...shown.uniquesFound, ...more.uniquesFound };
  const total = Object.values(uniquesFound).reduce((sum, f) => sum + f.total, 0);
  return {
    ...shown,
    items,
    uniquesFound,
    total,
    evaluatedCount: items.length,
    partial: shown.partial || more.partial,
    sessionExpired: more.sessionExpired,
    authenticated: more.authenticated,
  };
}
