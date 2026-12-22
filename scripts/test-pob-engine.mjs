// Real PoB2 engine (skipped without it): trying an item leaves the build as it was, and a listing is measured like the same item copied.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const pobPath = path.join(process.env.APPDATA || '', 'Path of Building Community (PoE2)');
if (!fs.existsSync(path.join(pobPath, 'Launch.lua'))) {
  console.log('motor do PoB2: PULADO (PoB2 não instalado)');
  process.exit(77);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-engine-'));
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return { app: { getPath: () => dir }, dialog: {}, ipcMain: { handle() {}, on() {} } };
  return load.call(this, request, ...rest);
};
const { PobWorker } = createRequire(import.meta.url)('../main/src/pob/pob-worker.cjs');

const buildPath = path.join(dir, 'build.xml');
const xml = fs.readFileSync(path.join(root, 'scripts/fixtures/follow/pob-zahduk.xml'), 'utf8');
fs.writeFileSync(buildPath, xml.replace('characterLevelAutoMode="false"', 'characterLevelAutoMode="true"'));
const build = { pobPath, buildPath, context: 'MAP', itemSet: '', treeSet: '', loadout: '' };

const text = (cls, base, ...mods) => `Item Class: ${cls}\nRarity: Rare\nTest Thing\n${base}\n--------\nItem Level: 82\n--------\n${mods.join('\n')}`;
const FEWER_CHARMS = text('Belts', 'Rawhide Belt', 'Has 1 Charm Slot', '+48 to maximum Life');
const AMULET = text('Amulets', 'Bloodstone Amulet', '+30 to maximum Life');
const STAFF = text('Staves', 'Ashen Staff', '+30 to maximum Mana');
const SCEPTRE = ['Omen Sceptre', 'Grants Skill: Level 18 Malice', '+20 to maximum Mana'];
// The game copies the roll before quality (120 in the item box) and tells the increase apart, after a long dash.
const withQuality = (roll) => text('Amulets', 'Bloodstone Amulet', '{ Prefix Modifier "Fecund" (Tier: 1) — Life — 20% Increased }', roll).replace('--------', '--------\nQuality (Life Modifiers): +20% (augmented)\n--------');
const QUALITY_COPIED = withQuality('+100(90-110) to maximum Life');
const QUALITY_FINAL = text('Amulets', 'Bloodstone Amulet', '+120 to maximum Life');
const listing = {
  id: 'x',
  listing: { price: { amount: 1, currency: 'divine' } },
  item: {
    rarity: 'Rare', name: 'Test Thing', typeLine: SCEPTRE[0], baseType: SCEPTRE[0], ilvl: 82, properties: [], sockets: [],
    grantedSkills: [{ name: 'Grants Skill', values: [['Level 18 Malice', 25]] }],
    explicitMods: [{ description: SCEPTRE[2], domain: 'explicit' }],
  },
};

const worker = new PobWorker(dir, () => {});
const must = (reply) => {
  assert.ok(reply.ok, JSON.stringify(reply).slice(0, 300));
  return reply.data;
};
const percent = (slot, key) => slot.presentation.rows.find((r) => r.key === key)?.percent_delta ?? 0;

let failed = false;
try {
  const before = must(await worker.loadBuild(build)).build.metrics;
  must(await worker.evaluateItem({ ...build, itemRaw: FEWER_CHARMS }));
  must(await worker.evaluateItem({ ...build, itemRaw: AMULET }));
  assert.deepEqual(must(await worker.loadBuild(build)).build.metrics, before);

  const life = async (itemRaw) => percent(must(await worker.evaluateItem({ ...build, itemRaw })).slots[0], 'ehp');
  assert.equal(await life(QUALITY_COPIED), await life(QUALITY_FINAL), 'mod aumentado pela qualidade vale o número do jogo');

  // The build holds a wand and a sceptre: the game allows one sceptre, so it only replaces the other one.
  const sceptreSlots = must(await worker.evaluateItem({ ...build, itemRaw: text('Sceptres', ...SCEPTRE) })).slots;
  assert.deepEqual(sceptreSlots.map((s) => s.pob_slot), ['Weapon 2'], 'cetro só no lugar do cetro');
  const [copied] = sceptreSlots;
  const sold = must(await worker.traderEvaluateResults({ ...build, slotName: 'Weapon 2', listings: [listing], league: 'Standard' })).items[0];
  assert.ok(sold.card.implicit_mods.some((m) => m.text === SCEPTRE[1]), 'a habilidade do anúncio entra no item');
  assert.ok(Math.abs(sold.ehp_pct - percent(copied, 'ehp')) < 0.1, `cetro: anúncio ${sold.ehp_pct}, copiado ${percent(copied, 'ehp')}`);
  // This build has no quest rewards in PoB, so its Spirit is short by what the campaign gives.
  const spiritOf = (slot) => slot.presentation.warnings.find((w) => w.code.startsWith('SPIRIT_SHORTAGE'));
  const maybe = spiritOf(copied);
  assert.equal(maybe?.code, 'SPIRIT_SHORTAGE_UNVERIFIED');
  assert.deepEqual(sold.spirit_short, { missing: maybe.values.cand, unverified: true });
  // Quest nodes only exist on the 1.0 tree; this build's own tree is older.
  const onNewTree = (name, quests) => {
    const file = path.join(dir, `${name}.xml`);
    const xml = fs.readFileSync(buildPath, 'utf8').replaceAll('treeVersion="0_5"', 'treeVersion="1_0"');
    fs.writeFileSync(file, xml.replace(/(<Spec [^>]*\bnodes=")/, `$1${quests}`));
    return { ...build, buildPath: file };
  };
  const freeSpirit = async (on) => must(await worker.loadBuild(on)).build.metrics;
  const none = await freeSpirit(onNewTree('quests-none', ''));
  const all = await freeSpirit(onNewTree('quests-all', '7753,14354,46213,55625,'));
  assert.equal(none.QuestSpiritMissing, all.SpiritUnreserved - none.SpiritUnreserved, 'o que falta é o que as missões dão');
  assert.equal(all.QuestSpiritMissing, 0);

  // With quest rewards on the tree the number is certain, and the item is at most a sidegrade.
  const oneQuest = onNewTree('quests-one', '7753,');
  const [sure] = must(await worker.evaluateItem({ ...oneQuest, itemRaw: text('Sceptres', ...SCEPTRE) })).slots;
  const soldSure = must(await worker.traderEvaluateResults({ ...oneQuest, slotName: 'Weapon 2', listings: [listing], league: 'Standard' })).items[0];
  assert.equal(spiritOf(sure)?.code, 'SPIRIT_SHORTAGE');
  assert.deepEqual(soldSure.spirit_short, { missing: spiritOf(sure).values.cand, unverified: false });
  must(await worker.loadBuild(build));

  // Upgrader listing x the same text copied. A staff pushes the sceptre out; the main skill goes with the item that granted it.
  const variant = (name, main, skill, id, from, fullDps = 'nil') => {
    const file = path.join(dir, `${name}.xml`);
    const group = new RegExp(`includeInFullDPS="nil"([^>]*slot="${main === 13 ? 'Weapon 1' : 'Weapon 2'}"[^>]*>\\s*<Gem [^>]*)gemId="[^"]*"([^>]*)nameSpec="${from}"([^>]*)skillId="[^"]*" variantId="[^"]*"`);
    const xml = fs.readFileSync(buildPath, 'utf8').replace('mainSocketGroup="8"', `mainSocketGroup="${main}"`)
      .replace(new RegExp(`(Grants Skill: Level \\d+) ${from}`), `$1 ${skill}`)
      .replace(group, `includeInFullDPS="${fullDps}"$1$2nameSpec="${skill}"$3skillId="${id}"`);
    assert.ok(xml.includes(`skillId="${id}"`), name);
    fs.writeFileSync(file, xml);
    return { ...build, buildPath: file };
  };
  const staff = { ...listing, item: { ...listing.item, typeLine: 'Ashen Staff', baseType: 'Ashen Staff', grantedSkills: [] } };
  const cases = [
    ['mão esquerda sai', build, false],
    ['habilidade principal da varinha', variant('wand', 13, 'Bone Blast', 'BoneBlastPlayer', 'Power Siphon'), true],
    ['habilidade da varinha no Full DPS', variant('wand-full', 13, 'Bone Blast', 'BoneBlastPlayer', 'Power Siphon', 'true'), true],
    ['habilidade principal do cetro', variant('sceptre', 15, 'Bone Blast', 'BoneBlastPlayer', 'Purity of Lightning'), true],
  ];
  for (const [name, on, lost] of cases) {
    const ad = must(await worker.traderEvaluateResults({ ...on, slotName: 'Weapon 1', listings: [staff], league: 'Standard' })).items[0];
    const same = must(await worker.evaluateItem({ ...on, itemRaw: ad.item_raw })).slots.find((s) => s.pob_slot === 'Weapon 1');
    if (lost) assert.equal(Math.round(percent(same, 'primary_offense')), -100, `${name}: a habilidade sai com o item`);
    assert.ok(Math.abs(ad.ehp_pct - percent(same, 'ehp')) < 0.1, `${name}: vida ${ad.ehp_pct} x ${percent(same, 'ehp')}`);
    assert.ok(Math.abs(ad.dps_pct - percent(same, 'primary_offense')) < 0.1, `${name}: dano ${ad.dps_pct} x ${percent(same, 'primary_offense')}`);
  }
  // The granted level of the equipped sceptre goes back after a listing with another level.
  const ring = { ...listing, item: { ...listing.item, typeLine: 'Sapphire Ring', baseType: 'Sapphire Ring', grantedSkills: [] } };
  const lowLevel = { ...listing, item: { ...listing.item, grantedSkills: [{ name: 'Grants Skill', values: [['Level 5 Purity of Lightning', 25]] }] } };
  const sell = async (slotName, l) => must(await worker.traderEvaluateResults({ ...build, slotName, listings: [l], league: 'Standard' })).items[0];
  must(await worker.loadBuild(build));
  const alone = await sell('Ring 1', ring);
  await sell('Weapon 2', lowLevel);
  assert.equal((await sell('Ring 1', ring)).ehp_pct, alone.ehp_pct, 'o anúncio anterior não muda o seguinte');
  must(await worker.loadBuild(build));

  // Without login a wand is searched by its mods: it has no damage of its own to sort by.
  const query = must(await worker.traderGenerateQuery({ ...build, slotName: 'Weapon 1' }));
  assert.equal(query.category_query, 'weapon.wand');
  assert.equal(query.anonymous_post_body.query.stats[0].type, 'count');

  // An item under test in the Upgrader can push others out (charms, off hand): they are back afterwards.
  for (const [slotName, baselineItemRaw] of [['Belt', FEWER_CHARMS], ['Weapon 1', STAFF]]) {
    must(await worker.traderEvaluateResults({ ...build, slotName, baselineItemRaw, listings: [listing], league: 'Standard' }));
    assert.deepEqual(must(await worker.loadBuild(build)).build.metrics, before, `${slotName}: a build não voltou igual`);
  }
  console.log('motor do PoB2: OK', `cetro ${sold.ehp_pct.toFixed(1)}% de vida efetiva nos dois caminhos`);
} catch (err) {
  failed = true;
  console.error('ERRO: motor do PoB2\n', err.message);
} finally {
  await worker.shutdown();
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
