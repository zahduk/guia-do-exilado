import { ChangeDetectionStrategy, Component, computed, inject, input, viewChild } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { BusyDirective } from '../ui/busy.directive';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { SvcPicComponent } from './services-bits.component';
import { ServicesFiltersComponent } from './services-filters.component';
import { ServicesSearchComponent } from './services-search.component';
import { ServicesState } from './services.state';
import type { ListingsTable } from './services-table';
import { typeKey, typesOf } from './services-view';

// Names too long for the panel.
const PANEL_LABEL: Readonly<Record<string, string>> = { trial: 'svc.panel.trial' };

// Frame of Serviços and Mercado: category panel, search line and room for the table.
@Component({
  selector: 'app-services-browse',
  imports: [BusyDirective, TPipe, IconComponent, SelectComponent, ServicesFiltersComponent, ServicesSearchComponent, SvcPicComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './services-browse.component.html',
  styleUrl: './services-browse.component.scss',
})
export class ServicesBrowseComponent {
  protected readonly state = inject(ServicesState);
  readonly table = input.required<ListingsTable>();
  readonly placeholder = input.required<string>();
  readonly sortOptions = input.required<SelectOption[]>();

  private readonly search = viewChild.required(ServicesSearchComponent);

  protected readonly kind = computed(() => this.table().kind);
  protected readonly filter = computed(() => this.table().filter());
  protected readonly list = computed(() => this.state.lists()[this.kind()]);
  protected readonly error = computed(() => this.state.errors()[this.kind()]);
  protected readonly working = computed(() => !!this.state.loading() || this.state.refreshing());
  protected readonly types = computed(() => {
    const kind = this.kind();
    const all = this.table().all();
    return typesOf(kind).map((id) => ({ id, label: PANEL_LABEL[id] ?? typeKey(kind, id), full: typeKey(kind, id), n: all.filter((s) => s.type === id).length }));
  });

  // The button that asked for it goes away with the empty list.
  clear(): void {
    this.table().clear();
    this.search().focus();
  }
}
