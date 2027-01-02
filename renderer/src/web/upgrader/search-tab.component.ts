import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TradeSiteService } from '../background/trade-site.service';
import { bridge, type PobTraderResultItem, type PobTraderSearchResult } from '../background/bridge';
import { DataService } from '../background/data.service';
import { I18n, TPipe } from '../i18n/i18n';
import { WaystoneTradeService } from '../map-check/waystone-trade.service';
import { BusyDirective } from '../ui/busy.directive';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { GearStripComponent } from './gear-strip.component';
import { ListingActionsService } from './listing-actions.service';
import { ListingPanelComponent } from './listing-panel.component';
import { SORT_MODES, cannotWear, isBetter, sortListings } from './listings';
import { PobUpgradeStore } from './pob-upgrade.store';
import { SearchFiltersComponent } from './search-filters.component';
import { SearchOptionsComponent } from './search-options.component';
import { SearchStatusComponent } from './search-status.component';
import { UniqueRankingComponent } from './unique-ranking.component';
import { UpgradeSearchService } from './upgrade-search.service';
import { UpgraderGearService } from './upgrader-gear.service';

@Component({
  selector: 'app-search-tab',
  imports: [BusyDirective, FormsModule, TPipe, IconComponent, SelectComponent, GearStripComponent, ListingPanelComponent, SearchFiltersComponent, SearchOptionsComponent, SearchStatusComponent, UniqueRankingComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './search-tab.component.html',
  styleUrl: './search-tab.component.scss',
})
export class SearchTabComponent {
  protected readonly search = inject(UpgradeSearchService);
  protected readonly gear = inject(UpgraderGearService);
  protected readonly actions = inject(ListingActionsService);
  protected readonly store = inject(PobUpgradeStore);
  private readonly trade = inject(WaystoneTradeService);
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);
  private readonly site = inject(TradeSiteService);
  readonly testItem = output<string>();

  protected readonly cannotWear = cannotWear;
  protected readonly round = (n: number | undefined): number => Math.round(n ?? 0);
  protected readonly options = signal(false);
  protected readonly weightsOpen = signal(false);
  protected readonly copied = linkedSignal({ source: this.search.result, computation: () => false });
  protected readonly sortMode = this.store.sortMode;
  protected readonly sortOptions = computed<SelectOption[]>(() => SORT_MODES.map((v) => ({ value: v, label: this.i18n.t('pob.up.sort.' + v) })));

  private readonly listed = computed(() => {
    const r = this.search.result();
    const only = r?.uniques ? this.store.uniquePicked() : '';
    return (r?.items ?? []).filter((x) => !only || x.unique === only);
  });
  protected readonly items = computed(() => sortListings(this.store.onlyBetter() ? this.listed().filter(isBetter) : this.listed(), this.sortMode()));
  protected readonly better = computed(() => this.listed().filter(isBetter).length);
  // The ranking of uniques has its own words for this, and an empty list says it by itself.
  protected readonly noneBetter = computed(() => !!this.items().length && !this.search.result()?.uniques && !this.better());
  // Without the prices of poe.ninja only listings in the same currency can be put in order.
  protected readonly pricesUnknown = computed(() => {
    const r = this.search.result();
    return r?.ratesKnown === false && /price/i.test(this.sortMode()) && new Set(r.items.map((x) => x.price_currency)).size > 1;
  });
  // The ranking of uniques before any of them is searched: there are no listings to count or sort.
  protected readonly onlyRanked = computed(() => {
    const r = this.search.result();
    return !!r?.uniques && !Object.keys(r.uniquesFound ?? {}).length;
  });
  // With uniques, each one is a search of its own: the link is of the one picked.
  protected readonly siteUrl = computed(() => {
    const r = this.search.result();
    return (r?.uniques ? r.uniquesFound?.[this.store.uniquePicked()]?.url : r?.fullTradeUrl) ?? '';
  });
  protected readonly noSearch = computed(() => ['flask', 'charm'].includes(this.gear.selected()?.kind ?? ''));
  protected readonly active = computed(() => this.items().find((x) => x.id === this.store.selectedId()) ?? this.items()[0] ?? null);

  constructor() {
    this.actions.clear();
  }

  protected toggleOptions(): void {
    this.options.update((v) => !v);
    if (this.options()) this.search.openOptions();
  }

  protected select(id: string): void {
    this.actions.clear();
    this.store.selectedId.set(id);
  }

  // The answer shows in the panel, so that listing becomes the picked one.
  protected travel(it: PobTraderResultItem): void {
    this.select(it.id);
    void this.actions.travel(it);
  }

  // The numbers the player added to "what matters": without them the first place looks wrong. Damage and life have their own.
  protected otherStats(it: PobTraderResultItem): PobTraderResultItem['stat_details'] {
    return it.stat_details.filter((d) => d.weight_mult > 0 && !['FullDPS', 'TotalEHP'].includes(d.stat) && Math.abs(d.percent_change) > 0.05).slice(0, 3);
  }

  protected none(r: PobTraderSearchResult): string {
    if (this.listed().length) return this.i18n.t('upg.noneBetter', { n: this.search.fmtNum(this.listed().length, 0) });
    if (r.uniques) {
      if (this.search.searching()) return '';
      const picked = this.store.uniquePicked();
      if (!picked && r.uniques.length && this.onlyRanked()) return this.i18n.t('upg.uniq.pick');
      // Not searched: its card in the ranking says why.
      return (picked ? r.uniquesFound?.[picked] : !this.onlyRanked()) ? this.i18n.t('upg.uniq.none') : '';
    }
    if (r.filteredOutCount) return this.i18n.t('upg.wrongSlot', { slot: this.search.slotName(this.search.activeSlot()) });
    return this.store.resultSlot()?.empty ?? '';
  }

  protected image(it: PobTraderResultItem): string {
    return it.card.icon || this.gear.baseImage(it.base_name);
  }

  protected name(it: PobTraderResultItem): string {
    return this.search.itemName(it.name) || this.search.itemName(it.base_name);
  }

  protected price(it: PobTraderResultItem): { amount: string; img: string; name: string } | null {
    if (it.price_amount === null || !it.price_currency) return null;
    const cur = this.trade.currencies().find((c) => c.id === it.price_currency);
    return { amount: this.search.fmtNum(it.price_amount), img: cur ? this.trade.currencyImage(cur) : '', name: cur ? this.data.gameName(cur.text) : it.price_currency };
  }

  protected openSite(url: string): Promise<void> {
    return this.site.open(url);
  }

  protected async copyLink(url: string): Promise<void> {
    if (await bridge.clipboard.write(url).catch(() => false)) this.copied.set(true);
  }
}
