import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { EcoItem, filterItems, sortRows } from './economy-history';
import { EconomyHistoryState } from './economy-history.state';
import { EconomyState } from './economy.state';

type RateSort = 'vx' | 'p' | 'c24' | 'c7' | 'c30';

const PAGE = 120;

// "Cotações": hourly Currency Exchange history (30 days) of the selected league.
@Component({
  selector: 'app-economy-rates',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './economy-rates.component.html',
  styleUrls: ['./eco2.scss', './economy-rates.component.scss'],
})
export class EconomyRatesComponent {
  protected readonly h = inject(EconomyHistoryState);
  protected readonly eco = inject(EconomyState);

  protected readonly cat = signal('');
  protected readonly text = signal('');
  protected readonly span = signal<7 | 30>(7);
  protected readonly chartSpan = signal<7 | 30>(30);
  protected readonly sortKey = signal<RateSort>('vx');
  protected readonly sortDesc = signal(true);
  protected readonly shown = signal(PAGE);
  protected readonly picked = signal('');

  protected readonly cats = computed(() => {
    const seen = new Set((this.h.summary()?.items ?? []).map((i) => i.c));
    return ['Currency', 'Ritual', 'Essences', 'Runes', 'SoulCores', 'UncutGems', 'LineageSupportGems', 'Fragments', 'Breach', 'Delirium', 'Abyss', 'Expedition'].filter((c) => seen.has(c));
  });

  protected readonly rows = computed(() => {
    const list = filterItems(this.h.summary()?.items ?? [], { cat: this.cat(), text: this.text() }, (n) => this.eco.nm(n));
    return sortRows(list, this.sortKey(), this.sortDesc());
  });

  protected readonly detail = computed<EcoItem | null>(() => this.h.byId().get(this.picked()) ?? this.rows()[0] ?? null);

  protected readonly chart = computed(() => {
    const it = this.detail();
    if (!it) return null;
    const n = this.chartSpan() === 7 ? 14 : 60;
    const ps = it.s.slice(-n);
    const vs = it.sv.slice(-n);
    const known = ps.filter((x): x is number => x !== null);
    if (known.length < 2) return null;
    const W = 600;
    const H = 200;
    const lo = Math.min(...known);
    const hi = Math.max(...known);
    const pad = (hi - lo || hi * 0.05 || 1) * 0.12;
    const y = (v: number) => 12 + (1 - (v - (lo - pad)) / (hi - lo + 2 * pad)) * (H - 24);
    const x = (i: number) => (i / (n - 1)) * (W - 10) + 5;
    const line = ps
      .map((v, i) => (v === null ? '' : `${x(i).toFixed(1)},${y(v).toFixed(1)}`))
      .filter(Boolean)
      .join(' ');
    const vmax = Math.max(...vs, 1);
    const bars = vs.map((v, i) => ({ x: x(i) - 3, h: (v / vmax) * 50, w: Math.max(2, (W / n) * 0.6) }));
    const grid = [0, 1, 2, 3].map((g) => 12 + (g * (H - 24)) / 3);
    const avgVol = vs.reduce((a, b) => a + b, 0) / Math.max(1, vs.filter((v) => v > 0).length);
    return { W, H, line, bars, grid, lo, hi, avgVol, up: known[known.length - 1] >= known[0] };
  });

  protected readonly visible = computed(() => this.rows().slice(0, this.shown()));

  protected setSort(k: RateSort): void {
    if (this.sortKey() === k) this.sortDesc.update((d) => !d);
    else {
      this.sortKey.set(k);
      this.sortDesc.set(true);
    }
  }

  protected setCat(c: string): void {
    this.cat.set(this.cat() === c ? '' : c);
    this.shown.set(PAGE);
  }

  protected kind(c: string): string {
    return this.eco.kindLabel(c);
  }

  protected spark(it: EcoItem): string {
    return this.h.sparkPoints(it, this.span() === 7 ? 14 : 60);
  }

  protected sparkUp(it: EcoItem): boolean {
    return ((this.span() === 7 ? it.c7 : it.c30) ?? it.c24 ?? 0) >= 0;
  }

  protected more(): void {
    this.shown.update((n) => n + PAGE);
  }
}
