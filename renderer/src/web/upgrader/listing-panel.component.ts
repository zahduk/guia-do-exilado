import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import type { PobTraderResultItem } from '../background/bridge';
import { ChangeRowsComponent, type ChangeRow } from '../compare/change-rows.component';
import { warningText } from '../compare/compare-text';
import { groupPobLines, pobLines } from '../compare/compare-view';
import { I18n, TPipe } from '../i18n/i18n';
import { BusyDirective } from '../ui/busy.directive';
import { IconComponent } from '../ui/icon.component';
import { cardOfListing } from './item-card';
import { ItemCardComponent } from './item-card.component';
import { ListingActionsService } from './listing-actions.service';
import { sheetNumber } from './pob-sheet';
import { UpgradeSearchService } from './upgrade-search.service';

const SAME_PCT = 0.05;

// The picked listing: what it is, what it changes and how to buy it.
@Component({
  selector: 'app-listing-panel',
  imports: [BusyDirective, TPipe, IconComponent, ItemCardComponent, ChangeRowsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './listing-panel.component.html',
  styleUrl: './listing-panel.component.scss',
})
export class ListingPanelComponent {
  protected readonly search = inject(UpgradeSearchService);
  protected readonly actions = inject(ListingActionsService);
  private readonly i18n = inject(I18n);

  readonly item = input.required<PobTraderResultItem>();
  readonly image = input('');
  readonly name = input('');
  readonly price = input<{ amount: string; img: string; name: string } | null>(null);
  readonly test = output<void>();

  protected readonly allOpen = signal(false);
  protected readonly notice = computed(() => {
    const n = this.actions.notice();
    return n?.id === this.item().id ? { text: n.text, bad: n.bad } : { text: '', bad: false };
  });
  protected readonly travelling = computed(() => this.actions.travelling() === this.item().id);

  protected readonly base = computed(() => this.search.itemName(this.item().card.base_name));
  protected readonly card = computed(() => {
    const c = this.item().card;
    const t = (k: string) => this.i18n.t('pob.up.' + k);
    const props = [
      ...(c.req_level ? [{ label: t('reqLevel'), value: String(c.req_level) }] : []),
      ...(c.ilvl ? [{ label: t('ilvl'), value: String(c.ilvl) }] : []),
    ];
    const flags = (['corrupted', 'mirrored', 'sanctified'] as const).filter((f) => c[f]).map(t);
    return cardOfListing(c, props, flags);
  });

  protected readonly warnings = computed(() => [...(this.item().wear_warnings ?? []), ...(this.item().cap_warnings ?? [])].map((w) => warningText(this.i18n, w)));
  protected readonly emptySockets = computed(() => {
    const n = this.item().card.empty_sockets ?? 0;
    // The other options already put runes in them, or judge the item without any.
    return n && this.search.measuredAsSold() ? this.i18n.t(n === 1 ? 'upg.emptySockets.one' : 'upg.emptySockets', { n }) : '';
  });
  protected readonly rows = computed<ChangeRow[]>(() => {
    const it = this.item();
    return [this.row('primary_offense', it.base_dps, it.dps_delta, it.dps_pct), this.row('ehp', it.base_ehp, it.ehp_delta, it.ehp_pct)];
  });
  protected readonly groups = computed(() => groupPobLines(pobLines(this.item().compare_lines, this.i18n.locale())));
  protected readonly lineCount = computed(() => this.item().compare_lines.length);

  protected readonly canTravel = computed(() => this.actions.canTravel(this.item()));

  private row(key: string, base: number, delta: number, pct: number): ChangeRow {
    const same = Math.abs(pct) < SAME_PCT;
    return {
      key,
      label: this.i18n.t('compare.row.' + key),
      cur: sheetNumber(base, this.i18n.locale()),
      cand: sheetNumber(base + delta, this.i18n.locale()),
      delta: this.search.fmtPct(pct),
      tone: same ? 'neu' : pct > 0 ? 'pos' : 'neg',
    };
  }

  protected travel(): Promise<void> {
    return this.actions.travel(this.item());
  }

  protected copy(text: string, what: 'whisper' | 'item'): Promise<void> {
    return this.actions.copy(this.item().id, text, what);
  }
}
