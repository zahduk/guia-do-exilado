import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { StashSetupCard } from '../../../../ipc/types';
import { I18n, TPipe } from '../i18n/i18n';
import { PatrimonyService } from './patrimony.service';
import { type SetupLabel, type SetupMark, hasMissing, setupRows, setupText } from './stash-setup-view';

// Words beside each stash; the other marks are only a sign.
const MARK_TEXT: Partial<Record<SetupMark, string>> = { now: 'setup.now', found: 'setup.found', skipped: 'setup.skip', missing: 'setup.notFound', unchecked: 'setup.unchecked' };

// The setup under way, in place of the tabs of the Stash Tracker. Browser test: #/patrimonio?demo=1&setup=step (travel, check, result, all).
@Component({
  selector: 'app-stash-setup-list',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './stash-setup-list.component.html',
  styleUrl: './stash-setup-list.component.scss',
})
export class StashSetupListComponent {
  private i18n = inject(I18n);
  private svc = inject(PatrimonyService);

  readonly card = input.required<StashSetupCard>();
  readonly league = input('');

  protected readonly MARK_TEXT = MARK_TEXT;
  protected readonly setupProblem = this.svc.setupProblem;
  protected readonly rows = computed(() => setupRows(this.card()));
  protected readonly missing = computed(() => hasMissing(this.card()));
  protected readonly title = computed(() => {
    const { title } = setupText(this.card());
    return 'raw' in title ? title.raw : this.say(title);
  });
  protected readonly sub = computed(() => this.say(setupText(this.card()).sub));

  protected toGame(): void {
    void this.svc.setUp();
  }

  protected fix(): void {
    this.svc.actSetup('fix');
    void this.svc.setUp();
  }

  protected act(action: 'close' | 'done' | 'check'): void {
    this.svc.actSetup(action);
  }

  private say(label: SetupLabel | null): string {
    return label ? this.i18n.t(label.key, label.params) : '';
  }
}
