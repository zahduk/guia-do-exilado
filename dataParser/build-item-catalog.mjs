// Usage: npm run items:catalog (reads the Path of Building PoE2 installed on this PC; set POB2_PATH to pick the folder)
// Maxroll names uniques, mods and bases by game id: item-catalog.json maps uniques and mods, item-base-ids.json the bases.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const discovery = require('../main/src/pob/pob-discovery.cjs');

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'renderer', 'public', 'data', 'item-catalog.json');
const basesOut = path.join(path.dirname(out), 'item-base-ids.json');
const ID_PREFIX = 'Metadata/Items/';
// ModVeiled = Abyss, Genesis Tree and Heart mods.
const MOD_FILES = ['ModItem.lua', 'ModItemExclusive.lua', 'ModFlask.lua', 'ModCharm.lua', 'ModCorrupted.lua', 'ModJewel.lua', 'ModVeiled.lua', 'ModBloodmarked.lua', 'ModAssassinCoin.lua'];

const found = process.env.POB2_PATH || discovery.detectCommonPobInstallation?.();
const pobPath = typeof found === 'string' ? found : found?.path;
if (!pobPath) {
  console.error('Path of Building (PoE2) not found. Set POB2_PATH.');
  process.exit(1);
}
const data = path.join(pobPath, 'Data');
const read = (file) => fs.readFileSync(path.join(data, file), 'utf8');
const unquote = (s) => s.replace(/\\(.)/g, '$1');
const STRING = /"((?:[^"\\]|\\.)*)"/g;

// ["Id"] = { type = "Prefix", affix = "x", "line 1", "line 2", statOrder = ... }
function parseMods(text) {
  const mods = {};
  for (const m of text.matchAll(/^\t\["([^"]+)"\] = \{(.*?)statOrder =/gm)) {
    const body = m[2].replace(/\b(?:type|affix)\s*=\s*"(?:[^"\\]|\\.)*",?/g, '');
    // One Abyss line has no text for its number ("You take {0:+%}% of damage...").
    const lines = [...body.matchAll(STRING)].map((s) => unquote(s[1])).filter((l) => l && !l.includes('{'));
    if (lines.length) mods[m[1]] = lines;
  }
  return mods;
}

// FlavourText.lua: { ["id"] = "FourUniqueHelmetInt6", ["name"] = "Atziri's Disdain", ... }
function parseUniqueIds(text) {
  const ids = {};
  for (const m of text.matchAll(/\["id"\] = "([^"]+)",\s*\["name"\] = "((?:[^"\\]|\\.)*)"/g)) ids[m[1]] = unquote(m[2]);
  return ids;
}

// Line 2 on: the base, or one "{version:N}Base" per game version (the last is the current one), sometimes after "Version: ..." lines.
function currentBase(lines) {
  let base = '';
  for (const raw of lines) {
    const line = raw.trim();
    const versioned = /^\{(?:version|variant):[\d,]+\}([^{}\d%]+)$/.exec(line);
    if (versioned) base = versioned[1].trim();
    else if (base) break;
    else if (!/^[A-Z]\w*: /.test(line)) return line;
  }
  return base;
}

// Uniques an Orb of Chance never gives: the id names the content that drops them, or PoB has a "Source: Drops from..." line.
const DROP_ONLY_ID = /^FourUnique(Sanctum|Pinnacle|Ultimatum|Ritual|Breach|Delirium|Expedition|Corruption)/;
const dropOnly = new Set();

// Uniques/*.lua: [[ name \n base \n ... ]]
function parseUniqueBases() {
  const bases = {};
  const dir = path.join(data, 'Uniques');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.lua'))) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const block of text.matchAll(/\[\[\s*\n([^\n]+)\n([\s\S]*?)\]\]/g)) {
      const name = block[1].trim();
      (bases[name] ??= []).push(currentBase(block[2].split('\n')));
      if (/^Source: /m.test(block[2])) dropOnly.add(name);
    }
  }
  // This one builds the items in code: { "Megalomaniac", "Diamond", "Source: ...", ... }
  for (const m of read('Uniques/Special/Generated.lua').matchAll(/"([^"]+)",\s*"[^"]+",\s*"Source: /g)) dropOnly.add(m[1]);
  if (!dropOnly.size) throw new Error('Uniques: no "Source:" line read, item-catalog.json kept as it was');
  return bases;
}

// Bases/*.lua (PoB2 0.28 on): itemBases["Metadata/Items/Rings/FourRing4"] = { name = "Sapphire Ring", ...
function parseBaseIds() {
  const names = {};
  const dir = path.join(data, 'Bases');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.lua'))) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const m of text.matchAll(/^itemBases\["([^"]+)"\] = \{\s*name = "((?:[^"\\]|\\.)*)"/gm)) if (m[1].startsWith(ID_PREFIX)) names[m[1].slice(ID_PREFIX.length)] = unquote(m[2]);
  }
  return names;
}

// Bases that only exist as a unique (every game id with that name says so): no white one ever drops.
function parseUniqueOnlyBases() {
  const idsOf = new Map();
  const dir = path.join(data, 'Bases');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.lua'))) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const m of text.matchAll(/^itemBases\["[^"]*\/([^"/]+)"\] = \{\s*name = "([^"]*)"/gm)) idsOf.set(m[2], [...(idsOf.get(m[2]) ?? []), m[1]]);
  }
  const only = [...idsOf].filter(([name, ids]) => !/^(Runemastered|Runeforged) /.test(name) && ids.every((id) => id.includes('Unique'))).map(([name]) => name);
  if (!only.length) throw new Error('Bases: no base read, item-catalog.json kept as it was');
  return only.sort();
}

// A missing file means a PoB2 layout change: stop instead of writing a catalog without its mods.
const mods = {};
for (const file of MOD_FILES) {
  const found = parseMods(read(file));
  if (!Object.keys(found).length) throw new Error(`${file}: no mods read, item-catalog.json kept as it was`);
  Object.assign(mods, found);
}
const baseOf = parseUniqueBases();
const uniqueOnlyBases = parseUniqueOnlyBases();
const uniques = {};
const used = {};
for (const [id, name] of Object.entries(parseUniqueIds(read('FlavourText.lua')))) {
  // One name on several bases (Grand Spectrum): the ids and the blocks come in the same order.
  const n = (used[name] = (used[name] ?? -1) + 1);
  uniques[id] = { name, base: baseOf[name]?.[n] || baseOf[name]?.[0] || '', ...(DROP_ONLY_ID.test(id) || dropOnly.has(name) ? { dropOnly: true } : {}) };
}
if (!Object.keys(uniques).length) throw new Error('FlavourText.lua: no uniques read, item-catalog.json kept as it was');
const baseIds = parseBaseIds();
if (!Object.keys(baseIds).length) throw new Error('Bases/*.lua: no base ids read, item-base-ids.json kept as it was');

fs.writeFileSync(basesOut, JSON.stringify({ _source: 'Path of Building PoE2, Data/Bases', generated: new Date().toISOString().slice(0, 10), prefix: ID_PREFIX, bases: baseIds }) + '\n');
console.log(`item-base-ids.json: ${Object.keys(baseIds).length} bases, ${(fs.statSync(basesOut).size / 1024).toFixed(0)} KB`);
fs.writeFileSync(
  out,
  JSON.stringify({ _source: 'Path of Building PoE2, Data/Mod*.lua, FlavourText.lua, Uniques', generated: new Date().toISOString().slice(0, 10), uniques, uniqueOnlyBases, mods }) + '\n',
);
console.log(`item-catalog.json: ${Object.keys(uniques).length} uniques, ${Object.keys(mods).length} mods, ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
