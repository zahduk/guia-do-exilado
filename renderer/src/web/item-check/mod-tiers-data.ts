// Loads the Craft modifier tables (local files) for tier lookups; each file once per window.
import type { CraftClassData, CraftIndex, CraftRow } from '../craft/craft-types';
import { buildIndex, type TierIndex } from './mod-tiers';

const files = new Map<string, Promise<CraftRow[] | null>>();
const indexes = new Map<string, Promise<TierIndex | null>>();
const all = new Map<string, Promise<TierIndex>>();

function rowsOf(slug: string): Promise<CraftRow[] | null> {
  if (!/^[A-Za-z0-9_-]+$/.test(slug)) return Promise.resolve(null);
  let p = files.get(slug);
  if (!p) {
    p = fetch(`data/craft/${slug}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<CraftClassData>) : null))
      .then((d) => (d && Array.isArray(d.mods) ? [...d.mods, ...(d.desecrated ?? [])] : null))
      .catch(() => null);
    files.set(slug, p);
  }
  return p;
}

// "Body Armours_str_int" (modifiersPage) → "Body_Armours_str_int" (Craft file).
export const craftSlug = (page: string): string => page.trim().replace(/ /g, '_');

export function classTiers(slug: string): Promise<TierIndex | null> {
  let p = indexes.get(slug);
  if (!p) {
    p = rowsOf(slug).then((rows) => (rows ? buildIndex([rows]) : null));
    indexes.set(slug, p);
  }
  return p;
}

// Every class: used when the item behind the text is unknown (Well of Souls); lang = language of the game screen.
export function allTiers(lang: 'en' | 'pt' = 'en'): Promise<TierIndex> {
  const cached = all.get(lang);
  if (cached) return cached;
  const p = fetch('data/craft/index.json')
    .then((r) => (r.ok ? (r.json() as Promise<CraftIndex>) : null))
    .then(async (ix) => {
      const lists = await Promise.all((ix?.classes ?? []).map((c) => rowsOf(c.slug)));
      return buildIndex(lists.filter((l): l is CraftRow[] => !!l), lang);
    })
    .catch(() => new Map());
  all.set(lang, p);
  return p;
}
