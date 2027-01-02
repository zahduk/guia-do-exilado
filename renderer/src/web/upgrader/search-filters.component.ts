import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { I18n, TPipe } from '../i18n/i18n';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import type { Rarity } from './pob-upgrade.store';
import { UpgradeSearchService } from './upgrade-search.service';

// Two lines in the item card, where the rarity is a list so the item keeps its room; the search tab sets --cols for a single line.
@Component({
  selector: 'app-search-filters',
  imports: [TPipe, FormsModule, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.compact]': 'compact()' },
  template: `
    <div class="rarity" [title]="compact() ? about(s.rarity()) : ''">
      <span>{{ 'upg.rarity' | t }}</span>
      @if (compact()) {
        <app-select [options]="rarityOptions()" [value]="s.rarity()" [sort]="false" [label]="'upg.rarity' | t" (valueChange)="s.setRarity($any($event))" />
      } @else {
        <div class="seg" role="group" [attr.aria-label]="'upg.rarity' | t">
          @for (r of s.rarities(); track r) {
            <button type="button" [class.on]="s.rarity() === r" [attr.aria-pressed]="s.rarity() === r" [title]="about(r)" (click)="s.setRarity(r)">{{ 'upg.rarity.' + r | t }}</button>
          }
        </div>
      }
    </div>
    <div>
      <span>{{ 'pob.up.league' | t }}</span>
      <app-select [options]="s.leagueOptions()" [value]="s.league()" [sort]="false" [label]="'pob.up.league' | t" (valueChange)="s.leagueChoice.set($any($event))" />
    </div>
    <div>
      <span>{{ 'pob.up.listing' | t }}</span>
      <app-select [options]="s.tradeTypeOptions()" [value]="s.tradeType()" [sort]="false" [label]="'pob.up.listing' | t" (valueChange)="s.tradeType.set($any($event))" />
    </div>
    <label>
      <span>{{ 'pob.up.maxPrice' | t }}</span>
      <input type="number" min="0" [placeholder]="'pob.up.noLimit' | t" [ngModel]="s.maxPrice()" (ngModelChange)="s.maxPrice.set(s.numOrNull($event))" (change)="s.tidyLimits()" (keydown.enter)="s.canSearch() && enter.emit()" />
    </label>
    <div>
      <span>{{ 'pob.up.currency' | t }}</span>
      <app-select class="one-line" [options]="s.currencyOptions()" [value]="s.maxPriceType()" [sort]="false" [label]="'pob.up.currency' | t" (valueChange)="s.maxPriceType.set($any($event))" />
    </div>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: var(--cols);
      gap: 12px;
      align-items: end;
      min-width: 0;
      --select-min: 0;
      /* A long league name takes a second line instead of being cut. */
      --select-wrap: normal;
      --select-lh: 1.15;
    }
    :host > * {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
      color: var(--muted);
      font-size: var(--fs-xs);
    }
    /* League and listings on the first line; the rarity goes beside the price. */
    :host(.compact) {
      display: flex;
      flex-wrap: wrap;
      gap: 12px 8px;
    }
    :host(.compact) > * {
      flex: 1 1 45%;
    }
    :host(.compact) > :is(:nth-child(2), :nth-child(3)) {
      order: -1;
    }
    :host(.compact) > :is(.rarity, :nth-child(5)) {
      flex-basis: 27%;
      --select-pad: 0 8px 0 10px;
      --select-gap: 4px;
    }
    :host(.compact) > :nth-child(4) {
      flex-basis: 25.5%;
    }
    :host(.compact) > :nth-child(5) {
      flex-basis: 39.5%;
    }
    .seg {
      display: flex;
      padding: 3px;
      border: 1px solid var(--line);
      border-radius: 9px;
      background: var(--bg-2);
    }
    .seg button {
      flex: 1 1 auto;
      padding: 5px 10px;
      border: 0;
      border-radius: 6px;
      background: none;
      color: var(--text-2);
      font-size: var(--fs-sm);
      white-space: nowrap;
      cursor: pointer;
    }
    .seg .on {
      background: linear-gradient(#5a3a22, #3e2716);
      color: #f6e2cc;
    }
    /* "Any currency (limit in ...)" takes three lines or more and leaves the button; cut, it shows whole on hover. */
    .one-line {
      --select-wrap: nowrap;
    }
    input {
      width: 100%;
      font-size: var(--fs-sm);
    }
    :host(.compact) input {
      padding-inline: 10px 2px;
    }
  `,
})
export class SearchFiltersComponent {
  protected readonly s = inject(UpgradeSearchService);
  private readonly i18n = inject(I18n);
  readonly compact = input(false);
  readonly enter = output<void>();
  protected readonly rarityOptions = computed<SelectOption[]>(() => this.s.rarities().map((value) => ({ value, label: this.i18n.t('upg.rarity.' + value) })));

  protected about(r: Rarity): string {
    return this.i18n.t(`upg.rarity.${r}.d`, { name: this.s.itemName(this.s.slotUnique()) });
  }
}
