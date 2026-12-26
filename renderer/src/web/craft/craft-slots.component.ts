import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { I18n } from '../i18n/i18n';

// One bar per affix the item can hold: lit when taken, grey when open, almost gone when this rarity cannot use it.
@Component({
  selector: 'app-craft-slots',
  host: { role: 'img', '[attr.aria-label]': 'text()', '[title]': 'text()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (b of bars(); track $index) {
      <i [class]="b"></i>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      margin-left: 7px;
      vertical-align: 2px;
    }
    i {
      width: 20px;
      height: 6px;
      border-radius: 4px;
      transition: background 0.2s;
    }
    .full {
      background: linear-gradient(90deg, var(--copper), var(--ember));
      box-shadow: 0 0 7px rgba(255, 155, 74, 0.35);
    }
    .open {
      background: var(--line-2);
    }
    .off {
      background: var(--line);
      opacity: 0.45;
    }
  `,
})
export class CraftSlotsComponent {
  private readonly i18n = inject(I18n);
  readonly used = input.required<number>();
  readonly open = input.required<number>();
  readonly total = input.required<number>();
  protected readonly bars = computed(() => Array.from({ length: Math.max(this.total(), this.used()) }, (_, i) => (i < this.used() ? 'full' : i < this.open() ? 'open' : 'off')));
  protected readonly text = computed(() => this.i18n.t('craft.slots', { n: this.used(), max: this.open() || this.total() }));
}
