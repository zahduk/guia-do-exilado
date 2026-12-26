import type { ApplyResult, CraftClassData, CraftItem, CraftRow, Material } from './craft-types';
import { clone, fail } from './craft-core';

// Catalysts: quality of one kind on rings, amulets and jewels, spent by the Omen of Catalysing Exaltation.

const DEFAULT_MAX = 20;

const CATALYSTS: { name: string; kind: string; tags: string[] }[] = [
  { name: 'Flesh', kind: 'life', tags: ['life'] },
  { name: 'Neural', kind: 'mana', tags: ['mana'] },
  { name: 'Carapace', kind: 'defences', tags: ['armour', 'evasion', 'energy_shield'] },
  { name: "Uul-Netol's", kind: 'physical', tags: ['physical'] },
  { name: "Xoph's", kind: 'fire', tags: ['fire'] },
  { name: "Tul's", kind: 'cold', tags: ['cold'] },
  { name: "Esh's", kind: 'lightning', tags: ['lightning'] },
  { name: "Chayula's", kind: 'chaos', tags: ['chaos'] },
  { name: 'Reaver', kind: 'attack', tags: ['attack'] },
  { name: 'Sibilant', kind: 'caster', tags: ['caster'] },
  { name: 'Skittering', kind: 'speed', tags: ['speed'] },
  { name: 'Adaptive', kind: 'attribute', tags: ['attribute'] },
  { name: 'Necrotic', kind: 'minion', tags: ['minion'] },
];

export function catalystMaterials(data: CraftClassData): Material[] {
  const jewel = data.group === 'jewel';
  if (!jewel && data.kind !== 'ring' && data.kind !== 'amulet' && !data.ringBase) return [];
  return CATALYSTS.map((c) => ({ id: 'catalyst:' + c.kind, action: 'catalyst', name: (jewel ? 'Refined ' : '') + c.name + ' Catalyst', minLvl: 0, tier: 'normal', quality: c.kind }));
}

export function maxQuality(item: CraftItem): number {
  const lines = [...item.base.implicit, ...item.mods.map((m) => m.row.en)];
  return lines.reduce((n, l) => n + Number(/([+-]\d+)% to Maximum Quality/i.exec(l)?.[1] ?? 0), DEFAULT_MAX);
}

export function addQuality(src: CraftItem, mat: Material, rnd: () => number): ApplyResult {
  const kind = mat.quality!;
  const now = src.quality?.kind === kind ? src.quality.value : 0;
  const max = maxQuality(src);
  if (now >= max) return fail('craft.err.maxQuality', { n: max });
  // One or two points each.
  const item = { ...clone(src), quality: { kind, value: Math.min(max, now + 1 + Math.floor(rnd() * 2)) } };
  return { ok: true, item, added: [], removed: [], rerolled: false };
}

// How much likelier the matching modifiers get: not an official number.
export function catalysedWeight(item: CraftItem): ((r: CraftRow) => number) | null {
  const q = item.quality;
  const tags = CATALYSTS.find((c) => c.kind === q?.kind)?.tags;
  if (!q?.value || !tags) return null;
  const times = 1 + 0.2 * Math.min(q.value, DEFAULT_MAX) + 0.12 * Math.max(0, q.value - DEFAULT_MAX);
  return (r) => (r.tags.some((t) => tags.includes(t)) ? r.w * times : r.w);
}
