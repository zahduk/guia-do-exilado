import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { tradeSiteUrl, travelSpent } from '../background/trade-site';
import { bridge, type PobTraderResultItem } from '../background/bridge';
import { DataService } from '../background/data.service';
import { PobService } from '../background/pob.service';
import { ChangeRowsComponent, type ChangeRow } from '../compare/change-rows.component';
import { groupPobLines, pobLines } from '../compare/compare-view';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { beforeAfter } from './gear-slots';
import { cardOfListing } from './item-card';
import { ItemCardComponent } from './item-card.component';
import { mainNumbers, sheetNumber } from './pob-sheet';
import { PobUpgradeStore } from './pob-upgrade.store';
import { UpgradeSearchService } from './upgrade-search.service';

const SAME_PCT = 0.05;

// The picked listing: what it is, what it changes and how to buy it.
@Component({
  selector: 'app-listing-panel',
  imports: [TPipe, IconComponent, ItemCardComponent, ChangeRowsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './listing-panel.component.html',
  styleUrl: './listing-panel.component.scss',
})
export class ListingPanelComponent {
  protected readonly search = inject(UpgradeSearchService);
  private readonly pob = inject(PobService);
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);

  readonly item = input.required<PobTraderResultItem>();
  readonly image = input('');
  readonly name = input('');
  readonly price = input<{ amount: string; img: string; name: string } | null>(null);
  readonly test = output<void>();

  protected readonly allOpen = signal(false);
  // Gone when another listing is picked.
  protected readonly notice = linkedSignal({ source: () => this.item().id, computation: () => '' });
  protected readonly travelling = signal(false);
  private readonly usedTravel = inject(PobUpgradeStore).usedTravel;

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

  protected readonly rows = computed<ChangeRow[]>(() => {
    const it = this.item();
    const now = mainNumbers(this.pob.loadedBuild());
    return [this.row('primary_offense', it.dps_delta, it.dps_pct, now.dps), this.row('ehp', it.ehp_delta, it.ehp_pct, now.ehp)];
  });
  protected readonly groups = computed(() => groupPobLines(pobLines(this.item().compare_lines, this.i18n.locale())));
  protected readonly lineCount = computed(() => this.item().compare_lines.length);

  protected readonly canTravel = computed(() => {
    const token = this.item().hideout_token;
    return !!token && !this.usedTravel().has(token);
  });

  private row(key: string, delta: number, pct: number, now: number | null): ChangeRow {
    const v = beforeAfter(delta, pct, now);
    const show = (n: number | undefined) => (n === undefined ? '—' : sheetNumber(n, this.i18n.locale()));
    const same = Math.abs(pct) < SAME_PCT;
    return {
      key,
      label: this.i18n.t('compare.row.' + key),
      cur: show(v?.before),
      cand: show(v?.after),
      delta: this.search.fmtPct(pct),
      tone: same ? 'neu' : pct > 0 ? 'pos' : 'neg',
    };
  }

  protected open(): void {
    const url = this.item().exact_search_url || this.search.result()?.fullTradeUrl;
    if (url) void bridge.files.openExternal(tradeSiteUrl(url, this.data.namesMode()));
  }

  // Same as the trade site's "Travel to Hideout": one request per click; the token is dropped after it, so a dead one never goes back.
  protected async travel(): Promise<void> {
    const { id, hideout_token: token } = this.item();
    // Another listing may be picked before the answer.
    const tell = (text: string) => this.item().id === id && this.notice.set(text);
    if (!token || this.travelling() || !this.canTravel()) return;
    this.travelling.set(true);
    try {
      const r = await bridge.price.travel(token);
      if (travelSpent(r)) this.usedTravel.update((s) => new Set([...s, token]));
      tell(r.ok && r.data.success ? this.i18n.t('price.travelOk') : this.i18n.t('price.travelFail', { why: r.ok ? '' : r.error }));
    } catch {
      tell(this.i18n.t('price.travelFail', { why: '' }));
    } finally {
      this.travelling.set(false);
    }
  }

  protected copy(text: string, what: 'whisper' | 'item'): void {
    void bridge.clipboard.write(text);
    this.notice.set(this.i18n.t('pob.up.copied.' + what));
  }
}
