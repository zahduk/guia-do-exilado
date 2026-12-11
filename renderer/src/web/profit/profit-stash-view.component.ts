import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { IconComponent } from '../ui/icon.component';
import { DataService } from '../background/data.service';
import { I18n, TPipe } from '../i18n/i18n';
import {
  FARM_TABS,
  buildCustomStashView,
  buildStashView,
  farmIcon,
  formatMoney,
  formatShort,
  summarizeTabs,
  type CustomStashTabView,
  type StashSlotVm,
  type StashTabView,
} from './profit-core';
import { ProfitService } from './profit.service';

@Component({
  selector: 'app-profit-stash-view',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './profit-stash-view.component.html',
  styleUrl: './profit-stash-view.component.scss',
})
export class ProfitStashViewComponent {
  protected readonly svc = inject(ProfitService);
  private readonly i18n = inject(I18n);
  private readonly data = inject(DataService);
  readonly backToSession = output<void>();
  readonly openTabs = output<void>();

  protected readonly farmIcon = farmIcon;
  protected readonly page = signal(0);

  protected readonly activeSnap = computed(() => this.svc.peek()?.end ?? this.svc.snap());

  protected readonly tabs = computed(() => {
    const all = summarizeTabs(this.activeSnap(), this.svc.idx());
    const allowed = new Set(this.svc.onTabs());
    const filtered = allowed.size ? all.filter((t) => allowed.has(t.name)) : all;
    return filtered.length ? filtered : all;
  });

  protected readonly currentTab = computed(() => {
    const list = this.tabs();
    const sel = this.svc.selectedTab();
    return list.find((t) => t.name === sel) ?? list[0] ?? null;
  });

  protected readonly activeBoardFarmId = computed<string | null>(() => this.currentTab()?.farmId ?? null);

  protected readonly currentView = computed<StashTabView | null>(() => {
    const tab = this.currentTab();
    if (!tab?.farmId) return null;
    return buildStashView(this.activeSnap(), tab.farmId, this.svc.idx(), tab.name);
  });

  protected readonly currentCustomView = computed<CustomStashTabView | null>(() => {
    if (this.currentView()) return null;
    const tab = this.currentTab();
    if (!tab) return null;
    return buildCustomStashView(this.activeSnap(), tab.name, this.svc.idx());
  });

  protected readonly currentPage = computed(() => {
    const v = this.currentView();
    if (!v) return 0;
    return Math.max(0, Math.min(this.page(), v.pages - 1));
  });

  protected readonly pageSlots = computed(() => {
    const v = this.currentView();
    if (!v) return [];
    const pg = this.currentPage();
    return v.slots.filter((s) => s.page === pg);
  });

  protected readonly pageList = computed(() => {
    const v = this.currentView();
    if (!v || v.pages <= 1) return [];
    return Array.from({ length: v.pages }, (_, i) => ({
      index: i,
      count: v.slots.filter((s) => s.page === i && s.has).length,
    }));
  });

  protected readonly boardWatermark = computed(() => {
    const fid = this.activeBoardFarmId();
    const def = FARM_TABS.find((f) => f.id === fid);
    if (!def) return '';
    const v = this.currentView();
    return v && v.pages > 1 ? `${def.name} · ${this.currentPage() + 1}/${v.pages}` : def.name;
  });

  protected readonly totalWorth = computed(() => this.tabs().reduce((sum, t) => sum + t.div, 0));

  protected readonly worthChart = computed(() => {
    if (this.svc.peek()) return null;
    const cutoff = Date.now() - 30 * 86_400_000;
    const pts = this.svc.worth().filter((p) => p.at >= cutoff);
    if (pts.length < 2) return null;
    const W = 200;
    const H = 48;
    const t0 = pts[0].at;
    const t1 = pts[pts.length - 1].at || t0 + 1;
    const lo = Math.min(...pts.map((p) => p.div));
    const hi = Math.max(...pts.map((p) => p.div));
    const span = hi - lo || 1;
    const coords = pts.map((p) => [
      ((p.at - t0) / (t1 - t0 || 1)) * (W - 6) + 3,
      H - 5 - ((p.div - lo) / span) * (H - 12),
    ]);
    const line = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const area = `3,${H} ${line} ${W - 3},${H}`;
    const delta = pts[pts.length - 1].div - pts[0].div;
    return {
      line,
      area,
      delta,
      since: this.fmtDate(pts[0].at),
      count: pts.length,
    };
  });

  protected readonly topItems = computed(() => {
    const v = this.currentView();
    if (v) {
      return v.slots
        .filter((s) => s.has && s.div > 0)
        .sort((a, b) => b.div - a.div)
        .slice(0, 6)
        .map((s) => ({ key: s.coord, name: s.name, icon: s.icon, qty: s.qty, unit: s.unit, div: s.div }));
    }
    const cv = this.currentCustomView();
    if (cv) {
      return cv.items
        .filter((it) => it.div > 0)
        .slice(0, 6)
        .map((it) => ({ key: it.key, name: it.name, icon: it.icon, qty: it.qty, unit: it.unit, div: it.div }));
    }
    return [];
  });

  protected readonly sideTitle = computed(() => this.currentTab()?.name || '');
  protected readonly sideSub = computed(() => {
    const fid = this.activeBoardFarmId();
    const def = FARM_TABS.find((f) => f.id === fid);
    return def && def.name.toLowerCase() !== this.sideTitle().toLowerCase() ? def.name : '';
  });

  protected readonly sideTotal = computed(() => this.currentView()?.total ?? this.currentCustomView()?.total ?? 0);
  protected readonly sideUnpriced = computed(() => this.currentView()?.unpriced ?? this.currentCustomView()?.unpriced ?? 0);
  protected readonly filledCount = computed(() => this.currentView()?.slots.filter((s) => s.has).length ?? 0);

  protected readonly divIcon = computed(() => this.svc.idx().resolveIcon('Divine Orb'));
  protected readonly exIcon = computed(() => this.svc.idx().resolveIcon('Exalted Orb'));

  protected itemName(en: string): string {
    return this.data.gameName(en);
  }

  protected selectTab(name: string): void {
    this.svc.setSelectedTab(name);
    this.page.set(0);
  }

  protected pct(n: number): string {
    const s = this.currentView()?.boardSize ?? 936;
    return `${((n / s) * 100).toFixed(3)}%`;
  }

  protected slotVal(slot: StashSlotVm): { n: string; cur: 'div' | 'ex'; icon: string } | null {
    if (!slot.has || !slot.how) return null;
    const sh = formatShort(slot.div, this.svc.idx().exDiv);
    return { ...sh, icon: sh.cur === 'div' ? this.divIcon() : this.exIcon() };
  }

  protected money(div: number, signed = false): string {
    return formatMoney(div, this.svc.idx().exDiv, signed);
  }

  protected fmtTime(ts: number): string {
    if (!ts) return '';
    return new Date(ts).toLocaleTimeString(this.i18n.locale(), { hour: '2-digit', minute: '2-digit' });
  }

  protected fmtDate(ts: number): string {
    if (!ts) return '';
    return new Date(ts).toLocaleDateString(this.i18n.locale(), { day: '2-digit', month: '2-digit' });
  }

  protected slotTipPos(slot: StashSlotVm): string {
    const S = this.currentView()?.boardSize ?? 936;
    const cls: string[] = [];
    if (slot.y < 170) cls.push('tip-b');
    if (slot.x < 150) cls.push('tip-l');
    else if (slot.x + slot.w > S - 150) cls.push('tip-r');
    return cls.join(' ');
  }

  protected leavePeek(goSession: boolean): void {
    this.svc.clearPeek();
    if (goSession) this.backToSession.emit();
  }
}
