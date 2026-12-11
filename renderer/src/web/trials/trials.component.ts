import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { PageHeadComponent } from '../ui/page-head.component';
import { AFFLICTIONS, BOONS, CHAOS_MODS, ROUTE, SEKHEMA_BOSSES, TRIALS_DATA_DATE, type TrialEntry } from './trials-data';
import { effectiveHonour, hitsSurvivable, honourLoss, matchesQuery } from './trials-logic';

@Component({
  selector: 'app-trials',
  imports: [TPipe, FormsModule, IconComponent, PageHeadComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trials.component.html',
  styleUrl: './trials.component.scss',
})
export class TrialsComponent {
  private readonly i18n = inject(I18n);

  protected readonly dataDate = TRIALS_DATA_DATE;
  protected readonly route = ROUTE;
  protected readonly bosses = SEKHEMA_BOSSES;

  protected readonly query = signal('');
  protected readonly honour = signal<number | null>(2000);
  protected readonly honourRes = signal<number | null>(75);
  protected readonly hit = signal<number | null>(1000);
  protected readonly eleRes = signal<number | null>(75);

  private filter(list: TrialEntry[]): TrialEntry[] {
    return list.filter((e) => matchesQuery(e.name, this.i18n.t(e.reasonKey), this.query()));
  }

  protected readonly afflictions = computed(() => this.filter(AFFLICTIONS));
  protected readonly boons = computed(() => this.filter(BOONS));
  protected readonly chaosMods = computed(() => this.filter(CHAOS_MODS));

  protected readonly loss = computed(() => honourLoss(this.hit() ?? 0, this.eleRes() ?? 0, this.honourRes() ?? 0));
  protected readonly effective = computed(() => effectiveHonour(this.honour() ?? 0, this.honourRes() ?? 0));
  protected readonly hits = computed(() => hitsSurvivable(this.honour() ?? 0, this.hit() ?? 0, this.eleRes() ?? 0, this.honourRes() ?? 0));

  protected fmt(v: number | null): string {
    if (v === null || !Number.isFinite(v)) return '—';
    return v.toLocaleString(this.i18n.locale(), { maximumFractionDigits: 1 });
  }
}
