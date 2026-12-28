// Remnant gems ("Skill Level 20: Grim Pillars", "Support: Scouring Flame"): poe.ninja has no page for them, so they are priced
// by the listings of the trade site. Pure: no Angular.
import { editDistance } from '../item-check/mod-tiers';

export interface GemReward {
  name: string;
  // null = the game shows no level ("Skill: Grim Pillars").
  level: number | null;
}

export interface GemListing {
  listing?: { price?: { amount?: number; currency?: string } | null } | null;
}

const MAX_LEVEL = 40;
const MAX_WRONG = 0.15;
// Only the other rewards have an amount in front.
const AMOUNT = /^\W{0,3}(\d{1,2}|[il|t!])\s?[x×]\s/i;
// The reader takes "l" for 1 or I.
const LEVEL = /(?:[l1i|]eve[l1i|]|n[ií]ve[l1i|])\W{0,3}(\d{1,2})(?!\d)/i;
// A number before the first word is a party portrait.
const LEVEL_LEFT = /level|n[ií]vel|\p{L}{4}.*\d/iu;

const letters = (s: string): string => s.toLowerCase().replace(/[^\p{L}]/gu, '');

// Found by the gem's name alone, so the words around it may be in any language and order. names: how the game writes each gem → its English name.
export function parseGem(text: string, names: ReadonlyMap<string, string>): GemReward | null {
  if (AMOUNT.test(text)) return null;
  const words = text.split(/[^\p{L}\p{N}']+/u).map(letters).filter(Boolean);
  let best: { name: string; wrong: number } | null = null;
  let tie = false;
  for (const [shown, name] of names) {
    const parts = shown.split(' ').map(letters);
    const size = parts.length;
    const key = parts.join(' ');
    const max = Math.floor(key.length * MAX_WRONG);
    for (let i = 0; i + size <= words.length; i++) {
      const d = editDistance(words.slice(i, i + size).join(' '), key, max);
      if (d > max) continue;
      const wrong = d / key.length;
      if (!best || wrong < best.wrong) {
        best = { name, wrong };
        tie = false;
      } else if (wrong === best.wrong && name !== best.name) tie = true;
    }
  }
  if (!best || tie) return null;
  const read = LEVEL.exec(text);
  // A level that cannot be read leaves the gem out: without it, the price would be of any level.
  if (!read) return LEVEL_LEFT.test(text) ? null : { name: best.name, level: null };
  const level = Number(read[1]);
  return level >= 1 && level <= MAX_LEVEL ? { name: best.name, level } : null;
}

export const gemKey = (g: GemReward): string => `${g.name.toLowerCase()}|${g.level ?? ''}`;

// One listing per seller, cheapest first.
export function gemQuery(g: GemReward): Record<string, unknown> {
  const filters: Record<string, unknown> = { trade_filters: { filters: { collapse: { option: 'true' } } } };
  if (g.level !== null) filters['misc_filters'] = { filters: { gem_level: { min: g.level } } };
  return { query: { status: { option: 'available' }, type: g.name, stats: [{ type: 'and', filters: [] }], filters }, sort: { price: 'asc' } };
}

// Middle of the cheapest listings, in Divine: a single bait price does not set it. valueOf: currency id → its value in Divine.
export function gemValue(rows: readonly GemListing[], valueOf: (currency: string) => number | null): number | null {
  const values = rows
    .flatMap((r) => {
      const p = r?.listing?.price;
      const unit = p?.currency ? valueOf(p.currency) : null;
      const total = unit !== null && Number(p?.amount) > 0 ? Number(p?.amount) * unit : 0;
      return total > 0 && Number.isFinite(total) ? [total] : [];
    })
    .sort((a, b) => a - b);
  if (!values.length) return null;
  const half = Math.floor(values.length / 2);
  return values.length % 2 ? values[half] : (values[half - 1] + values[half]) / 2;
}
