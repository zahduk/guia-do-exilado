import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { bridge } from '../../background/bridge';
import { ConfigService } from '../../background/config.service';
import { I18n, TPipe } from '../../i18n/i18n';
import { applyRange } from '../filters/adjust-filters';
import { applyQuality } from '../filters/pseudo/item-property';
import { PriceCheckState } from '../price-check.state';
import { PriceDataService } from '../trade/price-data.service';
import { PriceService, type RecentWindow } from '../trade/price.service';
import type { ListingRow } from '../trade/price.models';

type RecentState = { kind: 'loading' } | { kind: 'error'; error: string } | { kind: 'ok'; total: number; rows: ListingRow[] };

// Up to 3 digits, rounded up: a max picked from a price keeps that price at or under it.
function roundUp3(v: number): number {
  const step = 10 ** (Math.floor(Math.log10(v)) - 2);
  return Number((Math.ceil(v / step - 1e-9) * step).toPrecision(3));
}

@Component({
  selector: 'app-action-bar',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './action-bar.component.html',
  styleUrl: './action-bar.component.scss',
})
export class ActionBarComponent {
  protected state = inject(PriceCheckState);
  protected svc = inject(PriceService);
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);
  protected data = inject(PriceDataService);

  // Trade watch from this search, at a price the player picks (may be under the cheapest listing).
  protected readonly watchCurrencies = ['exalted', 'chaos', 'divine'];
  protected readonly watchOpen = signal(false);
  protected readonly watchMax = signal('');
  protected readonly watchCur = signal('divine');
  protected readonly watchBusy = signal(false);
  protected readonly watchMsg = signal<{ text: string; bad: boolean } | null>(null);
  // Set when the player types a price or picks a currency: listings that load later stop overwriting it.
  protected readonly watchTouched = signal(false);
  // The watch this panel started or is editing: the next click updates it. Removed in the tab = cleared.
  protected readonly watchId = signal('');
  protected readonly watchValue = computed(() => {
    const n = Number(this.watchMax().replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? n : 0;
  });

  // Listings put up in the last 12 h / 24 h / 3 days, searched apart from the list on screen; kept per search and window.
  protected readonly recentWindows: RecentWindow[] = ['12hours', '1day', '3days'];
  protected readonly recentWin = signal<RecentWindow>('12hours');
  private readonly recentCache = signal<Record<string, RecentState>>({});
  private readonly recentKey = computed(() => `${this.svc.queryId()}|${this.recentWin()}`);
  // The cheapest of the list on screen (any listing time), next to the cheapest of the window.
  protected readonly cheapNow = computed(() => this.svc.listings().find((r) => !r.gone) ?? null);
  protected readonly recent = computed(() => {
    const st = this.recentCache()[this.recentKey()];
    if (!st || st.kind === 'loading') return { kind: 'loading' as const };
    if (st.kind === 'error') return { kind: 'error' as const, error: st.error };
    const rows = st.rows.filter((r) => !r.gone);
    if (!rows.length) return { kind: 'empty' as const };
    const max = this.watchValue();
    const cur = this.watchCur();
    const under = max ? rows.filter((r) => r.div != null && this.svc.fromDiv(r.div, cur)! <= max * 1.0001).length : null;
    // The site sorts by price: the first is the cheapest.
    return { kind: 'ok' as const, cheap: rows[0], total: st.total, shown: rows.length, under };
  });

  constructor() {
    // A new check starts clean; a watch opened for editing shows its price row at once.
    effect(() => {
      this.state.checkSeq();
      const e = untracked(() => this.state.watchEdit());
      this.watchId.set(e?.watchId ?? '');
      this.watchMsg.set(null);
      this.watchOpen.set(!!e);
      if (e) {
        this.watchMax.set(String(e.max));
        this.watchCur.set(e.currency);
      }
    });
    const off = bridge.tradeWatch.onState((s) => {
      if (!this.watchId() || s.watches.some((w) => w.id === this.watchId())) return;
      this.watchId.set('');
      this.watchMsg.set(null);
    });
    inject(DestroyRef).onDestroy(off);
    // Listing values in divine arrive after the listings (currency rates load later): prefill again until the player edits.
    effect(() => {
      this.svc.listings();
      if (!this.watchOpen() || untracked(() => this.watchTouched() || !!this.watchId())) return;
      untracked(() => this.prefill());
    });
    effect(() => {
      const key = this.recentKey();
      const plan = this.state.plan();
      if (!this.watchOpen() || !plan || !this.svc.queryId() || untracked(() => this.recentCache()[key])) return;
      const win = this.recentWin();
      const listing = untracked(() => this.state.listing());
      this.recentCache.update((c) => ({ ...c, [key]: { kind: 'loading' } }));
      void this.svc.recent(plan, listing, win).then((r) => {
        this.recentCache.update((c) => ({ ...c, [key]: r.ok ? { kind: 'ok', total: r.total, rows: r.rows } : { kind: 'error', error: r.error } }));
      });
    });
  }

  protected toggleWatch(): void {
    if (this.watchOpen()) return this.watchOpen.set(false);
    this.watchTouched.set(false);
    this.watchMsg.set(null);
    this.watchOpen.set(true);
  }

  // The top listing (the site sorts by price); a currency outside the three is converted (divine from 0.8 div up).
  private prefill(): void {
    const cheapest = this.svc.listings().find((r) => !r.gone && r.div != null) ?? null;
    if (cheapest && this.watchCurrencies.includes(cheapest.currency)) {
      this.watchCur.set(cheapest.currency);
      this.watchMax.set(String(cheapest.amount));
    } else if (cheapest) {
      const cur = cheapest.div! >= 0.8 ? 'divine' : this.watchCurrencies.includes(this.svc.core()) ? this.svc.core() : 'exalted';
      const v = this.svc.fromDiv(cheapest.div!, cur);
      this.watchCur.set(cur);
      this.watchMax.set(v ? String(roundUp3(v)) : '');
    } else {
      const fc = this.state.plan()?.filters.currency ?? '';
      this.watchCur.set(this.watchCurrencies.includes(fc) ? fc : 'divine');
      this.watchMax.set('');
    }
  }

  protected async startWatch(): Promise<void> {
    const max = this.watchValue();
    if (!max || this.watchBusy()) return;
    this.watchBusy.set(true);
    const editing = this.watchId();
    const r = await this.state.watch(max, this.watchCur(), editing);
    this.watchBusy.set(false);
    if (r.ok) this.watchId.set(r.id);
    this.watchMsg.set(r.ok ? { text: this.i18n.t(editing ? 'watch.updated' : 'watch.started'), bad: false } : { text: r.error, bad: true });
  }

  protected editText(ev: Event): void {
    const el = ev.target as HTMLInputElement;
    if (!el.readOnly) return;
    el.readOnly = false;
    bridge.price.focus();
    el.focus();
  }

  protected doneText(ev: Event): void {
    const el = ev.target as HTMLInputElement;
    el.readOnly = true;
    el.blur();
    bridge.price.blur();
  }

  protected setExact(exact: boolean): void {
    if (exact === this.state.isExact()) return;
    this.cfg.patch('price', { exact });
    const p = this.state.plan();
    if (!p) return;
    const it = this.state.item();
    const q = p.simQuality;
    let next = applyRange(p, this.state.rangePct());
    if (it && q !== null) next = applyQuality(next, it, q, this.state.rangePct());
    this.state.plan.set(next);
    void this.state.search();
  }
}
