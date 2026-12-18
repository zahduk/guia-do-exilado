// What a stage of the followed build costs. Pure: the searches and the poe.ninja prices come from stage-value.service.ts.
import type { FollowItem, FollowStage } from '../../../../../../ipc/models';
import type { ParsedItem } from '../../../../parser/item-parser';
import { createStatFilters } from '../../../price-check/filters/create-stat-filters';
import type { Listing, StatFilter } from '../../../price-check/filters/interfaces';
import { pseudoFilters } from '../../../price-check/filters/pseudo/pseudo-mods';
import { withRange } from '../../../price-check/filters/util';
import type { PriceDataService } from '../../../price-check/trade/price-data.service';
import { statIds } from '../../../price-check/trade/pathofexile-trade';

export type LowCurrency = 'exalted' | 'chaos';
export type MoneyId = 'mirror' | 'divine' | LowCurrency;
export interface MoneyPart {
  id: MoneyId;
  n: number;
}

// Prices in Divine; units per Divine for the low currencies.
export interface MoneyRates {
  mirror: number | null;
  exalted: number | null;
  chaos: number | null;
}

// From here on the change in the low currency says nothing about an estimate.
const DIVINE_ONLY = 100;
const MIN_SHOWN = 0.1;

const round = (n: number): number => (n >= 10 ? Math.round(n) : Math.max(MIN_SHOWN, Math.round(n * 10) / 10));

// The value in the fewest coins: Mirror, then Divine, then the low currency chosen in Economia.
// With Chaos chosen, what is worth less than 1 Chaos shows in Exalted.
export function splitMoney(div: number, rates: MoneyRates, core: LowCurrency): MoneyPart[] {
  const perCore = rates[core] || rates.exalted || rates.chaos;
  const coreId: LowCurrency = rates[core] ? core : rates.exalted ? 'exalted' : 'chaos';
  if (!(div > 0)) return [{ id: perCore ? coreId : 'divine', n: 0 }];
  if (rates.mirror && div >= rates.mirror) {
    let mirrors = Math.floor(div / rates.mirror);
    let rest = Math.round(div - mirrors * rates.mirror);
    if (rest >= rates.mirror) {
      mirrors++;
      rest = 0;
    }
    return [{ id: 'mirror', n: mirrors }, ...(rest ? [{ id: 'divine' as const, n: rest }] : [])];
  }
  if (div >= DIVINE_ONLY) return [{ id: 'divine', n: Math.round(div) }];
  if (!perCore) return [{ id: 'divine', n: div >= 1 ? round(div) : Number(div.toPrecision(2)) }];
  let whole = Math.floor(div);
  let rest = (div - whole) * perCore;
  // What would round up to a whole Divine is one.
  if (Math.round(rest) >= Math.round(perCore)) {
    whole++;
    rest = 0;
  }
  if (whole) {
    const low = Math.round(rest);
    return [{ id: 'divine', n: whole }, ...(low ? [{ id: coreId, n: low }] : [])];
  }
  if (coreId === 'chaos' && rest < 1 && rates.exalted) return [{ id: 'exalted', n: round(div * rates.exalted) }];
  return [{ id: coreId, n: round(rest) }];
}

// ---------- uniques (poe.ninja) ----------

export interface UniqueLine {
  name: string;
  base?: string;
  value: number;
  listings?: number | null;
  image?: string;
}

// poe.ninja pages where the uniques of a slot are.
export function uniqueTypes(slot: string): string[] {
  if (slot === 'weapon' || slot === 'offhand') return ['UniqueWeapons', 'UniqueArmours'];
  if (/^(helmet|body|gloves|boots)$/.test(slot)) return ['UniqueArmours'];
  if (/^(amulet|belt|ring)/.test(slot)) return ['UniqueAccessories'];
  if (slot.startsWith('flask')) return ['UniqueFlasks'];
  if (slot.startsWith('charm')) return ['UniqueCharms'];
  return [];
}

// The same unique also sells on upgraded bases ("Runemastered ..."), far dearer: the base of the build, else the most listed one.
export function uniquePrice(lines: readonly UniqueLine[], name: string, base: string): UniqueLine | null {
  const same = lines.filter((l) => l.value > 0 && l.name.toLowerCase() === name.trim().toLowerCase());
  const exact = same.find((l) => l.base && l.base.toLowerCase() === base.trim().toLowerCase());
  return exact ?? [...same].sort((a, b) => (b.listings ?? 0) - (a.listings ?? 0) || a.value - b.value)[0] ?? null;
}

// ---------- rare and magic items (trade site) ----------

// [item class, trade category] by the art file of the base (data/equipment-icons.json), the only class data the app has for weapons.
const BY_ART: readonly [RegExp, string, string][] = [
  [/^Wand/, 'Wands', 'weapon.wand'],
  [/^Sceptre/, 'Sceptres', 'weapon.sceptre'],
  [/^Warstaff/, 'Quarterstaves', 'weapon.warstaff'],
  [/^Staff/, 'Staves', 'weapon.staff'],
  [/^(2HCrossbow|HandCannon)/, 'Crossbows', 'weapon.crossbow'],
  [/^Bow/, 'Bows', 'weapon.bow'],
  [/^1HMace/, 'One Hand Maces', 'weapon.onemace'],
  [/^2HMace/, 'Two Hand Maces', 'weapon.twomace'],
  [/^1HSpear/, 'Spears', 'weapon.spear'],
  [/^1HSword/, 'One Hand Swords', 'weapon.onesword'],
  [/^(2HSword|TwoHandSword)/, 'Two Hand Swords', 'weapon.twosword'],
  [/^1HAxe/, 'One Hand Axes', 'weapon.oneaxe'],
  [/^2HAxe/, 'Two Hand Axes', 'weapon.twoaxe'],
  [/^Flail/, 'Flails', 'weapon.flail'],
  [/^Dagger/, 'Daggers', 'weapon.dagger'],
  [/^Claw/, 'Claws', 'weapon.claw'],
  [/Talisman/, 'Talismans', 'weapon.talisman'],
  [/^Trap/, 'Traps', 'weapon.trap'],
  [/^Focus/, 'Foci', 'armour.focus'],
  [/^Quiver/, 'Quivers', 'armour.quiver'],
  [/^Buckler/, 'Bucklers', 'armour.buckler'],
  [/^Shield/, 'Shields', 'armour.shield'],
];
// Bases with no art in the app, by name ("Crossbow" before "Bow", "Quarterstaff" before "Staff").
const BY_NAME: readonly [RegExp, string][] = [
  [/crossbow/i, '2HCrossbow'],
  [/bow\b/i, 'Bow'],
  [/quarterstaff/i, 'Warstaff'],
  [/staff/i, 'Staff'],
  [/wand/i, 'Wand'],
  [/sceptre/i, 'Sceptre'],
  [/spear/i, '1HSpear'],
  [/flail/i, 'Flail'],
  [/talisman/i, 'Talisman'],
  [/focus/i, 'Focus'],
  [/quiver/i, 'Quiver'],
  [/buckler/i, 'Buckler'],
  [/shield|targe/i, 'Shield'],
];
const BY_SLOT: Record<string, [string, string]> = {
  helmet: ['Helmets', 'armour.helmet'],
  body: ['Body Armours', 'armour.chest'],
  gloves: ['Gloves', 'armour.gloves'],
  boots: ['Boots', 'armour.boots'],
  amulet: ['Amulets', 'accessory.amulet'],
  belt: ['Belts', 'accessory.belt'],
  ring: ['Rings', 'accessory.ring'],
  charm: ['Charms', 'flask.charm'],
};

export interface ItemKind {
  itemClass: string;
  category: string;
}

// null: weapon of an unknown base, or a flask without its kind.
export function itemKind(item: Pick<FollowItem, 'slot' | 'base' | 'name'>, art: string): ItemKind | null {
  const slot = item.slot.replace(/\d+$/, '');
  const known = BY_SLOT[slot];
  if (known) return { itemClass: known[0], category: known[1] };
  const base = item.base || item.name;
  if (slot === 'flask') {
    const kind = /mana/i.test(base) ? 'mana' : /life/i.test(base) ? 'life' : '';
    return kind ? { itemClass: kind === 'mana' ? 'Mana Flasks' : 'Life Flasks', category: 'flask.' + kind } : null;
  }
  const file = art.split('/').pop() || (BY_NAME.find(([re]) => re.test(base))?.[1] ?? '');
  const hit = file ? BY_ART.find(([re]) => re.test(file)) : undefined;
  return hit ? { itemClass: hit[1], category: hit[2] } : null;
}

type StatData = Pick<PriceDataService, 'statId' | 'matchStat' | 'localOf' | 'optionStat'>;

// The mods that make the price: resistances and life summed as in the price check, plus the others. `unknown` = lines the site does not list.
export function wantedStats(item: FollowItem, itemClass: string, data: StatData): { stats: StatFilter[]; unknown: number } {
  // The base's own implicit comes with any item of the kind: it only counts inside the sums.
  const parsed = {
    itemClass,
    rarity: 'Rare',
    name: item.name,
    base: item.base,
    advanced: false,
    unidentified: false,
    mods: item.mods.map((text, i) => ({ kind: i < item.implicitCount ? 'implicit' : 'explicit', lines: [[{ text }]] })),
  } as unknown as ParsedItem;
  const { stats, unmatched } = createStatFilters(parsed, data as PriceDataService, 0, false);
  const sums = pseudoFilters(stats, 0).filter((s) => s.enabled);
  return { stats: [...sums, ...stats.filter((s) => !s.hidden && s.tag !== 'implicit')], unknown: unmatched.length };
}

// Skill levels, Spirit and movement speed carry most of the price: an item without them is another item, so no try drops them.
const KEY_MOD = /to level of all|to spirit|movement speed/i;
export const isKeyMod = (s: Pick<StatFilter, 'text'>): boolean => KEY_MOD.test(s.text);

// The same mod can come twice with different origins (rune and explicit).
export const modId = (s: Pick<StatFilter, 'tag' | 'key'>): string => `${s.tag}:${s.key}`;

// What the search asks for. Nothing chosen: every mod, and the tries drop some. Chosen by the player: exactly those, only the rolls go down.
export function chosenStats(stats: readonly StatFilter[], picked: readonly string[] | null): { stats: StatFilter[]; steps: SearchStep[] } {
  const own = picked ? stats.filter((s) => picked.includes(modId(s))) : [];
  if (own.length) return { stats: own, steps: searchSteps(own.length, own.length) };
  return { stats: [...stats], steps: searchSteps(stats.length, stats.filter(isKeyMod).length) };
}

// The choice after a click. Every mod on = back to the automatic search (null); the last one stays on.
export function toggleMod(all: readonly string[], picked: readonly string[] | null, id: string): string[] | null {
  const on = picked ?? all;
  const next = all.filter((m) => (m === id ? !on.includes(m) : on.includes(m)));
  if (!next.length) return picked ? [...picked] : null;
  return next.length === all.length ? null : next;
}

// Each try asks for fewer mods (`count`, key ones included) with lower rolls: nobody sells a copy of the author's item.
export interface SearchStep {
  count: number;
  range: number;
}

export function searchSteps(total: number, keys: number): SearchStep[] {
  if (total <= 0) return [];
  const atLeast = (n: number) => Math.max(1, keys, n);
  return [
    { count: total, range: 10 },
    { count: atLeast(total - 1), range: 20 },
    { count: atLeast(Math.ceil(total * 0.6)), range: 30 },
  ];
}

// A level more or less is another price: small whole numbers only go down when the range takes a full point.
export function minimumFor(value: number, range: number): number {
  if (Number.isInteger(value) && value > 0 && value < 10) return Math.ceil(value * (1 - range / 100) - 1e-9);
  return withRange(value, range).min;
}

// The key mods plus "at least N of the others". `simple`: one id per mod, for when the site says the search is too complex.
export function rareQuery(stats: readonly StatFilter[], category: string, step: SearchStep, listing: Listing, simple = false): unknown {
  const idsOf = (s: StatFilter) => {
    const value: Record<string, number | string> = {};
    if (s.option !== undefined) value['option'] = s.option;
    if (s.value !== null) value['min'] = minimumFor(s.value, step.range);
    // Only one of the ids fits each item (local or global, focus or staff), so the count stays right.
    const ids = simple ? [s.preferLocal && s.localId ? s.localId : s.tradeId] : statIds(s);
    return ids.map((id) => ({ id, value, disabled: false }));
  };
  const keys = stats.filter(isKeyMod);
  const others = stats.filter((s) => !isKeyMod(s));
  const atLeast = (min: number, list: StatFilter[]) => ({ type: 'count', value: { min }, filters: list.flatMap(idsOf) });
  const left = step.count - keys.length;
  const groups = [...keys.map((k) => atLeast(1, [k])), ...(left > 0 && others.length ? [atLeast(left, others)] : [])];
  return {
    query: {
      status: { option: listing },
      stats: groups,
      filters: {
        type_filters: { filters: { category: { option: category }, rarity: { option: 'nonunique' } } },
        trade_filters: { filters: { collapse: { option: 'true' } } },
      },
    },
    sort: { price: 'asc' },
  };
}

// A Lineage gem poe.ninja does not price.
export function gemQuery(name: string, listing: Listing): unknown {
  return {
    query: { status: { option: listing }, type: name, stats: [{ type: 'and', filters: [] }], filters: { trade_filters: { filters: { collapse: { option: 'true' } } } } },
    sort: { price: 'asc' },
  };
}

// A unique poe.ninja does not list.
export function uniqueQuery(name: string, base: string, listing: Listing): unknown {
  return {
    query: {
      status: { option: listing },
      name,
      ...(base ? { type: base } : {}),
      stats: [{ type: 'and', filters: [] }],
      filters: { type_filters: { filters: { rarity: { option: 'unique' } } }, trade_filters: { filters: { collapse: { option: 'true' } } } },
    },
    sort: { price: 'asc' },
  };
}

const SELLERS = 5;
// With fewer sellers one dreamed-up price would be the estimate: the search widens first.
export const ENOUGH_SELLERS = 3;

// Middle price of the 5 cheapest sellers: the very first one is often a bait nobody answers for.
export function typicalPrice(rows: readonly { div: number | null; account: string }[]): { div: number; sellers: number } | null {
  const seen = new Set<string>();
  const prices: number[] = [];
  for (const r of rows) {
    if (r.div === null || !(r.div > 0) || seen.has(r.account)) continue;
    seen.add(r.account);
    prices.push(r.div);
  }
  const low = prices.sort((a, b) => a - b).slice(0, SELLERS);
  return low.length ? { div: low[Math.floor((low.length - 1) / 2)], sellers: prices.length } : null;
}

// ---------- the stage ----------

// poe.ninja writes "Mórrigan's Insight", Path of Building "Morrigan's Insight".
export const gemKey = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’`]/g, "'")
    .trim()
    .toLowerCase();

// Lineage supports (the Expedition ones too: Uhtred, Olroth, Vorana, Medved) only drop and can cost more than the whole gear.
// They are the supports named after somebody ("Uhtred's Exodus", "Brutus' Brain"), plus whatever else poe.ninja prices as one.
const NAMED_AFTER = /('s|s') /;

// div null: no price on poe.ninja. Each copy linked is one to buy; groups turned off are alternatives.
export function lineageGems(stage: Pick<FollowStage, 'groups'>, priced: ReadonlyMap<string, number>): { name: string; div: number | null }[] {
  return stage.groups
    .filter((g) => g.enabled !== false)
    .flatMap((g) => g.gems)
    .flatMap((g) => {
      const div = priced.get(gemKey(g.name)) ?? null;
      return div || (g.support && NAMED_AFTER.test(g.name)) ? [{ name: g.name, div }] : [];
    });
}

export type ValueStatus =
  // Only the trade site knows: one click searches it.
  | 'ask'
  // Clicked, waiting for its turn.
  | 'pending'
  | 'ok'
  // White base: worth nothing next to the rest.
  | 'common'
  // Nobody sells anything close.
  | 'none'
  // The author did not say what the item has.
  | 'noMods'
  // The search failed.
  | 'failed';

export interface ValueRow {
  slot: string;
  name: string;
  icon: string;
  status: ValueStatus;
  div: number;
  source: 'ninja' | 'trade' | '';
  // What to search for on the trade site (no item = a gem, by its name).
  item?: FollowItem;
  gem?: string;
  // Mods asked for in the search that found it, out of the ones the item has.
  asked?: number;
  mods?: number;
  // Different sellers on the first page of that search.
  sellers?: number;
  // The same search on the trade site.
  url?: string;
  // Its mods were changed after it had a price: it keeps its place in the list until the new search.
  changed?: boolean;
}

export function sumRows(rows: readonly ValueRow[]): { div: number; ask: number; missing: number } {
  return {
    ask: rows.filter((r) => r.status === 'ask' || r.status === 'pending').length,
    div: rows.reduce((a, r) => a + (r.status === 'ok' ? r.div : 0), 0),
    missing: rows.filter((r) => r.status === 'none' || r.status === 'noMods' || r.status === 'failed').length,
  };
}
