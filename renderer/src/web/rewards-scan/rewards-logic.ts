// Ritual prices and Well of Souls choices from one screen reading. Pure: no Angular.
import type { RewardsScanItem, RewardsScanLine, RewardsScanStep } from '../../../../ipc/types';
import { choiceScore, closestKey, lineKey, lineValues, lookupLine, type TierIndex, type TierInfo } from '../item-check/mod-tiers';

// The Well offers three; a few more covers a tooltip line read by mistake.
const MAX_CHOICES = 6;

export interface WellChoice {
  line: RewardsScanLine;
  text: string;
  info: TierInfo;
  score: number;
  rank: number;
}

// Lines that read like an item modifier with a known tier table, best first.
export function wellChoices(lines: readonly RewardsScanLine[], index: TierIndex): WellChoice[] {
  const found: Omit<WellChoice, 'rank'>[] = [];
  for (const line of lines) {
    if (!lineValues(line.t).length) continue;
    const key = closestKey(index, lineKey(line.t));
    const info = key ? lookupLine(index, line.t, key) : null;
    if (info) found.push({ line, text: line.t, info, score: choiceScore(info) });
  }
  return found
    .sort((a, b) => b.score - a.score || a.line.y - b.line.y)
    .slice(0, MAX_CHOICES)
    .map((c, i) => ({ ...c, rank: i + 1 }));
}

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

// English from the game; the Portuguese title is a guess until checked with a Portuguese client.
const WELL_HEADER = /\bwell of souls\b|\bpo[çc]o das almas\b/i;
// Room the card needs, as a fraction of the game height (it grows upward from its bottom edge).
const CARD_HEIGHT = 0.1;
const CARD_MIN_WIDTH = 0.22;
const EDGE = 0.01;

export function wellCardBox(lines: readonly RewardsScanLine[], choices: readonly WellChoice[], imgW: number, imgH: number): CardBox | null {
  if (!choices.length || imgW <= 0 || imgH <= 0) return null;
  const opts = choices.map((c) => c.line);
  const lineH = Math.max(...opts.map((l) => l.h), 1);
  const firstY = Math.min(...opts.map((l) => l.y));
  const header = lines.find((l) => WELL_HEADER.test(l.t) && l.y < firstY);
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
  if (kind !== 'error') return 'rscan.nothing';
  if (error === 'capture') return 'rscan.err.capture';
  if (error === 'no-engine') return 'rscan.err.noOcr';
  if (error === 'failed') return 'rscan.err.failed';
  return 'rscan.err.ocr';
}
