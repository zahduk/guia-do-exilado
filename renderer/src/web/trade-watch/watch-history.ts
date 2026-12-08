// poe.ninja daily prices (in divine) read against the watch's max price.

export interface HistoryPoint {
  daysAgo: number;
  value: number;
}

export type BandKey = 'far-below' | 'below' | 'near' | 'above' | 'far-above';

export interface Band {
  key: BandKey;
  // Days in the window with the price in this band; the most recent of them.
  days: number;
  lastDaysAgo: number | null;
}

// Upper edge of each band as a fraction of the max price; the last band has no edge.
const EDGES: [BandKey, number][] = [
  ['far-below', 0.7],
  ['below', 0.9],
  ['near', 1.1],
  ['above', 1.3],
  ['far-above', Infinity],
];

// `rates`: how much of each currency one divine is. null when the rate is unknown.
export function convert(
  divine: number,
  rates: Record<string, number>,
  currency: string,
): number | null {
  const r = rates[currency];
  return Number.isFinite(r) && r > 0 ? divine * r : null;
}

const inWindow = (points: HistoryPoint[], days: number): HistoryPoint[] =>
  points.filter((p) => p.daysAgo < days);

// `points` and `max` in the same currency.
export function bands(points: HistoryPoint[], max: number, days: number): Band[] {
  const out = EDGES.map(([key]): Band => ({ key, days: 0, lastDaysAgo: null }));
  for (const p of inWindow(points, days)) {
    const i = EDGES.findIndex(([, edge]) => p.value <= max * edge);
    const b = out[i];
    b.days++;
    b.lastDaysAgo = b.lastDaysAgo == null ? p.daysAgo : Math.min(b.lastDaysAgo, p.daysAgo);
  }
  return out;
}

export function lowest(points: HistoryPoint[], days: number): HistoryPoint | null {
  return inWindow(points, days).reduce<HistoryPoint | null>(
    (a, p) => (!a || p.value < a.value ? { value: p.value, daysAgo: p.daysAgo } : a),
    null,
  );
}

// 1234 → "1234", 12.34 → "12.3", 1.234 → "1.23".
export function fmt(n: number): string {
  return n >= 100
    ? String(Math.round(n))
    : n >= 10
      ? n.toFixed(1).replace(/\.0$/, '')
      : n.toFixed(2).replace(/\.?0+$/, '');
}

// SVG polyline points for the window, oldest on the left; `limit` is the max price line's y.
export function chart(
  points: HistoryPoint[],
  days: number,
  max: number | null,
  W: number,
  H: number,
): { line: string; limit: number | null; top: number; bottom: number } | null {
  const pts = inWindow(points, days).sort((a, b) => b.daysAgo - a.daysAgo);
  if (pts.length < 2) return null;
  const vals = pts.map((p) => p.value).concat(max != null ? [max] : []);
  const top = Math.max(...vals);
  const bottom = Math.min(...vals);
  const span = top - bottom || 1;
  const x = (d: number): number => ((days - 1 - d) / Math.max(1, days - 1)) * W;
  const y = (v: number): number => H - ((v - bottom) / span) * H;
  return {
    line: pts.map((p) => `${x(p.daysAgo).toFixed(1)},${y(p.value).toFixed(1)}`).join(' '),
    limit: max != null ? y(max) : null,
    top,
    bottom,
  };
}

// The most recent day the price was at or under `max`; null when it never was.
export function lastAtOrUnder(points: HistoryPoint[], max: number): number | null {
  return points.reduce<number | null>((a, p) => (p.value <= max && (a == null || p.daysAgo < a) ? p.daysAgo : a), null);
}
