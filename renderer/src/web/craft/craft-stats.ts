// Defences and weapon numbers of the card: the base with the local modifiers, augments and quality (the formulas of Path of Building). Pure.
import { shownMod } from './craft-quality';
import { type RuneLine, augmentFactor, boosted, linesOf, runeLines } from './craft-runes';
import type { CraftItem } from './craft-types';

const N = String.raw`(\d+(?:\.\d+)?)`;
const PT: Record<string, string> = { Fire: 'Dano de Fogo', Cold: 'Dano de Frio', Lightning: 'Dano Elétrico', Chaos: 'Dano de Caos' };

// Values a Divine rolled, or the range the base has.
export function rolledImplicits(it: CraftItem, lines: readonly string[]): string[] {
  const vals = [...(it.implicitVals ?? [])];
  const roll = (l: string): string => (vals.length ? l.replace(/\([+-]?[\d.]+[—–-][+-]?[\d.]+\)/g, (r) => String(vals.shift() ?? r)) : l);
  return lines.map(roll);
}

const ownLines = (it: CraftItem): string[] =>
  [...rolledImplicits(it, it.base.implicit), ...(it.enchants ?? []).map((m) => shownMod(it, m, 'en')), ...it.mods.filter((m) => !m.unrevealed && !m.mark).map((m) => shownMod(it, m, 'en'))].flatMap((t) => t.split('\n'));

export const itemRuneLines = (it: CraftItem, lang: 'en' | 'pt'): RuneLine[] => runeLines(it.socketed, augmentFactor(ownLines(it)), lang);

function localLines(it: CraftItem): string[] {
  const own = ownLines(it);
  const factor = augmentFactor(own);
  return [...own, ...it.socketed.flatMap((s) => linesOf(s.en).map((l) => boosted(l, factor)))];
}

const round = (v: number, places = 0): number => Math.round(v * 10 ** places + 1e-6) / 10 ** places;

export function craftProps(it: CraftItem, lang: 'en' | 'pt'): string[] {
  const lines = localLines(it);
  const each = (pattern: string): RegExpExecArray[] => {
    const re = new RegExp(`^${pattern}$`, 'i');
    return lines.map((l) => re.exec(l)).filter((m) => m !== null);
  };
  const flat = (what: string): number => each(String.raw`\+?(-?\d+(?:\.\d+)?)%? to ${what}`).reduce((n, m) => n + Number(m[1]), 0);
  const inc = (what: string): number => each(`${N}% (increased|reduced) ${what}`).reduce((n, m) => n + Number(m[1]) * (m[2].toLowerCase() === 'reduced' ? -1 : 1), 0);
  const added = (type: string): [number, number] => each(`Adds ${N} to ${N} ${type} Damage`).reduce<[number, number]>((n, m) => [n[0] + Number(m[1]), n[1] + Number(m[2])], [0, 0]);
  const defence = (word: string): number => ['Armour', 'Evasion', 'Energy Shield', 'Armour and Evasion', 'Armour and Energy Shield', 'Evasion and Energy Shield', 'Armour, Evasion and Energy Shield']
    .filter((t) => t.includes(word))
    .reduce((n, t) => n + inc(t), 0) + (word === 'Evasion' ? inc('Evasion Rating') : 0);
  const quality = 1 + (it.quality && !it.quality.kind ? it.quality.value : 0) / 100;
  const speed = 1 + inc('Attack Speed') / 100;

  // The new value of a property of the base, or null to keep its text.
  const value = (label: string, text: string): string | null => {
    const nums = (text.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    const change = (next: number, suffix = ''): string | null => (next === nums[0] ? null : `${next}${suffix}`);
    const def = (word: string, add: number): string | null => change(round((nums[0] + add) * (1 + defence(word) / 100) * quality));
    switch (label) {
      case 'Armour': return def('Armour', flat('Armour'));
      case 'Evasion Rating': return def('Evasion', flat('Evasion Rating'));
      case 'Energy Shield': return def('Energy Shield', flat('maximum Energy Shield'));
      case 'Runic Ward': return change(round((nums[0] + flat('maximum Runic Ward')) * (1 + inc('Runic Ward') / 100) * quality));
      case 'Block chance': return change(Math.floor((nums[0] + flat('Block chance')) * (1 + inc('Block chance') / 100)), '%');
      case 'Spirit': return change(round((nums[0] + flat('Spirit')) * (1 + inc('Spirit') / 100)));
      case 'Critical Hit Chance': return change(round((nums[0] + flat('Critical Hit Chance')) * (1 + inc('Critical Hit Chance') / 100), 2), '%');
      case 'Attacks per Second': return change(round(nums[0] * speed, 2));
      case 'Reload Time': return change(round(nums[0] / speed, 2));
      default: {
        const type = /^(\w+) Damage$/.exec(label)?.[1];
        if (!type) return null;
        const add = added(type);
        const k = type === 'Physical' ? (1 + inc('Physical Damage') / 100) * quality : 1;
        const low = round((Math.abs(nums[0]) + add[0]) * k);
        const high = round((Math.abs(nums[1]) + add[1]) * k);
        return low === Math.abs(nums[0]) && high === Math.abs(nums[1]) ? null : `${low}-${high}`;
      }
    }
  };

  const shown = lang === 'pt' ? it.base.ptProps : it.base.props;
  const out = it.base.props.map((en, i) => {
    const at = en.indexOf(': ');
    const next = value(en.slice(0, at), en.slice(at + 2));
    return next === null ? shown[i] : `${shown[i].slice(0, shown[i].indexOf(': '))}: ${next}`;
  });
  // Damage types a weapon only gets from modifiers.
  if (it.base.props.some((p) => p.startsWith('Attacks per Second'))) {
    const extra = ['Physical', 'Fire', 'Cold', 'Lightning', 'Chaos'].flatMap((type) => {
      const [low, high] = added(type);
      if (!high || it.base.props.some((p) => p.startsWith(`${type} Damage`))) return [];
      return [`${lang === 'pt' ? PT[type] ?? 'Dano Físico' : `${type} Damage`}: ${low}-${high}`];
    });
    out.splice(it.base.props.findIndex((p) => p.startsWith('Physical')) + 1, 0, ...extra);
  }
  return out;
}
