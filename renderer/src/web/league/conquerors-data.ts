// Static Conquerors of Wraeclast league data (1.0, launched 2026-12-11).
// League facts change fast in the first weeks: keep DATA_DATE honest and
// correct entries here, in one place, instead of scattering them in the UI.
export const LEAGUE_DATA_DATE = '2026-12-11';

export const CAMPAIGN_BATTLES = 23;
export const CAMPAIGN_POIS = 70; // "over 70" points of interest
export const MAX_COMMANDERS = 3;
export const ATLAS_CASTLES = 100;
export const TOTAL_CHALLENGES = 8;

// Lordsworn Armour Set pieces unlock at these challenge counts.
export const CHALLENGE_REWARDS = [2, 4, 6, 8] as const;

export type FactionId = 'karui' | 'ezomyte' | 'maraketh';

export interface Faction {
  id: FactionId;
  name: string;
  strongholdKey: string;
  focusKey: string;
}

export const FACTIONS: Faction[] = [
  { id: 'karui', name: 'Karui', strongholdKey: 'league.faction.karui.stronghold', focusKey: 'league.faction.karui.focus' },
  { id: 'ezomyte', name: 'Ezomyte', strongholdKey: 'league.faction.ezomyte.stronghold', focusKey: 'league.faction.ezomyte.focus' },
  { id: 'maraketh', name: 'Maraketh', strongholdKey: 'league.faction.maraketh.stronghold', focusKey: 'league.faction.maraketh.focus' },
];

// Only the counters GGG itself gave as examples; the full troop table is
// still being mapped by the community, so nothing here is invented.
export const KNOWN_COUNTERS = [
  { strongKey: 'league.counter.knights', weakKey: 'league.counter.undead' },
  { strongKey: 'league.counter.shields', weakKey: 'league.counter.archers' },
] as const;

export interface ForgemarkRow {
  slotKey: string;
  tiers: [string, string, string];
  upgrading: string;
}

// Forgemark materials by item type: normal / greater / perfect, plus the
// upgrading material that raises the marked modifier's tier.
export const FORGEMARK_MATERIALS: ForgemarkRow[] = [
  { slotKey: 'league.forge.weapon', tiers: ['Crimson Iron', 'Sanguine Iron', 'Sovereign Iron'], upgrading: 'Crimson Copper' },
  { slotKey: 'league.forge.armour', tiers: ['Scarlet Hide', 'Incurable Hide', 'Undying Hide'], upgrading: 'Crimson Leather' },
  { slotKey: 'league.forge.jewellery', tiers: ['Vermilion Gold', 'Auric Gold', 'Eternal Gold'], upgrading: 'Crimson Silver' },
  { slotKey: 'league.forge.jewel', tiers: ['Raw Bloodstone', '', ''], upgrading: '' },
];
