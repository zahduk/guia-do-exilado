// The item copied from the Well: its class, and whether the hidden modifier is a prefix or a suffix. Pure: no Angular.
import { modifiersPage, parseItem } from '../../parser/item-parser';
import { buildDicts, isPtItemText, translateItemText } from '../../parser/item-lang';
import { craftSlug, type ClassMods } from '../item-check/mod-tiers-data';

const PREFIX = 1;
const SUFFIX = 2;
const HIDDEN_PREFIX = /^(?:Desecrated Prefix|Prefixo Profanado)\s*$/m;
const HIDDEN_SUFFIX = /^(?:Desecrated Suffix|Sufixo Profanado)\s*$/m;

export interface WellItem {
  slug: string;
  base: string;
  // Language of the game that wrote it.
  lang: 'en' | 'pt';
  // Side of the hidden modifier; 0 = could be either.
  gen: number;
  // Heart of the Well: modifiers of its own, not those of a rare Diamond.
  unique?: boolean;
}

// Classes and bases of data/names-pt.json: enough to tell the class, with no list from the internet.
export type PtNames = Parameters<typeof buildDicts>[0];

export function wellItem(text: string | undefined, names: PtNames = {}): WellItem | null {
  const item = text ? parseItem(translateItemText(text, buildDicts(names, new Map()))) : null;
  const slug = item ? craftSlug(modifiersPage(item)) : '';
  if (!item || !slug || !text) return null;
  const pre = HIDDEN_PREFIX.test(text);
  const suf = HIDDEN_SUFFIX.test(text);
  return { slug, base: item.base || item.name, lang: isPtItemText(text) ? 'pt' : 'en', gen: pre === suf ? 0 : pre ? PREFIX : SUFFIX, unique: item.rarity === 'Unique' || undefined };
}

// The Well reveals their modifiers too, but the app has no tiers for them.
export const isWaystone = (item: WellItem | null): boolean => item?.slug === 'Waystones';

// The one class the item has, with only the modifiers that fit the hidden side. Every class when there is no item, none for a unique or a waystone.
export function classesFor(item: WellItem | null, classes: readonly ClassMods[]): readonly ClassMods[] {
  if (item?.unique || isWaystone(item)) return [];
  const own = item && classes.find((c) => c.slug === item.slug);
  if (!own) return classes;
  return [item.gen ? { ...own, rows: own.rows.filter((r) => r.gen === item.gen) } : own];
}
