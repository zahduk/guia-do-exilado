import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, inject, signal } from '@angular/core';
import type { StashSetupAction, StashSetupCard } from '../../../../ipc/types';
import { bridge } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { OverlayHeroComponent } from '../ui/overlay-hero.component';
import { problemText, setupPic } from './stash-setup-view';

// Card over the game that sets up the stashes, one at a time. It never takes focus. Browser test: #/stash-setup-card?demo=1.
@Component({
  selector: 'app-stash-setup-card',
  imports: [TPipe, IconComponent, OverlayHeroComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './stash-setup-card.component.html',
  styleUrl: './stash-setup-card.component.scss',
})
export class StashSetupCardComponent implements AfterViewInit, OnDestroy {
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private i18n = inject(I18n);

  protected readonly card = signal<StashSetupCard | null>(null);
  protected readonly rows = computed(() => (this.card()?.stashes ?? []).map((s, i) => ({ ...s, pic: setupPic(i) })));
  protected readonly cur = computed(() => this.rows()[this.card()?.index ?? 0] ?? null);
  protected readonly missing = computed(() => this.rows().some((s) => !s.status));
  protected readonly problem = computed(() => {
    const p = problemText(this.card()?.problem ?? null);
    return p ? this.i18n.t(p.key, p.params) : '';
  });

  private readonly off = bridge.stashSetup.onCard((c) => this.card.set(c));
  private ro: ResizeObserver | null = null;

  constructor() {
    document.body.classList.add('hud-mode');
  }

  ngAfterViewInit(): void {
    this.ro = new ResizeObserver(() => {
      const r = (this.host.nativeElement.querySelector('.setup-card') ?? this.host.nativeElement).getBoundingClientRect();
      bridge.stashSetup.size(Math.ceil(r.width) + 8, Math.ceil(r.height) + 8);
    });
    this.ro.observe(this.host.nativeElement);
  }

  ngOnDestroy(): void {
    this.off();
    this.ro?.disconnect();
  }

  protected act(action: StashSetupAction): void {
    bridge.stashSetup.act(action);
  }

  protected dragStart(): void {
    bridge.stashSetup.dragStart();
  }

  protected dragEnd(): void {
    bridge.stashSetup.dragEnd();
  }
}
