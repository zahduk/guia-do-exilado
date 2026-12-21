import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { SessionTrackerService } from './session-tracker.service';
import { MapSession, SessionMap, TIME_KINDS, TimeKind, formatDuration, timeShares } from './session-core';

const MAPS_SHOWN = 8;

@Component({
  selector: 'app-sessions',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sessions.component.html',
  styleUrl: './sessions.component.scss',
})
export class SessionsComponent {
  protected readonly svc = inject(SessionTrackerService);
  private i18n = inject(I18n);

  protected readonly picked = signal<string | null>(null);
  protected readonly allMaps = signal(false);
  protected readonly csvDone = signal(false);
  protected readonly kinds = TIME_KINDS;
  protected readonly dur = formatDuration;

  protected readonly list = computed<MapSession[]>(() => {
    const cur = this.svc.current();
    return cur ? [cur, ...this.svc.sessions()] : this.svc.sessions();
  });

  protected readonly selected = computed<MapSession | null>(() => {
    const id = this.picked();
    const l = this.list();
    return l.find((s) => s.id === id) ?? l[0] ?? null;
  });

  protected readonly sum = computed(() => {
    const s = this.selected();
    return s ? this.svc.summaryOf(s) : null;
  });

  protected readonly shares = computed(() => {
    const s = this.selected();
    return s ? timeShares(s.time) : null;
  });

  // Newest first, numbered in play order.
  protected readonly rows = computed(() => {
    const s = this.selected();
    if (!s) return [];
    const maps = this.svc.mapsOf(s);
    return maps.map((m, i) => ({ n: i + 1, m })).reverse();
  });

  protected readonly shownRows = computed(() => (this.allMaps() ? this.rows() : this.rows().slice(0, MAPS_SHOWN)));
  protected readonly hiddenRows = computed(() => Math.max(0, this.rows().length - this.shownRows().length));

  constructor() {
    // "See details" on the end-of-session card.
    effect(() => {
      const id = this.svc.openRequest();
      if (!id) return;
      untracked(() => {
        this.picked.set(id);
        this.allMaps.set(false);
        this.svc.openRequest.set(null);
      });
    });
  }

  protected pick(id: string): void {
    this.picked.set(id);
    this.allMaps.set(false);
  }

  protected label(s: MapSession): string {
    const locale = this.i18n.locale();
    const time = (ms: number): string => new Date(ms).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    const end = this.svc.isOpen(s) ? this.i18n.t('sess.now') : time(s.end);
    return `${this.day(s.start)}, ${time(s.start)} – ${end}`;
  }

  protected mapCount(s: MapSession): number {
    return this.svc.mapsOf(s).length;
  }

  protected name(m: SessionMap): string {
    return this.svc.mapName(m.mapId);
  }

  protected hour(ms: number): string {
    return new Date(ms).toLocaleTimeString(this.i18n.locale(), { hour: '2-digit', minute: '2-digit' });
  }

  protected perHour(n: number): string {
    return n.toLocaleString(this.i18n.locale(), { maximumFractionDigits: 1 });
  }

  protected timeOf(s: MapSession, k: TimeKind): number {
    return s.time[k];
  }

  protected async exportCsv(): Promise<void> {
    try {
      await this.svc.exportCsv();
      this.csvDone.set(true);
    } catch {
      this.csvDone.set(false);
    }
  }

  protected clear(): void {
    if (confirm(this.i18n.t('sess.clearConfirm'))) this.svc.clear();
  }

  private day(ms: number): string {
    const d = new Date(ms);
    const today = new Date();
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    const same = (a: Date, b: Date): boolean => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    if (same(d, today)) return this.i18n.t('sess.today');
    if (same(d, yesterday)) return this.i18n.t('sess.yesterday');
    return d.toLocaleDateString(this.i18n.locale(), { day: '2-digit', month: '2-digit' });
  }
}
