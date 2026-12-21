import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject, signal } from '@angular/core';
import type { RewardsScanPayload } from '../background/bridge';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { IconsService } from '../background/icons.service';
import { I18n, TPipe } from '../i18n/i18n';
import { allTiers } from '../item-check/mod-tiers-data';
import type { TierIndex } from '../item-check/mod-tiers';
import { tierClass, tierCountKey } from '../item-check/mod-tiers';
import { formatAmount } from '../runes/runes-logic';
import { ninjaImage } from '../ui/ninja-image';
import { DEMO_EX_PER_DIV, DEMO_PRICES } from './rewards-scan-demo';
import { failKey, frac, pagesFor, progressSteps, ritualRows, rollSpot, wellCardBox, wellChoices, type PriceLine, type RitualRow, type StepView, type WellChoice } from './rewards-logic';

const DIVINE = 'Divine Orb';
const EXALTED = 'Exalted Orb';
// Cheap rewards fold into "+ n more" on the card.
const CARD_ROWS = 6;
// The error pill closes itself after this.
const FAIL_MS = 4500;

interface PriceView {
  text: string;
  icon: string;
  cur: string;
}

// Experimental (experimental.json). Shows what one key press read from the game window; the window never takes the mouse.
@Component({
  selector: 'app-rewards-overlay',
  imports: [TPipe],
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
  private readonly tiers = signal<TierIndex | null>(null);
  private tiersLang = '';
  private readonly prices = signal<Map<string, PriceLine>>(new Map());
  private readonly exPerDiv = signal<number | null>(null);
  protected readonly loading = signal(false);
  private seq = 0;
  private unsub: () => void;

  protected readonly choices = computed<WellChoice[]>(() => {
    const s = this.scan();
    const ix = this.tiers();
    return s && s.kind === 'text' && ix ? wellChoices(s.lines, ix) : [];
  });
  protected readonly best = computed(() => this.choices()[0] ?? null);
  protected readonly wellBox = computed(() => {
    const s = this.scan();
    return s ? wellCardBox(s.lines, this.choices(), s.imgW, s.imgH) : null;
  });

  protected readonly rows = computed<RitualRow[]>(() => {
    const s = this.scan();
    if (!s || s.kind !== 'ritual') return [];
    return ritualRows(s.items, this.prices(), this.exPerDiv(), this.cfg.config().rewardsScan?.minExalted ?? 50);
  });
  protected readonly cardRows = computed(() => this.rows().slice(0, CARD_ROWS));
  protected readonly moreRows = computed(() => Math.max(0, this.rows().length - CARD_ROWS));

  // progress = the pill while reading (the Well tier tables load here too); fail = the pill with the reason.
  protected readonly mode = computed(() => {
    const s = this.scan();
    if (!s) return 'none';
    if (s.kind === 'progress') return 'progress';
    if (s.kind === 'error') return 'fail';
    if (s.kind === 'ritual') return 'ritual';
    if (!this.tiers()) return 'progress';
    return this.choices().length ? 'well' : 'fail';
  });

  protected readonly steps = computed<StepView[]>(() => progressSteps(this.scan()?.step ?? 'tiers'));
  protected readonly failText = computed(() => {
    const s = this.scan();
    return s ? failKey(s.kind, s.error) : '';
  });

  protected readonly time = computed(() => {
    const s = this.scan();
    return s ? new Date(s.at).toLocaleTimeString(this.i18n.locale(), { hour: '2-digit', minute: '2-digit' }) : '';
  });

  protected readonly priceKey = computed(() => this.cfg.config().hotkeys.priceCheck || 'Ctrl+D');

  constructor() {
    document.body.classList.add('hud-mode');
    this.data.load().catch(() => undefined);
    this.icons.load().catch(() => undefined);
    this.unsub = bridge.rewardsScan.onShow((p) => this.onShow(p));
    // Reads scan() too: a new error after an error starts its own wait.
    effect((onCleanup) => {
      if (!this.scan() || this.mode() !== 'fail') return;
      const timer = setTimeout(() => bridge.rewardsScan.close(), FAIL_MS);
      onCleanup(() => clearTimeout(timer));
    });
  }

  ngOnDestroy(): void {
    this.unsub();
  }

  private onShow(p: RewardsScanPayload): void {
    this.scan.set(p);
    if (p.kind === 'text') {
      const lang = this.cfg.config().ui.gameNames === 'pt' ? 'pt' : 'en';
      if (lang !== this.tiersLang) this.tiers.set(null);
      this.tiersLang = lang;
      void allTiers(lang).then((ix) => this.tiersLang === lang && this.tiers.set(ix));
    }
    if (p.kind === 'ritual' && p.items.length) void this.loadPrices(p);
  }

  private async loadPrices(p: RewardsScanPayload): Promise<void> {
    const my = ++this.seq;
    if (/[?&]demo=/.test(location.hash)) {
      this.exPerDiv.set(DEMO_EX_PER_DIV);
      return this.prices.set(new Map(DEMO_PRICES.map((l) => [l.name.toLowerCase(), l])));
    }
    this.loading.set(true);
    try {
      const l = await bridge.price.leagues();
      if (!l.ok) return;
      const wanted = this.cfg.config().price.league;
      const league = wanted && l.data.list.some((x) => x.id === wanted) ? wanted : l.data.suggested;
      const pages = [...new Set(['Currency', ...pagesFor(p.items)])];
      const answers = await Promise.all(pages.map((page) => bridge.price.ninja(league, page)));
      if (my !== this.seq) return;
      const map = new Map<string, PriceLine>();
      for (const r of answers) {
        if (!r.ok || !r.data) continue;
        if (Number.isFinite(r.data.rates['exalted'])) this.exPerDiv.set(r.data.rates['exalted']);
        for (const line of Object.values(r.data.lines)) map.set(line.name.toLowerCase(), { name: line.name, div: line.value, image: ninjaImage(line.image ?? '') });
      }
      this.prices.set(map);
    } finally {
      if (my === this.seq) this.loading.set(false);
    }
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
    return this.icons.get(r.name) || r.image;
  }

  // Big amounts in Divine Orbs, the rest in Exalted Orbs (always with the currency picture).
  protected price(r: RitualRow): PriceView | null {
    if (r.div === null) return null;
    const exDiv = this.exPerDiv();
    const inDiv = !exDiv || r.ex === null || r.ex >= exDiv;
    const cur = inDiv ? DIVINE : EXALTED;
    return { text: formatAmount(inDiv ? r.div : (r.ex ?? 0), this.i18n.locale()), icon: this.icons.get(cur), cur: this.data.gameName(cur) };
  }

  protected tierCls(c: WellChoice): string {
    return c.rank === 1 ? 'best' : tierClass(c.info.tier, c.info.tiers);
  }

  protected pct(roll: number): number {
    return Math.round(roll * 100);
  }

  protected tierKey(c: WellChoice): string {
    return tierCountKey('rscan.why.tier', c.info.tiers);
  }

  protected moreKey(): string {
    return this.moreRows() === 1 ? 'rscan.more.one' : 'rscan.more';
  }

  protected spot(c: WellChoice): string {
    return 'rscan.why.' + rollSpot(c.info.roll);
  }

  protected range(c: WellChoice): string {
    const loc = this.i18n.locale();
    return c.info.min.toLocaleString(loc) + '–' + c.info.max.toLocaleString(loc);
  }

  protected value(c: WellChoice): string {
    return c.info.value.toLocaleString(this.i18n.locale());
  }
}
