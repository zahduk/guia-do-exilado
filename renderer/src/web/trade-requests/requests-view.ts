// Pure (scripts/test-trade-requests.mjs).

// Trade site short ids -> official names, as the app's icon list knows them.
const TRADE_IDS: Readonly<Record<string, string>> = {
  divine: 'divine orb',
  exalted: 'exalted orb',
  chaos: 'chaos orb',
  alch: 'orb of alchemy',
  aug: 'orb of augmentation',
  transmute: 'orb of transmutation',
  regal: 'regal orb',
  vaal: 'vaal orb',
  annul: 'orb of annulment',
  chance: 'orb of chance',
  mirror: 'mirror of kalandra',
  wisdom: 'scroll of wisdom',
  artificers: "artificer's orb",
  bauble: "glassblower's bauble",
  gcp: "gemcutter's prism",
  scrap: "armourer's scrap",
  whetstone: "blacksmith's whetstone",
  etcher: "arcanist's etcher",
};
// Ids that already have a file in icons/ninja, used when the name list has not loaded.
const FILE_IDS = new Set(['divine', 'exalted', 'chaos', 'alch', 'aug', 'transmute', 'regal', 'vaal', 'annul', 'chance', 'mirror', 'wisdom', 'artificers', 'bauble', 'gcp', 'scrap', 'whetstone', 'etcher']);

// lookup = IconsService.get (official name -> local file, '' when missing).
export function currencyIcon(currency: string, lookup: (name: string) => string): string {
  const c = currency.trim().toLowerCase();
  if (!c) return '';
  const id = c.replace(/ orb$/, '');
  return lookup(c) || lookup(TRADE_IDS[c] ?? '') || lookup(c + ' orb') || (FILE_IDS.has(c) ? `icons/ninja/currency-${c}.png` : FILE_IDS.has(id) ? `icons/ninja/currency-${id}.png` : '');
}

// i18n key and minutes for "now" / "N min" / "N h".
export function ageLabel(at: number, now: number): { key: string; n: number } {
  const min = Math.max(0, Math.floor((now - at) / 60_000));
  if (min < 1) return { key: 'treq.age.now', n: 0 };
  if (min < 60) return { key: 'treq.age.min', n: min };
  return { key: 'treq.age.h', n: Math.floor(min / 60) };
}
