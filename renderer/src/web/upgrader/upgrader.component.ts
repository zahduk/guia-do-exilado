import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { PobService } from '../background/pob.service';
import { TPipe } from '../i18n/i18n';
import { WaystoneTradeService } from '../map-check/waystone-trade.service';
import { CharacterPasteComponent } from '../my-character/character-paste.component';
import { IconComponent } from '../ui/icon.component';
import { ModalComponent } from '../ui/modal.component';
import { SlideIndicatorDirective } from '../ui/slide-indicator.directive';
import { CompareTabComponent } from './compare-tab.component';
import { GearDollComponent } from './gear-doll.component';
import { GearPanelComponent } from './gear-panel.component';
import { PobHelpComponent } from './pob-help.component';
import { PobStatusComponent } from './pob-status.component';
import { SearchTabComponent } from './search-tab.component';
import { UpgradeSearchService } from './upgrade-search.service';
import { UpgraderGearService } from './upgrader-gear.service';
import { UpgraderHeroComponent } from './upgrader-hero.component';
import { UpgraderSheetComponent } from './upgrader-sheet.component';

type Tab = 'gear' | 'upgrade' | 'compare';
const TABS: readonly Tab[] = ['gear', 'upgrade', 'compare'];

@Component({
  selector: 'app-upgrader',
  imports: [
    TPipe,
    IconComponent,
    ModalComponent,
    SlideIndicatorDirective,
    CharacterPasteComponent,
    CompareTabComponent,
    GearDollComponent,
    GearPanelComponent,
    PobHelpComponent,
    PobStatusComponent,
    SearchTabComponent,
    UpgraderHeroComponent,
    UpgraderSheetComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './upgrader.component.html',
  styleUrl: './upgrader.component.scss',
})
export class UpgraderComponent implements OnInit {
  protected readonly pob = inject(PobService);
  protected readonly gear = inject(UpgraderGearService);
  protected readonly search = inject(UpgradeSearchService);
  private readonly trade = inject(WaystoneTradeService);
  private readonly compare = viewChild(CompareTabComponent);

  protected readonly tabs = TABS;
  protected readonly tab = signal<Tab>('gear');
  protected readonly popup = signal<'update' | 'help' | null>(null);
  protected readonly context = computed(() => this.pob.activeProfile()?.context ?? 'MAP');

  constructor() {
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((p) => {
        const sub = p.get('sub');
        if (TABS.includes(sub as Tab)) this.tab.set(sub as Tab);
        if (sub === 'help') this.popup.set('help');
      });
    effect(() => {
      this.pob.activeProfile();
      this.pob.loadedBuild();
      untracked(() => this.search.syncMeta());
    });
    effect(() => {
      if (!this.pob.pendingTradeItem()) return;
      untracked(() => {
        this.search.takePendingItem();
        this.tab.set('upgrade');
      });
    });
  }

  ngOnInit(): void {
    this.gear.loadArt();
    void this.trade.load();
    void this.search.loadAuth(false);
    void this.connect();
  }

  private async connect(): Promise<void> {
    if (!this.pob.pobConfig().pobPath) await this.pob.discover(true);
    else if (!this.pob.validation()) await this.pob.validatePath();
    if (this.pob.activeProfile() && !this.pob.loadedBuild()) await this.pob.loadActiveProfile();
  }

  protected show(tab: Tab): void {
    this.tab.set(tab);
    // The slots failed to load before: opening a tab tries again.
    if (!this.search.meta() && !this.search.loadingMeta()) this.search.syncMeta();
  }

  protected find(): void {
    this.tab.set('upgrade');
    void this.search.runSearch();
  }

  protected findByLink(): void {
    this.tab.set('upgrade');
    void this.search.runUrlSearch();
  }

  protected testCopied(): void {
    this.tab.set('compare');
    void this.compare()?.pasteAndRun();
  }

  protected testListing(raw: string): void {
    this.tab.set('compare');
    this.compare()?.test(raw, false);
  }

  protected findBetter(raw: string): void {
    this.pob.requestTradeUpgradeFromItem(raw);
  }
}
