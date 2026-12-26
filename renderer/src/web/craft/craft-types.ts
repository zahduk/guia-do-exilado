export interface CraftBase {
  name: string;
  pt: string;
  img: string;
  props: string[];
  ptProps: string[];
  req: string;
  // Not on jewels.
  ptReq?: string;
  lvl: number;
  implicit: string[];
  ptImplicit: string[];
  /** Game tags that keep some modifiers out of this base (CraftRow.no). */
  no?: string[];
}

export interface CraftRow {
  id: string;
  fam: string;
  /** 1 = prefix, 2 = suffix. */
  gen: 1 | 2;
  lvl: number;
  // 0 = only through essence/desecration.
  w: number;
  tags: string[];
  en: string;
  pt: string;
  name?: { en: string; pt: string };
  lord?: string;
  essence?: { en: string; pt: string };
  perfect?: boolean;
  alloy?: boolean;
  removes?: boolean;
  req?: number;
  items?: string[];
  /** PoE2DB has no weight for this modifier yet (placeholder 1). */
  unk?: boolean;
  no?: string[];
  /** Tags it gives the item while it is there: they keep the modifiers of the other damage types out. */
  adds?: string[];
}

export interface CraftClassData {
  slug: string;
  group: string;
  kind: string;
  attr: string;
  code: string;
  title: { en: string; pt: string };
  bases: CraftBase[];
  mods: CraftRow[];
  essences: CraftRow[];
  desecrated: CraftRow[];
  alloys: CraftRow[];
  sockets: CraftSocket[];
  sources: CraftSource[];
  /** The same class for its bases that "Can roll Ring Modifiers". */
  ring?: CraftClassData;
}

export interface CraftSocket {
  name: { en: string; pt: string };
  fam: string;
  en: string;
  pt: string;
  /** "Limited to: 1": an item holds one augment with the same value. */
  limit?: string;
  /** Socket-bound: it cannot be taken out. */
  bound?: boolean;
}

interface CraftSource {
  id: string;
  title: { en: string; pt: string };
  rows: CraftRow[];
}

export interface CraftIndex {
  source: string;
  generated: string;
  classes: { slug: string; group: string; kind: string; attr: string; title: { en: string; pt: string }; bases: number }[];
}

export type Rarity = 'normal' | 'magic' | 'rare';

export type ForgemarkSlotGroup = 'weapon_or_quiver' | 'armour_or_belt' | 'amulet_or_ring' | 'jewel';
export type BloodvialId = 'komaki' | 'eldra' | 'rithva' | 'sevira';

export interface CraftMod {
  uid: number;
  row: CraftRow;
  // In the order of the "(a—b)" ranges of the text.
  vals: number[];
  src: 'explicit' | 'essence' | 'desecrated';
  fractured: boolean;
  bloodforged?: boolean;
  // Takes the slot; `row.gen` tells the side.
  unrevealed?: boolean;
  altered?: boolean;
  minLvl?: number;
  lord?: string;
  marked?: {
    materialId: string;
    minLvl: number;
    upgradeKey?: string;
    blood?: BloodvialId;
  };
}

export interface CraftItem {
  slug: string;
  base: CraftBase;
  ilvl: number;
  rarity: Rarity;
  mods: CraftMod[];
  corrupted?: boolean;
  sanctified?: boolean;
  sockets: number;
  socketed: CraftSocket[];
  /** Rare prefixes/suffixes per side before implicits and runes (3; jewels 2). */
  cap?: number;
}

export type Action = 'transmute' | 'augment' | 'regal' | 'alchemy' | 'chaos' | 'exalt' | 'annul' | 'divine' | 'fracture' | 'essence' | 'desecrate' | 'flux' | 'socket' | 'forgemark' | 'reforge';

export interface Material {
  id: string;
  action: Action;
  name: string;
  minLvl: number;
  tier: 'lesser' | 'normal' | 'greater' | 'perfect' | 'corrupted' | 'alloy';
  row?: CraftRow;
  // Essence of the Infinite: one of these at random (Strength, Dexterity or Intelligence).
  rows?: CraftRow[];
  minItemLvl?: number;
  maxIlvl?: number;
  altered?: boolean;
  upgrade?: boolean;
  bloodvial?: BloodvialId;
  forgemarkGroup?: ForgemarkSlotGroup;
  flux?: { from: string[]; to: string };
  socket?: CraftSocket;
}

export interface Omen {
  id: string;
  name: string;
  effect: 'sinistral' | 'dextral' | 'whittling' | 'greater' | 'light' | 'homogenising' | 'putrefaction' | 'echoes' | 'kurgal' | 'amanamu' | 'ulaman' | 'sanctify';
  // 'reveal' = when revealing desecrated.
  actions: (Action | 'reveal')[];
}

export type ApplyResult =
  | { ok: true; item: CraftItem; added: CraftMod[]; removed: CraftMod[]; rerolled: boolean; skippedOmens?: string[] }
  | { ok: false; key: string; params?: Record<string, string | number> };

export interface DesecrateRevealConfig {
  mode: 'structural' | 'raw';
  /** [P(k=1), P(k=2), P(k=3)] exclusive desecrated-only mods per 3-option reveal window. */
  exclusiveCountWeights: [number, number, number];
  isEstimate: boolean;
  sampleSize?: number;
}
