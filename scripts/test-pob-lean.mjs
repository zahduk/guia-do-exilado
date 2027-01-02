// Real PoB2 engine (skipped without it): the frames without the window and the uniques read on demand give the numbers of PoB itself.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const pobPath = path.join(process.env.APPDATA || '', 'Path of Building Community (PoE2)');
if (!fs.existsSync(path.join(pobPath, 'Launch.lua'))) {
  console.log('cálculo enxuto do PoB2: PULADO (PoB2 não instalado)');
  process.exit(77);
}
const { LuaHost } = createRequire(import.meta.url)('../main/src/pob/lua-host.cjs');

const xml = fs.readFileSync(path.join(root, 'scripts/fixtures/follow/pob-zahduk.xml'), 'utf8');
const gem = (name, level = 20) => `<Gem count="1" enableGlobal1="true" enableGlobal2="true" enabled="true" level="${level}" nameSpec="${name}" quality="0"/>`;
const group = (names, attrs = '') => `<Skill enabled="true" includeInFullDPS="nil" label="" mainActiveSkill="1" mainActiveSkillCalcs="1" ${attrs}>${names.map((n) => gem(n)).join('')}</Skill>`;
const withSkills = (...groups) => xml.replace(/<SkillSet id="1">[\s\S]*?<\/SkillSet>/, `<SkillSet id="1">${groups.join('')}</SkillSet>`).replace('mainSocketGroup="8"', 'mainSocketGroup="1"');
const STAFF_ON_SWAP = '<Item id="90">\nRarity: RARE\nTest Staff\nAshen Staff\nItem Level: 82\nImplicits: 0\n120% increased Fire Damage\n</Item>';
// What PoB saves in a build with thorns only in the shield of the first weapon set, and the thorns as the main skill.
const SPIKED_SHIELD = '<Item id="91">\nRarity: RARE\nSpiked Wall\nBlacksteel Tower Shield\nItem Level: 82\nImplicits: 0\n60 to 90 Physical Thorns damage\n</Item>';
const GREATCLUB_ON_SWAP = '<Item id="92">\nRarity: RARE\nTest Club\nFelled Greatclub\nItem Level: 82\nImplicits: 0\nAdds 50 to 90 Physical Damage\n</Item>';
const RAISE_SHIELD = '<Skill enabled="true" mainActiveSkill="1" set1="true" set2="false" slot="Weapon 2" source="Default Attack"><Gem enabled="true" level="20" nameSpec="Raise Shield" quality="0" skillId="ShieldBlockPlayer"/></Skill>';
const THORNS = '<Skill enabled="true" label="Thorns" mainActiveSkill="1" set1="true" set2="true" source="Thorns"><Gem enabled="true" level="1" nameSpec="" quality="0" skillId="ThornsPlayer"/></Skill>';
const builds = {
  totem: xml,
  'dano total': xml.replace('mainSocketGroup="8"', 'mainSocketGroup="10"').replaceAll('includeInFullDPS="nil"', 'includeInFullDPS="true"'),
  lacaios: withSkills(group(['Skeletal Sniper']), group(['Raging Spirits']), group(['Flammability']), group(['Fireball'])),
  gatilho: withSkills(group(['Cast on Critical', 'Comet']).replace('mainActiveSkill="1"', 'mainActiveSkill="2"'), group(['Arc']), group(['Blasphemy', 'Elemental Weakness'])),
  'dois conjuntos de armas': withSkills(group(['Fireball'], 'set1="false" set2="true"'), group(['Spark'], 'set1="true" set2="false"'), group(['Frost Bomb']))
    .replace('<ItemSet ', () => `${STAFF_ON_SWAP}<ItemSet `).replace('itemId="0" itemPbURL="" name="Weapon 1 Swap"', 'itemId="90" itemPbURL="" name="Weapon 1 Swap"'),
  'espinhos em um conjunto só': withSkills(group(['Arc'], 'set1="true" set2="true"'), group(['Fireball'], 'set1="false" set2="true"'), RAISE_SHIELD, THORNS)
    .replace('mainSocketGroup="1"', 'mainSocketGroup="4"').replace('<ItemSet ', () => `${STAFF_ON_SWAP}${SPIKED_SHIELD}<ItemSet `)
    .replace(/itemId="\d+"( itemPbURL="" name="Weapon 1 Swap")/, 'itemId="90"$1').replace(/itemId="\d+"( itemPbURL="" name="Weapon 1")/, 'itemId="0"$1').replace(/itemId="\d+"( itemPbURL="" name="Weapon 2")/, 'itemId="91"$1'),
  'habilidade principal desligada': withSkills(group(['Arc']).replace('enabled="true"', 'enabled="false"'), group(['Spark']), group(['Fireball'])),
  // A skill of an item with damage per use and no rate: the app reads another number when its flags change.
  'dano sem usos por segundo': withSkills(group(['Arc']), '<Skill enabled="true" mainActiveSkill="1"><Gem enabled="true" level="20" nameSpec="Heart of Ice" quality="0" skillId="HeartOfIcePlayer"/></Skill>'),
};
const text = (cls, base, ...mods) => `Item Class: ${cls}\nRarity: Rare\nTest Thing\n${base}\n--------\nItem Level: 82\n--------\n${mods.join('\n')}`;
const items = [
  ['Amulet', text('Amulets', 'Bloodstone Amulet', '+80 to maximum Life', '+3 to Level of all Spell Skills')],
  ['Weapon 1', text('Staves', 'Ashen Staff', '100% increased Fire Damage')],
  ['Weapon 2', text('Sceptres', 'Rattling Sceptre', '+3 to Level of all Minion Skills')],
  ['Belt', text('Belts', 'Rawhide Belt', 'Has 1 Charm Slot', '+48 to maximum Life')],
];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-lean-'));
const host = new LuaHost(pobPath);
try {
  host.boot();
  const answers = (file, full) => {
    host.dispatchBridge('unload_build');
    const out = { load: host.dispatchBridge('load_build', { path: file, context: 'MAP', revision: `${file}${full}`, full_frames: full }) };
    assert.equal(host.dispatchBridge('engine_info').lean, !full, `${path.basename(file)}: quadro enxuto em uso`);
    delete out.load.revision;
    for (const [slot, item_raw] of items) {
      const { baseline, slots, restored } = host.dispatchBridge('evaluate_item_slots', { slots: [slot], item_raw });
      out[slot] = { baseline, slots, restored, lines: host.dispatchTrader('compare_lines', { slot_name: slot, item_raw }) };
    }
    out.skills = host.dispatchBridge('measure_skills');
    out.boss = host.dispatchBridge('set_context', { context: 'BOSS' });
    return out;
  };
  for (const [name, content] of Object.entries(builds)) {
    const file = path.join(dir, `${name}.xml`);
    fs.writeFileSync(file, content);
    let at = performance.now();
    const full = answers(file, true);
    const fullMs = performance.now() - at;
    at = performance.now();
    const lean = answers(file, false);
    assert.ok(full.load.metrics.CombinedDPS > 0 || full.load.metrics['Minion.CombinedDPS'] > 0, `${name}: a build de teste causa dano`);
    assert.deepEqual(lean, full, `${name}: mesmos números`);
    console.log(`${name}: igual em ${Math.round(performance.now() - at)} ms, antes ${Math.round(fullMs)} ms`);
  }

  // PoB takes the thorns of a weapon set out of its list while the main skill uses the other set: the player still sees and picks them.
  const melee = (...skills) =>
    withSkills(...skills).replace('<ItemSet ', () => `${GREATCLUB_ON_SWAP}${SPIKED_SHIELD}<ItemSet `)
      .replace(/itemId="\d+"( itemPbURL="" name="Weapon 1 Swap")/, 'itemId="92"$1').replace(/itemId="\d+"( itemPbURL="" name="Weapon 1")/, 'itemId="0"$1').replace(/itemId="\d+"( itemPbURL="" name="Weapon 2")/, 'itemId="91"$1');
  const [own, swap] = [group(['Raise Shield'], 'set1="true" set2="false"'), group(['Earthquake'], 'set1="false" set2="true"')];
  for (const [set, skills] of Object.entries({ mesmo: [own, swap], outro: [swap, own] })) {
    const file = path.join(dir, `espinhos ${set}.xml`);
    fs.writeFileSync(file, melee(...skills));
    for (const full of [true, false]) {
      host.dispatchBridge('unload_build');
      host.dispatchBridge('load_build', { path: file, context: 'MAP', revision: `thorns${set}${full}`, full_frames: full });
      const thorns = host.dispatchBridge('measure_skills').skills.filter((s) => s.identity.skill_id === 'ThornsPlayer');
      assert.deepEqual(thorns.map((s) => s.metrics.CombinedDPS > 0), [true], `espinhos na lista, com a habilidade do ${set} conjunto de armas em uso`);
      assert.deepEqual(host.dispatchBridge('set_main_skill', { id: 'ThornsPlayer|item||' }), { id: 'ThornsPlayer|item||' }, `espinhos escolhidos, com a habilidade do ${set} conjunto de armas em uso`);
    }
  }
  // The thorns saved before other skills: taking them out moves every later group, and none may enter the build twice.
  {
    const MACE_STRIKE = '<Skill enabled="true" mainActiveSkill="1" set1="false" set2="true" slot="Weapon 1 Swap" source="Default Attack"><Gem enabled="true" level="20" nameSpec="Mace Strike" quality="0" skillId="Melee2HMacePlayer"/></Skill>';
    const file = path.join(dir, 'espinhos no meio.xml');
    const saved = melee(group(['Ghost Dance']), RAISE_SHIELD, MACE_STRIKE, THORNS, group(['Skeletal Sniper']));
    const load = (text, revision) => {
      fs.writeFileSync(file, text);
      host.dispatchBridge('unload_build');
      host.dispatchBridge('load_build', { path: file, context: 'MAP', revision, full_frames: false });
    };
    const spirit = () => host.dispatchBridge('get_build_info').metrics.SpiritUnreserved;
    load(saved.replace('mainSocketGroup="1"', 'mainSocketGroup="5"'), 'thorns-saved');
    const want = spirit();
    for (const id of ['SummonSkeletalSnipersPlayer|gem||Skeletal Sniper', 'ThornsPlayer|item||']) {
      load(saved, `thorns-middle-${id}`);
      assert.deepEqual([host.dispatchBridge('set_main_skill', { id }), spirit()], [{ id }, want], `escolhida uma vez só, com os espinhos no meio da lista: ${id}`);
    }
  }

  // PoB2 starts these skills at a part that deals no damage: each part that deals some is offered, and the build stays as it was.
  {
    const SWAP = 'set1="false" set2="true"';
    const file = path.join(dir, 'partes.xml');
    fs.writeFileSync(file, melee(group(['Rolling Slam', 'Rapid Attacks I'], SWAP), group(['Earthquake'], SWAP)));
    const load = (revision) => (host.dispatchBridge('unload_build'), host.dispatchBridge('load_build', { path: file, context: 'MAP', revision, full_frames: false }));
    assert.ok(!(load('parts-1').metrics.CombinedDPS > 0), 'sem escolher a parte não há dano');
    const slam = host.dispatchBridge('measure_skills').skills.filter((s) => s.identity.skill_name === 'Rolling Slam' && s.metrics.CombinedDPS > 0);
    assert.deepEqual(slam.map((s) => s.part), ['First Slam', 'Second Slam']);
    assert.ok(slam[1].metrics.CombinedDPS > slam[0].metrics.CombinedDPS);
    assert.ok(!(host.dispatchBridge('get_build_info').metrics.CombinedDPS > 0), 'a build volta a ficar como estava');
    const base = slam[0].id.split('#')[0];
    for (const [id, dps] of [[slam[1].id, slam[1].metrics.CombinedDPS], [slam[0].id, slam[0].metrics.CombinedDPS], [base, 0], [`${base}#Third Slam`, 0]]) {
      load(`parts-${id}`);
      const saved = id.includes('Third') ? base : id;
      for (const again of [1, 2]) assert.deepEqual(host.dispatchBridge('set_main_skill', { id }), { id: saved }, `${id}, vez ${again}`);
      assert.equal(host.dispatchBridge('get_build_info').metrics.CombinedDPS ?? 0, dps, id);
      const gloves = text('Gloves', 'Massive Mitts', 'Adds 20 to 30 Physical Damage to Attacks');
      const { baseline, slots } = host.dispatchBridge('evaluate_item_slots', { slots: ['Gloves'], item_raw: gloves });
      assert.equal(slots[0].candidate.metrics.CombinedDPS > baseline.metrics.CombinedDPS, dps > 0, `${id}: o item muda o dano da parte escolhida`);
    }
    load('parts-chosen');
    host.dispatchBridge('set_main_skill', { id: slam[0].id });
    const again = host.dispatchBridge('measure_skills').skills.filter((s) => s.identity.skill_name === 'Rolling Slam' && s.metrics.CombinedDPS > 0);
    assert.deepEqual(again.map((s) => [s.id, s.metrics.CombinedDPS]), slam.map((s) => [s.id, s.metrics.CombinedDPS]), 'com uma parte já escolhida a lista é a mesma');
    assert.equal(host.dispatchBridge('get_build_info').metrics.CombinedDPS, slam[0].metrics.CombinedDPS, 'e a parte continua escolhida');
    const changed = slam[1].id.replace('Rapid Attacks I', 'Rapid Attacks II');
    load('parts-gems');
    assert.deepEqual(host.dispatchBridge('set_main_skill', { id: changed }), { id: slam[1].id }, 'a parte continua escolhida depois de trocar os suportes');
  }

  // Every unique of PoB's data is found by its name, with the level it asks for.
  const missing = path.join(dir, 'missing.txt').replaceAll('\\', '/');
  host._withProgramCwd(() => host._dostring(`
    local list, out = __mainObject__.main.uniqueDB.list, {}
    for _, raws in pairs(data.uniques) do
      for _, raw in pairs(raws) do
        local item = new("Item"):Item(raw, "UNIQUE", true)
        local entry = item.base and list[item.name]
        if item.base and not (entry and entry.requirements.naturalLevel == item.requirements.naturalLevel) then out[#out + 1] = item.name end
      end
    end
    local f = io.open("${missing}", "w") f:write(table.concat(out, "\\n")) f:close()`, 'uniques'));
  assert.equal(fs.readFileSync(missing, 'utf8'), '', 'únicos que não foram achados pelo nome');

  // A PoB that loads its calculation only once: the second build must not get the answers of the first one.
  host._withProgramCwd(() => host._dostring(`
    local load, calcs = LoadModule
    gde_test_load = load
    LoadModule = function(name, ...)
      if name ~= "Modules/Calcs" then return load(name, ...) end
      calcs = calcs or load(name, ...)
      return calcs
    end`, 'one Calcs'));
  const lines = (name, full) => {
    host.dispatchBridge('unload_build');
    host.dispatchBridge('load_build', { path: path.join(dir, `${name}.xml`), context: 'MAP', revision: `one${name}${full}`, full_frames: full });
    return items.map(([slot_name, item_raw]) => host.dispatchTrader('compare_lines', { slot_name, item_raw }));
  };
  lines('lacaios', false);
  assert.deepEqual(lines('gatilho', false), lines('gatilho', true), 'linhas do item na segunda build');
  host._withProgramCwd(() => host._dostring('LoadModule = gde_test_load', 'PoB again'));

  // A PoB that starts to use the other skills in a number of the build: the engine notices and keeps PoB's own frame.
  host._withProgramCwd(() => host._dostring(`
    local load = LoadModule
    LoadModule = function(name, ...)
      local module = load(name, ...)
      if name == "Modules/Calcs" then
        local build_output = module.buildOutput
        module.buildOutput = function(...)
          local env = build_output(...)
          for _ in pairs(GlobalCache.cachedData.MAIN) do env.player.output.Life = env.player.output.Life + 100 end
          return env
        end
      end
      return module
    end`, 'new PoB'));
  const file = path.join(dir, 'totem.xml');
  const life = (full) => {
    host.dispatchBridge('unload_build');
    return host.dispatchBridge('load_build', { path: file, context: 'MAP', revision: `new${full}`, full_frames: full }).metrics.Life;
  };
  const changed = life(true);
  assert.ok(changed > 500);
  assert.equal(life(false), changed, 'número novo do PoB');
  assert.equal(host.dispatchBridge('engine_info').lean, false, 'quadro enxuto desligado nesta build');
  console.log('cálculo enxuto do PoB2: OK');
} finally {
  host.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(0);
