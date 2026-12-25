// Test-only Path of Building folder: only the files the app looks for, with the smallest content that still says what they are.
import fs from 'node:fs';
import path from 'node:path';

const REPO = 'https://raw.githubusercontent.com/PathOfBuildingCommunity/';
const NEEDED = ['Modules/Main.lua', 'Modules/Build.lua', 'Data/ModItem.lua'];

export function writeFiles(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return dir;
}

export const manifest = (version, repo = 'PathOfBuilding-PoE2') =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<PoBVersion>\n\t<Version number="${version}" platform="win32" branch="master" />\n\t<Source part="program" url="${REPO}${repo}/{branch}/src/" />\n</PoBVersion>\n`;

/** `source`: a developer checkout (program in src/, DLLs in runtime/); `game`: 1 for Path of Building of the first game. */
export function makePob(dir, { version = '0.28.1', source = false, game = 2, files = {} } = {}) {
  const program = source ? 'src/' : '';
  const runtime = source ? 'runtime/' : '';
  const names = ['Launch.lua', ...NEEDED].map((n) => program + n).concat(['lua51.dll', 'lua/xml.lua'].map((n) => runtime + n));
  if (!source) names.push(game === 2 ? 'Path of Building-PoE2.exe' : 'Path of Building.exe');
  return writeFiles(dir, { ...Object.fromEntries(names.map((n) => [n, ''])), 'manifest.xml': manifest(version, game === 2 ? undefined : 'PathOfBuilding'), ...files });
}
