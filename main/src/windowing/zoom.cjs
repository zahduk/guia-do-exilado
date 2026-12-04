'use strict';
/**
 * Size of the windows and text of each overlay.
 */
const { screen } = require('electron');
const shared = require('../app/shared.cjs');

/**
 * Overlays (HUD, item info, macros) scale with screen height, like Exile-UI:
 * 1080p = 100%, 1440p ≈ 133%, 4K ≈ 200%; the player can still adjust it in Settings → HUD.
 */
const BASE_SCALE = 0.8;

function overlayZoom() {
  const { bounds } = screen.getPrimaryDisplay();
  const user = Number(shared.config?.hud?.scale) || 1;
  // Size 100% is what used to be 80%: BASE_SCALE makes the default smaller (author's request).
  return Math.max(0.4, Math.min(3, (bounds.height / 1080) * BASE_SCALE * user));
}

const BASE_HUD = { width: 440, height: 300 };

function hudSize() {
  const z = overlayZoom();
  return { width: Math.round(BASE_HUD.width * z), height: Math.round(BASE_HUD.height * z) };
}

/** Item/waystone popup: 30% smaller than the other overlays (players' request). */
const ITEM_SCALE = 0.7;

function itemZoom() {
  return overlayZoom() * ITEM_SCALE;
}

function itemWidth() {
  return Math.round(600 * itemZoom());
}

/** Quick regex menu: a bit smaller than the other overlays (compact dimensions). */
function regexZoom() {
  return overlayZoom() * 0.95;
}

/** Quick menus (regex and macros) share size and look. */
function regexWidth() {
  return Math.round(400 * regexZoom());
}

function macroWidth() {
  return regexWidth();
}

/** Price window: a bit smaller than the other overlays (it has a lot of content). */
function priceZoom() {
  // Font ~7% larger (text is small in game); the width in design px shrinks by the same ratio.
  return overlayZoom() * PRICE_FONT_BOOST;
}

const PRICE_FONT_BOOST = 1.07;

function priceWidth() {
  // Real window ~13% narrower than the old one (575 → 500 of the old zoom), then 16% more (420), then +5% (441): in design px, 441 / boost.
  return Math.round((441 / PRICE_FONT_BOOST) * priceZoom());
}

/** PoB2 comparison overlay zoom and width. */
function compareZoom() {
  return overlayZoom() * 0.9;
}

function compareWidth() {
  return Math.round(440 * compareZoom());
}

/** Text size of the main window (Settings → Language and text). */
function appZoom() {
  return Math.max(0.8, Math.min(1.6, Number(shared.config?.ui?.appScale) || 1.1));
}

function applyZoom(win) {
  if (win && !win.isDestroyed()) win.webContents.setZoomFactor(win === shared.itemWin ? itemZoom() : win === shared.compareWin ? compareZoom() : win === shared.priceWin || win === shared.priceTipWin ? priceZoom() : win === shared.regexWin || win === shared.macroWin ? regexZoom() : overlayZoom());
}

Object.assign(exports, { appZoom, hudSize, applyZoom, overlayZoom, itemWidth, priceWidth, priceZoom, compareZoom, compareWidth, macroWidth, regexWidth, itemZoom });
