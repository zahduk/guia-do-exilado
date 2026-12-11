// Pure state/logic for net worth snapshots and profit-per-hour sessions.
// Everything is in divines; values are estimates the player typed (stash
// prices are listing/poe.ninja prices, not guaranteed sale prices).

export interface Snapshot {
  id: string;
  at: number; // epoch ms
  league: string;
  character: string;
  stashDiv: number;
  currencyDiv: number;
  note: string; // milestone: "bought the weapon", "switched build"...
}

export interface FarmSession {
  id: string;
  at: number;
  label: string; // strategy: Breach, Expedition, boss rush...
  minutes: number;
  startDiv: number;
  endDiv: number;
  // Big purchases during the session, so gearing up does not look like loss.
  purchasesDiv: number;
}

export interface ProfitState {
  snapshots: Snapshot[];
  sessions: FarmSession[];
}

export const EMPTY_PROFIT: ProfitState = { snapshots: [], sessions: [] };

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);
const str = (v: unknown, max: number) => String(v ?? '').slice(0, max);

export function parseProfitState(raw: string | null): ProfitState {
  if (!raw) return { snapshots: [], sessions: [] };
  try {
    const data = JSON.parse(raw) as Partial<ProfitState>;
    const snapshots = (Array.isArray(data.snapshots) ? data.snapshots : [])
      .filter((s): s is Snapshot => !!s && typeof s === 'object' && typeof s.id === 'string' && Number.isFinite(s.at))
      .map((s) => ({
        id: s.id,
        at: s.at,
        league: str(s.league, 60),
        character: str(s.character, 60),
        stashDiv: num(s.stashDiv),
        currencyDiv: num(s.currencyDiv),
        note: str(s.note, 120),
      }))
      .sort((a, b) => a.at - b.at);
    const sessions = (Array.isArray(data.sessions) ? data.sessions : [])
      .filter((s): s is FarmSession => !!s && typeof s === 'object' && typeof s.id === 'string' && Number.isFinite(s.at))
      .map((s) => ({
        id: s.id,
        at: s.at,
        label: str(s.label, 60),
        minutes: num(s.minutes),
        startDiv: num(s.startDiv),
        endDiv: num(s.endDiv),
        purchasesDiv: num(s.purchasesDiv),
      }))
      .sort((a, b) => b.at - a.at);
    return { snapshots, sessions };
  } catch {
    return { snapshots: [], sessions: [] };
  }
}

export function snapshotTotal(s: Snapshot): number {
  return s.stashDiv + s.currencyDiv;
}

/** Change vs the previous snapshot of the same league; null for the first. */
export function snapshotDelta(snapshots: Snapshot[], index: number): number | null {
  const cur = snapshots[index];
  if (!cur) return null;
  for (let i = index - 1; i >= 0; i--) {
    if (snapshots[i].league === cur.league) return snapshotTotal(cur) - snapshotTotal(snapshots[i]);
  }
  return null;
}

/** What the farm generated, before spending it on gear. */
export function grossProfit(s: FarmSession): number {
  return s.endDiv - s.startDiv + s.purchasesDiv;
}

/** What actually stayed in the stash. */
export function netProfit(s: FarmSession): number {
  return s.endDiv - s.startDiv;
}

export function perHour(profit: number, minutes: number): number | null {
  return minutes > 0 ? profit / (minutes / 60) : null;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export interface StrategySummary {
  label: string;
  sessions: number;
  hours: number;
  medianGrossPerHour: number | null;
  meanGrossPerHour: number | null;
}

/** Per-strategy comparison by median, so one rare drop does not distort it. */
export function strategySummaries(sessions: FarmSession[]): StrategySummary[] {
  const byLabel = new Map<string, FarmSession[]>();
  for (const s of sessions) {
    const key = s.label.trim();
    if (!key) continue;
    byLabel.set(key, [...(byLabel.get(key) ?? []), s]);
  }
  return [...byLabel.entries()]
    .map(([label, list]) => {
      const rates = list.map((s) => perHour(grossProfit(s), s.minutes)).filter((v): v is number => v !== null);
      return {
        label,
        sessions: list.length,
        hours: list.reduce((sum, s) => sum + s.minutes, 0) / 60,
        medianGrossPerHour: median(rates),
        meanGrossPerHour: rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null,
      };
    })
    .sort((a, b) => (b.medianGrossPerHour ?? -Infinity) - (a.medianGrossPerHour ?? -Infinity));
}
