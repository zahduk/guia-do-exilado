// Ritual prices, where the Well summary goes and the steps of one screen reading. Pure: no Angular.
import type { RewardsScanItem, RewardsScanLine, RewardsScanPayload, RewardsScanStep } from '../../../../ipc/types';

export type RollSpot = 'top' | 'mid' | 'low';

export const rollSpot = (roll: number): RollSpot => (roll >= 0.75 ? 'top' : roll < 0.34 ? 'low' : 'mid');

export interface PriceLine {
  name: string;
  // In Divine Orbs (poe.ninja's unit).
  div: number;
  image: string;
}

export interface RitualRow {
  item: RewardsScanItem;
  name: string;
  div: number | null;
  ex: number | null;
  hot: boolean;
  image: string;
}

// poe.ninja page names, keyed by the lower-case icon file prefix.
const NINJA_PAGES = ['Currency', 'Fragments', 'Abyss', 'UncutGems', 'LineageSupportGems', 'Essences', 'SoulCores', 'Idols', 'Runes', 'Ritual', 'Expedition', 'Delirium', 'Breach', 'Verisium'];

export function pagesFor(items: readonly RewardsScanItem[]): string[] {
  const wanted = new Set(items.map((i) => i.cat));
  return NINJA_PAGES.filter((p) => wanted.has(p.toLowerCase()));
}

// Most valuable first; null prices last. exPerDiv = Exalted Orbs per Divine Orb.
export function ritualRows(items: readonly RewardsScanItem[], prices: ReadonlyMap<string, PriceLine>, exPerDiv: number | null, minEx: number): RitualRow[] {
  return items
    .map((item) => {
      const p = prices.get(item.name.toLowerCase());
      const div = p ? p.div : null;
      const ex = div !== null && exPerDiv ? div * exPerDiv : null;
      return { item, name: p?.name ?? titleCase(item.name), div, ex, hot: ex !== null && ex >= minEx, image: p?.image ?? '' };
    })
    .sort((a, b) => (b.div ?? -1) - (a.div ?? -1));
}

// Fallback name when poe.ninja has no line: "orb of annulment" → "Orb of Annulment".
const SMALL = new Set(['of', 'the', 'to', 'a']);
const titleCase = (s: string): string => s.split(' ').map((w, i) => (i && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');

// Fractions of the game picture, for placing labels at any window size.
export function frac(x: number, total: number): number {
  return total > 0 ? Math.max(0, Math.min(1, x / total)) : 0;
}

// Where the Well summary goes, in percent of the game: right above the Well options, as wide as them.
export interface CardBox {
  left: number;
  width: number;
  top: number | null;
  bottom: number | null;
}

// Room the card needs, as a fraction of the game height (it grows upward from its bottom edge).
const CARD_HEIGHT = 0.1;
const CARD_MIN_WIDTH = 0.22;
const EDGE = 0.01;

// opts = the boxes of the options; header = the window title, when known.
export function wellCardBox(opts: readonly Omit<RewardsScanLine, 't'>[], header: RewardsScanLine | undefined, imgW: number, imgH: number): CardBox | null {
  if (!opts.length || imgW <= 0 || imgH <= 0) return null;
  const lineH = header?.h ?? Math.min(...opts.map((l) => l.h));
  const block = header ? [...opts, header] : opts;
  const x1 = Math.min(...block.map((l) => l.x)) - lineH;
  const x2 = Math.max(...block.map((l) => l.x + l.w)) + lineH;
  const y1 = Math.min(...block.map((l) => l.y));
  const y2 = Math.max(...opts.map((l) => l.y + l.h));
  const edgeX = EDGE * imgW;
  const edgeY = EDGE * imgH;
  const width = Math.min(imgW - 2 * edgeX, Math.max(x2 - x1, CARD_MIN_WIDTH * imgW));
  const left = Math.max(edgeX, Math.min(imgW - edgeX - width, (x1 + x2) / 2 - width / 2));
  const need = CARD_HEIGHT * imgH + lineH;
  const pctX = (v: number) => (v / imgW) * 100;
  const pctY = (v: number) => (v / imgH) * 100;
  const box = { left: pctX(left), width: pctX(width) };
  if (y1 - need >= edgeY) return { ...box, top: null, bottom: pctY(imgH - (y1 - lineH)) };
  if (y2 + need <= imgH - edgeY) return { ...box, top: pctY(y2 + lineH), bottom: null };
  return { ...box, top: EDGE * 100, bottom: null };
}

// Ritual list: beside the window, from the top of its reward grid. Sizes are fractions of the game height.
const RITUAL_FRAME = 0.035;
const RITUAL_WIDTH = 0.25;

export function ritualCardBox(grid: RewardsScanPayload['grid'], imgW: number, imgH: number): { left: number; top: number; width: number } | null {
  if (!grid || imgW <= 0 || imgH <= 0) return null;
  const width = Math.min(RITUAL_WIDTH * imgH, imgW);
  const left = Math.min(grid.x + grid.cols * grid.cell + RITUAL_FRAME * imgH, imgW - width);
  return { left: frac(left, imgW) * 100, top: frac(grid.y, imgH) * 100, width: frac(width, imgW) * 100 };
}

// Steps of the pill shown while one key press is being read.
export type StepState = 'done' | 'on' | 'todo';

export interface StepView {
  key: string;
  state: StepState;
}

export function progressSteps(step: RewardsScanStep): StepView[] {
  const reading = step === 'read';
  const last = step === 'items' ? 'rscan.step.items' : step === 'tiers' ? 'rscan.step.tiers' : 'rscan.step.result';
  return [
    { key: 'rscan.step.capture', state: 'done' },
    { key: reading ? 'rscan.step.reading' : 'rscan.step.read', state: reading ? 'on' : 'done' },
    { key: last, state: reading ? 'todo' : 'on' },
  ];
}

// Message key of a failed reading; capture/no-engine/failed come from the app, the rest from the OCR helper.
export function failKey(kind: string, error: string): string {
  if (kind === 'none') return 'rscan.nothing';
  // The window was found, but nothing in it could be read.
  if (kind !== 'error') return 'rscan.err.failed';
  if (error === 'capture') return 'rscan.err.capture';
  if (error === 'no-engine') return 'rscan.err.noOcr';
  if (error === 'failed') return 'rscan.err.failed';
  return 'rscan.err.ocr';
}
