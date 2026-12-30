'use strict';
const { ipcMain } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { poe2WindowExists } = require('../app/win32.cjs');
const overlays = require('../windowing/overlays.cjs');
const { connectDiscord } = require('./discord-pipe.cjs');
const { RichPresence } = require('./rich-presence.cjs');
const { DISCORD_APP_ID } = require('./discord-app.cjs');

let presence = null;

function registerDiscordIpc() {
  presence = new RichPresence({
    appId: DISCORD_APP_ID,
    connect: connectDiscord,
    enabled: () => shared.config?.discord?.presence === true,
    // null = could not check: the page's own "game not found" still applies.
    gameOpen: () => poe2WindowExists() !== false,
    onStatus: (st) => overlays.send(shared.mainWin, 'discord:status', st),
    log: dlog,
  });
  ipcMain.handle('discord:status', () => presence.status());
  ipcMain.on('discord:presence', (e, raw) => {
    if (e.sender === shared.mainWin?.webContents) presence.set(raw);
  });
}

const discordConfigChanged = () => presence?.update();
const stopDiscord = () => presence?.stop();

module.exports = { registerDiscordIpc, discordConfigChanged, stopDiscord };
