// Honour math for the Trial of the Sekhemas.
// Honour loss is what remains after your normal mitigation and then
// Honour Resistance: a 1000 fire hit at 75% fire resistance and 75%
// Honour Resistance costs 1000 * 0.25 * 0.25 = 62.5 Honour.

const clampPct = (v: number, max = 90) => Math.min(max, Math.max(0, Number(v) || 0));

/** Honour lost from one hit, after elemental resistance and Honour Resistance. */
export function honourLoss(hit: number, eleResistPct: number, honourResistPct: number): number {
  if (!(hit > 0)) return 0;
  return hit * (1 - clampPct(eleResistPct, 90) / 100) * (1 - clampPct(honourResistPct) / 100);
}

/** How much raw damage your Honour pool absorbs at this Honour Resistance. */
export function effectiveHonour(honour: number, honourResistPct: number): number {
  if (!(honour > 0)) return 0;
  return honour / (1 - clampPct(honourResistPct) / 100);
}

/** Hits of this size you can take before Honour runs out. */
export function hitsSurvivable(honour: number, hit: number, eleResistPct: number, honourResistPct: number): number | null {
  const loss = honourLoss(hit, eleResistPct, honourResistPct);
  if (!(honour > 0) || loss <= 0) return null;
  return Math.floor(honour / loss);
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** Search matches the English name and the translated reason text. */
export function matchesQuery(name: string, reason: string, query: string): boolean {
  const q = norm(query.trim());
  return !q || norm(name).includes(q) || norm(reason).includes(q);
}
