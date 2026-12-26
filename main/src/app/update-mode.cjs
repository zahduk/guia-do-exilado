'use strict';
const MODES = ['auto', 'check', 'off'];

// config.updates.mode; a config saved before it existed only has the old on/off switch.
function updateMode(config) {
  const u = config?.updates;
  if (MODES.includes(u?.mode)) return u.mode;
  return u?.autoCheck === false ? 'off' : 'auto';
}

module.exports = { updateMode };
