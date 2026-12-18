import { ChangeDetectionStrategy, Component, inject, computed, effect, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { bridge, type TradeAuthState } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import type { AppConfig } from '../background/models';
import { PriceDataService } from '../price-check/trade/price-data.service';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { I18n, TPipe } from '../i18n/i18n';
import { SettingsState } from './settings.state';

// e.g. "My League (PL12345)"
const PRIVATE_LEAGUE = /\(PL\d+\)\s*$/;

@Component({
  selector: 'app-settings-price',
  imports: [TPipe, FormsModule, SelectComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
  templateUrl: './settings-price.component.html',
  styleUrl: './settings-sections.scss',
})
export class SettingsPriceComponent {
  protected readonly state = inject(SettingsState);
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);

  protected readonly leagues = signal<{ id: string; text: string }[]>([]);
  protected readonly leaguesError = signal('');
  protected readonly listingModes = ['securable', 'available', 'online', 'any'] as const;
  protected readonly leagueOptions = computed<SelectOption[]>(() => [
    { value: '', label: this.i18n.t('set.price.league.auto') },
    ...this.leagues().map((l) => ({ value: l.id, label: l.text })),
  ]);
  protected readonly listingOptions = computed<SelectOption[]>(() => this.listingModes.map((m) => ({ value: m, label: this.i18n.t('price.listing.' + m) })));
  private priceData = inject(PriceDataService);
  private data = inject(DataService);
  protected readonly coreOptions = computed<SelectOption[]>(() => {
    this.priceData.loaded();
    // Currency names follow the game language.
    return [
      { value: 'exalted', label: this.data.gameName('Exalted Orb', 'items'), image: this.priceData.currency('exalted')?.image || undefined },
      { value: 'chaos', label: this.data.gameName('Chaos Orb', 'items'), image: this.priceData.currency('chaos')?.image || undefined },
    ];
  });
  // Only hand-typed leagues: anything not in the loaded list, or before that only the "(PL12345)" format.
  protected readonly privateLeague = computed(() => {
    const league = this.state.c().price.league;
    if (!league) return '';
    const listed = this.leagues();
    return listed.length ? (listed.some((l) => l.id === league) ? '' : league) : PRIVATE_LEAGUE.test(league) ? league : '';
  });

  protected readonly auth = signal<TradeAuthState | null>(null);
  protected readonly authBusy = signal(false);
  protected readonly authError = signal('');
  /** After sign-out: whether the site confirmed it ended the session. */
  protected readonly signedOut = signal<'' | 'site' | 'local'>('');
  protected readonly sessionOptions = computed<SelectOption[]>(() => [90, 30, 7, 0].map((d) => ({ value: String(d), label: d ? this.i18n.t('set.price.session.days', { n: d }) : this.i18n.t('set.price.session.off') })));

  constructor() {
    void this.loadLeagues();
    void this.loadAuth();
    // Currency icons come from the trade data: fetched only while the price check is on.
    effect(() => {
      if (this.state.c().price.enabled) void this.priceData.load();
    });
  }

  protected async loadAuth(): Promise<void> {
    const r = await bridge.price.authStatus();
    if (r.ok) this.auth.set(r.data);
  }

  protected async login(): Promise<void> {
    this.authBusy.set(true);
    this.authError.set('');
    this.signedOut.set('');
    const r = await bridge.price.login().catch((e: unknown) => ({ ok: false as const, error: String(e) }));
    this.authBusy.set(false);
    if (r.ok) this.auth.set(r.data);
    else this.authError.set(r.error);
  }

  protected async logout(): Promise<void> {
    this.authBusy.set(true);
    this.authError.set('');
    const r = await bridge.price.logout().catch((e: unknown) => ({ ok: false as const, error: String(e) }));
    this.authBusy.set(false);
    if (r.ok) {
      this.auth.set(r.data);
      this.signedOut.set(r.data.endedOnSite ? 'site' : 'local');
    } else this.authError.set(r.error);
  }

  protected async loadLeagues(): Promise<void> {
    const r = await bridge.price.leagues();
    if (r.ok) {
      this.leagues.set(r.data.list);
      this.leaguesError.set('');
    } else this.leaguesError.set(r.error);
  }

  protected setSessionDays(value: string): void {
    this.patchPrice({ sessionDays: Number(value) as AppConfig['price']['sessionDays'] });
  }

  protected patchPrice(values: Partial<AppConfig['price']>): void {
    this.cfg.patch('price', values);
  }
}
