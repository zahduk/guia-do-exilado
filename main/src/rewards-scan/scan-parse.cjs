'use strict';
// Which game panel the capture shows, from the recognised text. Pure (no Electron).

// English from the game; the Portuguese words are a guess until checked with a Portuguese client.
const RITUAL_HEADER = /\b(tribute|favou?rs|tributo|favores)\b/i;
// Default search area below the Ritual header, in game heights (calibration: experimental.json "ritualGrid").
const RITUAL_HALF_WIDTH = 0.48;
const RITUAL_DEPTH = 0.62;
// Item cell side as a fraction of the game height; a few sizes are tried until the real one is measured in game.
const CELL_FRACS = [0.034, 0.039, 0.044, 0.049];

function classifyScreen(lines) {
  const list = Array.isArray(lines) ? lines : [];
  const header = list.filter((l) => RITUAL_HEADER.test(l.t)).sort((a, b) => a.y - b.y)[0];
  return header ? { kind: 'ritual', header } : { kind: 'text', header: null };
}

// Pixels of the captured game image.
function ritualRegion(header, imgW, imgH, grid) {
  if (grid && grid.top && grid.height) {
    const left = grid.left ?? 0;
    const width = grid.width ?? 1 - left;
    return { x: left * imgW, y: grid.top * imgH, w: width * imgW, h: grid.height * imgH };
  }
  const cx = header ? header.x + header.w / 2 : imgW / 2;
  const top = header ? header.y + header.h * 1.5 : imgH * 0.15;
  const half = RITUAL_HALF_WIDTH * imgH;
  return { x: cx - half, y: top, w: half * 2, h: RITUAL_DEPTH * imgH };
}

function cellSizes(imgH, grid) {
  const fracs = grid && grid.cellFrac ? [grid.cellFrac] : CELL_FRACS;
  return fracs.map((f) => Math.round(f * imgH));
}

// What the overlay page gets: a step while reading (kind progress), then the result or the error.
function rewardsPayload(fields) {
  return { at: Date.now(), kind: 'error', error: '', imgW: 1, imgH: 1, lines: [], items: [], ...fields };
}

module.exports = { classifyScreen, ritualRegion, cellSizes, rewardsPayload };
