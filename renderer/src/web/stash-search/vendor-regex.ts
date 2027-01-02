// Game syntax: terms in quotes; "a|b" = OR; space = AND; accepts regex. Each option has an English and a Portuguese client pattern.
import { SEARCH_LIMIT } from './regex';

export interface VendorOption {
  id: string;
  en: string;
  pt: string;
  pattern: string;
  // If missing, the English one is used.
  ptPattern?: string;
}

export type RegexLang = 'en' | 'pt';

export interface VendorGroup {
  id: string;
  pt: string;
  en: string;
  options: VendorOption[];
}

const o = (id: string, en: string, pt: string, pattern: string, ptPattern?: string): VendorOption => ({ id, en, pt, pattern, ptPattern });

// Old patterns and what replaced them, so saved searches can still be read back (and fixed).
export const LEGACY_CLASS_PATTERNS: Record<string, string> = {
  's: cr': 's: crossbows',
  's: ta': 's: talismans',
  // Hit "Item Class: Waystones".
  's: wa': 's: wands',
  // Hit "Critical Hit Chance: 5.00%", which every weapon shows.
  'l hit c': '^[+\\d].*critical hit c',
  'chance de golpe cr.tico': '(^|% . )chance de golpe cr.tico( .*aum| de m|$)',
  // Hit "Mutila ao causar golpe crítico" (Portuguese client, 21/12/2026).
  'golpe cr.tico( |$)': '(^|% . )chance de golpe cr.tico( .*aum| de m|$)',
  // Portuguese mods start with the word: hit "Armadura e evasão aumentadas" and the rune "Armadura, evasão e escudo de energia".
  '^armad': '^armadura:',
  // Hit "Concede Habilidade: Malícia".
  'de: r': 'ridade: r',
  'de: m': 'ridade: m.g',
  'de: n': 'ridade: n',
  // Hit "Raridade: Moeda".
  'ridade: m': 'ridade: m.g',
  // Missed Targes ("Tarjas"); the three 1.0 shield classes now have patterns of their own.
  'm: esc': 'm: (esc|tarj)',
  // Hit "Critical Spell Damage Bonus" and "taken from Mana before Life".
  'ell da': '(d|e) spell da',
  'm mana': '^[^ ]+ (to|increased) max.*mana$',
  // Missed one of the two elements of a Two-Stone Ring ("+14% to Fire and Cold Resistances").
  're res': '^\\+\\d+% to fire.*res',
  'ld res': '^\\+\\d+% to (fire and )?cold',
  'ng res': '^\\+\\d+% to (.* and )?light',
  'ia a dano de fogo': '^\\+.*ia a dano.*fogo( e|$)',
  'ia a dano de frio': '^\\+.*ia a dano.*frio( e|$)',
  'ia a dano el.trico': '^\\+.*ia a dano.*el.trico( e|$)',
  // Ready search "Elemental resistances": missed "+9% to Fire and Chaos Resistances".
  '(fire|cold|lightning) res': '% to (fire|cold|lightning).*res',
  // The same search as it comes in "Minhas buscas".
  'to (fire|cold|lightning) res': '% to (fire|cold|lightning).*res',
  'ia a dano (de fogo|de frio|el.trico)': 'ia a dano.*(fogo|frio|el.trico)',
  // Hit "Bônus de dano mágico crítico" and "Dano mágico ignora".
  'dano m.gico': 'dano m.gico( a|$)',
  // Hit "+1% to Maximum Fire Resistance" and "Damage Penetrates 9% Fire Resistance".
  're (and .*)?res': '^\\+\\d+% to fire.*res',
  'ld (and .*)?res': '^\\+\\d+% to (fire and )?cold',
  'ng (and .*)?res': '^\\+\\d+% to (.* and )?light',
  'os res': '^\\+\\d+% to (.* and )?chaos',
  'ia a dano.*fogo': '^\\+.*ia a dano.*fogo( e|$)',
  'ia a dano.*frio': '^\\+.*ia a dano.*frio( e|$)',
  'ia a dano.*el.trico': '^\\+.*ia a dano.*el.trico( e|$)',
  'ia a dano de caos': '^\\+.*ia a dano de caos( e|$)',
  '(fire|cold|lightning) (and chaos )?res': '% to (fire|cold|lightning).*res',
  // Hit "Gain 5% of Damage as Extra Damage of all Elements".
  'l ele': '^\\+.*ll elemental r',
  // Hit "Regenerate 0.45% of maximum Life per second" and "Shades have 24% increased maximum Life".
  'm life': '^[^ ]+ (to|increased) max.*life$',
  'vida m.xima': '^(\\+\\d+ de )?vida m.xima( aum|$)',
  // Hit "Monsters gain 16% of maximum Life as Extra maximum Energy Shield" of waystones.
  'm ene': '^[^ ]+ (to|increased) max.*shield$',
  'escudo de energia m.xim': '^(\\+\\d+ de )?escudo de energia m.xim',
  // Hit "Item Rarity: +16%" of waystones and missed "Quality (Mana Modifiers): +20%".
  'y: \\+': '^quality.*\\+',
  'de: \\+': '^qualidade.*\\+',
  // Hit "Enemies in your Presence..." and "Armour: ..." of runes.
  '^ene': '^energy shield:',
  // Hit the tablets ("... found in Map", "Adds a Mirror of Delirium").
  'd rari': 'd rari.*d$',
  'raridade de itens': 'raridade de itens encontrados a',
  'adds.*(fi|co|li)': 'adds \\d.*(fi|co|li)',
  // Hit the ones of companions and allies.
  'ck sp': '^\\d+% i.*ck sp',
  'st sp': '^\\d+% i.*st sp',
  '(d|o) critical hit c': '^[+\\d].*critical hit c',
  'velocidade de ataque': '^velocidade de ataque (a|com )',
  'velocidade.*conjura': '^velocidade de conjura',
  'nce de golpe cr.tico( |$)': '(^|% . )chance de golpe cr.tico( .*aum| de m|$)',
  // Hit "Minions have +12% to all Elemental Resistances".
  'todas as resist.*elementais$': '^\\+.*todas as resist.*elementais$',
  // Hit "10% increased Spell Damage per 100 maximum Mana".
  'm mana$': '^[^ ]+ (to|increased) max.*mana$',
  'mana m.xim': '^(\\+\\d+ de )?mana m.ximo( aum|$)',
  // Hit "1 to 5 Added Physical Damage per 1% Block Chance".
  'd phy': 'ased phy',
  // Hit "+1 to Limit for Elemental Skills" and "+10% to Quality of all Skills".
  '^\\+.*ills$': '^\\+.*level of.*ills$',
  // Hit "Convert 50% of Requirements to Strength".
  'o (all a|str)': '^\\+\\d+ to (all a|str)',
  // Missed "+10 to Dexterity and Intelligence".
  'o (all a|dex)': '^\\+\\d+ to (all a|.*dex)',
  'o (all a|int)': '^\\+\\d+ to (all a|.*int)',
  '\\+\\d+ (. for.a|a todos os atributos)$': '\\+\\d+ (. for.a.*|a todos os atributos)$',
  '\\+\\d+ (. destreza|a todos os atributos)$': '\\+\\d+ (. .*destreza.*|a todos os atributos)$',
  '\\+\\d+ (. intelig.ncia|a todos os atributos)$': '\\+\\d+ (. .*intelig.ncia|a todos os atributos)$',
  // Lit the gems that ask for the weapon ("Requires: Dagger").
  's: sh': 's: shields',
  's: bu': 's: bucklers',
  's: fo': 's: foci',
  's: wan': 's: wands',
  's: sc': 's: sceptres',
  's: one hand sw': 's: one.*swords',
  's: one hand ax': 's: one.*axes',
  's: one hand m': 's: one.*maces',
  's: spe': 's: spears',
  's: cl': 's: claws',
  's: da': 's: daggers',
  's: fl': 's: flails',
  's: bow': 's: bows',
  's: cro': 's: crossbows',
  's: qua': 's: quarterstav',
  's: two hand sw': 's: two.*swords',
  's: two hand ax': 's: two.*axes',
  's: two hand m': 's: two.*maces',
  's: tal': 's: talismans',
  's: tra': 's: traps',
  's: (sh|tow|cre|targ)': 's: (shields|tow|cre|targ)',
  // Lit "-26% to Fire Resistance".
  '% to fire.*res': '^\\+\\d+% to fire.*res',
  '% to (fire and )?cold': '^\\+\\d+% to (fire and )?cold',
  '% to (.* and )?light': '^\\+\\d+% to (.* and )?light',
  // Five or more of them together passed the 250 characters.
  '\\+\\d+ ao n.vel de todas as habilidades': '^\\+\\d+ .*as as hab',
  '\\+\\d+ ao n.vel de todas as habilidades de magia$': '^\\+.*de magia$',
  '\\+\\d+ ao n.vel de todas as habilidades de magia de fogo$': '^\\+\\d+ .*gia de fogo$',
  '\\+\\d+ ao n.vel de todas as habilidades de magia de frio$': '^\\+.*gia de frio$',
  '\\+\\d+ ao n.vel de todas as habilidades de magia el.trica$': '^\\+.*gia el.trica$',
  '\\+\\d+ ao n.vel de todas as habilidades de magia de caos$': '^\\+.*gia de caos$',
  '\\+\\d+ ao n.vel de todas as habilidades de magias f.sicas$': '^\\+.*gias f.sicas$',
  '\\+\\d+ ao n.vel de todas as habilidades corpo a corpo$': '^\\+.*des corpo a corpo$',
  '\\+\\d+ ao n.vel de todas as habilidades de proj.til$': '^\\+.*de proj.til$',
  '\\+\\d+ ao n.vel de todas as habilidades de lacaio$': '^\\+.*de lacaio$',
  '\\+\\d+ ao n.vel de todas as habilidades de armadilha$': '^\\+.*armadilha$',
};

// The same for the ones with a number: hit "Monsters have 14% increased Attack, Cast and Movement Speed" of waystones.
export const LEGACY_NUMBER_PATTERNS: [RegExp, string][] = [
  [/% i\.\*mov(?=["|])/g, '% increased mov'],
  [/(?<=["|])movimento aumentada em (?=[^"]*%)/g, '^velocidade de movimento aumentada em '],
];

// Bases de itens keeps one shield file (regex/shields.json, split by attribute), so its class matches every shield class.
export const ANY_SHIELD: VendorOption = { id: 'shields', en: 'Shields', pt: 'Escudos', pattern: 's: (shields|tow|cre|targ)', ptPattern: 'm: (esc|tarj)' };
export const SPLIT_SHIELD_IDS = ['tower', 'crest', 'targes'];

export const optPattern = (x: VendorOption, lang: RegexLang): string => (lang === 'pt' ? (x.ptPattern ?? x.pattern) : x.pattern);

export const MOVE_SPEED_NAME = { en: 'Movement Speed', pt: 'Velocidade de movimento' };

// The pattern "s: xx" matches "Item Class: Xx..."; weapons go up to the plural, which gems do not write.
export const VENDOR_CLASSES: VendorGroup[] = [
  {
    id: 'armour',
    en: 'Armour',
    pt: 'Armaduras',
    options: [
      o('helmets', 'Helmets', 'Elmos', 's: he', 'm: el'),
      o('body', 'Body Armours', 'Peitorais', 's: bod', 'm: pei'),
      o('gloves', 'Gloves', 'Luvas', 's: gl', 'm: lu'),
      o('boots', 'Boots', 'Botas', 's: boo', 'm: bo'),
    ],
  },
  {
    id: 'offhand',
    en: 'Off-hand',
    pt: 'Mão secundária',
    options: [
      // 1.0 split Shields into three classes: "Escudos Torreões", "Escudos-brasão" and "Tarjas" in Portuguese.
      o('tower', 'Tower Shields', 'Escudos Torreões', 's: tow', 'm: escudos t'),
      o('crest', 'Crest Shields', 'Escudos-brasão', 's: cre', 'm: escudos-'),
      o('targes', 'Targes', 'Tarjas', 's: targ', 'm: tarj'),
      o('shields', 'Shields (before 1.0)', 'Escudos (antes da 1.0)', 's: shields', 'm: (esc|tarj)'),
      o('bucklers', 'Bucklers', 'Broquéis', 's: bucklers', 'm: br'),
      o('foci', 'Foci', 'Focos', 's: foci', 'm: fo'),
      o('quivers', 'Quivers', 'Aljavas', 's: qui', 'm: al'),
    ],
  },
  {
    id: 'weapon1h',
    en: 'One-handed weapons',
    pt: 'Armas de uma mão',
    options: [
      o('wands', 'Wands', 'Varinhas', 's: wands', 'm: va'),
      o('sceptres', 'Sceptres', 'Cetros', 's: sceptres', 'm: ce'),
      o('swords1', 'One Hand Swords', 'Espadas de Uma Mão', 's: one.*swords', 'm: espadas de u'),
      o('axes1', 'One Hand Axes', 'Machados de Uma Mão', 's: one.*axes', 'm: machados de u'),
      o('maces1', 'One Hand Maces', 'Maças de Uma Mão', 's: one.*maces', 'm: ma.as de u'),
      o('spears', 'Spears', 'Lanças', 's: spears', 'm: la'),
      o('claws', 'Claws', 'Garras', 's: claws', 'm: ga'),
      o('daggers', 'Daggers', 'Adagas', 's: daggers', 'm: ad'),
      o('flails', 'Flails', 'Manguais', 's: flails', 'm: man'),
    ],
  },
  {
    id: 'weapon2h',
    en: 'Two-handed weapons',
    pt: 'Armas de duas mãos',
    options: [
      o('bows', 'Bows', 'Arcos', 's: bows', 'm: arc'),
      o('crossbows', 'Crossbows', 'Bestas', 's: crossbows', 'm: be'),
      o('staves', 'Staves', 'Cajados', 's: stav', 'm: ca'),
      o('qstaves', 'Quarterstaves', 'Bastões', 's: quarterstav', 'm: ba'),
      o('swords2', 'Two Hand Swords', 'Espadas de Duas Mãos', 's: two.*swords', 'm: espadas de d'),
      o('axes2', 'Two Hand Axes', 'Machados de Duas Mãos', 's: two.*axes', 'm: machados de d'),
      o('maces2', 'Two Hand Maces', 'Maças de Duas Mãos', 's: two.*maces', 'm: ma.as de d'),
      o('talismans', 'Talismans', 'Talismãs', 's: talismans', 'm: tal'),
      o('traps', 'Traps', 'Armadilhas', 's: traps', 'm: arm'),
    ],
  },
  {
    id: 'jewellery',
    en: 'Jewellery',
    pt: 'Acessórios',
    options: [o('amulets', 'Amulets', 'Amuletos', 's: am', 'm: am'), o('rings', 'Rings', 'Anéis', 's: ri', 'm: an'), o('belts', 'Belts', 'Cintos', 's: be', 'm: ci')],
  },
];

// Each group becomes a term (OR inside, AND between groups).
export const VENDOR_GROUPS: VendorGroup[] = [
  {
    id: 'rarity',
    en: 'Rarity',
    pt: 'Raridade',
    options: [
      o('rare', 'Rare', 'Raro', 'y: r', 'ridade: r'),
      o('magic', 'Magic', 'Mágico', 'y: m', 'ridade: m.g'),
      o('normal', 'Normal', 'Normal', 'y: n', 'ridade: n'),
    ],
  },
  {
    id: 'defence',
    en: 'Base defence',
    pt: 'Defesa da base',
    options: [
      o('ar', 'Armour', 'Armadura', '^armo', '^armadura:'),
      o('ev', 'Evasion Rating', 'Evasão', '^eva', '^evas.o:'),
      o('es', 'Energy Shield', 'Escudo de Energia', '^energy shield:', '^escudo de energia:'),
    ],
  },
  {
    id: 'props',
    en: 'Additional features',
    pt: 'Características adicionais',
    options: [
      o('sockets', 'Sockets', 'Encaixes', 'ts: s', 'es: s'),
      o('quality', 'Quality', 'Qualidade', '^quality.*\\+', '^qualidade.*\\+'),
    ],
  },
  {
    id: 'res',
    en: 'Resistances',
    pt: 'Resistências',
    options: [
      o('fire', 'Fire Resistance', 'Resistência a dano de fogo', '^\\+\\d+% to fire.*res', '^\\+.*ia a dano.*fogo( e|$)'),
      o('cold', 'Cold Resistance', 'Resistência a dano de frio', '^\\+\\d+% to (fire and )?cold', '^\\+.*ia a dano.*frio( e|$)'),
      o('light', 'Lightning Resistance', 'Resistência a dano elétrico', '^\\+\\d+% to (.* and )?light', '^\\+.*ia a dano.*el.trico( e|$)'),
      o('chaos', 'Chaos Resistance', 'Resistência a dano de caos', '^\\+\\d+% to (.* and )?chaos', '^\\+.*ia a dano de caos( e|$)'),
      o('allres', 'All Elemental Resistances', 'Todas as resistências elementais', '^\\+.*ll elemental r', '^\\+.*todas as resist.*elementais$'),
    ],
  },
  {
    id: 'defmods',
    en: 'Life, Mana & Spirit',
    pt: 'Vida, Mana e Espírito',
    options: [
      o('life', 'Maximum Life', 'Vida máxima', '^[^ ]+ (to|increased) max.*life$', '^(\\+\\d+ de )?vida m.xima( aum|$)'),
      o('mana', 'Maximum Mana', 'Mana máximo', '^[^ ]+ (to|increased) max.*mana$', '^(\\+\\d+ de )?mana m.ximo( aum|$)'),
      o('esmod', 'Maximum Energy Shield', 'Escudo de energia máximo', '^[^ ]+ (to|increased) max.*shield$', '^(\\+\\d+ de )?escudo de energia m.xim'),
      o('spirit', '+# to Spirit', '+# de Espírito', 'o spi', '\\+\\d+ de esp.rito$'),
    ],
  },
  {
    id: 'other',
    en: 'Other',
    pt: 'Outros',
    options: [o('rarity', 'Increased Rarity of Items', 'Raridade de itens', 'd rari.*d$', 'raridade de itens encontrados a')],
  },
  {
    id: 'damage',
    en: 'Damage',
    pt: 'Dano',
    options: [
      o('flatphys', 'Adds Physical Damage', 'Dano físico adicional', 'adds.*phy', 'adiciona.*f.sico'),
      o('flatele', 'Adds Elemental Damage', 'Dano elemental adicional', 'adds \\d.*(fi|co|li)', 'adiciona.*(fogo|frio|el.tric)'),
      o('flatfire', 'Adds Fire Damage', 'Dano de fogo adicional', 'adds.*fire', 'adiciona.*fogo'),
      o('flatcold', 'Adds Cold Damage', 'Dano de frio adicional', 'adds.*cold', 'adiciona.*frio'),
      o('flatlight', 'Adds Lightning Damage', 'Dano elétrico adicional', 'adds.*lig', 'adiciona.*el.tric'),
      o('incphys', 'Increased Physical Damage', 'Dano físico aumentado', 'ased phy', 'dano f.sico aumentado'),
      o('spelldmg', 'Spell Damage', 'Dano mágico', '(d|e) spell da', 'dano m.gico( a|$)'),
    ],
  },
  {
    id: 'speed',
    en: 'Speed & critical',
    pt: 'Velocidade e crítico',
    options: [
      o('aspd', 'Attack Speed', 'Velocidade de ataque', '^\\d+% i.*ck sp', '^velocidade de ataque (a|com )'),
      o('cspd', 'Cast Speed', 'Velocidade de conjuração', '^\\d+% i.*st sp', '^velocidade de conjura'),
      // Only the modifier lines: every weapon shows "Critical Hit Chance: 5.00%".
      o('crit', 'Critical Hit Chance', 'Chance de golpe crítico', '^[+\\d].*critical hit c', '(^|% . )chance de golpe cr.tico( .*aum| de m|$)'),
    ],
  },
  {
    id: 'skills',
    en: '+# to level of skills',
    pt: '+# nível de habilidades',
    options: [
      o('anyskill', 'Any skills', 'Qualquer habilidade', '^\\+.*level of.*ills$', '^\\+\\d+ .*as as hab'),
      o('spell', 'All spell skills', 'Todas as habilidades de magia', '^\\+.*all sp.*ls$', '^\\+.*de magia$'),
      o('fire', 'Fire spell skills', 'Habilidades de magia de fogo', '^\\+.*re sp.*ls$', '^\\+\\d+ .*gia de fogo$'),
      o('cold', 'Cold spell skills', 'Habilidades de magia de frio', '^\\+.*ld sp.*ls$', '^\\+.*gia de frio$'),
      o('light', 'Lightning spell skills', 'Habilidades de magia elétrica', '^\\+.*ng sp.*ls$', '^\\+.*gia el.trica$'),
      o('chaos', 'Chaos spell skills', 'Habilidades de magia de caos', '^\\+.*os sp.*ls$', '^\\+.*gia de caos$'),
      o('phys', 'Physical spell skills', 'Habilidades de magias físicas', '^\\+.*al sp.*ls$', '^\\+.*gias f.sicas$'),
      o('melee', 'Melee skills', 'Habilidades corpo a corpo', '^\\+.*ee sk.*ls$', '^\\+.*des corpo a corpo$'),
      o('proj', 'Projectile skills', 'Habilidades de projétil', '^\\+.*ile sk.*ls$', '^\\+.*de proj.til$'),
      o('minion', 'Minion skills', 'Habilidades de lacaio', '^\\+.*ion sk.*ls$', '^\\+.*de lacaio$'),
      o('trap', 'Trap skills', 'Habilidades de armadilha', '^\\+.*ap sk.*ls$', '^\\+.*armadilha$'),
    ],
  },
  {
    id: 'attr',
    en: 'Attributes',
    pt: 'Atributos',
    options: [
      o('str', 'Strength', 'Força', '^\\+\\d+ to (all a|str)', '\\+\\d+ (. for.a.*|a todos os atributos)$'),
      o('dex', 'Dexterity', 'Destreza', '^\\+\\d+ to (all a|.*dex)', '\\+\\d+ (. .*destreza.*|a todos os atributos)$'),
      o('int', 'Intelligence', 'Inteligência', '^\\+\\d+ to (all a|.*int)', '\\+\\d+ (. .*intelig.ncia|a todos os atributos)$'),
    ],
  },
];

const ARM = ['helmets', 'body', 'gloves', 'boots'];
const SH = ['shields', 'tower', 'crest', 'targes', 'bucklers'];
const JEW = ['amulets', 'rings', 'belts'];
const SPELLW = ['wands', 'sceptres', 'staves'];
const MELEEW = ['swords1', 'axes1', 'maces1', 'spears', 'claws', 'daggers', 'flails', 'qstaves', 'swords2', 'axes2', 'maces2', 'talismans'];
const RANGEDW = ['bows', 'crossbows', 'traps'];
const ATTACKW = [...MELEEW, ...RANGEDW];
const ALLW = [...ATTACKW, ...SPELLW];

// Classes each option (group:id) can exist on; unlisted = all. Hides mods a chosen class never has.
const ALLOWED: Record<string, string[]> = {
  'defence:ar': [...ARM, ...SH],
  'defence:ev': [...ARM, ...SH],
  'defence:es': [...ARM, ...SH, 'foci'],
  'props:sockets': [...ARM, ...SH, ...ALLW],
  'res:fire': [...ARM, ...SH, 'foci', 'quivers', ...JEW],
  'res:cold': [...ARM, ...SH, 'foci', 'quivers', ...JEW],
  'res:light': [...ARM, ...SH, 'foci', 'quivers', ...JEW],
  'res:chaos': [...ARM, ...SH, 'foci', 'quivers', ...JEW],
  'res:allres': [...ARM, ...SH, 'foci', 'quivers', 'amulets', 'rings'],
  'defmods:life': [...ARM, ...SH, 'foci', ...JEW],
  'defmods:mana': [...ARM, ...SH, 'foci', ...JEW, ...SPELLW],
  'defmods:esmod': [...ARM, ...SH, 'foci', 'amulets'],
  'defmods:spirit': ['body', 'amulets', 'sceptres', 'spears'],
  'other:rarity': [...ARM, ...JEW, 'swords1'],
  'damage:flatphys': [...ALLW, 'gloves', 'quivers', 'rings'],
  'damage:flatele': [...ALLW, 'gloves', 'quivers', 'rings', 'belts'],
  'damage:flatfire': [...ALLW, 'gloves', 'quivers', 'rings'],
  'damage:flatcold': [...ALLW, 'gloves', 'quivers', 'rings'],
  'damage:flatlight': [...ALLW, 'gloves', 'quivers', 'rings', 'belts'],
  'damage:incphys': [...ATTACKW],
  'damage:spelldmg': [...SPELLW, 'foci', 'amulets'],
  'speed:aspd': [...ATTACKW, 'gloves', 'quivers'],
  'speed:cspd': [...SPELLW, 'foci', ...JEW],
  'speed:crit': [...ALLW, 'quivers', 'amulets', 'foci', 'helmets', 'gloves'],
  'skills:anyskill': [...ALLW, 'foci', 'amulets', 'helmets', 'gloves', 'quivers'],
  'skills:spell': [...SPELLW, 'foci', 'amulets'],
  'skills:fire': [...SPELLW, 'amulets'],
  'skills:cold': [...SPELLW, 'amulets'],
  'skills:light': [...SPELLW, 'amulets'],
  'skills:chaos': [...SPELLW, 'amulets'],
  'skills:phys': [...SPELLW, 'amulets'],
  'skills:melee': [...MELEEW, 'amulets', 'gloves'],
  'skills:proj': [...RANGEDW, 'spears', 'amulets', 'quivers'],
  'skills:minion': ['sceptres', 'staves', 'amulets', 'helmets'],
  'skills:trap': ['traps', 'amulets'],
};

export function optionAllowed(classes: ReadonlySet<string>, group: string, id: string): boolean {
  const list = ALLOWED[group + ':' + id];
  if (!list || !classes.size) return true;
  return [...classes].some((c) => list.includes(c));
}

/** Regex for integers >= n (up to 99), e.g. 15 → "(1[5-9]|[2-9]\d)". */
export function atLeast(n: number): string {
  n = Math.max(0, Math.min(99, Math.floor(n)));
  if (n <= 0) return '\\d+';
  const t = Math.floor(n / 10);
  const u = n % 10;
  const parts: string[] = [];
  if (t === 0) parts.push(u === 9 ? '9' : `[${u}-9]`, '[1-9]\\d');
  else {
    parts.push(u === 0 ? `${t}\\d` : u === 9 ? `${t}9` : `${t}[${u}-9]`);
    if (t < 9) parts.push(t + 1 === 9 ? '9\\d' : `[${t + 1}-9]\\d`);
  }
  return parts.length === 1 ? parts[0] : `(${parts.join('|')})`;
}

/** Regex for integers <= n (1..99), e.g. 33 → "([1-9]|[12]\d|3[0-3])". */
export function atMost(n: number): string {
  n = Math.max(1, Math.min(99, Math.floor(n)));
  const t = Math.floor(n / 10);
  const u = n % 10;
  const parts: string[] = [t === 0 ? `[1-${u}]` : '[1-9]'];
  if (t >= 2) parts.push(t === 2 ? '1\\d' : `[1-${t - 1}]\\d`);
  if (t >= 1) parts.push(u === 0 ? `${t}0` : `${t}[0-${u}]`);
  return parts.length === 1 ? parts[0] : `(${parts.join('|')})`;
}

export interface VendorSelection {
  classes: Set<string>;
  options: Set<string>;
  modMode: 'any' | 'all';
  moveSpeed: number; // 0 = off
  minItemLevel: number; // 0 = off
  maxReqLevel: number; // 0 = off
  lang?: RegexLang;
}

export const HAS_LEVEL: Record<RegexLang, string> = { en: 'm level:|s: level', pt: 'l do item:|r: n.vel' };

// Items without a requirement have no such line, so the higher levels are hidden. Alone, the item level (or, on gems and runes, the requirement) keeps currency out.
export function maxReqTerms(n: number, lang: RegexLang, alone: boolean): string[] {
  const above = atLeast(Math.min(n, 98) + 1);
  const term = lang === 'pt' ? `!r: n.vel ${above}` : `!s: level ${above}`;
  return alone ? [HAS_LEVEL[lang], term] : [term];
}

const MOD_GROUPS = new Set(['res', 'defmods', 'damage', 'speed', 'skills', 'attr', 'other']);

export function buildVendorRegex(sel: VendorSelection): { terms: string[]; text: string; over: boolean } {
  const lang: RegexLang = sel.lang ?? 'en';
  const pt = lang === 'pt';
  const terms: string[] = [];
  const cls = VENDOR_CLASSES.flatMap((g) => g.options).filter((c) => sel.classes.has(c.id));
  if (cls.length) terms.push([...new Set(cls.map((c) => optPattern(c, lang)))].join('|'));

  const modPieces: string[] = [];
  for (const g of VENDOR_GROUPS) {
    const picked = g.options.filter((x) => sel.options.has(`${g.id}:${x.id}`)).map((x) => optPattern(x, lang));
    if (!picked.length) continue;
    if (MOD_GROUPS.has(g.id)) {
      if (sel.modMode === 'all') terms.push(...picked);
      else modPieces.push(...picked);
    } else terms.push(picked.join('|'));
  }
  if (sel.moveSpeed > 0) {
    const ms = pt ? `^velocidade de movimento aumentada em ${atLeast(sel.moveSpeed)}%` : `${atLeast(sel.moveSpeed)}% increased mov`;
    if (sel.modMode === 'all') terms.push(ms);
    else modPieces.push(ms);
  }
  if (modPieces.length) terms.push(modPieces.join('|'));
  if (sel.minItemLevel > 0) terms.push(pt ? `do item: ${atLeast(sel.minItemLevel)}` : `m level: ${atLeast(sel.minItemLevel)}`);
  if (sel.maxReqLevel > 0) terms.push(...maxReqTerms(sel.maxReqLevel, lang, !terms.length));

  const text = terms.map((t) => `"${t}"`).join(' ');
  return { terms, text, over: text.length > SEARCH_LIMIT };
}
