'use strict';
// Language of the game's names. The game was seen in Portuguese (a copied item, a line of its log): the names follow.
const shared = require('./shared.cjs');
const { dlog } = require('./debug-log.cjs');
const overlays = require('../windowing/overlays.cjs');

// Only switches to Portuguese, and only if the player never picked the game language by hand.
function gameIsPortuguese() {
  const ui = shared.config?.ui || {};
  if (!ui.lang || ui.gameNamesManual || ui.gameNames === 'pt') return; // no language stored yet: let the screen pick the first-launch one
  shared.config.ui = { ...ui, gameNames: 'pt' };
  shared.configStore.write(shared.config);
  overlays.broadcastConfig();
  dlog('idioma do jogo detectado', { gameNames: 'pt' });
}

module.exports = { gameIsPortuguese };
