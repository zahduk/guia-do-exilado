import { Injectable, computed, inject, signal } from '@angular/core';
import { bridge, type PobTraderResultItem } from '../background/bridge';
import { DataService } from '../background/data.service';
import { tradeSiteUrl } from '../background/trade-site';
import { I18n } from '../i18n/i18n';
import { PobUpgradeStore } from './pob-upgrade.store';
import { UpgradeSearchService } from './upgrade-search.service';

export interface ListingNotice {
  readonly id: string;
  // Search it came from: a new one starts clean.
  readonly query: string;
  readonly text: string;
  readonly bad: boolean;
}

// What a listing can do, for the buttons of the list and of the panel.
@Injectable({ providedIn: 'root' })
export class ListingActionsService {
  private readonly search = inject(UpgradeSearchService);
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);
  private readonly sold = inject(PobUpgradeStore).sold;

  // Id of the listing whose seller is being visited.
  readonly travelling = signal('');
  private readonly said = signal<ListingNotice | null>(null);
  readonly notice = computed(() => {
    const n = this.said();
    return n && n.query === this.queryId() ? n : null;
  });

  clear(): void {
    this.said.set(null);
  }

  canTravel(it: PobTraderResultItem): boolean {
    return !!it.hideout_token && !this.sold().has(it.id);
  }

  tradeUrl(it: PobTraderResultItem): string {
    return it.exact_search_url || this.search.result()?.fullTradeUrl || '';
  }

  open(it: PobTraderResultItem): void {
    const url = this.tradeUrl(it);
    if (url) void bridge.files.openExternal(tradeSiteUrl(url, this.data.namesMode()));
  }

  // Same as the trade site's "Travel to Hideout": one request per click; the button stays for another try.
  async travel(it: PobTraderResultItem): Promise<void> {
    const { id, hideout_token: token } = it;
    if (!token || this.travelling() || !this.canTravel(it)) return;
    this.travelling.set(id);
    try {
      const r = await bridge.price.travel(token, id, this.queryId());
      if (!r.ok && r.code === 'sold') this.sold.update((s) => new Set([...s, id]));
      const went = r.ok && r.data.success;
      this.tell(id, went ? this.i18n.t('price.travelOk') : this.i18n.t('price.travelFail', { why: r.ok ? '' : r.error }), !went);
    } catch {
      this.tell(id, this.i18n.t('price.travelFail', { why: '' }), true);
    } finally {
      this.travelling.set('');
    }
  }

  async copy(id: string, text: string, what: 'whisper' | 'item'): Promise<void> {
    const ok = await bridge.clipboard.write(text).catch(() => false);
    this.tell(id, this.i18n.t(ok ? 'pob.up.copied.' + what : 'regex.copyFail'), !ok);
  }

  private tell(id: string, text: string, bad: boolean): void {
    this.said.set({ id, query: this.queryId(), text, bad });
  }

  private queryId(): string {
    return this.search.result()?.queryId ?? '';
  }
}
