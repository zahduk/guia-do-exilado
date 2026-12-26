import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { bridge } from '../background/bridge';
import { UpdateService } from '../background/update.service';
import { IconComponent } from '../ui/icon.component';
import { TPipe } from '../i18n/i18n';
import { SettingsState } from './settings.state';

@Component({
  selector: 'app-settings-version',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
  templateUrl: './settings-version.component.html',
  styleUrl: './settings-sections.scss',
})
export class SettingsVersionComponent {
  protected readonly state = inject(SettingsState);
  protected readonly updates = inject(UpdateService);

  // An install that fails every time can still be downloaded by hand.
  protected openRelease(url: string): void {
    void bridge.files.openExternal(url);
  }
}
