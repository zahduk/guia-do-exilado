// Usage: npm run test:pob-uniques
// Real PoB2 engine (skipped without it): the ranking of uniques of a slot gives the same numbers as a listing of that unique.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const pobPath = path.join(process.env.APPDATA || '', 'Path of Building Community (PoE2)');
if (!fs.existsSync(path.join(pobPath, 'Launch.lua'))) {
  console.log('únicos no PoB2: PULADO (PoB2 não instalado)');
  process.exit(77);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-uniques-'));
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return { app: { getPath: () => dir }, dialog: {}, ipcMain: { handle() {}, on() {} } };
  return load.call(this, request, ...rest);
};
const { PobWorker } = createRequire(import.meta.url)('../main/src/pob/pob-worker.cjs');
const buildPath = path.join(dir, 'build.xml');
fs.copyFileSync(path.join(root, 'scripts/fixtures/follow/pob-zahduk.xml'), buildPath);
const build = { pobPath, buildPath, context: 'MAP' };
const worker = new PobWorker(dir, () => {});
const must = (reply) => {
  assert.ok(reply.ok, JSON.stringify(reply).slice(0, 300));
  return reply.data;
};

let failed = false;
try {
  const before = must(await worker.loadBuild(build)).build.metrics;
  const { uniques, above_level } = must(await worker.traderRankUniques({ ...build, slotName: 'Helmet', maxLevel: 100 }));
  assert.ok(uniques.length > 40 && above_level === 0, `${uniques.length} únicos para o elmo`);
  assert.equal(new Set(uniques.map((u) => u.name)).size, uniques.length, 'cada único aparece uma vez, com a melhor versão');
  const order = uniques.map((u) => u.stat_value);
  assert.deepEqual(order, [...order].sort((a, b) => b - a), 'do melhor para o pior');
  assert.ok(uniques.every((u) => u.top_percent >= u.score_percent - 0.05 && u.lines.length && u.base_name && !/^\(?Pre |Current/.test(u.version)), 'sem versões antigas, e com os melhores valores nunca pior');
  assert.deepEqual(must(await worker.loadBuild(build)).build.metrics, before, 'a build não muda');

  // A listing with middle rolls and the same quality: the trade site's text goes another way into PoB2, and must end in the same numbers.
  const middle = (text) => text.replace(/([+-]?)\((-?[\d.]+)-(-?[\d.]+)\)/g, (_, sign, min, max) => sign + (/\./.test(min + max) ? ((+min + +max) / 2).toFixed(2) : Math.round((+min + +max) / 2)));
  const sold = uniques.filter((u) => !u.varies);
  const listings = sold.map((u) => ({
    id: u.name,
    listing: { price: { amount: 1, currency: 'divine' } },
    item: { rarity: 'Unique', name: u.name, typeLine: u.base_name, baseType: u.base_name, ilvl: 82, sockets: [], properties: [{ name: '[Quality]', type: 6, values: [['+20%', 1]] }], explicitMods: u.lines.map((l) => ({ description: middle(l.text), domain: 'explicit' })) },
  }));
  const { items } = must(await worker.traderEvaluateResults({ ...build, slotName: 'Helmet', listings, currencyRates: { divine: 1 } }));
  assert.ok(sold.length > 40);
  for (const u of sold) {
    const it = items.find((x) => x.id === u.name);
    // Rounded rolls are a little off the middle.
    for (const key of ['dps_pct', 'ehp_pct']) assert.ok(Math.abs(it[key] - u[key]) < 0.3, `${u.name}, ${key}: ${it[key]} no anúncio, ${u[key]} na lista`);
  }

  const low = must(await worker.traderRankUniques({ ...build, slotName: 'Helmet', maxLevel: 40 }));
  assert.equal(low.uniques.length + low.above_level, uniques.length);
  assert.ok(low.above_level > 0 && low.uniques.every((u) => u.level <= 40), 'nível máximo: os outros só são contados');

  // The level of a granted skill follows the item level, so it is not a roll: a common copy of the endgame has 18.
  const grants = (data) => data.uniques.flatMap((u) => u.lines.map((l) => l.text)).filter((x) => x.startsWith('Grants Skill: Level'));
  const weapons = grants(must(await worker.traderRankUniques({ ...build, slotName: 'Weapon 1' })));
  assert.ok(weapons.length > 5 && weapons.every((x) => !/\(1-20\)/.test(x)) && weapons.some((x) => /Level 18 /.test(x)), weapons.join(' | '));

  // Three jewels share this name: the search and the "worn" mark need the base too.
  const spectrum = async (base) => {
    const ring = `Rarity: Unique\nGrand Spectrum\n${base}\n--------\n+1 to Spirit per socketed Grand Spectrum`;
    const { uniques: jewels } = must(await worker.traderRankUniques({ ...build, slotName: 'Jewel', nodeId: socket, baselineItemRaw: ring }));
    return jewels.filter((u) => u.name === 'Grand Spectrum').map((u) => [u.search_base === u.base_name, u.worn === (u.base_name === base)]);
  };
  const socket = must(await worker.traderGetMeta(build)).slots.find((s) => s.node_id)?.node_id;
  if (socket) for (const base of ['Ruby', 'Emerald', 'Sapphire']) assert.deepEqual(await spectrum(base), [[true, true]], `Grand Spectrum (${base})`);
  else assert.fail('a build de teste não tem encaixe de joia');
  assert.ok(uniques.every((u) => !u.search_base), 'os outros são procurados só pelo nome');

  console.log('únicos no PoB2: ok');
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await worker.shutdown();
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
