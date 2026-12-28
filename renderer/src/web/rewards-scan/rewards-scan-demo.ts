// Browser preview data: #/rewards?demo=1 (Well of Souls), ?demo=doubt (Well, class not certain), ?demo=ritual, ?demo=remnant, ?demo=progress, ?demo=items and ?demo=fail.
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
  { name: 'Exalted Orb', div: 0.0025, image: '' },
  { name: "Arcanist's Etcher", div: 0.0004, image: '' },
  { name: 'Omen of the Ancients', div: 0.022, image: '' },
  { name: 'Cracklecreep', div: 0.0032, image: '' },
  { name: 'Northpaw', div: 0.0033, image: '' },
  { name: "Obern's Bastion", div: 0.003, image: '' },
  { name: 'The Blood Thorn', div: 0.0009, image: '' },
];
// gemKey → Divine.
export const DEMO_GEMS: [string, number][] = [
  ['conductive runes|20', 0.006],
  ['scouring flame|', 0.2],
];

const W = 1920;
const H = 1080;

const EMPTY = { error: '', imgW: W, imgH: H, lines: [], items: [] };

export function demoRewardsPayload(demo: string): RewardsScanPayload {
  if (demo === 'progress' || demo === 'items') return { ...EMPTY, at: Date.now(), kind: 'progress', step: demo === 'items' ? 'items' : 'read' };
  if (demo === 'fail') return { ...EMPTY, at: Date.now(), kind: 'none' };
  if (demo === 'remnant') {
    const texts = ["6x Arcanist's Etcher", 'Ix Divine Orb', '3x Exalted Orb', '2x Chaos Orb', 'Skill Level 20: Conductive Runes', 'Support: Scouring Flame'];
    return { ...EMPTY, at: Date.now(), kind: 'remnant', lines: texts.map((t, i) => ({ t, x: 330, y: 160 + i * 48, w: 190, h: 20 })) };
  }
  if (demo === 'ritual') {
    const cell = 52.7;
    const at = (col: number, row: number) => ({ x: 308 + col * cell, y: 267 + row * cell, size: cell });
    return {
      at: Date.now(),
      kind: 'ritual',
      error: '',
      imgW: W,
      imgH: H,
      lines: [],
      grid: { x: 308, y: 267, cell, cols: 12, rows: 10 },
      items: [
        { name: 'omen of light', cat: 'ritual', score: 0.88, ...at(0, 0) },
        { name: 'omen of the ancients', cat: 'ritual', score: 0.88, ...at(0, 1) },
        { name: 'cracklecreep', cat: 'unique', score: 0.9, ...at(0, 2), w: cell, h: cell, art: 'icons/uniques/Rings_Cracklecreep.webp' },
        { name: 'northpaw', cat: 'unique', score: 0.9, ...at(0, 3), w: cell * 2, h: cell * 2, art: 'icons/uniques/Armours_Gloves_Northpaw.webp' },
        { name: "obern's bastion", cat: 'unique', score: 0.9, ...at(0, 5), w: cell * 2, h: cell * 2, art: 'icons/uniques/Armours_Boots_ObernsBastion.webp' },
        { name: 'the blood thorn', cat: 'unique', score: 0.9, ...at(2, 0), w: cell * 2, h: cell * 4, art: 'icons/uniques/Weapons_TwoHandWeapons_WarStaves_TheBloodThorn.webp' },
        { name: '', cat: '', score: 0, ...at(0, 7) },
      ],
    };
  }
  if (demo === 'doubt') {
    const texts = ['97% INCREASED ENERGY SHIELD', '+48 TO MAXIMUM ENERGY SHIELD'];
    return { ...EMPTY, at: Date.now(), kind: 'well', lines: texts.map((t, i) => ({ t, x: 497, y: 524 + i * 81, w: 260, h: 15 })) };
  }
  return {
    at: Date.now(),
    kind: 'well',
    error: '',
    imgW: W,
    imgH: H,
    lines: [
      { t: '+58 TO MAXIMUM ENERGY SHIELD', x: 492, y: 524, w: 271, h: 15 },
      { t: '1796 INCREASED RARITY OF ITEMS FOUND', x: 466, y: 605, w: 325, h: 15 },
      { t: '37% INCREASED ENERGY SHIELD', x: 501, y: 675, w: 253, h: 15 },
      { t: '+28 TO MAXIMUM MANA', x: 528, y: 697, w: 199, h: 14 },
      { t: 'CONFIRM', x: 588, y: 756, w: 79, h: 11 },
    ],
    header: { t: 'THE WELL OF SOULS', x: 554, y: 215, w: 146, h: 16 },
    items: [],
  };
}
