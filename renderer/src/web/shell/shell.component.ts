import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { bridge } from '../background/bridge';
import { HelpService } from '../background/help.service';
import { PobService } from '../background/pob.service';
import { HudSyncService } from '../leveling/hud-sync.service';
import { I18n, TPipe } from '../i18n/i18n';
import { LevelService } from '../leveling/level.service';
import { LogWatcherService } from '../background/log-watcher.service';
import { TimerService } from '../leveling/timer.service';
import { MapTrackerService } from '../map-check/map-tracker.service';
import { ToolsService } from '../tools/tools.service';
import { UpdateService } from '../background/update.service';
import { WidgetSyncService } from '../tools/widget-sync.service';
import { IconComponent } from '../ui/icon.component';
import { EmblemComponent } from '../ui/emblem.component';
import { ChannelBadgeComponent } from '../ui/channel-badge.component';
import { HelpDialogComponent } from '../ui/help-dialog.component';
import { IntroComponent } from '../ui/intro.component';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TPipe, IconComponent, EmblemComponent, ChannelBadgeComponent, IntroComponent, HelpDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
})
export class ShellComponent {
  protected log = inject(LogWatcherService);
  protected timer = inject(TimerService);
  protected level = inject(LevelService);
  protected updates = inject(UpdateService);
  protected i18n = inject(I18n);
  protected help = inject(HelpService);
  private pob = inject(PobService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  /** Text key of the red warning (!) next to help; empty = no problem (the button disappears). */
  protected readonly problem = computed(() => {
    const e = this.log.env();
    if (e.gameElevated) return 'alert.admin';
    if (e.hotkeyConflicts?.length) return 'alert.hotkeys';
    if (e.gameMissing) return 'alert.nogame';
    return '';
  });

  protected openProblem(): void {
    void this.router.navigateByUrl('/configuracoes?s=hotkeys');
  }
  /** Instantiated here so the alarms keep counting (and ringing) even without opening the tab. */
  private readonly tools = inject(ToolsService);
  /** Publishes the alarms and pinned notes to the overlays over the game. */
  private readonly widgetSync = inject(WidgetSyncService);
  /** Records the map runs (Atlas) all the time, even without opening the tab. */
  private readonly mapTracker = inject(MapTrackerService);

  protected readonly nav = [
    { path: '/campanha', icon: 'map', label: 'nav.campaign' },
    { path: '/regex', icon: 'search', label: 'nav.regex' },
    { path: '/guias', icon: 'book', label: 'nav.guides' },
    { path: '/builds', icon: 'swords', label: 'nav.builds' },
    { path: '/economia', icon: 'coins', label: 'nav.economy' },
    { path: '/ferramentas', icon: 'sliders', label: 'nav.tools' },
  ];

  constructor() {
    inject(HudSyncService).init(() => void this.router.navigateByUrl('/campanha'));
    const unsubTrade = bridge.pobTrader.onOpenFromItem((payload) => {
      if (!payload?.raw) return;
      this.pob.requestTradeUpgradeFromItem(payload.raw, payload.at);
      void this.router.navigateByUrl('/ferramentas?tab=pob&sub=upgrade');
    });
    this.destroyRef.onDestroy(() => unsubTrade());
  }

  protected openRelease(url?: string): void {
    if (url) void bridge.files.openExternal(url);
  }

  protected timerReason(): string {
    const r = this.timer.pauseReason();
    return r ? this.i18n.t('timer.reason.' + r) : '';
  }
}
