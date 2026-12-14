import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'main', 'src');
const load = (rel) => require(path.join(SRC, rel));

let passed = 0;
const test = async (name, fn) => { await fn(); passed += 1; console.log('ok -', name); };

await test('1. every win32.cjs export exists on darwin.cjs', () => {
  const winSrc = fs.readFileSync(path.join(SRC, 'app', 'win32.cjs'), 'utf8');
  const m = winSrc.match(/module\.exports\s*=\s*\{([^}]+)\}/);
  assert.ok(m, 'win32.cjs module.exports block found');
  const names = m[1].split(',').map((s) => s.trim()).filter(Boolean);
  const darwin = load(path.join('app', 'darwin.cjs'));
  assert.ok(names.length >= 25, `expected >= 25 win32 exports, got ${names.length}`);
  for (const name of names) {
    assert.ok(name in darwin, `darwin.cjs is missing export "${name}"`);
  }
});

await test('2. darwin platform module reports an available, non-elevated backend', () => {
  if (process.platform !== 'darwin') return;
  const win32 = load(path.join('app', 'win32.cjs'));
  assert.equal(win32.available, true);
  assert.equal(win32.foregroundInfo().available, true);
  assert.equal(win32.foregroundGameElevated(), false);
  assert.ok(win32.keyRepeatDelayMs() > 0);
  assert.equal(win32.vkOf('C'), 0x43);
  assert.deepEqual(win32.modifiersOf('Ctrl+Alt+D'), ['ctrl', 'alt']);
  assert.equal(win32.matchGameWindow({ title: 'Path of Exile 2', ownerName: 'Path of Exile 2', bundleId: 'com.grindinggear.pathofexile2' }), true);
  assert.equal(win32.matchGameWindow({ title: 'Path of Exile 2', ownerName: 'CrossOver', bundleId: 'com.codeweavers.CrossOver' }), true);
  assert.equal(win32.matchGameWindow({ title: 'Path of Exile 2 - Google Chrome', ownerName: 'Google Chrome', bundleId: 'com.google.Chrome' }), false);
  assert.equal(win32.matchGameWindow({ title: 'Path of Exile', ownerName: 'CrossOver', bundleId: 'com.codeweavers.CrossOver' }), false);
});

await test('3. macosGameFolders discovers Steam, libraryfolders.vdf, CrossOver and Whisky PoE2 folders', async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'poe-macos-'));
  try {
    const steam = path.join(tmpHome, 'Library', 'Application Support', 'Steam');
    const altLib = path.join(tmpHome, 'Games', 'SteamLib');
    fs.mkdirSync(path.join(steam, 'steamapps'), { recursive: true });
    fs.writeFileSync(
      path.join(steam, 'steamapps', 'libraryfolders.vdf'),
      `"libraryfolders"\n{\n\t"1"\n\t{\n\t\t"path"\t\t"${altLib}"\n\t}\n}\n`,
    );

    const coBottle = path.join(tmpHome, 'Library', 'Application Support', 'CrossOver', 'Bottles', 'PoE2');
    fs.mkdirSync(coBottle, { recursive: true });
    const whBottle = path.join(tmpHome, 'Library', 'Containers', 'com.isaacmarovitz.Whisky', 'Bottles', 'UUID-1');
    fs.mkdirSync(whBottle, { recursive: true });

    const { macosGameFolders } = load(path.join('host-files', 'poe-paths.cjs'));
    const folders = (await macosGameFolders(tmpHome)).map((f) => path.resolve(f));
    for (const expected of [
      path.join(steam, 'steamapps', 'common', 'Path of Exile 2'),
      path.join(altLib, 'steamapps', 'common', 'Path of Exile 2'),
      path.join(coBottle, 'drive_c', 'Program Files (x86)', 'Steam', 'steamapps', 'common', 'Path of Exile 2'),
      path.join(whBottle, 'drive_c', 'Program Files (x86)', 'Grinding Gear Games', 'Path of Exile 2'),
    ]) {
      assert.ok(folders.includes(path.resolve(expected)), `missing ${expected}`);
    }
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

await test('4. gameDirCandidates covers Application Support and Documents on darwin', () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'poe-macos-paths-'));
  try {
    const { gameDirCandidates } = load(path.join('lootfilter', 'filter-paths.cjs'));
    const candidates = gameDirCandidates('', { HOME: tmpHome }, 'darwin').map((c) => path.resolve(c));
    const expected = [
      path.join(tmpHome, 'Library', 'Application Support', 'Path of Exile 2'),
      path.join(tmpHome, 'Documents', 'My Games', 'Path of Exile 2'),
    ].map((c) => path.resolve(c));
    for (const dir of expected) {
      assert.ok(candidates.includes(dir), `missing ${dir}`);
    }
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

await test('5. pickAssetForPlatform prefers .dmg on darwin and .exe on win32', () => {
  const updaterPath = path.join(SRC, 'app', 'updater.cjs');
  const electron = { app: { getVersion: () => '0.8.2', isPackaged: false, getPath: () => '' }, shell: {} };
  const electronId = require.resolve('electron', { paths: [SRC] });
  const previous = require.cache[electronId];
  require.cache[electronId] = { id: electronId, filename: electronId, loaded: true, exports: electron };
  delete require.cache[updaterPath];
  try {
    const { pickAssetForPlatform } = load(path.join('app', 'updater.cjs'));
    const assets = [
      { name: 'Guia do Exilado-0.8.2-mac-arm64.dmg' },
      { name: 'Guia do Exilado-0.8.2-mac-arm64.zip' },
      { name: 'Guia do Exilado-0.8.2-mac-x64.dmg' },
      { name: 'Guia do Exilado-0.8.2-mac-x64.zip' },
      { name: 'Guia do Exilado-0.8.2-instalador.exe' },
      { name: 'Guia do Exilado-0.8.2-portatil.exe' },
    ];
    assert.equal(pickAssetForPlatform(assets, { platform: 'darwin', arch: 'arm64' })?.name, 'Guia do Exilado-0.8.2-mac-arm64.dmg');
    assert.equal(pickAssetForPlatform(assets, { platform: 'darwin', arch: 'x64' })?.name, 'Guia do Exilado-0.8.2-mac-x64.dmg');
    assert.equal(pickAssetForPlatform([{ name: 'Guia do Exilado-0.8.2-universal.dmg' }], { platform: 'darwin', arch: 'arm64' })?.name, 'Guia do Exilado-0.8.2-universal.dmg');
    assert.equal(pickAssetForPlatform(assets, { platform: 'win32', kind: 'installed' })?.name, 'Guia do Exilado-0.8.2-instalador.exe');
    assert.equal(pickAssetForPlatform(assets, { platform: 'win32', kind: 'portable' })?.name, 'Guia do Exilado-0.8.2-portatil.exe');
  } finally {
    if (previous) require.cache[electronId] = previous; else delete require.cache[electronId];
    delete require.cache[updaterPath];
  }
});

console.log(`macOS platform: ${passed} testes OK`);
process.exit(0);
