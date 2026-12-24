// Real PoB2 engine (skipped without it): PoB2 0.28 has a type for each kind of shield and for quarterstaves; the Upgrader still finds their mods.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const pobPath = path.join(process.env.APPDATA || '', 'Path of Building Community (PoE2)');
if (!fs.existsSync(path.join(pobPath, 'Launch.lua'))) {
  console.log('tipos de escudo e bastão: PULADO (PoB2 não instalado)');
  process.exit(77);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-types-'));
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return { app: { getPath: () => dir }, dialog: {}, ipcMain: { handle() {}, on() {} } };
  return load.call(this, request, ...rest);
};
const { PobWorker } = createRequire(import.meta.url)('../main/src/pob/pob-worker.cjs');

const buildPath = path.join(dir, 'build.xml');
fs.copyFileSync(path.join(root, 'scripts/fixtures/follow/pob-zahduk.xml'), buildPath);
const build = { pobPath, buildPath, context: 'MAP', itemSet: '', treeSet: '', loadout: '' };
const item = (cls, base, ...mods) => `Item Class: ${cls}\nRarity: Rare\nTest Thing\n${base}\n--------\nItem Level: 82\n--------\n${mods.join('\n')}`;
const LIFE = '+30 to maximum Life';

const worker = new PobWorker(dir, () => {});
const must = (reply) => {
  assert.ok(reply.ok, JSON.stringify(reply).slice(0, 400));
  return reply.data;
};

let failed = false;
try {
  must(await worker.loadBuild(build));
  const seen = [];
  for (const [slotName, cls, base, query, wanted] of [
    ['Weapon 2', 'Targes', 'Hardwood Targe', 'armour.targe', ['maximum Life', 'increased Block chance']],
    ['Weapon 2', 'Shields', 'Splintered Tower Shield', 'armour.towershield', ['maximum Life', 'increased Block chance']],
    ['Weapon 2', 'Shields', 'Blazon Crest Shield', 'armour.crestshield', ['maximum Life', 'increased Block chance']],
    ['Weapon 2', 'Bucklers', 'Leather Buckler', 'armour.buckler', ['maximum Life', 'increased Block chance']],
    ['Weapon 1', 'Quarterstaves', 'Wrapped Quarterstaff', 'weapon.warstaff', ['increased Physical Damage', 'increased Attack Speed']],
  ]) {
    const on = { ...build, slotName, baselineItemRaw: item(cls, base, slotName === 'Weapon 2' ? LIFE : '30% increased Physical Damage') };
    const { mods } = must(await worker.traderListSlotMods(on));
    const texts = mods.filter((m) => m.mod_type === 'Explicit').map((m) => m.text);
    for (const w of wanted) assert.ok(texts.some((t) => t.includes(w)), `${base}: falta "${w}" em ${texts.length} mods`);
    assert.ok(texts.length >= 25, `${base}: só ${texts.length} mods`);
    const reply = await worker.traderGenerateQuery({ ...on, statWeights: [{ stat: 'FullDPS', weight: 1 }, { stat: 'TotalEHP', weight: 1 }] });
    const found = must(reply);
    seen.push([base, texts.length, found.mod_weights.length]);
    if (/^(armour|weapon)\./.test(found.category_query)) assert.ok([query, 'armour.shield', 'weapon.staff'].includes(found.category_query), found.category_query);
    assert.ok(found.mod_weights.length > 3, `${base}: ${found.mod_weights.length} mods com peso`);
  }
  console.log('tipos de escudo e bastão (motor real): OK', JSON.stringify(seen));
} catch (err) {
  failed = true;
  console.error('ERRO: tipos de escudo e bastão\n', err.message);
} finally {
  await worker.shutdown();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(failed ? 1 : 0);
