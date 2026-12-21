// Browser preview data: #/rewards?demo=1 (Well of Souls), ?demo=ritual, ?demo=progress, ?demo=items and ?demo=fail.
import type { RewardsScanPayload } from '../../../../ipc/types';
import type { PriceLine } from './rewards-logic';

// Sample prices in Divine Orbs; 400 Exalted Orbs per Divine Orb.
export const DEMO_EX_PER_DIV = 400;
export const DEMO_PRICES: PriceLine[] = [
  { name: 'Divine Orb', div: 1, image: '' },
  { name: 'Chaos Orb', div: 0.012, image: '' },
  { name: 'Orb of Annulment', div: 0.008, image: '' },
  { name: 'Omen of Light', div: 0.16, image: '' },
  { name: "Artificer's Orb", div: 0.0012, image: '' },
];

const W = 1920;
const H = 1080;

const EMPTY = { error: '', imgW: W, imgH: H, lines: [], items: [] };

export function demoRewardsPayload(demo: string): RewardsScanPayload {
  if (demo === 'progress' || demo === 'items') return { ...EMPTY, at: Date.now(), kind: 'progress', step: demo === 'items' ? 'items' : 'read' };
  if (demo === 'fail') return { ...EMPTY, at: Date.now(), kind: 'text' };
  if (demo === 'ritual') {
    const cell = 47;
    const at = (col: number, row: number) => ({ x: 300 + col * cell, y: 250 + row * cell, size: cell });
    return {
      at: Date.now(),
      kind: 'ritual',
      error: '',
      imgW: W,
      imgH: H,
      lines: [{ t: 'Favours Tribute 1,240', x: 520, y: 180, w: 260, h: 24 }],
      items: [
        { name: 'divine orb', cat: 'currency', score: 0.95, ...at(1, 0) },
        { name: 'chaos orb', cat: 'currency', score: 0.93, ...at(2, 0) },
        { name: 'orb of annulment', cat: 'currency', score: 0.9, ...at(5, 1) },
        { name: 'omen of light', cat: 'ritual', score: 0.88, ...at(0, 0) },
        { name: "artificer's orb", cat: 'currency', score: 0.91, ...at(6, 1) },
      ],
    };
  }
  return {
    at: Date.now(),
    kind: 'text',
    error: '',
    imgW: W,
    imgH: H,
    lines: [
      { t: 'The Well of Souls', x: 610, y: 330, w: 220, h: 26 },
      { t: '+92 to maximum Life', x: 590, y: 560, w: 250, h: 22 },
      { t: '+18% to Chaos Resistance', x: 570, y: 620, w: 300, h: 22 },
      { t: '+11 to Dexterity', x: 620, y: 680, w: 200, h: 22 },
    ],
    items: [],
  };
}
