'use strict';
// When the reading key was last pressed: the reader only waits ready for who uses it. In a file of its own: the page writes state.json whole.
const { app } = require('electron');
const { dlog } = require('../app/debug-log.cjs');
const { JsonStore } = require('../host-files/store.cjs');

const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_READY_DAYS = 14;

let store = null;
let last = 0;

function setLast(at) {
  last = at;
  void store.save({ last });
}

function load() {
  if (store) return;
  store = new JsonStore(app.getPath('userData'), 'rewards-use', (p) => dlog('recompensas: problema no arquivo do último uso', { kind: p.kind }));
  const saved = store.read()?.last;
  // No file yet, or a clock that went back: the two weeks start now.
  if (Number.isSafeInteger(saved) && saved > 0 && saved <= Date.now()) last = saved;
  else setLast(Date.now());
}

function usedLately() {
  load();
  return Date.now() - last < KEEP_READY_DAYS * DAY_MS;
}

// At most one write a day.
function noteUse() {
  load();
  if (Date.now() - last >= DAY_MS) setLast(Date.now());
}

module.exports = { usedLately, noteUse };
