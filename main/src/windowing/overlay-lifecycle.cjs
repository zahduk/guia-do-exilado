'use strict';
/**
 * When the in-game overlays (item, price, macros, regex) exist: created when the game gains focus, closed after a while without it.
 */
const shared = require('../app/shared.cjs');
const compareWindow = require('./compare-window.cjs');
const itemWindow = require('./item-window.cjs');
const macroMenu = require('./macro-menu.cjs');
const priceWindow = require('./price-window.cjs');
const regexMenu = require('./regex-menu.cjs');

/**
 * In-game overlays (item, compare, price, macros, regex): kept ready (no delay on hotkey) only while playing.
 * Created when the game gains focus and closed after 3 min without the game (frees ~320 MB for people not playing).
 */
let overlayCoolTimer = null;

let overlaysWarm = false;

function trackGameForOverlays(inGame) {
  if (inGame) {
    if (overlayCoolTimer) clearTimeout(overlayCoolTimer);
    overlayCoolTimer = null;
    if (overlaysWarm) return;
    overlaysWarm = true;
    const hk = shared.config?.hotkeys || {};
    if (hk.macroMenu && macroMenu.macroItems().length && !shared.macroWin) macroMenu.createMacroWindow();
    if (hk.regexMenu && !shared.regexWin) regexMenu.createRegexWindow();
    if (shared.config?.itemInfo?.enabled !== false && !shared.itemWin) itemWindow.createItemWindow();
    if (shared.config?.price?.enabled !== false && !shared.priceWin) priceWindow.createPriceWindow();
  } else if (overlaysWarm && !overlayCoolTimer) {
    overlayCoolTimer = setTimeout(() => {
      overlayCoolTimer = null;
      overlaysWarm = false;
      if (shared.macroWin && !macroMenu.isMacroOpen()) shared.macroWin.destroy();
      if (shared.regexWin && !regexMenu.isRegexOpen()) shared.regexWin.destroy();
      if (shared.itemWin && !itemWindow.isItemVisible()) shared.itemWin.destroy();
      if (shared.compareWin && !compareWindow.isCompareVisible() && !compareWindow.hasPendingCompare()) shared.compareWin.destroy();
      if (shared.priceWin && !priceWindow.isPriceVisible() && !priceWindow.hasPendingPrice()) {
        shared.priceWin.destroy();
        if (shared.priceTipWin) shared.priceTipWin.destroy();
      }
    }, 3 * 60 * 1000);
  }
}

Object.assign(exports, { trackGameForOverlays });
