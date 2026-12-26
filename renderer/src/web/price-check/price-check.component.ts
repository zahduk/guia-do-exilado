import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, HostListener, OnDestroy, effect, inject, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { ActionBarComponent } from './action-bar/action-bar.component';
import { PriceEstimateComponent } from './action-bar/price-estimate.component';
import { ResultOptionsComponent } from './action-bar/result-options.component';
import { ItemFiltersComponent } from './filters/item-filters.component';
import { StatListComponent } from './filters/stat-list.component';
import { GameTextService } from './game-text.service';
import { ItemTitleComponent } from './header/item-title.component';
import { PriceTopbarComponent } from './header/price-topbar.component';
import { AugmentEditorComponent } from './item-editor/augment-editor.component';
import { CatalystEditorComponent } from './item-editor/catalyst-editor.component';
import { PriceCheckState } from './price-check.state';
import { ExchangeHeaderComponent } from './trade/exchange-header.component';
import { PriceService } from './trade/price.service';
import { TradeBulkComponent } from './trade/trade-bulk.component';
import { TradeListingComponent } from './trade/trade-listing.component';
import { ResizeGripComponent } from '../ui/resize-grip.component';

// The window only queries when the player presses the hotkey or "Search".
@Component({
  selector: 'app-price-check',
  imports: [
    IconComponent,
    TPipe,
    PriceTopbarComponent,
    ItemTitleComponent,
    ExchangeHeaderComponent,
    ItemFiltersComponent,
    AugmentEditorComponent,
    CatalystEditorComponent,
    StatListComponent,
    ActionBarComponent,
    PriceEstimateComponent,
    ResultOptionsComponent,
    TradeBulkComponent,
    TradeListingComponent,
    ResizeGripComponent,
  ],
  providers: [PriceCheckState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './price-check.component.html',
  styleUrl: './price-check.component.scss',
})
export class PriceCheckComponent implements AfterViewInit, OnDestroy {
  private host = inject(ElementRef<HTMLElement>);
  protected state = inject(PriceCheckState);
  protected svc = inject(PriceService);
  private unsub: (() => void) | null = null;
  private ro: ResizeObserver | null = null;
  // Restarts the entry animation on each check.
  protected readonly entering = signal(false);
  // Check waiting to be shown: it shows as soon as the item is read (filters on screen, offers still loading).
  private readonly waiting = signal(0);
  private readonly unsubMax = bridge.price.onMaxHeight((px) => this.setMaxHeight(px));

  constructor() {
    document.body.classList.add('hud-mode');
    this.unsub = bridge.price.onShow((p) => {
      this.entering.set(false);
      if (p.maxHeight) this.setMaxHeight(p.maxHeight);
      this.waiting.set(p.token);
      void this.state.start(p.text);
    });
    effect(() => {
      const token = this.waiting();
      if (!token || (!this.state.plan() && !this.state.problem())) return;
      this.waiting.set(0);
      this.reveal(token);
    });
    // Warm-up so the first check does not wait for the network; a failure here is reported again by the check itself.
    void this.svc.prepare().catch(() => null);
    inject(GameTextService).prepare();
    // The first number written loads the browser's number tables; done here, it does not hold the first card.
    (0).toLocaleString(inject(I18n).locale());
  }

  ngAfterViewInit(): void {
    this.ro = new ResizeObserver(() => this.sendSize());
    this.ro.observe(this.host.nativeElement as HTMLElement);
  }

  private setMaxHeight(px: number): void {
    (this.host.nativeElement as HTMLElement).style.setProperty('--card-max-h', `${px}px`);
  }

  private sendSize(): void {
    const el = (this.host.nativeElement as HTMLElement).querySelector('.card') as HTMLElement | null;
    if (el) bridge.price.size(Math.ceil(el.getBoundingClientRect().height) + 8);
  }

  // Timers, not animation frames: the window is still hidden and hidden pages skip frames. The second one runs after the
  // change detection that draws the item and the loading rows, so the size sent is about the final one.
  private readonly revealTimers = new Set<ReturnType<typeof setTimeout>>();

  private later(fn: () => void): void {
    const id = setTimeout(() => {
      this.revealTimers.delete(id);
      fn();
    });
    this.revealTimers.add(id);
  }

  private reveal(token: number): void {
    this.later(() =>
      this.later(() => {
        this.sendSize();
        this.entering.set(true);
        bridge.price.ready(token);
      }),
    );
  }

  ngOnDestroy(): void {
    this.revealTimers.forEach((id) => clearTimeout(id));
    this.revealTimers.clear();
    this.unsub?.();
    this.unsubMax();
    this.ro?.disconnect();
  }

  @HostListener('document:keydown.escape')
  protected close(): void {
    bridge.price.close();
  }
}
