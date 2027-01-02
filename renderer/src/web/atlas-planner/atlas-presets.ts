// The complete trees of the farm guides (content/guides/farm-*). A new game version may move them: test:atlas says so.
import { buildGraph, restoreAlloc } from './atlas-engine';
import type { AtlasDataset, AtlasPlan, AtlasPresetSpec, AtlasPresetVariant, AtlasTreeAlloc, AtlasTreeId } from './atlas-types';

type Picks = Readonly<Record<number, number>>;

// What each complete tree leaves out.
const LEFT_OUT: Readonly<Partial<Record<AtlasTreeId, readonly number[]>>> = {
  atlas: [1948, 15391, 22380, 52475, 55797],
  delirium: [317, 25235],
  ritual: [17452, 18492],
  incursion: [1126, 32210, 48293, 62081],
};

const ATLAS: Picks = {
  16758: 31961, // The Journey Ahead: Effectiveness
  64838: 29137, // Nemesis Rising: Additional Rare Monster
  717: 37073, // Grass Mastery: Effectiveness
  54111: 61101, // Desert Mastery: Effectiveness
  30270: 16403,
  64675: 12848,
  54245: 45156,
  45387: 38913,
  26531: 29556,
  2427: 4779, // Water Mastery: Currency
  39795: 24529, // Mountain Mastery: Rarity
  5401: 58023, // Forest Mastery: Rare Monsters
  49430: 60555,
  35272: 24057, // Gift of the Cleansed: Shrines
  62587: 34616,
  64253: 8022,
  32649: 8033, // Overlord's Domain: Rogue Exile
  26988: 47094,
  45795: 37171,
  55675: 24242, // The Chosen Path: Rogue Exiles
  14472: 2758,
  63810: 40217,
  54341: 37893,
  1242: 45812,
  35678: 20403,
  39487: 36282,
  8652: 1549,
};

// Pack Size, Magic Packs and Summoning Circles.
const CIRCLES: Picks = { ...ATLAS, 16758: 56435, 49430: 43214, 35272: 38874, 32649: 2830, 55675: 61737, 52474: 2338 };
const FOURTH_TABLET: Picks = { 45829: 22776 };
const LINEAGE: Picks = { 5401: 56681 };

const BREACH: Picks = { 4871: 52600, 57514: 62701, 63846: 63198, 24620: 42637 };
const FOG: Picks = { 21420: 14911 };
const EXPEDITION: Picks = { 42673: 12321, 379: 20009, 52933: 8574, 12090: 6730, 51877: 21181, 182: 19064 };

export const ATLAS_PRESETS: readonly AtlasPresetSpec[] = [
  {
    id: 'breach',
    tree: 'breach',
    variants: [
      { id: 'rares', trees: { atlas: ATLAS, breach: BREACH, delirium: FOG } },
      { id: 'hiveblood', trees: { atlas: { ...ATLAS, ...FOURTH_TABLET }, breach: { ...BREACH, 57514: 45427 }, delirium: FOG } },
    ],
  },
  {
    id: 'expedition',
    tree: 'expedition',
    variants: [
      { id: 'grand', trees: { atlas: ATLAS, expedition: EXPEDITION } },
      { id: 'chests', trees: { atlas: { ...ATLAS, 16758: 5320, 64838: 33563 }, expedition: { ...EXPEDITION, 42673: 61097, 379: 3253, 182: 46697 } } },
    ],
  },
  {
    id: 'ritual',
    tree: 'ritual',
    variants: [
      { id: 'low', trees: { atlas: CIRCLES, ritual: { 39561: 19267, 20223: 44681 } } },
      { id: 'high', trees: { atlas: { ...CIRCLES, ...FOURTH_TABLET }, ritual: { 39561: 19267, 20223: 26717 } } },
    ],
  },
  {
    id: 'boss',
    tree: 'atlas',
    variants: [
      { id: 'delirium', trees: { atlas: { ...ATLAS, ...LINEAGE }, breach: BREACH, delirium: FOG } },
      { id: 'tablets', trees: { atlas: { ...ATLAS, ...LINEAGE, 39795: 33167 }, breach: BREACH, expedition: { ...EXPEDITION, 379: 27688 }, delirium: FOG } },
    ],
  },
  { id: 'abyss', tree: 'abyss', variants: [{ id: 'omens', trees: { atlas: ATLAS, delirium: FOG, abyss: { 35469: 1400, 25524: 40536, 59874: 59975, 965: 21135 } } }] },
  { id: 'temple', tree: 'incursion', variants: [{ id: 'atziri', trees: { atlas: { ...CIRCLES, ...FOURTH_TABLET }, incursion: { 6151: 18647 } } }] },
  { id: 'delirium', tree: 'delirium', variants: [{ id: 'mirror', trees: { atlas: ATLAS, delirium: FOG } }] },
];

export function instantiatePreset(spec: AtlasPresetSpec, variant: AtlasPresetVariant, dataset: AtlasDataset, name: string, notes: string): AtlasPlan {
  const trees: Partial<Record<AtlasTreeId, AtlasTreeAlloc>> = {};
  for (const tree of dataset.trees) {
    const picks = variant.trees[tree.id];
    if (!picks) continue;
    const out = LEFT_OUT[tree.id] ?? [];
    const nodes = tree.nodes.filter((n) => n.kind !== 'start' && !out.includes(n.id)).map((n) => n.id);
    trees[tree.id] = restoreAlloc(buildGraph(tree), nodes, picks as Readonly<Record<string, number>>);
  }
  return { name, notes, activeTree: spec.tree, stageIndex: 0, stages: [{ id: 'p-1', label: '', trees }] };
}
