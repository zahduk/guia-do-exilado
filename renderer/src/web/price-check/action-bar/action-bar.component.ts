import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { bridge } from '../../background/bridge';
import { ConfigService } from '../../background/config.service';
import { I18n, TPipe } from '../../i18n/i18n';
import { applyRange } from '../filters/adjust-filters';
import { applyQuality } from '../filters/pseudo/item-property';
import { PriceCheckState } from '../price-check.state';
import { PriceDataService } from '../trade/price-data.service';
import { PriceService } from '../trade/price.service';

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
  // The watch this panel started or is editing: the next click updates it. Removed in the tab = cleared.
  protected readonly watchId = signal('');
  protected readonly watchValue = computed(() => {
    const n = Number(this.watchMax().replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? n : 0;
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
  }

  protected toggleWatch(): void {
    if (this.watchOpen()) return this.watchOpen.set(false);
    const cheapest = this.svc.listings().find((r) => this.watchCurrencies.includes(r.currency));
    const cur = cheapest?.currency ?? (this.watchCurrencies.includes(this.state.plan()?.filters.currency ?? '') ? this.state.plan()!.filters.currency : 'divine');
    this.watchCur.set(cur);
    this.watchMax.set(cheapest ? String(cheapest.amount) : '');
    this.watchMsg.set(null);
    this.watchOpen.set(true);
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
