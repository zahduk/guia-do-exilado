import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, untracked } from '@angular/core';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { I18n, TPipe } from '../i18n/i18n';
import { ClickOutsideDirective } from '../ui/click-outside.directive';
import { IconComponent } from '../ui/icon.component';
import { capital, clock, dayLabel, finishedRuns, gainRows, hourLabel, mapRows, signedNum, sumGains, waystoneIcon } from './history-view';
import { type AtlasMap, MapTrackerService } from './map-tracker.service';
import { SessionAccountComponent } from './session-account.component';
import { type MapSession, formatDuration, playedSecs } from './session-core';
import { gainRates } from './session-gain';
import { SessionGainService } from './session-gain.service';
import { SessionTrackerService } from './session-tracker.service';

const ALL = 'all';

// Maps and sessions: what each play session brought and its maps. Browser test: #/mapas-e-sessoes?demo=1.
@Component({
  selector: 'app-maps-sessions',
  imports: [TPipe, IconComponent, ClickOutsideDirective, SessionAccountComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './maps-sessions.component.html',
  styleUrls: ['../patrimony/patrimony.component.scss', './history.scss'],
})
export class MapsSessionsComponent {
  private i18n = inject(I18n);
  private injector = inject(Injector);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private data = inject(DataService);
  private cfg = inject(ConfigService);
  protected readonly tracker = inject(MapTrackerService);
  protected readonly svc = inject(SessionTrackerService);
  protected readonly gains = inject(SessionGainService);

  // '' = the open session or the last one.
  private readonly picked = signal('');
  protected readonly tab = signal<'gain' | 'maps'>('gain');
  protected readonly menu = signal(false);
  protected readonly clearing = signal(false);
  protected readonly csvDone = signal(false);

  protected readonly ALL = ALL;
  protected readonly clock = clock;
  protected readonly dur = formatDuration;
  protected readonly icon = waystoneIcon;

  protected readonly follow = computed(() => this.cfg.config().sessions?.follow !== false);
  protected readonly here = computed(() => this.tracker.current()?.id ?? '');

  protected readonly sessions = computed<MapSession[]>(() => {
    const cur = this.svc.current();
    return cur ? [cur, ...this.svc.sessions()] : this.svc.sessions();
  });
  private readonly findMap = (mapId: string): AtlasMap | undefined => this.tracker.find(mapId);
  private readonly allRuns = computed(() => finishedRuns(this.tracker.runs(), this.findMap));
  protected readonly allCount = computed(() => this.allRuns().length);
  protected readonly allGain = computed(() => sumGains(this.sessions().flatMap((s) => s.gain ?? [])));

  protected readonly sel = computed(() => {
    const id = this.picked();
    return id === ALL || this.sessions().some((s) => s.id === id) ? id : (this.sessions()[0]?.id ?? ALL);
  });
  // Null = every session.
  protected readonly session = computed(() => this.sessions().find((s) => s.id === this.sel()) ?? null);
  protected readonly gain = computed(() => {
    const s = this.session();
    return s ? (s.gain ?? null) : this.allGain();
  });
  protected readonly perHour = computed(() => {
    const g = this.gain();
    return g ? gainRates(g).perHour : null;
  });
  protected readonly played = computed(() => {
    const s = this.session();
    return s ? playedSecs(s) : this.sessions().reduce((sum, x) => sum + playedSecs(x), 0);
  });
  protected readonly items = computed(() => gainRows(this.gain()?.items ?? []));
  protected readonly sessionMaps = computed(() => {
    const s = this.session();
    return s ? [...this.svc.mapsOf(s)].reverse() : [];
  });
  protected readonly maps = computed(() => (this.session() ? [] : mapRows(this.allRuns(), this.findMap)));
  protected readonly mapCount = computed(() => (this.session() ? this.sessionMaps().length : this.allCount()));

  protected readonly live = computed(() => {
    const s = this.session();
    return !!s && this.gains.canRead(s);
  });
  protected readonly note = computed(() => {
    const s = this.session();
    return s ? this.gains.noteOf(s) : '';
  });

  constructor() {
    effect(() => {
      // Only in the list of every map: what the player is looking at never changes by itself.
      if (this.here() && this.follow() && this.sel() === ALL && this.tab() === 'maps') this.showHere();
    });
    // "See details" on the end-of-session card.
    effect(() => {
      const id = this.svc.openRequest();
      if (!id) return;
      untracked(() => {
        this.pick(id);
        this.tab.set('gain');
        this.svc.openRequest.set('');
      });
    });
  }

  protected pick(id: string): void {
    this.picked.set(id);
    this.toTop();
  }

  protected setTab(tab: 'gain' | 'maps'): void {
    // The session on screen stays the same when a new one starts.
    this.picked.set(this.sel());
    this.tab.set(tab);
    this.toTop();
  }

  // Only a map already done has a row to show.
  private openHere(): void {
    if (!this.allRuns().some((r) => r.mapId === this.here())) return;
    this.picked.set(ALL);
    this.tab.set('maps');
    this.showHere();
  }

  private showHere(): void {
    afterNextRender(() => this.find('.rw.here')?.scrollIntoView({ block: 'center' }), { injector: this.injector });
  }

  protected setFollow(on: boolean): void {
    void this.cfg.patch('sessions', { follow: on });
    if (on && this.here()) this.openHere();
  }

  protected toggleMenu(): void {
    if (this.menu()) return this.closeMenu();
    this.menu.set(true);
    this.clearing.set(false);
    this.csvDone.set(false);
    this.svc.csvFailed.set(false);
  }

  // The button that had the focus leaves the menu.
  protected askClear(on: boolean): void {
    this.clearing.set(on);
    afterNextRender(() => this.find(on ? '.menu .danger' : '.menu .clear')?.focus(), { injector: this.injector });
  }

  protected closeMenu(focus = true): void {
    if (!this.menu()) return;
    this.menu.set(false);
    if (focus) this.find('.more')?.focus();
  }

  protected title(): string {
    const s = this.session();
    return s ? `${this.day(s)}, ${this.hours(s)}` : this.i18n.t('sess.all.title');
  }

  protected day(s: MapSession): string {
    return capital(dayLabel(this.i18n, s.start));
  }

  protected hours(s: MapSession): string {
    return `${hourLabel(this.i18n, s.start)} – ${this.svc.isOpen(s) ? this.i18n.t('sess.now') : hourLabel(this.i18n, s.end)}`;
  }

  protected countText(n: number): string {
    return n === 1 ? this.i18n.t('sess.mapsN.one') : this.i18n.t('sess.mapsN', { n });
  }

  protected name(mapId: string): string {
    return this.svc.mapName(mapId);
  }

  protected itemName(name: string): string {
    return this.data.gameName(name);
  }

  protected signed(n: number): string {
    return signedNum(this.i18n, n);
  }

  protected tone(n: number): string {
    return n > 0 ? 'ok' : n < 0 ? 'bad' : '';
  }

  protected readNow(): void {
    this.closeMenu();
    void this.gains.refresh();
  }

  protected async exportCsv(): Promise<void> {
    try {
      await this.svc.exportCsv();
      this.csvDone.set(true);
    } catch {
      this.csvDone.set(false);
    }
  }

  protected clear(what: 'sessions' | 'maps' | 'both'): void {
    if (what !== 'maps') this.svc.clear();
    if (what !== 'sessions') this.tracker.clear();
    this.closeMenu();
    this.pick('');
  }

  private find(selector: string): HTMLElement | null {
    return this.host.nativeElement.querySelector<HTMLElement>(selector);
  }

  private toTop(): void {
    this.find('.sc')?.scrollTo({ top: 0 });
  }
}
