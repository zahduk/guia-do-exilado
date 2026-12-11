// Static Trials of Ascendancy cheat-sheet data. Verdicts are community
// opinion and change with balance patches: every entry carries its reason
// so the player can decide, and DATA_DATE says how fresh this is.
export const TRIALS_DATA_DATE = '2026-12-11';

export type Verdict = 'avoid' | 'take' | 'depends';

export interface TrialEntry {
  name: string;
  verdict: Verdict;
  reasonKey: string;
}

const avoid = (name: string, slug: string): TrialEntry => ({ name, verdict: 'avoid', reasonKey: `trials.aff.${slug}` });
const take = (name: string, slug: string): TrialEntry => ({ name, verdict: 'take', reasonKey: `trials.boon.${slug}` });

export const AFFLICTIONS: TrialEntry[] = [
  avoid('Ghastly Scythe', 'ghastly'),
  avoid('Branded Balbalakh', 'branded'),
  avoid('Orb of Negation', 'negation'),
  avoid('Deceptive Mirror', 'mirror'),
  avoid('Veiled Sight', 'veiled'),
  avoid('Unassuming Brick', 'brick'),
  avoid('Unquenched Thirst', 'thirst'),
  avoid('Forgotten Traditions', 'forgotten'),
  avoid('Worn Sandals', 'sandals'),
  avoid('Fiendish Wings', 'wings'),
  avoid('Honed Claws', 'claws'),
  avoid('Blunt Sword', 'blunt'),
];

export const BOONS: TrialEntry[] = [
  take('Ornate Dagger', 'dagger'),
  take('Sanguine Vial', 'sanguine'),
  take('Lustrous Lacquer', 'lacquer'),
  take('Orbala Statuette', 'statuette'),
  take('Viscous Ichor', 'ichor'),
  take('Fright Mask', 'mask'),
  take('Hare Foot', 'hare'),
  take('Scrying Crystal', 'scrying'),
  take('Silver Chalice', 'chalice'),
  take("Moment's Peace", 'peace'),
  take('Glowing Orb', 'orb'),
  take('Adrenaline Vial', 'adrenaline'),
  take('Earned Honour', 'earned'),
];

const chaos = (name: string, verdict: Verdict, slug: string): TrialEntry => ({ name, verdict, reasonKey: `trials.chaos.${slug}` });

export const CHAOS_MODS: TrialEntry[] = [
  chaos('Drought', 'take', 'drought'),
  chaos('Lessened Reach', 'take', 'reach'),
  chaos('Blood Globules', 'take', 'globules'),
  chaos('Heart Tethers', 'take', 'tethers'),
  chaos('Lightning Runes', 'take', 'runes'),
  chaos('Lethal Rare Monsters', 'depends', 'lethal'),
  chaos('Monster Haste', 'depends', 'haste'),
  chaos('Impending Doom', 'avoid', 'doom'),
  chaos('Petrification Statues', 'avoid', 'petrify'),
  chaos('Volatile Fiends', 'avoid', 'volatiles'),
  chaos('Escalating Damage Taken', 'avoid', 'escalating'),
  chaos('Less Defences', 'avoid', 'defences'),
  chaos('Enraged Bosses', 'avoid', 'enraged'),
  chaos('Reduced Recovery', 'avoid', 'recovery'),
  chaos('Vaal Omnitect', 'avoid', 'omnitect'),
];

// Ascendancy route: each step is 2 points, collected once.
export const ROUTE = [
  { points: '1–2', key: 'trials.route.1' },
  { points: '3–4', key: 'trials.route.2' },
  { points: '5–6', key: 'trials.route.3' },
  { points: '7–8', key: 'trials.route.4' },
] as const;

export const SEKHEMA_BOSSES = [
  { floor: 1, name: 'Rattlecage, the Earthbreaker', key: 'trials.boss.rattlecage' },
  { floor: 2, name: 'Rafiq & Hadi', key: 'trials.boss.rafiq' },
  { floor: 3, name: 'Ashar, the Sand Mother', key: 'trials.boss.ashar' },
  { floor: 4, name: 'Zarokh, the Temporal', key: 'trials.boss.zarokh' },
] as const;
