// Well of Souls: the options read from the screen and their tiers for the class of the item in the Well. Pure: no Angular.
import type { RewardsScanLine } from '../../../../ipc/types';
import { editDistance, inside, lineKey, lineValues, rollOf, slotsOf, type TierInfo } from '../item-check/mod-tiers';
import type { ClassMods } from '../item-check/mod-tiers-data';

// Lines closer than this many line heights belong to the same option (a modifier with two effects).
const SAME_OPTION = 1.9;
// The button under the options and the like: nearly every option has a number.
const hasNumber = (o: WellOption): boolean => lineValues(o.text).length > 0;

// Middle of the window and of its three options, in game heights (real captures, 720 to 2160 lines high).
const MIDDLE = 0.5815;
const PLACES = [0.4928, 0.5678, 0.6427];
// Whole lines stay within 0.002 of the middle: a lost number or word moves them more.
const OFF_MIDDLE = 0.004;
// The game's Portuguese text for spell damage starts with a blank character, which moves the visible part to the right.
const BLANK_START = /^\+?\d+% de dano m.gico$/i;
const BLANK_HALF = 0.013;
// Half of a two-line option sits 0.009 from the option's place.
const OFF_PLACE = 0.005;

// left = how far a wide screen moves the Well's window to the right.
export interface WellPlace {
  imgH: number;
  left: number;
}

export interface WellOption {
  // Lines joined by '\n', as in the Craft data.
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

// Tiers of flat damage overlap: `low` is the lowest tier the same numbers also fit.
export interface FitTier extends TierInfo {
  low?: number;
}

// The tier goes from tier to tierMax: ranges that overlap, or classes that disagree (sure = false).
export interface WellTier extends TierInfo {
  tierMax: number;
  sure: boolean;
}

export interface WellChoice {
  option: WellOption;
  info: WellTier;
  rank: number;
}

// One entry per option (null = this class cannot have it).
export interface ClassFit {
  slug: string;
  art: string[];
  tiers: (FitTier | null)[];
}

const BAD_PERCENT = '(\\d)\\s?(?:96|°/[o0]|[o0]/[o0]|[o0][.,]6)';
// What the game only writes next to a percentage.
const AFTER_PERCENT = [
  '(?:increased|reduced|more|less|chance|faster|slower|of)\\b',
  'to\\s+(?:critical|quality|.*\\bresistances?)\\b',
  'd[ao]s?\\s',
  'de\\s+(?:chance|redução|resistência|aumento|dano mágico)',
  'ao bônus',
  'à (?:chance|qualidade|resistência(?!-))',
  'a todas',
  'maior|mais rápido',
].join('|');
const PERCENT_BEFORE = new RegExp(`${BAD_PERCENT}(?=\\s+(?:${AFTER_PERCENT}))`, 'gi');
// "aumentada em 54%"
const PERCENT_AFTER = new RegExp(`(?<=\\sem\\s+\\d*)${BAD_PERCENT}(?![\\d%])`, 'gi');

// The reader takes "%" for "96" now and then: "1796 increased", "+1796 to Fire Resistance".
export function fixPercent(text: string): string {
  return text
    .replace(PERCENT_BEFORE, '$1%')
    .replace(PERCENT_AFTER, '$1%');
}

// The game's small capitals make "G" look like "C".
const fixLetters = (text: string): string => text.replace(/\bDAMACE\b/g, 'DAMAGE');

const middleOf = (l: RewardsScanLine): number => l.x + l.w / 2;

// The middle most lines share; when no two agree, the usual one.
function sharedMiddle(lines: readonly RewardsScanLine[], { imgH, left }: WellPlace): number {
  const near = (x: number): number => lines.filter((l) => Math.abs(middleOf(l) - x) < OFF_MIDDLE * imgH).length;
  const best = lines.map(middleOf).sort((a, b) => near(b) - near(a))[0];
  return near(best) > 1 ? best : left + MIDDLE * imgH;
}

// With place, only whole options come back, with a number or not: half of one can read like another modifier.
export function wellOptions(lines: readonly RewardsScanLine[], place?: WellPlace): WellOption[] {
  const options = joinLines(lines);
  if (!place) return options.map((o) => o.option).filter(hasNumber);
  const middle = sharedMiddle(options.filter((o) => hasNumber(o.option)).flatMap((o) => o.lines), place);
  const centred = (l: RewardsScanLine): boolean => {
    const off = (middleOf(l) - middle) / place.imgH;
    return off > -OFF_MIDDLE && off < (BLANK_START.test(fixPercent(l.t)) ? BLANK_HALF : OFF_MIDDLE);
  };
  const whole = ({ lines: own }: OptionLines): boolean => {
    const last = own[own.length - 1];
    const y = (own[0].y + own[0].h / 2 + last.y + last.h / 2) / 2;
    return own.every(centred) && PLACES.some((p) => Math.abs(y - p * place.imgH) < OFF_PLACE * place.imgH);
  };
  return options.filter(whole).map((o) => o.option);
}

interface OptionLines {
  option: WellOption;
  lines: RewardsScanLine[];
}

function joinLines(lines: readonly RewardsScanLine[]): OptionLines[] {
  const out: OptionLines[] = [];
  for (const l of [...lines].sort((a, b) => a.y - b.y)) {
    const text = fixLetters(fixPercent(l.t));
    const last = out[out.length - 1];
    const above = last?.lines[last.lines.length - 1];
    if (above && l.y - above.y < SAME_OPTION * Math.max(l.h, above.h)) {
      const prev = last.option;
      const x = Math.min(prev.x, l.x);
      const option = { text: prev.text + '\n' + text, x, y: prev.y, w: Math.max(prev.x + prev.w, l.x + l.w) - x, h: l.y + l.h - prev.y };
      out[out.length - 1] = { option, lines: [...last.lines, l] };
    } else out.push({ option: { text, x: l.x, y: l.y, w: l.w, h: l.h }, lines: [l] });
  }
  return out;
}

type Row = ClassMods['rows'][number];
const ladderOf = (r: Row): string => `${r.fam}|${r.gen}|${r.own ? 1 : 0}`;
const rowText = (r: Row, lang: 'en' | 'pt'): string => (lang === 'pt' && r.pt ? r.pt : r.en);

// "# seta adicional" and "# setas adicionais" give the same one.
const singular = (key: string): string => key.replace(/(?:is|[ls])(?=\s|$)/g, '');

// Modifiers of the class by the shape of their text, numbers left out.
function rowsByKey(rows: readonly Row[], lang: 'en' | 'pt'): Map<string, Row[]> {
  const map = new Map<string, Row[]>();
  const add = (k: string, r: Row): void => {
    const list = map.get(k);
    if (list) list.push(r);
    else map.set(k, [r]);
  };
  // Portuguese writes the tier of 1 in the singular: both texts lead to the whole ladder.
  const texts = new Map<string, Set<string>>();
  const ladder = (r: Row, k: string): string => `${ladderOf(r)}|${singular(k)}`;
  for (const r of rows) {
    const k = lineKey(rowText(r, lang));
    texts.set(ladder(r, k), (texts.get(ladder(r, k)) ?? new Set()).add(k));
  }
  for (const r of rows) for (const k of texts.get(ladder(r, lineKey(rowText(r, lang)))) ?? []) add(k, r);
  return map;
}

const FUZZY_SHARE = 0.12;
const MIN_LETTERS = 6;

// The known text closest to what was read. Two equally close: no answer.
function nearestKey(known: ReadonlyMap<string, unknown>, key: string): string | null {
  if (known.has(key)) return key;
  if (key.replace(/[^a-z]/g, '').length < MIN_LETTERS) return null;
  let best = { k: '', d: Math.floor(key.length * FUZZY_SHARE) + 1, tie: true };
  for (const k of known.keys()) {
    const d = editDistance(key, k, best.d);
    if (d < best.d) best = { k, d, tie: false };
    else if (d === best.d) best.tie = true;
  }
  return best.tie ? null : best.k;
}

// Each number of the line with the letters that touch it: "l#%" is not "#%".
const NUMBER_WORDS = /(?:(?<=^|\s)(\p{L}) )?(\S*#\S*)(?: (\p{L}%?)(?=\s|$))?/gu;
const aroundNumbers = (key: string): string =>
  [...key.normalize('NFD').matchAll(NUMBER_WORDS)].map((m) => [m[1], m[2], m[3]].map((w) => (w ?? '').replace(/[^\p{L}#]/gu, '')).join(' ')).join('|');

const SIGNED = /\+?\([^()]*\d\)|[+-]?\d+(?:\.\d+)?/g;
// "+31" read as "431" fits another tier: the sign the game writes there is missing.
function plusReadAsFour(text: string, known: string): boolean {
  const slots = known.match(SIGNED) ?? [];
  return (text.match(SIGNED) ?? []).some((n, i) => /^4\d/.test(n) && slots[i]?.startsWith('+'));
}

function tierIn(byKey: ReadonlyMap<string, Row[]>, key: string | null, text: string, lang: 'en' | 'pt'): FitTier | null {
  const rows = byKey.get(key ?? '') ?? [];
  if (!rows.length || plusReadAsFour(text, rowText(rows[0], lang))) return null;
  const values = lineValues(text).map(Math.abs);
  if (!values.length) return null;
  let best: FitTier | null = null;
  for (const fam of new Set(rows.map(ladderOf))) {
    const steps = new Map<number, Row>();
    for (const r of rows) if (ladderOf(r) === fam && !steps.has(r.lvl)) steps.set(r.lvl, r);
    const ladder = [...steps.values()].sort((a, b) => b.lvl - a.lvl).map((r) => slotsOf(rowText(r, lang)));
    const fit = ladder.flatMap((ranges, i) => (ranges.length === values.length && ranges.every((r, k) => inside(values[k], r)) ? [i] : []));
    if (!fit.length) continue;
    const info = { ...tierInfo(ladder, fit[0], values, PAIR.test(text)), low: fit[fit.length - 1] + 1 };
    // Two ladders hold the value: the span covers both.
    const low = Math.max(info.low, best?.low ?? 0);
    best = { ...(!best || info.tier < best.tier ? info : best), low };
  }
  return best;
}

// "Adds 1 to 81": the second number is the one that matters.
const PAIR = /^\D*\d+ (to|a) \d/i;

function tierInfo(ladder: [number, number][][], at: number, values: number[], pair: boolean): TierInfo {
  const ranges = ladder[at];
  const rolls = ranges.flatMap((r, i) => (r[0] !== r[1] ? [rollOf(values[i], r[0], r[1])] : []));
  const main = pair ? 1 : Math.max(0, ranges.findIndex((r) => r[0] !== r[1]));
  const roll = rolls.length ? rolls.reduce((s, x) => s + x, 0) / rolls.length : 1;
  return { tier: at + 1, tiers: ladder.length, min: ranges[main][0], max: ranges[main][1], value: values[main], roll };
}

// Classes that can have the most of these options together (all of them, when the text was read right). known = where the text is looked up.
// The options of one item are all prefixes or all suffixes, with other tiers on each side: each side of a class counts on its own.
export function classFits(options: readonly WellOption[], classes: readonly ClassMods[], lang: 'en' | 'pt', known = classes): ClassFit[] {
  const sides = classes.flatMap((c) => [...new Set(c.rows.map((r) => r.gen))].map((gen) => ({ slug: c.slug, art: c.art, rows: c.rows.filter((r) => r.gen === gen) })));
  const maps = sides.map((c) => rowsByKey(c.rows, lang));
  // The closest text among all classes: one class alone would take "Charm Effect Duration" for "Flask Effect Duration".
  const all = new Map((known === classes ? maps : known.map((c) => rowsByKey(c.rows, lang))).flatMap((m) => [...m]));
  const reads = options.map(({ text }) => {
    const read = lineKey(text);
    const key = nearestKey(all, read);
    return { text, key: key && aroundNumbers(key) === aroundNumbers(read) ? key : null };
  });
  const fits = sides.map((c, i) => ({ slug: c.slug, art: c.art, tiers: reads.map((r) => tierIn(maps[i], r.key, r.text, lang)) }));
  const count = (f: ClassFit): number => f.tiers.filter(Boolean).length;
  const most = Math.max(0, ...fits.map(count));
  return most ? fits.filter((f) => count(f) === most) : [];
}

// Options that are modifiers without a number ("Corrupted Blood cannot be inflicted on you"): read right, but with no tier to show.
export function plainOptions(options: readonly WellOption[], classes: readonly ClassMods[], lang: 'en' | 'pt'): number {
  const plain = options.filter((o) => !hasNumber(o));
  if (!plain.length) return 0;
  const all = new Map(classes.flatMap((c) => [...rowsByKey(c.rows, lang)]));
  return plain.filter((o) => nearestKey(all, lineKey(o.text))?.includes('#') === false).length;
}

const sameTier = (a: TierInfo | null, b: TierInfo | null): boolean => a?.tier === b?.tier && a?.tiers === b?.tiers && a?.min === b?.min && a?.max === b?.max;

// True when the class still matters: the classes left give different tiers.
export const classesDisagree = (fits: readonly ClassFit[]): boolean => fits.some((f) => f.tiers.some((t, i) => !sameTier(t, fits[0].tiers[i])));

// Highest tier first, then the better roll. With classes that disagree the tier becomes a span and counts as its worst end.
export function wellChoices(options: readonly WellOption[], fits: readonly ClassFit[]): WellChoice[] {
  const found = options.flatMap((option, i) => {
    const infos = fits.flatMap((f) => f.tiers[i] ?? []).sort((a, b) => a.tier - b.tier || a.tiers - b.tiers);
    if (!infos.length) return [];
    return [{ option, info: { ...infos[0], tierMax: Math.max(...infos.map((t) => t.low ?? t.tier)), sure: fits.every((f) => sameTier(f.tiers[i], infos[0])) } }];
  });
  return found.sort((a, b) => a.info.tierMax - b.info.tierMax || b.info.roll - a.info.roll || a.option.y - b.option.y).map((c, i) => ({ ...c, rank: i + 1 }));
}

// The Well always offers three options. The best one is only named when no unread or uncertain one could beat it. choices = wellChoices' order.
export function bestChoice(choices: readonly WellChoice[]): WellChoice | null {
  const [first, ...rest] = choices;
  if (choices.length < PLACES.length || choices.some((c) => !c.info.sure)) return null;
  const single = (t: WellTier): boolean => t.tier === t.tierMax;
  const beats = (t: WellTier): boolean => first.info.tierMax < t.tier || (single(first.info) && single(t) && first.info.tier === t.tier);
  return rest.every((c) => beats(c.info)) ? first : null;
}

// The three options were read and no class has any of them: another reading would not help.
export const nobodyHas = (options: readonly WellOption[], fits: readonly ClassFit[]): boolean => options.length === PLACES.length && !fits.length;

// What to ask of the player, '' for nothing. With item set the mouse was already on it: asking for that again would not help. plain = plainOptions.
export function askKey(choices: readonly WellChoice[], item: string | undefined, plain = 0): string {
  if (choices.some((c) => !c.info.sure)) return item === undefined ? 'rscan.hover' : 'rscan.noCopy';
  return choices.length + plain < PLACES.length ? 'rscan.unread' : '';
}
