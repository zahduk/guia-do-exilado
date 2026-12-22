import { Injectable, computed, inject, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { DataService } from '../background/data.service';
import { IconsService } from '../background/icons.service';
import { I18n } from '../i18n/i18n';
import { ninjaImage } from '../ui/ninja-image';
import { DIVINE_ID, EcoItem, EcoSummary, LeagueStartData, dataTimeText, isStale, pctText, priceIn } from './economy-history';
import { currencyPicture } from './economy-trade';
import { EconomyState, RefreshResult } from './economy.state';

// The main process keeps its copy for the same time.
const KEEP_MS = 10 * 60 * 1000;

// History and league start data: downloaded only when one of those tabs opens or the player clicks Refresh.
@Injectable()
export class EconomyHistoryState {
  private eco = inject(EconomyState);
  private game = inject(DataService);
  private icons = inject(IconsService);
  private i18n = inject(I18n);

  readonly summary = signal<EcoSummary | null>(null);
  readonly loaded = signal(false);
  readonly busy = signal(false);
  readonly failed = signal(false);
  readonly refreshed = signal<RefreshResult>('');
  // When the numbers were published (0 = unknown).
  readonly publishedAt = computed(() => Date.parse(this.summary()?.updated ?? '') || 0);
  private loadedAt = 0;
  private loadedFor = '';
  private inFlightFor = '';
  private again = false;

  readonly leagueStart = signal<LeagueStartData | null>(null);
  readonly leagueStartFailed = signal(false);

  readonly byId = computed(() => new Map((this.summary()?.items ?? []).map((i) => [i.id, i])));
  // One Divine rate for the whole tab: the Divine row's own price (older files wrote a different hour in `div`).
  readonly divEx = computed(() => this.byId().get(DIVINE_ID)?.p || this.summary()?.div || null);

  async load(force = false): Promise<void> {
    const league = this.eco.league();
    // A league change during a download loads the new league as soon as the old one finishes.
    if (this.busy()) {
      if (league !== this.inFlightFor) this.again = true;
      return;
    }
    if (!force && this.loaded() && this.loadedFor === league && Date.now() - this.loadedAt < KEEP_MS) return;
    const before = this.publishedAt();
    this.refreshed.set('');
    this.busy.set(true);
    this.inFlightFor = league;
    this.again = false;
    this.failed.set(false);
    try {
      await this.icons.load();
      const r = await bridge.price.history(league, force);
      // A reply for a league no longer chosen is dropped.
      if (league === this.eco.league()) {
        if (!r.ok) throw new Error(r.error);
        this.summary.set((r.data as EcoSummary | null) ?? null);
        this.loadedFor = league;
        this.loaded.set(true);
        this.loadedAt = Date.now();
        if (force) this.refreshed.set(this.publishedAt() === before ? 'same' : 'new');
      }
    } catch {
      // The old numbers stay on screen; the tab says the download failed.
      this.failed.set(true);
      if (force) this.refreshed.set('fail');
    } finally {
      this.busy.set(false);
      this.inFlightFor = '';
    }
    if (this.again) {
      this.again = false;
      await this.load();
    }
  }

  forget(): void {
    this.loadedFor = '';
    this.summary.set(null);
    this.loaded.set(false);
    this.refreshed.set('');
  }

  async loadLeagueStart(): Promise<void> {
    if (this.leagueStart()) return;
    try {
      await this.icons.load();
      const r = await fetch('data/economy-league-start.json');
      if (!r.ok) throw new Error(String(r.status));
      this.leagueStart.set((await r.json()) as LeagueStartData);
      this.leagueStartFailed.set(false);
    } catch {
      this.leagueStartFailed.set(true);
    }
  }

  icon(name: string, img = ''): string {
    return this.icons.get(name) || ninjaImage(img);
  }

  itemIcon(id: string): string {
    const it = this.byId().get(id);
    const pic = currencyPicture(id, (n) => this.icons.get(n));
    return (it ? this.icon(it.n, it.img) : '') || pic.icon;
  }

  name(id: string): string {
    const it = this.byId().get(id);
    if (it) return this.game.gameName(it.n);
    const known = currencyPicture(id, () => '').name;
    return known ? this.game.gameName(known) : id.split('/').pop() || id;
  }

  // Exalted or Divine, with the picture of that currency.
  price(pEx: number, id = ''): { text: string; icon: string; alt: string } {
    const p = priceIn(pEx, this.divEx(), id);
    const name = p.unit === 'div' ? 'Divine Orb' : 'Exalted Orb';
    return { text: this.eco.fmt(p.value), icon: this.icons.get(name), alt: this.game.gameName(name) };
  }

  pct(v: number | null): string {
    return pctText(v, this.i18n.locale());
  }

  num(v: number): string {
    return Math.round(v).toLocaleString(this.i18n.locale());
  }

  updatedText(): string {
    return dataTimeText(this.summary()?.hour ?? 0, new Date(), this.i18n.locale());
  }

  stale(): boolean {
    return isStale(this.summary()?.hour ?? 0, new Date());
  }

  sparkPoints(it: EcoItem, count: number, w = 110, h = 34): string {
    const pts = it.s.slice(-count).map((v, i) => [i, v] as const).filter((x): x is readonly [number, number] => x[1] !== null);
    if (pts.length < 2) return '';
    const lo = Math.min(...pts.map((p) => p[1]));
    const hi = Math.max(...pts.map((p) => p[1]));
    const span = hi - lo || 1;
    return pts.map(([i, v]) => `${((i / (count - 1)) * w).toFixed(1)},${(3 + (1 - (v - lo) / span) * (h - 6)).toFixed(1)}`).join(' ');
  }
}
