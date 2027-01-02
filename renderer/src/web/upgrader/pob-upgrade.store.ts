// Lives while the app is open, so switching sub-tabs or tabs keeps the last search, its filters and the result.
import { Injectable, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import {
  bridge,
  type PobTraderMetaData,
  type PobTraderModConstraint,
  type PobTraderProgress,
  type PobTraderSearchOpts,
  type PobTraderSearchResult,
  type PobTraderSlotMod,
  type PobTraderStatWeight,
} from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { PobService } from '../background/pob.service';

export type SortMode = 'statValue' | 'statValuePrice' | 'price' | 'dps' | 'ehp' | 'weight';
export type TradeType = PobTraderSearchOpts['tradeType'];
export type Behaviour = 'Copy Current' | 'Keep' | 'Remove';
// 'rare' = anything that is not unique; 'worn' = copies of the unique in the slot.
export type Rarity = 'rare' | 'unique' | 'worn';

export interface SearchedSlot {
  slotName: string;
  nodeId: number | null;
  label: string;
  // What to say when it finds nothing: the filters it was made with.
  empty: string;
  // Runes: measured as sold, or with the ones the player chose.
  asSold: boolean;
}

// PoB2's default: damage counts twice as much as the effective hit pool.
export const DEFAULT_WEIGHTS: PobTraderStatWeight[] = [
  { stat: 'FullDPS', label: 'Full DPS', weightMult: 1 },
  { stat: 'TotalEHP', label: 'Effective Hit Pool', weightMult: 0.5 },
];
export const MAX_PAGES = 10;
export const MAX_LEVEL = 100;
export const MAX_SOCKETS = 6;

export const UPGRADER_TABS = ['gear', 'upgrade', 'compare'] as const;
export type UpgraderTab = (typeof UPGRADER_TABS)[number];

@Injectable({ providedIn: 'root' })
export class PobUpgradeStore {
  private readonly cfg = inject(ConfigService);
  private readonly pob = inject(PobService);
  lastMetaKey = '';
  // Build whose level already filled "Max level": a value the player typed for it is kept.
  maxLevelFor = '';
  lastModsKey = '';
  // Weapon set the required and blocked modifiers were picked for.
  choicesSet = 0;

  // Slots already read, by the choices they are of: going back to them does not wait for PoB2.
  readonly metas = new Map<string, PobTraderMetaData>();
  readonly meta = signal<PobTraderMetaData | null>(null);
  readonly slotMods = signal<PobTraderSlotMod[]>([]);
  // Reads of the slots under way.
  readonly loads = signal(0);
  readonly loadingMeta = computed(() => this.loads() > 0);
  readonly pastedAt = computed(() => this.cfg.config().character?.pastedAt ?? 0);
  // Listings the site no longer has.
  readonly sold = signal<ReadonlySet<string>>(new Set());
  // The page reopens where it was, so a search left running is still on screen.
  readonly tab = signal<UpgraderTab>('gear');
  readonly searching = signal(false);
  readonly progress = signal<PobTraderProgress | null>(null);
  readonly error = signal('');
  // The site wants to see a person: only its own page solves that error.
  readonly blocked = signal(false);
  readonly tempBaselineRaw = signal('');
  readonly tempBaselineLabel = signal('');
  readonly itemNotice = signal('');
  readonly detectedNotice = signal('');
  readonly selectedSlot = signal('Weapon 1');
  readonly selectedNodeId = signal<number | null>(null);
  readonly leagueChoice = signal('');
  readonly tradeType = signal<TradeType>(this.cfg.config().price.listing ?? 'securable');
  readonly fetchPages = signal(MAX_PAGES);
  readonly sortMode = signal<SortMode>('statValue');
  readonly onlyBetter = signal(false);
  readonly maxPrice = signal<number | null>(null);
  // Empty = any currency: a chosen one hides every listing priced in another.
  readonly maxPriceType = signal('');
  readonly statWeights = signal<PobTraderStatWeight[]>(DEFAULT_WEIGHTS);
  readonly minWeight = signal<number | null>(null);
  readonly maxLevel = signal<number | null>(null);
  readonly minSockets = signal<number | null>(null);
  readonly includeCorrupted = signal(true);
  readonly includeMirrored = signal(false);
  private readonly slotPicked = computed(() => `${this.pob.activeProfile()?.id ?? ''}|${this.pastedAt()}|${this.selectedSlot()}|${this.selectedNodeId() ?? ''}|${this.pob.weaponSet()}`);
  readonly uniques = signal(false);
  // Off again whenever the slot or the character changes.
  readonly onlyWorn = linkedSignal({
    source: this.slotPicked,
    computation: () => false,
  });
  // Runes and anoint chosen by the player: they stay when the rarity changes. null = what is usual for the rarity.
  readonly augmentPicked = signal<Behaviour | null>(null);
  readonly anointPicked = signal<Behaviour | null>(null);
  readonly jewelType = signal<'Base' | 'Radius'>('Base');
  readonly requiredMods = signal<PobTraderModConstraint[]>([]);
  readonly blockedMods = signal<PobTraderModConstraint[]>([]);
  readonly pasteUrl = signal('');
  readonly result = signal<PobTraderSearchResult | null>(null);
  // What the ranking of uniques on screen was made with.
  readonly uniquesAsked = signal<PobTraderSearchOpts | null>(null);
  // Filters of the copies on screen; empty = none was searched yet.
  readonly copiesFilters = signal('');
  // Unique picked in the ranking; empty = the copies of all that were searched.
  readonly uniquePicked = signal('');
  // Slot and temporary item the result is for.
  readonly resultKey = signal('');
  readonly resultSlot = signal<SearchedSlot | null>(null);
  readonly searchingSlot = signal('');
  readonly selectedId = signal('');

  constructor() {
    // Progress keeps arriving even when the sub-tab is closed during a search.
    bridge.pobTrader.onProgress((p) => this.progress.set(p));
    // Results measured against another build (My character pasted or removed) would mislead.
    let lastId: string | null = null;
    effect(() => {
      const p = this.pob.activeProfile();
      const id = p ? `${p.id}:${this.pastedAt()}` : '';
      if (lastId !== null && id !== lastId) {
        this.result.set(null);
        this.selectedId.set('');
        this.error.set('');
        this.lastMetaKey = '';
        this.maxLevelFor = '';
        this.lastModsKey = '';
        for (const s of [this.tempBaselineRaw, this.tempBaselineLabel, this.itemNotice, this.detectedNotice]) s.set('');
        this.metas.clear();
        this.meta.set(null);
        this.maxLevel.set(null);
        this.slotMods.set([]);
        this.requiredMods.set([]);
        this.blockedMods.set([]);
      }
      lastId = id;
    });
  }
}
