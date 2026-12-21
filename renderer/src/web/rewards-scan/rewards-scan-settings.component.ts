import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { IconsService } from '../background/icons.service';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { SettingsState } from '../settings/settings.state';

const MAX_EXALTED = 100_000;

// Settings › General and interface. Shows nothing unless experimental.json turns the feature on.
@Component({
  selector: 'app-rewards-scan-settings',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
  templateUrl: './rewards-scan-settings.component.html',
  styleUrl: '../settings/settings-sections.scss',
})
export class RewardsScanSettingsComponent {
  protected readonly state = inject(SettingsState);
  private cfg = inject(ConfigService);
  private data = inject(DataService);
  private icons = inject(IconsService);

  protected readonly available = signal(false);
  protected readonly open = signal(false);

  constructor() {
    void bridge.rewardsScan.available().then((on) => this.available.set(on === true), () => undefined);
    this.icons.load().catch(() => undefined);
  }

  protected isOpen(): boolean {
    return this.state.searching() || this.open();
  }

  protected c() {
    return this.cfg.config().rewardsScan;
  }

  protected exIcon(): string {
    return this.icons.get('Exalted Orb');
  }

  protected exName(): string {
    return this.data.gameName('Exalted Orb');
  }

  protected setEnabled(ev: Event): void {
    this.cfg.patch('rewardsScan', { enabled: (ev.target as HTMLInputElement).checked });
  }

  protected setMin(ev: Event): void {
    const n = Number((ev.target as HTMLInputElement).value);
    if (Number.isFinite(n) && n >= 0) this.cfg.patch('rewardsScan', { minExalted: Math.min(MAX_EXALTED, Math.round(n * 10) / 10) });
  }
}
