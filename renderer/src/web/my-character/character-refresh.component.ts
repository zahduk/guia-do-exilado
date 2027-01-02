import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { PobService } from '../background/pob.service';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { CharacterService } from './character.service';

// Update button of a character that came from poe.ninja: My character and the Upgrader share it.
@Component({
  selector: 'app-character-refresh',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" class="btn renew" [disabled]="pob.savingCharacter() || character.cooling()" [attr.aria-busy]="character.refreshing() || null" [title]="(character.cooling() ? 'follow.err.wait' : 'follow.head.refreshHint') | t: site()" (click)="character.refresh()">
      <app-icon name="reset" [size]="15" /> {{ (character.cooling() && !character.refreshing() ? 'follow.head.wait' : 'follow.head.refresh') | t }}
    </button>
    @if (character.refreshing()) {
      <p role="status"><app-icon name="hourglass" [size]="15" /> {{ 'follow.refresh.wait' | t: site() }}</p>
    } @else if (character.refreshResult(); as r) {
      <p [class.bad]="r.bad" [attr.role]="r.bad ? 'alert' : 'status'"><app-icon [name]="r.bad ? 'info' : 'circleCheck'" [size]="15" /> {{ r.key | t: site() }}</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .btn {
      justify-content: center;
      width: 100%;
      padding: 10px;
      font-size: var(--fs-sm);
    }
    p {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 0;
      color: var(--text-2);
      font-size: var(--fs-sm);
    }
    app-icon {
      flex: none;
    }
    .bad {
      color: var(--warn);
    }
  `,
})
export class CharacterRefreshComponent {
  protected readonly character = inject(CharacterService);
  protected readonly pob = inject(PobService);
  private readonly i18n = inject(I18n);
  protected readonly site = computed(() => ({ src: this.i18n.t('follow.src.ninja') }));
}
