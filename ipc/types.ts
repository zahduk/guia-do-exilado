// Contract between the main process (window.exilado, see main/src/preload.cjs) and the interface.
import type {
  AppConfig,
  EnvInfo,
  HudSnapshot,
  LogEvent,
  PersistedState,
  PobBuildMeta,
  PobContext,
  PobSourceKind,
  WidgetCommand,
  WidgetKind,
  WidgetSnapshot,
} from './models';

type Unsub = () => void;

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'available' | 'none' | 'downloading' | 'installing' | 'error';
  current: string;
  kind: 'installed' | 'portable' | 'dev';
  latest?: string;
  url?: string;
  notes?: string;
  progress?: number;
  error?: string;
  checkedAt?: number;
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

/** Response of price requests (the main process never throws: it returns ok/error). */
export type PriceReply<T> = { ok: true; data: T } | { ok: false; error: string; retry?: number };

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
  ambiguous: PobCandidate[];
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

export interface PobImportData {
  xml_path: string;
  bytes: number;
  source_kind: PobSourceKind;
  meta: PobBuildMeta;
  xml?: string;
}

export interface PobPresetOption {
  id: string;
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
    normalized?: Record<string, unknown>;
    metrics?: Record<string, unknown>;
    [key: string]: unknown;
  };
  presets: PobPresetsData;
  context: PobContext;
  reloaded: boolean;
}

export interface CompareMetricRow {
  key: string;
  label: string;
  absolute_delta: number;
  percent_delta: number | null;
  delta_text: string;
  range_text: string;
  direction?: string;
  importance?: string;
  emphasis?: string;
  cap_state?: string | null;
  cap_label?: string;
  warning?: boolean;
  delta_kind?: string;
}

export interface ComparePresentation {
  item_name: string;
  base_type: string;
  rarity: string;
  baseline_line: string;
  baseline_meta: string;
  compared_against?: {
    title?: string;
    name?: string;
    base_type?: string;
    slot?: string;
    item_set?: string;
    loadout?: string;
  };
  rows: CompareMetricRow[];
  compact_notes?: string[];
  warnings?: { text?: string; detail?: string; severity?: string; metric?: string }[];
  warning_groups?: { severity?: string; label?: string; items?: { text?: string; detail?: string }[] }[];
  verdict: string;
  verdict_label: string;
  verdict_class?: string;
  verdict_reason?: string;
  verdict_explanation?: string;
  verdict_emphasis?: string;
  why_reasons?: { explanation?: string; severity?: string; code?: string }[];
  why_not_upgrade?: { explanation?: string; severity?: string; code?: string }[];
  why_section_title?: string;
  tradeoff_lines?: { text?: string; detail?: string; explanation?: string }[];
  tradeoff_title?: string;
  build_fixes?: string[];
  best_slot_headline?: string;
  badges?: { id?: string; label?: string; emphasis?: string }[];
  confidence?: string;
  confidence_reasons?: string[];
  [key: string]: unknown;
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
}

export interface ExiladoPobApi {
  status(): Promise<PobWorkerStatus>;
  onStatus(cb: (s: PobWorkerStatus) => void): Unsub;
  discover(savedPath?: string): Promise<PobReply<PobDiscoveryData>>;
  validate(pobPath: string): Promise<PobReply<PobValidationData>>;
  pickFolder(): Promise<string | null>;
  pickXml(): Promise<string | null>;
  importCode(input: string, profileId: string): Promise<PobReply<PobImportData>>;
  loadBuild(opts: { pobPath?: string; buildPath: string; context?: PobContext; itemSet?: string; treeSet?: string; loadout?: string }): Promise<PobReply<PobLoadBuildData>>;
  listPresets(): Promise<PobReply<PobPresetsData>>;
  setPreset(opts: { context?: PobContext; itemSet?: string; treeSet?: string; loadout?: string }): Promise<PobReply<PobLoadBuildData>>;
  evaluate(opts: { itemRaw: string; buildPath?: string; pobPath?: string; context?: PobContext; itemSet?: string; treeSet?: string; loadout?: string; valueProfile?: string }): Promise<PobReply<PobEvaluateData>>;
  deleteXml(filePath: string): Promise<boolean>;
}

export interface TradeCharacterInfo {
  name: string;
  class: string;
  league: string;
  level: number;
  current: boolean;
}

export interface TradeAuthStatus {
  hasSession: boolean;
  authenticated: boolean;
  expired: boolean;
  characters: TradeCharacterInfo[];
  lastError: string;
  encryptionAvailable: boolean;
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
}

export interface PobTraderItemCard {
  name: string;
  base_name: string;
  type: string;
  rarity: string;
  icon: string;
  ilvl?: number | null;
  sockets: number;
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
  price_div: number | null;
  price_type: string;
  whisper: string;
  trader: string;
  indexed: string;
  trade_weight: number;
  stat_value: number;
  score_percent: number;
  dps_delta: number;
  dps_pct: number;
  ehp_delta: number;
  ehp_pct: number;
  stat_details: { label: string; stat: string; percent_change: number; weight_mult: number }[];
  compare_lines: PobTraderCompareLine[];
  card: PobTraderItemCard;
  item_raw: string;
  exact_search_url: string;
}

export interface PobTraderSearchResult {
  queryId: string;
  total: number;
  fetchedCount: number;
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
}

export interface PobTraderProgress {
  stage: 'weights' | 'searching' | 'fetching' | 'evaluating';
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
  item_name?: string;
}

export interface ExiladoPobTraderApi {
  getMeta(opts?: { buildPath?: string; pobPath?: string; context?: PobContext; itemSet?: string; treeSet?: string; loadout?: string }): Promise<PobReply<PobTraderMetaData>>;
  detectSlot(opts: { buildPath?: string; pobPath?: string; context?: PobContext; itemSet?: string; treeSet?: string; loadout?: string; itemRaw: string }): Promise<PobReply<PobTraderDetectSlotData>>;
  listSlotMods(opts: { buildPath?: string; pobPath?: string; slotName: string; nodeId?: number | null; jewelType?: 'Base' | 'Radius'; baselineItemRaw?: string }): Promise<PobReply<{ mods: PobTraderSlotMod[]; item_category?: string }>>;
  generateQuery(opts: PobTraderSearchOpts): Promise<PobReply<Record<string, unknown>>>;
  searchUpgrades(opts: PobTraderSearchOpts): Promise<PobReply<PobTraderSearchResult> & { retry?: number }>;
  evaluateUrl(opts: { url: string; league?: string; fetchPages?: number; buildPath?: string; pobPath?: string; context?: PobContext; itemSet?: string; treeSet?: string; loadout?: string; slotName: string; nodeId?: number | null; statWeights?: PobTraderStatWeight[]; augmentBehaviour?: 'Copy Current' | 'Keep' | 'Remove'; anointBehaviour?: 'Copy Current' | 'Keep' | 'Remove'; baselineItemRaw?: string }): Promise<PobReply<PobTraderSearchResult> & { retry?: number }>;
  onProgress(cb: (p: PobTraderProgress) => void): Unsub;
  openFromItem(text: string): void;
  onOpenFromItem(cb: (payload: { raw: string; at: number }) => void): Unsub;
}

export interface ExiladoTradeAuthApi {
  status(): Promise<PriceReply<TradeAuthStatus>>;
  setSession(token: string): Promise<PriceReply<TradeAuthStatus>>;
  clearSession(): Promise<PriceReply<TradeAuthStatus>>;
  characters(): Promise<PriceReply<TradeAuthStatus>>;
  openLogin(): Promise<boolean>;
}

export interface ExiladoCompareApi {
  onState(cb: (s: CompareOverlayState) => void): Unsub;
  size(height: number): void;
  close(): void;
  pin(pinned: boolean): void;
  openFromItem(text: string): void;
}

export interface ExiladoPriceApi {
  onShow(cb: (p: { text: string; locked: boolean }) => void): Unsub;
  size(height: number): void;
  close(): void;
  /** Pins the window: it only closes with ×, Esc or unpinning (useful for a screenshot). */
  pin(on: boolean): void;
  dragStart(): void;
  dragEnd(): void;
  /** Preview of the listing under the mouse (null = left the row); `rowTop` = top of the row in the price window, in px. */
  tip(item: unknown | null, rowTop: number): void;
  onTip(cb: (item: unknown) => void): Unsub;
  tipSize(height: number): void;
  /** Asks for the keyboard to type in a field (the window normally does not steal focus from the game). */
  focus(): void;
  blur(): void;
  /** Kept for the whole session; `force` asks the site again. */
  leagues(
    force?: boolean,
  ): Promise<PriceReply<{ list: { id: string; text: string }[]; suggested: string }>>;
  data(): Promise<PriceReply<{ stats: unknown[]; items: unknown[]; static: unknown[] }>>;
  /** Modifiers from the Portuguese (br) trade site, to translate items from a Portuguese client. */
  statsPt(): Promise<PriceReply<{ stats: unknown[]; items: unknown[]; static: unknown[] }>>;
  search(
    league: string,
    query: unknown,
  ): Promise<PriceReply<{ id: string; result: string[]; total: number; inexact: boolean }>>;
  fetch(ids: string[], queryId: string): Promise<PriceReply<unknown[]>>;
  exchange(
    league: string,
    query: unknown,
  ): Promise<PriceReply<{ id: string; total: number; result: unknown[] }>>;
  /** Sends the whisper message of a listing to the game chat (one message per click). */
  whisper(text: string): void;
  /** poe.ninja prices (memory only, renewed while in use); `force` downloads now. `at` = download time. */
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
          value: number;
          change: number | null;
          volume: number | null;
          detailsId: string;
          image: string;
          spark: number[];
        }
      >;
    } | null>
  >;
}

export interface ExiladoBridge {
  isElectron: boolean;
  config: {
    get(): Promise<Partial<AppConfig> | null>;
    set(cfg: AppConfig): Promise<boolean>;
    onChanged(cb: (cfg: Partial<AppConfig>) => void): Unsub;
  };
  state: { get(): Promise<PersistedState | null>; set(data: PersistedState): Promise<boolean> };
  log: {
    onEvent(cb: (ev: LogEvent) => void): Unsub;
    status(): Promise<{ file: string | null }>;
    restart(): Promise<{ file: string | null }>;
    candidates(): Promise<{ file: string; mtime: number; size: number }[]>;
    pick(): Promise<string | null>;
  };
  env: { onUpdate(cb: (env: EnvInfo) => void): Unsub };
  clipboard: { write(text: string): Promise<boolean> };
  files: {
    saveCsv(fileName: string, content: string): Promise<string>;
    openExports(): Promise<string>;
    openExternal(url: string): Promise<boolean>;
  };
  channel: {
    get(): Promise<ChannelStatus | null>;
    refresh(): Promise<ChannelStatus | null>;
    onStatus(cb: (s: ChannelStatus) => void): Unsub;
  };
  obs: {
    status(): Promise<ObsStatus>;
    /** OBS wants to see the open app (on/off): the main window records its own DOM only while this holds. */
    onAppView(cb: (on: boolean) => void): Unsub;
    onAppSnapshot(cb: () => void): Unsub;
    appEvent(payload: { base: string; event: unknown }): void;
  };
  update: {
    get(): Promise<UpdateStatus | null>;
    check(): Promise<UpdateStatus>;
    install(): Promise<void>;
    onStatus(cb: (s: UpdateStatus) => void): Unsub;
  };
  macros: {
    onShow(cb: (items: { label: string; command: string; icon?: string }[]) => void): Unsub;
    run(index: number): void;
    close(): void;
    size(height: number): void;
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
    /** Opens Craft of Exile with the item (text copied from the game) already imported. */
    craftOfExile(text: string): void;
  };
  compare: ExiladoCompareApi;
  pob: ExiladoPobApi;
  pobTrader: ExiladoPobTraderApi;
  tradeAuth: ExiladoTradeAuthApi;
  price: ExiladoPriceApi;
  widgets: {
    sendState(s: WidgetSnapshot): void;
    onState(cb: (s: WidgetSnapshot) => void): Unsub;
    ready(): void;
    onRequestState(cb: () => void): Unsub;
    command(cmd: WidgetCommand): void;
    onCommand(cb: (cmd: WidgetCommand) => void): Unsub;
    size(kind: WidgetKind, height: number): void;
    dragStart(kind: WidgetKind): void;
    dragEnd(kind: WidgetKind): void;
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

/** Status of the author's live stream (comes from the public status file on GitHub). */
export interface ChannelStatus {
  live: boolean;
  title: string;
  game: string;
  viewers: number;
}
