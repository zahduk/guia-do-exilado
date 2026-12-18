import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DataService } from '../../../background/data.service';
import { IconsService } from '../../../background/icons.service';
import { I18n } from '../../../i18n/i18n';
import type { MoneyId, MoneyPart } from './stage-value';

const ORB: Record<MoneyId, string> = { mirror: 'Mirror of Kalandra', divine: 'Divine Orb', chaos: 'Chaos Orb', exalted: 'Exalted Orb' };

// "2 [divine] 14 [chaos]": amounts with the orb picture, its name for screen readers and on hover.
@Component({
  selector: 'app-money',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (p of shown(); track p.id) {
      <span class="p" [title]="p.name">{{ p.n }}@if (p.icon) {<img [src]="p.icon" [alt]="p.name" />} @else { {{ p.name }}}</span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 0.5em;
      font-variant-numeric: tabular-nums;
    }
    .p {
      display: inline-flex;
      align-items: center;
      gap: 0.2em;
      white-space: nowrap;
    }
    img {
      width: 1.35em;
      height: 1.35em;
      object-fit: contain;
    }
  `,
})
export class MoneyComponent {
  private readonly icons = inject(IconsService);
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);
  readonly parts = input.required<readonly MoneyPart[]>();
  protected readonly shown = computed(() => this.parts().map((p) => ({ id: p.id, n: p.n.toLocaleString(this.i18n.locale()), name: this.data.gameName(ORB[p.id], 'items'), icon: this.icons.get(ORB[p.id]) })));

  constructor() {
    void this.icons.load();
  }
}
