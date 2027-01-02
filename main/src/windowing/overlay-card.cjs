'use strict';
// A card over the game that tells its own size (castles, live search, trade requests, Build do guia, layouts, runes):
// its size on screen, where it goes, the corner that resizes it and the drag that moves it.
const { kindZoom } = require('./zoom.cjs');
const overlayDrag = require('./overlay-drag.cjs');
const { createCardResize } = require('./overlay-resize.cjs');

// `kind`: the config section with the saved place. `sizeKind`: the name of its size, when it is another.
// `state`: { visible, width, height }, the size being the page's own, before the zoom.
// `firstPlace(size)`: puts the card where it opens until the player moves it. `scrolls`: what does not fit the screen scrolls inside.
function createOverlayCard(kind, { sizeKind = kind, getWin, state, min, max, firstPlace, scrolls = false }) {
  const windowSize = () => {
    const z = kindZoom(sizeKind);
    return { width: Math.round(state.width * z), height: Math.round(state.height * z) };
  };

  function place() {
    const size = windowSize();
    const saved = overlayDrag.savedPos(kind);
    if (saved) getWin().setBounds(overlayDrag.clampToScreen(saved.x, saved.y, size.width, size.height));
    else firstPlace(size);
  }

  const savePlace = (b) => overlayDrag.savePos(kind, b);
  const resize = createCardResize(sizeKind, { getWin, size: windowSize, onResized: savePlace, scrolls });
  const drag = overlayDrag.createWindowDrag({
    getWin,
    onMoved: (b) => {
      savePlace(b);
      resize.sendSide();
    },
  });

  const clamp = (value, now) => Math.max(min, Math.min(max, Math.round(Number(value) || now)));

  // The page measured itself. true = the card is on screen and was placed again.
  function setPageSize(width, height) {
    state.width = clamp(width, state.width);
    state.height = clamp(height, state.height);
    const win = getWin();
    if (!win || win.isDestroyed() || drag.isDragging() || resize.refit()) return false;
    if (state.visible) place();
    else {
      const b = win.getBounds();
      win.setBounds({ x: b.x, y: b.y, ...windowSize() });
    }
    return state.visible;
  }

  return { windowSize, place, resize, drag, setPageSize };
}

module.exports = { createOverlayCard };
