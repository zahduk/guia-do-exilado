import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import type { PobContext } from '../background/models';
import { PobService } from '../background/pob.service';
import { FollowService } from '../builds/follow/follow.service';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { barStats } from './pob-sheet';

@Component({
  selector: 'app-pob-build-bar',
  imports: [TPipe, IconComponent, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pob-build-bar.component.html',
  styleUrl: './pob-build-bar.component.scss',
})
export class PobBuildBarComponent {
  protected readonly pob = inject(PobService);
  protected readonly follow = inject(FollowService);
  private readonly i18n = inject(I18n);

  // Builds of the character on screen that the Upgrader can use.
  protected readonly buildOptions = computed<SelectOption[]>(() => {
    const lib = this.follow.library();
    return lib.builds.filter((b) => b.hasPob && b.character === lib.character).map((b) => ({ value: b.id, label: b.name || this.i18n.t('follow.head.noName') }));
  });

  protected readonly stats = computed(() => barStats(this.pob.loadedBuild(), this.i18n));

  // Library build picked here; the page opens it (and shows when it fails).
  readonly pick = output<string>();

  protected selectBuild(id: string): void {
    this.pick.emit(id);
  }

  protected setContext(context: PobContext): void {
    if (this.pob.activeProfile()?.context === context) return;
    void this.pob.updatePreset({ context });
  }
}
