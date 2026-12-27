// Remnant gems ("Skill Level 20: Grim Pillars", "Support: Scouring Flame"): poe.ninja has no page for them, so they are priced
// by the listings of the trade site. Pure: no Angular.

export interface GemReward {
  name: string;
  support: boolean;
  // null = the game shows no level ("Skill: Grim Pillars").
  level: number | null;
}

export interface GemListing {
  listing?: { price?: { amount?: number; currency?: string } | null } | null;
}

const MAX_LEVEL = 40;
// The colon is often read as another sign ("Skill Level 20$ Grim Pillars"), and party portraits over the list add a few before it.
const GEM = /^(?:.{0,6}\s|\W{0,3})(skill|support)(?:\s+level\s+(\d{1,2}))?\s*[^\p{L}\p{N}\s]\s*(\p{L}.{2,})$/iu;

export function parseGem(text: string): GemReward | null {
  const m = GEM.exec(text.trim());
  if (!m) return null;
  const level = m[2] ? Number(m[2]) : null;
  if (level !== null && (level < 1 || level > MAX_LEVEL)) return null;
  return { support: m[1].toLowerCase() === 'support', level, name: m[3].trim() };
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
