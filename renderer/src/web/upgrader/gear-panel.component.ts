import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { EMPTY_CARD, cardOfEquipped } from './item-card';
import { ItemCardComponent } from './item-card.component';
import { SearchFiltersComponent } from './search-filters.component';
import { SearchOptionsComponent } from './search-options.component';
import { UpgradeSearchService } from './upgrade-search.service';
import { UpgraderGearService } from './upgrader-gear.service';

// The item clicked in the equipment, with what can be done to it.
@Component({
  selector: 'app-gear-panel',
  imports: [TPipe, IconComponent, ItemCardComponent, SearchFiltersComponent, SearchOptionsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (gear.selected(); as s) {
      <app-item-card [image]="gear.image(s)" [icon]="gear.icon(s)" [label]="gear.label(s)" [name]="gear.name(s)" [base]="base()" [card]="card()" [compact]="options()" />
      @if (options()) {
        <app-search-options (linkSearch)="linkSearch.emit()" />
      }
      <span class="grow"></span>
      @if (s.kind === 'flask' || s.kind === 'charm') {
        <p class="note">{{ 'upg.noFlask' | t }}</p>
      } @else {
        <app-search-filters />
        <button type="button" class="btn primary big" [disabled]="!search.canSearch()" (click)="find.emit()">
          <app-icon name="search" [size]="16" /> {{ 'upg.find' | t }}
        </button>
        <div class="two">
          <button type="button" class="btn" (click)="test.emit()"><app-icon name="swords" [size]="15" /> {{ 'upg.test' | t }}</button>
          <button type="button" class="btn" [attr.aria-expanded]="options()" (click)="toggle()"><app-icon name="sliders" [size]="15" /> {{ (options() ? 'upg.viewItem' : 'upg.more') | t }}</button>
        </div>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 11px;
      min-width: 0;
    }
    .grow {
      flex: 1;
    }
    .big {
      padding: 11px 16px;
      font-size: var(--fs-md);
    }
    .btn {
      justify-content: center;
    }
    .two {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      .btn:first-child {
        flex: 1 1 auto;
      }
    }
    .note {
      margin: 0;
      color: var(--muted);
      font-size: var(--fs-sm);
    }
  `,
})
export class GearPanelComponent {
  protected readonly gear = inject(UpgraderGearService);
  protected readonly search = inject(UpgradeSearchService);
  readonly find = output<void>();
  readonly test = output<void>();
  readonly linkSearch = output<void>();
  protected readonly options = signal(false);
  protected readonly base = computed(() => this.gear.baseName(this.gear.selected()?.item?.base));
  protected readonly card = computed(() => {
    const it = this.gear.selected()?.item;
    return it ? cardOfEquipped(it) : EMPTY_CARD;
  });

  protected toggle(): void {
    this.options.update((v) => !v);
    if (this.options()) this.search.openOptions();
  }
}
