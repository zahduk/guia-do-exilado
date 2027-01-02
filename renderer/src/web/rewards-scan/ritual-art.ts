// Names the uniques in the Ritual window by comparing each reward with the app's own unique art. The compare part is pure.
import type { RewardsScanItem, RewardsScanPicture } from '../../../../ipc/types';
import { correlation } from './well-art';

// Pixels per inventory cell when comparing.
export const CELL = 14;
// The art comes in two sizes per cell.
const ART_CELLS = [106, 78];
const MIN_ALPHA = 140;
// The smallest art, Serpent's Egg, has 22.
const MIN_PIXELS = 20;
// Real captures: right uniques score 0.80 or more with a lead of 0.20; wrong ones top at 0.63 with 0.06.
const MIN_SCORE = 0.7;
const MIN_LEAD = 0.1;
// Pieces of a bigger unique score under 0.80 as a small one; right uniques next to an unnamed reward, 0.85 or more.
const SURE_SCORE = 0.83;
// Icons far off in the straight view do not get near by moving.
const FIRST_LOOK = 0.3;
const SHORTLIST = 8;
// Stack number, seal and ornaments cover these corners, in cells.
const CORNER = 0.34;
const EDGE = 0.07;
const NUDGES = [-0.04, 0, 0.04];

export interface UniqueArt {
  name: string;
  url: string;
  // Size in cells, and how far from the left of its place the drawing starts (narrow staves sit in the middle of two columns).
  w: number;
  h: number;
  place: number;
  dx: number;
  // Greys of the art's own pixels and of the whole box, with the pixels each one uses.
  art: Float32Array;
  artAt: Uint16Array;
  box: Float32Array;
  boxAt: Uint16Array;
}

export const cellsOf = (w: number, h: number): [number, number] => {
  const side = ART_CELLS.find((s) => w % s <= 4 && h % s <= 8) ?? ART_CELLS[0];
  return [Math.max(1, Math.round(w / side)), Math.max(1, Math.round(h / side))];
};

const grey = (px: ArrayLike<number>, i: number): number => 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];

const covered = (k: number, w: number, h: number): boolean => {
  const x = ((k % (w * CELL)) + 0.5) / CELL;
  const y = (Math.floor(k / (w * CELL)) + 0.5) / CELL;
  if (x < EDGE || y < EDGE || x > w - EDGE || y > h - EDGE) return true;
  return (x < CORNER && y < CORNER) || (x > w - CORNER && y > h - CORNER);
};

// rgba = the art at CELL pixels per cell. Null when too little of it would show.
export function uniqueArt(name: string, url: string, rgba: ArrayLike<number>, w: number, h: number): UniqueArt[] {
  const boxAt: number[] = [];
  const artAt: number[] = [];
  for (let k = 0; k < w * h * CELL * CELL; k++) {
    if (covered(k, w, h)) continue;
    boxAt.push(k);
    if (rgba[k * 4 + 3] > MIN_ALPHA) artAt.push(k);
  }
  if (artAt.length < MIN_PIXELS) return [];
  // The slot behind the art is almost black.
  const over = (k: number): number => (grey(rgba, k * 4) * rgba[k * 4 + 3]) / 255;
  const art = { name, url, w, h, place: w, dx: 0, art: Float32Array.from(artAt, over), artAt: Uint16Array.from(artAt), box: Float32Array.from(boxAt, over), boxAt: Uint16Array.from(boxAt) };
  return w === 1 && h === 4 ? [art, { ...art, place: 2, dx: 0.5 }] : [art];
}

// Greys of one area of the picture, w x h cells, averaged down to CELL pixels per cell. x and y in cells.
function view(pic: RewardsScanPicture, x: number, y: number, w: number, h: number): Float32Array {
  const cell = pic.w / pic.cols;
  const step = cell / CELL;
  const out = new Float32Array(w * h * CELL * CELL);
  for (let r = 0; r < h * CELL; r++)
    for (let c = 0; c < w * CELL; c++) {
      const x0 = Math.round(x * cell + c * step);
      const y0 = Math.round(y * cell + r * step);
      const n = Math.max(1, Math.round(step));
      let sum = 0;
      let count = 0;
      for (let b = y0; b < y0 + n; b++)
        for (let a = x0; a < x0 + n; a++) {
          if (a < 0 || b < 0 || a >= pic.w || b >= pic.h) continue;
          const i = (b * pic.w + a) * 4;
          sum += 0.114 * pic.bgra[i] + 0.587 * pic.bgra[i + 1] + 0.299 * pic.bgra[i + 2];
          count++;
        }
      out[r * w * CELL + c] = count ? sum / count : 0;
    }
  return out;
}

const pick = (v: Float32Array, at: Uint16Array): Float32Array => Float32Array.from(at, (k) => v[k]);
const scoreOf = (t: UniqueArt, v: Float32Array): number => (correlation(t.art, pick(v, t.artAt)) + correlation(t.box, pick(v, t.boxAt))) / 2;

// Real captures: three quarters of an empty cell stay under 8 of 255; a taken one has the slot's blue or the item over it.
const BLUE = 12;
const MIN_BLUE = 0.12;
const LIT = 24;
const MIN_LIT = 0.25;
export function takenCells(pic: RewardsScanPicture): Set<number> {
  const cell = pic.w / pic.cols;
  const out = new Set<number>();
  for (let c = 0; c < pic.cols; c++)
    for (let r = 0; r < pic.rows; r++) {
      let blue = 0;
      let lit = 0;
      let all = 0;
      for (let y = Math.ceil((r + 0.1) * cell); y < (r + 0.9) * cell; y += 2)
        for (let x = Math.ceil((c + 0.1) * cell); x < (c + 0.9) * cell; x += 2) {
          const i = (y * pic.w + x) * 4;
          all++;
          const warm = Math.max(pic.bgra[i + 1], pic.bgra[i + 2]);
          if (pic.bgra[i] - warm > BLUE) blue++;
          if (Math.max(warm, pic.bgra[i]) > LIT) lit++;
        }
      if (blue >= all * MIN_BLUE || lit >= all * MIN_LIT) out.add(c * pic.rows + r);
    }
  return out;
}

export interface UniqueHit {
  // Position and size in cells. art = null: something is there, but it was not recognised.
  c: number;
  r: number;
  w: number;
  h: number;
  art: UniqueArt | null;
  score: number;
}

function bestAt(pic: RewardsScanPicture, arts: readonly UniqueArt[], c: number, r: number, free: (c: number, r: number) => boolean): UniqueHit | null {
  const fits = new Map<string, boolean>();
  const fit = (t: UniqueArt): boolean => {
    const key = `${t.place}x${t.h}`;
    const known = fits.get(key);
    if (known !== undefined) return known;
    let ok = true;
    for (let x = 0; x < t.place && ok; x++) for (let y = 0; y < t.h && ok; y++) ok = free(c + x, r + y);
    fits.set(key, ok);
    return ok;
  };
  const views = new Map<string, Float32Array>();
  const seen = (t: UniqueArt, nx: number, ny: number): Float32Array => {
    const key = `${t.w}x${t.h}+${t.dx}|${nx}|${ny}`;
    const v = views.get(key) ?? view(pic, c + t.dx + nx, r + ny, t.w, t.h);
    views.set(key, v);
    return v;
  };
  const first = arts
    .filter(fit)
    .map((t) => ({ t, score: scoreOf(t, seen(t, 0, 0)) }))
    .filter((x) => x.score >= FIRST_LOOK)
    .sort((a, b) => b.score - a.score)
    .slice(0, SHORTLIST)
    .map(({ t }) => ({ t, score: Math.max(...NUDGES.flatMap((nx) => NUDGES.map((ny) => scoreOf(t, seen(t, nx, ny))))) }))
    .sort((a, b) => b.score - a.score);
  const best = first[0];
  const next = first.find((x) => x.t.url !== best?.t.url)?.score ?? 0;
  if (!best || best.score < MIN_SCORE) return null;
  // Look-alikes keep their place without a name, or a smaller art would be tried inside them.
  return { c, r, w: best.t.place, h: best.t.h, art: best.score - next >= MIN_LEAD ? best.t : null, score: best.score };
}

// The game fills the grid column by column, so the first free taken cell is an item's top left. known = cells already named (Omens).
export function findUniques(pic: RewardsScanPicture, arts: readonly UniqueArt[], known: readonly { c: number; r: number }[]): UniqueHit[] {
  const id = (c: number, r: number): number => c * pic.rows + r;
  const taken = takenCells(pic);
  for (const k of known) taken.delete(id(k.c, k.r));
  const free = (c: number, r: number): boolean => c < pic.cols && r < pic.rows && taken.has(id(c, r));
  const hits: UniqueHit[] = [];
  for (let c = 0; c < pic.cols; c++)
    for (let r = 0; r < pic.rows; r++) {
      const hit = free(c, r) ? bestAt(pic, arts, c, r, free) : null;
      if (!hit) continue;
      for (let x = 0; x < hit.w; x++) for (let y = 0; y < hit.h; y++) taken.delete(id(c + x, r + y));
      hits.push(hit);
    }
  return [...explained(hits, taken, arts, pic.rows), ...leftOver(taken, pic.rows)];
}

const idsOf = (c: number, r: number, w: number, h: number, rows: number): number[] => Array.from({ length: w * h }, (_, i) => (c + (i % w)) * rows + r + Math.floor(i / w));

// A small art can match a piece of a bigger unique the app has no art for: with the rest of such a place unnamed, its cells go back to taken.
function explained(hits: readonly UniqueHit[], taken: Set<number>, arts: readonly UniqueArt[], rows: number): UniqueHit[] {
  const sizes = [...new Map(arts.map((t) => [`${t.place}x${t.h}`, { w: t.place, h: t.h }])).values()];
  let left = [...hits];
  for (;;) {
    const part = left.find((h) => h.art && h.score < SURE_SCORE && inBigger(h, taken, sizes, rows));
    if (!part) return left;
    for (const k of idsOf(part.c, part.r, part.w, part.h, rows)) taken.add(k);
    left = left.filter((h) => h !== part);
  }
}

function inBigger(hit: UniqueHit, taken: ReadonlySet<number>, sizes: readonly { w: number; h: number }[], rows: number): boolean {
  const own = new Set(idsOf(hit.c, hit.r, hit.w, hit.h, rows));
  for (const { w, h } of sizes) {
    if (w < hit.w || h < hit.h || w * h === hit.w * hit.h) continue;
    for (let c = Math.max(0, hit.c + hit.w - w); c <= hit.c; c++)
      for (let r = Math.max(0, hit.r + hit.h - h); r <= Math.min(hit.r, rows - h); r++) if (idsOf(c, r, w, h, rows).every((k) => own.has(k) || taken.has(k))) return true;
  }
  return false;
}

// Touching cells nobody named count as one unknown reward.
function leftOver(taken: Set<number>, rows: number): UniqueHit[] {
  const out: UniqueHit[] = [];
  for (const start of [...taken].sort((a, b) => a - b)) {
    if (!taken.delete(start)) continue;
    const group = [start];
    for (const k of group) {
      const near = [k - rows, k + rows, ...(k % rows ? [k - 1] : []), ...((k + 1) % rows ? [k + 1] : [])];
      for (const n of near) if (taken.delete(n)) group.push(n);
    }
    const cs = group.map((k) => Math.floor(k / rows));
    const rs = group.map((k) => k % rows);
    const [c, r] = [Math.min(...cs), Math.min(...rs)];
    out.push({ c, r, w: Math.max(...cs) - c + 1, h: Math.max(...rs) - r + 1, art: null, score: 0 });
  }
  return out;
}

// Hits in pixels of the whole game picture, as the Omens come.
export const toItems = (hits: readonly UniqueHit[], grid: { x: number; y: number; cell: number }): RewardsScanItem[] =>
  hits.map((h) => ({
    name: h.art?.name ?? '',
    cat: h.art ? 'unique' : '',
    score: h.score,
    x: grid.x + h.c * grid.cell,
    y: grid.y + h.r * grid.cell,
    size: grid.cell,
    w: h.w * grid.cell,
    h: h.h * grid.cell,
    art: h.art?.url,
  }));

// Chromium shrinks an <img> by this much before drawing it this small: the scores above were measured on that drawing.
const SHRINK = 4;

// Bitmaps, closed one by one: as <img> the 500 pictures stayed in memory at full size (about 190 MB) while the app was open.
async function loadArt(name: string, url: string): Promise<UniqueArt[]> {
  try {
    const full = await createImageBitmap(await (await fetch(url)).blob());
    const [w, h] = cellsOf(full.width, full.height);
    const small = await createImageBitmap(full, { resizeWidth: Math.floor(full.width / SHRINK), resizeHeight: Math.floor(full.height / SHRINK), resizeQuality: 'medium' });
    full.close();
    const g = new OffscreenCanvas(w * CELL, h * CELL).getContext('2d', { willReadFrequently: true });
    g?.drawImage(small, 0, 0, w * CELL, h * CELL);
    small.close();
    return g ? uniqueArt(name, url, g.getImageData(0, 0, w * CELL, h * CELL).data, w, h) : [];
  } catch {
    return [];
  }
}

const BATCH = 24;
let arts: Promise<UniqueArt[]> | null = null;

// Every unique, once per window; a failed load is tried again next time.
export function uniqueArts(): Promise<UniqueArt[]> {
  arts ??= (async () => {
    const r = await fetch('data/unique-icons.json');
    if (!r.ok) throw new Error(String(r.status));
    const names = Object.entries(((await r.json()) as { names?: Record<string, string> }).names ?? {});
    const out: UniqueArt[] = [];
    for (let i = 0; i < names.length; i += BATCH) out.push(...(await Promise.all(names.slice(i, i + BATCH).map(([n, u]) => loadArt(n, u)))).flat());
    return out;
  })().catch(() => {
    arts = null;
    return [];
  });
  return arts;
}
