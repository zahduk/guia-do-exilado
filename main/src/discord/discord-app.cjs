'use strict';
// The "Application ID" of the app in the Discord Developer Portal comes from the GDE_DISCORD_APP_ID environment
// variable: read when the app runs and, for the installer, when it is built (the "dist" scripts of package.json
// write it into the packaged package.json, since the player's PC has no such variable). Without it the Rich
// Presence option shows as unavailable. It is not a secret: Discord shows it to whoever sees the activity.
const clean = (id) => (typeof id === 'string' && /^\d{17,20}$/.test(id.trim()) ? id.trim() : '');

function readAppId(env = process.env, packaged = require('../../../package.json')) {
  return clean(env.GDE_DISCORD_APP_ID) || clean(packaged.discordAppId);
}

module.exports = { DISCORD_APP_ID: readAppId(), readAppId };
