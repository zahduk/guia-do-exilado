import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  bridge,
  type TradeAuthState,
  type TradeWatchFind,
  type TradeWatchHistory,
  type TradeWatchInfo,
  type TradeWatchState,
} from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { ItemTipComponent } from '../price-check/trade/item-tip.component';
import { PriceDataService } from '../price-check/trade/price-data.service';
import { bands, chart, convert, fmt, lowest, type HistoryPoint } from './watch-history';
import { applyEdit, newStat, queryPreview, queryPrice, queryStats, type QueryStat } from './watch-query';
import { toTip, type TipItem, type TradeItem } from '../price-check/trade/price-tip';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';

const MAX_WATCHES = 5;

interface WatchEditor {
  id: string;
  name: string;
  url: string;
  origUrl: string;
  stats: QueryStat[];
  priceMax: string;
  priceCur: string;
  addTerm: string;
}

// Live searches from the trade site: alerts only, every buy or whisper is a player click.
@Component({
  selector: 'app-trade-watch',
  imports: [TPipe, FormsModule, IconComponent, ItemTipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trade-watch.component.html',
  styleUrl: './trade-watch.component.scss',
})
export class TradeWatchComponent {
  private i18n = inject(I18n);
  private cfg = inject(ConfigService);
  protected data = inject(PriceDataService);
  protected readonly sound = computed(() => this.cfg.config().tradeWatch.sound);
  protected readonly volume = computed(() => this.cfg.config().tradeWatch.volume);

  protected readonly max = MAX_WATCHES;
  protected readonly auth = signal<TradeAuthState | null>(null);
  protected readonly st = signal<TradeWatchState>({ watches: [], found: [] });
  protected readonly tips = computed(
    () => new Map(this.st().found.map((f): [string, TipItem | null] => [f.key, toTip(f.item as TradeItem | null)])),
  );
  protected readonly url = signal('');
  protected readonly name = signal('');
  protected readonly busy = signal(false);
  protected readonly editor = signal<WatchEditor | null>(null);
  protected readonly currencies = ['exalted', 'chaos', 'divine'];
  // Pasted links have no saved preview: it is drawn from the search read from the id.
  protected readonly previews = computed(() => {
    this.data.loaded();
    return new Map(
      this.st().watches.map((w): [string, TipItem | null] => {
        if (w.preview) return [w.id, w.preview as TipItem];
        if (!w.query) return [w.id, null];
        const p = queryPrice(w.query);
        const line = p.max == null ? '' : this.i18n.t('watch.maxLine', { n: p.max, c: p.option });
        const stats = queryStats(w.query, (id) => this.data.statText(id));
        return [w.id, queryPreview(w.query, stats, line, this.i18n.t('watch.anyMods')) as TipItem];
      }),
    );
  });
  protected readonly authBusy = signal(false);
  protected readonly error = signal('');
  protected readonly notice = signal<{ key: string; text: string; bad: boolean } | null>(null);
  protected readonly acting = signal('');
  protected readonly now = signal(Date.now());
  protected readonly full = computed(() => this.st().watches.length >= MAX_WATCHES);

  constructor() {
    void this.load();
    void this.data.load();
    const off = bridge.tradeWatch.onState((s) => this.st.set(s));
    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => {
      off();
      clearInterval(timer);
    });
  }

  private async load(): Promise<void> {
    const [a, s] = await Promise.all([bridge.price.authStatus(), bridge.tradeWatch.state()]);
    if (a.ok) this.auth.set(a.data);
    if (s.ok) this.st.set(s.data);
  }

  protected async login(): Promise<void> {
    this.authBusy.set(true);
    this.error.set('');
    const r = await bridge.price.login();
    this.authBusy.set(false);
    if (r.ok) this.auth.set(r.data);
    else this.error.set(r.error);
  }

  protected async logout(): Promise<void> {
    this.authBusy.set(true);
    this.error.set('');
    const r = await bridge.price.logout();
    this.authBusy.set(false);
    if (r.ok) this.auth.set(r.data);
    else this.error.set(r.error);
  }

  protected async add(): Promise<void> {
    if (!this.url().trim() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const r = await bridge.tradeWatch.add(this.url().trim(), this.name().trim());
    this.busy.set(false);
    if (!r.ok) {
      this.error.set(r.error);
      return;
    }
    this.st.set(r.data);
    this.url.set('');
    this.name.set('');
  }

  protected setSound(on: boolean): void {
    this.cfg.patch('tradeWatch', { sound: on });
  }

  protected setVolume(v: number): void {
    this.cfg.patch('tradeWatch', { volume: Math.min(1, Math.max(0, v)) });
  }

  protected async remove(w: TradeWatchInfo): Promise<void> {
    const r = await bridge.tradeWatch.remove(w.id);
    if (r.ok) this.st.set(r.data);
  }

  protected async editWatch(w: TradeWatchInfo): Promise<void> {
    this.error.set('');
    const r = await bridge.tradeWatch.edit(w.id);
    if (!r.ok) this.error.set(r.error);
  }

  protected async renew(w: TradeWatchInfo): Promise<void> {
    const r = await bridge.tradeWatch.renew(w.id);
    if (r.ok) this.st.set(r.data);
    else this.error.set(r.error);
  }

  protected async clear(): Promise<void> {
    const r = await bridge.tradeWatch.clearFound();
    if (r.ok) this.st.set(r.data);
  }

  protected async act(f: TradeWatchFind, kind: 'hideout' | 'whisper'): Promise<void> {
    this.acting.set(f.key);
    const r = await bridge.tradeWatch.act(f.key, kind);
    this.acting.set('');
    this.notice.set({
      key: f.key,
      text: r.ok ? this.i18n.t('watch.sent.' + kind) : r.error,
      bad: !r.ok,
    });
  }

  // Online listing without a whisper token: the message goes through the game chat, like the price check.
  protected chatWhisper(f: TradeWatchFind): void {
    bridge.price.whisper(f.whisper);
    this.notice.set({ key: f.key, text: this.i18n.t('watch.sent.chat'), bad: false });
  }

  protected searchUrl(w: TradeWatchInfo): string {
    return `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(w.league)}/${w.searchId}`;
  }

  // Pasted-link watches: the filters read from the search id, edited here and sent as a new search.
  protected editLink(w: TradeWatchInfo): void {
    this.error.set('');
    const p = w.query ? queryPrice(w.query) : { max: null, option: '' };
    this.editor.set({
      id: w.id,
      name: w.name,
      url: this.searchUrl(w),
      origUrl: this.searchUrl(w),
      stats: w.query ? queryStats(w.query, (id) => this.data.statText(id)) : [],
      priceMax: p.max == null ? '' : String(p.max),
      priceCur: p.option || 'exalted',
      addTerm: '',
    });
  }

  // poe.ninja history of unique watches, loaded when the panel first opens.
  protected readonly histOpen = signal('');
  protected readonly histDays = signal(7);
  protected readonly histWindows = [7, 30, 120];
  private readonly histData = signal<Record<string, { busy: boolean; data: TradeWatchHistory | null; error: string }>>({});
  protected readonly fmt = fmt;

  protected uniqueOf(w: TradeWatchInfo): { name: string; base: string } | null {
    if (w.preview?.rarity === 'unique' && w.preview.title.length === 2) return { name: w.preview.title[0], base: w.preview.title[1] };
    const opt = (x: unknown): string => (typeof x === 'string' ? x : ((x as { option?: string } | undefined)?.option ?? ''));
    const name = opt(w.query?.name);
    return name ? { name, base: opt(w.query?.type) } : null;
  }

  protected async toggleHistory(w: TradeWatchInfo): Promise<void> {
    if (this.histOpen() === w.id) return this.histOpen.set('');
    this.histOpen.set(w.id);
    const u = this.uniqueOf(w);
    if (!u || this.histData()[w.id]?.data) return;
    this.histData.update((m) => ({ ...m, [w.id]: { busy: true, data: null, error: '' } }));
    const r = await bridge.tradeWatch.history(w.league, u.name, u.base);
    this.histData.update((m) => ({ ...m, [w.id]: { busy: false, data: r.ok ? r.data : null, error: r.ok ? '' : r.error } }));
  }

  // The open panel, in the watch's currency (divine when the watch has no max or the rate is missing).
  protected readonly hist = computed(() => {
    const id = this.histOpen();
    const w = this.st().watches.find((x) => x.id === id);
    const st = this.histData()[id];
    if (!w || !st) return null;
    const h = st.data;
    if (!h) return { busy: st.busy, error: st.error, none: !st.busy && !st.error, view: null };
    const days = this.histDays();
    const want = w.limit?.currency ?? 'divine';
    const cur = convert(1, h.rates, want) != null ? want : 'divine';
    const max = w.limit && cur === w.limit.currency ? w.limit.max : null;
    const conv = (v: number): number => convert(v, h.rates, cur) ?? v;
    const points: HistoryPoint[] = h.points.map((p) => ({ daysAgo: p.daysAgo, value: conv(p.value) }));
    const low = lowest(points, days);
    return {
      busy: false,
      error: '',
      none: false,
      view: {
        cur,
        noRate: cur !== want,
        now: conv(h.value),
        listings: h.listings,
        max,
        low,
        bands: max != null ? bands(points, max, days) : [],
        chart: chart(points, days, max, 360, 80),
      },
    };
  });

  protected daysAgo(daysAgo: number): string {
    return daysAgo === 0 ? this.i18n.t('watch.hist.today') : this.i18n.t('watch.hist.daysAgo', { n: daysAgo });
  }

  protected readonly statHits = computed(() => {
    const term = this.editor()?.addTerm.trim() ?? '';
    return term.length < 2 || !this.data.loaded() ? [] : this.data.searchStats(term, 12);
  });

  protected addStat(id: string): void {
    this.patchEditor((e) => ({ stats: [...e.stats, newStat(id, (x) => this.data.statText(x))], addTerm: '' }));
  }

  protected removeStat(i: number): void {
    this.patchEditor((e) => ({ stats: e.stats.filter((_, j) => j !== i) }));
  }

  protected patchEditor(fn: (e: WatchEditor) => Partial<WatchEditor>): void {
    const e = this.editor();
    if (e) this.editor.set({ ...e, ...fn(e) });
  }

  protected setStat(i: number, patch: Partial<QueryStat>): void {
    this.patchEditor((e) => ({ stats: e.stats.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));
  }

  // Empty = no limit; anything else that is not a number keeps the old value.
  protected numOr(v: string, old: number | null): number | null {
    const t = v.trim().replace(',', '.');
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : old;
  }

  protected openWatchSite(w: TradeWatchInfo): void {
    void bridge.files.openExternal(this.searchUrl(w));
  }

  protected async saveEdit(w: TradeWatchInfo): Promise<void> {
    const e = this.editor();
    if (!e || !e.url.trim() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    let r;
    if (e.url.trim() !== e.origUrl || !w.query) {
      r = await bridge.tradeWatch.add(e.url.trim(), e.name.trim(), e.id);
    } else {
      const query = applyEdit(w.query, e.stats, { max: this.numOr(e.priceMax, null), option: e.priceCur });
      r = await bridge.tradeWatch.addQuery(w.league, { query, sort: { price: 'asc' } }, e.name.trim(), null, e.id);
    }
    this.busy.set(false);
    if (r.ok) this.editor.set(null);
    else this.error.set(r.error);
  }

  protected openSite(f: TradeWatchFind): void {
    void bridge.files.openExternal(f.searchUrl);
  }

  protected tokenLeft(f: TradeWatchFind): number {
    return f.tokenExp ? Math.max(0, f.tokenExp - this.now()) : 1;
  }

  protected clock(ms: number): string {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  protected ago(at: number): string {
    const s = Math.max(0, Math.round((this.now() - at) / 1000));
    if (s < 60) return this.i18n.t('watch.agoS', { n: s });
    return this.i18n.t('watch.agoM', { n: Math.floor(s / 60) });
  }
}
