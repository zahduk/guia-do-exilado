// Types and pure helpers for the hourly Currency Exchange history (status repo file) and the league start list.
export const DIVINE_ID = 'Metadata/Items/Currency/CurrencyModValues';
export const EXALTED_ID = 'Metadata/Items/Currency/CurrencyAddModToRare';

export type Verdict = 'strong' | 'watch' | 'steady' | 'falling' | 'risky';

export interface EcoItem {
  id: string;
  n: string;
  c: string;
  img: string;
  // Price in Exalted now, changes as fractions (0.1 = +10%), units traded per hour and their value in Exalted.
  p: number;
  c24: number | null;
  c7: number | null;
  c30: number | null;
  vh: number;
  vx: number;
  // 60 blocks of 12 h (30 days): price and units per hour.
  s: (number | null)[];
  sv: number[];
  score: number;
  verdict: Verdict;
  conf: number;
  up: number;
  refs: number;
}

export interface EcoPair {
  item: string;
  cur: string;
  buy: number;
  sell: number;
  m: number;
  vh: number;
  vx: number;
  hits: number;
  seen: number;
  conf: number;
}

export interface EcoLoop {
  steps: string[];
  amounts: number[];
  gain: number;
  conf: number;
}

export interface EcoSummary {
  v: number;
  league: string;
  hour: number;
  updated: string;
  div: number | null;
  chaos: number | null;
  items: EcoItem[];
  pairs: EcoPair[];
  loops: EcoLoop[];
}

export interface LeagueStartPer {
  d1: number;
  d7: number;
  chg: number;
  vx: number;
}

export interface LeagueStartItem {
  id: string;
  name: string;
  cat: string;
  img: string;
  per: (LeagueStartPer | null)[];
  avg: number;
  up: number;
  of: number;
  vol: 'low' | 'mid' | 'high';
}

export interface LeagueStartData {
  generated: string;
  days: number;
  // Divine price in Exalted on day 1 and day 7 of each league.
  leagues: { name: string; start: number; div1: number | null; div7: number | null }[];
  items: LeagueStartItem[];
}

export interface LeagueStartOpts {
  mode: 'avg' | 'last';
  dir: 'buy' | 'sell';
  minVol: 'low' | 'mid' | 'high';
}

export interface LeagueStartRow {
  item: LeagueStartItem;
  // Prices in Exalted at each day's Divine rate (averaged over the leagues picked); change measured in Divine.
  d1: number;
  d7: number;
  div1: number | null;
  div7: number | null;
  chg: number;
}

const VOL_RANK = { low: 0, mid: 1, high: 2 } as const;

// "Buy early" = what rose the most; "sell early" = what fell the most.
export function rankLeagueStart(data: Pick<LeagueStartData, 'items' | 'leagues'>, o: LeagueStartOpts): LeagueStartRow[] {
  const rows: LeagueStartRow[] = [];
  const lastIdx = data.leagues.length - 1;
  for (const item of data.items) {
    if (VOL_RANK[item.vol] < VOL_RANK[o.minVol]) continue;
    const idx = item.per.map((x, i) => (x && (o.mode === 'avg' || i === lastIdx) ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) continue;
    const mean = (f: (i: number) => number | null) => {
      const v = idx.map(f).filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    };
    // Geometric mean: one wild league does not decide the order, and the change matches the prices shown.
    const geo = (f: (i: number) => number | null) => {
      const v = idx.map(f).filter((x): x is number => typeof x === 'number' && x > 0);
      return v.length ? Math.exp(v.reduce((a, b) => a + Math.log(b), 0) / v.length) : null;
    };
    const div1 = mean((i) => data.leagues[i]?.div1 ?? null);
    const div7 = mean((i) => data.leagues[i]?.div7 ?? null);
    // Each league's price in Divine, shown back in Exalted at the average rate of that day.
    const inDiv = (i: number, k: 'd1' | 'd7') => {
      const rate = k === 'd1' ? data.leagues[i]?.div1 : data.leagues[i]?.div7;
      return rate ? item.per[i]![k] / rate : null;
    };
    const g1 = div1 ? geo((i) => inDiv(i, 'd1')) : geo((i) => item.per[i]!.d1);
    const g7 = div7 ? geo((i) => inDiv(i, 'd7')) : geo((i) => item.per[i]!.d7);
    const d1 = (g1 ?? 0) * (div1 ?? 1);
    const d7 = (g7 ?? 0) * (div7 ?? 1);
    const fallback = Math.exp(idx.reduce((a, i) => a + Math.log(1 + Math.max(item.per[i]!.chg, -0.99)), 0) / idx.length) - 1;
    const chg = g1 && g7 ? g7 / g1 - 1 : fallback;
    rows.push({ item, d1, d7, div1, div7, chg });
  }
  return rows.sort((a, b) => (o.dir === 'buy' ? b.chg - a.chg : a.chg - b.chg));
}

// Prices worth a Divine or more read better in Divine; the Divine itself stays in Exalted.
export function priceIn(pEx: number, divEx: number | null, id = ''): { value: number; unit: 'ex' | 'div' } {
  if (!divEx || id === DIVINE_ID || pEx < divEx) return { value: pEx, unit: 'ex' };
  return { value: pEx / divEx, unit: 'div' };
}

// Lower case without accents, so "mjolner" finds Mjölner and "essencia" finds Essência.
export const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim();

// alias = the name in the game language, so the search finds what the table shows.
export function filterItems<T extends { n: string; c: string }>(items: T[], f: { cat: string; text: string }, alias: (name: string) => string = (n) => n): T[] {
  const q = fold(f.text);
  return items.filter((i) => (!f.cat || i.c === f.cat) && (!q || fold(i.n).includes(q) || fold(alias(i.n)).includes(q)));
}

// Items without a value always go last, whatever the direction.
export function sortRows<T, K extends keyof T>(rows: T[], key: K, desc: boolean): T[] {
  const val = (r: T) => {
    const v = r[key];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  return [...rows].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    if (x === null || y === null) return (x === null ? 1 : 0) - (y === null ? 1 : 0);
    return desc ? y - x : x - y;
  });
}

export function pctText(v: number | null | undefined, locale: string): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  // Math.round(-0.03) is -0, which would print as "-0%".
  const n = Math.round(v * 1000) / 10 || 0;
  const digits = Math.abs(n) >= 10 ? 0 : 1;
  const shown = Number(n.toFixed(digits)) || 0;
  return (shown > 0 ? '+' : '') + shown.toLocaleString(locale, { maximumFractionDigits: digits }) + '%';
}

// The file holds the hour that just closed; old data shows its date so it never passes for today's.
export function dataTimeText(hour: number, now: Date, locale: string): string {
  if (!hour) return '';
  const at = new Date((hour + 3600) * 1000);
  const time = at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return at.toDateString() === now.toDateString() ? time : `${at.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })} ${time}`;
}

// The Action publishes every hour; more than 3 h behind means it stopped or the download is old.
const STALE_HOURS = 3;
export const isStale = (hour: number, now: Date): boolean => !!hour && now.getTime() - (hour + 3600) * 1000 > STALE_HOURS * 3600 * 1000;

const MIN_MS = 60 * 1000;
const HOUR_MIN = 60;
// Up to 2 h it reads better in minutes: the hourly numbers are often 60 to 75 min old.
const MAX_MIN = 120;
const DAY_H = 48;

// Dictionary key and number of "updated X ago".
export function agoKey(at: number, now: number): { key: string; n: number } {
  const min = Math.max(0, Math.floor((now - at) / MIN_MS));
  if (min < 1) return { key: 'eco2.upd.now', n: 0 };
  if (min < MAX_MIN) return { key: 'eco2.upd.min', n: min };
  const hours = Math.floor(min / HOUR_MIN);
  return hours < DAY_H ? { key: 'eco2.upd.hour', n: hours } : { key: 'eco2.upd.day', n: Math.floor(hours / 24) };
}

// SVG path of a price series; a day without data leaves a gap instead of a flat line.
export function gapPath(series: (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  const out: string[] = [];
  let pen = false;
  series.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) {
      pen = false;
      return;
    }
    out.push(`${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`);
    pen = true;
  });
  return out.join(' ');
}
