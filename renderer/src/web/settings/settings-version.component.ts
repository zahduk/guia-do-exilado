import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { UpdateService } from '../background/update.service';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { I18n, TPipe } from '../i18n/i18n';
import { SettingsState } from './settings.state';

@Component({
  selector: 'app-settings-version',
  imports: [TPipe, IconComponent, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
  templateUrl: './settings-version.component.html',
  styleUrl: './settings-sections.scss',
})
export class SettingsVersionComponent {
  protected readonly state = inject(SettingsState);
  protected readonly updates = inject(UpdateService);
  protected readonly cfg = inject(ConfigService);
  private readonly i18n = inject(I18n);

  protected readonly modeOptions = computed<SelectOption[]>(() => [
    { value: 'auto', label: this.i18n.t('set.upd.mode.auto') },
    { value: 'check', label: this.i18n.t('set.upd.mode.check') },
    { value: 'off', label: this.i18n.t('set.upd.mode.off') },
  ]);
  // The portable EXE cannot replace itself, and an install for all users asks for the administrator: there "by itself" only warns.
  protected readonly modeText = computed(() => {
    const mode = this.cfg.config().updates.mode;
    const status = this.updates.status();
    if (mode === 'auto' && status?.kind === 'portable') return 'set.upd.mode.portable.d';
    return mode === 'auto' && status?.byHand ? 'set.upd.mode.byHand.d' : `set.upd.mode.${mode}.d`;
  });

  // An install that fails every time can still be downloaded by hand.
  protected openRelease(url: string): void {
    void bridge.files.openExternal(url);
  }
}
