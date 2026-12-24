// The price note of an item for sale ("Note: ~b/o 10 divine") is searched like any other line, so no token may hit it.
const CURRENCIES = [
  'divine', 'exalted', 'chaos', 'regal', 'annul', 'vaal', 'alch', 'chance', 'aug', 'transmute', 'mirror', 'gcp',
  'greater-exalted', 'perfect-exalted', 'greater-chaos', 'perfect-chaos', 'greater-regal', 'perfect-regal',
];
const notes = (label: string): string[] => ['~b/o', '~price'].flatMap((kind) => CURRENCIES.map((c) => `${label}: ${kind} # ${c}`));

/** "#" marks the number, as in the modifier lines. */
export const PRICE_NOTES = { en: notes('note'), pt: notes('nota') };
