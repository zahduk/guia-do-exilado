// Cost-benefit math for Upgrader results. Pure functions over the evaluated
// listings, so the ranking can be tested without PoB2 or the trade site.

export interface UpgradeValueItem {
  // Weighted gain for the build, in percent (the same number the card shows).
  score_percent: number;
  dps_pct: number;
  ehp_pct: number;
  // Listing price converted to Divine Orbs; null when the currency has no rate.
  price_div: number | null;
  // When the listing was indexed on the trade site (ISO date), '' if unknown.
  indexed: string;
  warnings?: { code: string; severity: string }[];
}

function perDivine(gainPct: number, priceDiv: number | null): number | null {
  if (priceDiv === null || !Number.isFinite(priceDiv) || priceDiv <= 0 || !Number.isFinite(gainPct)) return null;
  return gainPct / priceDiv;
}

/** Weighted build gain per Divine Orb spent, in percent per divine. */
export function gainPerDivine(item: UpgradeValueItem): number | null {
  return perDivine(item.score_percent, item.price_div);
}

export function dpsPerDivine(item: UpgradeValueItem): number | null {
  return perDivine(item.dps_pct, item.price_div);
}

export function ehpPerDivine(item: UpgradeValueItem): number | null {
  return perDivine(item.ehp_pct, item.price_div);
}

/**
 * Best gain per divine first. Listings without a convertible price cannot be
 * ranked by value, so they go last, ordered by raw gain.
 */
export function sortByValuePerDivine<T extends UpgradeValueItem>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    const va = gainPerDivine(a);
    const vb = gainPerDivine(b);
    if (va !== null && vb !== null) return vb - va || b.score_percent - a.score_percent;
    if (va !== null) return -1;
    if (vb !== null) return 1;
    return b.score_percent - a.score_percent;
  });
}

/** Days since the listing was indexed; null when the date is missing/invalid. */
export function listingAgeDays(indexed: string, now: number = Date.now()): number | null {
  if (!indexed) return null;
  const at = Date.parse(indexed);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, (now - at) / 86_400_000);
}

/** True when swapping to this item breaks something the build relies on. */
export function breaksBuild(item: UpgradeValueItem): boolean {
  return (item.warnings ?? []).some((w) => w.severity === 'critical');
}

/** Median listing price in divines, ignoring unpriced listings. */
export function medianPriceDiv(items: readonly UpgradeValueItem[]): number | null {
  const prices = items
    .map((i) => i.price_div)
    .filter((p): p is number => p !== null && Number.isFinite(p) && p > 0)
    .sort((a, b) => a - b);
  if (!prices.length) return null;
  const mid = Math.floor(prices.length / 2);
  return prices.length % 2 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2;
}
