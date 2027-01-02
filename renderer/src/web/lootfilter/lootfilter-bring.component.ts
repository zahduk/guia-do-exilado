// "Your changes stayed in the other filter": offers a copy of them, such as after picking another strictness.
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { BusyDirective } from '../ui/busy.directive';
import { IconComponent } from '../ui/icon.component';
import { LootfilterState } from './lootfilter.state';

@Component({
  selector: 'app-lootfilter-bring',
  imports: [BusyDirective, TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (state.view()?.bring; as from) {
      <div class="bring">
        <app-icon name="layers" [size]="16" />
        <span>{{ 'lf.bring.text' | t: { n: from.changes, name: from.name } }}</span>
        <button type="button" class="btn small" (click)="state.bring()" [disabled]="state.busy()" [appBusy]="state.busy()">{{ 'lf.bring.go' | t }}</button>
        @if (canClose()) {
          <button type="button" class="btn small ghost" (click)="state.offerBring.set(false)">{{ 'lf.bring.no' | t }}</button>
        }
      </div>
    }
  `,
  styles: `
    .bring {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
      color: var(--copper-2);
    }
  `,
})
export class LootfilterBringComponent {
  protected readonly state = inject(LootfilterState);
  readonly canClose = input(false);
}
