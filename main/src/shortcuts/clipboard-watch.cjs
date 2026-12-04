'use strict';
/**
 * Notices items copied in the game and sends them to the item window or the price check.
 */
const { clipboard } = require('electron');
const { clipboardSequence, foregroundInfo } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { looksLikeItem } = require('../app/item-text.cjs');
const compareWindow = require('../windowing/compare-window.cjs');
const itemWindow = require('../windowing/item-window.cjs');
const overlays = require('../windowing/overlays.cjs');
const priceWindow = require('../windowing/price-window.cjs');

// Item info
let clipTimer = null;

let lastClip = '';
let lastSeq = null;

/**
 * Game language, detected from the copied item ("Classe do Item:" = Portuguese client). Only switches to Portuguese and only if the player
 * never picked the game language by hand (Settings → Language); whoever prefers English names changes it by hand and it sticks.
 */
function detectGameLanguage(text) {
  if (!/^Classe do Item: /m.test(text)) return;
  const ui = shared.config?.ui || {};
  if (!ui.lang || ui.gameNamesManual || ui.gameNames === 'pt') return; // no language stored yet: let the screen pick the first-launch one
  shared.config.ui = { ...ui, gameNames: 'pt' };
  shared.configStore.write(shared.config);
  overlays.broadcastConfig();
  dlog('idioma do jogo detectado', { gameNames: 'pt' });
}

let clipBusy = false;

async function clipboardTick() {
  if (clipBusy) return;
  clipBusy = true;
  try {
    await clipboardTickInner();
  } catch (err) {
    dlog('erro no item info', String(err && err.stack ? err.stack : err));
  } finally {
    clipBusy = false;
  }
}

/** In Electron 45 reading the clipboard is asynchronous (Promise<string>). */
async function readClipboardText() {
  const t = await clipboard.readText();
  return typeof t === 'string' ? t : '';
}

async function clipboardTickInner() {
  // Detects each new copy by the Windows sequence number (or, without it, by the text changing).
  const seq = clipboardSequence();
  let changed = false;
  let text = null;
  if (Date.now() < shared.suppressClipUntil) {
    lastSeq = seq;
    return;
  }
  // GGG policy (overlays): the clipboard is only read because of a player action in the game.
  // Copies made outside PoE2 (browser, password manager...) are never read, not even to be discarded later.
  const mayRead = () => {
    const fg = foregroundInfo();
    const priceWanted = priceWindow.priceRequested();
    const compareWanted = compareWindow.compareRequested();
    return fg.poeFocused || priceWanted || compareWanted || Date.now() < shared.forceShowUntil || !!process.env.GDE_SNAPSHOT_DIR;
  };
  if (seq !== null) {
    if (seq !== lastSeq) {
      lastSeq = seq;
      if (mayRead()) {
        changed = true;
        text = await readClipboardText();
      }
    }
  } else if (mayRead()) {
    text = await readClipboardText();
    if (text !== lastClip) changed = true;
  }
  if (changed) {
    lastClip = text;
    const isItem = looksLikeItem(text);
    // The game did not copy an item (cursor on an empty spot): do not let the price/compare request pick up some later copy.
    if (!isItem) {
      priceWindow.takePendingPrice();
      compareWindow.takePendingCompare();
    }
    if (isItem) {
      // Focus measured now (not the last second's): the player has just copied in the game.
      const fg = foregroundInfo();
      shared.lastFg = fg;
      const priceWanted = priceWindow.priceRequested();
      const compareWanted = compareWindow.compareRequested();
      const ok = fg.poeFocused || priceWanted || compareWanted || Date.now() < shared.forceShowUntil || !!process.env.GDE_SNAPSHOT_DIR;
      dlog('item copiado', { ok, poeFocused: fg.poeFocused, cls: fg.className, firstLine: text.split(/\r?\n/)[0] });
      if (ok && fg.poeFocused) detectGameLanguage(text);
      if (ok) {
        const pend = priceWindow.takePendingPrice();
        if (pend && Date.now() < pend.until) {
          priceWindow.showPrice(text, pend.locked);
          return;
        }
        const compPend = compareWindow.takePendingCompare();
        if (compPend && Date.now() < compPend.until) {
          void compareWindow.showCompare(text);
          return;
        }
        if (shared.config?.itemInfo?.enabled !== false) {
          itemWindow.showItem(text);
          return;
        }
      }
    }
  }
  itemWindow.autoHideItem();
}

function stopClipboardWatch() {
  if (clipTimer) clearInterval(clipTimer);
}

function startClipboardWatch() {
  const enabled = shared.config?.itemInfo?.enabled !== false || shared.config?.price?.enabled !== false || shared.config?.pob?.enabled !== false;
  if (enabled && !clipTimer) {
    // Does not read the clipboard content when starting (GGG policy: only on a player action in the game). The Windows
    // sequence number is enough to ignore what had been copied before.
    lastClip = '';
    lastSeq = clipboardSequence();
    dlog('item info ligado', { seq: lastSeq });
    clipTimer = setInterval(() => {
      void clipboardTick();
    }, 200);
  } else if (!enabled && clipTimer) {
    clearInterval(clipTimer);
    clipTimer = null;
    itemWindow.hideItem();
  }
}

Object.assign(exports, { clipboardTick, readClipboardText, startClipboardWatch, stopClipboardWatch });
