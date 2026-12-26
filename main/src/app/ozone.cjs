'use strict';
// Native Wayland ignores window positions and global shortcuts, and the game itself runs under XWayland.
// Electron picks the platform before any of our code runs (an appended switch reaches only the child processes and
// crashes the GPU one), so the process replaces itself with the switch on its real command line. A switch
// already given on the command line wins.
const { app } = require('electron');

const wanted = process.platform === 'linux' ? process.env.GDE_OZONE_PLATFORM || (process.env.DISPLAY ? 'x11' : '') : '';
const given = process.argv.some((a) => a.startsWith('--ozone-platform='));
if (wanted && !given && app.commandLine.getSwitchValue('ozone-platform') !== wanted && typeof process.execve === 'function') {
  try {
    // Same pid, nothing left waiting, and an AppImage keeps its mount.
    process.execve(process.execPath, [process.execPath, ...process.argv.slice(1), '--ozone-platform=' + wanted], process.env);
  } catch {
    /* stays on the platform Electron picked */
  }
}
