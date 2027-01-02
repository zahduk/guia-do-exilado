import type {
  AppConfig,
  CharacterStage,
  EnvInfo,
  FollowBuild,
  HudSnapshot,
  LayoutArea,
  LogEvent,
  MacroRow,
  PersistedState,
  PobContext,
  WidgetCommand,
  WidgetKind,
  WidgetSnapshot,
} from './models';

type Unsub = () => void;

export interface UpdateStatus {
  // ready: downloaded, installs when the app quits.
  state: 'idle' | 'checking' | 'available' | 'none' | 'downloading' | 'ready' | 'installing' | 'error';
  current: string;
  kind: 'installed' | 'portable' | 'dev';
  // Installed for every user of the PC: never updates by itself.
  byHand?: boolean;
  latest?: string;
  url?: string;
  notes?: string;
  progress?: number;
  // Why the last check failed.
  error?: string;
  // Why the last install failed, ready to show.
  installError?: string;
  checkedAt?: number;
}

export interface DiscordStatus {
  connected: boolean;
}

// What other people see on the Discord profile; images are asset names of the Discord application.
export interface DiscordPresence {
  details?: string;
  state?: string;
  largeImage?: string;
  largeText?: string;
  smallImage?: string;
  smallText?: string;
}

export interface ObsStatus {
  running: boolean;
  port: number;
  error: string;
}

export interface QuickRegexItem {
  id: string;
  name: string;
  variants: string[];
}

export interface QuickRegexPayload {
  items: QuickRegexItem[];
  last: string | null;
}

export interface HudCommand {
  type: 'prev' | 'next' | 'openRoute' | 'pause' | 'close';
}

// The main process never throws: it returns ok/error.
// `status` = HTTP status when the site answered (0 = nothing reached it: login, wait, network).
// code 'league' = the player is not in the seller's league; 'login' = not signed in to the trade site.
export type PriceReply<T> = { ok: true; data: T } | { ok: false; error: string; retry?: number; status?: number; code?: string };

export interface TradeAuthState {
  loggedIn: boolean;
  account: string;
}

export type PobReply<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; details?: Record<string, unknown> | null };

export interface PobWorkerStatus {
  state: 'idle' | 'starting' | 'ready' | 'error';
  running: boolean;
  pid: number | null;
  pobPath: string;
  buildPath: string;
  lastError: string;
}

export interface PobCandidate {
  path: string;
  version: string;
  layout: string;
  source: string;
  identity_status: string;
  display: string;
}

export interface PobDiscoveryData {
  selected: PobCandidate | null;
  candidates: PobCandidate[];
}

export interface PobValidationData {
  valid: boolean;
  path?: string;
  version?: string;
  layout?: string;
  status?: string;
  code?: string;
  message?: string;
  details?: Record<string, unknown> | null;
}

export interface PobPresetOption {
  id: string;
  active?: boolean;
  title?: string;
  name?: string;
}

export interface PobPresetsData {
  item_sets: { active_id?: string; active_name?: string; item_sets?: PobPresetOption[] };
  tree_sets: { active_id?: string | number; tree_sets?: PobPresetOption[] };
  loadouts: { active?: string; loadouts?: unknown[] };
  context?: PobContext;
}

export interface PobLoadBuildData {
  build: {
    build_name?: string;
    name?: string;
    class?: string;
    ascendancy?: string;
    level?: number;
    main_skill?: string;
    active_loadout?: string;
    active_item_set_id?: string;
    active_item_set_name?: string;
    // Chosen skill in use; '' with the build's own main skill.
    chosen_skill?: string;
    // With a weapon set asked for: no skill that deals damage uses it, or the build's own skill can use it too.
    weapon_set_unused?: boolean;
    own_skill_fits?: boolean;
    build?: { weapon_set?: number };
    normalized?: Record<string, unknown>;
    metrics?: Record<string, unknown>;
    [key: string]: unknown;
  };
  presets: PobPresetsData;
  context: PobContext;
  reloaded: boolean;
}

// Last completed level of a character: the areas in the order they were played.
export interface LastLevel {
  level: number;
  // Where the character was when the level started, from that moment on.
  started: PlayedArea | null;
  areas: PlayedArea[];
}

export interface PlayedArea {
  areaId: string;
  seed: string;
  secs: number;
}

export interface PobDamageSkill {
  id: string;
  // English name.
  name: string;
  // English name of the part, for a skill whose first part deals no damage.
  part?: string;
  dps: number;
}

export interface CompareMetricRow {
  key: string;
  label: string;
  absolute_delta: number;
  percent_delta: number | null;
  cur?: number;
  cand?: number;
  direction?: string;
  // Resistance rows only: CAP_LOST, CAP_REACHED, BELOW_CAP_WORSENED, ...
  cap_state?: string | null;
}
export interface CompareWarning {
  text?: string;
  detail?: string;
  severity?: string;
  code?: string;
  metric?: string;
  values?: { cur?: number; cand?: number; cap?: number };
}
export interface ComparePresentation {
  item_name: string;
  base_type: string;
  rarity: string;
  baseline_line: string;
  compared_against?: {
    name?: string;
    base_type?: string;
    slot?: string;
  };
  rows: CompareMetricRow[];
  // 0-100 score: 50 = same as the equipped item.
  score?: number;
  // 50 because a real gain and a real loss cancel out.
  trade_off?: boolean;
  resists?: { key: string; cur: number; cand: number; cap: number | null }[];
  pob_lines?: { text: string; tone: 'positive' | 'negative' | 'neutral' }[];
  warnings?: CompareWarning[];
  verdict: string;
  verdict_label: string;
}

export interface CompareSlotEntry {
  pob_slot: string;
  product_slot: string;
  label: string;
  is_recommended: boolean;
  presentation: ComparePresentation;
}

export interface PobEvaluateData {
  presentation: ComparePresentation;
  recommended_slot: string;
  slots: CompareSlotEntry[];
  timings: Record<string, unknown>;
  build: {
    path: string;
    context: PobContext;
    item_set: string;
    tree_set: string;
    reloaded: boolean;
  };
}

export interface CompareOverlayState {
  status: 'loading' | 'ready' | 'no-build' | 'error';
  raw: string;
  data?: PobEvaluateData;
  error?: string;
  code?: string;
  details?: Record<string, unknown> | null;
  profileName?: string;
  context?: PobContext;
  pinned?: boolean;
  seq?: number;
  translate?: boolean;
}

export interface ExiladoPobApi {
  status(): Promise<PobWorkerStatus>;
  onStatus(cb: (s: PobWorkerStatus) => void): Unsub;
  discover(savedPath?: string): Promise<PobReply<PobDiscoveryData>>;
  validate(pobPath: string): Promise<PobReply<PobValidationData>>;
  pickFolder(): Promise<string | null>;
  pickXml(): Promise<string | null>;
  loadBuild(opts: { pobPath?: string; buildPath: string; context?: PobContext; itemSet?: string; treeSet?: string; loadout?: string; skill?: string; weaponSet?: number }): Promise<PobReply<PobLoadBuildData>>;
  setPreset(opts: { context?: PobContext; itemSet?: string; treeSet?: string; loadout?: string; skill?: string; weaponSet?: number }): Promise<PobReply<PobLoadBuildData>>;
  evaluate(opts: { itemRaw: string; buildPath?: string; pobPath?: string; context?: PobContext; itemSet?: string; treeSet?: string; loadout?: string; skill?: string; weaponSet?: number; valueProfile?: string }): Promise<PobReply<PobEvaluateData>>;
  // Skills of the build that deal damage, best first.
  damageSkills(opts: { pobPath?: string; buildPath: string; context?: PobContext; itemSet?: string; treeSet?: string; loadout?: string; skill?: string; weaponSet?: number }): Promise<PobReply<PobDamageSkill[]>>;
  deleteXml(filePath: string): Promise<boolean>;
  // Missing id = active build. Codes: NO_BUILD, INVALID_XML, READ_FAILED.
  buildData(profileId?: string): Promise<PobReply<PobBuildData>>;
}

export interface PobGemData {
  name: string;
  support: boolean;
  enabled: boolean;
  level: number | null;
  quality: number;
  gemId: string;
}

export interface PobSkillGroup {
  label: string;
  enabled: boolean;
  slot: string;
  source: string;
  gems: PobGemData[];
}

export interface PobSkillSet {
  id: number;
  title: string;
  active: boolean;
  groups: PobSkillGroup[];
}

// ascendClassId = 1-based index in that class's ascendancies.
export interface PobTreeSpec {
  id: number;
  title: string;
  active: boolean;
  treeVersion: string;
  classId: number;
  ascendClassId: number;
  nodes: number[];
  // Points that only count with weapon set 1, 2 or 3 (also listed in nodes).
  set1?: number[];
  set2?: number[];
  set3?: number[];
  // Attribute picked on attribute points (Path of Building and Maxroll).
  str?: number[];
  dex?: number[];
  int?: number[];
  // Followed build: id of the tree it is compared with (null = none). Missing = the one before it.
  baseId?: number | null;
}

export interface PobBuildData {
  profileId: string;
  name: string;
  meta: { className: string; ascendClassName: string; level: number; targetVersion: string };
  skillSets: PobSkillSet[];
  treeSpecs: PobTreeSpec[];
}

// `group` = key of Pob2Tree.groups (1-based, as in tree.json).
export interface Pob2TreeNode {
  id: number;
  group: number | null;
  orbit: number;
  orbitIndex: number;
  connections: { id: number; orbit: number }[];
  name: string;
  // Description lines as in tree.json (English).
  stats?: string[];
  notable?: boolean;
  keystone?: boolean;
  jewel?: boolean;
  attribute?: boolean;
  onlyImage?: boolean;
  ascendancy?: string;
  ascendancyStart?: boolean;
  classesStart?: string[];
  // Class or ascendancy name -> the name and effect the passive has there, when they differ.
  byClass?: Record<string, { name: string; stats?: string[] }>;
}

export interface Pob2Tree {
  version: string;
  // Newest first.
  versions: string[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  constants: { orbitRadii: number[]; skillsPerOrbit: number[] };
  classes: { id: number; name: string; startNode: number | null; ascendancies: { id: string; name: string }[] }[];
  groups: Record<string, { x: number; y: number }>;
  nodes: Record<string, Pob2TreeNode>;
  // Quest rewards that PoB2 lists among the points of a build; not drawn.
  quest?: number[];
}

export interface AnointRecipe {
  id: number;
  name: string;
  stats: string[];
  recipe: string[];
  icon: string;
}

export interface Pob2GemInfo {
  support: boolean;
  attribute: 'str' | 'dex' | 'int' | 'none';
  color: 'red' | 'green' | 'blue' | 'white';
  gemType: string;
  tags: string[];
  tier: number;
  maxLevel: number;
  family: string;
  gameId: string;
}

// Without PoB2 installed every call answers { ok: false, code: 'POB2_MISSING' }.
export interface ExiladoPob2Api {
  // Missing or unknown version = newest.
  tree(version?: string): Promise<PobReply<Pob2Tree>>;
  anoints(): Promise<PobReply<{ version: string; recipes: AnointRecipe[] }>>;
  gems(): Promise<PobReply<Record<string, Pob2GemInfo>>>;
}

export interface PobTraderItemSummary {
  name: string;
  title: string;
  base_name: string;
  rarity: string;
  type: string;
  raw: string;
}

export interface PobTraderSlotInfo {
  slot_name: string;
  label: string;
  node_id?: number | null;
  is_jewel: boolean;
  is_weapon: boolean;
  is_augmentable: boolean;
  is_amulet: boolean;
  category_query?: string | null;
  category_label?: string | null;
  supported: boolean;
  equipped?: PobTraderItemSummary | null;
}

export interface PobTraderPowerStat {
  stat: string;
  label: string;
  has_transform: boolean;
}

export interface PobTraderStatWeight {
  stat: string;
  label: string;
  weightMult: number;
}

export interface PobTraderMetaData {
  slots: PobTraderSlotInfo[];
  power_stats: PobTraderPowerStat[];
  default_weights: PobTraderStatWeight[];
  build_meta: {
    name: string;
    class_name: string;
    ascendancy: string;
    level: number;
    main_skill: string;
    str: number;
    dex: number;
    int: number;
  };
}

export interface PobTraderSlotMod {
  id: string;
  text: string;
  mod_type: string;
}

export interface PobTraderModWeight {
  id: string;
  text: string;
  mod_type: string;
  weight: number;
  mean_stat_diff: number;
  included_in_full: boolean;
  included_in_anon: boolean;
}

export interface PobTraderCompareLine {
  text: string;
  tone: 'positive' | 'negative' | 'neutral';
}

export interface PobTraderCardMod {
  text: string;
  crafted?: boolean;
  fractured?: boolean;
  desecrated?: boolean;
  // Trade listing tier: "P2" (prefix), "S1" (suffix); hybrid mods "P1 + S2".
  tier?: string;
}

export interface PobTraderItemCard {
  name: string;
  base_name: string;
  type: string;
  rarity: string;
  icon: string;
  ilvl?: number | null;
  // Level the character needs to equip it; this is what the "max level" option filters, not the item level.
  req_level?: number | null;
  sockets: number;
  // Rune sockets the seller left empty.
  empty_sockets?: number;
  // English name of what is in each socket, '' when empty.
  runes?: string[];
  properties: { label: string; value: string; highlight?: boolean }[];
  requirements: string;
  enchant_mods: PobTraderCardMod[];
  rune_mods: PobTraderCardMod[];
  implicit_mods: PobTraderCardMod[];
  explicit_mods: PobTraderCardMod[];
  corrupted: boolean;
  mirrored: boolean;
  sanctified: boolean;
}

export interface PobTraderResultItem {
  id: string;
  name: string;
  base_name: string;
  rarity: string;
  price_amount: number | null;
  price_currency: string | null;
  price_label: string;
  // Missing when poe.ninja has no price for its currency.
  price_div?: number | null;
  price_type: string;
  whisper: string;
  // Instant buyout listings only; short-lived, works once.
  hideout_token?: string;
  trader: string;
  indexed: string;
  trade_weight: number;
  stat_value: number;
  score_percent: number;
  // The numbers with the item worn now.
  base_dps: number;
  base_ehp: number;
  dps_delta: number;
  dps_pct: number;
  ehp_delta: number;
  ehp_pct: number;
  spirit_short?: { missing: number; unverified: boolean } | null;
  // Level or attributes the character lacks for it; the same warnings as the comparison.
  wear_warnings?: CompareWarning[];
  // Resistances it takes below the cap.
  cap_warnings?: CompareWarning[];
  stat_details: { label: string; stat: string; percent_change: number; weight_mult: number }[];
  compare_lines: PobTraderCompareLine[];
  card: PobTraderItemCard;
  item_raw: string;
  exact_search_url: string;
  // Search for uniques: the name in the ranking.
  unique?: string;
}

/** One unique of the slot in the ranking of PoB2: an average copy of it worn on the build. */
export interface PobTraderUnique {
  name: string;
  base_name: string;
  // Other uniques have the same name (Grand Spectrum): the search needs the base too.
  search_base?: string;
  level: number;
  stat_value: number;
  score_percent: number;
  // With every roll at its best.
  top_percent: number;
  dps_pct: number;
  ehp_pct: number;
  // Copies come with different modifiers; `version` names the best ones, empty when PoB2 cannot tell.
  varies: boolean;
  version: string;
  worn: boolean;
  // counted: false = PoB2 leaves that line out of the numbers.
  lines: { text: string; counted: boolean }[];
  spirit_short?: { missing: number; unverified: boolean } | null;
  wear_warnings?: CompareWarning[];
  cap_warnings?: CompareWarning[];
  // Cheapest version in poe.ninja, in Divine Orbs; null = no price there.
  price_div: number | null;
  // Every copy is mirrored (Kalandra's Touch).
  mirrored?: boolean;
  // Not in the list of the trade site (old copies only).
  on_site: boolean;
}

export interface PobTraderSearchResult {
  queryId: string;
  total: number;
  fetchedCount: number;
  // The site stopped answering, or its limit ran out, before every page came.
  partial: boolean;
  // The site refused the pasted link as it was, so the app asked for its most important mods.
  converted?: boolean;
  // false = no prices from poe.ninja to compare listings in different currencies.
  ratesKnown?: boolean;
  league: string;
  fullTradeUrl: string;
  usedAnonymousFallback: boolean;
  sessionExpired: boolean;
  authenticated: boolean;
  isWeapon: boolean;
  minWeight: number;
  currentStatDiff: number;
  fullFilterCount: number;
  anonFilterCount: number;
  modWeights: PobTraderModWeight[];
  equippedLabel: string;
  evaluatedCount: number;
  filteredOutCount: number;
  items: PobTraderResultItem[];
  currencyRates: Record<string, number>;
  // Search for uniques: the ranking (not sent with the copies), those above the level limit and the copies seen of each one.
  uniques?: PobTraderUnique[];
  uniquesAboveLevel?: number;
  // `pages` were read; more = the site has other copies to give; url = that search on the site.
  uniquesFound?: Record<string, { total: number; shown: number; pages: number; more: boolean; url?: string }>;
}

export interface PobTraderProgress {
  stage: 'weights' | 'ranking' | 'searching' | 'copies' | 'fetching' | 'evaluating';
  name?: string;
  page?: number;
  pages?: number;
  fetched?: number;
  total?: number;
  count?: number;
}

export interface PobTraderModConstraint {
  id: string;
  text?: string;
  min?: number | null;
}

export interface PobTraderSearchOpts {
  buildPath?: string;
  pobPath?: string;
  context?: PobContext;
  itemSet?: string;
  treeSet?: string;
  loadout?: string;
  skill?: string;
  slotName: string;
  nodeId?: number | null;
  jewelType?: 'Base' | 'Radius';
  league: string;
  tradeType: 'securable' | 'available' | 'onlineleague' | 'online' | 'any';
  fetchPages?: number;
  adjustWeight?: boolean;
  statWeights?: PobTraderStatWeight[];
  includeCorrupted?: boolean;
  includeMirrored?: boolean;
  includeRunes?: boolean;
  augmentBehaviour?: 'Copy Current' | 'Keep' | 'Remove';
  anointBehaviour?: 'Copy Current' | 'Keep' | 'Remove';
  maxPrice?: number | null;
  maxPriceType?: string | null;
  maxLevel?: number | null;
  sockets?: number | null;
  // 'unique': PoB2 ranks the uniques of the slot and nothing is searched. Without it, items that are not unique.
  rarity?: 'unique';
  // With rarity 'unique': searches the copies of this one, without ranking again.
  copiesOf?: string;
  uniqueBase?: string;
  // Without rarity: only copies of this unique, with the weights of the build.
  uniqueName?: string;
  minWeight?: number | null;
  requiredMods?: PobTraderModConstraint[];
  blockedMods?: PobTraderModConstraint[];
  baselineItemRaw?: string;
}

export interface PobTraderDetectSlotData {
  matched: boolean;
  reason?: string;
  slot_name?: string;
  slot_label?: string;
  node_id?: number | null;
  jewel_type?: 'Base' | 'Radius';
  item?: PobTraderItemSummary | null;
  equipped?: PobTraderItemSummary | null;
  needs_temp_baseline?: boolean;
  item_class?: string;
  // A flask or charm: the search does not cover them.
  flask?: boolean;
  item_name?: string;
}

export type LootfilterError =
  | 'no-game-folder'
  | 'no-filter'
  | 'filter-missing'
  | 'invalid'
  | 'too-many'
  | 'write-failed'
  | 'no-game-sounds'
  | 'sound-missing'
  | 'sound-too-big'
  | 'sound-failed'
  | 'unexpected';

export interface LootfilterTarget {
  type: string;
  tier: string;
}

export type LootfilterIntent =
  | { type: 'set-visibility'; target: LootfilterTarget; visibility: 'Show' | 'Hide' }
  | { type: 'set-enabled'; target: LootfilterTarget; enabled: boolean }
  | { type: 'add-base' | 'remove-base'; target: LootfilterTarget; base: string }
  | { type: 'move-base'; target: LootfilterTarget; from: string; base: string }
  | { type: 'set-threshold'; target: LootfilterTarget; condition: string; operator: string; value: number }
  | { type: 'set-action'; target: LootfilterTarget; action: string; values: string[] }
  | { type: 'set-sound'; target: LootfilterTarget; sound: LootfilterSound | null };

/** `game`: the game's own alert sounds (1 to 16); `custom`: a sound file next to the filter. Volume 0 to 300. */
export type LootfilterSound = { kind: 'game'; id: number; volume: number } | { kind: 'custom'; file: string; volume: number; optional?: boolean };

export type LootfilterSoundPick = { kind: 'game'; id: number } | { kind: 'custom'; file: string };

export interface LootfilterStatus {
  gameDir: string | null;
  online: { file: string; name: string; version: string; updatedAt: number }[];
  active: { file: string; name: string } | null;
  activeMissing: boolean;
  changes: number;
  appliedAt: number | null;
  /** What the game uses now: this filter with the changes (copy) or without them (original), or another one. null: never applied, or an update was just asked for. */
  inGame: 'copy' | 'original' | 'other' | null;
  updateAvailable: boolean;
  pending: boolean;
  localName: string;
}

export interface LootfilterStyle {
  text?: number[];
  border?: number[];
  background?: number[];
  fontSize?: number;
  sound?: { id: number; volume: number | null };
  customSound?: { file: string; volume: number | null; optional?: boolean };
  effect?: { color: string; temp: boolean };
  minimap?: { size: number; color: string; shape: string };
}

/** An earlier rule that takes some items of a tier in a situation (campaign area, stack). Empty type and tier: a rule without a tag. */
export interface LootfilterOverride {
  type: string;
  tier: string;
  visibility: 'Show' | 'Hide' | 'Minimal';
  bases: string[];
  when: { key: string; op: string; value: number }[];
}

export interface LootfilterTier {
  overrides?: LootfilterOverride[];
  type: string;
  tier: string;
  visibility: 'Show' | 'Hide' | 'Minimal';
  enabled: boolean;
  editable: boolean;
  bases: string[];
  exactBases: boolean;
  classes: string[];
  thresholds: { key: string; op: string; value: number }[];
  /** Every condition but the names, only to compare: two tiers with the same rules catch the same items. */
  rules: string;
  style: LootfilterStyle;
  hasContinue: boolean;
  order: number;
}

export interface LootfilterView {
  name: string;
  version: string;
  // As NeverSink writes them in the file header (`2-SEMI-STRICT`, `DEFAULT`); empty when absent.
  strictness: string;
  style: string;
  categories: { id: string; tiers: LootfilterTier[] }[];
  untagged: number;
  intents: LootfilterIntent[];
  unresolved: { index: number; reason: string }[];
  /** Where an item taken out of a list falls now (index in `intents`); empty type and tier: a rule without a tag. */
  landed: LootfilterLanding[];
  /** Another filter with changes that fit this one; only while this one has none. */
  bring: { name: string; changes: number; total: number } | null;
}

export interface LootfilterLanding {
  index: number;
  type: string;
  tier: string;
  hidden: boolean;
}

export type LootfilterReply<T> = T | { error: LootfilterError };

export type AuthorFilterTag = 'campaign' | 'early' | 'late' | 'uber' | 'endgame';

export interface AuthorFilter {
  id: string;
  name: string;
  version: string;
  /** YYYY-MM-DD, or '' when the page did not say. */
  updatedAt: string;
  followers: number | null;
  description: string;
  tags: AuthorFilterTag[];
  url: string;
  /** Online filter file the game downloaded for it; null while the player does not follow it. */
  file: string | null;
}

export interface AuthorFiltersState {
  filters: AuthorFilter[];
  fetchedAt: number | null;
  problem: 'login' | 'blocked' | 'shape' | 'network' | null;
  loggedIn: boolean;
  profileUrl: string;
}

export interface ExiladoLootfilterApi {
  status(): Promise<LootfilterReply<LootfilterStatus>>;
  pickFolder(): Promise<LootfilterReply<LootfilterStatus>>;
  select(file: string): Promise<LootfilterReply<LootfilterStatus>>;
  view(): Promise<LootfilterReply<LootfilterView>>;
  edit(intent: LootfilterIntent | LootfilterIntent[]): Promise<LootfilterReply<LootfilterView>>;
  resetLook(target: LootfilterTarget): Promise<LootfilterReply<LootfilterView>>;
  /** Copies the changes of another filter; refused when this one already has some. */
  bring(name: string): Promise<LootfilterReply<LootfilterView>>;
  undo(index: number): Promise<LootfilterReply<LootfilterView>>;
  reset(types?: string[]): Promise<LootfilterReply<LootfilterView>>;
  apply(): Promise<LootfilterReply<{ written: boolean; sent: boolean; unresolved: number; command: string }>>;
  // wait: clicked again too soon, nothing was sent.
  fetchUpdate(): Promise<LootfilterReply<{ sent: boolean; wait?: boolean; command: string }>>;
  sounds(): Promise<LootfilterReply<{ game: boolean; custom: string[] }>>;
  sound(pick: LootfilterSoundPick): Promise<LootfilterReply<{ mime: string; data: Uint8Array }>>;
  /** cache: saved list only; auto: reads the site when the list is old; force: reads it now. */
  authorList(mode: 'cache' | 'auto' | 'force'): Promise<LootfilterReply<AuthorFiltersState>>;
  /** Visible site window for the Cloudflare check or the sign-in; the list is read from it. */
  authorCheck(): Promise<LootfilterReply<AuthorFiltersState>>;
  /** Opens the filter page so the player clicks Follow; resolves when that window closes. */
  authorOpen(id: string): Promise<LootfilterReply<AuthorFiltersState>>;
  onUpdate(cb: (s: { updateAvailable: boolean }) => void): Unsub;
}

export interface ExiladoPobTraderApi {
  getMeta(opts?: { buildPath?: string; pobPath?: string; context?: PobContext; itemSet?: string; treeSet?: string; loadout?: string; skill?: string; weaponSet?: number }): Promise<PobReply<PobTraderMetaData>>;
  detectSlot(opts: { buildPath?: string; pobPath?: string; context?: PobContext; itemSet?: string; treeSet?: string; loadout?: string; skill?: string; weaponSet?: number; itemRaw: string; slotName?: string }): Promise<PobReply<PobTraderDetectSlotData>>;
  listSlotMods(opts: { buildPath?: string; pobPath?: string; context?: PobContext; itemSet?: string; treeSet?: string; loadout?: string; skill?: string; weaponSet?: number; slotName: string; nodeId?: number | null; jewelType?: 'Base' | 'Radius'; baselineItemRaw?: string }): Promise<PobReply<{ mods: PobTraderSlotMod[]; item_category?: string }>>;
  searchUpgrades(opts: PobTraderSearchOpts): Promise<PobReply<PobTraderSearchResult> & { retry?: number; status?: number }>;
  evaluateUrl(opts: { url: string; league?: string; fetchPages?: number; buildPath?: string; pobPath?: string; context?: PobContext; itemSet?: string; treeSet?: string; loadout?: string; skill?: string; weaponSet?: number; slotName: string; nodeId?: number | null; statWeights?: PobTraderStatWeight[]; augmentBehaviour?: 'Copy Current' | 'Keep' | 'Remove'; anointBehaviour?: 'Copy Current' | 'Keep' | 'Remove'; baselineItemRaw?: string }): Promise<PobReply<PobTraderSearchResult> & { retry?: number; status?: number }>;
  onProgress(cb: (p: PobTraderProgress) => void): Unsub;
  openFromItem(text: string): void;
  onOpenFromItem(cb: (payload: { raw: string; at: number }) => void): Unsub;
}

export interface ExiladoCompareApi {
  onState(cb: (s: CompareOverlayState) => void): Unsub;
  size(height: number): void;
  close(): void;
  pin(pinned: boolean): void;
  dragStart(): void;
  dragEnd(): void;
  openFromItem(text: string): void;
  translated(seq: number, text: string | null): void;
}

export interface ExiladoPriceApi {
  // `token` comes back in ready() once the first search ended, so the window shows complete.
  onShow(cb: (p: { text: string; locked: boolean; token: number; maxHeight?: number }) => void): Unsub;
  // Page px, again whenever its size changes.
  onMaxHeight(cb: (px: number) => void): Unsub;
  size(height: number): void;
  ready(token: number): void;
  close(): void;
  pin(on: boolean): void;
  dragStart(): void;
  dragEnd(): void;
  // null = left the row; `rowTop` = top of the row in the price window, in px.
  tip(item: unknown | null, rowTop: number): void;
  onTip(cb: (item: unknown) => void): Unsub;
  tipSize(height: number): void;
  // The window normally does not steal focus from the game.
  focus(): void;
  blur(): void;
  leagues(
    force?: boolean,
  ): Promise<PriceReply<{ list: { id: string; text: string }[]; suggested: string }>>;
  data(): Promise<PriceReply<{ stats: unknown[]; items: unknown[]; static: unknown[] }>>;
  statsPt(): Promise<PriceReply<{ stats: unknown[]; items: unknown[]; static: unknown[] }>>;
  openCheck(): void;
  // Only asks for the window: the sign-in itself belongs to the main window (login, below).
  openLogin(): void;
  // Before a "try again": a failed load is otherwise repeated from memory for a few minutes.
  forgetFailures(): void;
  // background: leaves searches free for the price check.
  search(
    league: string,
    query: unknown,
    opts?: { background: boolean },
  ): Promise<PriceReply<{ id: string; result: string[]; total: number; inexact: boolean }>>;
  fetch(ids: string[], queryId: string, opts?: { background: boolean }): Promise<PriceReply<unknown[]>>;
  exchange(
    league: string,
    query: unknown,
  ): Promise<PriceReply<{ id: string; total: number; result: unknown[] }>>;
  // `force` asks the site now (otherwise at most once every 5 min).
  authStatus(force?: boolean): Promise<PriceReply<TradeAuthState>>;
  login(): Promise<PriceReply<TradeAuthState>>;
  logout(): Promise<PriceReply<TradeAuthState>>;
  // One message per click; busy: clicked again within 3 s; failed: the game lost focus before typing; invalid: text not allowed.
  whisper(text: string): Promise<'sent' | 'busy' | 'failed' | 'invalid'>;
  // The site's "Travel to Hideout" for instant buyout listings; needs the trade login. A used or expired token is
  // replaced by reading that listing again; code 'sold': it is no longer there. `price` is the one on screen: when the listing
  // has another one now, nothing is sent and it comes in `changed`, as in `fetch`.
  travel(token: string, id: string, queryId: string, price: { amount: number | null; currency: string | null }): Promise<PriceReply<{ success: boolean; changed?: unknown }>>;
  logUnmatched(list: { id: string; text: string }[]): void;
  // Memory only; `force` downloads now; `at` = download time.
  ninja(
    league: string,
    type: string,
    force?: boolean,
  ): Promise<
    PriceReply<{
      at: number;
      rates: Record<string, number>;
      primary: string;
      lines: Record<
        string,
        {
          name: string;
          // Uniques only: the item base and how many are listed.
          base?: string;
          listings?: number | null;
          value: number;
          change: number | null;
          volume: number | null;
          detailsId: string;
          image: string;
          spark: number[];
        }
      >;
      unpriced?: Record<string, { name: string; image: string }>;
    } | null>
  >;
  // Hourly Currency Exchange summary of the league (shape in web/economy/economy-history.ts, checked in main); null = not published yet.
  history(league: string, force?: boolean): Promise<PriceReply<unknown>>;
}

export interface ExiladoBridge {
  isElectron: boolean;
  config: {
    get(): Promise<Partial<AppConfig> | null>;
    // base: the config the change was made from, so a change another window saved meanwhile stays.
    set(cfg: AppConfig, base?: AppConfig): Promise<boolean>;
    onChanged(cb: (cfg: Partial<AppConfig>) => void): Unsub;
  };
  state: { get(): Promise<PersistedState | null>; set(data: PersistedState): Promise<boolean> };
  log: {
    onEvent(cb: (ev: LogEvent) => void): Unsub;
    status(): Promise<{ file: string | null }>;
    restart(): Promise<{ file: string | null }>;
    candidates(): Promise<{ file: string; mtime: number; size: number }[]>;
    // null when the log does not have the whole level.
    lastLevel(character: string): Promise<LastLevel | null>;
    // `problem`: why that file cannot be the game's log ('' = it can).
    pick(): Promise<{ file: string; problem: '' | 'name' | 'network' } | null>;
  };
  // keyCapture: a hotkey field waits for a key, so ESC goes to it instead of closing the Guide.
  env: { onUpdate(cb: (env: EnvInfo) => void): Unsub; keyCapture(on: boolean): void };
  // Brings the main window up for the end-of-session card (only once the game is closed).
  sessions: { reveal(): void };
  discord: {
    status(): Promise<DiscordStatus>;
    onStatus(cb: (status: DiscordStatus) => void): Unsub;
    setPresence(presence: DiscordPresence | null): void;
  };
  sessionStash: ExiladoSessionStashApi;
  stashSetup: ExiladoStashSetupApi;
  clipboard: { write(text: string): Promise<boolean> };
  files: {
    saveExport(fileName: string, content: string): Promise<string>;
    openExports(): Promise<string>;
    openItemLog(): Promise<boolean>;
    // Writes the support details in debug.log and opens its folder; false when the file is not there.
    openDebugLog(): Promise<boolean>;
    openExternal(url: string): Promise<boolean>;
  };
  channel: {
    get(): Promise<ChannelStatus | null>;
    refresh(): Promise<ChannelStatus | null>;
    onStatus(cb: (s: ChannelStatus) => void): Unsub;
  };
  obs: {
    status(): Promise<ObsStatus>;
    // The main window records its own DOM only while this holds.
    onAppView(cb: (on: boolean) => void): Unsub;
    onAppSnapshot(cb: () => void): Unsub;
    appEvent(payload: { base: string; event: unknown; error?: string }): void;
  };
  update: {
    get(): Promise<UpdateStatus | null>;
    check(): Promise<UpdateStatus>;
    install(): Promise<void>;
    onStatus(cb: (s: UpdateStatus) => void): Unsub;
  };
  macros: {
    onShow(cb: (rows: MacroRow[]) => void): Unsub;
    run(index: number): void;
    close(): void;
    size(height: number): void;
  };
  // The corner that changes an overlay's size; the main process knows which window asked.
  overlay: {
    // Where it was pressed, in page px.
    resizeStart(x: number, y: number): void;
    resizeReset(): void;
    // The size now (1 = 100%); null when it was let go.
    onResizing(cb: (size: number | null) => void): Unsub;
    // True: the corner goes on the left, there is no room on the right.
    onSide(cb: (left: boolean) => void): Unsub;
    askSide(): void;
  };
  layouts: {
    onShow(cb: (a: LayoutArea | null) => void): Unsub;
    onArea(cb: (a: LayoutArea | null) => void): Unsub;
    size(width: number, height: number): void;
    close(): void;
    dragStart(): void;
    dragEnd(): void;
    pin(pinned: boolean): void;
    resetPosition(): void;
  };
  regex: {
    onShow(cb: (p: QuickRegexPayload) => void): Unsub;
    onKey(cb: (key: string) => void): Unsub;
    pick(id: string, variant: number): void;
    close(): void;
    size(height: number): void;
  };
  item: {
    onShow(cb: (text: string) => void): Unsub;
    size(height: number): void;
    hide(): void;
    interactive(on: boolean): void;
    craftOfExile(text: string): void;
    openInSimulator(text: string): void;
    onOpenInSimulator(cb: (payload: { raw: string; at: number }) => void): Unsub;
  };
  compare: ExiladoCompareApi;
  pob: ExiladoPobApi;
  pob2: ExiladoPob2Api;

  // --- slot: anoints ---
  anoints: ExiladoAnointsApi;

  // --- slot: gems ---
  gems: ExiladoGemsApi;

  // --- slot: tree ---
  tree: ExiladoTreeApi;

  // --- slot: whiteboard ---
  whiteboard: ExiladoWhiteboardApi;

  // --- slot: stash ---
  stash: ExiladoStashApi;

  // --- slot: runes ---
  runes: ExiladoRunesApi;

  // --- slot: follow ---
  follow: ExiladoFollowApi;

  // --- slot: character ---
  character: ExiladoCharacterApi;

  // --- slot: live ---
  live: ExiladoLiveApi;

  // --- slot: castles ---
  castles: ExiladoCastlesApi;

  // --- slot: treq ---
  treq: ExiladoTradeRequestsApi;

  // --- slot: content ---
  content: ExiladoContentApi;

  // --- slot: services ---
  services: ExiladoServicesApi;

  // --- slot: patrimony ---
  patrimony: ExiladoPatrimonyApi;

  // --- slot: rewards ---
  rewardsScan: ExiladoRewardsScanApi;

  lootfilter: ExiladoLootfilterApi;
  pobTrader: ExiladoPobTraderApi;
  price: ExiladoPriceApi;
  widgets: {
    sendState(s: WidgetSnapshot): void;
    onState(cb: (s: WidgetSnapshot) => void): Unsub;
    ready(): void;
    onRequestState(cb: () => void): Unsub;
    command(cmd: WidgetCommand): void;
    onCommand(cb: (cmd: WidgetCommand) => void): Unsub;
    size(kind: WidgetKind, width: number, height: number): void;
    dragStart(kind: WidgetKind): void;
    dragEnd(kind: WidgetKind): void;
    resetPosition(kind: WidgetKind): void;
  };
  hud: {
    sendState(s: HudSnapshot): void;
    onState(cb: (s: HudSnapshot) => void): Unsub;
    ready(): void;
    onRequestState(cb: () => void): Unsub;
    command(cmd: HudCommand): void;
    onCommand(cb: (cmd: HudCommand) => void): Unsub;
    setRects(rects: { x: number; y: number; w: number; h: number }[]): void;
    dragStart(): void;
    dragEnd(): void;
    resetPosition(): void;
  };
}

export interface ChannelStatus {
  live: boolean;
  title: string;
  game: string;
  viewers: number;
}

// --- slot: anoints --- (Tools › Anoints)
export interface AnointSearchReply {
  ok: boolean;
  reason?: 'invalid' | 'busy' | 'copy-failed' | 'no-game' | 'app-only';
}

export interface ExiladoAnointsApi {
  // One click = one search (Ctrl+F, Ctrl+V).
  searchInGame(text: string): Promise<AnointSearchReply>;
}

// --- slot: gems --- (gemcutting + gem setup overlay, #/gems)
// `token` pairs the size reply.
export interface GemsShowPayload {
  mode: 'gem' | 'uncut';
  gem?: { name: string; support: boolean; level: number | null; lang: 'en' | 'pt' };
  uncut?: { type: 'skill' | 'support' | 'spirit'; level: number | null; lang: 'en' | 'pt' };
  token: number;
}

export interface ExiladoGemsApi {
  onShow(cb: (p: GemsShowPayload) => void): Unsub;
  onKey(cb: (key: string) => void): Unsub;
  // Page pixels; the overlay shows after the reply with the same token.
  size(width: number, height: number, token: number): void;
  // One click = one Ctrl+F + Ctrl+V.
  pick(search: string): void;
  close(): void;
  dragStart(): void;
  dragEnd(): void;
  pin(pinned: boolean): void;
  resetPosition(): void;
}

// --- slot: tree --- (passive tree overlay, #/tree)
export interface TreeShow {
  zoom: number;
  gameHeight: number;
}

export type TreeKey = 'prev' | 'next' | 'zoomIn' | 'zoomOut' | 'up' | 'down' | 'left' | 'right' | 'upFast' | 'downFast' | 'leftFast' | 'rightFast';

// Class start offset from the game centre in DIP.
export interface TreeViewPatch {
  pos?: { x: number; y: number } | null;
  scale?: number;
  opacity?: number;
  follow?: boolean;
  pinned?: boolean;
}

// dx/dy in DIP; end = the drag is over (save the place).
export interface TreePan {
  dx: number;
  dy: number;
  end: boolean;
}

export interface ExiladoTreeApi {
  onShow(cb: (s: TreeShow) => void): Unsub;
  onKey(cb: (k: TreeKey) => void): Unsub;
  // Only the cursor and the left button state are read (main/src/windowing/tree-pan.cjs).
  onPan(cb: (p: TreePan) => void): Unsub;
  // Page px: the mouse is released only over them; every other click goes to the game.
  setRects(rects: { x: number; y: number; w: number; h: number }[]): void;
  saveView(v: TreeViewPatch): void;
  close(): void;
  resetPosition(): void;
}

// --- slot: whiteboard --- (drawing over the game, #/whiteboard)
export type WhiteboardKey = 'undo' | 'redo';

// play = clicks go to the game except on the toolbar.
export interface WhiteboardMode {
  play: boolean;
}

// medalAt = toolbar place as a fraction of the screen (0..1).
export interface WhiteboardPrefs {
  color?: string;
  width?: number;
  medalAt?: { x: number; y: number } | null;
  collapsed?: boolean;
}

export interface ExiladoWhiteboardApi {
  onShow(cb: (m: WhiteboardMode) => void): Unsub;
  onMode(cb: (m: WhiteboardMode) => void): Unsub;
  // Only read while drawing, never taken from the game.
  onKey(cb: (k: WhiteboardKey) => void): Unsub;
  setMode(play: boolean): void;
  // Page px: in play mode the mouse is taken only over them.
  setRects(rects: { x: number; y: number; w: number; h: number }[]): void;
  savePrefs(prefs: WhiteboardPrefs): void;
  resetPosition(): void;
  // Saved in the Pictures folder; name = file name only.
  savePng(dataUrl: string): Promise<{ ok: boolean; name?: string }>;
  close(): void;
}

// --- slot: stash --- (stash prices overlay, #/stash-prices)
// Physical pixels of the game window's inside; game = false: no game window, the screen.
export interface StashShow {
  clientW: number;
  clientH: number;
  game: boolean;
  // Physical px of the black bar on a screen wider than 21:9 (the stash panel starts after it).
  bandX?: number;
}
// In the page's CSS px.
export interface StashRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface ExiladoStashApi {
  onShow(cb: (s: StashShow) => void): Unsub;
  // strip: the mouse is released over them; follow: a click on the game's rune sub-tab buttons switches the tab too.
  rects(rects: { strip: StashRect[]; follow: (StashRect & { tab: string })[] }): void;
  setTab(tab: string): void;
}

// --- slot: follow --- (followed build: the Minha build tab, the Alt+B card #/follow and the stage notice #/notice)
export type FollowErrorCode = 'empty' | 'unsupported' | 'network' | 'blocked' | 'not-found' | 'invalid' | 'cancelled' | 'wait' | 'no-pob' | 'not-saved';
export type FollowReply<T> = { ok: true; data: T } | { ok: false; code: FollowErrorCode; error: string };

export type FollowSiteBuild = Pick<FollowBuild, 'id' | 'name' | 'className' | 'ascendancy' | 'importedAt'> & { kind: FollowBuild['source']['kind'] };

// What the main window sends to the Alt+B card: the whole build so Q/E can browse, plus the stage for the current level.
export interface FollowCardState {
  build: FollowBuild | null;
  // Stage on screen (the one picked in Minha build, else the level's); Alt+B and Alt+T open on it.
  current: number;
  level: number | null;
  // Start level of each stage (null = unknown), same order as build.stages.
  starts: (number | null)[];
  // The stage each one is compared with (-1 = none), same order as build.stages.
  bases: number[];
  // Stage the character is at (level and act entered; -1 = none yet); missing in older states: worked out from the levels.
  here?: number;
}

// Shown for a few seconds when a level-up enters a new stage.
export interface FollowNotice {
  buildName: string;
  stageTitle: string;
  level: number;
  addedGems: string[];
  removedGems: string[];
  addedNodes: number;
  // Gem whose art leads the notice (first new skill gem, else the first gem of the stage).
  iconGem: string;
  // Level range of the stage (to = null on the last stage).
  fromLevel: number;
  toLevel: number | null;
  groups: FollowNoticeGroup[];
}

export interface FollowNoticeGroup {
  skill: string;
  isNew: boolean;
  supports: string[];
}

export type CharacterImportResult =
  // link = poe.ninja character it came from ('' = pasted or from a file); changed = not the one already saved.
  | { ok: true; xmlPath: string; meta: { level: number | null; className: string; ascendancy: string }; link: string; changed: boolean }
  | { ok: false; code: 'not-pob' | 'empty' | 'fetch' | 'not-found' | 'invalid' | 'file' | 'disk' | 'wait' | 'cancelled' };

export interface ExiladoCharacterApi {
  // Main window. input = PoB2 code, PoB2 paste link or poe.ninja character; saved as pob-builds/character.xml.
  import(input: string): Promise<CharacterImportResult>;
  // Main window, Update button: the saved poe.ninja character read again (30 s between clicks).
  refresh(): Promise<CharacterImportResult>;
  // Main window. Asks for a PoB2 .xml file and copies it to the same place.
  openFile(): Promise<CharacterImportResult>;
  // Main window. Items, gems and tree active in the pasted PoB, as one stage; null without a readable character.
  // Item set and tree picked in the app; empty = the ones active in the file.
  stage(itemSetId?: string, treeSetId?: string): Promise<CharacterStage | null>;
}

export interface ExiladoFollowApi {
  // Main window. input = PoB code or a link (pobb.in, poe.ninja, Maxroll, Mobalytics, poe2db, pastebin, rentry); saves it and makes it the followed build.
  import(input: string): Promise<FollowReply<FollowBuild>>;
  active(): Promise<FollowReply<FollowBuild | null>>;
  // Main window, Update button: the build read again from its link (30 s between clicks). changed = the site had a newer build.
  refresh(): Promise<FollowReply<{ build: FollowBuild; changed: boolean }>>;
  setStageLevel(stageId: string, level: number | null): Promise<FollowReply<FollowBuild>>;
  // Main window: skip a stage (a branch the player does not take) or bring it back.
  setStageSkip(stageId: string, skipped: boolean): Promise<FollowReply<FollowBuild>>;
  // Upgrader › Minhas builds: follows that build (it is the same build in both places).
  fromProfile(profileId: string): Promise<FollowReply<FollowBuild>>;
  // Main window, saved builds: the ones that came without a PoB (site guides), most recent first.
  siteBuilds(): Promise<FollowReply<FollowSiteBuild[]>>;
  useSiteBuild(id: string): Promise<FollowReply<FollowBuild>>;
  removeSiteBuild(id: string): Promise<FollowReply<void>>;
  stop(): Promise<void>;
  onChanged(cb: (build: FollowBuild | null) => void): Unsub;
  publish(state: FollowCardState): void;
  notify(notice: FollowNotice): void;
  // Q/E on the Alt+B card moved to this stage (index among the stages not skipped).
  onViewed(cb: (index: number) => void): Unsub;
  // #/follow card
  onState(cb: (state: FollowCardState) => void): Unsub;
  // Page pixels (the window is this times the overlay zoom).
  size(width: number, height: number): void;
  close(): void;
  dragStart(): void;
  dragEnd(): void;
  pin(pinned: boolean): void;
  resetPosition(): void;
  // #/notice
  onNotice(cb: (notice: FollowNotice) => void): Unsub;
  noticeSize(width: number, height: number): void;
}

// --- slot: runes --- (runeshape rewards price panel, #/runes)
export interface ExiladoRunesApi {
  onShow(cb: (payload: null) => void): Unsub;
  // Page pixels (the window is this times the overlay zoom).
  size(width: number, height: number): void;
  close(): void;
  dragStart(): void;
  dragEnd(): void;
  pin(pinned: boolean): void;
  resetPosition(): void;
  // False when Windows refused.
  focus(): Promise<boolean>;
  blur(): void;
}

// --- slot: rewards --- (Ritual / Well of Souls / Remnant reading, #/rewards)
// Box in pixels of the captured game picture (imgW x imgH).
export interface RewardsScanLine {
  t: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface RewardsScanItem {
  // Lower-case name from the app's icon list ('' = not recognised); cat = poe.ninja page in lower case, or 'unique'.
  name: string;
  cat: string;
  score: number;
  x: number;
  y: number;
  size: number;
  // Bigger than one cell (size = one cell).
  w?: number;
  h?: number;
  // The app's own picture of a unique.
  art?: string;
}
export interface RewardsScanPicture {
  w: number;
  h: number;
  cols: number;
  rows: number;
  bgra: Uint8Array;
}
export interface RewardsScanSlot {
  w: number;
  h: number;
  bgra: Uint8Array;
}
export interface RewardsScanPayload {
  at: number;
  // none = none of the three windows is open; progress = still reading (step).
  kind: 'ritual' | 'well' | 'remnant' | 'none' | 'error' | 'progress';
  error: string;
  imgW: number;
  imgH: number;
  // How far a wide screen moves the game's window to the right in the picture.
  left?: number;
  // Well: its options; Remnant: the reward list.
  lines: RewardsScanLine[];
  items: RewardsScanItem[];
  // Ritual: where its reward grid is.
  grid?: { x: number; y: number; cell: number; cols: number; rows: number };
  // Ritual: its grid made small, for naming the uniques.
  picture?: RewardsScanPicture;
  // Well: the window title and the picture of the item in it.
  header?: RewardsScanLine;
  slot?: RewardsScanSlot | null;
  // Well: the item's text, when the key was pressed with the mouse on it ('' = no hidden modifier came).
  item?: string;
  step?: RewardsScanStep;
  // The key was pressed again while reading.
  busy?: boolean;
}
export type RewardsScanStep = 'read' | 'items' | 'tiers';
export interface ExiladoRewardsScanApi {
  onShow(cb: (payload: RewardsScanPayload) => void): Unsub;
  onClosed(cb: () => void): Unsub;
  // The last payload is on screen.
  painted(): void;
  close(): void;
}

// --- slot: live --- (live search: Ferramentas › Busca ao vivo, the price check button and the card #/live-card)
export type LiveStatus = 'connecting' | 'live' | 'retrying' | 'paused';
// time = the hour ended, game = the game closed, login = trade login missing or refused, failed = the site kept closing the connection,
// limit = the site is limiting or refusing requests for a while,
// saved = read back from disk at start-up (off until the player turns it on).
export type LivePauseReason = '' | 'time' | 'game' | 'login' | 'failed' | 'limit' | 'saved';
export type LiveCurrency = 'exalted' | 'divine' | 'chaos';

export interface LiveSearchInfo {
  id: string;
  name: string;
  league: string;
  searchId: string;
  url: string;
  status: LiveStatus;
  reason: LivePauseReason;
  // 0 while paused.
  expiresAt: number;
  // Its league is over: "Turn all on" leaves it out.
  ended?: boolean;
  // The site's limit is used up: new listings are lost until then (0 = not waiting).
  heldUntil: number;
  found: number;
  maxPrice: { amount: number; currency: LiveCurrency; text?: string; image?: string } | null;
}

export interface LiveListing {
  key: string;
  searchId: string;
  searchName: string;
  at: number;
  name: string;
  typeLine: string;
  rarity: string;
  icon: string;
  ilvl: number;
  // text and image: the currency's name and picture (empty when the site data is not loaded).
  price: { amount: number; currency: string; text: string; image: string } | null;
  online: boolean;
  // When the hideout invite ends (0 = no travel); a click after that reads the listing again.
  tokenExp: number;
  canTravel: boolean;
  canWhisper: boolean;
  // The listing's item as the trade site sent it (name, properties, mods), for the hover tooltip.
  item?: Record<string, unknown>;
}

export interface LiveState {
  searches: LiveSearchInfo[];
  found: LiveListing[];
  // max = turned on at the same time; maxSaved = kept on the list, on or off.
  max: number;
  maxSaved: number;
  runMs: number;
  warnMs: number;
  // The saved searches could not be written to disk (they still run this session).
  saveFailed?: boolean;
}

export interface LiveWarning {
  id: string;
  name: string;
  expiresAt: number;
  // Why the site stopped it; '' = still on, about to pause.
  reason: LivePauseReason;
}

export interface LiveCardState {
  searches: LiveSearchInfo[];
  rows: LiveListing[];
  // Listings that did not fit on the card.
  more: number;
  warnings: LiveWarning[];
  sound: boolean;
  volume: number;
  // Opened by its key: the list of searches shows too.
  panel: boolean;
  // A new listing just arrived: play the sound.
  ding: boolean;
}

export interface ExiladoLiveApi {
  state(): Promise<PriceReply<LiveState>>;
  addLink(url: string, name: string): Promise<PriceReply<LiveState>>;
  // query = the price check search with the maximum price already in it.
  addQuery(league: string, query: unknown, name: string, maxPrice: { amount: number; currency: LiveCurrency }): Promise<PriceReply<LiveState>>;
  renew(id: string): Promise<PriceReply<LiveState>>;
  // Turns on a saved search that is off (start) or as many as fit (startAll).
  start(id: string): Promise<PriceReply<LiveState>>;
  startAll(): Promise<PriceReply<LiveState>>;
  // Turns it off; it stays on the list.
  stop(id: string): Promise<PriceReply<LiveState>>;
  remove(id: string): Promise<PriceReply<LiveState>>;
  clearFound(): Promise<PriceReply<LiveState>>;
  travel(key: string): Promise<PriceReply<{ success: boolean }>>;
  whisper(key: string): Promise<PriceReply<boolean>>;
  dismiss(key: string): void;
  openTab(): void;
  onState(cb: (state: LiveState) => void): Unsub;
  // #/live-card
  onCard(cb: (state: LiveCardState) => void): Unsub;
  // Page pixels (the window is this times the overlay zoom).
  size(width: number, height: number): void;
  close(): void;
  dragStart(): void;
  dragEnd(): void;
  pin(pinned: boolean): void;
  // Item tooltip beside the card (null = mouse left the row). rowTop in page pixels.
  tip(item: unknown, rowTop: number): void;
}

// --- slot: castles --- (faction war of the Conquerors of Wraeclast league: tab /castelos, card #/castles-card, Windows notification)
export type CastleFaction = 'Ezomyte' | 'Maraketh' | 'Karui';
// no-war = the league has no castle war (HTTP 404): the tab button hides itself.
export type CastlesStatus = 'idle' | 'loading' | 'ok' | 'no-war' | 'error';

export interface Castle {
  // Official index: adjacent lists use it, and the API skips some numbers (79 was missing on 17/12/2026).
  index: number;
  // Official name, '' while it is not known (the API does not send it).
  name: string;
  x: number;
  y: number;
  // ISO 8601 UTC.
  captured: string;
  faction: CastleFaction;
  account: string;
  // 0..1
  strength: number;
  commanders: number;
  adjacent: number[];
  // Flag names the API sent with a truthy value (format still unknown on 17/12/2026: kept as they come).
  flags: string[];
  underAttack: boolean;
  bloodMoon: boolean;
}

export type CastleEventKind = 'captured' | 'lost' | 'attacked' | 'destroyed';

export interface CastleEvent {
  at: number;
  kind: CastleEventKind;
  index: number;
  // New owner's faction (attacked: the current owner; destroyed: the last one).
  faction: CastleFaction;
  previousFaction?: CastleFaction;
  account: string;
  // The player's own castle (from config.castles.account).
  mine: boolean;
}

export interface CastlesState {
  status: CastlesStatus;
  league: string;
  // Leagues that answered with a castle war (for the league picker).
  leagues: string[];
  // meta.last_update from the API (ISO), '' when unknown.
  updatedAt: string;
  fetchedAt: number;
  // When the next check happens (0 = not scheduled).
  nextAt: number;
  // When the Update button works again (0 = now).
  readyAt: number;
  castles: Castle[];
  // Out of the war: nobody holds them.
  destroyed: { index: number; name: string; x: number; y: number }[];
  // Newest first; only what the app saw (since it opened, plus today's saved history).
  events: CastleEvent[];
  // Castles per faction at the start of the local day (for "+3 today"); null before the first day snapshot.
  dayStart: Record<CastleFaction, number> | null;
  account: string;
  // The league had a war in an earlier run (saved history): the tab button shows before the first answer.
  known?: boolean;
  // Friendly error text, already in the interface language.
  error?: string;
}

// Who held each castle when the history began and every new owner since then. faction null = destroyed. Times in ms.
export interface CastleWarHistory {
  league: string;
  start: number;
  updated: number;
  places: { index: number; x: number; y: number }[];
  base: { index: number; faction: CastleFaction | null; account: string; captured: number }[];
  changes: { at: number; index: number; faction: CastleFaction | null; account: string }[];
}

// none = no history saved for this league yet; error = could not read now (history = the last good one, if any).
export interface CastleWarReply {
  status: 'ok' | 'none' | 'error';
  history: CastleWarHistory | null;
}

export interface CastlesCardState {
  status: CastlesStatus;
  counts: Record<CastleFaction, number>;
  account: string;
  mine: { index: number; name: string; faction: CastleFaction; underAttack: boolean; safe: boolean }[];
}

// --- slot: treq --- (trade requests read from the Client.txt: card #/trade-requests-card)
export type TradeRequestAction = 'invite' | 'wait' | 'trade' | 'thanks' | 'kick' | 'sold';
export interface TradeRequest {
  id: string;
  kind: 'item' | 'bulk';
  // Whisper language; checked = false while the shape was never seen in a real PoE 2 line.
  lang: 'en' | 'pt';
  checked: boolean;
  player: string;
  guild: string;
  item: string;
  priceText: string;
  price: { amount: number; currency: string } | null;
  league: string;
  tab: string;
  left: number | null;
  top: number | null;
  note: string;
  at: number;
}
export interface TradeRequestsCard {
  requests: TradeRequest[];
  sound: boolean;
  ding: boolean;
}
export interface ExiladoTradeRequestsApi {
  // One click = one chat line; error 'no-game' | 'busy' | 'failed' | 'gone' | 'invalid'.
  act(id: string, action: TradeRequestAction): Promise<{ ok: boolean; error?: string }>;
  onCard(cb: (card: TradeRequestsCard) => void): Unsub;
  size(width: number, height: number): void;
  close(): void;
  dragStart(): void;
  dragEnd(): void;
  pin(pinned: boolean): void;
  // The seller's own listing, read once per request; error 'account' | 'not-found' | 'failed' | 'gone' | 'invalid'.
  item(id: string): Promise<{ ok: boolean; item?: unknown; error?: string }>;
  // Item box beside the card (same window as the price check's); null closes it.
  tip(item: unknown | null, rowTop: number): void;
}

export interface ExiladoCastlesApi {
  state(): Promise<CastlesState>;
  // Button "update now": still never more than once a minute.
  refresh(): Promise<CastlesState>;
  setLeague(league: string): Promise<CastlesState>;
  // War report: read when it opens, or with force on Refresh (at most once a minute).
  war(league: string, force?: boolean): Promise<CastleWarReply>;
  // The tab is open (true) or closed (false): checks only run while something needs them.
  watch(on: boolean): void;
  onState(cb: (state: CastlesState) => void): Unsub;
  // #/castles-card
  onCard(cb: (state: CastlesCardState) => void): Unsub;
  size(width: number, height: number): void;
  close(): void;
  dragStart(): void;
  dragEnd(): void;
  pin(pinned: boolean): void;
  openTab(): void;
}

// --- slot: content --- (guides and builds of creators: public list from GitHub; sending and approving through the Services Worker)
export type ContentKind = 'guide' | 'build';
export type ContentLanguage = 'pt-BR' | 'en';
// Images are named by the SHA-256 of the file.
export type ContentBlock =
  | { t: 'p' | 'h'; text: string }
  | { t: 'callout'; kind: 'good' | 'bad' | 'info' | 'warn'; text: string }
  | { t: 'table'; head: string[]; rows: string[][] }
  // patternPt: '' = there is no search in Portuguese yet.
  | { t: 'code'; label: string; pattern: string; patternPt?: string; note?: string }
  | { t: 'image'; src: string; alt?: string; caption?: string }
  | { t: 'links'; items: { label: string; url: string }[] }
  | { t: 'video'; url: string; title: string; thumb?: string; meta?: string; label?: string }
  // Not offered by the editor; it keeps the ones a guide already has.
  | { t: 'rarity'; items: { cls: ContentRarity; name: string; desc: string }[] }
  | { t: 'cur'; items: { cur: string; name: string; desc: string }[] }
  | { t: 'flow'; before: ContentItemCard; cur: string; curName: string; after: ContentItemCard; note: string }
  | { t: 'tree' }
  | { t: 'goto'; label: string; route: string };
export type ContentRarity = 'normal' | 'magic' | 'rare' | 'unique';
export interface ContentItemCard {
  name: string;
  rarity: ContentRarity;
  mods: string[];
  empty?: string;
}
export interface ContentChapter {
  id?: string;
  title: string;
  intro?: string;
  blocks: ContentBlock[];
}
// Only the author of the app sends this: a fixed address, the place in the list and another person's credit.
export interface ContentOwn {
  id: string;
  order: number;
  by: { id: string; name: string; twitch: string; youtube: string; mobalytics: string; maxroll: string };
}
export interface GuideText {
  title: string;
  desc: string;
  about: ContentBlock[];
  chapters: ContentChapter[];
}
export interface GuideContent extends GuideText {
  kind: 'guide';
  lang: ContentLanguage;
  category: string;
  level: string;
  cover: string;
  // The same guide in the other language.
  other?: GuideText;
  own?: ContentOwn & { readMin: number };
}
export interface BuildDetails {
  league?: string;
  playstyle?: string;
  damage?: string;
  difficulty?: string;
}
export interface BuildContent {
  kind: 'build';
  lang: ContentLanguage;
  name: string;
  class: string;
  ascendancy: string;
  skill: string;
  summary: string;
  purposes: string[];
  links: { url: string; type?: string; label?: string; labelOther?: string }[];
  other?: { summary: string; difficulty?: string };
  own?: ContentOwn & BuildDetails & { languages: ContentLanguage[] };
}
export type Content = GuideContent | BuildContent;

export interface PublicCreator {
  id: string;
  name: string;
  twitch: string;
  youtube: string;
  mobalytics: string;
  maxroll: string;
  partner: boolean;
}
export interface PublicGuide {
  id: string;
  creator: string;
  lang: ContentLanguage;
  at: number;
  title: string;
  category: string;
  level: string;
  desc: string;
  cover: string;
  readMin: number;
  chapters: string[];
  hash: string;
  other?: { title: string; desc: string; chapters: string[] };
  order?: number;
}
export interface PublicBuild extends Omit<BuildContent, 'kind'> {
  id: string;
  creator: string;
  at: number;
}
export interface PublicContent {
  // false: this copy of the app has no key to check the content with.
  enabled: boolean;
  // The list is the last one saved on this computer.
  offline: boolean;
  // When it was last read from GitHub; 0 = not since the app was opened.
  readAt: number;
  creators: PublicCreator[];
  // Taken down by the author: the copy inside the app does not show either.
  gone: string[];
  guides: PublicGuide[];
  builds: PublicBuild[];
}

// clear: nothing waiting (what is on the air is the last version).
export type SubmissionState = 'pending' | 'returned' | 'clear';
export interface Submission {
  id: number;
  kind: ContentKind;
  title: string;
  state: SubmissionState;
  // Of the version sent: approving says which one was read.
  hash: string;
  note: string;
  live: boolean;
  liveAt: number | null;
  updatedAt: number;
}
export interface SubmissionsHome {
  role: 'owner' | 'partner' | 'community' | 'none';
  name: string;
  items: Submission[];
  // Owner only: how many wait for approval.
  waiting: number;
}
export interface QueuedSubmission extends Submission {
  message: string;
  // Until when the confirmation on Discord is worth; 0 = not asked.
  askedUntil: number;
  by: { name: string; discord: string; partner: boolean; since: number; published: number };
}
export interface LiveSubmission {
  id: number;
  kind: ContentKind;
  title: string;
  liveAt: number;
  by: string;
}
export interface OpenedSubmission {
  item: Submission & { message: string };
  body: Content;
  // The version on the air, when this one is different.
  live: Content | null;
  images: { hash: string; data: string }[];
}
export interface SubmissionDraft {
  // null = new.
  id: number | null;
  body: Content;
  // WebP in base64.
  images: { hash: string; data: string }[];
  message: string;
}
export interface BuildLinkInfo {
  url: string;
  name: string;
  className: string;
  ascendancy: string;
}

export interface ExiladoContentApi {
  list(force?: boolean): Promise<ServicesReply<PublicContent>>;
  // null: not in the repository any more (changed or taken down).
  guide(hash: string): Promise<ServicesReply<GuideContent | null>>;
  // data URL.
  image(hash: string): Promise<ServicesReply<string | null>>;
  home(): Promise<ServicesReply<SubmissionsHome>>;
  // sync: if what is live has already reached the public list.
  queue(): Promise<ServicesReply<{ items: QueuedSubmission[]; live: LiveSubmission[]; sync?: 'done' | 'busy' | 'failed' }>>;
  open(id: number): Promise<ServicesReply<OpenedSubmission>>;
  // '' = ready to send; else the first field to fix ("title", "block:2:5"...).
  check(body: Content): Promise<string>;
  send(draft: SubmissionDraft): Promise<ServicesReply<{ id: number }>>;
  readLink(url: string): Promise<ServicesReply<BuildLinkInfo>>;
  withdraw(id: number): Promise<ServicesReply<true>>;
  // late: it left the list, but GitHub did not answer and the players still see it.
  takeDown(id: number): Promise<ServicesReply<{ late: boolean }>>;
  giveBack(id: number, hash: string, note: string): Promise<ServicesReply<true>>;
  // Only asks: publishing needs the owner's click on Discord.
  approve(id: number, hash: string): Promise<ServicesReply<{ until: number }>>;
}

// --- slot: services --- (tab /servicos: community services and bulk market; data from the Services Worker, sign-in with Discord)
// service = a carry/help offer; sell = items in bulk, priced per unit.
export type ServiceKind = 'service' | 'sell';
export type ServiceCategory = 'ascendancy' | 'boss' | 'atlas' | 'maps' | 'campaign' | 'craft' | 'other';
export type BulkCategory = 'abyss' | 'gold' | 'bases' | 'expedition' | 'relic' | 'fragment' | 'gem' | 'tablet' | 'trial' | 'waystone' | 'other';
export type ServiceType = ServiceCategory | BulkCategory;
export type ServiceCurrency = 'exalted' | 'chaos' | 'divine' | 'mirror';
export type ServiceEta = '15m' | '30m' | '1h' | 'deal';
export type ServiceRepTier = 'none' | 'bronze' | 'silver' | 'gold' | 'platinum';
export type ServicesErrorCode =
  | 'bad_input'
  | 'text'
  | 'login'
  | 'banned'
  | 'not_found'
  | 'taken'
  | 'limit'
  | 'full_service'
  | 'full_sell'
  | 'too_soon'
  | 'not_verified'
  | 'self'
  | 'already'
  | 'server'
  | 'offline'
  | 'logout'
  | 'focus'
  | 'busy'
  | 'failed'
  | 'cancelled'
  | 'closed'
  | 'owner'
  | 'changed'
  | 'full_content'
  | 'discord'
  | 'link';
// error: friendly text, already in the interface language.
export type ServicesReply<T> = { ok: true; data: T } | { ok: false; code: ServicesErrorCode; error: string };

export interface ServiceRep {
  // Vouches with 4 or 5 stars.
  count: number;
  // Only with 3 vouches or more.
  average: number | null;
  tier: ServiceRepTier;
  // Everyone who rated; null when the server does not say.
  total: number | null;
}

export interface ServiceUser {
  id: string;
  // Discord name.
  name: string;
}

export interface ServiceLink {
  id: number;
  character: string;
  account: string;
  league: string;
  verified: boolean;
  verifiedAt: number | null;
}

// Declared hours, in the poster's time: days = 7-bit mask (bit 0 = Sunday); toMin < fromMin goes past midnight; tz = minutes east of UTC.
export interface ServiceSchedule {
  days: number;
  fromMin: number;
  toMin: number;
  tz: number;
}

export interface ServiceItem {
  id: number;
  kind: ServiceKind;
  type: ServiceType;
  title: string;
  // Service price, or price per unit in bulk.
  amount: number;
  currency: ServiceCurrency;
  // Bulk only (null on services).
  qty: number | null;
  minQty: number | null;
  // Services only.
  eta: ServiceEta | null;
  needs: string;
  // null = hours not given (posted from Discord).
  schedule: ServiceSchedule | null;
  details: string;
  league: string;
  character: string;
  verified: boolean;
  owner: ServiceUser;
  rep: ServiceRep;
  createdAt: number;
  expiresAt: number;
}

export interface ServiceRequest {
  id: number;
  serviceId: number | null;
  character: string;
  title: string;
  qty: number | null;
  // A service or a market purchase; null when the server does not say.
  kind: 'service' | 'sale' | null;
  createdAt: number;
  canVouch: boolean;
  vouched: boolean;
  // Rated in the last 24 hours, on this or another request: the server refuses another rating.
  ratedSeller: boolean;
}

// A purchase not rated yet, kept on this computer.
export interface VouchReminder {
  id: number;
  character: string;
  title: string;
  // Category of the listing; '' when it was asked on Discord.
  type: string;
  askedAt: number;
  // The server refuses a rating before `from` and after `until`.
  from: number;
  until: number;
}

export interface ServicesList {
  services: ServiceItem[];
  at: number;
}

export interface ServicesMe {
  loggedIn: boolean;
  user: ServiceUser | null;
  links: ServiceLink[];
  services: ServiceItem[];
  rep: ServiceRep | null;
  verifyUrl: string | null;
}

export interface ServiceDraft {
  linkId: number;
  kind: ServiceKind;
  type: ServiceType;
  title: string;
  amount: number;
  currency: ServiceCurrency;
  qty?: number;
  minQty?: number;
  eta?: ServiceEta;
  needs?: string;
  days: number;
  fromMin: number;
  toMin: number;
  tz: number;
  details: string;
}

export interface ServiceRequestResult {
  sent: boolean;
  copied: boolean;
  // Saved on the server (only when signed in).
  recorded: boolean;
}

export interface ExiladoServicesApi {
  // Kept for 60 s unless force.
  list(league: string, kind: ServiceKind, force?: boolean): Promise<ServicesReply<ServicesList>>;
  me(): Promise<ServicesReply<ServicesMe>>;
  // null here and below: it worked, but the account (or the history) could not be read right after.
  login(): Promise<ServicesReply<ServicesMe | null>>;
  // `anyway`: signs out on this computer even when the server does not confirm.
  logout(anyway?: boolean): Promise<ServicesReply<ServicesMe>>;
  addLink(character: string, account: string, league: string): Promise<ServicesReply<ServicesMe | null>>;
  removeLink(id: number): Promise<ServicesReply<ServicesMe | null>>;
  create(draft: ServiceDraft): Promise<ServicesReply<ServicesMe | null>>;
  remove(id: number): Promise<ServicesReply<ServicesMe | null>>;
  // Seven more days from now.
  renew(id: number): Promise<ServicesReply<ServicesMe | null>>;
  // whisper: typed in the game chat (PoE2 must be in front); copy: whisper text to the clipboard. qty: bulk only.
  request(serviceId: number, mode: 'whisper' | 'copy', qty?: number): Promise<ServicesReply<ServiceRequestResult>>;
  requests(): Promise<ServicesReply<ServiceRequest[]>>;
  vouch(requestId: number, stars: number, text: string): Promise<ServicesReply<ServiceRequest[] | null>>;
  // Kept locally: reading them never calls the server.
  reminders(): Promise<VouchReminder[]>;
  onReminders(cb: (list: VouchReminder[]) => void): Unsub;
  dismissReminder(id: number): Promise<void>;
  rateReminder(id: number, stars: number, text: string): Promise<ServicesReply<true>>;
}

// --- slot: session stash --- (gain of a play session: public tabs read on their own while the game is open)
export interface StashItem {
  name: string;
  // web.poecdn.com only ('' when the site sent none).
  icon: string;
  qty: number;
  // Divine per unit; null = no price found.
  price: number | null;
  tab: string;
}

export interface StashSnapshot {
  at: number;
  trigger: 'open' | 'timer' | 'close' | 'click';
  league: string;
  account: string;
  // Exalted per Divine (0 = unknown).
  exPerDiv: number;
  // Had tabs set up for the app.
  tracked?: boolean;
  // Of those, the known ones with nothing in them.
  empty?: string[];
  // The stash has more items than one reading reaches.
  approx: boolean;
  items: StashItem[];
}


export interface SessionStashState {
  account: string;
  reading: boolean;
  // Last whole reading of this account.
  last: StashSnapshot | null;
  // Why the last try did not end ('' = it did).
  problem: '' | 'wait' | 'login' | 'blocked' | 'error' | 'prices';
  noTabs: boolean;
  // When Update may be clicked again (0 = now).
  readyAt: number;
}

export interface ExiladoSessionStashApi {
  state(): Promise<SessionStashState>;
  refresh(): Promise<{ code: string; state: SessionStashState }>;
  onUpdate(cb: (s: SessionStashState) => void): Unsub;
}

// "Set up stashes" card over the game (#/stash-setup-card).
export type StashSetupAction = 'copy' | 'next' | 'skip' | 'prev' | 'check' | 'fix' | 'done' | 'close';
export interface StashSetupCard {
  // travel = waits for the area change; check = asks the site; result = what the site listed.
  phase: 'step' | 'travel' | 'check' | 'result';
  index: number;
  copied: boolean;
  problem: { code: string; retry: number } | null;
  stashes: { name: string; code: string; status: '' | 'found' | 'skipped' }[];
}
export interface ExiladoStashSetupApi {
  open(): Promise<{ ok: boolean; error?: 'account' | 'no-game' }>;
  // The same steps for the Stash Tracker screen; null = no setup under way.
  state(): Promise<StashSetupCard | null>;
  onState(cb: (card: StashSetupCard | null) => void): Unsub;
  act(action: StashSetupAction): void;
  onCard(cb: (card: StashSetupCard) => void): Unsub;
  size(width: number, height: number): void;
  dragStart(): void;
  dragEnd(): void;
}

// --- slot: patrimony --- (tab /patrimonio: value of the player's public stash tabs, read only on the Update click)
export interface PatrimonyItem {
  name: string;
  base: string;
  // web.poecdn.com or assets.poe.ninja ('' when there is none).
  icon: string;
  qty: number;
  // Divine per unit, kept from the reading; null = no price found.
  price: number | null;
  tab: string;
  // poe.ninja page the price came from ('Currency', 'Essences'...), 'unique', or '' with no price.
  kind: string;
  unique: boolean;
}

export interface PatrimonyPoint {
  at: number;
  // Total of the checked tabs at that time, in Divine.
  div: number;
  // Value of every tab, unchecked ones included; missing in old points.
  tabs?: [string, number][];
  // Listings with a price that the reading could not reach; missing = none.
  missed?: number;
}

export interface PatrimonySaved {
  league: string;
  account: string;
  at: number;
  pricesAt: number;
  // Exalted per Divine at the reading (0 = unknown).
  exPerDiv: number;
  // Items the reading could not reach (request cap or the 100-per-search limit).
  unread: number;
  capped: boolean;
  // Had tabs set up for the app.
  tracked?: boolean;
  // Set when the reading stopped early on a site error, or when prices it needed did not come ('prices'); what was read is kept, with no chart point.
  partial: { code: 'wait' | 'login' | 'blocked' | 'error' | 'prices'; retry: number } | null;
  items: PatrimonyItem[];
  // Unchecked tabs (left out of the value).
  off: string[];
  // One point per update, oldest first.
  history: PatrimonyPoint[];
}

export interface PatrimonyProgress {
  // 'done' = the reading ended (ok or not): read state() again.
  stage: 'prices' | 'search' | 'fetch' | 'done';
  // Search step: 'tracked' (tabs set up for the app) or the search's id.
  cat: string;
  step: number;
  steps: number;
  items: number;
  itemsTotal: number;
  etaS: number;
  // On 'done': why the reading stopped.
  failure?: Extract<PatrimonyResult, { ok: false }> | null;
}

export interface PatrimonyState {
  account: string;
  league: string;
  reading: boolean;
  progress: PatrimonyProgress | null;
  saved: PatrimonySaved | null;
  // The last reading of this account found no public tab with items ("saved" may still hold an older one).
  noTabs: boolean;
  // When Update may be clicked again (0 = now): one reading every 30 min.
  readyAt: number;
}

export type PatrimonyErrorCode = 'account' | 'busy' | 'cooldown' | 'cancelled' | 'wait' | 'login' | 'blocked' | 'error' | 'offline' | 'prices';
export type PatrimonyResult = { ok: true; data: PatrimonyState } | { ok: false; code: PatrimonyErrorCode; error: string; retry?: number; data: PatrimonyState };

export interface ExiladoPatrimonyApi {
  state(): Promise<PatrimonyState>;
  // Only on the player's click: never runs on its own.
  refresh(): Promise<PatrimonyResult>;
  cancel(): void;
  setTabs(off: string[]): Promise<PatrimonyState>;
  onProgress(cb: (p: PatrimonyProgress) => void): Unsub;
}
