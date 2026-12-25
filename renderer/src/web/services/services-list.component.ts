import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { ServiceItem } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { BusyDirective } from '../ui/busy.directive';
import { IconComponent } from '../ui/icon.component';
import { type SelectOption } from '../ui/select.component';
import { ServicesBrowseComponent } from './services-browse.component';
import { SvcHoursComponent, SvcPicComponent, SvcPriceComponent, SvcRepComponent, SvcWeekComponent, SvcWhoComponent } from './services-bits.component';
import { ServicesState } from './services.state';
import { ServicesChoices, listingsTable } from './services-table';
import { hoursText, toViewer } from './services-view';

// Serviços tab: carry and help offers in a table; a click on a row opens its details below it.
@Component({
  selector: 'app-services-list',
  imports: [BusyDirective, TPipe, IconComponent, ServicesBrowseComponent, SvcHoursComponent, SvcPicComponent, SvcPriceComponent, SvcRepComponent, SvcWeekComponent, SvcWhoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './services-list.component.html',
  styleUrls: ['./services-shared.scss', './services-list.component.scss'],
})
export class ServicesListComponent {
  protected readonly state = inject(ServicesState);
  private i18n = inject(I18n);

  protected readonly table = listingsTable(this.state, inject(ServicesChoices), 'service');
  protected readonly open = signal(0);

  protected readonly sortOptions = computed<SelectOption[]>(() => [
    { value: 'best', label: this.i18n.t('svc.sort.best') },
    { value: 'rep', label: this.i18n.t('svc.sort.rep') },
    { value: 'price', label: this.i18n.t('svc.sort.price') },
    { value: 'new', label: this.i18n.t('svc.sort.new') },
  ]);

  protected toggle(id: number): void {
    this.open.set(this.open() === id ? 0 : id);
  }

  protected mine(s: ServiceItem): boolean {
    return this.state.myIds().has(s.id);
  }

  protected hours(s: ServiceItem): string {
    return s.schedule ? hoursText(this.i18n, toViewer(s.schedule, this.state.now())) : this.i18n.t('svc.hours.none');
  }

  protected request(e: Event, s: ServiceItem, mode: 'whisper' | 'copy'): void {
    e.stopPropagation();
    void this.state.request(s, mode);
  }
}
