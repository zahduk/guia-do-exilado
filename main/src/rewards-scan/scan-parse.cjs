'use strict';
// Which game panel the capture shows and where its parts are. Pure (no Electron). Sizes are fractions of the game height:
// the game scales its panels with the height. Measured on 3840x2160 captures.
// left = where the Remnant's list starts from (the edge, or the end of the black bar). mid = how far a wide screen pushes the
// Ritual and Well windows to the right (middleShift).

// The only part of the picture that is read: from below the app's own pill to the bottom of the panels.
const PANEL = { top: 0.1, bottom: 0.76, right: 1.2 };

// Titles without spaces (the reader splits "FAVOU RS"). The Portuguese ones are a guess until checked with a Portuguese client.
const RITUAL_TITLE = /^(favou?rs|favores)$/;
const TRIBUTE = /\d(tribute|tributo)$/;
const WELL_TITLE = /^\w{0,3}(wellofsouls|po[cç]odasalmas)$/;
const REMNANT_TITLE = /runeshape|combina(tions|coes|ções)/;
// The area name in the corner also says "The Well of Souls": a panel title sits near the panels' middle line.
const TITLE_X = 0.58;
const TITLE_SPREAD = 0.2;

const GRID = { cols: 12, rows: 10, cell: 0.0488, x: 0.2856, y: 0.2472 };
// The item's slot in the Well, from the middle of the title.
const SLOT = { dy: 0.131, w: 0.12, h: 0.21 };
const WELL_WIDTH = 0.5;
// Usual middle of the Well's title, and the box of its options. The item's own tooltip can cover the title.
const WELL_HOME = { x: 0.581, y: 0.207 };
const OPTIONS = { top: 0.45, bottom: 0.69 };
const LIST = { left: 0.02, right: 0.52, top: 0.12, bottom: 0.66 };
// The names of that list alone, without the rune drawings and the scene around the book.
const NAMES = { left: 0.13, right: 0.51, top: 0.13, bottom: 0.68 };
const REWARD = /^\W{0,3}(\d{1,2}|[il|t!])\s?[x×]\s+\S{3}/i;
// Gems have no amount: "Support: Scouring Flame", "Skill Level 20: Grim Pillars" (the colon is often read as another sign).
// The Portuguese order is a guess until checked with a Portuguese client.
const GEM_REWARD = /^(?:.{0,6}\s|\W{0,3})(skill|support|habilidade|refor[cç]o)(\s+(de\s+)?(level|n[ií]vel)\s+\d{1,2})?\s*[^\p{L}\p{N}\s]\s*\p{L}{3}/iu;
const MIN_REWARDS = 2;
// The game aligns the names to the right: they end here (534 to 536 pixels in a real 1080p capture).
const NAMES_END = 0.495;
const OFF_END = 0.01;

const compact = (t) => String(t).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const midX = (l) => l.x + l.w / 2;
const midY = (l) => l.y + l.h / 2;

function panelRegion(imgW, imgH, { left = 0, mid = 0 } = {}) {
  const y = Math.round(PANEL.top * imgH);
  return { x: left, y, width: Math.min(imgW - left, Math.max(left, mid) - left + Math.round(PANEL.right * imgH)), height: Math.min(imgH - y, Math.round((PANEL.bottom - PANEL.top) * imgH)) };
}

function namesRegion(imgW, imgH, left = 0) {
  const x = left + Math.round(NAMES.left * imgH);
  const y = Math.round(NAMES.top * imgH);
  return { x, y, width: Math.min(imgW - x, Math.round((NAMES.right - NAMES.left) * imgH)), height: Math.round((NAMES.bottom - NAMES.top) * imgH) };
}

// Small text loses letters ("1x" read as "IIX"): on a smaller screen the names are read as big as in 4K.
const NAMES_HEIGHT = 2160;
const MAX_ZOOM = 3;
const namesZoom = (imgH) => Math.min(MAX_ZOOM, Math.max(1, NAMES_HEIGHT / imgH));

// A line read in a region enlarged by zoom → pixels of the whole picture.
const toPicture = (l, region, zoom = 1) => ({ ...l, x: Math.round(l.x / zoom) + region.x, y: Math.round(l.y / zoom) + region.y, w: Math.round(l.w / zoom), h: Math.round(l.h / zoom) });

const wellHome = (imgH, mid) => ({ t: '', x: mid + WELL_HOME.x * imgH, y: WELL_HOME.y * imgH, w: 0, h: 0 });

// Is the mouse on the item's slot? p = pixels of the game's inside.
function overWellSlot(p, imgW, imgH, mid = 0) {
  const s = wellSlot(wellHome(imgH, mid), imgW, imgH);
  return !!s && p.x >= s.x && p.x < s.x + s.width && p.y >= s.y && p.y < s.y + s.height;
}

const isReward = (l) => REWARD.test(l.t) || GEM_REWARD.test(l.t);
const rewardCount = (lines) => lines.filter(isReward).length;

const inside = (l, r) => midX(l) >= r.x && midX(l) <= r.x + r.width && midY(l) >= r.y && midY(l) <= r.y + r.height;

// Of two readings of the same list: more rewards wins, then more names (a gem can come without its amount), then the second.
// names = where the second one read: pieces of the title above it do not count.
function betterList(first, again, names) {
  if (again.kind !== 'remnant') return first;
  const count = (r) => r.lines.filter((l) => inside(l, names)).length;
  const gain = rewardCount(again.lines) - rewardCount(first.lines) || count(again) - count(first);
  return gain >= 0 ? again : first;
}

// lines in pixels of the whole game picture. onItem = the item was just copied: its tooltip is open, so only the options' box counts.
// titled = another reading of the same picture saw the Remnant's title, so one reward is enough.
function classifyScreen(lines, imgH, { left = 0, mid = 0, titled = false } = {}, onItem = false) {
  const list = Array.isArray(lines) ? lines : [];
  const title = (re) => list.find((l) => re.test(compact(l.t)) && Math.abs((midX(l) - mid) / imgH - TITLE_X) < TITLE_SPREAD) || null;
  const ritual = title(RITUAL_TITLE);
  if (ritual || title(TRIBUTE)) return { kind: 'ritual', header: ritual, lines: [] };
  const well = title(WELL_TITLE);
  if (onItem) {
    const header = well || wellHome(imgH, mid);
    return { kind: 'well', header, lines: wellLines(list, header, imgH).filter((l) => midY(l) > OPTIONS.top * imgH && midY(l) < OPTIONS.bottom * imgH) };
  }
  if (well) return { kind: 'well', header: well, lines: wellLines(list, well, imgH) };
  const inList = list.filter((l) => l.x - left >= LIST.left * imgH && l.x + l.w - left <= LIST.right * imgH && midY(l) >= LIST.top * imgH && midY(l) <= LIST.bottom * imgH);
  const named = titled || list.some((l) => REMNANT_TITLE.test(compact(l.t)) && midX(l) - left < LIST.right * imgH);
  const rewards = inList.filter(isReward);
  // The chat is drawn over the list's lower part: a lone line only counts in line with the names.
  const inLine = (named ? inList : rewards).some((l) => Math.abs((l.x + l.w - left) / imgH - NAMES_END) <= OFF_END);
  if (inLine || rewards.length >= (named ? 1 : MIN_REWARDS)) return { kind: 'remnant', header: null, lines: inList, titled: named };
  return { kind: 'none', header: null, lines: [], titled: named };
}

// Text of the options only: under the title and centred on it.
function wellLines(list, title, imgH) {
  const cx = midX(title);
  return list.filter((l) => l !== title && l.y > title.y + title.h && Math.abs(midX(l) - cx) < 0.04 * imgH && l.w < WELL_WIDTH * imgH);
}

// Reward grid of the Ritual window: always at its own place. The background drags the title's box (up to 0.2 cells in real captures)
// and the icons only bear 0.05. The config can move it (experimental.json "ritualGrid").
function ritualGrid(imgW, imgH, custom, mid = 0) {
  const cell = (custom?.cellFrac || GRID.cell) * imgH;
  return { x: custom?.left ? custom.left * imgW : mid + GRID.x * imgH, y: (custom?.top || GRID.y) * imgH, cell, cols: GRID.cols, rows: GRID.rows };
}

function wellSlot(header, imgW, imgH) {
  const width = Math.round(SLOT.w * imgH);
  const height = Math.round(SLOT.h * imgH);
  const x = Math.round(midX(header) - width / 2);
  const y = Math.round(midY(header) + SLOT.dy * imgH - height / 2);
  return x >= 0 && y >= 0 && x + width <= imgW && y + height <= imgH ? { x, y, width, height } : null;
}

// What the overlay page gets: a step while reading (kind progress), then the result or the error.
function rewardsPayload(fields) {
  return { at: Date.now(), kind: 'error', error: '', imgW: 1, imgH: 1, lines: [], items: [], ...fields };
}

// Written by the game while the item's desecrated modifier is still hidden.
const UNREVEALED = /^(?:Desecrated (?:Prefix|Suffix)|(?:Prefixo|Sufixo) Profanado)\s*$/m;
const isUnrevealed = (text) => UNREVEALED.test(String(text || ''));

module.exports = { panelRegion, namesRegion, namesZoom, toPicture, classifyScreen, betterList, ritualGrid, wellSlot, overWellSlot, isUnrevealed, rewardsPayload };
