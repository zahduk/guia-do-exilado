import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { ServiceItem } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { BusyDirective } from '../ui/busy.directive';
import { IconComponent } from '../ui/icon.component';
import { type SelectOption } from '../ui/select.component';
import { ServicesBrowseComponent } from './services-browse.component';
import { SvcHoursComponent, SvcPicComponent, SvcPriceComponent, SvcWhoComponent } from './services-bits.component';
import { ServicesState } from './services.state';
import { ServicesChoices, listingsTable } from './services-table';
import { fmtAmount, hoursText, toViewer, wholeOf } from './services-view';

// Mercado tab: items in bulk, priced per unit; the detail picks how many to whisper for.
@Component({
  selector: 'app-services-market',
  imports: [BusyDirective, TPipe, IconComponent, ServicesBrowseComponent, SvcHoursComponent, SvcPicComponent, SvcPriceComponent, SvcWhoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './services-market.component.html',
  styleUrls: ['./services-shared.scss', './services-market.component.scss'],
})
export class ServicesMarketComponent {
  protected readonly state = inject(ServicesState);
  private i18n = inject(I18n);

  protected readonly table = listingsTable(this.state, inject(ServicesChoices), 'sell');
  protected readonly open = signal(0);
  // Quantity typed in the open detail, kept as text: writing the number back would erase it halfway ("1.").
  protected readonly qtyText = signal('');
  protected readonly qty = computed(() => wholeOf(this.qtyText()));

  protected readonly sortOptions = computed<SelectOption[]>(() => [
    { value: 'best', label: this.i18n.t('svc.sort.best') },
    { value: 'price', label: this.i18n.t('svc.sort.price') },
    { value: 'qty', label: this.i18n.t('svc.sort.qty') },
    { value: 'rep', label: this.i18n.t('svc.sort.rep') },
  ]);
  protected readonly current = computed(() => this.table.all().find((s) => s.id === this.open()) ?? null);
  protected readonly qtyProblem = computed(() => {
    const s = this.current();
    const n = this.qty();
    if (!s) return '';
    if (!Number.isInteger(n) || n < (s.minQty ?? 1)) return 'svc.deal.below';
    if (n > (s.qty ?? 0)) return 'svc.deal.above';
    return '';
  });

  protected num(n: number): string {
    return fmtAmount(n, this.i18n.lang());
  }

  protected toggle(s: ServiceItem): void {
    if (this.open() === s.id) return this.open.set(0);
    this.open.set(s.id);
    this.qtyText.set(String(s.minQty ?? 1));
  }

  protected mine(s: ServiceItem): boolean {
    return this.state.myIds().has(s.id);
  }

  protected hours(s: ServiceItem): string {
    return s.schedule ? hoursText(this.i18n, toViewer(s.schedule, this.state.now())) : this.i18n.t('svc.hours.none');
  }

  protected whisper(e: Event, s: ServiceItem, qty: number, mode: 'whisper' | 'copy' = 'whisper'): void {
    e.stopPropagation();
    void this.state.request(s, mode, qty);
  }
}
