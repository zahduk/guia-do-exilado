// Usage: npm run test:follow
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire, registerHooks } from 'node:module';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const stage = await import('../renderer/src/web/builds/follow/follow-stage.ts');
const require = createRequire(import.meta.url);
const model = require('../main/src/follow/follow-model.cjs');
const pobFollow = require('../main/src/follow/pob-follow.cjs');
const pobData = require('../main/src/pob/pob-build-data.cjs');

const root = path.resolve(import.meta.dirname, '..');
const fixtures = path.join(root, 'scripts', 'fixtures', 'follow');
let errors = 0;
let checked = 0;
const ok = (cond, msg) => {
  checked++;
  if (!cond && ++errors <= 30) console.log('ERRO: ' + msg);
};
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

// --- level in stage titles (real titles from Mobalytics, Maxroll and PoB builds) ---
const hints = {
  'Até level 14': { level: 1, act: null },
  'Do 15 ao 30': { level: 15, act: null },
  '59+': { level: 59, act: null },
  '60 +': { level: 60, act: null },
  '59+ Flameblast Swap (Opcional)': { level: 59, act: null },
  'Level 15-28 (Act 2)': { level: 15, act: 2 },
  'Level 29-58+ (Act 3+)': { level: 29, act: 3 },
  'Act 1 {1}': { level: null, act: 1 },
  'Ato 3': { level: null, act: 3 },
  'Interludes+ {5}': { level: null, act: 5 },
  'Leaguestart Absolute Minimum Entry (lvl 70 ish)': { level: 70, act: null },
  'Besos-Maxing Step 1 [ ~500-600 Div ish ]': { level: null, act: null },
  'Medium Budget Step 2': { level: null, act: null },
  'Early Endgame (Grenades)': { level: null, act: null },
  'Lvl 40-60': { level: 40, act: null },
  'Acts 4-6': { level: null, act: 4 },
  'Atos 1 a 3': { level: null, act: 1 },
  'Acts 4 to 6 (lvl 42)': { level: 42, act: 4 },
  // Map tiers, prices, links and passive points are not levels.
  'Maps Tier 11-15': { level: null, act: null },
  'Tier 15-16 lvl 85+': { level: 85, act: null },
  'T1-5 Maps 65-75': { level: 65, act: null },
  'Endgame T15+': { level: null, act: null },
  'Endgame (5-10 div)': { level: null, act: null },
  'Endgame (50+ div)': { level: null, act: null },
  '20-40 ex': { level: null, act: null },
  '4-6 Link': { level: null, act: null },
  '98 points': { level: null, act: null },
  '1-20 points': { level: 1, act: null },
  '21-40 pontos': { level: 21, act: null },
  '61-90 points': { level: 61, act: null },
  '91-120 points': { level: 91, act: null },
  '40+ points': { level: 40, act: null },
  'Level 32 (24-30 points)': { level: 32, act: null },
  'Up to level 30 (20-29 points)': { level: 1, act: null },
  'Up to 30 points': { level: 1, act: null },
  'Até 40 pontos': { level: 1, act: null },
  'Até 40 div': { level: null, act: null },
  // "até", "up to" and "until" after the start level only say where the stage ends.
  'Do 15 até o 30': { level: 15, act: null },
  'Nível 20 até 40': { level: 20, act: null },
  '20 até 40': { level: 20, act: null },
  'Lv 20 until lv 40': { level: 20, act: null },
  'Level 20 (up to 40)': { level: 20, act: null },
  '31+ (até o nível 60)': { level: 31, act: null },
  '21 até 40 pontos': { level: 21, act: null },
  '5 até 10 div': { level: null, act: null },
  'Ato 2 (até o nível 30)': { level: null, act: 2 },
  'Act 1 (up to lvl 15)': { level: null, act: 1 },
  'Atos 4 até 6': { level: null, act: 4 },
  'Ato 2 - nível 15 até 30': { level: 15, act: 2 },
  'Níveis 20 até 40': { level: 20, act: null },
  'Leveling 20 até 40': { level: 20, act: null },
  'Stage 2 until level 30': { level: 1, act: null },
  'Levels 1-30 Chaos': { level: 1, act: null },
  'Lvls 20-40 Exalted Gear': { level: 20, act: null },
  'Níveis 20-40 Caos': { level: 20, act: null },
  'Level 90 Divine Farm': { level: 90, act: null },
  'Level 20-40 exalted gear': { level: 20, act: null },
  'Nível 40 pontos': { level: 40, act: null },
  'Tier 1 até 15': { level: null, act: null },
  'Mapas do tier 1 até o 15': { level: null, act: null },
  'Tiers 1 up to 15': { level: null, act: null },
  'T15 até level 90': { level: 1, act: null },
  'T15 até 90': { level: 1, act: null },
  '1.0 até level 30': { level: 1, act: null },
  'Leveling 0.4 até level 30': { level: 1, act: null },
  // Chaos and Divine are also damage and skill names: only an amount of the orb is a price.
  '31-64 Chaos DoT': { level: 31, act: null },
  '1-30 Chaos Inoculation': { level: 1, act: null },
  '65+ Chaos-DoT': { level: 65, act: null },
  '31-64 Chaos/Bleed': { level: 31, act: null },
  '31-64 Caos DoT': { level: 31, act: null },
  'Level 20 Chaos Bolt': { level: 20, act: null },
  '30-50 Divine Shield': { level: 30, act: null },
  '31-64 Point Blank': { level: 31, act: null },
  '50 chaos': { level: null, act: null },
  '5-10 chaos': { level: null, act: null },
  'Endgame (50+ chaos)': { level: null, act: null },
  '5-10 chaos budget': { level: null, act: null },
  '20 chaos starter': { level: null, act: null },
  '10 chaos orb': { level: null, act: null },
  '5-10 chaos orbs': { level: null, act: null },
  '5-10 chaos / 1 div': { level: null, act: null },
  '5-10 divine orbs': { level: null, act: null },
  '5-10 divine budget': { level: null, act: null },
  '20-40 exalted gear': { level: null, act: null },
  '5-10 caos': { level: null, act: null },
  '5-10 caos de orçamento': { level: null, act: null },
  '5-10 orbes do caos': { level: null, act: null },
  '5-10 divinos': { level: null, act: null },
  '20-40 orbes exaltados': { level: null, act: null },
  '': { level: null, act: null },
};
for (const [t, want] of Object.entries(hints)) same(model.levelHints(t), want, `nível no título "${t}"`);
same(model.cleanTitle('  Act 1 {1} '), 'Act 1', 'tira a marca {n} do título');
same([model.cleanTitle('^1Verm ^xFF0000elho'), model.levelHints('^7Lv 30+').level], ['Verm elho', 30], 'tira as cores do PoB do título');

// --- equipment slots from every source ---
const slots = { 'Weapon 1': 'weapon', 'Weapon 2': 'offhand', 'Body Armour': 'body', 'Ring 2': 'ring2', mainHand: 'weapon', offHand: 'offhand', leftRing: 'ring1', rightRing: 'ring2', extraRing: 'ring3', 'Flask 1': 'flask1', charm2: 'charm2', 'Weapon 1 Swap': null, 'Arm 1': null };
for (const [name, want] of Object.entries(slots)) same(model.slotOf(name), want, `espaço "${name}"`);

// --- makeStage / makeBuild ---
const s1 = model.makeStage({ id: 1, title: 'Do 15 ao 30', groups: [{ label: '', enabled: true, gems: [] }], items: [{ slot: 'belt', name: '' }] });
same([s1.level, s1.levelFrom, s1.groups.length, s1.items.length, s1.tree], [15, 'title', 0, 0, null], 'etapa limpa grupos e itens vazios');
const s2 = model.makeStage({ id: 2, title: 'Endgame', level: 68 });
same([s2.level, s2.levelFrom], [68, 'source'], 'nível da fonte ganha do título');
ok(model.makeStage({ title: 'x', level: 0 }).level === null, 'nível 0 é ignorado');
{
  const starts = (titles, level) => model.makeBuild({ stages: titles.map((title) => model.makeStage({ title, level, notes: 'x' })) }).stages.map((s) => s.level);
  same(starts(['Até level 14', 'Até level 30', 'Até level 52', 'Endgame']), [1, 15, 31, null], 'títulos só com o fim: cada etapa começa depois da anterior');
  same(starts(['Stage 3 (up to 52)', 'Stage 2 (up to 30)', 'Stage 1 (up to 14)', 'Stage 1 swap (up to 14)']), [31, 15, 1, 1], 'títulos só com o fim em outra ordem');
  same(starts(['Até level 14', 'Até level 30'], 20), [20, 20], 'títulos só com o fim: o nível da fonte continua valendo');
  same(starts(['Até level 14', 'Do 15 ao 30', 'Ato 3 (até o nível 45)']), [1, 15, null], 'título com começo ou ato não muda');
  same(starts(['Até level 14', 'Do 15 ao 30', 'Até level 52', 'Endgame']), [1, 15, 31, null], 'títulos só com o fim: contam também as etapas com começo e fim');
  same(starts(['Leveling até 20', 'Leveling 20-40', 'Leveling até 65']), [1, 20, 41], 'títulos só com o fim: a faixa do meio não é pulada');
  same(starts(['Act 1 (until 14)', 'Act 2 (until 28)', 'Until level 45', 'Endgame']), [null, null, 29, null], 'títulos só com o fim: contam também os atos com fim');
  same(starts(['Level 1-14', 'Up to level 30', 'Up to level 52']), [1, 15, 31], 'títulos só com o fim: depois de uma faixa que começa no nível 1');
}
const empty = model.makeBuild({ stages: [model.makeStage({ title: 'nada' })] });
same(empty.stages.length, 0, 'etapa sem conteúdo some da build');

// --- PoB items and notes ---
const item = pobData.parseItem(`Rarity: RARE
Rapture Spiral
Mnemonic Ring
Unique ID: abc
Item Level: 82
LevelReq: 57
Implicits: 1
{crafted}8% increased maximum Mana
24% increased Cast Speed
Corrupted
<ModRange id="1" range="0.5"/>`);
same(item, { name: 'Rapture Spiral', base: 'Mnemonic Ring', rarity: 'rare', mods: ['8% increased maximum Mana', '24% increased Cast Speed'], implicitCount: 1, sockets: [] }, 'item raro do PoB');
const warded = pobData.parseItem('Rarity: RARE\nRapture Spiral\nMnemonic Ring\nBase Type Id: Metadata/Items/Rings/Ring1\nRunic Ward: 292\nImplicits: 0\n24% increased Cast Speed\nLose 5 Runic Ward when you Block');
same(warded.mods, ['24% increased Cast Speed', 'Lose 5 Runic Ward when you Block'], 'dados do item não são mods');
// PoB keeps the range and how far into it the item rolled; the player sees the rolled number.
const rolled = (line) => pobData.parseItem(`Rarity: RARE\nRapture Spiral\nMnemonic Ring\nImplicits: 0\n${line}`).mods[0];
for (const [line, want] of [
  ['{tags:mana}{range:1}(135-154)% increased Mana', '154% increased Mana'],
  ['{range:0.111}{prefix}+(47-56) to maximum Life', '+48 to maximum Life'],
  ['{range:0,1}Adds (10-14) to (20-25) Fire Damage', 'Adds 10 to 25 Fire Damage'],
  ['{range:0.5}Adds (10-14) to (20-24) Fire Damage', 'Adds 12 to 22 Fire Damage'],
  ['{range:0.625}Flasks gain (0.25-0.33) charges per Second', 'Flasks gain 0.3 charges per Second'],
  ['{range:0}+(-15-10)% to Fire Resistance', '-15% to Fire Resistance'],
  ['{range:0.25}(-20-20)% increased Rarity of Items found', '10% reduced Rarity of Items found'],
  ['(10-20)% increased Mana', '(10-20)% increased Mana'],
  // Stats that PoB rolls in smaller steps than the range is written with.
  ['{range:0.75}+(3-5)% to Critical Hit Chance', '+4.5% to Critical Hit Chance'],
  ['{range:0.8}Leeches (5-10)% of Physical Damage as Life', 'Leeches 9% of Physical Damage as Life'],
  ['{range:0.45}Leeches (5-10)% of Physical Damage as Life', 'Leeches 7.25% of Physical Damage as Life'],
  ['{range:0.5}(10-15) Life Regeneration per second', '12.5 Life Regeneration per second'],
  ['{range:0.83}Mana Flasks gain (1-2) charges per Second', 'Mana Flasks gain 1.83 charges per Second'],
  ['{range:0.5}Skills have -(2-1) seconds to Cooldown', 'Skills have -1.5 seconds to Cooldown'],
  ['{range:0.45}(20-30)% increased Critical Hit Chance', '25% increased Critical Hit Chance'],
  ['{range:0.5}(-15-15)% reduced Skill Effect Duration', undefined],
  ['{range:0}(0-20) to maximum Life', undefined],
  ['{range:0}Adds (0-5) to (10-20) Fire Damage', 'Adds 0 to 10 Fire Damage'],
]) same(rolled(line), want, line);
// A catalyst's quality only counts when PoB reads the item: the line is saved with the roll before it, and the tags say which ones grow.
const withCatalyst = (line, catalyst = 'Catalyst: Flesh\nCatalystQuality: 20') => pobData.parseItem(`Rarity: RARE\nGolem Finger\nSapphire Ring\n${catalyst}\nImplicits: 0\n${line}`).mods[0];
for (const [line, want, catalyst] of [
  ['{tags:life}{prefix}+75 to maximum Life', '+90 to maximum Life'],
  ['{tags:life}{range:0.5}{prefix}+(70-79) to maximum Life', '+90 to maximum Life'],
  ['{tags:life}{suffix}+55 to maximum Life', '+66 to maximum Life'],
  ['{tags:life}{suffix}9.5 Life Regeneration per second', '11.4 Life Regeneration per second'],
  ['{tags:life,mana}(10-20)% increased maximum Life', '(10-20)% increased maximum Life'],
  ['{tags:elemental,fire,resistance}{suffix}+25% to Fire Resistance', '+25% to Fire Resistance'],
  ['+75 to maximum Life', '+75 to maximum Life'],
  ['{unscalable}{tags:life}+75 to maximum Life', '+75 to maximum Life'],
  ['{tags:life}+75 to maximum Life', '+75 to maximum Life', 'Item Level: 80'],
  ['{tags:life}+75 to maximum Life', '+90 to maximum Life', 'Catalyst: Flesh'],
  ['{tags:damage,elemental,fire}Take 79 Fire Damage when you Ignite an Enemy', 'Take 94 Fire Damage when you Ignite an Enemy', "Catalyst: Xoph's\nCatalystQuality: 20"],
  ['{tags:damage,cold,attack}Adds 6 to 11 Cold damage to Attacks per 20 Dexterity', 'Adds 7 to 13 Cold damage to Attacks per 20 Dexterity', "Catalyst: Tul's\nCatalystQuality: 20"],
  ['{tags:mana,defences}Gain 5% of maximum Mana as Extra maximum Energy Shield', 'Gain 5% of maximum Mana as Extra maximum Energy Shield', 'Catalyst: Neural\nCatalystQuality: 20'],
  ['{tags:elemental,fire,resistance}-10% to Fire Resistance', '-12% to Fire Resistance', "Catalyst: Xoph's\nCatalystQuality: 20"],
  ['{tags:resource,life}{range:0.5}Recover (20-30)% of Missing Life before being Hit by an Enemy', 'Recover 30% of Missing Life before being Hit by an Enemy'],
  ['{tags:caster,curse}Curses you inflict spread to enemies within 3 metres when Cursed enemy dies', 'Curses you inflict spread to enemies within 3 metres when Cursed enemy dies', 'Catalyst: Sibilant\nCatalystQuality: 40'],
]) same(withCatalyst(line, catalyst), want, `com catalisador: ${line}`);
// What a mod of the item adds to the others only counts when PoB reads it too. The numbers are the ones PoB shows.
const magnified = (base, head, ...lines) => pobData.parseItem(`Rarity: RARE\nT\n${base}\n${head}\nImplicits: 0\n${lines.join('\n')}`).mods;
same(
  magnified('Ruby', 'Crafted: true', '{tags:defences,armour}{prefix}14% increased Armour', '{tags:resource,life}{suffix}3% of Damage taken Recouped as Life', '{prefix}50% increased Effect of Suffixes'),
  ['14% increased Armour', '4% of Damage taken Recouped as Life', '50% increased Effect of Suffixes'],
  'joia que aumenta os sufixos: só eles crescem',
);
same(
  magnified('Gemini Bow', 'Crafted: true', '{tags:attack,speed}{suffix}12% increased Attack Speed', '{tags:damage,elemental,cold,attack}{prefix}Adds 10 to 20 Cold Damage', '{prefix}28% increased Explicit Speed Modifier magnitudes'),
  ['15% increased Attack Speed', 'Adds 10 to 20 Cold Damage', '28% increased Explicit Speed Modifier magnitudes'],
  'arco que aumenta os mods de velocidade: só eles crescem',
);
same(
  magnified('Ruby', 'Crafted: true', '{suffix}Fragment Skills deal 12% increased Damage', '{suffix}Shades have 13% increased maximum Life', '{suffix}25% increased Damage', '{prefix}16% increased Effect of Suffixes'),
  ['Fragment Skills deal 12% increased Damage', 'Shades have 13% increased maximum Life', '28% increased Damage', '16% increased Effect of Suffixes'],
  'mod que o PoB não lê fica como foi salvo, e a conta perde a fração como a dele',
);
same(
  magnified('Ruby', 'Item Level: 80', '{tags:resource,life}{suffix}4% of Damage taken Recouped as Life', '{prefix}50% increased Effect of Suffixes'),
  ['4% of Damage taken Recouped as Life', '50% increased Effect of Suffixes'],
  'item colado do jogo já vem com o número final',
);
const versions = pobData.parseItem([
  'Rarity: UNIQUE', 'Headhunter', 'Heavy Belt', 'Version: Pre 0.2', 'Version: Current', 'Selected Version: 2', 'Base Variant: Heavy Belt', 'Variant: Pre 0.4', 'Variant: Current',
  'Selected Variant: 2', 'Has Alt Variant: true', 'Selected Alt Variant: 3', '{variant:2}Heavy Belt', 'Implicits: 2', '{variant:1}Has (1-3) Charm Slots', '{variant:2}Has 2 Charm Slots',
  '{version:1}+10 to Strength', '{version:2}+20 to Strength', '{variant:3}+30 to maximum Life', '{variant:4}+40 to maximum Life', 'Twice Corrupted',
].join('\n'));
same([versions.mods, versions.implicitCount], [['Has 2 Charm Slots', '+20 to Strength', '+30 to maximum Life'], 1], 'só as linhas da versão escolhida');
const grouped = pobData.parseItem('Rarity: UNIQUE\nMageblood\nUtility Belt\nSelected Variant Group: 1=2\nImplicits: 0\n{variant:1}{group:1}+1 to Strength\n{variant:2}{group:1}+2 to Strength');
same(grouped.mods, ['+2 to Strength'], 'só a variante escolhida do grupo');
const magic = pobData.parseItem('Rarity: MAGIC\nClinician&apos;s Silver Charm\nImplicits: 0\n35% increased Duration');
same([magic.name, magic.base, magic.mods], ["Clinician's Silver Charm", "Clinician's Silver Charm", ['35% increased Duration']], 'item mágico: base = nome');
const foil = pobData.parseItem('Rarity: RELIC\nHeadhunter\nHeavy Belt\n+40 to maximum Life');
same(foil, { name: 'Headhunter', base: 'Heavy Belt', rarity: 'unique', mods: ['+40 to maximum Life'], implicitCount: 0, sockets: [] }, 'único foil (RELIC no PoB): lido como o único que é');
same(pobData.parseNotes('<PathOfBuilding2><Notes>^xFF0000Fogo^7 acima de 30%\n\n\n\nfim</Notes></PathOfBuilding2>'), 'Fogo acima de 30%\n\nfim', 'notas sem cores do PoB');
same(pobData.parseNotes('<Notes>\n\t\t\n\t</Notes>'), '', 'notas vazias');

// --- PoB build with one stage (the author's Stormweaver) ---
const code = fs.readFileSync(path.join(fixtures, 'pob-zahduk.txt'), 'utf8').trim();
const xml = zlib.inflateSync(Buffer.from(code.replace(/-/g, '+').replace(/_/g, '/'), 'base64')).toString('utf8');
same(xml, fs.readFileSync(path.join(fixtures, 'pob-zahduk.xml'), 'utf8'), 'código do PoB = XML salvo');
const sorc = pobFollow.buildFromPobXml(xml, { id: 'sorc', importedAt: 1 });
same([sorc.className, sorc.ascendancy, sorc.stages.length, sorc.notes], ['Sorceress', 'Stormweaver', 1, ''], 'build do PoB sem etapas');
const st = sorc.stages[0];
same([st.groups.length, st.tree?.nodes.length, st.items.length], [12, 156, 12], 'gemas, árvore e itens da etapa única');
same(st.groups[0].gems.map((g) => g.name), ['Elemental Storm', 'Blinding Potency', 'Cooldown Recovery II', 'Magnified Area II', 'Slow Potency', 'Execute III'], 'primeiro grupo de gemas');
const belt = st.items.find((i) => i.slot === 'belt');
same([belt?.name, belt?.base, belt?.rarity, belt?.implicitCount], ['Headhunter', 'Heavy Belt', 'unique', 2], 'cinto único');
ok(st.items.every((i) => model.SLOT_ORDER.includes(i.slot) || /^(flask|charm)\d$/.test(i.slot)), 'todos os espaços conhecidos (troca de arma fica de fora)');

// --- gems with the "Enabled" box unticked in PoB2 ---
{
  const gem = (name, on = true) => `<Gem nameSpec="${name}" gemId="Metadata/Items/Gems/${/^(Pierce|Chain)/.test(name) ? 'Support' : 'Skill'}Gem${name}" level="1" enabled="${on}"/>`;
  const set = (id, ...groups) => `<SkillSet id="${id}" title="Level ${id}+">${groups.map((g) => `<Skill enabled="true">${g.join('')}</Skill>`).join('')}</SkillSet>`;
  const offXml = `<PathOfBuilding2><Build className="Ranger" level="90"/><Skills activeSkillSet="2">${set(1, [gem('Spark'), gem('Pierce')])}${set(2, [gem('Spark'), gem('Pierce'), gem('Chain', false)], [gem('Comet', false), gem('Chain')])}</Skills></PathOfBuilding2>`;
  const { stages } = pobFollow.buildFromPobXml(offXml, { id: 'off' });
  same(stages[1].groups.map((g) => [g.enabled, g.gems.map((x) => x.name)]), [[true, ['Spark', 'Pierce I']], [false, ['Comet', 'Chain I']]], 'gema desmarcada no PoB fica fora; com a skill desmarcada o grupo todo fica desligado');
  same([stage.noticeGroups(stages[0], stages[1]), stage.diffStages(stages[0], stages[1]).addedGems], [[], []], 'aviso: gema desmarcada no PoB não é para adicionar');
  same(pobFollow.activeStageFromPobXml(offXml).groups.map((g) => g.gems.length), [3, 2], 'Meu personagem continua mostrando todas as gemas dele');
}

// --- skills granted by an item: PoB2 0.28 keeps the supports the player sockets in them in the item's own group ---
{
  const gem = (name, id, on = true) => `<Gem nameSpec="${name}" ${id} level="1" enabled="${on}"/>`;
  const granted = (name, ...supports) => `<Skill enabled="true" slot="Weapon 1" source="Item:4:Adonia&apos;s Ego, Siphoning Wand">${gem(name, 'skillId="PinnacleOfPowerPlayer"')}${supports.join('')}</Skill>`;
  const support = (name, on) => gem(name, `gemId="Metadata/Items/Gems/SupportGem${name.replace(/ /g, '')}"`, on);
  const grantedXml = `<PathOfBuilding2><Build className="Sorceress" level="90"/><Skills activeSkillSet="1"><SkillSet id="1">${granted('Pinnacle of Power', support('Heightened Charges'))}${granted('Power Siphon')}${granted('Wither', support('Chain', false))}</SkillSet></Skills></PathOfBuilding2>`;
  const shown = (groups) => groups.map((g) => g.gems.map((x) => x.name));
  same(shown(pobFollow.buildFromPobXml(grantedXml, { id: 'granted' }).stages.flatMap((s) => s.groups)), [['Pinnacle of Power', 'Heightened Charges']], 'reforços encaixados na habilidade do item aparecem; sem reforço, ela fica de fora');
}

// --- stage pairing by title, by position and shared single sets ---
const pairs = pobFollow.pairStages(
  [{ title: 'Act 1' }, { title: 'Act 2' }, { title: 'Endgame' }],
  [{ title: 'endgame' }, { title: 'act 1' }, { title: 'ACT 2' }],
  [{ title: 'Default' }],
);
same(
  pairs.map((p) => [p.title, p.spec.title, p.itemSet.title]),
  [
    ['Act 1', 'act 1', 'Default'],
    ['Act 2', 'ACT 2', 'Default'],
    ['Endgame', 'endgame', 'Default'],
  ],
  'junta árvore pelo título e divide o conjunto único de itens',
);
same(
  pobFollow.pairStages([{ title: 'A' }, { title: 'B' }], [{ title: 'x' }, { title: 'y' }], []).map((p) => [p.spec.title, p.itemSet]),
  [
    ['x', null],
    ['y', null],
  ],
  'sem título igual, junta pela posição',
);
same(pobFollow.pairStages([{ title: 'A' }], [{ title: '1' }, { title: '2' }, { title: '3' }], []).length, 3, 'a lista mais longa manda');
// Maxroll Ice Shot Amazon: 5 skill steps, 3 trees and one gear set, titles that never match.
same(
  pobFollow
    .pairStages(
      [1, 6, 15, 31, 55].map((level) => ({ title: `Level ${level}`, level })),
      [
        { title: 'Early Campaign', level: 1 },
        { title: 'Campaign', level: 48 },
        { title: 'Endgame', level: 65 },
      ],
      [{ title: 'Campaign', level: 1 }],
    )
    .map((p) => [p.spec?.title, p.itemSet?.title]),
  [
    ['Early Campaign', 'Campaign'],
    ['Early Campaign', 'Campaign'],
    ['Early Campaign', 'Campaign'],
    ['Early Campaign', 'Campaign'],
    ['Campaign', 'Campaign'],
  ],
  'contagens diferentes: árvore pelo nível da etapa',
);
// Maxroll Lightning Arrow leveling: 5 acts, 2 trees with other names, gear only for Act 1 and Act 3.
same(
  pobFollow
    .pairStages(
      ['Act 1', 'Act 2', 'Act 3', 'Act 4', 'Act 5 / End of Campaign'].map((title) => ({ title })),
      [{ title: 'Damage First' }, { title: 'Movement Speed Early' }],
      [{ title: 'Act 1' }, { title: 'Act 3' }],
    )
    .map((p) => [p.spec?.title, p.itemSet?.title]),
  [
    ['Damage First', 'Act 1'],
    ['Damage First', 'Act 1'],
    ['Damage First', 'Act 3'],
    ['Damage First', 'Act 3'],
    ['Damage First', 'Act 3'],
  ],
  'contagens diferentes sem nível: a etapa repete a árvore e os itens da anterior',
);
// PoB: 4 skill sets, 2 trees, 3 item sets; only "Endgame" has the same title everywhere.
same(
  pobFollow
    .pairStages(
      [{ title: 'Act 1' }, { title: 'Act 2' }, { title: 'Act 3' }, { title: 'Endgame' }],
      [{ title: 'Endgame' }, { title: 'Leveling' }],
      [{ title: 'Early' }, { title: 'Mid' }, { title: 'Endgame' }],
    )
    .map((p) => [p.spec?.title, p.itemSet?.title]),
  [
    ['Leveling', 'Early'],
    ['Leveling', 'Early'],
    ['Leveling', 'Early'],
    ['Endgame', 'Endgame'],
  ],
  'PoB com contagens diferentes: começa no primeiro conjunto sem dono e não usa o do endgame antes',
);
// PoB2 loadouts: sets with the same id in braces belong together, whatever their names, counts and order.
{
  const rows = (...names) => names.map((title) => ({ title }));
  const joined = (skills, trees, items) => pobFollow.pairStages(rows(...skills), rows(...trees), rows(...items)).map((p) => [p.skills?.title, p.spec?.title, p.itemSet?.title]);
  same(
    joined(['Act 1-3 {1}', 'Act 4 {2}', 'Maps {3}'], ['Leveling {1,2}', 'Endgame {3}'], ['Boss gear {3}', 'Leveling gear {1,2}']),
    [
      ['Act 1-3 {1}', 'Leveling {1,2}', 'Leveling gear {1,2}'],
      ['Act 4 {2}', 'Leveling {1,2}', 'Leveling gear {1,2}'],
      ['Maps {3}', 'Endgame {3}', 'Boss gear {3}'],
    ],
    'PoB com conjuntos ligados por {1}: árvore dividida por duas etapas',
  );
  same(joined(['Campaign gems {1}', 'Map gems {2}'], ['Endgame {2}', 'Leveling {1}'], ['x']).map((p) => p[1]), ['Leveling {1}', 'Endgame {2}'], 'PoB com conjuntos ligados por {1}: mesma quantidade em outra ordem');
  same(joined(['Leveling {b}', 'Leveling {a}'], ['Leveling {a}', 'Leveling {b}'], []).map((p) => p[1]), ['Leveling {b}', 'Leveling {a}'], 'PoB com conjuntos ligados por {a}: vale antes do nome igual');
  same(joined(['A {1}', 'B {2}'], ['x', 'y'], []).map((p) => p[1]), ['x', 'y'], 'PoB com a ligação só de um lado: pela posição');
  same(joined(['Leveling {1}', 'Maps {2,3}'], ['Leveling {1,2}', 'Endgame {3}'], []).map((p) => p[1]), ['Leveling {1,2}', 'Endgame {3}'], 'PoB com um conjunto ligado a dois: usa a árvore que nenhuma etapa mostrou ainda');
  // One set per act on one side, one for two acts on the other.
  const perAct = ['Act 1', 'Act 2', 'Act 3', 'Act 4', 'Endgame'];
  const forTwo = ['Act 1-2', 'Act 1-2', 'Act 3-4', 'Act 3-4', 'Endgame'];
  same(joined(perAct, ['Act 1-2', 'Act 3-4', 'Endgame'], []).map((p) => p[1]), forTwo, 'uma árvore para dois atos: os atos 3 e 4 usam a deles');
  same(joined(['Act 1-2', 'Act 3-4', 'Endgame'], perAct, []).map((p) => p[0]), forTwo, 'gemas para dois atos: os atos 3 e 4 usam as deles');
  same(joined(['Endgame', 'Ato 1', 'Ato 2', 'Ato 3', 'Interlúdios'], ['Atos 3 e 4', 'Atos 1 e 2', 'Endgame'], []).map((p) => p[1]), ['Endgame', 'Atos 1 e 2', 'Atos 1 e 2', 'Atos 3 e 4', 'Atos 3 e 4'], 'árvore para dois atos em português e fora de ordem');
  same(joined(['Act 1', 'Act 2', 'Swap to Comet', 'Act 3', 'Act 4', 'Endgame'], ['Act 1', 'Swap to Comet', 'Endgame'], []).map((p) => p[1]), ['Act 1', 'Act 1', 'Swap to Comet', 'Swap to Comet', 'Swap to Comet', 'Endgame'], 'árvore trocada no meio dos atos: a do ato 1 não volta');
  const twice = ['Fire Act 1', 'Fire Act 2', 'Fire Act 3', 'Cold Act 1', 'Cold Act 2', 'Cold Act 3'];
  same(joined(twice, ['Acts 1-2', 'Act 3'], []).map((p) => p[1]), ['Acts 1-2', 'Acts 1-2', 'Act 3', 'Acts 1-2', 'Acts 1-2', 'Act 3'], 'atos repetidos em duas versões da build: cada ato usa a árvore dele');
  // Titles that say only where the stage ends: each one starts after the one before it, in every list.
  same(joined(['Até level 14', 'Até level 30', 'Até level 52', 'Endgame'], ['Até level 30', 'Até level 65', 'Mapas'], []).slice(0, 3).map((p) => p[1]), ['Até level 30', 'Até level 30', 'Até level 65'], 'etapas e árvores só com o fim no título');
  same(joined(['Até level 14', 'Até level 30', 'Até level 52', 'Endgame'], ['Level 1-14', 'Level 15-52', 'Endgame'], []).map((p) => p[1]), ['Level 1-14', 'Level 15-52', 'Level 15-52', 'Endgame'], 'etapas só com o fim e árvores com faixa de nível');
}

// --- Portuguese names of uniques and bases with an apostrophe (PoE2DB addresses drop it) ---
{
  const names = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/names-pt.json'), 'utf8'));
  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/item-catalog.json'), 'utf8'));
  const withApostrophe = [...new Set(Object.values(catalog.uniques).map((u) => u.name))].filter((n) => n.includes("'"));
  const missing = withApostrophe.filter((n) => !names.uniques[n]);
  ok(missing.length <= 1, `únicos com apóstrofo sem nome em português: ${missing.length} (${missing.slice(0, 5).join(', ')})`);
  same([names.uniques["Alpha's Howl"], names.bases["Scout's Vest"]], ['Uivo do Alfa', 'Colete do Batedor'], 'chave com apóstrofo, como o jogo escreve');
}

// --- current stage by level ---
const areas = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/areas.json'), 'utf8')).areas;
const acts = stage.actStarts(areas);
same([acts.get(1), acts.get(2), acts.get(3), acts.get(4), acts.get(5), acts.get(6)], [1, 13, 28, 40, 49, 56], 'nível de início de cada ato (areas.json)');
const mk = (title, extra = {}) => ({ ...model.makeStage({ title, groups: [{ label: '', enabled: true, gems: [{ name: title, support: false, level: 1, gameId: '' }] }] }), ...extra });
const mob = [mk('Até level 14'), mk('Do 15 ao 30'), mk('Do 31 ao 51'), mk('59+'), mk('Early Endgame'), mk('Medium Budget')];
same([0, 1, 14, 15, 30, 31, 58, 59, 90].map((lv) => stage.currentStageIndex(mob, lv, acts)), [0, 0, 0, 1, 1, 2, 2, 3, 3], 'etapa de cada nível');
same(stage.currentStageIndex(mob, null, acts), 0, 'sem nível: primeira etapa');
same(stage.currentStageIndex([], 10, acts), -1, 'sem etapas');
same(stage.nextStageStart(mob, 20, acts), 31, 'próxima etapa');
same(stage.nextStageStart(mob, 70, acts), null, 'sem próxima etapa');
const byAct = [mk('Act 1 {1}'), mk('Act 2 {2}'), mk('Act 3 {3}'), mk('Interludes+ {5}')];
same([1, 12, 13, 27, 28, 48, 49, 60].map((lv) => stage.currentStageIndex(byAct, lv, acts)), [0, 0, 1, 1, 2, 2, 3, 3], 'etapa pelo ato');
const typed = [mk('Act 1'), mk('Medium Budget', { userLevel: 70 })];
same(stage.currentStageIndex(typed, 75, acts), 1, 'nível digitado pelo jogador vale');
same(stage.enteredStage(mob, 14, 15, acts), 1, 'subir 14 → 15 entra na etapa 2');
same(stage.enteredStage(mob, 15, 16, acts), null, 'subir dentro da etapa não avisa');
same(stage.enteredStage(mob, null, 15, acts), null, 'primeiro nível lido não avisa');
same(stage.enteredStage(mob, 30, 29, acts), null, 'nível menor (outro personagem) não avisa');

// --- act entered (log areas) and the endgame stage ---
same(model.levelHints('Act 4+'), { level: null, act: 4 }, '"Act 4+" é o ato 4, não o nível 4');
same(model.levelHints('Level 29-58+ (Act 3+)'), { level: 29, act: 3 }, 'nível e ato juntos');
same(
  ['g2_town', 'G3_1', 'P1_2', 'MapBluff', 'g_endgame_town', 'HideoutFelled', 'Abyss_1', ''].map(stage.areaAct),
  [2, 3, 5, 9, 9, null, null, null],
  'ato de cada área (interlúdio = 5, mapas e cidade do endgame = endgame)',
);
same(stage.currentStageIndex(mob, { level: 70, act: 4 }, acts), 3, 'nível 70 ainda na campanha: etapa do 59+');
same(stage.currentStageIndex(mob, { level: 70, act: 9 }, acts), 4, 'no endgame: primeira etapa de endgame sem nível');
same(stage.enteredStage(mob, { level: 70, act: 5 }, { level: 70, act: 9 }, acts), 4, 'entrar no endgame avisa');
same(stage.enteredStage(mob, { level: 70, act: 9 }, { level: 71, act: 9 }, acts), null, 'subir de nível no endgame não avisa de novo');
const vault = [mk('Act 1'), mk('Act 2'), mk('Act 3'), mk('Act 4+'), mk('Early Endgame'), mk('Endgame')];
same(
  [{ level: 20, act: 1 }, { level: 12, act: 2 }, { level: 40, act: 3 }, { level: 44, act: 4 }, { level: 55, act: 5 }, { level: 66, act: 9 }].map((p) => stage.currentStageIndex(vault, p, acts)),
  [0, 1, 2, 3, 3, 4],
  'etapa pelo ato em que o personagem entrou (não pelo nível)',
);
same([4, 13, 28, 41].map((lv) => stage.currentStageIndex(vault, lv, acts)), [0, 1, 2, 3], 'sem área lida: ato pelo nível, como antes');
same(stage.enteredStage(vault, { level: 14, act: 1 }, { level: 14, act: 2 }, acts), 1, 'entrar no ato 2 avisa');
same(stage.enteredStage(vault, { level: 14, act: 1 }, { level: 15, act: 1 }, acts), null, 'nível sem trocar de ato não avisa numa build por ato');
const maxroll = [mk('Campaign: Act 4'), mk('Campaign: Act 5 / End of Campaign'), mk('Maps', { level: 65 })];
same([{ level: 50, act: 4 }, { level: 52, act: 5 }, { level: 66, act: 9 }].map((p) => stage.currentStageIndex(maxroll, p, acts)), [0, 1, 2], 'ato 5 = interlúdios');
const twoEnd = [mk('Act 1'), mk('ENDGAME (FULL LIFE)'), mk('ENDGAME (LOW LIFE)')];
same(stage.currentStageIndex(twoEnd, { level: 80, act: 9 }, acts), 1, 'só a primeira etapa de endgame avança sozinha');
const late = [mk('Act 1'), mk('Early Endgame'), mk('Level 90+')];
same([{ level: 70, act: 9 }, { level: 92, act: 9 }].map((p) => stage.currentStageIndex(late, p, acts)), [1, 2], 'etapa de endgame não fica na frente de uma etapa de nível depois dela');
const swap = [mk('Do 52 ao 58'), mk('59+'), mk('59+ Flameblast Swap (Opcional)')];
same(stage.currentStageIndex(swap, 60, acts), 1, 'mesmo nível: a etapa opcional não toma o lugar da principal');
const chase = [mk('Mapping', { level: 65 }), mk('Endgame: Late Mapping', { level: 65 }), mk('Endgame: Chase/Optional')];
same([{ level: 70, act: 9 }, { level: 100, act: 9 }].map((p) => stage.currentStageIndex(chase, p, acts)), [1, 1], 'etapa de endgame opcional não toma o lugar da principal ao entrar nos mapas');
const seq = [mk('Campaign: Level 2: Clearfell'), mk('Campaign: Level 3: Defeat Devourer'), mk('Campaign: Level 3 to 5')];
same(stage.currentStageIndex(seq, 4, acts), 2, 'mesmo nível em sequência: vale a última');

// --- stages the creator listed out of order (titles of three library builds) ---
same(['Interludes', 'Interlúdios', 'Interlude 1', 'Act 4 / Interludes', 'Interludes (Level 60)'].map((t) => model.levelHints(t)).map((h) => [h.level, h.act]), [[null, 5], [null, 5], [null, 5], [null, 4], [60, 5]], 'interlúdios = ato 5');
const titles = (list) => list.map((t) => mk(t));
const oil = titles(['Endgame (crit and CI)', 'Act 1 (before Rend)', 'Act 1 (Rend swap)', 'Act 2-3 (before oil barrage)', 'Act 3+ (oil barrage NO tier 4 support)', 'Act 4 (oil barrage Tier 4 supports)', 'Interludes', 'Weapon swap setup', 'Early maps']);
const giga = titles(['Mirror Tier Investment', 'High Investment - Giga Bonk', 'Late Endgame Falling Thunder + Ailiths (Budget)', 'Act 1', 'Act 2', 'Act 3', 'Act 4 - Hollow Form Temp Swap', 'Interludes', 'Early Endgame - Ailiths Chimes', 'Mid Endgame - Chaos Inoculation Swap']);
const tactician = titles(['Spear Stage 0', 'Stage 1', 'Stage 2', 'Stage 3', 'Stage 4', 'Act 1', 'Act 2', 'Act 3', 'Act 4', 'Act 5-6']);
const walk = [{ level: 1, act: 1 }, { level: 16, act: 2 }, { level: 32, act: 3 }, { level: 45, act: 4 }, { level: 50, act: 5 }, { level: 58, act: 6 }, { level: 65, act: 9 }, { level: 92, act: 9 }];
const walked = (list) => walk.map((p) => stage.currentStageIndex(list, p, acts));
same(walked(oil), [1, 3, 4, 5, 6, 6, 8, 8], 'endgame no começo da lista: a etapa de mapas depois dos atos entra no endgame');
same(walked(giga), [3, 4, 5, 6, 7, 7, 8, 8], 'endgame no começo da lista: "Early Endgame" entra no endgame');
same(walked(tactician), [5, 6, 7, 8, 9, 9, 9, 9], 'títulos que não dizem endgame: fica na última etapa de ato');
for (const t of ['Maps', 'Mapas', 'Mapa inicial', 'Mapeamento', 'Fim de jogo']) {
  const l = titles(['Ato 1', 'Ato 2', 'Ato 3', 'Ato 4', t]);
  same([stage.currentStageIndex(l, { level: 68, act: 9 }, acts), stage.enteredStage(l, { level: 66, act: 6 }, { level: 66, act: 9 }, acts)], [4, 4], `"${t}" depois dos atos entra no endgame, com aviso`);
}
same(stage.currentStageIndex(titles(['Campanha', 'Mapas iniciais', 'Endgame']), { level: 68, act: 9 }, acts), 1, '"Mapas iniciais" vem antes de "Endgame"');
for (const t of ['Campanha até os mapas', 'Leveling até mapas', 'Antes dos mapas', 'Pré-mapas', 'Leveling (sem mapas)', 'Do começo até o fim de jogo', 'Leveling until maps', 'Up to the endgame', 'Campanha até chegar nos mapas', 'Do início aos mapas', 'Leveling until you reach maps']) {
  same(stage.currentStageIndex(titles([t, 'Endgame']), { level: 68, act: 9 }, acts), 1, `"${t}" acaba quando os mapas abrem`);
}
for (const t of ['Pre-Endgame', 'Pré-endgame', 'Use until Mageblood - Endgame', 'Up to T15 maps', 'Até T15 mapas', 'Until tier 15 maps']) {
  same(stage.currentStageIndex(titles(['Ato 3', 'Ato 4', t, 'Endgame']), { level: 68, act: 9 }, acts), 2, `"${t}" é a primeira etapa dos mapas`);
}
same(stage.currentStageIndex(titles(['Ato 1', 'Até os mapas']), { level: 68, act: 9 }, acts), 1, '"Até os mapas" vale nos mapas quando nenhuma etapa é do endgame');
const shown = (list) => stage.progressionOrder(list).map((s) => list.indexOf(s));
same(shown(giga), [3, 4, 5, 6, 7, 8, 9, 2, 1, 0], 'na tela: campanha primeiro e o endgame do mais barato ao mais caro');
same(shown(oil), [1, 2, 3, 4, 5, 6, 7, 8, 0], 'na tela: a única etapa de endgame da frente vai para o fim');
same(shown(tactician), [5, 6, 7, 8, 9, 0, 1, 2, 3, 4], 'na tela: etapas numeradas mantêm a ordem do criador');
same(shown(titles(['Early Endgame', 'Late Endgame', 'Act 1'])), [2, 0, 1], 'na tela: endgame que já vem do barato ao caro não inverte');
for (const l of [mob, byAct, vault, swap, titles(['Endgame', 'Rich'])]) same(shown(l), l.map((_, i) => i), 'na tela: lista já em ordem, ou sem campanha, não muda');
same(shown(giga.map((s, i) => (i === 0 ? { ...s, userLevel: 10 } : s))), shown(giga), 'na tela: nível digitado não muda a ordem');
same(walked(stage.progressionOrder(giga)), [0, 1, 2, 3, 4, 4, 5, 5], 'a etapa atual é a mesma depois de ordenar');
same(walked(stage.progressionOrder(oil)), [0, 2, 3, 4, 5, 5, 7, 7], 'a etapa atual da Oil Barrage é a mesma depois de ordenar');
same(shown(titles(['Leveling', 'Level 40', 'Endgame'])), [0, 1, 2], 'na tela: "Leveling" sem nível continua no começo');
same(shown(titles(['1-20 points', 'Level 30-50', 'Endgame'])), [0, 1, 2], 'na tela: etapa de começo com o número de pontos continua no começo');
same(shown(titles(['98 points', 'Act 1', 'Act 2'])), [1, 2, 0], 'na tela: a build pronta com o número de pontos vai para o fim');
same(shown(titles(['4-link start', 'Level 30-50', 'Endgame'])), [0, 1, 2], 'na tela: etapa de começo com poucos links continua no começo');
for (const t of ['5 Link Endgame', '6 link mirror tier', '6 links', '4 link late game']) same(shown(titles([t, 'Act 1', 'Act 2'])), [1, 2, 0], `na tela: "${t}" é a build pronta, vai para o fim`);
same(shown(titles(['1 a 20 pontos', 'Level 30-50', 'Endgame'])), [0, 1, 2], 'na tela: "1 a 20 pontos" também é começo de campanha');
for (const t of ['League Start', 'League starter', 'Early Game', 'Start here', 'Comece aqui', 'Beginning', 'Início', 'Começo da liga', 'Primeiros níveis']) {
  const l = titles([t, 'Act 2', 'Act 3', 'Endgame']);
  same([shown(l), stage.currentStageIndex(l, { level: 3, act: 1 }, acts)], [[0, 1, 2, 3], 0], `na tela: "${t}" antes do ato 2 é o começo da campanha`);
}
same(shown(titles(['Início', 'Ato 1', 'Ato 2'])), [0, 1, 2], 'na tela: "Início" antes do ato 1 continua no começo');
same(shown(titles(['Early Game', 'Late Game', 'Act 1', 'Act 2'])), [2, 3, 0, 1], 'na tela: "Early Game" com outras builds prontas vai para depois dos atos');
same(shown(titles(['League Start', 'Mid Budget', 'High Budget', 'Level 1-30', 'Level 31-65'])), [3, 4, 0, 1, 2], 'na tela: "League Start" com outras builds prontas vai para depois da campanha');
same(shown(titles(['League Start', 'Mid Budget', 'High Budget', 'Level 12-30', 'Level 31-52'])), [3, 4, 0, 1, 2], 'na tela: e também quando a campanha da lista não começa no nível 1');
same(shown(titles(['Endgame', 'League Start', 'Act 2', 'Act 3'])), [2, 3, 0, 1], 'na tela: "Endgame" na frente de "League Start" não fica na primeira posição');
same(shown(titles(['Endgame start', 'Act 2', 'Act 3'])), [1, 2, 0], 'na tela: "Endgame start" é a build pronta');
// The stage is chosen in the creator's order and shown in the order it is played.
for (const l of [oil, giga, tactician, mob, vault, ...['Endgame', 'Endgame (50+ div)', 'Endgame T15+'].map((t) => titles([t, 'Act 1', 'Act 2', 'Act 3', 'Act 4', 'Interludes', 'Early maps (Level 65+)', 'Level 80+']))]) {
  const played = stage.progressionOrder(l);
  same(walk.map((p) => played[stage.currentStageIndex(played, p, acts, l)].title), walked(l).map((i) => l[i].title), `"${l[0].title}" primeiro: a ordem da tela não troca a etapa atual`);
}
{
  const l = titles(['Endgame (50+ div)', 'Act 1', 'Act 2', 'Early maps (Level 65+)', 'Level 80+']);
  const played = stage.progressionOrder(l);
  const at = (level, act) => played[stage.currentStageIndex(played, { level, act }, acts, l)].title;
  same([at(66, 9), at(82, 9), at(null, null)], ['Early maps (Level 65+)', 'Level 80+', 'Act 1'], 'endgame com preço no começo da lista não toma o lugar das etapas de nível; sem nível, a primeira da tela');
  same(played[stage.enteredStage(played, { level: 79, act: 9 }, { level: 80, act: 9 }, acts, l)]?.title, 'Level 80+', 'e o aviso sai ao chegar na etapa de nível');
  const byLevel = titles(['Endgame', 'Level 20', 'Level 40']);
  const levels = stage.progressionOrder(byLevel);
  same([[19, 20], [39, 40]].map(([a, b]) => stage.enteredStage(levels, a, b, acts, byLevel)), [null, 1], 'aviso com o endgame no começo da lista: só ao mudar de etapa');
}
const endFirst = titles(['Endgame', 'Act 1', 'Act 2']);
same(walked(endFirst).slice(-2), [0, 0], 'única etapa de endgame antes dos atos também entra no endgame');
same([10, 40, 70].map((level) => stage.currentStageIndex(titles(['Endgame', 'Do 1 ao 30', 'Do 31 ao 59']), { level, act: level < 60 ? 2 : 9 }, acts)), [1, 2, 0], 'endgame antes de etapas de nível da campanha');
same(stage.enteredStage(oil, { level: 64, act: 6 }, { level: 64, act: 9 }, acts), 8, 'entrar no endgame avisa mesmo fora de ordem');
const base = (list, i) => { const at = stage.previousStageIndex(list, i, acts); return at < 0 ? null : at; };
same(oil.map((_, i) => base(oil, i)), [null, null, 1, 1, 3, 4, 5, 6, 6], 'compara com a etapa anterior na progressão (ato 1 não tem)');
same([3, 4, 6, 7, 8, 9].map((i) => base(giga, i)), [null, 3, 5, 6, 7, 8], '"Temp Swap" sozinha no ato 4 serve de base');
same([0, 1, 5, 6].map((i) => base(tactician, i)), [null, 0, null, 5], 'ato 1 depois das etapas de endgame não tem anterior');
const gemling = titles(['Do 52 ao 58', '59+', '59+ Flameblast Swap (Opcional)', 'Early Endgame (Grenades)', 'Mid Endgame (Grenades)']);
same(gemling.map((_, i) => base(gemling, i)), [null, 0, 1, 1, 3], 'etapa opcional não serve de base');
same([['Leveling', 'Endgame'], ['Campaign', 'Maps'], ['Leveling', 'Early Endgame', 'Late Endgame']].map((l) => base(titles(l), l.length - 1)), [0, 0, 1], 'endgame sem nível compara com a etapa de antes');
same(base(titles(['Level 10', 'Budget (Optional)', 'Rich']), 2), 0, 'sem posição: a de cima na lista que não é opcional');
// Maxroll's Essence Drain and Oil Barrage guides.
const levelsFirst = titles(['Level 2: Clearfell', 'Level 3 to 5', 'Level 6 to 14', 'Act 1', 'Level 22 (Storm Wave)', 'Act 2', 'Act 3']);
same(levelsFirst.map((_, i) => base(levelsFirst, i)), [null, 0, 1, null, 2, 2, 4], 'ato listado depois das etapas de nível dele não é a etapa anterior delas');
same(base(levelsFirst.map((x, i) => (i === 3 ? { ...x, userLevel: 1 } : x)), 0), 3, 'a não ser com o nível posto à mão');
const typedEnd = gemling.map((x, i) => (i === 3 ? { ...x, userLevel: 68 } : x));
same([66, 68].map((level) => stage.currentStageIndex(typedEnd, { level, act: 9 }, acts)), [1, 3], 'nível posto à mão no endgame não pula para a etapa seguinte');

same([[1, 13], [13, 28], [59, 60], [59, 59], [60, null]].map(([a, b]) => stage.lastLevel(a, b)), [12, 27, null, null, null], 'a etapa acaba um nível antes da próxima');

// --- what changed between stages ---
const a = { ...mk('a'), groups: [{ label: '', enabled: true, gems: [{ name: 'Ice Shot', support: false, level: 1, gameId: '' }, { name: 'Pierce I', support: true, level: 1, gameId: '' }] }], tree: { version: '0_5', nodes: [1, 2] } };
const b = { ...mk('b'), groups: [{ label: '', enabled: true, gems: [{ name: 'Ice Shot', support: false, level: 1, gameId: '' }, { name: 'Chain', support: true, level: 1, gameId: '' }] }], tree: { version: '0_5', nodes: [1, 2, 3, 4] } };
same(stage.diffStages(a, b), { addedGems: ['Chain'], removedGems: ['Pierce I'] }, 'o que mudou da etapa anterior');
{
  const points = (n, from = 1) => ({ version: '', nodes: Array.from({ length: n }, (_, i) => from + i) });
  const list = [{ tree: points(93) }, { tree: points(93) }, { tree: points(93) }, { tree: points(120) }];
  same([stage.sharesTree(list, 0, -1, 1), stage.sharesTree(list, 1, 0, 6), stage.sharesTree(list, 2, 1, 31), stage.sharesTree(list, 3, 2, 60)], [true, true, true, false], 'a mesma árvore em várias etapas, com mais pontos do que o nível dá');
  same(stage.sharesTree(list, 2, 1, 65), false, 'com nível para todos os pontos eles já podem estar pegos');
  same([stage.sharesTree(list, 1, 0, null), stage.sharesTree([{ tree: points(93) }, { tree: points(90, 50) }], 0, -1, 1)], [false, false], 'etapa sem nível, ou árvore só desta etapa');
  const sets = { ...points(80), set1: points(24).nodes, set2: points(24, 25).nodes };
  same(stage.sharesTree([{ tree: sets }, { tree: sets }], 1, 0, 25), false, 'ponto de conjunto de arma conta uma vez só');
  const three = { ...points(104), set1: sets.set1, set2: sets.set2, set3: points(24, 49).nodes };
  same([25, 20].map((level) => stage.sharesTree([{ tree: three }, { tree: three }], 1, 0, level)), [false, true], 'também com três conjuntos de armas');
}
same(stage.diffStages(null, b), { addedGems: [], removedGems: [] }, 'primeira etapa não tem diferença');

// --- one build for the whole app: followed build = Upgrader build (PoB file), Caps / Alt+T sets ---
const followPob = require('../main/src/follow/follow-pob.cjs');
const mobalytics = require('../main/src/follow/import-mobalytics.cjs');
ok(pobFollow.pobXmlOf(sorc) === xml, 'build do PoB guarda o XML para o Upgrader');
const mobDoc = (f) => JSON.parse(fs.readFileSync(path.join(fixtures, f), 'utf8')).document;
const mobWithPob = mobalytics.buildFromMobalyticsDoc(mobDoc('mobalytics-public-many-stages.json'), { id: 'm1' });
ok(mobWithPob.stages.length > 1 && pobFollow.pobXmlOf(mobWithPob).startsWith('<'), 'Mobalytics com PoB: etapas do site e PoB para o Upgrader');
same(pobFollow.pobXmlOf(mobalytics.buildFromMobalyticsDoc(mobDoc('mobalytics-public-act-titles.json'), { id: 'm2' })), '', 'Mobalytics sem PoB: sem build no Upgrader');

const swapped = xml.replace('Elemental Storm', 'Spark').replace('SkillGemAscendancyElementalStorm', 'SkillGemSpark');
const twoStages = { ...pobFollow.buildFromPobXml(xml, { id: 'p1' }) };
const typedBuild = { ...twoStages, name: 'Minha Sorc', stages: twoStages.stages.map((s) => ({ ...s, userLevel: 42 })), pob: { profileId: 'pob-1', xmlPath: 'C:/x/b.xml', mtimeMs: 1 } };
const again = followPob.refreshFromXml(typedBuild, swapped, 2);
same([again.name, again.stages[0].userLevel, again.pob.mtimeMs, again.pob.profileId], ['Minha Sorc', 42, 2, 'pob-1'], 'PoB editado: nome, nível digitado e ligação continuam');
ok(again.stages[0].groups[0].gems[0].name === 'Spark', 'PoB editado: etapas lidas de novo');

{
  // Marks follow the stage, not its place in the list.
  const st = (id, title, over = {}) => ({ id, title, userLevel: null, skipped: false, ...over });
  const old = [st('1', 'Leveling'), st('2', 'Hybrid branch', { skipped: true }), st('3', 'Endgame', { userLevel: 65 })];
  const marks = (list, kind = 'pob') => followPob.keepMarks(list, old, kind).map((s) => [s.title, s.userLevel, s.skipped]);
  same(marks([st('1', 'Campaign start'), st('2', 'Leveling'), st('3', 'Hybrid branch'), st('4', 'Endgame')]), [['Campaign start', null, false], ['Leveling', null, false], ['Hybrid branch', null, true], ['Endgame', 65, false]], 'marcas: etapa nova no começo');
  same(marks([st('1', 'Hybrid branch'), st('2', 'Endgame')]), [['Hybrid branch', null, true], ['Endgame', 65, false]], 'marcas: primeira etapa apagada');
  same(marks([st('1', 'Leveling'), st('2', 'Ramo híbrido'), st('3', 'Endgame')]), [['Leveling', null, false], ['Ramo híbrido', null, true], ['Endgame', 65, false]], 'marcas: etapa que mudou de nome');
  same(marks([st('1', ''), st('2', ''), st('3', '')]).map((m) => m.slice(1)), [[null, false], [null, true], [65, false]], 'marcas: etapas sem nome vão pela posição');
  const twins = [st('1', 'Swap', { userLevel: 30 }), st('2', 'Swap', { userLevel: 60 })];
  same(followPob.keepMarks([st('1', 'Swap'), st('2', 'Swap')], twins, 'pob').map((s) => s.userLevel), [30, 60], 'marcas: dois nomes iguais vão pela posição');
  same(marks([st('2', 'Endgame'), st('3', 'Outro nome')], 'mobalytics'), [['Endgame', null, true], ['Outro nome', 65, false]], 'marcas: Mobalytics tem código próprio por etapa');
}

{
  // Alt+T right after a stage is added in PoB2: the main window still shows the old list, in another order.
  const list = (...names) => names.map((title, i) => ({ ...mk(title), id: String(i + 1) }));
  const shownBuild = { id: 'b', stages: stage.progressionOrder(list('Endgame', 'Act 1', 'Act 2')) };
  const opens = (stages, at, id = 'b') => { const b = followPob.inShownOrder({ id, stages }, shownBuild); return b.stages[followPob.shownStage(b, shownBuild, at)]?.title; };
  same([0, 1, 2].map((at) => opens(list('Endgame', 'Act 1', 'Act 2', 'Act 3'), at)), ['Act 1', 'Act 2', 'Endgame'], 'Alt+T com etapa nova no PoB2: abre na etapa que estava na tela');
  same([0, 1, 2].map((at) => opens(list('Endgame', 'Act 1', 'Act 2'), at)), ['Act 1', 'Act 2', 'Endgame'], 'Alt+T sem etapa nova: a etapa da tela');
  same([opens(list('Endgame', 'Ato 1', 'Ato 2', 'Ato 3'), 1), opens(list('Endgame', 'Act 1'), 1, 'outra')], ['Ato 1', 'Act 1'], 'etapa que mudou de nome, ou outra build: pela posição');
}

const mobLinked = { ...mobWithPob, pob: { profileId: 'm1', xmlPath: 'C:/x/m.xml', mtimeMs: 1 } };
const mobAgain = followPob.refreshFromXml(mobLinked, xml, 9);
same([mobAgain.stages.length, mobAgain.pob.mtimeMs], [mobWithPob.stages.length, 9], 'Mobalytics com PoB: PoB editado não troca as etapas do site');
{
  const onlyPob = mobalytics.buildFromMobalyticsDoc({ id: 'z', data: { name: 'Só PoB', pobCode: code, buildVariants: { values: {} } }, content: [] }, { id: 'm3' });
  const edited = followPob.refreshFromXml({ ...onlyPob, pob: { profileId: 'm3', xmlPath: 'C:/x/z.xml', mtimeMs: 1 } }, swapped, 9);
  same([edited.name, edited.source.kind, edited.stages[0].groups[0].gems[0].name], ['Só PoB', 'mobalytics', 'Spark'], 'Mobalytics só com o PoB: PoB editado troca as etapas');
  // The ids of these stages are only positions: a stage added in front must not hand the marks to its neighbour.
  const sets = (...titles) => `<PathOfBuilding2><Build className="Sorceress" level="90"/><Skills activeSkillSet="1">${titles.map((t, i) => `<SkillSet id="${i + 1}" title="${t}"><Skill enabled="true"><Gem nameSpec="Spark" gemId="Metadata/Items/Gems/SkillGemSpark" level="1" enabled="true"/></Skill></SkillSet>`).join('')}</Skills><Tree activeSpec="1"><Spec title="x" treeVersion="0_5" classId="1" ascendClassId="0" nodes="1,2"/></Tree></PathOfBuilding2>`;
  const before = followPob.refreshFromXml({ ...onlyPob, pob: { profileId: 'm3', xmlPath: 'C:/x/z.xml', mtimeMs: 1 } }, sets('Campanha', 'Ramo de gelo', 'Mapas'), 9);
  before.stages[1].skipped = true;
  before.stages[2].userLevel = 70;
  const after = followPob.refreshFromXml(before, sets('Nova primeira', 'Campanha', 'Ramo de gelo', 'Mapas'), 10);
  same(after.stages.map((s) => [s.title, s.skipped === true, s.userLevel ?? null]), [['Nova primeira', false, null], ['Campanha', false, null], ['Ramo de gelo', true, null], ['Mapas', false, 70]], 'Mobalytics só com o PoB: etapa nova no começo não troca as marcas do jogador');
}

const prof = followPob.fromProfile({ id: 'pob-9', name: 'Do Upgrader', xmlPath: 'C:/x/u.xml' }, xml, { id: 'f9', importedAt: 5, mtimeMs: 7 });
same([prof.id, prof.name, prof.source.kind, prof.pob], ['f9', 'Do Upgrader', 'pob', { profileId: 'pob-9', xmlPath: 'C:/x/u.xml', mtimeMs: 7 }], 'escolher no Upgrader segue a build');

const sets = followPob.toBuildData({ id: 'b', name: 'B', className: 'Ranger', ascendancy: 'Deadeye', stages: [mob[0], { ...mob[1], tree: { version: '', nodes: [1, 2] } }, mob[2]] }, 2, (n) => `Etapa ${n}`);
same(sets.skillSets.map((x) => [x.id, x.active]), [[1, false], [2, false], [3, true]], 'Caps: um conjunto por etapa, começando na etapa do nível');
same(sets.treeSpecs.map((t) => [t.id, t.active, t.treeVersion]), [[2, true, '']], 'Alt+T: árvore da etapa do nível ou a última antes dela');
same(followPob.toBuildData({ id: 'b', name: 'B', className: '', ascendancy: '', stages: [{ ...mob[0], title: '' }] }, -1, (n) => `Etapa ${n}`).skillSets[0].title, 'Etapa 1', 'etapa sem título ganha nome');

ok(followPob.pobPathAllowed('C:/app/pob-builds/follow-x.xml', [], 'C:/app/pob-builds'), 'lê PoB da pasta do app');
ok(followPob.pobPathAllowed('D:/PoB/Builds/Minha.xml', [{ xmlPath: 'D:/PoB/Builds/Minha.xml' }], 'C:/app/pob-builds'), 'lê PoB que o jogador adicionou');
ok(!followPob.pobPathAllowed('C:/Windows/win.ini', [], 'C:/app/pob-builds'), 'não lê outro arquivo');
ok(!followPob.pobPathAllowed('C:/outra/b.xml', [{ xmlPath: 'C:/x/b.xml' }], 'C:/app/pob-builds'), 'não lê XML fora da lista');

// --- skipped stages (branches of the build the player does not take) ---
const sk = [mob[0], { ...mob[1], skipped: true }, mob[2], mob[3]];
same([20, 40].map((lv) => stage.currentStageIndex(sk, lv, acts)), [0, 2], 'etapa pulada nunca é a atual');
same(stage.nextStageStart(sk, 10, acts), mob[2].level ?? stage.stageStart(mob[2], acts), 'próxima etapa ignora a pulada');
same(stage.previousStageIndex(sk, 2, acts), 0, 'compara com a etapa antes da pulada');
same(stage.enteredStage(sk, 14, 15, acts), null, 'subir para uma etapa pulada não avisa');
const skSets = followPob.toBuildData({ id: 'b', name: 'B', className: '', ascendancy: '', stages: sk }, 1, (n) => `Etapa ${n}`);
same([skSets.skillSets.length, skSets.skillSets.findIndex((x) => x.active)], [3, 1], 'Caps sem a etapa pulada, na etapa do card');
const store = require('../main/src/follow/follow-store.cjs');
const skBuild = { id: 'sk1', stages: mob.map((x, i) => ({ ...x, id: 's' + i, skipped: false })) };
same(store.withStageSkip(skBuild, 's1', true)?.stages.map((x) => x.skipped), mob.map((_, i) => i === 1), 'pular uma etapa');
same(store.withStageSkip(skBuild, 'nada', true), null, 'pular etapa que não existe');
const oneLeft = { id: 'o', stages: [{ id: 'a', skipped: true }, { id: 'b', skipped: false }] };
same([store.withStageSkip(oneLeft, 'b', true), store.withStageSkip(oneLeft, 'a', false)?.stages[0].skipped], [null, false], 'a última etapa não pode ser pulada');

// --- notice: new supports grouped by skill ---
const ng = (name, support = false) => ({ name, support, level: null, gameId: '' });
const ns = (groups) => ({ groups: groups.map((gems) => ({ label: '', enabled: true, gems })) });
const before = ns([[ng('Explosive Grenade'), ng('Multishot I', true)], [ng('Herald of Ash')]]);
const after = ns([[ng('Explosive Grenade'), ng('Multishot II', true), ng('Short Fuse I', true)], [ng('Herald of Ash')], [ng('Oil Grenade'), ng('Brutality I', true)], [ng('Pounce'), ng('Multishot II', true)]]);
same(stage.noticeGroups(before, after), [
  { skill: 'Oil Grenade', isNew: true, supports: ['Brutality I'] },
  { skill: 'Pounce', isNew: true, supports: ['Multishot II'] },
  { skill: 'Explosive Grenade', isNew: false, supports: ['Multishot II', 'Short Fuse I'] },
], 'aviso: skills novas primeiro, suportes novos de cada skill, skill sem mudança fica fora');
same(stage.noticeGroups(null, after), [], 'aviso: primeira etapa não tem grupos');
const twoLinks = ns([[ng('Explosive Grenade'), ng('Multishot I', true)], [ng('Explosive Grenade'), ng('Short Fuse I', true)], [ng('Herald of Ash')]]);
const offGroup = { groups: [...twoLinks.groups, { label: 'Swap', enabled: false, gems: [ng('Flame Blast'), ng('Brutality I', true)] }] };
same(stage.noticeGroups(twoLinks, offGroup), [], 'aviso: grupo desligado no PoB não conta como novo');
same([stage.diffStages(twoLinks, offGroup).addedGems, stage.diffStages(offGroup, twoLinks).removedGems], [[], []], 'grupo desligado não entra nem sai');
const turnedOff = { groups: twoLinks.groups.map((g, i) => (i === 2 ? { ...g, enabled: false } : g)) };
same(stage.diffStages(twoLinks, turnedOff).removedGems, ['Herald of Ash'], 'grupo que foi desligado conta como saída');
same(stage.noticeGroups(before, twoLinks), [{ skill: 'Explosive Grenade', isNew: false, supports: ['Short Fuse I'] }], 'aviso: mesma skill em dois grupos junta os suportes');

// --- PoB whose sets say no level: opens on the one the author left active ---
{
  const set = (title, i) => `<SkillSet id="${i + 1}" title="${title}"><Skill enabled="true"><Gem nameSpec="Spark" level="1"/></Skill></SkillSet>`;
  const opened = (list, active) => {
    const xml = `<PathOfBuilding2><Build level="92" className="Witch"/><Skills activeSkillSet="${active}">${list.map(set).join('')}</Skills></PathOfBuilding2>`;
    const { stages } = store.cleanBuild(pobFollow.buildFromPobXml(xml, { id: 'a-1' }));
    return stage.currentStageIndex(stages, { level: 5, act: 1 }, acts);
  };
  same(opened(['', '', 'Lowlife', ''], 3), 2, 'PoB sem níveis: abre no conjunto que o autor deixou ativo');
  same([opened(['Leveling', 'Budget', 'Rich'], 3), opened(['Act 3', 'Rich'], 2), opened(['Campanha', 'Endgame'], 2), opened(['Level 10', 'Rich'], 2)], [0, 0, 0, 0], 'PoB com etapa de campanha, ato, endgame ou nível: o conjunto ativo não conta');
}

// --- Alt+B card: the same stage as the main window ---
const view = await import('../renderer/src/web/builds/follow/card/follow-card-view.ts');
{
  // 1 = class start, 6 = ascendancy, 9 = quest reward (PoB2 has it among the points, the tree does not).
  const tree = { nodes: { 1: { id: 1, classesStart: ['Witch'] }, 2: { id: 2 }, 3: { id: 3 }, 4: { id: 4 }, 5: { id: 5 }, 6: { id: 6, ascendancy: 'Lich' } } };
  const [first, second] = [{ nodes: [1, 2] }, { nodes: [1, 2, 3, 4, 5, 6, 9], set1: [4], set2: [5] }];
  same([view.treePoints(tree, second, first), view.treePoints(tree, first, null)], [{ total: 3, added: 2 }, { total: 1, added: 0 }], 'card: total e pontos novos só da árvore, com os conjuntos de arma contados uma vez');
  same(view.treePoints(null, second, first), { total: 7, added: 5 }, 'card sem PoB2: conta o que veio na build');
}
const lv = (level) => ({ groups: [], level, act: null, userLevel: null, title: '' });
const order = [lv(1), lv(15), lv(30), lv(null), lv(59)];
const startsOf = order.map((x) => stage.stageStart(x, acts));
for (const level of [null, 1, 14, 15, 29, 30, 58, 59, 90]) {
  same(view.levelStageIndex(startsOf, level), stage.currentStageIndex(order, level, acts), `card e janela na mesma etapa no nível ${level}`);
}
same([view.nextStart(startsOf, 1), view.nextStart(startsOf, 4), view.nextStart(startsOf, 3)], [30, null, null], 'card: próximo nível de etapa');
same([view.stageProgress(15, 30, 15), view.stageProgress(15, 30, 22.5), view.stageProgress(15, 30, 40), view.stageProgress(15, null, 20)], [0, 0.5, 1, null], 'card: barra da etapa');
same([view.gemColor('red'), view.gemColor('purple'), view.gemColor(undefined)], ['red', 'white', 'white'], 'card: cor da gema');

{
  const kept = gemling;
  const bases = kept.map((_, i) => stage.previousStageIndex(kept, i, acts));
  same(view.stageChange(kept, 3, bases[3]).removed, ['59+'], 'card: "Early Endgame" compara com a 59+, não com a opcional');
  same(view.stageChange(kept, 0, bases[0]).removed, [], 'card: sem etapa anterior nada sai');
  const treed = kept.map((x, i) => (i === 1 ? x : { ...x, tree: { version: '', nodes: [i] } }));
  const specs = followPob.toBuildData({ id: 'b', name: 'B', className: '', ascendancy: '', stages: treed }, 3, (n) => `Etapa ${n}`, bases).treeSpecs;
  same(specs.map((t) => [t.id, t.baseId]), [[1, null], [3, 1], [4, 1], [5, 4]], 'Alt+T: compara com a árvore da etapa anterior; etapa sem árvore usa a de antes dela');
  same(followPob.toBuildData({ id: 'b', name: 'B', className: '', ascendancy: '', stages: treed }, 3, String).treeSpecs.every((t) => t.baseId === undefined), true, 'Alt+T: sem dado da janela principal, a árvore anterior');
  // The file keeps the creator's order, the index comes from the screen.
  const saved = { id: 'g', name: 'G', className: '', ascendancy: '', stages: giga.map((x, i) => ({ ...x, id: `s${i}`, skipped: i === 1, tree: { version: '', nodes: [i] } })) };
  const played = stage.progressionOrder(saved.stages).filter((x) => !x.skipped);
  const playedBases = played.map((_, i) => stage.previousStageIndex(played, i, acts));
  const opened = followPob.toBuildData(followPob.inShownOrder(saved, { id: 'g', stages: played }), 0, String, playedBases);
  same([opened.skillSets, opened.treeSpecs].map((l) => l.find((x) => x.active).title), ['Act 1', 'Act 1'], 'Caps e Alt+T abrem na etapa que está na tela');
  same(opened.treeSpecs.map((t) => t.title), played.map((x) => x.title), 'Caps e Alt+T: etapas na ordem da tela, sem as puladas');
  same(opened.treeSpecs.slice(0, 2).map((t) => t.baseId), [null, 1], 'Alt+T: "Act 2" compara com "Act 1"');
  same(followPob.inShownOrder(saved, { id: 'outra', stages: played }) === saved, true, 'tela ainda com outra build: fica a ordem do arquivo');
  same(saved.stages[0].id, 's0', 'a build salva não muda');
}

// --- what the main window sends to the card and the notice ---
const payloads = require('../main/src/follow/follow-payloads.cjs');
const clean = payloads.cleanFollowNotice({ level: '22', fromLevel: null, toLevel: '', addedNodes: -3, addedGems: ['A', 5], groups: [null, { skill: 'X', isNew: 'yes', supports: 'no' }], buildName: 'x'.repeat(500) });
same([clean.level, clean.fromLevel, clean.toLevel, clean.addedNodes, clean.addedGems, clean.groups, clean.buildName.length], [22, 22, null, 0, ['A', '5'], [{ skill: 'X', isNew: false, supports: [] }], 200], 'aviso: dados limpos');
same([payloads.cleanFollowNotice(null), payloads.cleanFollowNotice({ level: null }), payloads.cleanFollowNotice({ level: 'abc' })], [null, null, null], 'aviso: sem nível é recusado');
same(payloads.cleanFollowNotice({ level: 30, fromLevel: 29.6, toLevel: 44 }).toLevel, 44, 'aviso: faixa de níveis');
const many = Array.from({ length: payloads.MAX_STAGES + 1 }, () => ({}));
same(
  [{ build: null, starts: [], bases: [] }, { build: { stages: [] }, starts: [], bases: [] }, { build: { stages: many }, starts: [], bases: [] }, { build: null }, null, { build: 'x', starts: [], bases: [] }].map(payloads.validCardState),
  [true, true, false, false, false, false],
  'card: estado aceito só quando faz sentido',
);

console.log(errors ? `${errors} erro(s) em ${checked} conferências` : `seguir build: ${checked} conferências OK`);
process.exit(errors ? 1 : 0);
