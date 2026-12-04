import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  bridge,
  type PobTraderMetaData,
  type PobTraderModConstraint,
  type PobTraderProgress,
  type PobTraderResultItem,
  type PobTraderSearchResult,
  type PobTraderSlotInfo,
  type PobTraderSlotMod,
  type PobTraderStatWeight,
} from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { I18n, TPipe } from '../i18n/i18n';
import { PobService } from '../background/pob.service';
import { TradeAuthService } from '../background/trade-auth.service';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { TradeAuthPanelComponent } from '../ui/trade-auth-panel.component';

type SortMode = 'statValue' | 'statValuePrice' | 'price' | 'dps' | 'ehp' | 'weight';
type TradeType = 'securable' | 'available' | 'onlineleague' | 'online' | 'any';
type AugmentMode = 'Copy Current' | 'Keep' | 'Remove';

@Component({
  selector: 'app-pob-trade-upgrade',
  imports: [TPipe, IconComponent, FormsModule, SelectComponent, TradeAuthPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pob-trade-upgrade.component.html',
  styleUrl: './pob-trade-upgrade.component.scss',
})
export class PobTradeUpgradeComponent implements OnInit, OnDestroy {
  readonly testInComparator = output<string>();

  protected readonly pob = inject(PobService);
  protected readonly auth = inject(TradeAuthService);
  private readonly cfg = inject(ConfigService);
  private readonly i18n = inject(I18n);

  private unsubProgress: (() => void) | null = null;
  private lastMetaKey = '';
  private lastModsKey = '';
  private leaguesPromise: Promise<void> | null = null;
  private handlingIncoming = false;

  protected readonly meta = signal<PobTraderMetaData | null>(null);
  protected readonly slotMods = signal<PobTraderSlotMod[]>([]);
  protected readonly loadingMeta = signal(false);
  protected readonly searching = signal(false);
  protected readonly progress = signal<PobTraderProgress | null>(null);
  protected readonly error = signal('');
  protected readonly copiedNotice = signal('');

  protected readonly tempBaselineRaw = signal('');
  protected readonly tempBaselineLabel = signal('');
  protected readonly itemNotice = signal('');
  protected readonly autoDetectedSlotNotice = signal('');

  protected readonly leagues = signal<{ id: string; text: string }[]>([]);
  protected readonly suggestedLeague = signal('');
  protected readonly manualLeague = signal(false);

  // Visible controls
  protected readonly selectedSlot = signal('Weapon 1');
  protected readonly selectedNodeId = signal<number | null>(null);
  protected readonly selectedLeague = signal('');
  protected readonly tradeType = signal<TradeType>('securable');
  protected readonly fetchPages = signal(10);
  protected readonly sortMode = signal<SortMode>('statValue');
  protected readonly maxPrice = signal<number | null>(null);
  protected readonly maxPriceType = signal('');

  // Advanced controls
  protected readonly advancedOpen = signal(false);
  protected readonly weightsPreviewOpen = signal(false);
  protected readonly statWeights = signal<PobTraderStatWeight[]>([
    { stat: 'FullDPS', label: 'Full DPS', weightMult: 1.0 },
    { stat: 'TotalEHP', label: 'Effective Hit Pool', weightMult: 0.5 },
  ]);
  protected readonly addStatKey = signal('');
  protected readonly minWeight = signal<number | null>(null);
  protected readonly maxLevel = signal<number | null>(null);
  protected readonly minSockets = signal<number | null>(null);
  protected readonly includeCorrupted = signal(true);
  protected readonly includeMirrored = signal(false);
  protected readonly augmentBehaviour = signal<AugmentMode>('Copy Current');
  protected readonly anointBehaviour = signal<AugmentMode>('Copy Current');
  protected readonly jewelType = signal<'Base' | 'Radius'>('Base');

  protected readonly modFilterQuery = signal('');
  protected readonly selectedModCandidate = signal('');
  protected readonly selectedModMin = signal<number | null>(null);
  protected readonly requiredMods = signal<PobTraderModConstraint[]>([]);
  protected readonly blockedMods = signal<PobTraderModConstraint[]>([]);
  protected readonly pasteUrl = signal('');

  // Results & Selection
  protected readonly searchResult = signal<PobTraderSearchResult | null>(null);
  protected readonly selectedResultId = signal('');
  protected readonly hoveredResultId = signal('');

  protected readonly activeSlotInfo = computed<PobTraderSlotInfo | null>(() => {
    const slots = this.meta()?.slots ?? [];
    const nid = this.selectedNodeId();
    if (nid !== null) {
      return slots.find((s) => s.node_id === nid) ?? slots[0] ?? null;
    }
    const sn = this.selectedSlot();
    return slots.find((s) => s.slot_name === sn && !s.node_id) ?? slots.find((s) => s.supported) ?? slots[0] ?? null;
  });

  protected readonly slotOptions = computed<SelectOption[]>(() =>
    (this.meta()?.slots ?? [])
      .filter((s) => s.supported)
      .map((s) => {
        const eq = s.equipped?.name || s.equipped?.base_name;
        return {
          value: s.node_id ? `node:${s.node_id}` : s.slot_name,
          label: eq ? `${s.label} — ${eq}` : s.label,
        };
      }),
  );

  protected readonly selectedSlotValue = computed(() => {
    const nid = this.selectedNodeId();
    if (nid !== null) return `node:${nid}`;
    return this.activeSlotInfo()?.slot_name || this.selectedSlot();
  });

  protected readonly leagueOptions = computed<SelectOption[]>(() => {
    const list = this.leagues();
    if (!list.length && this.selectedLeague()) {
      return [{ value: this.selectedLeague(), label: this.selectedLeague() }];
    }
    return list.map((l) => ({ value: l.id, label: l.text }));
  });

  protected readonly tradeTypeOptions = computed<SelectOption[]>(() => [
    { value: 'securable', label: this.i18n.t('pob.trade.type.securable') },
    { value: 'available', label: this.i18n.t('pob.trade.type.available') },
    { value: 'onlineleague', label: this.i18n.t('pob.trade.type.onlineleague') },
    { value: 'online', label: this.i18n.t('pob.trade.type.online') },
    { value: 'any', label: this.i18n.t('pob.trade.type.any') },
  ]);

  protected readonly sortOptions = computed<SelectOption[]>(() => [
    { value: 'statValue', label: this.i18n.t('pob.trade.sort.statValue') },
    { value: 'statValuePrice', label: this.i18n.t('pob.trade.sort.statValuePrice') },
    { value: 'price', label: this.i18n.t('pob.trade.sort.price') },
    { value: 'dps', label: this.i18n.t('pob.trade.sort.dps') },
    { value: 'ehp', label: this.i18n.t('pob.trade.sort.ehp') },
    { value: 'weight', label: this.i18n.t('pob.trade.sort.weight') },
  ]);

  protected readonly currencyOptions = computed<SelectOption[]>(() => [
    { value: '', label: this.i18n.t('pob.trade.cur.exaltedEq') },
    { value: 'exalted', label: 'Exalted Orb' },
    { value: 'chaos', label: 'Chaos Orb' },
    { value: 'divine', label: 'Divine Orb' },
    { value: 'aug', label: 'Orb of Augmentation' },
    { value: 'transmute', label: 'Orb of Transmutation' },
    { value: 'regal', label: 'Regal Orb' },
    { value: 'vaal', label: 'Vaal Orb' },
    { value: 'annul', label: 'Orb of Annulment' },
    { value: 'alch', label: 'Orb of Alchemy' },
    { value: 'mirror', label: 'Mirror of Kalandra' },
  ]);

  protected readonly augmentOptions = computed<SelectOption[]>(() => [
    { value: 'Copy Current', label: this.i18n.t('pob.trade.beh.copy') },
    { value: 'Keep', label: this.i18n.t('pob.trade.beh.keep') },
    { value: 'Remove', label: this.i18n.t('pob.trade.beh.remove') },
  ]);

  protected readonly jewelTypeOptions = computed<SelectOption[]>(() => [
    { value: 'Base', label: this.i18n.t('pob.trade.jewel.base') },
    { value: 'Radius', label: this.i18n.t('pob.trade.jewel.radius') },
  ]);

  protected readonly availablePowerStatOptions = computed<SelectOption[]>(() => {
    const used = new Set(this.statWeights().map((s) => s.stat));
    return (this.meta()?.power_stats ?? [])
      .filter((s) => !used.has(s.stat))
      .map((s) => ({ value: s.stat, label: s.label }));
  });

  protected readonly filteredModOptions = computed<SelectOption[]>(() => {
    const q = this.modFilterQuery().trim().toLowerCase();
    const list = this.slotMods();
    const matched = q ? list.filter((m) => m.text.toLowerCase().includes(q)) : list;
    return matched.slice(0, 120).map((m) => ({
      value: m.id,
      label: m.mod_type !== 'Explicit' ? `${m.text} (${m.mod_type})` : m.text,
    }));
  });

  protected readonly sortedItems = computed<PobTraderResultItem[]>(() => {
    const res = this.searchResult();
    if (!res) return [];
    const list = [...res.items];
    const mode = this.sortMode();
    if (mode === 'weight') return list;
    if (mode === 'statValue') {
      return list.sort((a, b) => b.stat_value - a.stat_value);
    }
    if (mode === 'dps') {
      return list.sort((a, b) => b.dps_pct - a.dps_pct || b.stat_value - a.stat_value);
    }
    if (mode === 'ehp') {
      return list.sort((a, b) => b.ehp_pct - a.ehp_pct || b.stat_value - a.stat_value);
    }
    if (mode === 'price') {
      return list.sort((a, b) => {
        const pa = a.price_div ?? Number.POSITIVE_INFINITY;
        const pb = b.price_div ?? Number.POSITIVE_INFINITY;
        return pa - pb || b.stat_value - a.stat_value;
      });
    }
    if (mode === 'statValuePrice') {
      const k = 0.1;
      const score = (x: PobTraderResultItem) => {
        if (x.price_div && x.price_div > 0) {
          return x.stat_value - k * Math.log10(Math.max(x.price_div, 1e-4));
        }
        return x.stat_value - 10;
      };
      return list.sort((a, b) => score(b) - score(a));
    }
    return list;
  });

  protected readonly activeItem = computed<PobTraderResultItem | null>(() => {
    const list = this.sortedItems();
    if (!list.length) return null;
    const hov = this.hoveredResultId();
    if (hov) {
      const h = list.find((x) => x.id === hov);
      if (h) return h;
    }
    const sel = this.selectedResultId();
    return list.find((x) => x.id === sel) ?? list[0];
  });

  protected readonly progressText = computed(() => {
    const p = this.progress();
    if (!p) return this.i18n.t('pob.trade.prog.working');
    if (p.stage === 'weights') return this.i18n.t('pob.trade.prog.weights');
    if (p.stage === 'searching') return this.i18n.t('pob.trade.prog.searching');
    if (p.stage === 'fetching') {
      return this.i18n.t('pob.trade.prog.fetching', { page: p.page ?? 1, pages: p.pages ?? 1 });
    }
    if (p.stage === 'evaluating') {
      return this.i18n.t('pob.trade.prog.evaluating', { n: p.count ?? 0 });
    }
    return this.i18n.t('pob.trade.prog.working');
  });

  constructor() {
    effect(() => {
      const prof = this.pob.activeProfile();
      const loaded = this.pob.loadedBuild();
      if (!prof?.xmlPath || !loaded || this.handlingIncoming) return;
      const key = `${prof.id}|${prof.xmlPath}|${prof.context}|${prof.itemSetId ?? ''}|${prof.treeSetId ?? ''}|${prof.loadoutId ?? ''}`;
      if (key !== this.lastMetaKey) {
        this.lastMetaKey = key;
        void this.loadMeta();
      }
    });

    effect(() => {
      const pending = this.pob.pendingTradeItem();
      if (!pending) return;
      this.pob.clearPendingTradeItem();
      void this.handleIncomingItem(pending.raw);
    });

    effect(() => {
      const chars = this.auth.characters();
      const list = this.leagues();
      const bm = this.meta()?.build_meta;
      if (!this.manualLeague()) {
        const best = this.pickBestLeague(chars, list, bm);
        if (best && best !== this.selectedLeague()) {
          this.selectedLeague.set(best);
        }
      }
    });
  }

  ngOnInit(): void {
    if (bridge.isElectron) {
      this.unsubProgress = bridge.pobTrader.onProgress((p) => this.progress.set(p));
    }
    void this.auth.ensureLoaded();
    this.leaguesPromise = this.loadLeagues();
    const pending = this.pob.pendingTradeItem();
    if (pending) {
      this.pob.clearPendingTradeItem();
      void this.handleIncomingItem(pending.raw);
    } else if (this.pob.activeProfile()?.xmlPath && this.pob.loadedBuild()) {
      void this.loadMeta();
    }
  }

  ngOnDestroy(): void {
    this.unsubProgress?.();
  }

  private async loadLeagues(): Promise<void> {
    const r = await bridge.price.leagues();
    if (r.ok) {
      this.leagues.set(r.data.list);
      this.suggestedLeague.set(r.data.suggested || r.data.list[0]?.id || 'Standard');
      if (!this.manualLeague()) {
        const best = this.pickBestLeague(this.auth.characters(), r.data.list, this.meta()?.build_meta);
        if (best) this.selectedLeague.set(best);
      }
    } else if (!this.selectedLeague()) {
      this.selectedLeague.set(this.cfg.config().price.league || 'Standard');
    }
  }

  private pickBestLeague(
    chars: { name: string; class: string; league: string; level: number; current: boolean }[],
    leagueList: { id: string }[],
    bm?: PobTraderMetaData['build_meta'],
  ): string {
    const tradeable = new Set(leagueList.map((l) => l.id));
    const isTradeLeague = (lg: string) => !!lg && !/SSF/i.test(lg) && (tradeable.size === 0 || tradeable.has(lg));

    if (chars.length) {
      const validChars = chars.filter((c) => isTradeLeague(c.league));
      if (validChars.length) {
        if (bm) {
          const bName = (bm.name || '').trim().toLowerCase();
          const bAsc = (bm.ascendancy || '').trim().toLowerCase();
          const bCls = (bm.class_name || '').trim().toLowerCase();
          const byName = bName ? validChars.find((c) => c.name.toLowerCase() === bName) : undefined;
          if (byName) return byName.league;
          const byClass = validChars.find((c) => {
            const cc = c.class.toLowerCase();
            const classMatch = (bAsc && bAsc !== 'none' && cc === bAsc) || (bCls && cc === bCls);
            return classMatch && Math.abs(c.level - (bm.level || 0)) <= 3;
          });
          if (byClass) return byClass.league;
        }
        const cfgChar = (this.cfg.config().log.character || '').trim().toLowerCase();
        if (cfgChar) {
          const byCfg = validChars.find((c) => c.name.toLowerCase() === cfgChar);
          if (byCfg) return byCfg.league;
        }
        const nonStd = validChars
          .filter((c) => !/^(Standard|Hardcore)$/i.test(c.league))
          .sort((a, b) => b.level - a.level);
        if (nonStd[0]) return nonStd[0].league;
        const sorted = [...validChars].sort((a, b) => b.level - a.level);
        if (sorted[0]) return sorted[0].league;
      }
    }

    const saved = this.cfg.config().price.league;
    if (saved && isTradeLeague(saved)) return saved;
    return this.suggestedLeague() || leagueList[0]?.id || 'Standard';
  }

  protected async loadMeta(): Promise<void> {
    const prof = this.pob.activeProfile();
    if (!prof?.xmlPath || !bridge.isElectron) return;
    this.loadingMeta.set(true);
    this.error.set('');
    try {
      const res = await bridge.pobTrader.getMeta({
        buildPath: prof.xmlPath,
        pobPath: this.pob.pobConfig().pobPath || undefined,
        context: prof.context,
        itemSet: prof.itemSetId || '',
        treeSet: prof.treeSetId || '',
        loadout: prof.loadoutId || '',
      });
      if (!res.ok) {
        this.error.set(res.error);
        return;
      }
      this.meta.set(res.data);
      const supported = res.data.slots.filter((s) => s.supported);
      if (supported.length) {
        const cur = this.activeSlotInfo();
        if (!cur || !cur.supported) {
          const first = supported.find((s) => s.slot_name.startsWith('Weapon 1')) ?? supported[0];
          this.selectedSlot.set(first.slot_name);
          this.selectedNodeId.set(first.node_id ?? null);
        }
      }
      void this.loadSlotModsIfNeeded();
    } finally {
      this.loadingMeta.set(false);
    }
  }

  private async loadSlotModsIfNeeded(): Promise<void> {
    const prof = this.pob.activeProfile();
    const slot = this.activeSlotInfo();
    if (!prof?.xmlPath || !slot || !bridge.isElectron) return;
    const baseline = this.tempBaselineRaw();
    const key = `${slot.slot_name}|${slot.node_id ?? ''}|${this.jewelType()}|${baseline.length}`;
    if (key === this.lastModsKey) return;
    this.lastModsKey = key;
    const res = await bridge.pobTrader.listSlotMods({
      buildPath: prof.xmlPath,
      pobPath: this.pob.pobConfig().pobPath || undefined,
      slotName: slot.slot_name,
      nodeId: slot.node_id ?? undefined,
      jewelType: this.jewelType(),
      baselineItemRaw: baseline || undefined,
    });
    if (res.ok) {
      this.slotMods.set(res.data.mods);
    }
  }

  private async handleIncomingItem(raw: string): Promise<void> {
    this.error.set('');
    this.itemNotice.set('');
    this.autoDetectedSlotNotice.set('');

    if (!bridge.isElectron) return;
    const prof = this.pob.activeProfile();
    if (!prof?.xmlPath) {
      this.itemNotice.set(this.i18n.t('pob.trade.fromItem.noBuild'));
      return;
    }

    this.handlingIncoming = true;
    try {
      this.loadingMeta.set(true);
      if (!this.pob.loadedBuild()) {
        await this.pob.loadActiveProfile();
      }
      if (this.leaguesPromise) {
        await this.leaguesPromise.catch(() => null);
      }
      await this.auth.ensureLoaded().catch(() => null);
      if (!this.meta()) {
        const key = `${prof.id}|${prof.xmlPath}|${prof.context}|${prof.itemSetId ?? ''}|${prof.treeSetId ?? ''}|${prof.loadoutId ?? ''}`;
        this.lastMetaKey = key;
        await this.loadMeta();
      }

      const det = await bridge.pobTrader.detectSlot({
        buildPath: prof.xmlPath,
        pobPath: this.pob.pobConfig().pobPath || undefined,
        context: prof.context,
        itemSet: prof.itemSetId || '',
        treeSet: prof.treeSetId || '',
        loadout: prof.loadoutId || '',
        itemRaw: raw,
      });
      if (!det.ok) {
        this.error.set(det.error);
        return;
      }
      if (!det.data.matched || !det.data.slot_name) {
        const label =
          det.data.item?.name ||
          det.data.item?.base_name ||
          det.data.item_name ||
          det.data.item_class ||
          '—';
        this.itemNotice.set(this.i18n.t('pob.trade.fromItem.notEquippable', { item: label }));
        return;
      }

      this.selectedSlot.set(det.data.slot_name);
      this.selectedNodeId.set(det.data.node_id ?? null);
      this.jewelType.set(det.data.jewel_type || 'Base');
      this.requiredMods.set([]);
      this.blockedMods.set([]);
      this.lastModsKey = '';

      if (det.data.needs_temp_baseline && det.data.item) {
        const label = det.data.item.name && det.data.item.base_name && det.data.item.name !== det.data.item.base_name
          ? `${det.data.item.name}, ${det.data.item.base_name}`
          : det.data.item.name || det.data.item.base_name || det.data.slot_name;
        this.tempBaselineRaw.set(raw);
        this.tempBaselineLabel.set(label);
      } else {
        this.tempBaselineRaw.set('');
        this.tempBaselineLabel.set('');
      }

      this.autoDetectedSlotNotice.set(
        this.i18n.t('pob.trade.fromItem.detected', { slot: det.data.slot_label || det.data.slot_name }),
      );
      if (this.advancedOpen()) {
        void this.loadSlotModsIfNeeded();
      }
    } finally {
      this.loadingMeta.set(false);
      this.handlingIncoming = false;
    }

    await this.runSearch();
  }

  protected clearTempBaseline(): void {
    this.tempBaselineRaw.set('');
    this.tempBaselineLabel.set('');
    this.autoDetectedSlotNotice.set('');
    this.lastModsKey = '';
    if (this.advancedOpen()) {
      void this.loadSlotModsIfNeeded();
    }
  }

  protected onSlotChange(val: string): void {
    if (val.startsWith('node:')) {
      const nid = Number(val.slice(5));
      const found = this.meta()?.slots.find((s) => s.node_id === nid);
      this.selectedNodeId.set(nid);
      if (found) this.selectedSlot.set(found.slot_name);
    } else {
      this.selectedNodeId.set(null);
      this.selectedSlot.set(val);
    }
    this.tempBaselineRaw.set('');
    this.tempBaselineLabel.set('');
    this.itemNotice.set('');
    this.autoDetectedSlotNotice.set('');
    this.requiredMods.set([]);
    this.blockedMods.set([]);
    this.lastModsKey = '';
    if (this.advancedOpen()) {
      void this.loadSlotModsIfNeeded();
    }
  }

  protected onLeagueChange(val: string): void {
    this.manualLeague.set(true);
    this.selectedLeague.set(val);
  }

  protected toggleAdvanced(): void {
    const next = !this.advancedOpen();
    this.advancedOpen.set(next);
    if (next) void this.loadSlotModsIfNeeded();
  }

  protected onJewelTypeChange(val: 'Base' | 'Radius'): void {
    this.jewelType.set(val);
    this.lastModsKey = '';
    void this.loadSlotModsIfNeeded();
  }

  protected updateStatWeight(stat: string, weight: number): void {
    const val = Math.max(0, Math.min(5, Number(weight) || 0));
    this.statWeights.update((list) =>
      list.map((s) => (s.stat === stat ? { ...s, weightMult: val } : s)),
    );
  }

  protected removeStatWeight(stat: string): void {
    this.statWeights.update((list) => {
      const next = list.filter((s) => s.stat !== stat);
      return next.length ? next : list;
    });
  }

  protected addPowerStat(): void {
    const key = this.addStatKey();
    if (!key) return;
    const def = this.meta()?.power_stats.find((s) => s.stat === key);
    if (!def) return;
    this.statWeights.update((list) => [...list, { stat: def.stat, label: def.label, weightMult: 0.5 }]);
    this.addStatKey.set('');
  }

  protected resetStatWeights(): void {
    this.statWeights.set([
      { stat: 'FullDPS', label: 'Full DPS', weightMult: 1.0 },
      { stat: 'TotalEHP', label: 'Effective Hit Pool', weightMult: 0.5 },
    ]);
  }

  protected fillBuildLevel(): void {
    const lvl = this.meta()?.build_meta?.level;
    if (lvl && lvl > 0) this.maxLevel.set(lvl);
  }

  protected addConstraint(kind: 'required' | 'blocked'): void {
    const id = this.selectedModCandidate();
    if (!id) return;
    const target = kind === 'required' ? this.requiredMods : this.blockedMods;
    if (target().length >= 5 || target().some((m) => m.id === id)) return;
    const mod = this.slotMods().find((m) => m.id === id);
    target.update((list) => [
      ...list,
      { id, text: mod?.text || id, min: this.selectedModMin() },
    ]);
    this.selectedModCandidate.set('');
    this.selectedModMin.set(null);
  }

  protected removeConstraint(kind: 'required' | 'blocked', id: string): void {
    const target = kind === 'required' ? this.requiredMods : this.blockedMods;
    target.update((list) => list.filter((m) => m.id !== id));
  }

  protected async runSearch(): Promise<void> {
    const prof = this.pob.activeProfile();
    const slot = this.activeSlotInfo();
    if (!prof?.xmlPath || !slot) return;
    this.searching.set(true);
    this.error.set('');
    this.progress.set({ stage: 'weights' });
    this.hoveredResultId.set('');
    try {
      const league = this.selectedLeague() || this.suggestedLeague() || 'Standard';
      const pages = Math.max(1, Math.min(10, Number(this.fetchPages()) || 10));
      this.fetchPages.set(pages);
      const res = await bridge.pobTrader.searchUpgrades({
        buildPath: prof.xmlPath,
        pobPath: this.pob.pobConfig().pobPath || undefined,
        context: prof.context,
        itemSet: prof.itemSetId || '',
        treeSet: prof.treeSetId || '',
        loadout: prof.loadoutId || '',
        slotName: slot.slot_name,
        nodeId: slot.node_id ?? undefined,
        jewelType: this.jewelType(),
        league,
        tradeType: this.tradeType(),
        fetchPages: pages,
        adjustWeight: true,
        statWeights: this.statWeights(),
        includeCorrupted: this.includeCorrupted(),
        includeMirrored: this.includeMirrored(),
        includeRunes: this.augmentBehaviour() === 'Keep',
        augmentBehaviour: this.augmentBehaviour(),
        anointBehaviour: this.anointBehaviour(),
        maxPrice: this.maxPrice() && this.maxPrice()! > 0 ? this.maxPrice() : null,
        maxPriceType: this.maxPriceType() || null,
        maxLevel: this.maxLevel() && this.maxLevel()! > 0 ? this.maxLevel() : null,
        sockets: this.minSockets() && this.minSockets()! > 0 ? this.minSockets() : null,
        minWeight: this.minWeight() !== null && this.minWeight() !== undefined ? this.minWeight() : null,
        requiredMods: this.requiredMods(),
        blockedMods: this.blockedMods(),
        baselineItemRaw: this.tempBaselineRaw() || undefined,
      });
      if (!res.ok) {
        this.error.set(res.error);
        return;
      }
      if (res.data.sessionExpired) {
        this.auth.markExpired();
      }
      this.searchResult.set(res.data);
      const first = this.sortedItems()[0];
      this.selectedResultId.set(first?.id || '');
    } finally {
      this.searching.set(false);
      this.progress.set(null);
    }
  }

  protected async runUrlSearch(): Promise<void> {
    const prof = this.pob.activeProfile();
    const slot = this.activeSlotInfo();
    const url = this.pasteUrl().trim();
    if (!prof?.xmlPath || !slot || !url) return;
    this.searching.set(true);
    this.error.set('');
    this.progress.set({ stage: 'searching' });
    this.hoveredResultId.set('');
    try {
      const pages = Math.max(1, Math.min(10, Number(this.fetchPages()) || 10));
      const res = await bridge.pobTrader.evaluateUrl({
        url,
        league: this.selectedLeague() || undefined,
        fetchPages: pages,
        buildPath: prof.xmlPath,
        pobPath: this.pob.pobConfig().pobPath || undefined,
        context: prof.context,
        itemSet: prof.itemSetId || '',
        treeSet: prof.treeSetId || '',
        loadout: prof.loadoutId || '',
        slotName: slot.slot_name,
        nodeId: slot.node_id ?? undefined,
        statWeights: this.statWeights(),
        augmentBehaviour: this.augmentBehaviour(),
        anointBehaviour: this.anointBehaviour(),
        baselineItemRaw: this.tempBaselineRaw() || undefined,
      });
      if (!res.ok) {
        this.error.set(res.error);
        return;
      }
      if (res.data.sessionExpired) {
        this.auth.markExpired();
      }
      this.searchResult.set(res.data);
      const first = this.sortedItems()[0];
      this.selectedResultId.set(first?.id || '');
    } finally {
      this.searching.set(false);
      this.progress.set(null);
    }
  }

  protected openSearchUrl(item: PobTraderResultItem): void {
    const url = item.exact_search_url || this.searchResult()?.fullTradeUrl;
    if (!url) return;
    void bridge.clipboard.write(url);
    void bridge.files.openExternal(url);
    this.flashNotice(this.i18n.t('pob.trade.copiedUrl'));
  }

  protected copyWhisper(item: PobTraderResultItem): void {
    if (!item.whisper) return;
    void bridge.clipboard.write(item.whisper);
    this.flashNotice(this.i18n.t('pob.trade.copiedWhisper'));
  }

  protected copyTradeLink(): void {
    const url = this.searchResult()?.fullTradeUrl;
    if (!url) return;
    void bridge.clipboard.write(url);
    this.flashNotice(this.i18n.t('pob.trade.copiedUrl'));
  }

  protected openFullTrade(): void {
    const url = this.searchResult()?.fullTradeUrl;
    if (!url) return;
    void bridge.files.openExternal(url);
  }

  protected copyItemRaw(item: PobTraderResultItem): void {
    if (!item.item_raw) return;
    void bridge.clipboard.write(item.item_raw);
    this.flashNotice(this.i18n.t('pob.trade.copiedItem'));
  }

  private flashNotice(msg: string): void {
    this.copiedNotice.set(msg);
    setTimeout(() => {
      if (this.copiedNotice() === msg) this.copiedNotice.set('');
    }, 2200);
  }

  protected fmtPct(v: number): string {
    if (!Number.isFinite(v)) return '0%';
    return `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
  }

  protected fmtSv(v: number): string {
    if (!Number.isFinite(v)) return '0';
    return v.toFixed(2);
  }
}
