// Usage: node scripts/test-vendor-classes.mjs
// Each vendor class pattern must find its own "Item Class:" line and no other (1.0 shield split, Crossbows/Talismans).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { VENDOR_CLASSES, ANY_SHIELD, optPattern } = await import('../renderer/src/web/stash-search/vendor-regex.ts');
const { recoverVendorSel } = await import('../renderer/src/web/stash-search/vendor-regex-recover.ts');
const { CLASS_TO_CATEGORY, augCategoryOf, baseRuneSockets, canonicalClass } = await import('../renderer/src/web/price-check/filters/item-classes.ts');
const { modifiersPage } = await import('../renderer/src/parser/item-parser.ts');
const { buildDicts, translateItemText } = await import('../renderer/src/parser/item-lang.ts');

const options = VENDOR_CLASSES.flatMap((g) => g.options);
const gameName = (opt) => (opt.id === 'shields' ? 'Shields' : opt.en);
const line = (cls) => `Item Class: ${cls}`;
const hits = (pattern, text) => new RegExp(pattern, 'i').test(text);

for (const opt of options) {
  const p = optPattern(opt, 'en');
  assert.ok(hits(p, line(gameName(opt))), `${opt.id}: "${p}" acha "${gameName(opt)}"`);
  for (const other of options) {
    if (other !== opt) assert.ok(!hits(p, line(gameName(other))), `${opt.id}: "${p}" não pode achar "${gameName(other)}"`);
  }
}
for (const cls of ['Shields', 'Tower Shields', 'Crest Shields', 'Targes']) assert.ok(hits(ANY_SHIELD.pattern, line(cls)), `Bases de itens acha ${cls}`);
// A gem names the weapon it needs in the singular.
const GEM_WEAPONS = ['Dagger', 'Bow', 'Crossbow', 'Wand', 'Sceptre', 'Spear', 'Claw', 'Flail', 'Quarterstaff', 'Staff', 'Talisman', 'Trap', 'Shield', 'Buckler', 'Focus', 'One Hand Sword', 'One Hand Axe', 'One Hand Mace', 'Two Hand Sword', 'Two Hand Axe', 'Two Hand Mace', 'Any Martial Weapon, Unarmed'];
for (const opt of [...options, ANY_SHIELD])
  for (const gem of GEM_WEAPONS) assert.ok(!hits(optPattern(opt, 'en'), `Requires: ${gem}`), `${opt.id}: "${opt.pattern}" acende a gema que pede ${gem}`);
assert.ok(!hits(ANY_SHIELD.pattern, line('Crossbows')) && !hits(ANY_SHIELD.pattern, line('Talismans')), 'Bases de itens: escudo não acha Bestas nem Talismãs');

// Searches saved before the change keep opening in "Personalizar".
assert.deepEqual(recoverVendorSel('"s: cr"')?.classes, ['crossbows'], 'busca antiga de Bestas');
assert.deepEqual(recoverVendorSel('"s: ta"')?.classes, ['talismans'], 'busca antiga de Talismãs');

// Option lines must not hit the lines every item shows (weapon properties, granted skills).
const { VENDOR_GROUPS, buildVendorRegex, optionAllowed } = await import('../renderer/src/web/stash-search/vendor-regex.ts');
const { refreshSavedSearches, refreshSavedText } = await import('../renderer/src/web/stash-search/vendor-regex-recover.ts');
const opt = (group, id) => VENDOR_GROUPS.find((g) => g.id === group).options.find((o) => o.id === id);
const lineCases = [
  ['speed', 'crit', 'en', ['27% increased Critical Hit Chance', '+1.5% to Critical Hit Chance', '27% increased Critical Hit Chance for Spells'], ['Critical Hit Chance: 5.00%']],
  ['speed', 'crit', 'pt', ['Chance de golpe crítico aumentada em 27%', 'Chance de golpe crítico de magias aumentada em 18% (rune)'], ['Chance de Golpe Crítico: 5.00%']],
  ['rarity', 'rare', 'pt', ['Raridade: Raro'], ['Concede Habilidade: Rasgar Alma nível 17', 'Raridade de Itens: +20% (augmented)']],
  ['rarity', 'magic', 'pt', ['Raridade: Mágico'], ['Raridade: Moeda', 'Concede Habilidade: Malícia nível 20']],
  ['rarity', 'normal', 'pt', ['Raridade: Normal'], ['Concede Habilidade: Nível 17']],
  ['damage', 'spelldmg', 'en', ['40% increased Spell Damage', '20% more Spell Damage'], ['+25% to Critical Spell Damage Bonus']],
  ['damage', 'spelldmg', 'pt', ['Dano mágico aumentado em 40%', '+20% de dano mágico'], ['Bônus de dano mágico crítico aumentado em 25%', 'Dano mágico ignora 5% das resistências elementais do inimigo com a Salvaguarda Rúnica baixa']],
  // Two-Stone Rings (and the Abyss modifiers) name two resistances in one line.
  ['res', 'fire', 'en', ['+30% to Fire Resistance', '+14% to Fire and Cold Resistances', '+14% to Fire and Lightning Resistances', '+9% to Fire and Chaos Resistances'], ['+14% to Cold and Lightning Resistances']],
  ['res', 'cold', 'en', ['+30% to Cold Resistance', '+14% to Fire and Cold Resistances', '+14% to Cold and Lightning Resistances', '+9% to Cold and Chaos Resistances'], ['+14% to Fire and Lightning Resistances']],
  ['res', 'light', 'en', ['+30% to Lightning Resistance', '+14% to Fire and Lightning Resistances', '+14% to Cold and Lightning Resistances', '+9% to Lightning and Chaos Resistances'], ['+14% to Fire and Cold Resistances']],
  ['res', 'fire', 'pt', ['+30% à resistência a dano de fogo', '+14% à resistência a dano de fogo e frio', '+14% à resistência a dano de fogo e elétrico', '+9% de resistência a dano de caos e fogo'], ['+14% à resistência a dano de frio e elétrico']],
  ['res', 'cold', 'pt', ['+30% à resistência a dano de frio', '+14% à resistência a dano de fogo e frio', '+14% à resistência a dano de frio e elétrico', '+9% à resistência a dano de caos e frio'], ['+14% à resistência a dano de fogo e elétrico']],
  ['res', 'light', 'pt', ['+30% à resistência a dano elétrico', '+14% à resistência a dano de fogo e elétrico', '+14% à resistência a dano de frio e elétrico', '+9% à resistência a dano de caos e elétrico'], ['+14% à resistência a dano de fogo e frio']],
  ['defmods', 'mana', 'en', ['+40 to maximum Mana', '12% increased maximum Mana'], ['20% of Damage is taken from Mana before Life']],
  ['skills', 'trap', 'en', ['+1 to Level of all Trap Skills'], ['+2 to Level of all Projectile Skills', '+1 to Level of all Skills']],
  ['skills', 'trap', 'pt', ['+2 ao nível de todas as habilidades de armadilha'], ['+2 ao nível de todas as habilidades', '+1 ao nível de todas as habilidades de projétil']],
  ['skills', 'anyskill', 'pt', ['+1 ao nível de todas as habilidades', '+2 ao nível de todas as habilidades de magia de fogo', '+1 ao nível de todas as habilidades corpo a corpo'], ['+1 ao nível de Bola de Fogo']],
  ['skills', 'spell', 'pt', ['+2 ao nível de todas as habilidades de magia'], ['+2 ao nível de todas as habilidades de magia de fogo', '+2 ao nível de todas as habilidades']],
  ['skills', 'fire', 'pt', ['+2 ao nível de todas as habilidades de magia de fogo'], ['+2 ao nível de todas as habilidades de magia de frio', 'Adiciona de 53 a 83 de dano de fogo']],
  ['skills', 'cold', 'pt', ['+2 ao nível de todas as habilidades de magia de frio'], ['+2 ao nível de todas as habilidades de magia', '+30% à resistência a dano de frio']],
  ['skills', 'light', 'pt', ['+2 ao nível de todas as habilidades de magia elétrica'], ['+2 ao nível de todas as habilidades de magia de caos', '+30% à resistência a dano elétrico']],
  ['skills', 'chaos', 'pt', ['+2 ao nível de todas as habilidades de magia de caos'], ['+2 ao nível de todas as habilidades de magias físicas', '+13% à resistência a dano de caos']],
  ['skills', 'phys', 'pt', ['+2 ao nível de todas as habilidades de magias físicas'], ['+2 ao nível de todas as habilidades de magia']],
  ['skills', 'melee', 'pt', ['+2 ao nível de todas as habilidades corpo a corpo'], ['+2 ao nível de todas as habilidades de projétil']],
  ['skills', 'proj', 'pt', ['+2 ao nível de todas as habilidades de projétil'], ['+2 ao nível de todas as habilidades corpo a corpo']],
  ['skills', 'minion', 'pt', ['+2 ao nível de todas as habilidades de lacaio'], ['+2 ao nível de todas as habilidades']],
  ['defence', 'es', 'en', ['Energy Shield: 312 (augmented)'], ['Enemies you Curse take 6% increased Damage', 'Energy Shield Recharge starts after spending a total of 2000 Mana, no more than once every 2 seconds']],
  // Desecrated modifiers give two attributes in one line.
  ['attr', 'str', 'en', ['+12 to Strength', '+12 to Strength and Dexterity', '+12 to Strength and Intelligence', '+13 to all Attributes'], ['+12 to Dexterity and Intelligence']],
  ['attr', 'dex', 'en', ['+12 to Dexterity', '+12 to Strength and Dexterity', '+12 to Dexterity and Intelligence', '+13 to all Attributes'], ['+12 to Strength and Intelligence']],
  ['attr', 'int', 'en', ['+12 to Intelligence', '+12 to Strength and Intelligence', '+12 to Dexterity and Intelligence', '+13 to all Attributes'], ['+12 to Strength and Dexterity']],
  ['attr', 'str', 'pt', ['+12 à Força', '+12 à Força e à Destreza', '+12 à Força e à Inteligência', '+13 a todos os atributos'], ['+12 à Destreza e à Inteligência']],
  ['attr', 'dex', 'pt', ['+12 à Destreza', '+12 à Força e à Destreza', '+12 à Destreza e à Inteligência', '+13 a todos os atributos'], ['+12 à Força e à Inteligência']],
  ['attr', 'int', 'pt', ['+12 à Inteligência', '+12 à Força e à Inteligência', '+12 à Destreza e à Inteligência', '+13 a todos os atributos'], ['+12 à Força e à Destreza']],
  // Lines copied on the Portuguese client (21/12/2026, scripts/fixtures/itens-pt-21-12.txt).
  ['speed', 'crit', 'pt', ['+15% à chance de golpe crítico', 'Chance de golpe crítico aumentada em 44%'], ['Chance de Golpe Crítico: 20.00% (augmented)', 'Mutila ao causar golpe crítico — Valor não escalável']],
  ['defence', 'ar', 'pt', ['Armadura: 1200 (augmented)'], ['Armadura de Placas Maji', 'Armadura e evasão aumentadas em 230(200-260)%', 'Armadura, evasão e escudo de energia aumentados em 18% (rune)']],
  ['defence', 'ev', 'pt', ['Evasão: 1093 (augmented)'], ['Evasão e escudo de energia aumentados em 20%']],
  ['attr', 'dex', 'pt', ['+25 à Destreza', '+13 a todos os atributos'], ['Requer: Nível 78, 163 Des']],
  ['damage', 'flatfire', 'pt', ['Adiciona de 53 a 83 de dano de fogo'], ['Dano de Fogo: 53-83 (fire)']],
  ['rarity', 'rare', 'pt', ['Raridade: Raro'], ['Raridade de Itens: +37% (augmented)', 'Raridade de Monstros: +85% (augmented)']],
  // Real lines that each option lit up (or missed) by mistake (29/12/2026).
  ['res', 'fire', 'en', ['+30% to Fire Resistance'], ['+4% to Fire Spell Critical Hit Chance', '+1% to Maximum Fire Resistance', 'Damage Penetrates 9% Fire Resistance']],
  ['res', 'fire', 'en', ['+26% to Fire Resistance'], ['-26% to Fire Resistance', 'Minions have +7% to Fire Resistance']],
  ['res', 'cold', 'en', ['+26% to Cold Resistance'], ['-26% to Cold Resistance', 'Minions have +7% to Cold Resistance']],
  ['res', 'light', 'en', ['+26% to Lightning Resistance'], ['-26% to Lightning Resistance', 'Minions have +7% to Lightning Resistance']],
  ['res', 'chaos', 'en', ['+12% to Chaos Resistance', '+9% to Fire and Chaos Resistances'], ['Minions have +7% to Chaos Resistance', '+1% to Maximum Chaos Resistance', '+12% of Armour also applies to Chaos Damage']],
  ['res', 'fire', 'pt', ['+30% à resistência a dano de fogo'], ['+1% à resistência a dano de fogo máxima', 'Dano ignora 9% da resistência a dano de fogo']],
  ['res', 'light', 'pt', ['+30% à resistência a dano elétrico'], ['+1% à resistência a dano elétrico máxima']],
  ['res', 'chaos', 'pt', ['+30% à resistência a dano de caos', '+9% de resistência a dano de caos e fogo'], ['+1% à resistência a dano de caos máxima']],
  ['res', 'allres', 'en', ['+12% to all Elemental Resistances'], ['Gain 5% of Damage as Extra Damage of all Elements', 'Minions have +12% to all Elemental Resistances']],
  ['defmods', 'life', 'en', ['+40 to maximum Life', '6% increased maximum Life'], ['Regenerate 0.45% of maximum Life per second', 'Shades have 24% increased maximum Life', 'Monsters gain 16% of maximum Life as Extra maximum Energy Shield']],
  ['defmods', 'life', 'pt', ['+83 de vida máxima', 'Vida máxima aumentada em 6%'], ['Monstros ganham 16% de vida máxima como escudo de energia máximo adicional', 'Vida máxima dos lacaios aumentada em 9%']],
  ['defmods', 'mana', 'en', ['+40 to maximum Mana', '12% increased maximum Mana'], ['10% increased Spell Damage per 100 maximum Mana', '12% reduced maximum Mana']],
  ['defmods', 'mana', 'pt', ['+40 de mana máximo', 'Mana máximo aumentado em 12%'], ['Recupera 2% de mana máximo ao matar', 'Mana máximo reduzido em 12%']],
  ['damage', 'incphys', 'en', ['120% increased Physical Damage'], ['Hits with this weapon have 1 to 5 Added Physical Damage per 1% Block Chance']],
  ['skills', 'anyskill', 'en', ['+2 to Level of all Minion Skills', '+1 to Level of all Skills'], ['+1 to Limit for Elemental Skills', '+10% to Quality of all Skills']],
  ['rarity', 'magic', 'pt', ['Raridade: Mágico'], ['Raridade: Moeda']],
  ['attr', 'str', 'en', ['+10 to Strength', '+10 to Strength and Dexterity', '+5 to all Attributes'], ['Convert 50% of Requirements to Strength', '-16 to Strength']],
  ['defmods', 'esmod', 'en', ['+40 to maximum Energy Shield', '12% increased maximum Energy Shield'], ['Monsters gain 16% of maximum Life as Extra maximum Energy Shield']],
  ['defmods', 'esmod', 'pt', ['+40 de escudo de energia máximo', 'Escudo de energia máximo aumentado em 12%'], ['Monstros ganham 16% de vida máxima como escudo de energia máximo adicional']],
  ['defence', 'es', 'en', ['Energy Shield: 210 (augmented)'], ['Enemies in your Presence are Hindered']],
  ['props', 'quality', 'en', ['Quality: +20% (augmented)', 'Quality (Mana Modifiers): +20% (augmented)'], ['Item Rarity: +16% (augmented)']],
  ['props', 'quality', 'pt', ['Qualidade: +20% (augmented)'], ['Raridade de Itens: +20% (augmented)']],
  ['other', 'rarity', 'en', ['15% increased Rarity of Items found'], ['8% increased Rarity of Items found in Map']],
  ['other', 'rarity', 'pt', ['Raridade de itens encontrados aumentada em 15%'], ['Raridade de itens encontrados no mapa aumentada em 8%', 'Raridade de Itens: +54% (augmented)']],
  ['damage', 'flatele', 'en', ['Adds 1 to 20 Lightning Damage', 'Adds 2 to 5 Cold damage to Attacks'], ['Adds a Mirror of Delirium to a Map', 'Adds Vaal Beacons to a Map']],
  ['speed', 'aspd', 'en', ['14% increased Attack Speed'], ['Companions have 18% increased Attack Speed']],
  ['speed', 'aspd', 'pt', ['Velocidade de ataque aumentada em 14%', 'Velocidade de ataque com arcos aumentada em 7%'], ['Companheiros têm a velocidade de ataque aumentada em 18%']],
  ['speed', 'cspd', 'en', ['14% increased Cast Speed'], ['Allies in your Presence have 10% increased Cast Speed']],
  ['speed', 'cspd', 'pt', ['Velocidade de conjuração aumentada em 14%'], ['aliados em sua presença têm a velocidade de conjuração aumentada em 10%']],
  ['speed', 'crit', 'en', ['27% increased Critical Hit Chance'], ['Allies in your Presence have 47% increased Critical Hit Chance']],
  ['speed', 'crit', 'pt', ['Chance de golpe crítico aumentada em 27%'], ['Aliados em sua presença têm uma chance de golpe crítico aumentada em 47%']],
  ['attr', 'dex', 'en', ['+25 to Dexterity', '+13 to all Attributes', '+10 to Dexterity and Intelligence', '+11 to Strength and Dexterity'], ['+2 to Level of all Attack Skills']],
  ['attr', 'int', 'en', ['+25 to Intelligence', '+13 to all Attributes', '+10 to Dexterity and Intelligence', '+21 to Strength and Intelligence'], ['25% chance to Intimidate Enemies for 4 seconds on Hit', '+2 to Level of all Attack Skills']],
  ['attr', 'str', 'pt', ['+10 à Força e à Destreza', '+10 à Força'], ['+10 à Destreza e à Inteligência']],
  ['attr', 'dex', 'pt', ['+10 à Força e à Destreza', '+10 à Destreza e à Inteligência'], ['+10 à Força e à Inteligência']],
  ['attr', 'int', 'pt', ['+10 à Força e à Inteligência', '+10 à Destreza e à Inteligência'], ['+10 à Força e à Destreza']],
];
for (const [group, id, lang, yes, no] of lineCases) {
  const p = optPattern(opt(group, id), lang);
  for (const l of yes) assert.ok(hits(p, l), `${group}:${id} ${lang}: "${p}" acha "${l}"`);
  for (const l of no) assert.ok(!hits(p, l), `${group}:${id} ${lang}: "${p}" não pode achar "${l}"`);
}
// Every old pattern ends in one the generator writes today, and a search already up to date is left alone.
const { LEGACY_CLASS_PATTERNS } = await import('../renderer/src/web/stash-search/vendor-regex.ts');
const current = new Set([...options, ANY_SHIELD, ...VENDOR_GROUPS.flatMap((g) => g.options)].flatMap((o) => [optPattern(o, 'en'), optPattern(o, 'pt')]));
const READY = new Set(['% to (fire|cold|lightning).*res', 'ia a dano.*(fogo|frio|el.trico)']);
for (const [from, to] of Object.entries(LEGACY_CLASS_PATTERNS)) {
  assert.ok(current.has(to) || READY.has(to), `"${from}" vira "${to}", que o gerador não escreve mais`);
  assert.equal(refreshSavedText(`"${from}"`), `"${to}"`, `"${from}" para no meio do caminho`);
}
// A ready search the upgrade changes would stop following the game language.
const { seedTexts } = await import('../renderer/src/web/background/default-names.ts');
for (const id of ['seed-ms', 'seed-res', 'seed-life', 'seed-lvl'])
  for (const lang of ['pt', 'en']) for (const t of seedTexts(id, lang)) assert.equal(refreshSavedText(t), t, `busca pronta ${id} (${lang})`);
for (const p of current) assert.equal(refreshSavedText(`"${p}"`), `"${p}"`, `"${p}" é o atual e não pode mudar`);

// Movement speed: only the item's own line, not the one of the monsters on a waystone.
const speed = (lang) => new RegExp(buildVendorRegex({ classes: new Set(), options: new Set(), modMode: 'any', moveSpeed: 10, minItemLevel: 0, maxReqLevel: 0, lang }).terms[0], 'i');
assert.ok(speed('en').test('10% increased Movement Speed') && !speed('en').test('Monsters have 14% increased Attack, Cast and Movement Speed'), 'velocidade de movimento em inglês');
assert.ok(speed('pt').test('Velocidade de movimento aumentada em 10%') && !speed('pt').test('Monstros têm a velocidade de ataque, de conjuração e de movimento aumentada em 14%'), 'velocidade de movimento em português');
assert.equal(recoverVendorSel('"s: boo" "(3\\d|[4-9]\\d)% i.*mov"')?.moveSpeed, 30, 'busca antiga de velocidade');
assert.equal(recoverVendorSel('"m: bo" "movimento aumentada em (3\\d|[4-9]\\d)%"')?.moveSpeed, 30, 'busca antiga de velocidade em português');

// Classes that roll these lines keep the option on screen.
for (const [key, cls] of [['defmods:mana', 'wands'], ['defmods:mana', 'staves'], ['skills:melee', 'gloves'], ['skills:minion', 'helmets'], ['speed:crit', 'helmets'], ['skills:proj', 'quivers'], ['skills:trap', 'traps'], ['skills:trap', 'amulets'], ['skills:anyskill', 'gloves'], ['defmods:spirit', 'spears']])
  assert.ok(optionAllowed(new Set([cls]), ...key.split(':')), `${key} aparece em ${cls}`);

// Old saved searches: still open in "Personalizar" and get the new patterns (F6 pastes the saved text).
assert.deepEqual(recoverVendorSel('"s: da" "l hit c"')?.options, ['speed:crit'], 'busca antiga de crítico');
assert.deepEqual(recoverVendorSel('"m: ad" "de: r"')?.options, ['rarity:rare'], 'busca antiga de raridade em português');
for (const old of ['de: m', 'ridade: m']) assert.deepEqual(recoverVendorSel(`"m: ad" "ridade: r|${old}"`)?.options, ['rarity:rare', 'rarity:magic'], `busca antiga de raridade mágica em português (${old})`);
assert.deepEqual(recoverVendorSel('"m: arc" "golpe cr.tico( |$)"')?.options, ['speed:crit'], 'busca antiga de crítico em português');
assert.deepEqual(recoverVendorSel('"m: arc" "^armad"')?.options, ['defence:ar'], 'busca antiga de armadura em português');
assert.deepEqual(recoverVendorSel('"m: va" "dano m.gico"')?.options, ['damage:spelldmg'], 'busca antiga de dano de feitiço em português');
assert.deepEqual(recoverVendorSel('"s: ri" "re res|ld res"')?.options, ['res:fire', 'res:cold'], 'busca antiga de resistências');
assert.deepEqual(recoverVendorSel('"m: an" "ia a dano de fogo|ia a dano de frio|ia a dano el.trico"')?.options, ['res:fire', 'res:cold', 'res:light'], 'busca antiga de resistências em português');
assert.deepEqual(recoverVendorSel('"s: gl" "^eva|^ene"')?.options, ['defence:ev', 'defence:es'], 'busca antiga de escudo de energia');
assert.deepEqual(recoverVendorSel('"s: am" "o (all a|dex)|o (all a|int)"')?.options, ['attr:dex', 'attr:int'], 'busca antiga de atributos');
assert.deepEqual(
  recoverVendorSel('"m: am" "\\+\\d+ (. for.a|a todos os atributos)$|\\+\\d+ (. destreza|a todos os atributos)$|\\+\\d+ (. intelig.ncia|a todos os atributos)$"')?.options,
  ['attr:str', 'attr:dex', 'attr:int'],
  'busca antiga de atributos em português',
);
const oldSkill = '\\+\\d+ ao n.vel de todas as habilidades';
assert.equal(
  refreshSavedText(`"m: va" "${oldSkill}|${oldSkill} de magia$|${oldSkill} de magias f.sicas$"`),
  buildVendorRegex({ classes: new Set(['wands']), options: new Set(['skills:anyskill', 'skills:spell', 'skills:phys']), modMode: 'any', moveSpeed: 0, minItemLevel: 0, maxReqLevel: 0, lang: 'pt' }).text,
  'busca antiga de nível de habilidades em português fica curta',
);
for (const [tail, id] of [['', 'anyskill'], [' de magia$', 'spell'], [' de magia de fogo$', 'fire'], [' de magia de frio$', 'cold'], [' de magia el.trica$', 'light'], [' de magia de caos$', 'chaos'], [' de magias f.sicas$', 'phys'], [' corpo a corpo$', 'melee'], [' de proj.til$', 'proj'], [' de lacaio$', 'minion'], [' de armadilha$', 'trap']])
  assert.deepEqual(recoverVendorSel(`"m: va" "${oldSkill}${tail}"`)?.options, [`skills:${id}`], `busca antiga de skills:${id} em português`);
assert.equal(refreshSavedText('"m: arc" "golpe cr.tico( |$)" "^eva"'), `"m: arc" "${optPattern(opt('speed', 'crit'), 'pt')}" "^eva"`, 'busca antiga em português ganha o crítico novo; "^eva" do inglês fica');
assert.ok(hits(optPattern(VENDOR_CLASSES.flatMap((g) => g.options).find((x) => x.id === 'bows'), 'pt'), 'Classe do Item: Arcos'), 'classe Arcos');
assert.equal(refreshSavedText('"s: cr|s: bow" "l hit c"'), '"s: crossbows|s: bows" "^[+\\d].*critical hit c"', 'busca escrita à mão troca só os trechos antigos');
const tower = { classes: ['tower'], options: ['rarity:rare'], modMode: 'any', moveSpeed: 0, minItemLevel: 0, maxReqLevel: 0 };
assert.equal(refreshSavedText('"m: esc" "de: r"', tower), buildVendorRegex({ ...tower, classes: new Set(['tower']), options: new Set(['rarity:rare']), lang: 'pt' }).text, 'escudo torre em português refeito pelas escolhas');
const saved = [
  { id: 'a', name: 'Besta', category: '', variants: ['"s: cr" "adds.*phy"'] },
  { id: 'b', name: 'ok', category: '', variants: ['"s: boo" "movement speed"'] },
  { id: 'c', name: 'base', category: '', kind: 'base', variants: ['"m: esc" "vida m"'] },
];
const fixed = refreshSavedSearches(saved);
assert.deepEqual(fixed?.map((s) => s.variants[0]), ['"s: crossbows" "adds.*phy"', '"s: boo" "movement speed"', '"m: (esc|tarj)" "vida m"'], 'buscas salvas antigas corrigidas');
assert.equal(fixed?.[1], saved[1], 'busca sem trecho antigo fica igual');
assert.equal(refreshSavedSearches([saved[1]]), null, 'nada a corrigir');

const ptDicts = buildDicts(JSON.parse(readFileSync(new URL('../renderer/public/data/names-pt.json', import.meta.url), 'utf8')), new Map());
for (const [cls, category, runes, ptClass] of [['Tower Shields', 'armour.towershield', 'TowerShield', 'Escudos Torreões'], ['Crest Shields', 'armour.crestshield', 'CrestShield', 'Escudos-brasão'], ['Targes', 'armour.targe', 'Targe', 'Tarjas']]) {
  assert.equal(CLASS_TO_CATEGORY[canonicalClass(cls)], category, `${cls}: categoria do trade`);
  assert.equal(translateItemText(`Classe do Item: ${ptClass}\nRaridade: Raro`, ptDicts).split('\n')[0], `Item Class: ${cls}`, `${ptClass}: jogo em português`);
  assert.deepEqual(augCategoryOf(cls), ['Shield', runes], `${cls}: runas de todo escudo e as da própria classe`);
  assert.equal(baseRuneSockets(cls), 1, `${cls}: soquetes normais`);
}
const shield = (itemClass, labels) => ({ itemClass, base: '', name: '', properties: labels.map((label) => ({ label })) });
assert.equal(modifiersPage(shield('Targes', ['Armour', 'Evasion Rating'])), 'Targes_str_dex');
assert.equal(modifiersPage(shield('Crest Shields', ['Armour', 'Energy Shield'])), 'Crest_Shields_str_int');
assert.equal(modifiersPage(shield('Tower Shields', ['Armour'])), 'Tower_Shields_str');
assert.equal(modifiersPage(shield('Shields', ['Armour'])), 'Shields_str');

// Every class shows a real item picture that ships with the app (Claws has no base in the game data yet).
const { CLASS_ITEM } = await import('../renderer/src/web/stash-search/regex.ts');
const publicDir = new URL('../renderer/public/', import.meta.url);
const iconNames = (file) => JSON.parse(readFileSync(new URL(`data/${file}`, publicDir), 'utf8')).names;
const art = { ...iconNames('equipment-icons.json'), ...iconNames('base-icons.json') };
for (const { id } of options.filter((o) => o.id !== 'claws')) {
  const file = art[CLASS_ITEM[id]?.toLowerCase()];
  assert.ok(file && existsSync(new URL(file, publicDir)), `${id}: imagem de "${CLASS_ITEM[id]}"`);
}

console.log('ok (classes do Vendedor e escudos da 1.0)');
