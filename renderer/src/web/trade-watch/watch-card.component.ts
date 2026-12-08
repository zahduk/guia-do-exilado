import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  computed,
  inject,
  signal,
} from '@angular/core';
import { bridge, type TradeWatchCard, type TradeWatchFind, type TradeWatchInfo } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { ItemTipComponent } from '../price-check/trade/item-tip.component';
import { toTip, type TipItem, type TradeItem } from '../price-check/trade/price-tip';
import { IconComponent } from '../ui/icon.component';
import { OverlayTopbarComponent } from '../ui/overlay-topbar.component';
import { queryTitle } from './watch-query';

// A second click on remove within this time confirms it.
const CONFIRM_MS = 3000;

// Two rising notes, unlike the alarm's three.
function chime(volume: number): void {
  try {
    const ctx = new AudioContext();
    const vol = Math.min(1, Math.max(0, volume));
    const start = ctx.currentTime + 0.02;
    [880, 1318.5].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      const t0 = start + i * 0.12;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.3 * vol, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
      o.connect(g).connect(ctx.destination);
      o.start(t0);
      o.stop(t0 + 0.42);
    });
    setTimeout(() => void ctx.close(), 1000);
  } catch {
    /* no audio device */
  }
}

// Card over the game for new trade watch listings; it never takes the keyboard, the buttons work with a click.
@Component({
  selector: 'app-watch-card',
  imports: [TPipe, IconComponent, OverlayTopbarComponent, ItemTipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './watch-card.component.html',
  styleUrl: './watch-card.component.scss',
})
export class WatchCardComponent implements AfterViewInit, OnDestroy {
  private i18n = inject(I18n);
  private host = inject(ElementRef);

  protected readonly card = signal<TradeWatchCard>({
    rows: [],
    more: 0,
    ding: false,
    sound: false,
    volume: 0,
    panel: false,
  });
  // The player's watches, listed when the card is opened by its key: edit, renew or remove without leaving the game.
  protected readonly watches = signal<TradeWatchInfo[]>([]);
  protected readonly confirmId = signal('');
  protected readonly busyId = signal('');
  protected readonly watchNote = signal<{ id: string; text: string } | null>(null);
  protected readonly openPreview = signal('');
  private confirmTimer: ReturnType<typeof setTimeout> | null = null;
  private offState = bridge.tradeWatch.onState((s) => this.watches.set(s.watches));
  protected readonly now = signal(Date.now());
  protected readonly tips = computed(
    () => new Map(this.card().rows.map((f): [string, TipItem | null] => [f.key, toTip(f.item as TradeItem | null)])),
  );
  // Listings whose item tooltip is open; a new batch opens its newest one.
  protected readonly open = signal<ReadonlySet<string>>(new Set());
  protected readonly acting = signal('');
  protected readonly notice = signal<{ key: string; text: string; bad: boolean } | null>(null);
  private off = bridge.tradeWatch.onCard((c) => {
    if (c.panel && !this.card().panel) void this.loadWatches();
    this.card.set(c);
    if (c.ding && c.rows.length) this.open.set(new Set([c.rows[0].key]));
    if (c.ding && c.sound) chime(c.volume);
  });
  private timer = setInterval(() => this.now.set(Date.now()), 1000);
  private ro: ResizeObserver | null = null;

  ngAfterViewInit(): void {
    const el = this.host.nativeElement as HTMLElement;
    this.ro = new ResizeObserver(() => {
      const box = el.querySelector('.wc') as HTMLElement | null;
      if (box) bridge.tradeWatch.cardSize(Math.ceil(box.getBoundingClientRect().height) + 8);
    });
    this.ro.observe(el);
  }

  ngOnDestroy(): void {
    this.off();
    this.offState();
    if (this.confirmTimer) clearTimeout(this.confirmTimer);
    clearInterval(this.timer);
    this.ro?.disconnect();
  }

  private async loadWatches(): Promise<void> {
    const r = await bridge.tradeWatch.state();
    if (r.ok) this.watches.set(r.data.watches);
  }

  protected watchTitle(w: TradeWatchInfo): string {
    const fromItem = w.preview?.title.join(' ') || (w.query ? queryTitle(w.query).join(' ') : '');
    return w.name || fromItem || w.league;
  }

  protected limitText(w: TradeWatchInfo): string {
    return w.limit ? `≤ ${w.limit.max} ${this.i18n.t('price.currency.' + w.limit.currency)}` : '';
  }

  // Price check watches open there (filters and price); a pasted link is edited in the app's tab.
  protected async edit(w: TradeWatchInfo): Promise<void> {
    const r = w.editable ? await bridge.tradeWatch.edit(w.id) : await bridge.tradeWatch.openTab();
    this.watchNote.set(r.ok ? null : { id: w.id, text: r.error });
  }

  protected async renew(w: TradeWatchInfo): Promise<void> {
    this.busyId.set(w.id);
    const r = await bridge.tradeWatch.renew(w.id);
    this.busyId.set('');
    this.watchNote.set(r.ok ? null : { id: w.id, text: r.error });
  }

  protected async remove(w: TradeWatchInfo): Promise<void> {
    if (this.confirmTimer) clearTimeout(this.confirmTimer);
    if (this.confirmId() !== w.id) {
      this.confirmId.set(w.id);
      this.confirmTimer = setTimeout(() => this.confirmId.set(''), CONFIRM_MS);
      return;
    }
    this.confirmId.set('');
    this.busyId.set(w.id);
    const r = await bridge.tradeWatch.remove(w.id);
    this.busyId.set('');
    if (r.ok) this.watches.set(r.data.watches);
    else this.watchNote.set({ id: w.id, text: r.error });
  }

  protected togglePreview(id: string): void {
    this.openPreview.set(this.openPreview() === id ? '' : id);
  }

  protected toggle(key: string): void {
    const next = new Set(this.open());
    if (!next.delete(key)) next.add(key);
    this.open.set(next);
  }

  protected close(): void {
    bridge.tradeWatch.cardClose();
  }

  protected dragStart(): void {
    bridge.tradeWatch.cardDragStart();
  }

  protected dragEnd(): void {
    bridge.tradeWatch.cardDragEnd();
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

  protected chatWhisper(f: TradeWatchFind): void {
    bridge.price.whisper(f.whisper);
    this.notice.set({ key: f.key, text: this.i18n.t('watch.sent.chat'), bad: false });
  }

  protected tokenLeft(f: TradeWatchFind): number {
    return f.tokenExp ? Math.max(0, f.tokenExp - this.now()) : 1;
  }

  protected clock(ms: number): string {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
}
