// What the Discord profile shows. Pure: tested by `npm run test:discord`.
import type { DiscordPresence } from '../../../../ipc/types';

export interface HeroClassNames {
  en: string;
  pt: string;
  ascendancies: readonly { en: string; pt: string }[];
}

export interface HeroMatch {
  // Base class in English: the image name comes from it.
  base: string;
  // Both in English; '' while not ascended.
  ascendancy: string;
}

// The level-up line has the class or the ascendancy, in the game's language (English and Portuguese are known).
export function findHero(heroes: readonly HeroClassNames[], written: string): HeroMatch | null {
  const is = (n: { en: string; pt: string }) => n.en === written || n.pt === written;
  for (const c of heroes) {
    if (is(c)) return { base: c.en, ascendancy: '' };
    const a = c.ascendancies.find(is);
    if (a) return { base: c.en, ascendancy: a.en };
  }
  return null;
}

export interface PresenceInput {
  atLogin: boolean;
  character: string;
  level: number | null;
  away: boolean;
  // Already in the player's language: the ascendancy (or class) alone, and with its base class ("Blood Mage (Witch)").
  className: string;
  classLabel: string;
  // English ascendancy (or class, while not ascended), for the image; '' = not recognized.
  classArt: string;
  area: { kind: 'map' | 'hideout' | 'town' | 'other'; name: string; level: number | null; act: number | null } | null;
}

type Translate = (key: string, params?: Record<string, string | number>) => string;

const LOGO = 'app_logo';
// The game's icon in the corner of the large image.
const GAME = { smallImage: 'poe2_logo', smallText: 'Path of Exile 2' };

// The same name as the art in renderer/public/builds ("Blood Mage" -> blood-mage): upload those files under it.
export function classImage(name: string): string {
  return name ? name.trim().toLowerCase().replace(/['’]/g, '').replace(/\s+/g, '-') : LOGO;
}

// "Clearfell · Ato 1", "Augury · Mapa nv. 79".
function areaLine(area: PresenceInput['area'], t: Translate): string {
  if (!area) return '';
  // A hideout's own name already says what it is.
  if (area.kind === 'hideout') return area.name || t('discord.hideout');
  const name = area.name || t('discord.exploring');
  if (area.act) return `${name} · ${t('discord.act', { act: area.act })}`;
  if (area.kind === 'town' || !area.level) return name;
  return `${name} · ${t(area.kind === 'map' ? 'discord.mapLevel' : 'discord.areaLevel', { level: area.level })}`;
}

export function buildPresence(input: PresenceInput, t: Translate): DiscordPresence | null {
  // The character shown is still the one left behind: nothing of it is published on this screen.
  if (input.atLogin) return { state: t('discord.login'), largeImage: LOGO, largeText: 'Guia do Exilado', ...GAME };
  const area = areaLine(input.area, t);
  if (!area) return null;
  // "Nv. 97 Acolyte of Chayula · Name": Discord cuts long lines at the end, so the name goes last.
  const build = [input.level ? t('discord.level', { level: input.level }) : '', input.className].filter(Boolean).join(' ');
  const image = classImage(input.classArt);
  return {
    details: [build, input.character].filter(Boolean).join(' · ') || undefined,
    state: input.away ? `${area} · ${t('discord.away')}` : area,
    largeImage: image,
    largeText: input.classLabel || 'Guia do Exilado',
    ...GAME,
  };
}
