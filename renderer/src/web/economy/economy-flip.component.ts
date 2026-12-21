import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { EcoLoop, EcoPair } from './economy-history';
import { EconomyHistoryState } from './economy-history.state';
import { EconomyState } from './economy.state';

const MIN_VOLUMES = [0, 10, 50, 200] as const;
const TREND_ROWS = 30;

// "Flip": where there was a margin in the last hour, loops back to the same currency and the trend note.
@Component({
  selector: 'app-economy-flip',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './economy-flip.component.html',
  styleUrl: './eco2.scss',
})
export class EconomyFlipComponent {
  protected readonly h = inject(EconomyHistoryState);
  protected readonly eco = inject(EconomyState);
  private i18n = inject(I18n);

  protected readonly volumes = MIN_VOLUMES;
  protected readonly minVol = signal<number>(50);
  protected readonly bars = [1, 2, 3, 4];

  protected readonly pairs = computed(() => (this.h.summary()?.pairs ?? []).filter((p) => p.vh >= this.minVol()).slice(0, 40));
  protected readonly loops = computed(() => (this.h.summary()?.loops ?? []).slice(0, 10));
  protected readonly trend = computed(() =>
    [...(this.h.summary()?.items ?? [])]
      .filter((i) => i.vh >= this.minVol() && i.conf >= 2)
      .sort((a, b) => b.score - a.score)
      .slice(0, TREND_ROWS),
  );

  protected curIcon(p: EcoPair): string {
    return this.h.itemIcon(p.cur);
  }

  protected amount(n: number): string {
    return this.eco.fmt(n);
  }

  protected loopIcon(l: EcoLoop, i: number): string {
    return this.h.itemIcon(l.steps[i]);
  }

  protected confTitle(p: EcoPair): string {
    return this.i18n.t('eco2.flip.hits', { n: p.hits, of: Math.max(p.seen, p.hits) });
  }

  protected verdict(v: string): string {
    return this.i18n.t('eco2.verdict.' + v);
  }
}
