import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent } from '../ui/icon.component';
import { DataService } from '../background/data.service';
import { I18n, TPipe } from '../i18n/i18n';
import {
  buildLiveStashRows,
  farmIcon,
  formatClock,
  formatCompactMoney,
  formatDivEx,
  formatDuration,
  formatMoney,
  formatUnitPrice,
  type SessionItemDelta,
} from './profit-core';
import { ProfitService } from './profit.service';
import { ProfitStashViewComponent } from './profit-stash-view.component';

type SubTab = 'session' | 'stash' | 'tabs';
type BreakdownMode = 'div' | 'pct';
type SideTab = 'tabs' | 'snapshots';
type SortCol = 'name' | 'qty' | 'unit' | 'div';

interface BreakdownItem {
  name: string;
  farmId: string | null;
  div: number;
  pct: number;
}

@Component({
  selector: 'app-profit',
  imports: [FormsModule, TPipe, IconComponent, ProfitStashViewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './profit.component.html',
  styleUrl: './profit.component.scss',
})
export class ProfitComponent {
  protected readonly svc = inject(ProfitService);
  protected readonly i18n = inject(I18n);
  private readonly data = inject(DataService);

  protected readonly farmIcon = farmIcon;
  protected readonly sub = signal<SubTab>('session');

  protected readonly breakdownMode = signal<BreakdownMode>('div');
  protected readonly sideTab = signal<SideTab>('snapshots');
  protected readonly searchQuery = signal('');
  protected readonly tabFilter = signal('');
  protected readonly sortCol = signal<SortCol>('div');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  // 'opened' when inspecting a saved session, 'live' when viewing an active run, 'idle' otherwise.
  protected readonly viewMode = computed<'opened' | 'live' | 'idle'>(() => {
    if (this.svc.opened()) return 'opened';
    if (this.svc.session()) return 'live';
    return 'idle';
  });

  protected readonly canReuseSnap = computed(() => {
    const sp = this.svc.snap();
    if (!sp) return false;
    return sp.league === this.svc.league() && Date.now() - sp.at <= 5 * 60 * 1000;
  });

  protected readonly selectedTabTotals = computed(() => {
    const allowed = new Set(this.svc.onTabs());
    const all = this.svc.tabTotals();
    return allowed.size ? all.filter((t) => allowed.has(t.name)) : all;
  });

  protected readonly currentTotalDiv = computed(() => this.selectedTabTotals().reduce((s, t) => s + t.div, 0));

  protected readonly snapshotSummary = computed(() => {
    const mode = this.viewMode();
    if (mode === 'opened') {
      const op = this.svc.opened()!;
      const r = op.result;
      return {
        title: op.title || this.i18n.t('profit.snap.title'),
        startAt: op.start.at,
        endAt: op.end.at,
        isLive: false,
        durationMs: r.durationMs,
        revenue: r.gross,
        cost: r.spent,
        net: r.div,
        perHour: r.perHour,
        maps: r.maps,
        perMap: r.perMap,
        stale: r.stale,
        syncedAt: op.end.at,
      };
    }
    if (mode === 'live') {
      const act = this.svc.session()!;
      const r = this.svc.liveSessionResult()!;
      return {
        title: act.title || this.i18n.t('profit.snap.title'),
        startAt: act.start.at,
        endAt: 0,
        isLive: true,
        durationMs: r.durationMs,
        revenue: r.gross,
        cost: r.spent,
        net: r.div,
        perHour: r.perHour,
        maps: r.maps,
        perMap: r.perMap,
        stale: false,
        syncedAt: this.svc.snap()?.at || act.start.at,
      };
    }
    return {
      title: this.i18n.t('profit.snap.title'),
      startAt: 0,
      endAt: 0,
      isLive: false,
      durationMs: 0,
      revenue: 0,
      cost: 0,
      net: 0,
      perHour: null as number | null,
      maps: 0,
      perMap: null as number | null,
      stale: false,
      syncedAt: this.svc.snap()?.at || 0,
    };
  });

  protected readonly breakdownRows = computed<BreakdownItem[]>(() => {
    const mode = this.viewMode();
    let raw: { name: string; farmId: string | null; div: number }[] = [];
    if (mode === 'opened') {
      raw = this.svc.opened()!.result.tabs.filter((t) => Math.abs(t.div) > 0.0001);
    } else if (mode === 'live') {
      raw = this.svc.liveSessionResult()!.tabs.filter((t) => Math.abs(t.div) > 0.0001);
    } else {
      raw = this.selectedTabTotals().filter((t) => t.div > 0.0001);
    }
    const denom = raw.reduce((sum, x) => sum + Math.abs(x.div), 0);
    return raw
      .map((x) => ({
        name: x.name,
        farmId: x.farmId,
        div: x.div,
        pct: denom > 0 ? (x.div / denom) * 100 : 0,
      }))
      .sort((a, b) => Math.abs(b.div) - Math.abs(a.div));
  });

  protected readonly allTableRows = computed<SessionItemDelta[]>(() => {
    const mode = this.viewMode();
    if (mode === 'opened') {
      const r = this.svc.opened()!.result;
      return [...r.gains, ...r.losses];
    }
    if (mode === 'live') {
      const r = this.svc.liveSessionResult()!;
      return [...r.gains, ...r.losses];
    }
    return buildLiveStashRows(this.svc.snap(), this.svc.idx(), this.svc.onTabs());
  });

  protected readonly availableFilterTabs = computed<string[]>(() => {
    const set = new Set<string>();
    for (const r of this.breakdownRows()) set.add(r.name);
    for (const row of this.allTableRows()) {
      for (const t of row.tabs || []) set.add(t);
    }
    return [...set];
  });

  protected readonly filteredRows = computed<SessionItemDelta[]>(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const tab = this.tabFilter();
    const col = this.sortCol();
    const dir = this.sortDir() === 'asc' ? 1 : -1;

    let rows = this.allTableRows();
    if (tab) {
      rows = rows.filter((r) => (r.tabs || []).includes(tab));
    }
    if (q) {
      rows = rows.filter((r) => r.name.toLowerCase().includes(q) || this.itemName(r.name).toLowerCase().includes(q));
    }
    return [...rows].sort((a, b) => {
      let diff = 0;
      if (col === 'name') diff = this.itemName(a.name).localeCompare(this.itemName(b.name), this.i18n.locale());
      else if (col === 'qty') diff = a.qty - b.qty;
      else if (col === 'unit') diff = a.unit - b.unit;
      else diff = a.div - b.div;
      if (diff !== 0) return diff * dir;
      return Math.abs(b.div) - Math.abs(a.div);
    });
  });

  protected readonly syncedAgoLabel = computed(() => {
    const ts = this.snapshotSummary().syncedAt;
    if (!ts) return this.i18n.t('profit.notReadYet');
    const sec = Math.max(0, Math.floor((this.svc.now() - ts) / 1000));
    if (sec < 45) return this.i18n.t('profit.snap.agoNow');
    const min = Math.floor(sec / 60);
    if (min < 60) return this.i18n.t('profit.snap.agoMin', { n: min });
    const hr = Math.floor(min / 60);
    if (hr < 24) return this.i18n.t('profit.snap.agoHour', { n: hr });
    const days = Math.floor(hr / 24);
    return this.i18n.t('profit.snap.agoDay', { n: days });
  });

  protected readonly progressLabel = computed(() => {
    const b = this.svc.busy();
    if (!b) return '';
    if (b.stage === 'wait') {
      return this.i18n.t('profit.progress.wait', { sec: Math.max(1, Math.ceil((b.wait || 0) / 1000)) });
    }
    if (b.stage === 'fetch') {
      return this.i18n.t('profit.progress.fetch', { done: b.done ?? 0, of: b.of ?? 0 });
    }
    return this.i18n.t('profit.progress.search', { n: b.searches ?? 0 });
  });

  protected readonly coolMmss = computed(() => {
    const sec = Math.ceil(this.svc.coolLeft() / 1000);
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  });

  protected readonly nextPartialMmss = computed(() => {
    const sec = Math.ceil(this.svc.nextPartialIn() / 1000);
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  });

  protected openSub(tab: SubTab): void {
    if (tab !== 'stash') this.svc.clearPeek();
    this.sub.set(tab);
  }

  protected toggleSort(col: SortCol): void {
    if (this.sortCol() === col) {
      this.sortDir.set(this.sortDir() === 'desc' ? 'asc' : 'desc');
    } else {
      this.sortCol.set(col);
      this.sortDir.set(col === 'name' ? 'asc' : 'desc');
    }
  }

  protected toggleTabFilter(name: string): void {
    this.tabFilter.set(this.tabFilter() === name ? '' : name);
  }

  protected async refreshCurrentView(): Promise<void> {
    const mode = this.viewMode();
    if (mode === 'live') {
      await this.svc.capturePartial();
    } else if (mode === 'opened') {
      await this.svc.reReadOpenedEnd();
    } else {
      await this.svc.readStash('refresh');
    }
  }

  protected async startSession(forceFresh: boolean): Promise<void> {
    this.tabFilter.set('');
    await this.svc.startSession({
      title: '',
      amount: 0,
      cur: 'div',
      maps: 0,
      forceFresh,
    });
  }

  protected selectSavedSnapshot(id: number): void {
    this.tabFilter.set('');
    void this.svc.openHistorySession(id);
  }

  protected selectLiveOrNew(): void {
    this.tabFilter.set('');
    this.svc.opened.set(null);
  }

  protected deleteSnapshot(id: number, ev: Event): void {
    ev.stopPropagation();
    void this.svc.deleteHistorySession(id);
  }

  protected peekInStash(): void {
    this.svc.peekOpenedInStash();
    this.sub.set('stash');
  }

  protected money(div: number, signed = false): string {
    return formatMoney(div, this.svc.idx().exDiv, signed);
  }

  protected divEx(div: number, signed = false): string {
    return formatDivEx(div, this.svc.idx().exDiv, signed);
  }

  protected compact(div: number, signed = false): string {
    return formatCompactMoney(div, this.svc.idx().exDiv, signed);
  }

  protected unitPrice(unitDiv: number): string {
    return formatUnitPrice(unitDiv, this.svc.idx().exDiv);
  }

  protected itemName(en: string): string {
    return this.data.gameName(en);
  }

  protected fmtQty(qty: number, isDelta: boolean): string {
    const n = Math.abs(qty).toLocaleString(this.i18n.locale());
    if (!isDelta) return n;
    if (qty > 0) return `+${n}`;
    if (qty < 0) return `-${n}`;
    return '0';
  }

  protected fmtPct(pct: number, isDelta: boolean): string {
    const sign = isDelta && pct > 0.05 ? '+' : '';
    return `${sign}${pct.toFixed(1).replace(/\.0$/, '')}%`;
  }

  protected clock(ms: number): string {
    return formatClock(ms);
  }

  protected duration(ms: number): string {
    return formatDuration(ms);
  }

  protected fmtDayTime(ts: number): string {
    if (!ts) return '—';
    const d = new Date(ts);
    const loc = this.i18n.locale();
    const weekday = d.toLocaleDateString(loc, { weekday: 'short' }).replace(/\.$/, '');
    const time = d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
    return `${weekday} ${time}`;
  }

  protected fmtShortDate(ts: number): string {
    if (!ts) return '—';
    return new Date(ts).toLocaleDateString(this.i18n.locale(), { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
}
