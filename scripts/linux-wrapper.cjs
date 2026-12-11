'use strict';
// Linux: Electron picks its Ozone backend before any JS runs, so the only reliable way to force XWayland (needed by the
// overlays) is a launcher that passes --ozone-platform=x11 on the command line. The real binary becomes <name>.bin.
// Runs after electron-builder has flipped the fuses on the real binary. GDE_NATIVE_WAYLAND=1 keeps native Wayland.
// Usage: node scripts/linux-wrapper.cjs release/linux-unpacked
const fs = require('node:fs');
const path = require('node:path');

const dir = path.resolve(process.argv[2] || 'release/linux-unpacked');
const name = 'guia-do-exilado';
const bin = path.join(dir, name);
if (fs.existsSync(`${bin}.bin`)) process.exit(0); // already wrapped
fs.renameSync(bin, `${bin}.bin`);
fs.writeFileSync(
  bin,
  `#!/bin/sh
HERE="$(dirname "$(readlink -f "$0")")"
if [ -n "$GDE_NATIVE_WAYLAND" ]; then exec "$HERE/${name}.bin" "$@"; fi
exec "$HERE/${name}.bin" --ozone-platform=x11 "$@"
`,
  { mode: 0o755 },
);
console.log('wrapper ok:', bin);
