import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject, signal } from '@angular/core';
import type { PriceReply, RewardsScanItem, RewardsScanPayload } from '../../../../ipc/types';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { IconsService } from '../background/icons.service';
import { I18n, TPipe } from '../i18n/i18n';
import { allClasses } from '../item-check/mod-tiers-data';
import { formatAmount } from '../runes/runes-logic';
import { closeKey } from '../ui/hotkey-state';
import { IconComponent } from '../ui/icon.component';
import { ninjaImage } from '../ui/ninja-image';
import { DEMO_EX_PER_DIV, DEMO_GEMS, DEMO_PRICES } from './rewards-scan-demo';
import { gemKey, gemQuery, gemValue, type GemListing, type GemReward } from './gem-price';
import { bestReward, bestWord, remnantRows, rewardNames, type RemnantRow } from './remnant-match';
import { addPrice, failKey, frac, pagesFor, progressSteps, ritualCardBox, ritualRows, wellCenter, type PriceLine, type RitualRow, type StepView } from './rewards-logic';
import { findUniques, toItems, uniqueArts } from './ritual-art';
import { narrowByArt } from './well-art';
import { isPtItemText } from '../../parser/item-lang';
import { classesFor, isWaystone, wellItem, type PtNames } from './well-item';
import { askKey, bestChoice, classFits, classesDisagree, nobodyHas, plainOptions, wellChoices, wellOptions, type WellChoice } from './well-match';

const DIVINE = 'Divine Orb';
const EXALTED = 'Exalted Orb';
// Cheap rewards fold into "+ n more" on the card.
const CARD_ROWS = 6;
// The error pill closes itself after this.
const FAIL_MS = 4500;
// Where the prices of the Remnant list go: right of it, as a fraction of the game height.
const REMNANT_PRICE_X = 588 / 1080;
// Ritual tags, as fractions of a reward's box.
const TAG_MIDDLE = 0.886;
const TAG_WIDTH = 0.95;
// More characters than this get a smaller font, or the tag would reach the next reward.
const TAG_CHARS = 3;
// poe.ninja keeps the Sagas and Alloys in these.
const REMNANT_EXTRA = ['Ritual', 'Verisium'];
// Trade site prices of gems are kept this long, so reading the same list again asks for nothing.
const GEM_TTL_MS = 30 * 60 * 1000;
// Longest wait for a free search slot before a gem is left without a price.
const GEM_WAIT_S = 15;
const GEM_LISTINGS = 10;
const BACKGROUND = { background: true };
// The site does not know this gem; any other refusal is about every search.
const BAD_QUERY = 400;

interface RewardFile {
  rewards?: { name: string; cat: string }[];
  gems?: string[];
}

interface PriceView {
  text: string;
  icon: string;
  cur: string;
}

const tierSpan = ({ info }: WellChoice): string => (!info.sure ? '?' : info.tierMax > info.tier ? `T${info.tier}–T${info.tierMax}` : `T${info.tier}`);

// Shows what one key press read from the game window; the window never takes the mouse.
@Component({
  selector: 'app-rewards-overlay',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './rewards-overlay.component.html',
  styleUrl: './rewards-overlay.component.scss',
})
export class RewardsOverlayComponent implements OnDestroy {
  private cfg = inject(ConfigService);
  private data = inject(DataService);
  private icons = inject(IconsService);
  private i18n = inject(I18n);

  protected readonly scan = signal<RewardsScanPayload | null>(null);
  // null = still being worked out.
  protected readonly choices = signal<WellChoice[] | null>(null);
  // How many options were read but have no tier.
  private readonly plain = signal(0);
  private readonly unique = signal(false);
  private readonly noTiers = signal(false);
  // Base of the item copied from the Well.
  protected readonly base = signal('');
  private readonly uniques = signal<RewardsScanItem[]>([]);
  protected readonly naming = signal(false);
  private readonly rewards = signal<{ name: string; cat: string }[] | null>(null);
  private readonly prices = signal<Map<string, PriceLine>>(new Map());
  private readonly exPerDiv = signal<number | null>(null);
  private readonly gems = signal<string[]>([]);
  // gemKey → Divine; null = asked and no price.
  private readonly gemPrices = signal<ReadonlyMap<string, number | null>>(new Map());
  private readonly gemsLoading = signal(false);
  private readonly gemAsked = new Map<string, number>();
  private gemRun: Promise<void> = Promise.resolve();
  protected readonly loading = signal(false);
  protected readonly noPrices = signal(false);
  private readonly rewardsReady: Promise<void>;
  private seq = 0;
  private pricesLeague = '';
  // League chosen in the settings when the prices came.
  private pricesChoice = '';
  private shown = 0;
  private subs: (() => void)[] = [];

  protected readonly tagMiddle = TAG_MIDDLE;
  protected readonly tagWidth = TAG_WIDTH;
  protected readonly tagChars = TAG_CHARS;

  protected readonly ask = computed(() => (this.unique() ? 'rscan.unique' : askKey(this.choices() ?? [], this.scan()?.item, this.plain())));
  protected readonly highlight = computed(() => bestChoice(this.choices() ?? []));
  protected readonly wellX = computed(() => this.left(wellCenter((this.choices() ?? []).map((c) => c.option), this.scan()?.header)));

  protected readonly ritualBox = computed(() => {
    const s = this.scan();
    return s ? ritualCardBox(s.grid, s.imgW, s.imgH) : null;
  });

  protected readonly remnant = computed<RemnantRow[]>(() => {
    const s = this.scan();
    const list = this.rewards();
    if (!s || s.kind !== 'remnant' || !list) return [];
    this.data.loaded(); // names in Portuguese arrive with the data
    const names = rewardNames(list.map((r) => r.name), [...this.prices().values()].map((l) => l.name), (en) => this.data.ptName(en));
    return remnantRows(s.lines, names, this.prices(), { imgH: s.imgH, left: s.left ?? 0 }, this.gemNames(), this.gemPrices());
  });
  private readonly gemNames = computed(() => {
    this.data.loaded();
    // The game may be in English with the names of the app in Portuguese.
    return new Map([...this.gems().map((en) => [en, en] as const), ...this.gems().map((en) => [this.name(en), en] as const)]);
  });
  // While a gem is still being priced it could turn out to be the best, so nothing is marked yet.
  protected readonly bestRemnant = computed(() => (this.gemsLoading() ? null : bestReward(this.remnant())));
  protected readonly bestRemnantWord = computed(() => bestWord(this.remnant()));

  protected readonly rows = computed<RitualRow[]>(() => {
    const s = this.scan();
    if (!s || s.kind !== 'ritual') return [];
    return ritualRows([...s.items, ...this.uniques()], this.prices(), this.exPerDiv(), this.cfg.config().rewardsScan?.minExalted ?? 50);
  });
  protected readonly named = computed(() => this.rows().filter((r) => r.item.name));
  // Rows come sorted by price: without one (still loading, no internet) nothing is "worth most".
  protected readonly topRow = computed(() => this.rows().find((r) => r.div !== null) ?? null);
  protected readonly cardRows = computed(() => this.named().slice(0, CARD_ROWS));
  protected readonly moreRows = computed(() => Math.max(0, this.named().filter((r) => r.div !== null).length - CARD_ROWS));

  // progress = the pill while reading (the Well tier tables load here too); fail = the pill with the reason.
  protected readonly mode = computed(() => {
    const s = this.scan();
    if (!s) return 'none';
    if (s.kind === 'progress') return 'progress';
    if (s.kind === 'error') return 'fail';
    if (s.kind === 'ritual') return 'ritual';
    if (s.kind === 'well') return this.choices() === null ? 'progress' : this.choices()?.length || this.unique() ? 'well' : 'fail';
    // A reward newer than the app's list only gets its name with the prices.
    if (s.kind === 'remnant') return this.remnant().length ? 'remnant' : this.rewards() === null || this.loading() ? 'progress' : 'fail';
    return 'fail';
  });

  protected readonly steps = computed<StepView[]>(() => progressSteps(this.scan()?.step ?? 'tiers'));
  protected readonly failText = computed(() => {
    const s = this.scan();
    return s ? failKey(s.kind, s.error, this.noTiers()) : '';
  });

  protected readonly time = computed(() => {
    const s = this.scan();
    return s ? new Date(s.at).toLocaleTimeString(this.i18n.locale(), { hour: '2-digit', minute: '2-digit' }) : '';
  });

  protected readonly closeKey = computed(() => closeKey(this.cfg.config()));
  protected readonly scanKey = computed(() => this.cfg.config().hotkeys.rewardsScan || 'F9');
  protected readonly priceKey = computed(() => this.cfg.config().hotkeys.priceCheck || 'Ctrl+D');

  constructor() {
    document.body.classList.add('hud-mode');
    this.data.load().catch(() => undefined);
    this.icons.load().catch(() => undefined);
    // Loaded with the hidden page, so the first reading does not wait for them.
    void allClasses();
    void uniqueArts();
    this.rewardsReady = fetch('data/runeshape-rewards.json')
      .then((r) => (r.ok ? (r.json() as Promise<RewardFile>) : null))
      .then((f) => {
        this.gems.set(Array.isArray(f?.gems) ? f.gems : []);
        this.rewards.set(Array.isArray(f?.rewards) ? f.rewards : []);
      })
      .catch(() => this.rewards.set([]));
    this.subs.push(
      bridge.rewardsScan.onShow((p) => this.onShow(p)),
      // Closed: the trade site is not asked for prices nobody will see.
      bridge.rewardsScan.onClosed(() => void this.shown++),
    );
    // Reads scan() too: a new error after an error starts its own wait.
    effect((onCleanup) => {
      if (!this.scan() || this.mode() !== 'fail') return;
      const timer = setTimeout(() => bridge.rewardsScan.close(), FAIL_MS);
      onCleanup(() => clearTimeout(timer));
    });
  }

  ngOnDestroy(): void {
    this.subs.forEach((u) => u());
  }

  private onShow(p: RewardsScanPayload): void {
    const my = ++this.shown;
    this.choices.set(null);
    this.base.set('');
    this.uniques.set([]);
    this.noPrices.set(false);
    this.naming.set(p.kind === 'ritual');
    this.scan.set(p);
    // Two frames: the first draws this payload, the second only comes after it is on screen.
    requestAnimationFrame(() => requestAnimationFrame(() => bridge.rewardsScan.painted()));
    if (p.kind === 'well') void this.readWell(p, my);
    if (p.kind === 'ritual') void this.readRitual(p, my);
    if (p.kind === 'remnant') void this.loadRemnant(my);
  }

  // poe.ninja first: the rows it prices show at once, and its rates turn the gem listings into Divine.
  private async loadRemnant(my: number): Promise<void> {
    this.gemsLoading.set(false);
    await this.rewardsReady;
    if (my !== this.shown) return;
    const gems = this.remnant().flatMap((r) => (r.gem ? [r.gem] : []));
    this.gemsLoading.set(gems.length > 0);
    try {
      const league = await this.loadPrices(this.rewardPages());
      if (!league) return;
      // The search of the reading before this one ends first, and its price is used here.
      this.gemRun = this.gemRun.then(() => (my === this.shown ? this.loadGems(gems, league, my) : undefined)).catch(() => undefined);
      await this.gemRun;
    } finally {
      if (my === this.shown) this.gemsLoading.set(false);
    }
  }

  // One gem at a time: the trade site allows few searches, and the price check needs them too. Closing the overlay stops it.
  private async loadGems(gems: readonly GemReward[], league: string, my: number): Promise<void> {
    let ids: ReadonlyMap<string, string> | null = null;
    for (const gem of gems) {
      const key = gemKey(gem);
      if (Date.now() - (this.gemAsked.get(key) ?? 0) < GEM_TTL_MS) continue;
      ids ??= await this.currencyNames();
      const names = ids;
      // Without them only listings in Divine would count.
      if (my !== this.shown || !names.size) return;
      const rows = await this.gemListings(gem, league, my);
      if (rows === 'refused') return; // the next reading tries again
      if (!rows) continue;
      const div = gemValue(rows, (id) => (id === 'divine' ? 1 : (this.prices().get(names.get(id) ?? '')?.div ?? null)));
      if (league !== this.pricesLeague) return;
      this.gemAsked.set(key, Date.now());
      this.gemPrices.update((m) => new Map(m).set(key, div));
    }
  }

  // Trade site currency id → name in lower case, the key of prices().
  private async currencyNames(): Promise<ReadonlyMap<string, string>> {
    const r = await bridge.price.data();
    const groups = (r.ok ? r.data.static : []) as { entries?: { id: string; text?: string }[] }[];
    return new Map(groups.flatMap((g) => (g.entries ?? []).map((e) => [e.id, (e.text ?? '').toLowerCase()] as const)));
  }

  private async gemListings(gem: GemReward, league: string, my: number): Promise<GemListing[] | 'refused' | null> {
    const found = await this.withSlot(() => bridge.price.search(league, gemQuery(gem), BACKGROUND), my);
    if (!found?.ok) return found?.status === BAD_QUERY ? null : 'refused';
    if (!found.data.result.length) return [];
    const rows = await this.withSlot(() => bridge.price.fetch(found.data.result.slice(0, GEM_LISTINGS), found.data.id, BACKGROUND), my);
    return rows?.ok ? (rows.data as GemListing[]) : 'refused';
  }

  // No free slot in the app's own count: waits once, or gives up when it is long. A refusal of the site is never asked again.
  private async withSlot<T>(ask: () => Promise<PriceReply<T>>, my: number): Promise<PriceReply<T> | null> {
    const first = await ask();
    if (first.ok || first.status || !first.retry || first.retry > GEM_WAIT_S) return first;
    await new Promise((r) => setTimeout(r, first.retry! * 1000 + 200));
    return my === this.shown ? ask() : null;
  }

  private rewardPages(): string[] {
    return [...new Set([...(this.rewards() ?? []).map((r) => r.cat), ...REMNANT_EXTRA])];
  }

  private async readRitual(p: RewardsScanPayload, my: number): Promise<void> {
    const { picture, grid } = p;
    const known = grid ? p.items.map((i) => ({ c: Math.round((i.x - grid.x) / grid.cell), r: Math.round((i.y - grid.y) / grid.cell) })) : [];
    const found = picture && grid ? toItems(findUniques(picture, await uniqueArts(), known), grid) : [];
    if (my !== this.shown) return;
    this.uniques.set(found);
    this.naming.set(false);
    const items = [...p.items, ...found];
    if (items.some((i) => i.name)) await this.loadPrices(pagesFor(items));
  }

  // The copied item gives the class. Without it, the options themselves do; its picture only decides when the classes left disagree.
  private async readWell(p: RewardsScanPayload, my: number): Promise<void> {
    const options = wellOptions(p.lines, { imgH: p.imgH, left: p.left ?? 0 });
    const item = wellItem(p.item, p.item && isPtItemText(p.item) ? await this.ptNames() : undefined);
    const classes = await allClasses();
    const own = classesFor(item, classes);
    let lang = item?.lang ?? (this.cfg.config().ui.gameNames === 'pt' ? 'pt' : 'en');
    let fits = classFits(options, own, lang, classes);
    // The names in the app can be in another language than the game.
    if (!item && !fits.length) {
      lang = lang === 'pt' ? 'en' : 'pt';
      fits = classFits(options, own, lang, classes);
    }
    const choices = wellChoices(options, classesDisagree(fits) ? await narrowByArt(fits, p.slot).catch(() => fits) : fits);
    if (my !== this.shown) return;
    this.base.set(item && own !== classes ? item.base : '');
    this.plain.set(plainOptions(options, classes, lang));
    this.unique.set(!!item?.unique);
    this.noTiers.set(isWaystone(item) ? options.length > 0 : !item && !!classes.length && nobodyHas(options, fits));
    this.choices.set(choices);
  }

  private ptNames(): Promise<PtNames> {
    return fetch('data/names-pt.json')
      .then((r) => (r.ok ? (r.json() as Promise<PtNames>) : {}))
      .catch(() => ({}));
  }

  // The league the prices are of; '' = no currency rates.
  private async loadPrices(wanted: string[]): Promise<string> {
    const my = ++this.seq;
    if (/[?&]demo=/.test(location.hash)) {
      this.exPerDiv.set(DEMO_EX_PER_DIV);
      this.prices.set(new Map(DEMO_PRICES.map((l) => [l.name.toLowerCase(), l])));
      this.gemPrices.set(new Map(DEMO_GEMS));
      return '';
    }
    this.loading.set(true);
    this.noPrices.set(false);
    try {
      const l = await bridge.price.leagues();
      if (my !== this.seq) return '';
      const chosen = this.cfg.config().price.league;
      if (!l.ok) {
        if (chosen !== this.pricesChoice) this.dropPrices('');
        this.noPrices.set(true);
        return '';
      }
      const league = chosen && l.data.list.some((x) => x.id === chosen) ? chosen : l.data.suggested;
      // Another league: the old prices would point at the wrong reward until the new ones arrive.
      if (league !== this.pricesLeague) this.dropPrices(league);
      this.pricesChoice = chosen;
      const pages = [...new Set(['Currency', ...wanted])];
      const answers = await Promise.all(pages.map((page) => bridge.price.ninja(league, page)));
      if (my !== this.seq) return '';
      const map = new Map<string, PriceLine>();
      for (const r of answers) {
        if (!r.ok || !r.data) continue;
        if (Number.isFinite(r.data.rates['exalted'])) this.exPerDiv.set(r.data.rates['exalted']);
        for (const line of Object.values(r.data.lines)) addPrice(map, { name: line.name, base: line.base, div: line.value, image: ninjaImage(line.image ?? '') });
      }
      const failed = answers.some((r) => !r.ok);
      this.noPrices.set(failed);
      this.prices.update((old) => (failed ? new Map([...old, ...map]) : map));
      return answers[0].ok && answers[0].data ? league : '';
    } finally {
      if (my === this.seq) this.loading.set(false);
    }
  }

  private dropPrices(league: string): void {
    this.pricesLeague = league;
    this.prices.set(new Map());
    this.exPerDiv.set(null);
    this.gemAsked.clear();
    this.gemPrices.set(new Map());
  }

  protected pending(r: RemnantRow): boolean {
    return r.gem ? this.gemsLoading() && !this.gemPrices().has(gemKey(r.gem)) : this.loading();
  }

  protected left(x: number): number {
    return frac(x, this.scan()?.imgW ?? 1) * 100;
  }

  protected top(y: number): number {
    return frac(y, this.scan()?.imgH ?? 1) * 100;
  }

  protected name(en: string): string {
    return this.data.gameName(en);
  }

  protected icon(r: RitualRow): string {
    return r.item.art || this.icons.get(r.name) || r.image;
  }

  // Big amounts in Divine Orbs, the rest in Exalted Orbs (always with the currency picture).
  protected price(div: number | null): PriceView | null {
    if (div === null) return null;
    const exDiv = this.exPerDiv();
    const inDiv = !exDiv || div >= 1;
    const cur = inDiv ? DIVINE : EXALTED;
    return { text: formatAmount(inDiv ? div : div * exDiv, this.i18n.locale()), icon: this.icons.get(cur), cur: this.data.gameName(cur) };
  }

  protected middle(c: WellChoice): number {
    return this.top(c.option.y + c.option.h / 2);
  }

  // "T2", or "T2–T5" when the numbers fit more than one tier or the item's class could not be told.
  protected tierText(c: WellChoice): string {
    return tierSpan(c);
  }

  // The roll only means something inside one known tier.
  protected oneTier(c: WellChoice): boolean {
    return c.info.sure && c.info.tierMax === c.info.tier;
  }

  protected remnantX(): number {
    const s = this.scan();
    return s ? frac((s.left ?? 0) + REMNANT_PRICE_X * s.imgH, s.imgW) * 100 : 0;
  }

  protected moreKey(): string {
    return this.moreRows() === 1 ? 'rscan.more.one' : 'rscan.more';
  }

  protected range(c: WellChoice): string {
    const loc = this.i18n.locale();
    return c.info.min.toLocaleString(loc) + '–' + c.info.max.toLocaleString(loc);
  }

  protected value(c: WellChoice): string {
    return c.info.value.toLocaleString(this.i18n.locale());
  }
}
