// Craft odds: repeated independent tries with success chance p each
// (geometric distribution). Analytic values are exact for that model;
// the seeded Monte Carlo cross-checks them and stays reproducible.
// What the model does not cover: dependent multi-step strategies where
// p changes after each click (the pool chance shown is for the next try).

export interface AttemptStats {
  /** Expected tries until success (mean). */
  mean: number;
  median: number;
  p90: number;
}

const valid = (p: number) => Number.isFinite(p) && p > 0 && p <= 1;

/** Tries needed so the cumulative success chance reaches q (0..1). */
export function attemptsForConfidence(p: number, q: number): number | null {
  if (!valid(p) || !(q > 0 && q < 1)) return null;
  if (p >= 1) return 1;
  return Math.max(1, Math.ceil(Math.log(1 - q) / Math.log(1 - p)));
}

export function attemptStats(p: number): AttemptStats | null {
  if (!valid(p)) return null;
  return {
    mean: 1 / p,
    median: attemptsForConfidence(p, 0.5) ?? 1,
    p90: attemptsForConfidence(p, 0.9) ?? 1,
  };
}

/** Chance of at least one success in n tries. */
export function chanceWithin(p: number, n: number): number | null {
  if (!valid(p) || !(n >= 0)) return null;
  return 1 - Math.pow(1 - p, Math.floor(n));
}

export interface CostStats {
  mean: number;
  median: number;
  p90: number;
}

export function costStats(p: number, costPerTry: number): CostStats | null {
  const a = attemptStats(p);
  if (!a || !(costPerTry >= 0)) return null;
  return { mean: a.mean * costPerTry, median: a.median * costPerTry, p90: a.p90 * costPerTry };
}

export type CraftVerdict = 'craft' | 'buy' | 'close';

/**
 * Direct verdict: craft when even the p90 cost beats buying, buy when the
 * mean craft cost already loses, otherwise it is a gamble on variance.
 */
export function craftVerdict(cost: CostStats, buyPrice: number): CraftVerdict | null {
  if (!(buyPrice > 0)) return null;
  if (cost.p90 <= buyPrice) return 'craft';
  if (cost.mean >= buyPrice) return 'buy';
  return 'close';
}

// Deterministic PRNG (mulberry32) so simulations are reproducible.
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Monte Carlo of tries-until-success; same seed, same result. */
export function simulateAttempts(p: number, runs: number, seed = 42): AttemptStats | null {
  if (!valid(p) || !(runs > 0)) return null;
  const rnd = seededRandom(seed);
  const tries: number[] = [];
  for (let i = 0; i < runs; i++) {
    // Inverse transform of the geometric distribution.
    tries.push(p >= 1 ? 1 : Math.floor(Math.log(1 - rnd()) / Math.log(1 - p)) + 1);
  }
  tries.sort((a, b) => a - b);
  const at = (q: number) => tries[Math.min(tries.length - 1, Math.floor(q * tries.length))];
  return { mean: tries.reduce((s, v) => s + v, 0) / tries.length, median: at(0.5), p90: at(0.9) };
}
