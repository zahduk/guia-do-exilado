import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import type { PobTraderSearchResult, PobTraderUnique } from '../background/bridge';
import { DataService } from '../background/data.service';
import { warningText } from '../compare/compare-text';
import { I18n, TPipe } from '../i18n/i18n';
import { WaystoneTradeService } from '../map-check/waystone-trade.service';
import { IconComponent } from '../ui/icon.component';
import { PobUpgradeStore } from './pob-upgrade.store';
import { UpgradeSearchService } from './upgrade-search.service';
import { UpgraderGearService } from './upgrader-gear.service';

// The price is of a common copy; a cheaper one may still fit the player's limit.
const OVER_LIMIT = 1.5;
// Shown before "see all": two rows of the widest window.
const FIRST = 10;

// Every unique of the slot, best first, over the listings: the site is only asked for the one that is clicked.
@Component({
  selector: 'app-unique-ranking',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './unique-ranking.component.html',
  styleUrl: './unique-ranking.component.scss',
})
export class UniqueRankingComponent {
  protected readonly search = inject(UpgradeSearchService);
  protected readonly store = inject(PobUpgradeStore);
  private readonly gear = inject(UpgraderGearService);
  private readonly trade = inject(WaystoneTradeService);
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);

  readonly result = input.required<PobTraderSearchResult>();
  protected readonly all = signal(false);
  protected readonly uniques = computed(() => this.result().uniques ?? []);
  protected readonly picked = computed(() => this.uniques().find((u) => u.name === this.store.uniquePicked()) ?? null);
  protected readonly shown = computed(() => (this.all() ? this.uniques() : this.uniques().filter((u, i) => i < FIRST || !!this.found(u) || u === this.picked())));
  protected readonly noneBetter = computed(() => !!this.uniques().length && !this.uniques().some((u) => u.score_percent > 0 && !u.wear_warnings?.length));
  protected readonly ownRunes = computed(() => this.search.takesRunes() && !!this.search.activeSlot()?.equipped && this.store.uniquesAsked()?.augmentBehaviour === 'Copy Current');
  protected readonly searched = computed(() => Object.keys(this.result().uniquesFound ?? {}).length);
  protected readonly maxLevel = computed(() => this.store.uniquesAsked()?.maxLevel ?? 0);
  protected readonly notCounted = computed(() => this.picked()?.lines.filter((l) => !l.counted).length ?? 0);

  protected found(u: PobTraderUnique): NonNullable<PobTraderSearchResult['uniquesFound']>[string] | undefined {
    return this.result().uniquesFound?.[u.name];
  }

  protected image(u: PobTraderUnique): string {
    return this.gear.imageOf({ name: u.name, base: u.base_name, rarity: 'unique' });
  }

  // What the card says under the name.
  protected state(u: PobTraderUnique): { text: string; bad?: boolean } {
    const t = (key: string, params?: Record<string, string>) => this.i18n.t('upg.uniq.' + key, params);
    const f = this.found(u);
    if (f?.shown) return { text: t('found', { shown: this.search.fmtNum(f.shown, 0), n: this.search.fmtNum(f.total, 0) }) };
    if (f && !f.total) return { text: t('zero') };
    if (!u.on_site) return { text: t('offSite') };
    if (u.wear_warnings?.length) return { text: this.i18n.t('compare.verdict.NOT_VIABLE'), bad: true };
    if (this.overPrice(u)) return { text: t('overPrice') };
    return { text: t('search') };
  }

  // Without a currency the site reads the limit in Exalted Orbs.
  private overPrice(u: PobTraderUnique): boolean {
    const limit = (this.search.maxPrice() ?? 0) * (this.result().currencyRates[this.search.maxPriceType() || 'exalted'] ?? 0);
    return limit > 0 && !!u.price_div && u.price_div > limit * OVER_LIMIT;
  }

  // Below one Divine Orb the players think in Exalted Orbs.
  protected price(u: PobTraderUnique): { amount: string; img: string; name: string } | null {
    if (!u.price_div) return null;
    const exalted = this.result().currencyRates['exalted'];
    const small = u.price_div < 1 && !!exalted;
    const cur = this.trade.currencies().find((c) => c.id === (small ? 'exalted' : 'divine'));
    const value = small ? u.price_div / exalted : u.price_div;
    return { amount: this.search.fmtNum(value, value < 0.1 ? 2 : value < 10 ? 1 : 0), img: cur ? this.trade.currencyImage(cur) : '', name: cur ? this.data.gameName(cur.text) : small ? 'exalted' : 'divine' };
  }

  protected warnings(u: PobTraderUnique): string[] {
    const spirit = u.spirit_short;
    return [
      ...[...(u.wear_warnings ?? []), ...(u.cap_warnings ?? [])].map((w) => warningText(this.i18n, w)),
      ...(spirit ? [this.i18n.t(spirit.unverified ? 'compare.warn.SPIRIT_SHORTAGE_UNVERIFIED' : 'compare.warn.SPIRIT_SHORTAGE', { n: spirit.missing })] : []),
    ];
  }

  protected canSearchMore(u: PobTraderUnique): boolean {
    const f = this.found(u);
    return u.on_site && (!f || f.more);
  }

  protected pick(u: PobTraderUnique): void {
    const old = this.search.copiesOld();
    const off = this.store.uniquePicked() === u.name && !old;
    this.store.uniquePicked.set(off ? '' : u.name);
    this.store.selectedId.set('');
    if (!off && u.on_site && (old || !this.found(u))) void this.search.searchCopies(u, this.search.fetchPages());
  }

  protected more(u: PobTraderUnique): void {
    void this.search.searchCopies(u, (this.found(u)?.pages ?? 0) + this.search.fetchPages());
  }
}
