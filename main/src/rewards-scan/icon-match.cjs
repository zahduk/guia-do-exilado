'use strict';
// Finds known item art (the app's own poe.ninja icons) inside a captured image. Pure: raw BGRA buffers in, hits out.

// Window side in pixels after shrinking one game cell to it.
const N = 12;
// Coarse side: N / COARSE_STEP blocks per side for the quick first pass.
const COARSE_STEP = 3;
const C = N / COARSE_STEP;
const STRIDE = 2;
// An empty cell is flat background.
const MIN_STD = 9;
const COARSE_MIN = 0.72;
const COARSE_KEEP = 4;
const FINE_MIN = 0.82;
// Hits closer than this many cells are the same item.
const SAME_ITEM = 0.6;
// Cell background behind transparent icon pixels (dark stash cell).
const CELL_BG = [22, 18, 16];

// Mean-free, unit-length; null when the patch is nearly flat.
function normalize(vec, minStd = 0) {
  let mean = 0;
  for (let i = 0; i < vec.length; i++) mean += vec[i];
  mean /= vec.length;
  let ss = 0;
  for (let i = 0; i < vec.length; i++) {
    vec[i] -= mean;
    ss += vec[i] * vec[i];
  }
  const std = Math.sqrt(ss / vec.length);
  if (!(std > minStd) || ss === 0) return null;
  const inv = 1 / Math.sqrt(ss);
  for (let i = 0; i < vec.length; i++) vec[i] *= inv;
  return vec;
}

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

// RGB box-average of an N x N grid into C x C (same layout: [r, g, b] per pixel, row by row).
function coarseOf(fine) {
  const out = new Float32Array(C * C * 3);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const o = (((y / COARSE_STEP) | 0) * C + ((x / COARSE_STEP) | 0)) * 3;
      const i = (y * N + x) * 3;
      out[o] += fine[i];
      out[o + 1] += fine[i + 1];
      out[o + 2] += fine[i + 2];
    }
  return out;
}

// BGRA (optionally premultiplied) → RGB composited on the cell colour, shrunk to N x N.
function iconFeature(bgra, w, h, premultiplied = true) {
  const fine = new Float32Array(N * N * 3);
  const count = new Float32Array(N * N);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = bgra[i + 3] / 255;
      const mix = (c, bg) => (premultiplied ? c : c * a) + (1 - a) * bg;
      const cell = ((y * N / h) | 0) * N + ((x * N / w) | 0);
      fine[cell * 3] += mix(bgra[i + 2], CELL_BG[0]);
      fine[cell * 3 + 1] += mix(bgra[i + 1], CELL_BG[1]);
      fine[cell * 3 + 2] += mix(bgra[i], CELL_BG[2]);
      count[cell]++;
    }
  for (let c = 0; c < N * N; c++) for (let k = 0; k < 3; k++) fine[c * 3 + k] /= count[c] || 1;
  const coarse = normalize(coarseOf(fine));
  const fineN = normalize(fine);
  return coarse && fineN ? { fine: fineN, coarse } : null;
}

// Region of a BGRA image shrunk so one cell (cellPx) becomes N pixels; RGB floats.
function shrinkRegion(bgra, imgW, region, cellPx) {
  const k = N / cellPx;
  const dw = Math.max(1, Math.floor(region.w * k));
  const dh = Math.max(1, Math.floor(region.h * k));
  const out = new Float32Array(dw * dh * 3);
  const cnt = new Float32Array(dw * dh);
  for (let y = 0; y < region.h; y++) {
    const ty = Math.min(dh - 1, (y * k) | 0);
    for (let x = 0; x < region.w; x++) {
      const tx = Math.min(dw - 1, (x * k) | 0);
      const i = ((region.y + y) * imgW + region.x + x) * 4;
      const o = ty * dw + tx;
      out[o * 3] += bgra[i + 2];
      out[o * 3 + 1] += bgra[i + 1];
      out[o * 3 + 2] += bgra[i];
      cnt[o]++;
    }
  }
  for (let o = 0; o < dw * dh; o++) for (let c = 0; c < 3; c++) out[o * 3 + c] /= cnt[o] || 1;
  return { px: out, w: dw, h: dh, k };
}

function windowAt(img, x0, y0) {
  const fine = new Float32Array(N * N * 3);
  for (let y = 0; y < N; y++) {
    const src = ((y0 + y) * img.w + x0) * 3;
    fine.set(img.px.subarray(src, src + N * 3), y * N * 3);
  }
  return fine;
}

// Two-pass correlation: a cheap 4x4 pass picks a few candidates, the 12x12 pass decides.
function matchWindow(fineRaw, templates) {
  const coarseRaw = coarseOf(fineRaw);
  // Flat background is rejected before the template loop (most of the region).
  const fine = normalize(fineRaw, MIN_STD);
  const coarse = fine && normalize(coarseRaw);
  if (!coarse || !fine) return null;
  const top = [];
  for (let t = 0; t < templates.length; t++) {
    const s = dot(coarse, templates[t].coarse);
    if (s < COARSE_MIN) continue;
    top.push([s, t]);
  }
  if (!top.length) return null;
  top.sort((a, b) => b[0] - a[0]);
  let best = null;
  for (const [, t] of top.slice(0, COARSE_KEEP)) {
    const s = dot(fine, templates[t].fine);
    if (s >= FINE_MIN && (!best || s > best.score)) best = { t, score: s };
  }
  return best;
}

// Hits in image pixels: { name, cat, score, x, y, size }. cellSizes = candidate cell sides in pixels.
function findIcons(bgra, imgW, imgH, region, cellSizes, templates) {
  const r = clampRegion(region, imgW, imgH);
  if (!r || !templates.length) return [];
  const hits = [];
  for (const cellPx of cellSizes) {
    if (!(cellPx >= N)) continue;
    const img = shrinkRegion(bgra, imgW, r, cellPx);
    for (let y = 0; y + N <= img.h; y += STRIDE)
      for (let x = 0; x + N <= img.w; x += STRIDE) {
        const m = matchWindow(windowAt(img, x, y), templates);
        if (!m) continue;
        const tpl = templates[m.t];
        hits.push({ name: tpl.name, cat: tpl.cat, score: m.score, x: r.x + x / img.k, y: r.y + y / img.k, size: cellPx });
      }
  }
  return keepBest(hits);
}

// Non-maximum suppression: one hit per item spot, the best score wins.
function keepBest(hits) {
  const out = [];
  for (const h of [...hits].sort((a, b) => b.score - a.score)) {
    const near = out.some((o) => Math.abs(o.x - h.x) < SAME_ITEM * Math.max(o.size, h.size) && Math.abs(o.y - h.y) < SAME_ITEM * Math.max(o.size, h.size));
    if (!near) out.push({ ...h, x: Math.round(h.x), y: Math.round(h.y), size: Math.round(h.size), score: Math.round(h.score * 1000) / 1000 });
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

function clampRegion(region, w, h) {
  const x = Math.max(0, Math.round(region.x));
  const y = Math.max(0, Math.round(region.y));
  const rw = Math.min(w - x, Math.round(region.w));
  const rh = Math.min(h - y, Math.round(region.h));
  return rw > N && rh > N ? { x, y, w: rw, h: rh } : null;
}

module.exports = { findIcons, iconFeature, keepBest };
