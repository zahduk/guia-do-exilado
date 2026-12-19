'use strict';
// GNOME and KDE start Xwayland with -enable-ei-portal: a key sent through XTest then goes to the RemoteDesktop portal and
// is dropped, with no error, until the player allows remote interaction. linux-x11.cjs sends window events there instead.
const fs = require('node:fs');

function xtestBehindPortal(procDir = '/proc') {
  let pids;
  try {
    pids = fs.readdirSync(procDir).filter((n) => /^\d+$/.test(n));
  } catch {
    return false;
  }
  return pids.some((pid) => {
    try {
      const args = fs.readFileSync(`${procDir}/${pid}/cmdline`, 'latin1').split('\0');
      return /(^|\/)Xwayland$/.test(args[0]) && args.includes('-enable-ei-portal');
    } catch {
      return false;
    }
  });
}

module.exports = { xtestBehindPortal };
