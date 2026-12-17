// Dynamic vendor presets: curated, level-aware search snippets built on the same generator as the library.
import { buildVendorRegex, type RegexLang } from './vendor-regex';
import { SEARCH_LIMIT } from './regex';
import type { LibrarySel } from './regex-library';

export type LevelBracketId = 'lv1_15' | 'lv16_32' | 'lv33_50' | 'lv51_65' | 'lv65_plus';

export interface LevelBracket {
  id: LevelBracketId;
  min: number;
  max: number | null;
}

// Non-overlapping: 1-15, 16-32, 33-50, 51-64, 65+ (level 65 belongs to the last bracket).
export const LEVEL_BRACKETS: readonly LevelBracket[] = [
  { id: 'lv1_15', min: 1, max: 15 },
  { id: 'lv16_32', min: 16, max: 32 },
  { id: 'lv33_50', min: 33, max: 50 },
  { id: 'lv51_65', min: 51, max: 64 },
  { id: 'lv65_plus', min: 65, max: null },
];

export function bracketForLevel(level: number | null | undefined): LevelBracket {
  if (level == null || !Number.isFinite(level) || level < 1) return LEVEL_BRACKETS[0];
  for (const b of LEVEL_BRACKETS) {
    if (level >= b.min && (b.max === null || level <= b.max)) return b;
  }
  return LEVEL_BRACKETS[0];
}

export function bracketLabel(bracket: LevelBracket, lang: 'pt-BR' | 'en'): string {
  const head = lang === 'pt-BR' ? 'Nv' : 'Lv';
  return bracket.max === null ? `${head} ${bracket.min}+` : `${head} ${bracket.min}–${bracket.max}`;
}

export interface DynamicVendorPreset {
  id: string;
  bracketId: LevelBracketId;
  icon: string;
  pt: { name: string; desc: string };
  en: { name: string; desc: string };
  sel: LibrarySel;
  text: string;
  over: boolean;
}

interface PresetSpec {
  id: string;
  icon: string;
  pt: { name: string; desc: string };
  en: { name: string; desc: string };
  sel: LibrarySel;
}

const spec = (
  id: string,
  icon: string,
  pt: { name: string; desc: string },
  en: { name: string; desc: string },
  sel: LibrarySel,
): PresetSpec => ({ id, icon, pt, en, sel });

const BRACKET_PRESETS: Record<LevelBracketId, PresetSpec[]> = {
  lv1_15: [
    spec('dyn-ms-boots', 'boot', { name: 'Botas 10%+ velocidade', desc: 'Botas com 10% ou mais de velocidade de movimento.' }, { name: 'Boots 10%+ speed', desc: 'Boots with 10% or more movement speed.' }, { classes: ['boots'], moveSpeed: 10 }),
    spec('dyn-sockets-quality', 'gem', { name: 'Soquetes e qualidade', desc: 'Equipamentos com soquetes e qualidade.' }, { name: 'Sockets & quality', desc: 'Gear with sockets and quality.' }, { mods: ['props:sockets', 'props:quality'] }),
    spec('dyn-early-damage', 'sword', { name: 'Dano de arma inicial', desc: 'Dano físico e elemental adicional e vel. de ataque.' }, { name: 'Early weapon damage', desc: 'Added physical and elemental damage and attack speed.' }, { mods: ['damage:flatphys', 'damage:flatele', 'speed:aspd'] }),
    spec('dyn-spell-spirit', 'wand', { name: 'Feitiços e Espírito', desc: 'Dano de feitiço, Espírito e +nível de habilidades.' }, { name: 'Spell & Spirit', desc: 'Spell damage, Spirit and +level of skills.' }, { mods: ['damage:spelldmg', 'defmods:spirit', 'skills:anyskill'] }),
    spec('dyn-life', 'heart', { name: 'Vida máxima', desc: 'Equipamentos com vida máxima.' }, { name: 'Maximum life', desc: 'Gear with maximum life.' }, { mods: ['defmods:life'] }),
  ],
  lv16_32: [
    spec('dyn-ms-boots', 'boot', { name: 'Botas 15%+ velocidade', desc: 'Botas com 15% ou mais de velocidade de movimento.' }, { name: 'Boots 15%+ speed', desc: 'Boots with 15% or more movement speed.' }, { classes: ['boots'], moveSpeed: 15 }),
    spec('dyn-res-life', 'shield', { name: 'Resistências e vida', desc: 'Resistências elementais e vida máxima.' }, { name: 'Elemental resistances & life', desc: 'Elemental resistances and maximum life.' }, { mods: ['res:fire', 'res:cold', 'res:light', 'res:allres', 'defmods:life'] }),
    spec('dyn-attack-weapons', 'sword', { name: 'Armas de ataque', desc: 'Dano físico e elemental adicional, dano físico aumentado e vel. de ataque.' }, { name: 'Attack weapons', desc: 'Added physical and elemental damage, increased physical damage and attack speed.' }, { mods: ['damage:flatphys', 'damage:flatele', 'damage:incphys', 'speed:aspd'] }),
    spec('dyn-spirit-skills', 'spark', { name: 'Espírito e +habilidades', desc: 'Espírito, +nível de habilidades e vel. de conjuração.' }, { name: 'Spirit & +skills', desc: 'Spirit, +level of skills and cast speed.' }, { mods: ['defmods:spirit', 'skills:anyskill', 'speed:cspd'] }),
    spec('dyn-sockets-quality', 'gem', { name: 'Soquetes e qualidade', desc: 'Equipamentos com soquetes e qualidade.' }, { name: 'Sockets & quality', desc: 'Gear with sockets and quality.' }, { mods: ['props:sockets', 'props:quality'] }),
  ],
  lv33_50: [
    spec('dyn-ms-boots', 'boot', { name: 'Botas 20%+ velocidade', desc: 'Botas com 20% ou mais de velocidade de movimento.' }, { name: 'Boots 20%+ speed', desc: 'Boots with 20% or more movement speed.' }, { classes: ['boots'], moveSpeed: 20 }),
    spec('dyn-res-life', 'shield', { name: 'Resistências e vida', desc: 'Resistências elementais e vida máxima.' }, { name: 'Resistances & life', desc: 'Elemental resistances and maximum life.' }, { mods: ['res:fire', 'res:cold', 'res:light', 'res:allres', 'defmods:life'] }),
    spec('dyn-spirit-spell', 'spark', { name: 'Espírito, feitiços e habilidades', desc: 'Espírito, dano de feitiço, +nível de habilidades e vel. de conjuração.' }, { name: 'Spirit, spell & skills', desc: 'Spirit, spell damage, +level of skills and cast speed.' }, { mods: ['defmods:spirit', 'skills:anyskill', 'damage:spelldmg', 'speed:cspd'] }),
    spec('dyn-attack-weapons', 'sword', { name: 'Armas de ataque', desc: 'Dano adicional, dano físico aumentado, vel. de ataque e +nível de habilidades.' }, { name: 'Attack weapons', desc: 'Added damage, increased physical damage, attack speed and +level of skills.' }, { mods: ['damage:flatphys', 'damage:flatele', 'damage:incphys', 'speed:aspd', 'skills:anyskill'] }),
  ],
  lv51_65: [
    spec('dyn-ms-boots', 'boot', { name: 'Botas 25%+ velocidade', desc: 'Botas com 25% ou mais de velocidade de movimento.' }, { name: 'Boots 25%+ speed', desc: 'Boots with 25% or more movement speed.' }, { classes: ['boots'], moveSpeed: 25 }),
    spec('dyn-res-all', 'shield', { name: 'Resistências elementais e a caos', desc: 'Resistências elementais, a caos e todas as resistências.' }, { name: 'Elemental & chaos resistances', desc: 'Fire, cold, lightning, chaos and all resistances.' }, { mods: ['res:fire', 'res:cold', 'res:light', 'res:chaos', 'res:allres'] }),
    spec('dyn-defences-spirit', 'heart', { name: 'Vida, escudo de energia e Espírito', desc: 'Vida máxima, escudo de energia máximo e Espírito.' }, { name: 'Life, ES & spirit', desc: 'Maximum life, maximum energy shield and Spirit.' }, { mods: ['defmods:life', 'defmods:esmod', 'defmods:spirit'] }),
    spec('dyn-skills-crit-speed', 'bolt', { name: '+habilidades, crítico e velocidade', desc: '+nível de habilidades, chance de acerto crítico, vel. de ataque e de conjuração.' }, { name: '+skills, crit & speed', desc: '+level of skills, critical hit chance, attack and cast speed.' }, { mods: ['skills:anyskill', 'speed:crit', 'speed:aspd', 'speed:cspd'] }),
  ],
  lv65_plus: [
    spec('dyn-ms-boots', 'boot', { name: 'Botas 30%+ velocidade', desc: 'Botas com 30% ou mais de velocidade de movimento.' }, { name: 'Boots 30%+ speed', desc: 'Boots with 30% or more movement speed.' }, { classes: ['boots'], moveSpeed: 30 }),
    spec('dyn-res-all', 'shield', { name: 'Todas as resistências', desc: 'Resistências elementais, a caos e todas as resistências.' }, { name: 'All resistances + chaos', desc: 'Fire, cold, lightning, chaos and all resistances.' }, { mods: ['res:fire', 'res:cold', 'res:light', 'res:chaos', 'res:allres'] }),
    spec('dyn-endgame-defences', 'heart', { name: 'Defesas de fim de jogo', desc: 'Vida máxima, escudo de energia máximo, Espírito e raridade de itens.' }, { name: 'Endgame defences & spirit', desc: 'Maximum life, maximum energy shield, Spirit and item rarity.' }, { mods: ['defmods:life', 'defmods:esmod', 'defmods:spirit', 'other:rarity'] }),
    spec('dyn-skills-crit-speed', 'bolt', { name: '+habilidades, crítico e velocidade', desc: '+nível de habilidades, chance de acerto crítico, vel. de ataque e de conjuração.' }, { name: '+skills, crit & speed', desc: '+level of skills, critical hit chance, attack and cast speed.' }, { mods: ['skills:anyskill', 'speed:crit', 'speed:aspd', 'speed:cspd'] }),
  ],
};

export function dynamicVendorPresets(level: number | null | undefined, lang: RegexLang = 'en'): DynamicVendorPreset[] {
  const bracket = bracketForLevel(level);
  return BRACKET_PRESETS[bracket.id].map((p) => {
    const { text, over } = buildVendorRegex({
      lang,
      classes: new Set(p.sel.classes ?? []),
      options: new Set(p.sel.mods ?? []),
      modMode: 'any',
      moveSpeed: p.sel.moveSpeed ?? 0,
      minItemLevel: 0,
      maxReqLevel: 0,
    });
    return { id: `dyn-${bracket.id}-${p.id}`, bracketId: bracket.id, icon: p.icon, pt: p.pt, en: p.en, sel: p.sel, text, over: over || text.length > SEARCH_LIMIT };
  });
}
