import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { FollowStage } from '../../../../../ipc/models';
import { I18n, TPipe } from '../../i18n/i18n';
import { IconComponent } from '../../ui/icon.component';
import { FollowGemData } from './card/follow-gem-data';
import { diffStages, lastLevel } from './follow-stage';

const MAX_LEVEL = 100;

interface StageView {
  id: string;
  title: string;
  start: number | null;
  user: number | null;
  range: string;
  summary: string;
  icon: string;
  here: boolean;
  done: boolean;
  skipped: boolean;
}

// Stages as rows of the left panel: the gem that arrives there, the levels, and what to do with it.
@Component({
  selector: 'app-follow-stages',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol [attr.aria-label]="'follow.stages' | t">
      @for (s of views(); track s.id; let i = $index) {
        <li class="es" [class.skipped]="s.skipped" [class.sel]="i === selected()">
          @if (s.icon) {
            <img [src]="s.icon" alt="" loading="lazy" />
          } @else {
            <app-icon class="noimg" name="route" [size]="18" />
          }
          <div class="bd">
            <button type="button" class="pick" [attr.aria-pressed]="i === selected()" [title]="s.title ? s.title + ' · ' + s.summary : s.summary" (click)="pick.emit(i)">
              <span class="t">{{ s.title || ('follow.stage.n' | t: { n: i + 1 }) }}</span>
              @if (s.here) {
                <span class="you">{{ 'follow.stage.you' | t }}</span>
              }
            </button>
            @if (s.skipped) {
              <small>{{ 'follow.stage.skippedNote' | t }}</small>
            } @else if (s.start == null || (s.user != null && i === selected())) {
              <label class="ask" [class.need]="s.start == null">
                <span>{{ 'follow.stage.from' | t }}</span>
                <input
                  type="number"
                  inputmode="numeric"
                  min="1"
                  [max]="maxLevel"
                  [value]="s.user ?? ''"
                  [placeholder]="'follow.stage.levelPh' | t"
                  (change)="commit(s.id, s.user, $any($event.target))"
                />
              </label>
            } @else {
              <small>{{ s.range }}</small>
            }
          </div>
          @if (s.done) {
            <app-icon class="check" name="check" [size]="15" />
          }
          <button
            type="button"
            class="skip"
            [disabled]="!s.skipped && lastKept()"
            [attr.aria-pressed]="s.skipped"
            [title]="(s.skipped ? 'follow.stage.unskipTip' : 'follow.stage.skipTip') | t"
            (click)="setSkip.emit({ id: s.id, skipped: !s.skipped })"
          >
            {{ (s.skipped ? 'follow.stage.unskip' : 'follow.stage.skip') | t }}
          </button>
        </li>
      }
    </ol>
  `,
  styleUrl: './follow-stages.component.scss',
})
export class FollowStagesComponent {
  private readonly i18n = inject(I18n);
  private readonly gems = inject(FollowGemData);
  readonly stages = input.required<readonly FollowStage[]>();
  readonly starts = input.required<readonly (number | null)[]>();
  // The stage each one is compared with (-1 = none).
  readonly bases = input.required<readonly number[]>();
  readonly current = input(-1);
  // False while the character has not got to any stage.
  readonly reached = input(true);
  readonly selected = input(0);
  readonly level = input<number | null>(null);
  readonly pick = output<number>();
  readonly setLevel = output<{ id: string; level: number | null }>();
  readonly setSkip = output<{ id: string; skipped: boolean }>();
  protected readonly maxLevel = MAX_LEVEL;
  // The only stage left cannot be skipped.
  protected readonly lastKept = computed(() => this.stages().filter((s) => !s.skipped).length <= 1);

  protected readonly views = computed<StageView[]>(() => {
    const list = this.stages();
    const starts = this.starts();
    const bases = this.bases();
    const lv = this.level();
    // Act stages wait for the act: one that starts after the current stage was not entered, whatever the level.
    const furthest = Math.min(lv ?? 0, starts[this.current()] ?? Infinity);
    return list.map((s, i) => {
      const start = starts[i] ?? null;
      const prev = list[bases[i]] ?? null;
      return {
        id: s.id,
        title: s.title.trim(),
        start,
        user: s.userLevel,
        range: this.range(start, this.nextStart(list, starts, i)),
        summary: this.summary(prev, s),
        icon: this.icon(prev, s),
        here: this.reached() && lv != null && i === this.current(),
        done: this.reached() && !s.skipped && start != null && start <= furthest && i !== this.current(),
        skipped: !!s.skipped,
      };
    });
  });

  constructor() {
    this.gems.load();
  }

  // The field shows what is kept: a new level only once it is saved.
  protected commit(id: string, old: number | null, el: HTMLInputElement): void {
    const raw = el.value.trim();
    const n = Math.floor(Number(raw));
    // Text the number field refuses ("e", "-") reads as empty: it must not clear the level.
    const level = el.validity.badInput ? old : !raw ? null : n >= 1 ? Math.min(MAX_LEVEL, n) : old;
    el.value = old == null ? '' : String(old);
    if (level !== old) this.setLevel.emit({ id, level });
  }

  // The lowest start above this one, wherever it is in the list (where this stage ends).
  private nextStart(list: readonly FollowStage[], starts: readonly (number | null)[], i: number): number | null {
    const own = starts[i];
    if (own == null) return null;
    const later = starts.filter((s, j): s is number => s != null && s > own && !list[j].skipped);
    return later.length ? Math.min(...later) : null;
  }

  private range(start: number | null, next: number | null): string {
    if (start == null) return '';
    const last = lastLevel(start, next);
    return last != null ? this.i18n.t('follow.stage.range', { a: start, b: last }) : this.i18n.t('follow.stage.level', { n: start });
  }

  // The skill that arrives in the stage, else its first one.
  private icon(prev: FollowStage | null, cur: FollowStage): string {
    const skills = cur.groups.flatMap((g) => g.gems).filter((g) => !g.support);
    const added = prev ? diffStages(prev, cur).addedGems : [];
    const gem = skills.find((g) => added.includes(g.name)) ?? skills[0];
    return gem ? gem.icon || this.gems.icon(gem.name) : '';
  }

  // "2 skills · 3 supports" for the first stage, then what changed from the stage before.
  private summary(prev: FollowStage | null, cur: FollowStage): string {
    const gems = cur.groups.flatMap((g) => g.gems);
    const t = (key: string, n: number) => this.i18n.t(n === 1 ? key + '.one' : key, { n });
    if (!prev) {
      const skills = gems.filter((g) => !g.support).length;
      return [t('follow.sum.skills', skills), t('follow.sum.supports', gems.length - skills)].join(' · ');
    }
    const d = diffStages(prev, cur);
    const added = gems.filter((g) => d.addedGems.includes(g.name));
    const skills = added.filter((g) => !g.support).length;
    const parts: string[] = [];
    if (skills) parts.push(t('follow.sum.newSkills', skills));
    if (added.length - skills) parts.push(t('follow.sum.newSupports', added.length - skills));
    if (d.removedGems.length) parts.push(t('follow.sum.out', d.removedGems.length));
    return parts.join(' · ') || this.i18n.t('follow.sum.same');
  }
}
