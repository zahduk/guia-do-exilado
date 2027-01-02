// Browser test only: #/upgrader?demo=1 (&mute=1: main skill without damage; &unused=1: no skill uses the second weapons). Pasting any text saves the sample character; the numbers are made up.
import type { CharacterImportResult, ComparePresentation, PobDamageSkill, PobEvaluateData, PobLoadBuildData, PobTraderMetaData, PobTraderResultItem, PobTraderSearchOpts, PobTraderSearchResult, PobTraderUnique } from '../background/bridge';
import { DEMO_CHARACTER, demoCharacterStage } from '../my-character/character-demo';
import { gearSlots } from './gear-slots';

const DPS = 358_000;
const EHP = 15_900;

export function demoImport(): CharacterImportResult {
  return { ok: true, xmlPath: 'demo.xml', meta: { level: DEMO_CHARACTER.level, className: DEMO_CHARACTER.className, ascendancy: DEMO_CHARACTER.ascendancy }, link: '', changed: false };
}

export function demoSkills(context: 'MAP' | 'BOSS' = 'MAP'): PobDamageSkill[] {
  const dps = context === 'BOSS' ? DPS * 0.6 : DPS;
  return [
    { id: 'spark', name: 'Spark', dps },
    { id: 'arc', name: 'Arc', dps: dps * 0.4 },
  ];
}

export function demoLoad(context: 'MAP' | 'BOSS' = 'MAP', skill = '', weaponSet = 0): PobLoadBuildData {
  const skills = demoSkills(context);
  const mute = /[?&]mute=1/.test(location.hash);
  const picked = mute || weaponSet ? skills.find((s) => s.id === skill) : undefined;
  const dps = picked?.dps ?? (mute ? 0 : skills[0].dps);
  return {
    build: {
      chosen_skill: picked?.id ?? '',
      build: { weapon_set: weaponSet || 1 },
      weapon_set_unused: /[?&]unused=1/.test(location.hash) && !!weaponSet,
      own_skill_fits: true,
      normalized: {
        offense: { primary_dps: dps, crit_chance: 41.2, speed: 2.24 },
        defense: { ehp: EHP, life: 1319, energy_shield: 2159, armour: 1476, evasion: 5626, physical_max_hit: 3751, resists: { fire: 75, cold: 72, lightning: 65, chaos: 70 } },
        resources: { mana: 833 },
      },
    },
    presets: {
      item_sets: { active_id: '1', item_sets: [{ id: '1', title: 'Mapas' }, { id: '2', title: 'Chefes' }] },
      tree_sets: { tree_sets: [{ id: '1', title: 'Tree', active: true }] },
      loadouts: { loadouts: [] },
    },
    context,
    reloaded: true,
  };
}

export function demoMeta(): PobTraderMetaData {
  const slots = gearSlots(demoCharacterStage()).map((s) => ({
    slot_name: s.slotName,
    label: s.slotName,
    node_id: s.nodeId,
    is_jewel: s.kind === 'jewel',
    is_weapon: s.slotName.startsWith('Weapon'),
    is_augmentable: s.kind === 'gear' && !/^(Ring|Amulet|Belt)/.test(s.slotName),
    is_amulet: s.slotName === 'Amulet',
    supported: s.kind !== 'flask' && s.kind !== 'charm',
  }));
  return {
    slots,
    power_stats: [
      { stat: 'FullDPS', label: 'Full DPS', has_transform: false },
      { stat: 'TotalEHP', label: 'Effective Hit Pool', has_transform: false },
      { stat: 'Life', label: 'Life', has_transform: false },
    ],
    default_weights: [],
    build_meta: { name: '', class_name: '', ascendancy: '', level: DEMO_CHARACTER.level, main_skill: '', str: 0, dex: 0, int: 0 },
  };
}

const LISTED: [string, number, number, number, number][] = [
  ['Dusk Barb', 18.4, 21.6, 9.2, 32],
  ['Gale Song', 14.1, 17.3, 4.8, 18],
  ['Rune Thirst', 12.7, 19.9, -3.1, 12],
  ['Onslaught Call', 9.8, 8.4, 12.5, 9],
  ['Kraken Reach', -1.2, -4.1, 3.9, 3],
];

function listing([name, score, dps, ehp, price]: (typeof LISTED)[number], i: number): PobTraderResultItem {
  const base = 'Siphoning Wand';
  return {
    id: String(i),
    name,
    base_name: base,
    rarity: 'RARE',
    price_amount: price,
    price_currency: 'divine',
    price_label: '',
    price_div: price,
    price_type: '',
    whisper: '@demo',
    hideout_token: i % 2 ? '' : 'demo',
    trader: '',
    indexed: '',
    trade_weight: 0,
    stat_value: score,
    score_percent: score,
    base_dps: DPS,
    base_ehp: EHP,
    dps_delta: (DPS * dps) / 100,
    dps_pct: dps,
    ehp_delta: (EHP * ehp) / 100,
    ehp_pct: ehp,
    spirit_short: i === 1 ? { missing: 18, unverified: false } : i === 2 ? { missing: 23, unverified: true } : null,
    wear_warnings: i === 3 ? [{ code: 'EQUIP_REQUIREMENT_NOT_MET', metric: 'strength', values: { cand: 82, cap: 121 } }] : [],
    cap_warnings: i === 2 ? [{ code: 'RES_CAP_LOST', metric: 'fire_res', values: { cur: 75, cand: 53, cap: 75 } }] : [],
    stat_details: [],
    compare_lines: [
      { text: `+${Math.round(DPS * 0.2)} Total DPS (+20.0%)`, tone: 'positive' },
      { text: '-12 Mana (-1.4%)', tone: 'negative' },
    ],
    card: {
      name,
      base_name: base,
      type: '',
      rarity: 'RARE',
      icon: '',
      ilvl: 82,
      req_level: 78,
      sockets: i === 0 ? 2 : 0,
      empty_sockets: i === 0 ? 2 : 0,
      properties: [],
      requirements: '',
      enchant_mods: [],
      rune_mods: [],
      implicit_mods: [],
      explicit_mods: [
        { text: '+136 to maximum Mana', tier: 'P2' },
        { text: '+4 to Level of all Spell Skills', tier: 'S1' },
        { text: '28% increased Cast Speed', fractured: true },
      ],
      corrupted: i === 2,
      mirrored: false,
      sanctified: false,
    },
    item_raw: `Item Class: Wands\nRarity: Rare\n${name}\n${base}\n--------\n+136 to maximum Mana\n28% increased Cast Speed`,
    exact_search_url: '',
  };
}

const UNIQUES: [string, string, number, Partial<PobTraderUnique>][] = [
  ["Adonia's Ego", 'Siphoning Wand', 14.8, { price_div: 0.9, worn: true }],
  ['The Unborn Lich', 'Ashen Staff', 11.2, { price_div: 6.4, varies: true, version: 'Elemental Damage and Ailment Duration' }],
  ['Sire of Shards', 'Gelid Staff', 6.1, { price_div: 0.02, lines: [{ text: '(80-120)% increased Spell Damage', counted: true }, { text: '+4 Projectiles in a circle', counted: false }] }],
  ['Cursecarver', 'Acrid Wand', 1.9, { price_div: 0.01, varies: true }],
  ['Dusk Vigil', 'Ashen Staff', -4.2, {}],
  ['Mjolner', 'Torment Club', -9.6, { price_div: 38, wear_warnings: [{ code: 'EQUIP_REQUIREMENT_NOT_MET', metric: 'strength', values: { cand: 134, cap: 60 } }] }],
  ['Guiding Palm', 'Shrine Sceptre', -21.3, { on_site: false }],
];

const unique = ([name, base_name, score, extra]: (typeof UNIQUES)[number]): PobTraderUnique => ({
  name,
  base_name,
  level: 65,
  stat_value: 1.5 + score / 100,
  score_percent: score,
  top_percent: score + 5,
  dps_pct: score * 1.3,
  ehp_pct: score * 0.4,
  varies: false,
  version: '',
  worn: false,
  lines: [{ text: '(60-90)% increased Spell Damage', counted: true }, { text: '(10-20)% increased Cast Speed', counted: true }],
  price_div: null,
  on_site: true,
  ...extra,
});

// Only the ranking; clicking one brings its copies.
function demoUniqueSearch(copiesOf?: string): PobTraderSearchResult {
  const searched = copiesOf ? [copiesOf] : [];
  const items = UNIQUES.filter(([name]) => searched.includes(name)).flatMap(([name, base, score], u) =>
    [2, -1, -6].map((better, i) => {
      const it = listing([name, score + better, (score + better) * 1.3, (score + better) * 0.4, 1 + u * 2 + 2 - i], i + 1);
      return { ...it, id: `${name}${i}`, base_name: base, rarity: 'UNIQUE', unique: name, card: { ...it.card, base_name: base, rarity: 'UNIQUE' }, spirit_short: null, wear_warnings: [] };
    }),
  );
  return {
    ...demoSearch(),
    total: 412 * searched.length,
    evaluatedCount: items.length,
    fullTradeUrl: '',
    modWeights: [],
    items,
    currencyRates: { divine: 1, exalted: 0.005 },
    ...(!copiesOf && { uniques: UNIQUES.map(unique), uniquesAboveLevel: 2 }),
    uniquesFound: Object.fromEntries(searched.map((name) => [name, { total: 412, shown: 3, pages: 1, more: true }])),
  };
}

export function demoSearch(o?: PobTraderSearchOpts): PobTraderSearchResult {
  if (o?.rarity === 'unique') return demoUniqueSearch(o.copiesOf);
  return {
    queryId: 'demo',
    total: 1284,
    fetchedCount: 50,
    partial: false,
    league: 'Demo',
    fullTradeUrl: 'https://www.pathofexile.com/trade2/search/poe2/Standard',
    usedAnonymousFallback: false,
    sessionExpired: false,
    authenticated: true,
    isWeapon: true,
    minWeight: 0,
    currentStatDiff: 0,
    fullFilterCount: 0,
    anonFilterCount: 0,
    modWeights: [{ id: 'a', text: '#% increased Cast Speed', mod_type: 'Explicit', weight: 1.4, mean_stat_diff: 0, included_in_full: true, included_in_anon: false }],
    equippedLabel: '',
    evaluatedCount: 50,
    filteredOutCount: 0,
    items: LISTED.map(listing),
    currencyRates: {},
  };
}

export function demoEvaluate(raw: string): PobEvaluateData {
  const slot = /Class: (Helmet|Glove|Boot)/.exec(raw)?.[1];
  const pobSlots = slot ? [{ Helmet: 'Helmet', Glove: 'Gloves', Boot: 'Boots' }[slot] ?? 'Helmet'] : ['Weapon 1', 'Weapon 2'];
  const row = (key: string, cur: number, cand: number) => ({
    key,
    label: key,
    cur,
    cand,
    absolute_delta: cand - cur,
    percent_delta: ((cand - cur) / cur) * 100,
    direction: cand >= cur ? 'positive' : 'negative',
  });
  const presentation: ComparePresentation = {
    item_name: 'Demo',
    base_type: 'Demo',
    rarity: 'RARE',
    baseline_line: '',
    rows: [row('primary_offense', DPS, DPS * 1.184), row('ehp', EHP, EHP * 1.092), row('life', 1319, 1461), row('mana', 833, 801), row('fire_res', 75, 75)],
    score: 78,
    resists: [
      { key: 'fire', cur: 75, cand: 75, cap: 75 },
      { key: 'cold', cur: 72, cand: 75, cap: 75 },
      { key: 'lightning', cur: 65, cand: 58, cap: 75 },
      { key: 'chaos', cur: 70, cand: 70, cap: 75 },
    ],
    pob_lines: [
      { text: '+65,872 Total DPS (+18.4%)', tone: 'positive' },
      { text: '-32 Mana (-3.8%)', tone: 'negative' },
    ],
    warnings: [{ code: 'SPIRIT_SHORTAGE_UNVERIFIED', severity: 'high', metric: 'spirit', values: { cand: 23 } }],
    verdict: 'MEANINGFUL_UPGRADE',
    verdict_label: '',
  };
  return {
    presentation,
    recommended_slot: pobSlots[0],
    slots: pobSlots.map((s, i) => ({ pob_slot: s, product_slot: s, label: s, is_recommended: i === 0, presentation })),
    timings: {},
    build: { path: '', context: 'MAP', item_set: '', tree_set: '', reloaded: false },
  };
}
