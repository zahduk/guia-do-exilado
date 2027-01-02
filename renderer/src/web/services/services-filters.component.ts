import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, input, linkedSignal, signal } from '@angular/core';
import type { ServiceCurrency, ServiceRepTier } from '../background/bridge';
import { amountText, parseAmount } from '../economy/economy-trade';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { SvcTierComponent } from './services-bits.component';
import { ServicesState } from './services.state';
import type { ListingsTable } from './services-table';
import { CURRENCY_IMAGES, CURRENCY_NAMES, TIERS } from './services-view';

const COINS: readonly ServiceCurrency[] = ['divine', 'exalted', 'chaos', 'mirror'];
// More than two names do not fit in the button.
const NAMED_TIERS = 2;

// Rating and price filters of a list, one menu each.
@Component({
  selector: 'app-svc-filters',
  imports: [TPipe, IconComponent, SvcTierComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:pointerdown)': 'outside($event)', '(focusout)': 'leave($event)', '(keydown.escape)': 'dismiss()' },
  templateUrl: './services-filters.component.html',
  styleUrls: ['./services-pop.scss', './services-filters.component.scss'],
})
export class ServicesFiltersComponent {
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private injector = inject(Injector);
  private i18n = inject(I18n);
  private state = inject(ServicesState);
  readonly table = input.required<ListingsTable>();

  protected readonly tiers = TIERS;
  protected readonly coins = COINS;
  protected readonly images = CURRENCY_IMAGES;
  protected readonly names = CURRENCY_NAMES;
  protected readonly open = signal<'' | 'tier' | 'price'>('');
  protected readonly filter = computed(() => this.table().filter());

  protected readonly tierLabel = computed(() => {
    const on = this.filter().tiers;
    if (!on.length) return this.i18n.t('svc.filter.tier');
    if (on.length > NAMED_TIERS) return this.i18n.t('svc.filter.tiers', { n: on.length });
    return TIERS.filter((t) => on.includes(t))
      .map((t) => this.i18n.t('svc.tier.' + t))
      .join(', ');
  });
  protected readonly priceKey = computed(() => (this.table().kind === 'sell' ? 'svc.filter.each' : 'svc.filter.price'));
  protected readonly priceHint = computed(() => {
    // Same rule as the filter: both currencies need a rate.
    const rates = this.state.rates();
    const chosen = this.filter().currency;
    if (!rates?.[chosen] || !COINS.some((c) => c !== chosen && rates[c])) return 'svc.filter.sameCur';
    return this.table().kind === 'sell' ? 'svc.filter.eachCur' : 'svc.filter.anyCur';
  });
  protected readonly maxShown = computed(() => amountText(this.filter().max, this.i18n.locale()));
  // What was typed stays as typed ("1," on the way to "1,5") until the filter is cleared elsewhere.
  protected readonly text = linkedSignal<number, string>({
    source: () => this.filter().max,
    computation: (max, was) => {
      if (was && this.read(was.value) === max) return was.value;
      return max ? amountText(max, this.i18n.locale()) : '';
    },
  });

  private read(text: string): number {
    const n = parseAmount(text.replace(/[.,]$/, ''), this.i18n.locale());
    return n > 0 ? n : 0;
  }

  protected toggle(menu: 'tier' | 'price'): void {
    this.open.set(this.open() === menu ? '' : menu);
    if (this.open() === 'price') afterNextRender(() => this.host.nativeElement.querySelector('input')?.focus(), { injector: this.injector });
  }

  protected close(): void {
    this.open.set('');
  }

  protected dismiss(): void {
    this.host.nativeElement.querySelector<HTMLElement>('.top.open')?.focus();
    this.close();
  }

  protected outside(e: Event): void {
    if (this.open() && !this.host.nativeElement.contains(e.target as Node)) this.close();
  }

  protected leave(e: FocusEvent): void {
    if (e.relatedTarget && !this.host.nativeElement.contains(e.relatedTarget as Node)) this.close();
  }

  protected toggleTier(tier: ServiceRepTier): void {
    const on = this.filter().tiers;
    this.table().patch({ tiers: on.includes(tier) ? on.filter((t) => t !== tier) : [...on, tier] });
  }

  protected setMax(text: string): void {
    this.text.set(text);
    this.table().patch({ max: this.read(text) });
  }
}
