// Settings › Hotkeys
import { ChangeDetectionStrategy, Component, inject, computed } from '@angular/core';
import { LogWatcherService } from '../background/log-watcher.service';
import { IconComponent } from '../ui/icon.component';
import { HotkeyFieldComponent, type HotkeyName } from '../ui/hotkey-field.component';
import { TPipe } from '../i18n/i18n';
import { SettingsState } from './settings.state';

@Component({
  selector: 'app-settings-hotkeys',
  imports: [TPipe, IconComponent, HotkeyFieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
  templateUrl: './settings-hotkeys.component.html',
  styleUrl: './settings-sections.scss',
})
export class SettingsHotkeysComponent {
  protected readonly state = inject(SettingsState);
  protected readonly log = inject(LogWatcherService);

  protected readonly hotkeyGroups: { id: string; keys: HotkeyName[] }[] = [
    { id: 'campaign', keys: ['next', 'prev', 'pause', 'toggleHud'] },
    { id: 'game', keys: ['omnikey', 'pobCompare', 'priceLocked', 'priceCheck', 'regexMenu', 'macroMenu', 'hideout'] },
  ];

  /** Hotkeys Windows refused (another program uses the combination). */
  protected readonly conflicts = computed(() => this.log.env().hotkeyConflicts ?? []);
}
