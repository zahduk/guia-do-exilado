// Settings › Price
import { ChangeDetectionStrategy, Component, inject, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import type { AppConfig } from '../background/models';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { HotkeyFieldComponent } from '../ui/hotkey-field.component';
import { TradeAuthPanelComponent } from '../ui/trade-auth-panel.component';
import { I18n, TPipe } from '../i18n/i18n';
import { SettingsState } from './settings.state';

@Component({
  selector: 'app-settings-price',
  imports: [TPipe, FormsModule, SelectComponent, HotkeyFieldComponent, TradeAuthPanelComponent],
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
  protected readonly coreOptions: SelectOption[] = [
    { value: 'exalted', label: 'Exalted Orb' },
    { value: 'chaos', label: 'Chaos Orb' },
  ];

  constructor() {
    void this.loadLeagues();
  }

  /** Trade site leagues (to choose in Price). */
  protected async loadLeagues(): Promise<void> {
    const r = await bridge.price.leagues();
    if (r.ok) {
      this.leagues.set(r.data.list);
      this.leaguesError.set('');
    } else this.leaguesError.set(r.error);
  }

  protected patchPrice(values: Partial<AppConfig['price']>): void {
    this.cfg.patch('price', values);
  }
}
