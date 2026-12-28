'use strict';
// Steps of the "Set up stashes" card: one stash at a time, then a check on the trade site after the player changes area.
// Pure: the site, the clipboard and the clock come in, so scripts/test-stash-setup.mjs runs it in plain Node.
const { STASHES, tabCode } = require('./tracked-stash.cjs');

const VERSION = 1;
// The site lists a tab a few seconds after the area change.
const LISTED_MS = 8_000;
const RETRY_MS = 12_000;
const TRIES = 3;
const LAST = STASHES.length - 1;
const ACTIONS = ['copy', 'next', 'skip', 'prev', 'check', 'fix', 'done', 'close'];

const stashNumbers = (v) => (Array.isArray(v) ? [...new Set(v.filter((n) => Number.isInteger(n) && n >= 1 && n <= STASHES.length))] : []);

function cleanSetup(raw) {
  const ok = raw && typeof raw === 'object' && raw.v === VERSION;
  const index = ok && Number.isInteger(raw.index) && raw.index >= 0 && raw.index <= LAST ? raw.index : 0;
  return { v: VERSION, index, skipped: ok ? stashNumbers(raw.skipped) : [], found: ok ? stashNumbers(raw.found) : [] };
}

// `ask(stashes, signal)` -> { listed, error }. `hold(controller)` -> takes the turn to ask the site; its answer gives it back.
// `onFound()`: the card ended after finding something.
function createSetup({ saved, hold, ask, reason, sleep, copy, save, onChange, onFound }) {
  let s = cleanSetup(saved);
  // 'step' | 'travel' (waits for the area change) | 'check' | 'result'
  let phase = 'step';
  let active = false;
  let copied = false;
  let problem = null;
  let check = null;
  let fresh = false;

  const number = () => s.index + 1;
  const expected = () => STASHES.map((_, i) => i + 1).filter((n) => !s.skipped.includes(n));

  function view() {
    return {
      phase,
      index: s.index,
      copied,
      problem,
      stashes: STASHES.map((name, i) => ({ name, code: tabCode(i + 1), status: s.skipped.includes(i + 1) ? 'skipped' : s.found.includes(i + 1) ? 'found' : '' })),
    };
  }

  function changed() {
    save(s);
    onChange();
  }

  function goTo(index) {
    s = { ...s, index };
    phase = 'step';
    copied = false;
    problem = null;
  }

  function leaveStep(skip) {
    const skipped = s.skipped.filter((n) => n !== number());
    s = { ...s, skipped: skip ? [...skipped, number()] : skipped };
    if (s.index < LAST) return goTo(s.index + 1);
    problem = null;
    phase = expected().length ? 'travel' : 'result';
  }

  function stopCheck() {
    check?.abort();
    check = null;
  }

  async function runCheck(tries, firstWait) {
    stopCheck();
    const mine = new AbortController();
    check = mine;
    phase = 'check';
    problem = null;
    s = { ...s, found: [] };
    changed();
    const left = () => expected().filter((n) => !s.found.includes(n));
    const release = await hold(mine);
    let error = null;
    let asked = false;
    try {
      for (let i = 0; i < tries && left().length && !error; i++) {
        const wait = i ? RETRY_MS : firstWait;
        if (wait) await sleep(wait);
        if (check !== mine) return;
        mine.signal.throwIfAborted();
        const r = await ask(left(), mine.signal);
        if (check !== mine) return;
        asked = true;
        error = r.error;
        // Kept at once: closing the card before the last try does not lose it.
        s = { ...s, found: [...s.found, ...r.listed] };
        fresh ||= s.found.length > 0;
        changed();
      }
    } catch (err) {
      if (check !== mine) return;
      error = err;
    } finally {
      release();
    }
    check = null;
    // Another reading took the turn: nothing went wrong, the player checks again.
    problem = error && !mine.signal.aborted ? reason(error) : null;
    phase = asked ? 'result' : 'travel';
    changed();
  }

  function finish() {
    active = false;
    stopCheck();
    if (fresh) onFound();
    fresh = false;
  }

  const act = {
    copy() {
      copied = copy(tabCode(number())) !== false;
    },
    next: () => leaveStep(false),
    skip: () => leaveStep(true),
    prev() {
      stopCheck();
      goTo(phase === 'step' ? Math.max(0, s.index - 1) : LAST);
    },
    fix() {
      const bad = expected().find((n) => !s.found.includes(n));
      goTo((bad ?? 1) - 1);
    },
    done() {
      goTo(0);
      finish();
    },
    close() {
      if (phase === 'result') goTo(0);
      finish();
    },
  };
  const ALLOWED = { step: ['copy', 'next', 'skip', 'prev', 'close'], travel: ['prev', 'check', 'close'], check: ['prev', 'close'], result: ['fix', 'check', 'done', 'close'] };

  return {
    view,
    isActive: () => active,
    open() {
      // Already open: the player only comes back to the game.
      if (active) return;
      active = true;
      goTo(s.index);
      onChange();
    },
    act(action) {
      if (!active || !ALLOWED[phase].includes(action)) return;
      if (action === 'check') return runCheck(1, 0);
      act[action]();
      changed();
    },
    onArea() {
      if (active && phase === 'travel') return runCheck(TRIES, LISTED_MS);
    },
  };
}

module.exports = { ACTIONS, LISTED_MS, RETRY_MS, TRIES, cleanSetup, createSetup };
