'use strict';
// Windows does not count a controller as input: the player's own log lines say that someone is playing.

// Measured on a real log: 98% of the map time and 99% of the campaign time has the next line within this.
const GRACE_SEC = 10 * 60;
// Longer than a slow loading screen, which takes no keyboard or mouse either.
const NO_INPUT_SEC = 30;
// The clocks stop at 10 s without input.
const STOPPED_SEC = 10;

const nowSec = () => performance.now() / 1000;

function createPlayClock() {
  let last = null;
  let gone = false;
  return {
    // The player did something in the game; with the keyboard or mouse in use Windows already knows.
    action(systemIdle, now = nowSec()) {
      gone = false;
      if (systemIdle >= NO_INPUT_SEC) last = now;
    },
    // The game turned AFK on, or the player left the character.
    away() {
      gone = true;
    },
    // Seconds without playing.
    idle(systemIdle, now = nowSec()) {
      if (last === null) return systemIdle;
      const since = now - last;
      if (gone) return Math.min(systemIdle, Math.max(STOPPED_SEC, since));
      return since < GRACE_SEC ? 0 : Math.min(systemIdle, since);
    },
  };
}

module.exports = { createPlayClock, GRACE_SEC, play: createPlayClock() };
