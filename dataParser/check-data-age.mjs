// Usage: npm run check:data
// Which lists of the app are older than the game: names poe.ninja prices today that have no picture or no Portuguese name.
// Run by hand after a patch or before a release (it needs the internet, so it is not one of the tests).
import fs from 'node:fs';
import path from 'node:path';
import { addNames } from './import-exchange-names.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const NINJA = 'https://poe.ninja/poe2/api/economy';
const UA = { 'User-Agent': 'guia-do-exilado-data-import (github.com/zahduk/guia-do-exilado)' };
const SIDE_LEAGUE = /^(standard|hardcore|early access|(hc|ssf) )/i;
const PAUSE_MS = 300;

const data = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/public/data', name), 'utf8'));
// The pages the app itself opens.
const trade = fs.readFileSync(path.join(ROOT, 'main/src/trade/trade.cjs'), 'utf8');
const typesOf = (name) => [...new RegExp(`const ${name} = new Set\\(\\[([^\\]]+)\\]`).exec(trade)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);

async function get(url) {
  await new Promise((r) => setTimeout(r, PAUSE_MS));
  const res = await fetch(NINJA + url, { headers: UA });
  if (res.status === 404) return {}; // a category with nothing listed in the league yet
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.json();
}

const league = Object.values(await get('/leagues')).map((l) => l.id).find((id) => !SIDE_LEAGUE.test(id));
if (!league) throw new Error('poe.ninja sem liga atual');
const page = (kind, type) => get(`/${kind}/overview?league=${encodeURIComponent(league)}&type=${type}`);
async function namesOf(kind, types, field) {
  const names = new Set();
  for (const type of types) for (const it of (await page(kind, type))[field] ?? []) names.add(it.name);
  return [...names].sort();
}

const pictures = data('unique-icons.json').names;
const names = data('names-pt.json');
const gems = data('gem-names-pt.json').gems;
const uniques = await namesOf('stash/current/item', typesOf('NINJA_UNIQUE_TYPES'), 'lines');
const currency = Object.fromEntries((await namesOf('exchange/current', typesOf('NINJA_TYPES'), 'items')).filter((n) => !gems[n]).map((n) => [n, '']));
const checks = [
  ['únicos sem imagem', 'npm run icons:uniques', uniques.filter((n) => !pictures[n.toLowerCase()])],
  ['únicos sem nome em português', 'dataParser/import-poe2db-names.mjs', uniques.filter((n) => !names.uniques[n])],
  ['moedas e afins sem nome em português', 'dataParser/import-exchange-names.mjs', Object.keys(addNames(names, currency).fresh)],
];
console.log(`Liga: ${league}`);
for (const [what, fix, missing] of checks) console.log(missing.length ? `${missing.length} ${what} (${fix}): ${missing.join(', ')}` : `0 ${what}`);
process.exit(checks.some(([, , missing]) => missing.length) ? 1 : 0);
