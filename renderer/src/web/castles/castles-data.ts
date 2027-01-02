import type { Castle, CastleFaction, CastlesState } from '../../../../ipc/types';

export interface FactionInfo {
  id: CastleFaction;
  // Land and borders on the map, and the dark disc behind a castle.
  paint: string;
  ink: string;
  // Line of the report's chart: the three stay apart for colour-blind players.
  chart: string;
  // Emblem of the card over the game.
  medal: string;
  // Crop of art/castles/factions.webp (1035x582) that shows this faction's portrait.
  crop: string;
}

export const FACTIONS: readonly FactionInfo[] = [
  { id: 'Ezomyte', paint: '#5c9fd9', ink: '#24507c', chart: '#5c9fd9', medal: '#5fb0ec', crop: 'inset(136px 253px 174px 603px)' },
  { id: 'Maraketh', paint: '#d9a03e', ink: '#85560f', chart: '#d9822e', medal: '#e3a83c', crop: 'inset(136px 51px 174px 805px)' },
  { id: 'Karui', paint: '#4fb574', ink: '#1d6338', chart: '#35a86b', medal: '#5cc27a', crop: 'inset(136px 456px 174px 403px)' },
];

export const factionInfo = (f: CastleFaction): FactionInfo => FACTIONS.find((x) => x.id === f) ?? FACTIONS[0];

// Commanders that make a castle's medal bigger on the map.
const CASTLE_COMMANDERS = 20;
const FORTRESS_COMMANDERS = 300;

export type CastleTier = 0 | 1 | 2;
export const castleTier = (commanders: number): CastleTier => (commanders >= FORTRESS_COMMANDERS ? 2 : commanders >= CASTLE_COMMANDERS ? 1 : 0);

export const sameAccount = (a: string, b: string): boolean => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

// Name#1234, as shown on the trade site.
export const ACCOUNT_RE = /^[^#\s][^#]{1,40}#\d{4}$/;

export const inDanger = (c: Castle): boolean => c.underAttack || c.bloodMoon;
// A mark the app does not know may be bad news: it is neither danger nor safe.
export const isSafe = (c: Castle): boolean => !c.flags.length;

export interface FactionScore {
  info: FactionInfo;
  count: number;
  // Average strength of its castles, 0..1.
  strength: number;
  // null before the first day snapshot.
  today: number | null;
  rank: number;
}

export function factionScores(s: CastlesState): FactionScore[] {
  return FACTIONS.map((info) => {
    const own = s.castles.filter((c) => c.faction === info.id);
    const count = own.length;
    const start = s.dayStart?.[info.id];
    return { info, count, strength: own.reduce((sum, c) => sum + c.strength, 0) / (count || 1), today: start == null ? null : count - start, rank: 0 };
  })
    .sort((a, b) => b.count - a.count)
    .map((f, i) => ({ ...f, rank: i + 1 }));
}

export interface Lord {
  account: string;
  faction: CastleFaction;
  castles: number;
  commanders: number;
  mine: boolean;
}

const RANKING_SIZE = 10;

export function lords(castles: Castle[], account: string): Lord[] {
  const by = new Map<string, Lord>();
  for (const c of castles) {
    if (!c.account) continue;
    const key = c.account.toLowerCase();
    const cur = by.get(key);
    if (cur) by.set(key, { ...cur, castles: cur.castles + 1, commanders: cur.commanders + c.commanders });
    else by.set(key, { account: c.account, faction: c.faction, castles: 1, commanders: c.commanders, mine: sameAccount(c.account, account) });
  }
  return [...by.values()].sort((a, b) => b.castles - a.castles || b.commanders - a.commanders).slice(0, RANKING_SIZE);
}

const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

// Neighbours come by official index: the API skips numbers, so a list position would point at the wrong castle.
export const indexMap = (castles: readonly Castle[]): Map<number, Castle> => new Map(castles.map((c) => [c.index, c]));

export const enemyNeighbours = (c: Castle, byIndex: Map<number, Castle>): Castle[] =>
  c.adjacent.map((i) => byIndex.get(i)).filter((n): n is Castle => !!n && n.faction !== c.faction);

const capturedAt = (c: Castle): number => {
  const t = Date.parse(c.captured);
  return Number.isFinite(t) ? t : 0;
};

// Connected groups of one faction over adjacency: castle index -> group id. `skip` leaves one castle out (to test a split).
export function factionGroups(castles: readonly Castle[], faction: CastleFaction, skip = -1, byIndex = indexMap(castles)): Map<number, number> {
  const group = new Map<number, number>();
  let n = 0;
  for (const c of castles) {
    if (c.faction !== faction || c.index === skip || group.has(c.index)) continue;
    n++;
    group.set(c.index, n);
    const stack = [c];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const i of cur.adjacent) {
        const next = byIndex.get(i);
        if (!next || next.faction !== faction || next.index === skip || group.has(i)) continue;
        group.set(i, n);
        stack.push(next);
      }
    }
  }
  return group;
}

const groupSizes = (group: Map<number, number>): Map<number, number> => {
  const sizes = new Map<number, number>();
  for (const g of group.values()) sizes.set(g, (sizes.get(g) ?? 0) + 1);
  return sizes;
};

// Sizes of the distinct groups touched by these castles, largest first; null when they all sit in one group.
const touchedGroups = (from: readonly Castle[], group: Map<number, number>, sizes: Map<number, number>): number[] | null => {
  const ids = [...new Set(from.map((c) => group.get(c.index)).filter((g): g is number => g !== undefined))];
  return ids.length > 1 ? ids.map((g) => sizes.get(g) ?? 0).sort((a, b) => b - a) : null;
};

export interface BestTarget {
  castle: Castle;
  // The faction's castles next to the target (routes in).
  from: Castle[];
  // Sizes of the faction's separate groups the target would join, or null.
  join: number[] | null;
  // Sizes of the pieces the owner's group would break into without the target, or null.
  split: number[] | null;
  score: number;
}

const MAX_ROUTES = 4;
const BEST_TARGETS = 4;

// Why there is no target: enemies next to the faction, but all under attack, or none at all.
export function noTargetKey(castles: readonly Castle[], faction: CastleFaction): string {
  const byIndex = indexMap(castles);
  const busy = castles.some((t) => t.faction !== faction && t.underAttack && t.adjacent.some((i) => byIndex.get(i)?.faction === faction));
  return busy ? 'castles.target.busy' : 'castles.target.none';
}

// Enemy castles next to the faction, best first: least power to beat, few commanders, many routes in, joins our groups, splits theirs.
// One under attack is left out: the game takes one attacker at a time.
export function bestTargets(castles: readonly Castle[], faction: CastleFaction, power: (c: Castle) => number = (c) => c.strength, n = BEST_TARGETS): BestTarget[] {
  const byIndex = indexMap(castles);
  const mine = factionGroups(castles, faction, -1, byIndex);
  const mineSizes = groupSizes(mine);
  const strongest = Math.max(1e-9, ...castles.filter((c) => c.faction !== faction).map(power));
  const out: BestTarget[] = [];
  for (const t of castles) {
    if (t.faction === faction || t.underAttack) continue;
    const near = t.adjacent.map((i) => byIndex.get(i)).filter((c): c is Castle => !!c);
    const from = near.filter((c) => c.faction === faction);
    if (!from.length) continue;
    const join = touchedGroups(from, mine, mineSizes);
    const theirs = factionGroups(castles, t.faction, t.index, byIndex);
    const split = touchedGroups(
      near.filter((c) => c.faction === t.faction),
      theirs,
      groupSizes(theirs),
    );
    // Commanders do not add to the power an attack has to beat: they only slow its loss.
    const score =
      0.55 * (1 - power(t) / strongest) +
      0.1 * (1 - Math.min(t.commanders, FORTRESS_COMMANDERS) / FORTRESS_COMMANDERS) +
      0.15 * (Math.min(from.length, MAX_ROUTES) / MAX_ROUTES) +
      0.1 * (join ? 1 : 0) +
      0.1 * (split ? 1 : 0);
    out.push({ castle: t, from, join, split, score });
  }
  return out.sort((a, b) => b.score - a.score || a.castle.index - b.castle.index).slice(0, n);
}

// Castles the faction took in each of the last 24 hours (oldest hour first) and still holds.
export function captureBuckets(castles: readonly Castle[], faction: CastleFaction, now: number): number[] {
  const out = new Array<number>(24).fill(0);
  for (const c of castles) {
    if (c.faction !== faction) continue;
    const age = now - capturedAt(c);
    if (!capturedAt(c) || age < 0 || age >= DAY_MS) continue;
    out[23 - Math.floor(age / HOUR_MS)]++;
  }
  return out;
}

export const takenWithin = (c: Castle, now: number, ms: number): boolean => {
  const at = capturedAt(c);
  return at > 0 && now - at < ms && now >= at;
};

// "48" finds castle 48; any other text finds castles by name or by owner.
export function findCastles<T extends Pick<Castle, 'index' | 'name'> & { account?: string }>(castles: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase().replace(/^#/, '');
  if (!q) return [];
  if (/^\d+$/.test(q)) return castles.filter((c) => c.index === Number(q));
  return castles.filter((c) => c.account?.toLowerCase().includes(q) || c.name.toLowerCase().includes(q));
}

// The faction picked in the side panel; else the faction of the player's castles; else the leading one.
export function defaultFaction(picked: string, mine: readonly Castle[], scores: readonly FactionScore[]): CastleFaction {
  const own = FACTIONS.find((f) => f.id === picked);
  if (own) return own.id;
  if (mine.length) {
    const count = new Map<CastleFaction, number>();
    for (const c of mine) count.set(c.faction, (count.get(c.faction) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }
  return scores[0]?.info.id ?? 'Ezomyte';
}

const MAX_FOLLOWED = 20;

export type FollowError = '' | 'bad' | 'dupe' | 'self' | 'full';

// Adds an account to the followed list; returns an error key when it cannot.
export function addFollowed(list: readonly string[], account: string, own = ''): { list: string[]; error: FollowError } {
  const a = account.trim();
  if (!ACCOUNT_RE.test(a)) return { list: [...list], error: 'bad' };
  if (sameAccount(a, own)) return { list: [...list], error: 'self' };
  if (list.some((x) => sameAccount(x, a))) return { list: [...list], error: 'dupe' };
  if (list.length >= MAX_FOLLOWED) return { list: [...list], error: 'full' };
  return { list: [...list, a], error: '' };
}

export const isFollowed = (list: readonly string[], account: string): boolean => list.some((x) => sameAccount(x, account));

export const myCastles = (castles: Castle[], account: string): Castle[] => (account ? castles.filter((c) => sameAccount(c.account, account)) : []);

// Short label for the league picker; the full name goes in the tooltip.
export function leagueShort(name: string): 'trade' | 'SSF' | 'HC' | 'HC SSF' {
  const hc = /hardcore|\bhc\b/i.test(name);
  const ssf = /\bssf\b|solo self/i.test(name);
  if (hc && ssf) return 'HC SSF';
  if (hc) return 'HC';
  if (ssf) return 'SSF';
  return 'trade';
}
