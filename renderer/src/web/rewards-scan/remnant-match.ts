// Remnant (Runeshape Combinations): each reward line read from the screen, by name and amount. Pure: no Angular.
import type { RewardsScanLine } from '../../../../ipc/types';
import { editDistance } from '../item-check/mod-tiers';
import { gemKey, parseGem, type GemReward } from './gem-price';

// Wrong letters accepted, as a share of the name.
const MAX_WRONG = 0.15;
const MAX_QTY = 99;

export interface RemnantRow {
  line: RewardsScanLine;
  name: string;
  qty: number;
  // Divine, for the whole amount; null = no price.
  div: number | null;
  // Priced by the trade site instead of poe.ninja.
  gem?: GemReward;
}

// How the game writes each gem → its English name.
export interface GemNames {
  skills: ReadonlyMap<string, string>;
  supports: ReadonlyMap<string, string>;
}

const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
const digits = (s: string): string => s.replace(/\D/g, '');

// "6x Arcanist's Etcher" → 6 and the name; the small "1x" is often read as "Ix", "lx" or "|x". null = the amount could not be read.
export function parseReward(text: string): { qty: number | null; name: string } | null {
  const m = /^\W{0,3}(\d{1,2}|[il|t!])\s?[x×]\s*(.{3,})$/i.exec(text.trim());
  if (m) {
    const qty = /^\d/.test(m[1]) ? Number(m[1]) : 1;
    return { qty: qty >= 1 && qty <= MAX_QTY ? qty : null, name: m[2].trim() };
  }
  const bare = /^\W{0,3}(?:x\s+)?(\p{L}.{4,})$/iu.exec(text.trim());
  return bare ? { qty: null, name: bare[1].trim() } : null;
}

// The known name the text stands for. A gem or Flux level has to be right, and a tie means it cannot be told.
export function closestName(text: string, names: readonly string[]): string | null {
  const target = plain(text);
  if (target.length < 5) return null;
  let best: { name: string; d: number } | null = null;
  let tie = false;
  for (const name of names) {
    if (digits(name) !== digits(text)) continue;
    const key = plain(name);
    const d = editDistance(target, key, Math.floor(key.length * MAX_WRONG));
    if (d > key.length * MAX_WRONG) continue;
    if (!best || d < best.d) {
      best = { name, d };
      tie = false;
    } else if (d === best.d && name !== best.name) tie = true;
  }
  return best && !tie ? best.name : null;
}

// Top to bottom, as in the game. A reward whose amount was not read keeps its name and gets no price.
// names: how the game writes each reward → its English name. One missing there may still have a price under its English name.
export function remnantRows(lines: readonly RewardsScanLine[], names: ReadonlyMap<string, string>, prices: ReadonlyMap<string, { div: number; name?: string }>, gems?: GemNames, gemPrices?: ReadonlyMap<string, number | null>): RemnantRow[] {
  const shown = [...names.keys()];
  const others = [...prices.values()].flatMap((p) => (p.name ? [p.name] : []));
  return [...lines]
    .sort((a, b) => a.y - b.y)
    .flatMap((line) => {
      const seen = gems && parseGem(line.t);
      if (seen) {
        const list = seen.support ? gems.supports : gems.skills;
        const gem = list.get(closestName(seen.name, [...list.keys()]) ?? '');
        if (!gem) return [];
        const reward = { ...seen, name: gem };
        return [{ line, name: gem, qty: 1, div: gemPrices?.get(gemKey(reward)) ?? null, gem: reward }];
      }
      const read = parseReward(line.t);
      const name = read && (names.get(closestName(read.name, shown) ?? '') ?? closestName(read.name, others));
      if (!read || !name) return [];
      const unit = prices.get(name.toLowerCase())?.div ?? null;
      return [{ line, name, qty: read.qty ?? 0, div: unit !== null && read.qty ? unit * read.qty : null }];
    });
}

export function bestReward(rows: readonly RemnantRow[]): RemnantRow | null {
  const priced = rows.filter((r) => r.div !== null);
  return priced.length > 1 ? priced.reduce((a, b) => (b.div! > a.div! ? b : a)) : null;
}
