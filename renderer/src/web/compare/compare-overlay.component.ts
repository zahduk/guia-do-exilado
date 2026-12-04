import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, inject, signal } from '@angular/core';
import {
  bridge,
  type CompareOverlayState,
  type ComparePresentation,
  type CompareSlotEntry,
} from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';

const VERDICT_TONE: Record<string, 'good' | 'mid' | 'bad'> = {
  STRONG_UPGRADE: 'good',
  CLEAR_UPGRADE: 'good',
  MAJOR_UPGRADE: 'good',
  MEANINGFUL_UPGRADE: 'good',
  MINOR_UPGRADE: 'good',
  OFFENSE_UPGRADE: 'good',
  DEFENSE_UPGRADE: 'good',
  BUILD_FIX: 'good',
  POTENTIAL_UPGRADE: 'mid',
  TRADEOFF: 'mid',
  SIDEGRADE: 'mid',
  NO_CHANGE: 'mid',
  UNCERTAIN: 'mid',
  UNRESOLVED: 'mid',
  NOT_EVALUATED: 'mid',
  MINOR_DOWNGRADE: 'bad',
  MEANINGFUL_DOWNGRADE: 'bad',
  DOWNGRADE: 'bad',
  STRONG_DOWNGRADE: 'bad',
  POTENTIAL_DOWNGRADE: 'bad',
  UNSAFE: 'bad',
  BLOCKED: 'bad',
  NOT_VIABLE: 'bad',
};

@Component({
  selector: 'app-compare-overlay',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './compare-overlay.component.html',
  styleUrl: './compare-overlay.component.scss',
})
export class CompareOverlayComponent implements AfterViewInit, OnDestroy {
  private host = inject(ElementRef<HTMLElement>);
  private i18n = inject(I18n);
  private unsub: (() => void) | null = null;
  private ro: ResizeObserver | null = null;
  private lastSeq = -1;

  protected readonly state = signal<CompareOverlayState | null>(null);
  protected readonly selectedSlot = signal('');
  protected readonly expanded = signal(false);

  protected readonly slots = computed<CompareSlotEntry[]>(() => this.state()?.data?.slots ?? []);

  protected readonly activeSlot = computed<CompareSlotEntry | null>(() => {
    const list = this.slots();
    if (!list.length) return null;
    const chosen = this.selectedSlot();
    return list.find((s) => s.pob_slot === chosen) ?? list.find((s) => s.is_recommended) ?? list[0] ?? null;
  });

  protected readonly pres = computed<ComparePresentation | null>(() => {
    const slotPres = this.activeSlot()?.presentation;
    if (slotPres) return slotPres;
    return this.state()?.data?.presentation ?? null;
  });

  protected readonly rarityClass = computed(() => {
    const r = String(this.pres()?.rarity || '').toLowerCase();
    if (r === 'unique') return 'r-unique';
    if (r === 'rare') return 'r-rare';
    if (r === 'magic') return 'r-magic';
    return 'r-normal';
  });

  protected readonly verdictTone = computed<'good' | 'mid' | 'bad'>(() => {
    const v = String(this.pres()?.verdict || '').toUpperCase();
    return VERDICT_TONE[v] ?? 'mid';
  });

  protected readonly verdictTitle = computed(() => {
    const p = this.pres();
    if (!p) return '';
    const v = String(p.verdict || '').toUpperCase();
    const key = 'compare.verdict.' + v;
    const tr = this.i18n.t(key);
    return tr !== key ? tr : p.verdict_label || v.replace(/_/g, ' ');
  });

  protected readonly replacingText = computed(() => {
    const p = this.pres();
    if (!p) return '';
    const against = p.compared_against;
    if (against?.name) return against.name;
    return p.baseline_line || this.i18n.t('compare.emptySlot');
  });

  protected readonly isPortugueseError = computed(() => this.state()?.code === 'UNSUPPORTED_GAME_LANGUAGE');

  constructor() {
    document.body.classList.add('hud-mode');
    this.unsub = bridge.compare.onState((next) => {
      const isNewEval = next.seq !== undefined && next.seq !== this.lastSeq;
      if (isNewEval) {
        this.lastSeq = next.seq ?? -1;
        this.expanded.set(false);
        this.selectedSlot.set(next.data?.recommended_slot || next.data?.slots?.[0]?.pob_slot || '');
      } else if (next.status === 'ready' && !this.selectedSlot()) {
        this.selectedSlot.set(next.data?.recommended_slot || next.data?.slots?.[0]?.pob_slot || '');
      }
      this.state.set(next);
    });
  }

  ngAfterViewInit(): void {
    const panel = this.host.nativeElement as HTMLElement;
    this.ro = new ResizeObserver(() => {
      const el = panel.querySelector('.card') as HTMLElement | null;
      if (el) bridge.compare.size(Math.ceil(el.getBoundingClientRect().height) + 8);
    });
    this.ro.observe(panel);
  }

  ngOnDestroy(): void {
    this.unsub?.();
    this.ro?.disconnect();
  }

  protected selectSlot(pobSlot: string): void {
    this.selectedSlot.set(pobSlot);
  }

  protected togglePin(): void {
    bridge.compare.pin(!this.state()?.pinned);
  }

  protected close(): void {
    bridge.compare.close();
  }

  protected rowTone(direction?: string, capState?: string | null): 'pos' | 'neg' | 'neu' {
    if (capState === 'CAP_LOST' || capState === 'BELOW_CAP_WORSENED' || capState === 'FURTHER_BELOW_CAP') return 'neg';
    if (direction === 'positive') return 'pos';
    if (direction === 'negative') return 'neg';
    return 'neu';
  }
}
