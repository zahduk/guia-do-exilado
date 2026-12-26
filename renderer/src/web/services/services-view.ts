import type { BulkCategory, ServiceCategory, ServiceCurrency, ServiceEta, ServiceItem, ServiceKind, ServiceRepTier, ServiceRequest, ServiceSchedule } from '../background/bridge';
import { plainText } from '../background/plain-text';
import type { I18n } from '../i18n/i18n';

export type ServicesView = 'services' | 'market' | 'mine' | 'history';
export const VIEWS: readonly ServicesView[] = ['services', 'market', 'mine', 'history'];

export const SERVICE_TYPES: readonly ServiceCategory[] = ['ascendancy', 'boss', 'atlas', 'maps', 'campaign', 'craft', 'other'];
export const BULK_TYPES: readonly BulkCategory[] = ['abyss', 'gold', 'bases', 'expedition', 'relic', 'fragment', 'gem', 'tablet', 'trial', 'waystone', 'other'];
export const CURRENCIES: readonly ServiceCurrency[] = ['exalted', 'chaos', 'divine', 'mirror'];
// Best first, as the rating filter lists them.
export const TIERS: readonly ServiceRepTier[] = ['platinum', 'gold', 'silver', 'bronze', 'none'];
export const ETAS: readonly ServiceEta[] = ['15m', '30m', '1h', 'deal'];
// A request can be rated from 15 minutes to 14 days after it (same limits as the Worker, which has the last word).
export const VOUCH_WAIT_MS = 15 * 60 * 1000;
const VOUCH_END_MS = 14 * 24 * 60 * 60 * 1000;
export const STARS = [1, 2, 3, 4, 5] as const;
export const WEEK = [0, 1, 2, 3, 4, 5, 6] as const;
// Listings up at the same time per person; the Worker holds the same caps.
export const MAX_ACTIVE: Readonly<Record<ServiceKind, number>> = { service: 2, sell: 4 };

export const CURRENCY_IMAGES: Readonly<Record<ServiceCurrency, string>> = {
  exalted: 'icons/ninja/currency-exalted.png',
  chaos: 'icons/ninja/currency-chaos.png',
  divine: 'icons/ninja/currency-divine.png',
  mirror: 'icons/ninja/currency-mirror.png',
};
export const CURRENCY_NAMES: Readonly<Record<ServiceCurrency, string>> = { exalted: 'Exalted', chaos: 'Chaos', divine: 'Divine', mirror: 'Mirror' };

// One icon per category (names from ui/icon.component.ts).
export const TYPE_ICONS: Readonly<Record<string, string>> = {
  ascendancy: 'steps',
  boss: 'skull',
  atlas: 'compass',
  maps: 'map',
  campaign: 'route',
  craft: 'hammer',
  abyss: 'moon',
  gold: 'coins',
  bases: 'belt',
  expedition: 'pin',
  relic: 'library',
  fragment: 'spark',
  gem: 'gem',
  tablet: 'layers',
  trial: 'hourglass',
  waystone: 'diamond',
  other: 'star',
};

// Game picture of each category; the ones missing here use their icon above.
export const TYPE_IMAGES: Readonly<Record<string, string>> = {
  ascendancy: 'builds/titan.webp',
  boss: 'icons/ninja/fragments-ancient-crisis-fragment.png',
  atlas: 'icons/misc/Overseer_Tablet.webp',
  maps: 'icons/misc/Waystone_Tier_16.png',
  campaign: 'icons/game/waypoint.png',
  craft: 'icons/quest/Smithing_Tools.webp',
  abyss: 'icons/ninja/abyss-ancient-collarbone.png',
  gold: 'icons/quest/Gold.webp',
  bases: 'icons/bases/Belt09.webp',
  expedition: 'icons/ninja/expedition-expedition-logbook.png',
  relic: 'icons/quest/Sun_Clan_Relic.webp',
  fragment: 'icons/ninja/fragments-simulacrum.png',
  gem: 'icons/ninja/uncutgems-uncut-skill-gem-19.png',
  tablet: 'icons/misc/Breach_Tablet.png',
  waystone: 'icons/misc/Waystone_Tier_15.png',
};

export const typesOf = (kind: ServiceKind): readonly string[] => (kind === 'service' ? SERVICE_TYPES : BULK_TYPES);
export const typeKey = (kind: ServiceKind, type: string): string => (kind === 'service' ? 'svc.type.' : 'svc.bulkType.') + type;

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const DAY_MIN = 1440;
const ALL_DAYS = 127;
const WEEKDAYS = 62;
const WEEKEND = 65;

// "3 min", "2 h", "4 d": a short span, for "ago" and "in" texts.
export function span(i18n: I18n, ms: number): string {
  const m = Math.max(0, ms);
  if (m < MIN) return i18n.t('svc.time.now');
  if (m < HOUR) return i18n.t('svc.time.min', { n: Math.floor(m / MIN) });
  if (m < DAY) return i18n.t('svc.time.h', { n: Math.floor(m / HOUR) });
  return i18n.t('svc.time.d', { n: Math.floor(m / DAY) });
}

// Up to 2 decimals, in the interface language ("1,5" / "1.5").
export function fmtAmount(n: number, lang: string, short = false): string {
  // A table column fits up to 99,999.99.
  const compact = short && n >= 1e5 ? ({ notation: 'compact' } as const) : {};
  return (Math.round(n * 100) / 100).toLocaleString(lang === 'en' ? 'en-US' : 'pt-BR', { maximumFractionDigits: 2, ...compact });
}

// "1500", "1.500" or "1,500".
export const wholeOf = (text: string): number => (/^(?:\d+|\d{1,3}(?:[.,]\d{3})+)$/.test(text.trim()) ? Number(text.replace(/[.,]/g, '')) : NaN);

const mod = (n: number, m: number) => ((n % m) + m) % m;
export const dayOn = (mask: number, day: number): boolean => (mask & (1 << mod(day, 7))) !== 0;

// Inside the declared hours right now? Worked out in the poster's own clock, so it is right for any viewer.
export function inHours(s: ServiceSchedule | null, now: number): boolean {
  if (!s) return false;
  const local = new Date(now + s.tz * MIN);
  const day = local.getUTCDay();
  const min = local.getUTCHours() * 60 + local.getUTCMinutes();
  if (s.fromMin === s.toMin) return dayOn(s.days, day);
  if (s.fromMin < s.toMin) return dayOn(s.days, day) && min >= s.fromMin && min <= s.toMin;
  return (dayOn(s.days, day) && min >= s.fromMin) || (dayOn(s.days, day - 1) && min <= s.toMin);
}

export interface ViewerHours {
  // Week days in the viewer's clock (the day each window starts).
  days: number;
  fromMin: number;
  toMin: number;
}

// The poster's hours moved to the viewer's time zone.
export function toViewer(s: ServiceSchedule, now: number): ViewerHours {
  // "All day" stays on the poster's days: shifting it would print a whole day on the wrong weekday.
  if (s.fromMin === s.toMin) return { days: s.days, fromMin: 0, toMin: 0 };
  const viewerTz = -new Date(now).getTimezoneOffset();
  const start = s.fromMin + viewerTz - s.tz;
  const shift = Math.floor(start / DAY_MIN);
  let days = 0;
  for (const d of WEEK) if (dayOn(s.days, d)) days |= 1 << mod(d + shift, 7);
  return { days, fromMin: mod(start, DAY_MIN), toMin: mod(s.toMin + viewerTz - s.tz, DAY_MIN) };
}

// "19h" / "19h30" in Portuguese, "19:00" in English.
function fmtTime(min: number, lang: string): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (lang === 'en') return `${h}:${String(m).padStart(2, '0')}`;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

function daysText(i18n: I18n, mask: number): string {
  if (mask === ALL_DAYS) return i18n.t('svc.days.all');
  if (mask === WEEKDAYS) return i18n.t('svc.days.weekdays');
  if (mask === WEEKEND) return i18n.t('svc.days.weekend');
  return WEEK.filter((d) => dayOn(mask, d))
    .map((d) => i18n.t('svc.day.' + d))
    .join(', ');
}

export function hoursText(i18n: I18n, h: ViewerHours): string {
  const lang = i18n.lang();
  const time = h.fromMin === h.toMin ? i18n.t('svc.days.allDay') : `${fmtTime(h.fromMin, lang)}–${fmtTime(h.toMin, lang)}`;
  return `${daysText(i18n, h.days)} · ${time}`;
}

// Value of one of each currency in Divine (poe.ninja). Without it: Chaos < Exalted < Divine < Mirror, then the amount.
export type DivRates = Partial<Record<ServiceCurrency, number>>;
const CURRENCY_RANK: Record<ServiceCurrency, number> = { chaos: 0, exalted: 1, divine: 2, mirror: 3 };

export function priceCompare(rates: DivRates | null, items: readonly ServiceItem[]): (a: ServiceItem, b: ServiceItem) => number {
  const r = rates && items.every((s) => (rates[s.currency] ?? 0) > 0) ? rates : null;
  if (r) return (a, b) => a.amount * r[a.currency]! - b.amount * r[b.currency]!;
  return (a, b) => CURRENCY_RANK[a.currency] - CURRENCY_RANK[b.currency] || a.amount - b.amount;
}

// Tier first, then the number of good vouches and the average.
const TIER_RANK: Record<string, number> = { none: 0, bronze: 1, silver: 2, gold: 3, platinum: 4 };
export function repCompare(a: ServiceItem, b: ServiceItem): number {
  return TIER_RANK[b.rep.tier] - TIER_RANK[a.rep.tier] || b.rep.count - a.rep.count || (b.rep.average ?? 0) - (a.rep.average ?? 0);
}

// The tier counts good ratings only, so a low average is what tells many bad ones.
const LOW_AVERAGE = 4;
// Below Bronze, any good rating beats none.
function repBand(s: ServiceItem): number {
  if (s.rep.average !== null && s.rep.average < LOW_AVERAGE) return -1;
  return s.rep.tier === 'none' ? Math.min(s.rep.count, 1) : 1 + TIER_RANK[s.rep.tier];
}

const allDay = (s: ServiceSchedule | null): boolean => !!s && s.fromMin === s.toMin;

// In hours first, then the band of ratings, then real hours over "all day", then who posted or renewed last (both restart the expiry).
export function recommended(items: readonly ServiceItem[], now: number): ServiceItem[] {
  return items
    .map((item) => ({ item, open: Number(inHours(item.schedule, now)), band: repBand(item) }))
    .sort((a, b) => b.open - a.open || b.band - a.band || Number(allDay(a.item.schedule)) - Number(allDay(b.item.schedule)) || b.item.expiresAt - a.item.expiresAt)
    .map((r) => r.item);
}

export type SortBy = 'best' | 'rep' | 'price' | 'new' | 'qty';

export function sortItems(items: readonly ServiceItem[], by: SortBy, rates: DivRates | null, now: number): ServiceItem[] {
  if (by === 'best') return recommended(items, now);
  if (by === 'price') return [...items].sort(priceCompare(rates, items));
  if (by === 'new') return [...items].sort((a, b) => b.createdAt - a.createdAt);
  if (by === 'qty') return [...items].sort((a, b) => (b.qty ?? 0) - (a.qty ?? 0));
  return [...items].sort(repCompare);
}

export interface ListRow {
  s: ServiceItem;
  // The light stripe starts again in each group.
  striped: boolean;
  // Group it is in; null when ungrouped.
  open: boolean | null;
  // Only on the first row of a group.
  group: { open: boolean; count: number } | null;
}

// Items already sorted with the ones in hours first; ungrouped, the stripes run through.
export function listRows(items: readonly ServiceItem[], now: number, grouped: boolean): ListRow[] {
  const count = grouped ? items.filter((s) => inHours(s.schedule, now)).length : 0;
  return items.map((s, i) => {
    const open = i < count;
    const at = open ? i : i - count;
    return { s, striped: at % 2 === 0, open: grouped ? open : null, group: grouped && at === 0 ? { open, count: open ? count : items.length - count } : null };
  });
}

type RequestAge = Pick<ServiceRequest, 'createdAt' | 'canVouch' | 'vouched' | 'ratedSeller'>;

export const tooSoon = (r: RequestAge, now: number): boolean => now - r.createdAt < VOUCH_WAIT_MS;

// canVouch is from when the list was read; the 15 minutes may end with it open.
export const ratable = (r: RequestAge, now: number): boolean => !r.ratedSeller && (r.canVouch || (!r.vouched && !tooSoon(r, now) && now - r.createdAt < VOUCH_END_MS));

export interface ListFilter {
  type: string;
  query: string;
  nowOnly: boolean;
  // Empty = every tier.
  tiers: readonly ServiceRepTier[];
  // One person, with all their characters; the name is the one clicked.
  player: { id: string; name: string } | null;
  // 0 = any price.
  max: number;
  currency: ServiceCurrency;
}

export const NO_FILTER: ListFilter = { type: '', query: '', nowOnly: false, tiers: [], player: null, max: 0, currency: 'divine' };

export function filterItems(items: readonly ServiceItem[], f: ListFilter, now: number, rates: DivRates | null): ServiceItem[] {
  const q = plainText(f.query.trim());
  return items.filter(
    (s) =>
      (!f.type || s.type === f.type) &&
      (!f.player || s.owner.id === f.player.id) &&
      (!f.tiers.length || f.tiers.includes(s.rep.tier)) &&
      matches(s, q) &&
      withinPrice(s, f, rates) &&
      (!f.nowOnly || inHours(s.schedule, now)),
  );
}

function matches(s: ServiceItem, q: string): boolean {
  return !q || plainText(`${s.title} ${s.character} ${s.owner.name}`).includes(q);
}

// Without both rates only the same currency can be compared.
function withinPrice(s: ServiceItem, f: ListFilter, rates: DivRates | null): boolean {
  if (!(f.max > 0)) return true;
  if (s.currency === f.currency) return s.amount <= f.max;
  const own = rates?.[s.currency] ?? 0;
  const wanted = rates?.[f.currency] ?? 0;
  return own > 0 && wanted > 0 && s.amount * own <= f.max * wanted;
}

// How many listings each tier would show with the other filters on.
export function tierCounts(items: readonly ServiceItem[], f: ListFilter, now: number, rates: DivRates | null): Record<ServiceRepTier, number> {
  const rest = filterItems(items, { ...f, tiers: [] }, now, rates);
  const count = (tier: ServiceRepTier) => rest.filter((s) => s.rep.tier === tier).length;
  return { platinum: count('platinum'), gold: count('gold'), silver: count('silver'), bronze: count('bronze'), none: count('none') };
}

export interface PlayerMatch {
  id: string;
  name: string;
  tier: ServiceRepTier;
  count: number;
}

const MAX_PLAYERS = 5;

// People whose character or Discord name has the typed text.
export function playersNamed(items: readonly ServiceItem[], query: string): PlayerMatch[] {
  const q = plainText(query.trim());
  if (!q) return [];
  const found = new Map<string, PlayerMatch>();
  for (const s of items) {
    if (found.has(s.owner.id) || !plainText(`${s.character} ${s.owner.name}`).includes(q)) continue;
    found.set(s.owner.id, { id: s.owner.id, name: s.character, tier: s.rep.tier, count: items.filter((x) => x.owner.id === s.owner.id).length });
  }
  return [...found.values()].slice(0, MAX_PLAYERS);
}
