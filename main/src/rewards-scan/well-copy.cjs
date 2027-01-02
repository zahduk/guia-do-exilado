'use strict';
// Reading key with the mouse on the item in the Well of Souls: the same press sends one Ctrl+C, so the tiers are those of the real item.
const { screen } = require('electron');
const { modifiersOf, foregroundInfo, gameClientRect, copyItemForPrice, copyItemAfterRelease, cancelCopyAfterRelease, copyDeadline, COPY_WAIT_MS } = require('../app/win32.cjs');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { middleShift } = require('../windowing/ultrawide.cjs');
const clipboardWatch = require('../shortcuts/clipboard-watch.cjs');
const clipRestore = require('../shortcuts/clip-restore.cjs');
const { overWellSlot, isUnrevealed } = require('./scan-parse.cjs');

const POLL_MS = 40;

let pending = null;
let poll = null;

function mouseOnItem() {
  // The Well is in the Abyss only (area ids from the game's log). Without a log the mouse's place decides alone.
  const area = shared.game?.area?.areaId;
  if (area && !/^abyss_/i.test(area)) return false;
  const px = gameClientRect();
  if (!px) return false;
  const p = screen.dipToScreenPoint(screen.getCursorScreenPoint());
  return overWellSlot({ x: p.x - px.x, y: p.y - px.y }, px.width, px.height, middleShift(px.width, px.height));
}

function sendCopy(accel, mine) {
  const wanted = () => pending === mine && foregroundInfo().poeFocused;
  if (!modifiersOf(accel).includes('shift')) {
    copyItemForPrice(accel, false, (r) => dlog(r.cancelled ? 'recompensas: cópia cancelada' : 'recompensas: cópia enviada', { erro: r.error }), wanted);
    return;
  }
  // With Shift the game only copies once the keys are let go.
  mine.copyId = copyItemAfterRelease(accel, () => (mine.until = Date.now() + COPY_WAIT_MS), wanted);
}

function finish(text) {
  const done = pending;
  pending = null;
  clearInterval(poll);
  poll = null;
  done?.resolve(text);
}

// Resolves the item's text, '' when the game copied nothing, or null when the mouse was not on the item (nothing is sent).
function copyWellItem(accel) {
  // Closed with Esc and pressed again: the copy already asked for serves both.
  if (pending) return pending.answer;
  if (!mouseOnItem()) return Promise.resolve(null);
  const now = Date.now();
  const mine = { since: now, until: now + COPY_WAIT_MS, copyId: -1, resolve: null, answer: null };
  mine.answer = new Promise((resolve) => {
    mine.resolve = resolve;
    pending = mine;
    clipRestore.copySaved(() => sendCopy(accel, mine), () => pending === mine);
    poll = setInterval(() => {
      mine.until = copyDeadline(mine, accel);
      if (Date.now() <= mine.until) return void clipboardWatch.clipboardTick();
      dlog('recompensas: o jogo não copiou o item');
      cancelCopyAfterRelease(mine.copyId);
      finish('');
      clipboardWatch.copyWaitEnded();
    }, POLL_MS);
  });
  return mine.answer;
}

const hasPendingWell = () => !!pending;
const wellRequestAge = () => (pending ? Date.now() - pending.since : -1);

// The clipboard watch hands over the copy; false = nobody was waiting for it.
function takeWellCopy(text) {
  if (!pending) return false;
  // The item in the Well still hides a modifier: another one, with the mouse already elsewhere, is the player's own Ctrl+C.
  if (text && !isUnrevealed(text) && !mouseOnItem()) {
    finish('');
    clipRestore.dropSave();
    return false;
  }
  finish(text);
  return true;
}

Object.assign(exports, { copyWellItem, hasPendingWell, wellRequestAge, takeWellCopy });
