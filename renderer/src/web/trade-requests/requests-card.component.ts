import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, inject, linkedSignal, signal } from '@angular/core';
import { bridge, type TradeRequest, type TradeRequestAction, type TradeRequestsCard } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { IconsService } from '../background/icons.service';
import { I18n, TPipe } from '../i18n/i18n';
import { OverlayTopbarComponent } from '../ui/overlay-topbar.component';
import { playDing } from '../live-search/live-view';
import { GameTextService } from '../price-check/game-text.service';
import { ItemBoxComponent } from '../price-check/trade/item-box.component';
import type { TipItem } from '../price-check/trade/price-tip';
import { ageLabel, currencyIcon } from './requests-view';
import { requestTip, type RequestItemState } from './requests-tip';
import { DEMO_TIP_EVENT } from './requests-demo';

const NOTE_MS = 2500;
const DING_VOLUME = 0.6;
// Moving across the rows must not open (or read) every item on the way.
const HOVER_MS = 300;
const ACTIONS: readonly { id: TradeRequestAction; primary?: true; d: string }[] = [
  { id: 'invite', primary: true, d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8zM19 8v6M22 11h-6' },
  { id: 'wait', d: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM12 7v5l3 2' },
  { id: 'trade', d: 'M7 7h13l-3-3M17 17H4l3 3' },
  { id: 'thanks', d: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z' },
  { id: 'kick', d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8zM17 9l5 5M22 9l-5 5' },
  { id: 'sold', d: 'M20 6 9 17l-5-5' },
];

// The card over the game, one line per request. It never takes focus; each button sends one chat line.
// Browser test: #/trade-requests-card?demo=1.
@Component({
  selector: 'app-requests-card',
  imports: [TPipe, OverlayTopbarComponent, ItemBoxComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './requests-card.component.html',
  styleUrls: ['../tools/widgets.scss', './requests-card.component.scss'],
})
export class RequestsCardComponent implements AfterViewInit, OnDestroy {
  private host = inject(ElementRef<HTMLElement>);
  private cfg = inject(ConfigService);
  private icons = inject(IconsService);
  private i18n = inject(I18n);
  private game = inject(GameTextService);

  protected readonly actions = ACTIONS;
  protected readonly pinned = linkedSignal(() => this.cfg.config().tradeRequests?.pinned === true);
  protected readonly card = signal<TradeRequestsCard | null>(null);
  protected readonly requests = computed(() => this.card()?.requests ?? []);
  protected readonly now = signal(Date.now());
  protected readonly busy = signal('');
  protected readonly note = signal<{ id: string; text: string } | null>(null);
  // Browser preview only: the item box drawn inside the page.
  protected readonly demoTip = signal<{ tip: TipItem; top: number } | null>(null);

  private readonly off: (() => void)[] = [];
  private readonly timer = setInterval(() => this.now.set(Date.now()), 15_000);
  private noteTimer: ReturnType<typeof setTimeout> | null = null;
  private hoverTimer: ReturnType<typeof setTimeout> | null = null;
  private ro: ResizeObserver | null = null;
  private hovered: { id: string; top: number } | null = null;
  // One read per request: kept until the request leaves the card.
  private readonly items = new Map<string, RequestItemState>();

  constructor() {
    document.body.classList.add('hud-mode');
    void this.icons.load();
    this.off.push(
      bridge.treq.onCard((c) => {
        this.now.set(Date.now());
        const ids = new Set(c.requests.map((r) => r.id));
        for (const id of [...this.items.keys()]) if (!ids.has(id)) this.items.delete(id);
        // A row that leaves under the cursor gets no mouseleave: close its box here.
        if (this.hovered && !ids.has(this.hovered.id)) this.leave();
        this.card.set(c);
        if (c.ding && c.sound) playDing(DING_VOLUME);
      }),
    );
    const onDemoTip = (e: Event) => {
      const d = (e as CustomEvent<{ item: TipItem | null; rowTop: number }>).detail;
      this.demoTip.set(d.item ? { tip: d.item, top: d.rowTop } : null);
    };
    window.addEventListener(DEMO_TIP_EVENT, onDemoTip);
    this.off.push(() => window.removeEventListener(DEMO_TIP_EVENT, onDemoTip));
  }

  ngAfterViewInit(): void {
    this.ro = new ResizeObserver(() => {
      const el = (this.host.nativeElement as HTMLElement).querySelector('.treq-card');
      const r = (el ?? this.host.nativeElement).getBoundingClientRect();
      bridge.treq.size(Math.ceil(r.width) + 8, Math.ceil(r.height) + 8);
    });
    this.ro.observe(this.host.nativeElement);
  }

  ngOnDestroy(): void {
    bridge.treq.tip(null, 0);
    this.off.forEach((f) => f());
    clearInterval(this.timer);
    if (this.noteTimer) clearTimeout(this.noteTimer);
    if (this.hoverTimer) clearTimeout(this.hoverTimer);
    this.ro?.disconnect();
  }

  protected icon(r: TradeRequest): string {
    return r.price ? currencyIcon(r.price.currency, (n) => this.icons.get(n)) : '';
  }

  protected age(r: TradeRequest): string {
    const a = ageLabel(r.at, this.now());
    return this.i18n.t(a.key, { n: a.n });
  }

  protected enter(r: TradeRequest, ev: MouseEvent): void {
    if (this.hoverTimer) clearTimeout(this.hoverTimer);
    const top = (ev.currentTarget as HTMLElement).getBoundingClientRect().top;
    this.hovered = { id: r.id, top };
    this.hoverTimer = setTimeout(() => {
      this.hoverTimer = null;
      if (this.hovered?.id === r.id) this.openItem(r);
    }, HOVER_MS);
  }

  protected leave(): void {
    if (this.hoverTimer) clearTimeout(this.hoverTimer);
    this.hoverTimer = null;
    this.hovered = null;
    bridge.treq.tip(null, 0);
  }

  // The first stop on a request reads its listing; later ones reuse it. A missing account is asked again next time.
  private openItem(r: TradeRequest): void {
    const known = this.items.get(r.id);
    if (r.kind === 'item' && (!known || (known.kind === 'error' && known.error === 'account'))) {
      this.items.set(r.id, { kind: 'loading' });
      void bridge.treq
        .item(r.id)
        .catch((): { ok: boolean; item?: unknown; error?: string } => ({ ok: false, error: 'failed' }))
        .then((res) => {
          if (!this.items.has(r.id)) return;
          this.items.set(r.id, res.ok && res.item ? { kind: 'item', item: res.item } : { kind: 'error', error: res.error ?? 'failed' });
          if (this.hovered?.id === r.id) this.sendTip(r);
        });
    }
    this.sendTip(r);
  }

  private sendTip(r: TradeRequest): void {
    if (!this.hovered) return;
    const state = this.items.get(r.id) ?? { kind: 'error', error: '' };
    const where = r.left !== null && r.top !== null ? this.i18n.t('treq.where', { tab: r.tab, left: r.left, top: r.top }) : '';
    bridge.treq.tip(requestTip(r, state, { where, status: this.statusText(r, state) }, this.game), this.hovered.top);
  }

  private statusText(r: TradeRequest, state: RequestItemState): string {
    if (!r.checked) return this.i18n.t('treq.unchecked');
    if (r.kind !== 'item') return r.priceText ? `${this.i18n.t('treq.offer')} ${r.priceText}` : '';
    if (state.kind === 'loading') return this.i18n.t('treq.tip.loading');
    if (state.kind === 'error') return this.i18n.t(state.error === 'account' ? 'treq.tip.account' : 'treq.tip.missing');
    return '';
  }

  protected async act(r: TradeRequest, action: TradeRequestAction): Promise<void> {
    if (this.busy()) return;
    this.busy.set(r.id);
    try {
      const res = await bridge.treq.act(r.id, action);
      if (!res.ok && res.error !== 'busy') this.flash(r.id, this.i18n.t(res.error === 'no-game' ? 'treq.err.noGame' : 'treq.err.failed'));
    } finally {
      this.busy.set('');
    }
  }

  private flash(id: string, text: string): void {
    this.note.set({ id, text });
    if (this.noteTimer) clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => this.note.set(null), NOTE_MS);
  }

  protected setPinned(on: boolean): void {
    this.pinned.set(on);
    bridge.treq.pin(on);
  }

  protected close(): void {
    this.leave();
    bridge.treq.close();
  }

  protected dragStart(): void {
    this.leave();
    bridge.treq.dragStart();
  }

  protected dragEnd(): void {
    bridge.treq.dragEnd();
  }
}
