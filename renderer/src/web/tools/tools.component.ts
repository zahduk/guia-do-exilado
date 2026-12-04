import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { TPipe } from '../i18n/i18n';
import { CraftDataService } from '../craft/craft-data.service';
import { ToolsService } from './tools.service';
import { IconComponent } from '../ui/icon.component';
import { ComingSoonComponent } from './coming-soon.component';
import { MacrosComponent } from '../macros/macros.component';
import { AlarmsComponent } from '../alarms/alarms.component';
import { CraftComponent } from '../craft/craft.component';
import { NotesComponent } from '../notes/notes.component';
import { PobBuildsComponent } from './pob-builds.component';
import { TradesComponent } from './trades.component';

type Tab = 'pob' | 'alarm' | 'notes' | 'trades' | 'macros' | 'craft' | 'profit';
const TAB_IDS: Tab[] = ['pob', 'macros', 'craft', 'profit', 'alarm', 'notes', 'trades'];

/** Tools tab: side menu (as in Settings) with PoB2, Macros, Craft, Profit Calculator, Alarms, Notes and Trades. Opens on one of them with ?tab=pob etc. */
@Component({
  selector: 'app-tools',
  imports: [TPipe, IconComponent, PobBuildsComponent, AlarmsComponent, CraftComponent, NotesComponent, TradesComponent, MacrosComponent, ComingSoonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tools.component.html',
  styleUrl: './tools.component.scss',
})
export class ToolsComponent {
  /** Instantiates the service here too so the alarms show on the tab card. */
  protected tools = inject(ToolsService);

  protected readonly tab = signal<Tab>('pob');
  protected readonly tabs: { id: Tab; icon: string; title: string }[] = [
    { id: 'pob', icon: 'swords', title: 'tools.tab.pob' },
    { id: 'macros', icon: 'chat', title: 'tools.tab.macros' },
    { id: 'craft', icon: 'hammer', title: 'tools.tab.craft' },
    { id: 'profit', icon: 'spark', title: 'tools.tab.profit' },
    { id: 'alarm', icon: 'timer', title: 'tools.tab.alarm' },
    { id: 'notes', icon: 'book', title: 'tools.tab.notes' },
    { id: 'trades', icon: 'swap', title: 'tools.tab.trades' },
  ];

  constructor() {
    // Craft icons and prices start arriving as soon as the Tools tab opens (Craft is usually the next tab).
    inject(CraftDataService).loadPrices();
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((p) => {
        const t = p.get('tab') as Tab | null;
        if (t && TAB_IDS.includes(t)) this.tab.set(t);
      });
  }
}
