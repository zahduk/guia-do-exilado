import { Injectable, computed, inject, signal } from '@angular/core';
import { TRADE_SEARCH_LINK_RE } from '../background/trade-site';
import { bridge, type PobTraderMetaData, type PobTraderSearchOpts, type PobTraderSearchResult, type PobTraderSlotInfo, type PobTraderUnique, type TradeAuthState } from '../background/bridge';
import { DataService } from '../background/data.service';
import { ERROR_KEYS, PobService } from '../background/pob.service';
import { weaponSetOf } from '../builds/follow/weapon-sets';
import { slotLabel } from '../compare/compare-text';
import { readItemText } from '../compare/item-text';
import { I18n } from '../i18n/i18n';
import { ItemLangService } from '../item-check/item-lang.service';
import { WaystoneTradeService } from '../map-check/waystone-trade.service';
import { siteErrorKey } from '../price-check/trade/site-error';
import type { SelectOption } from '../ui/select.component';
import { screenSlot, slotKey } from './gear-slots';
import { joinCopies } from './listings';
import { DEFAULT_WEIGHTS, MAX_LEVEL, MAX_PAGES, MAX_SOCKETS, PobUpgradeStore, type Behaviour, type Rarity, type SearchedSlot } from './pob-upgrade.store';

// Same limit as PoB2.
const MAX_CONSTRAINTS = 5;
const FIRST_SLOT = 'Weapon 1';

const positive = (v: number | null): number | null => (v && v > 0 ? v : null);

// A rare is measured as sold, with its own runes and anoint, like the in-game card. Uniques are sold with the sockets empty,
// so they borrow the ones of the item they would replace.
const usualRunes = (rarity: Rarity): Behaviour => (rarity === 'rare' ? 'Keep' : 'Copy Current');

type SearchCall = () => Promise<{ ok: true; data: PobTraderSearchResult } | { ok: false; error: string; code?: string }>;
type JoinResult = (more: PobTraderSearchResult) => PobTraderSearchResult;

// The upgrade search as the Upgrader screens use it (item card, search tab, options). Its state is in PobUpgradeStore.
@Injectable({ providedIn: 'root' })
export class UpgradeSearchService {
  readonly maxConstraints = MAX_CONSTRAINTS;

  private readonly store = inject(PobUpgradeStore);
  readonly pob = inject(PobService);
  readonly trade = inject(WaystoneTradeService);
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);
  private readonly lang = inject(ItemLangService);

  // Items sent from the game or the comparison: how many are being read, and the newest one.
  private incoming = 0;
  private incomingSeq = 0;
  private searchQueued = false;
  private optionsUsed = false;

  readonly auth = signal<TradeAuthState>({ loggedIn: false, account: '' });
  readonly authBusy = signal(false);
  readonly meta = this.store.meta;
  readonly slotMods = this.store.slotMods;
  readonly loadingMeta = this.store.loadingMeta;
  readonly searching = this.store.searching;
  readonly progress = this.store.progress;
  readonly error = this.store.error;
  readonly blocked = this.store.blocked;

  // Memory only: the build file is never changed.
  readonly tempBaselineRaw = this.store.tempBaselineRaw;
  readonly tempBaselineLabel = this.store.tempBaselineLabel;
  readonly itemNotice = this.store.itemNotice;
  readonly detectedNotice = this.store.detectedNotice;

  readonly selectedSlot = this.store.selectedSlot;
  readonly selectedNodeId = this.store.selectedNodeId;
  readonly leagueChoice = this.store.leagueChoice;
  readonly tradeType = this.store.tradeType;
  readonly fetchPages = this.store.fetchPages;
  readonly maxPrice = this.store.maxPrice;
  readonly maxPriceType = this.store.maxPriceType;

  readonly statWeights = this.store.statWeights;
  readonly addStatKey = signal('');
  readonly minWeight = this.store.minWeight;
  readonly maxLevel = this.store.maxLevel;
  readonly minSockets = this.store.minSockets;
  readonly includeCorrupted = this.store.includeCorrupted;
  readonly includeMirrored = this.store.includeMirrored;
  readonly augmentPicked = this.store.augmentPicked;
  readonly anointPicked = this.store.anointPicked;
  readonly jewelType = this.store.jewelType;

  readonly modCandidate = signal('');
  readonly modMin = signal<number | null>(null);
  readonly requiredMods = this.store.requiredMods;
  readonly blockedMods = this.store.blockedMods;
  readonly pasteUrl = this.store.pasteUrl;

  // Another slot picked, or measured against another item: its results are not these.
  private readonly resultFor = computed(() => `${this.selectedKey()}|${this.pob.weaponSet()}|${this.tempBaselineRaw()}`);
  readonly result = computed(() => (this.store.resultKey() === this.resultFor() ? this.store.result() : null));
  // The last search was of another slot, still one click away.
  readonly otherResult = computed<SearchedSlot | null>(() => {
    const of = this.store.resultSlot();
    return of && this.store.result() && !this.result() && this.store.resultKey() === `${slotKey(of.slotName, of.nodeId)}|${this.pob.weaponSet()}|` ? of : null;
  });

  readonly measuredAsSold = computed(() => !!this.store.resultSlot()?.asSold);

  readonly league = computed(() => this.leagueChoice() || this.trade.league());

  readonly activeSlot = computed<PobTraderSlotInfo | null>(() => {
    const slots = this.meta()?.slots ?? [];
    const nid = this.selectedNodeId();
    if (nid !== null) return slots.find((s) => s.node_id === nid) ?? null;
    const name = this.selectedSlot();
    return slots.find((s) => screenSlot(s.slot_name) === name && !s.node_id) ?? null;
  });
  readonly selectedKey = computed(() => slotKey(this.selectedSlot(), this.selectedNodeId()));
  readonly canSearch = computed(() => !this.pob.weaponsUnused() && !this.searching() && !this.loadingMeta() && !!this.activeSlot()?.supported);

  // A pasted temporary item replaces the slot's item in the search, so the option only follows the equipped unique.
  readonly slotUnique = computed(() => {
    const eq = this.activeSlot()?.equipped;
    // PoB2 calls a foil unique "relic".
    return !this.tempBaselineRaw() && eq && /^(unique|relic)$/i.test(eq.rarity) && eq.name ? eq.name : '';
  });

  readonly rarities = computed<Rarity[]>(() => (this.slotUnique() ? ['rare', 'unique', 'worn'] : ['rare', 'unique']));
  readonly rarity = computed<Rarity>(() => (this.store.onlyWorn() && this.slotUnique() ? 'worn' : this.store.uniques() ? 'unique' : 'rare'));

  readonly augmentBehaviour = computed(() => this.augmentPicked() ?? usualRunes(this.rarity()));
  readonly anointBehaviour = computed(() => this.anointPicked() ?? usualRunes(this.rarity()));

  // Jewels, rings, amulets, belts and quivers have no rune sockets: the field is hidden there, but keeps what was typed.
  readonly takesRunes = computed(() => !!this.activeSlot()?.is_augmentable && !/quiver/.test(this.activeSlot()?.category_query ?? ''));
  readonly socketsUsed = computed(() => (this.takesRunes() ? positive(this.minSockets()) : null));

  readonly leagueOptions = computed<SelectOption[]>(() => {
    const cur = this.league();
    const opts = this.trade.leagues().map((l) => ({ value: l.id, label: l.text }));
    return opts.some((o) => o.value === cur) ? opts : [{ value: cur, label: cur }, ...opts];
  });

  readonly tradeTypeOptions = computed<SelectOption[]>(() =>
    (['securable', 'available', 'online', 'any'] as const).map((v) => ({ value: v, label: this.i18n.t('price.listing.' + v) })),
  );

  // Empty = the site's default (any currency).
  readonly currencyOptions = computed<SelectOption[]>(() => [
    // The trade site reads a limit without a currency as Exalted Orbs.
    { value: '', label: this.i18n.t(this.maxPrice() ? 'pob.up.anyCurrencyMax' : 'pob.up.anyCurrency') },
    ...this.trade.currencies().map((c) => ({ value: c.id, label: this.data.gameName(c.text), image: this.trade.currencyImage(c) })),
  ]);

  readonly behaviourOptions = computed<SelectOption[]>(() =>
    (['Keep', 'Copy Current', 'Remove'] as const).map((v) => ({ value: v, label: this.i18n.t('pob.up.beh.' + v.split(' ')[0].toLowerCase()) })),
  );

  readonly jewelTypeOptions = computed<SelectOption[]>(() => [
    { value: 'Base', label: this.i18n.t('pob.up.jewel.base') },
    { value: 'Radius', label: this.i18n.t('pob.up.jewel.radius') },
  ]);

  readonly statOptions = computed<SelectOption[]>(() => {
    const used = new Set(this.statWeights().map((s) => s.stat));
    return (this.meta()?.power_stats ?? []).filter((s) => !used.has(s.stat)).map((s) => ({ value: s.stat, label: this.statLabel(s.stat, s.label) }));
  });

  readonly modOptions = computed<SelectOption[]>(() =>
    this.slotMods().map((m) => ({ value: m.id, label: m.mod_type !== 'Explicit' ? `${m.text} (${this.modTypeLabel(m.mod_type)})` : m.text })),
  );

  // Filters on under "More options", which is closed most of the time. The build's own level is always there.
  readonly optionsOn = computed<string[]>(() => {
    const build = this.meta()?.build_meta?.level ?? null;
    const on: [boolean, string][] = [
      // Only the weighted search, which needs the account, goes by it.
      [!!positive(this.minWeight()) && this.auth().loggedIn && this.rarity() !== 'unique', 'pob.up.o.minWeight'],
      [!!this.maxLevel() && this.maxLevel() !== build, 'pob.up.o.maxLevel'],
      [!!this.socketsUsed(), 'pob.up.o.sockets'],
      [!!(this.requiredMods().length || this.blockedMods().length), 'pob.up.m.title'],
      [!this.includeCorrupted(), 'upg.on.noCorrupted'],
    ];
    return on.filter(([used]) => used).map(([, key]) => this.i18n.t(key));
  });
  // Neither price nor options: the slot just has nothing for sale.
  readonly emptyText = computed(() => {
    const price = this.maxPrice() ? [this.i18n.t('pob.up.maxPrice')] : this.maxPriceType() ? [this.i18n.t('pob.up.currency')] : [];
    const filters = [...price, ...this.optionsOn()];
    return filters.length ? this.i18n.t('upg.empty.filters', { filters: filters.join(', ') }) : this.i18n.t('pob.up.r.empty');
  });

  readonly progressText = computed(() => {
    const text = this.stageText();
    const slot = this.store.searchingSlot();
    return slot ? `${slot} · ${text}` : text;
  });

  private readonly stageText = computed(() => {
    const p = this.progress();
    if (p?.stage === 'fetching') return this.i18n.t('pob.up.prog.fetching', { page: p.page ?? 1, pages: p.pages ?? 1 });
    if (p?.stage === 'evaluating') return this.i18n.t('pob.up.prog.evaluating', { n: p.count ?? 0 });
    if (p?.stage === 'searching') return this.i18n.t('pob.up.prog.searching');
    if (p?.stage === 'ranking') return this.i18n.t('upg.uniq.prog.ranking');
    if (p?.stage === 'copies') return this.i18n.t('upg.uniq.prog.copies', { name: this.itemName(p.name ?? '') });
    return this.i18n.t('pob.up.prog.weights');
  });

  readonly progressRatio = computed(() => {
    const p = this.progress();
    if (!p) return 0;
    if (p.stage === 'weights' || p.stage === 'ranking') return 0.08;
    if (p.stage === 'searching' || p.stage === 'copies') return 0.2;
    if (p.stage === 'fetching') return 0.2 + 0.7 * ((p.page ?? 1) / Math.max(1, p.pages ?? 1));
    return 0.95;
  });

  slotName(s: PobTraderSlotInfo | null): string {
    return s ? slotLabel(this.i18n, s.label || s.slot_name) : '';
  }

  statLabel(stat: string, fallback: string): string {
    // PoB2 repeats most numbers for the minions, with this in front of the name.
    const own = stat.replace(/^Minion/, '');
    const key = 'pob.up.stat.' + own;
    const t = this.i18n.t(key);
    if (t === key) return fallback;
    return own === stat ? t : this.i18n.t('pob.up.stat.minion', { stat: t });
  }

  itemName(en: string): string {
    return en ? this.data.gameName(en) : '';
  }

  modTypeLabel(type: string): string {
    const key = 'pob.up.modType.' + type.toLowerCase();
    const t = this.i18n.t(key);
    return t === key ? type : t;
  }

  fmtPct(v: number): string {
    if (!Number.isFinite(v)) return '0%';
    const n = Math.abs(v).toLocaleString(this.i18n.locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return `${v > 0 ? '+' : v < 0 ? '−' : ''}${n}%`;
  }

  fmtNum(v: number, digits = 2): string {
    return Number.isFinite(v) ? v.toLocaleString(this.i18n.locale(), { maximumFractionDigits: digits }) : '0';
  }

  // The PoB2 engine answers in English, so known codes get the interface text; so does what the trade site refuses.
  private errorText(res: { error: string; code?: string; status?: number }): string {
    const code = res.code || '';
    if (code === 'TRADER_ERROR') {
      const key = siteErrorKey(res);
      return key ? this.i18n.t(key) : res.error;
    }
    // The site's own words, next to the button that opens its check.
    if (code === 'TRADER_BLOCKED') return res.error;
    for (const key of [`pob.up.err.${code}`, ERROR_KEYS[code], `compare.err.${code}.body`]) {
      const t = key ? this.i18n.t(key) : key;
      if (code && key && t !== key) return t;
    }
    return this.i18n.t('pob.up.err.generic', { msg: res.error });
  }

  private failed(err: unknown): void {
    this.error.set(this.errorText({ error: err instanceof Error ? err.message : String(err) }));
  }

  async loadAuth(force: boolean): Promise<void> {
    const r = await bridge.price.authStatus(force).catch(() => null);
    if (r?.ok) this.auth.set(r.data);
  }

  async login(): Promise<void> {
    this.authBusy.set(true);
    try {
      const r = await bridge.price.login();
      if (r.ok) this.auth.set(r.data);
      else this.error.set(r.error);
    } catch (err) {
      this.failed(err);
    } finally {
      this.authBusy.set(false);
    }
  }

  // Called by the page whenever the character or its loaded build changes.
  syncMeta(): void {
    const loaded = this.pob.loadedBuild();
    const key = this.profileKey();
    if (!key || !loaded || this.incoming > 0 || key === this.store.lastMetaKey) return;
    this.store.lastMetaKey = key;
    this.store.result.set(null);
    const known = this.store.metas.get(this.metaKey());
    if (known) {
      this.error.set('');
      this.showMeta(known, key);
    } else void this.loadMeta();
  }

  // An item sent from the game or from the comparison.
  takePendingItem(): boolean {
    const pending = this.pob.pendingTradeItem();
    if (!pending) return false;
    this.pob.clearPendingTradeItem();
    void this.handleIncomingItem(pending.raw, pending.slotName);
    return true;
  }

  private profileKey(): string {
    const p = this.pob.activeProfile();
    // The character keeps the same id and file when pasted again; only the date tells.
    return p ? `${p.id}:${this.store.pastedAt()}|${p.xmlPath}|${p.context}|${p.itemSetId ?? ''}|${p.treeSetId ?? ''}|${p.loadoutId ?? ''}|${p.skillId ?? ''}|${this.pob.weaponSet()}|${this.pob.weaponSkill()}` : '';
  }

  // Another PoB2 folder can have other stats for the same build.
  private metaKey(): string {
    return `${this.pob.pobConfig().pobPath}|${this.profileKey()}`;
  }

  private buildOpts() {
    return this.pob.buildOpts(this.pob.activeProfile());
  }

  async loadMeta(): Promise<void> {
    if (!this.pob.activeProfile()?.xmlPath) return;
    this.store.loads.update((n) => n + 1);
    this.error.set('');
    const forKey = this.profileKey();
    try {
      const res = await bridge.pobTrader.getMeta(this.buildOpts());
      // Another build was chosen while this one loaded: its own request fills the screen.
      if (forKey !== this.profileKey()) return;
      if (!res.ok) {
        this.store.lastMetaKey = '';
        this.error.set(this.errorText(res));
        return;
      }
      this.store.metas.set(this.metaKey(), res.data);
      this.showMeta(res.data, forKey);
    } catch (err) {
      if (forKey !== this.profileKey()) return;
      this.store.lastMetaKey = '';
      this.failed(err);
    } finally {
      this.store.loads.update((n) => n - 1);
    }
  }

  private showMeta(meta: PobTraderMetaData, forKey: string): void {
    this.meta.set(meta);
    // Per build, not per item set/tree/loadout/skill: switching those keeps what the player typed.
    const buildKey = forKey.split('|').slice(0, 2).join('|');
    if (this.store.maxLevelFor !== buildKey) {
      this.store.maxLevelFor = buildKey;
      const lvl = meta.build_meta?.level;
      // Without a limit the search brings items the character cannot equip yet.
      this.maxLevel.set(lvl && lvl > 0 ? lvl : null);
    }
    // The picked slot is gone (another character, a jewel socket no longer taken): back to the first one.
    if (!this.activeSlot()) {
      this.showSlot(FIRST_SLOT, null);
      this.clearSlotChoices();
    }
    // The other weapon set has another weapon in the same slot: what was asked of the bow makes no sense for the staff.
    const set = this.pob.weaponSet();
    if (set !== this.store.choicesSet && weaponSetOf(this.activeSlot()?.slot_name ?? '')) this.clearSlotChoices();
    this.store.choicesSet = set;
    // Another item set can have another item in the slot: "only this unique" was about the one before.
    if (!this.slotUnique()) this.store.onlyWorn.set(false);
    this.store.lastModsKey = '';
    if (this.optionsUsed) void this.loadSlotMods();
  }

  private async loadSlotMods(): Promise<void> {
    const slot = this.activeSlot();
    if (!this.pob.activeProfile()?.xmlPath || !slot) return;
    const baseline = this.tempBaselineRaw();
    const jewelType = slot.is_jewel ? this.jewelType() : 'Base';
    const key = `${slot.slot_name}|${slot.node_id ?? ''}|${jewelType}|${baseline.length}`;
    if (key === this.store.lastModsKey) return;
    this.store.lastModsKey = key;
    const o = this.buildOpts();
    const res = await bridge.pobTrader
      .listSlotMods({
        ...o,
        slotName: slot.slot_name,
        nodeId: slot.node_id ?? undefined,
        jewelType,
        baselineItemRaw: baseline || undefined,
      })
      .catch((err: unknown) => ({ ok: false as const, error: String(err) }));
    if (key !== this.store.lastModsKey) return;
    if (res.ok) this.slotMods.set(res.data.mods);
    else {
      this.store.lastModsKey = '';
      this.error.set(this.errorText(res));
    }
  }

  private async handleIncomingItem(copied: string, comparedSlot: string): Promise<void> {
    this.error.set('');
    this.itemNotice.set('');
    this.detectedNotice.set('');
    if (!this.pob.activeProfile()?.xmlPath) {
      this.itemNotice.set(this.i18n.t('pob.up.fromItem.noBuild'));
      return;
    }
    const seq = ++this.incomingSeq;
    this.incoming++;
    this.store.loads.update((n) => n + 1);
    try {
      // PoB2 only reads English.
      const langErr = this.lang.isPt(copied) ? await this.lang.load() : null;
      if (seq !== this.incomingSeq) return;
      if (langErr) {
        this.error.set(this.errorText({ error: langErr, code: 'TRANSLATION_FAILED' }));
        return;
      }
      const raw = this.lang.translate(copied);
      if (!this.pob.loadedBuild()) await this.pob.loadActiveProfile();
      if (!this.meta() || this.store.lastMetaKey !== this.profileKey()) {
        this.store.lastMetaKey = this.profileKey();
        await this.loadMeta();
      }
      const det = await bridge.pobTrader.detectSlot({ ...this.buildOpts(), itemRaw: raw, slotName: comparedSlot || undefined });
      // A newer item was sent, or the player clicked a slot meanwhile.
      if (seq !== this.incomingSeq) return;
      if (!det.ok) {
        this.error.set(this.errorText(det));
        return;
      }
      const d = det.data;
      // PoB2 gives a name back without its accents: "Vingan??a", "Hipnotica".
      const own = readItemText(raw)?.name ?? '';
      const named = (name = '') => (name && /[À-ÿ]/.test(own) ? own : this.itemName(name));
      if (d.flask) {
        this.itemNotice.set(this.i18n.t('upg.noFlask'));
        return;
      }
      if (!d.matched || !d.slot_name) {
        const label = named(d.item?.name || d.item?.base_name || d.item_name) || d.item_class || '—';
        this.itemNotice.set(this.i18n.t('pob.up.fromItem.notEquippable', { item: label }));
        return;
      }
      this.showSlot(screenSlot(d.slot_name), d.node_id ?? null);
      this.clearSlotChoices();
      this.jewelType.set(d.jewel_type || 'Base');
      const name = named(d.item?.name);
      const base = this.itemName(d.item?.base_name || '');
      this.tempBaselineRaw.set(d.needs_temp_baseline && d.item ? raw : '');
      // It takes the place of the unique that is worn.
      if (this.tempBaselineRaw()) this.store.onlyWorn.set(false);
      this.tempBaselineLabel.set(d.needs_temp_baseline && d.item ? (name && base && name !== base ? `${name}, ${base}` : name || base) : '');
      this.detectedNotice.set(this.i18n.t('pob.up.fromItem.detected', { slot: this.slotName(this.activeSlot()) || d.slot_label || d.slot_name }));
      if (this.optionsUsed) void this.loadSlotMods();
    } catch (err) {
      this.failed(err);
      return;
    } finally {
      this.store.loads.update((n) => n - 1);
      this.incoming--;
      // Map/Boss or a set changed while the item was read: that change was waiting.
      if (!this.incoming) this.syncMeta();
    }
    if (this.searching()) this.searchQueued = true;
    else await this.runSearch();
  }

  clearTempBaseline(): void {
    this.detectedNotice.set('');
    if (!this.tempBaselineRaw()) return;
    this.tempBaselineRaw.set('');
    this.tempBaselineLabel.set('');
    this.store.lastModsKey = '';
    if (this.optionsUsed) void this.loadSlotMods();
  }

  private showSlot(slotName: string, nodeId: number | null): void {
    this.selectedSlot.set(slotName);
    this.selectedNodeId.set(nodeId);
    this.slotMods.set([]);
    this.modCandidate.set('');
    this.modMin.set(null);
  }

  // What was chosen or read for the slot that is no longer picked.
  private clearSlotChoices(): void {
    for (const s of [this.tempBaselineRaw, this.tempBaselineLabel, this.itemNotice, this.detectedNotice]) s.set('');
    this.requiredMods.set([]);
    this.blockedMods.set([]);
    this.store.lastModsKey = '';
  }

  pickSlot(slotName: string, nodeId: number | null): void {
    if (slotKey(slotName, nodeId) === this.selectedKey()) return;
    this.incomingSeq++;
    this.searchQueued = false;
    this.error.set('');
    this.showSlot(slotName, nodeId);
    this.clearSlotChoices();
    if (this.optionsUsed) void this.loadSlotMods();
  }

  // The mod list of the slot is only read once the options were opened.
  openOptions(): void {
    this.optionsUsed = true;
    void this.loadSlotMods();
  }

  setRarity(v: Rarity): void {
    this.store.onlyWorn.set(v === 'worn');
    if (v !== 'worn') this.store.uniques.set(v === 'unique');
  }

  setJewelType(val: 'Base' | 'Radius'): void {
    this.jewelType.set(val);
    // The other type has other mods.
    this.requiredMods.set([]);
    this.blockedMods.set([]);
    this.modCandidate.set('');
    this.store.lastModsKey = '';
    void this.loadSlotMods();
  }

  setPages(v: unknown): void {
    const n = Math.round(Number(v));
    // Only an empty or invalid box means "all pages"; 0 is clamped to 1.
    this.fetchPages.set(Math.max(1, Math.min(MAX_PAGES, Number.isFinite(n) && String(v ?? '').trim() !== '' ? n : MAX_PAGES)));
  }

  // Read when the player leaves the box: before that it may be empty or half typed.
  typedPages(box: { value: string }): void {
    this.setPages(box.value);
    box.value = String(this.fetchPages());
  }

  // What the search would ignore or never find does not stay on screen.
  tidyLimits(): void {
    const whole = (v: number | null, max: number): number | null => (v !== null && v >= 0.5 ? Math.min(max, Math.round(v)) : null);
    if ((this.maxPrice() ?? 0) <= 0) this.maxPrice.set(null);
    if ((this.minWeight() ?? 0) < 0) this.minWeight.set(null);
    this.maxLevel.set(whole(this.maxLevel(), MAX_LEVEL));
    this.minSockets.set(whole(this.minSockets(), MAX_SOCKETS));
  }

  numOrNull(v: unknown): number | null {
    const n = Number(v);
    return v === '' || v === null || v === undefined || !Number.isFinite(n) ? null : n;
  }

  setWeight(stat: string, v: unknown): void {
    const val = Math.max(0, Math.min(5, Number(v) || 0));
    this.statWeights.update((list) => list.map((s) => (s.stat === stat ? { ...s, weightMult: val } : s)));
  }

  removeWeight(stat: string): void {
    this.statWeights.update((list) => (list.length > 1 ? list.filter((s) => s.stat !== stat) : list));
  }

  addWeight(): void {
    const def = this.meta()?.power_stats.find((s) => s.stat === this.addStatKey());
    if (!def) return;
    this.statWeights.update((list) => [...list, { stat: def.stat, label: def.label, weightMult: 0.5 }]);
    this.addStatKey.set('');
  }

  resetWeights(): void {
    this.statWeights.set(DEFAULT_WEIGHTS);
  }

  useBuildLevel(): void {
    const lvl = this.meta()?.build_meta?.level;
    if (lvl && lvl > 0) this.maxLevel.set(lvl);
  }

  addConstraint(kind: 'required' | 'blocked'): void {
    const id = this.modCandidate();
    const target = kind === 'required' ? this.requiredMods : this.blockedMods;
    if (!id || target().length >= MAX_CONSTRAINTS || target().some((m) => m.id === id)) return;
    const mod = this.slotMods().find((m) => m.id === id);
    target.update((list) => [...list, { id, text: mod?.text || id, min: this.modMin() }]);
    this.modCandidate.set('');
    this.modMin.set(null);
  }

  removeConstraint(kind: 'required' | 'blocked', id: string): void {
    (kind === 'required' ? this.requiredMods : this.blockedMods).update((list) => list.filter((m) => m.id !== id));
  }

  // What is on screen now, for that slot.
  private searchOpts(slot: PobTraderSlotInfo, rarity = this.rarity()): Omit<PobTraderSearchOpts, 'league'> {
    const augment = this.augmentPicked() ?? usualRunes(rarity);
    return {
      ...this.buildOpts(),
      slotName: slot.slot_name,
      nodeId: slot.node_id ?? undefined,
      // Only jewels and amulets show these two fields, but what was picked there stays for the other slots.
      jewelType: slot.is_jewel ? this.jewelType() : 'Base',
      anointBehaviour: slot.is_amulet ? (this.anointPicked() ?? usualRunes(rarity)) : 'Keep',
      tradeType: this.tradeType(),
      fetchPages: this.fetchPages(),
      adjustWeight: true,
      statWeights: this.statWeights(),
      includeCorrupted: this.includeCorrupted(),
      includeMirrored: this.includeMirrored(),
      includeRunes: augment === 'Keep',
      augmentBehaviour: augment,
      maxPrice: positive(this.maxPrice()),
      maxPriceType: this.maxPriceType() || null,
      maxLevel: positive(this.maxLevel()),
      sockets: this.socketsUsed(),
      rarity: rarity === 'unique' ? rarity : undefined,
      uniqueName: rarity === 'worn' ? this.slotUnique() : undefined,
      minWeight: this.minWeight(),
      requiredMods: this.requiredMods(),
      blockedMods: this.blockedMods(),
      baselineItemRaw: this.tempBaselineRaw() || undefined,
    };
  }

  // With no league known, "Standard" would bring items of the wrong market with no warning.
  private async leagueProblem(): Promise<string> {
    if (this.leagueChoice() || this.trade.leagueKnown()) return '';
    // The app repeats a failed answer for 3 minutes; a click asks the site again.
    bridge.price.forgetFailures();
    const err = await this.trade.load();
    return err && !this.trade.leagueKnown() ? err : '';
  }

  async runSearch(): Promise<void> {
    const slot = this.activeSlot();
    if (!this.pob.activeProfile()?.xmlPath || !slot?.supported || this.searching() || this.pob.weaponsUnused()) return;
    // Read now: the league may still have to be asked, and the player can change slot meanwhile.
    const opts = this.searchOpts(slot);
    await this.run(async () => {
      const problem = await this.leagueProblem();
      // The ranking of uniques is made by PoB2: without a league it only goes without prices.
      if (problem && opts.rarity !== 'unique') return { ok: false, error: problem };
      const asked = { ...opts, league: problem ? '' : this.league() };
      const res = await bridge.pobTrader.searchUpgrades(asked);
      if (res.ok) {
        this.store.uniquesAsked.set(asked);
        this.store.copiesFilters.set('');
        this.store.uniquePicked.set('');
      }
      return res;
    }, this.emptyText());
  }

  // The filters that count for the copies of a unique.
  private copiesOpts(slot: PobTraderSlotInfo): Omit<PobTraderSearchOpts, 'league'> {
    return { ...this.searchOpts(slot, 'unique'), minWeight: undefined, fetchPages: undefined };
  }

  // The copies on screen came with other filters.
  readonly copiesOld = computed(() => {
    const slot = this.activeSlot();
    return !slot || this.store.copiesFilters() !== JSON.stringify({ ...this.copiesOpts(slot), league: this.league() });
  });

  // Copies of one unique of the ranking, with the filters on screen. They join the ones already there if those came with the same filters.
  async searchCopies(u: PobTraderUnique, pages = 1): Promise<void> {
    const slot = this.activeSlot();
    const shown = this.result();
    if (!slot || !shown?.uniques || this.searching() || this.pob.weaponsUnused()) return;
    const opts = this.copiesOpts(slot);
    let filters = '';
    await this.run(
      async () => {
        const problem = await this.leagueProblem();
        if (problem) return { ok: false, error: problem };
        const asked = { ...opts, league: this.league() };
        filters = JSON.stringify(asked);
        return bridge.pobTrader.searchUpgrades({ ...asked, copiesOf: u.name, uniqueBase: u.search_base, includeMirrored: asked.includeMirrored || u.mirrored, fetchPages: pages });
      },
      '',
      (more) => {
        // The one on screen by then: a price may have been corrected while the site was answering.
        const now = this.store.result() ?? shown;
        const same = this.store.copiesFilters() === filters;
        this.store.copiesFilters.set(filters);
        this.store.resultSlot.update((of) => of && { ...of, asSold: opts.augmentBehaviour === 'Keep' });
        return same ? joinCopies(now, more) : { ...more, uniques: now.uniques, uniquesAboveLevel: now.uniquesAboveLevel };
      },
    );
  }

  async runUrlSearch(): Promise<void> {
    const slot = this.activeSlot();
    const url = this.pasteUrl().trim();
    if (!this.pob.activeProfile()?.xmlPath || !slot || !url || this.searching() || this.pob.weaponsUnused()) return;
    if (!TRADE_SEARCH_LINK_RE.test(url)) {
      this.error.set(this.i18n.t('pob.up.url.invalid'));
      return;
    }
    await this.run(() =>
      bridge.pobTrader.evaluateUrl({
        ...this.buildOpts(),
        url,
        league: this.league(),
        fetchPages: this.fetchPages(),
        slotName: slot.slot_name,
        nodeId: slot.node_id ?? undefined,
        statWeights: this.statWeights(),
        augmentBehaviour: this.augmentBehaviour(),
        anointBehaviour: slot.is_amulet ? this.anointBehaviour() : 'Keep',
        baselineItemRaw: this.tempBaselineRaw() || undefined,
      }),
      // The link has filters of its own.
      this.i18n.t('pob.up.r.empty'),
    );
  }

  private async run(call: SearchCall, empty: string, join?: JoinResult): Promise<void> {
    await this.runOnce(call, empty, join);
    if (!this.searchQueued) return;
    this.searchQueued = false;
    await this.runSearch();
  }

  private async runOnce(call: SearchCall, empty: string, join?: JoinResult): Promise<void> {
    this.searching.set(true);
    this.error.set('');
    this.blocked.set(false);
    this.itemNotice.set('');
    this.progress.set({ stage: 'weights' });
    const startedFor = this.profileKey();
    const slot = this.resultFor();
    const of: SearchedSlot = { slotName: this.selectedSlot(), nodeId: this.selectedNodeId(), label: this.slotName(this.activeSlot()), empty, asSold: this.augmentBehaviour() === 'Keep' };
    this.store.searchingSlot.set(of.label);
    try {
      const res = await call();
      // The player switched build, set or Map/Boss while searching: this result belongs to the old one.
      if (this.profileKey() !== startedFor) return this.error.set(this.i18n.t('upg.search.changed'));
      if (!res.ok) {
        // The player went to another slot meanwhile: the error says which one it is about.
        this.error.set((this.resultFor() === slot ? '' : `${of.label}: `) + this.errorText(res));
        this.blocked.set(res.code === 'TRADER_BLOCKED');
        return;
      }
      if (res.data.sessionExpired) void this.loadAuth(true);
      else if (res.data.authenticated && !this.auth().loggedIn) void this.loadAuth(false);
      if (join) return this.store.result.set(join(res.data));
      this.store.result.set(res.data);
      this.store.resultKey.set(slot);
      this.store.resultSlot.set(of);
      this.store.selectedId.set('');
    } catch (err) {
      this.failed(err);
    } finally {
      this.searching.set(false);
      this.progress.set(null);
    }
  }
}
