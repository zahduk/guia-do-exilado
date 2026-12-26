'use strict';
// The menus never take focus (the click goes to the game), so blur never fires: the mouse buttons are polled instead.
const { screen } = require('electron');
const { isKeyDown } = require('../app/win32.cjs');

const TICK_MS = 60;
/** A click right after opening does not count. */
const GRACE_MS = 300;
// On a quick pull of a card the mouse can be out before the page says it was pressed.
const PULL_WAIT_MS = 250;
const VK_LBUTTON = 0x01;
const VK_RBUTTON = 0x02;

// Tells a click outside a window from a pull that began in it. `check` answers 'outside', 'wait' (too soon to tell) or ''.
function createPressWatch(down = false) {
  let wasDown = down;
  let wasInside = false;
  let press = null;
  return {
    sync(isDown) {
      wasDown = isDown;
      wasInside = false;
      press = null;
    },
    check(isDown, inside) {
      if (isDown && !wasDown) press = { at: Date.now(), outside: !inside, near: inside || wasInside };
      wasDown = isDown;
      wasInside = inside;
      if (!press) return '';
      if (press.near && isDown && Date.now() - press.at <= PULL_WAIT_MS) return inside ? '' : 'wait';
      const { outside } = press;
      press = null;
      return outside ? 'outside' : '';
    },
  };
}

// `onOutside` answers false to go on watching.
function watchClickOutside(getWin, onOutside) {
  const startedAt = Date.now();
  // A button already held when the menu opened only counts after it is released.
  const presses = createPressWatch(isKeyDown(VK_LBUTTON) || isKeyDown(VK_RBUTTON));
  const timer = setInterval(() => {
    const win = getWin();
    if (!win || win.isDestroyed() || !win.isVisible()) return stop();
    const down = isKeyDown(VK_LBUTTON) || isKeyDown(VK_RBUTTON);
    const p = screen.getCursorScreenPoint();
    const b = win.getBounds();
    const inside = p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
    if (presses.check(down, inside) !== 'outside' || Date.now() - startedAt < GRACE_MS) return;
    if (onOutside() !== false) stop();
  }, TICK_MS);
  function stop() {
    clearInterval(timer);
  }
  return stop;
}

Object.assign(exports, { createPressWatch, watchClickOutside });
