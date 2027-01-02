import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, output, signal } from '@angular/core';
import { DataService } from '../../background/data.service';
import { I18n, TPipe } from '../../i18n/i18n';
import { classArt } from '../../ui/class-art';
import { IconComponent } from '../../ui/icon.component';
import { FollowDollComponent } from './follow-doll.component';
import { FollowGemsComponent } from './follow-gems.component';
import { FollowHowDialogComponent } from './follow-how-dialog.component';
import { FollowHowtoComponent } from './follow-howto.component';
import { FollowImportComponent } from './follow-import.component';
import { FollowImportStore } from './follow-import.store';
import { isLiveLink } from './follow-link';
import { FollowNotesComponent } from './follow-notes.component';
import { sharesTree } from './follow-stage';
import { FollowStagesComponent } from './follow-stages.component';
import { FollowSwapDialogComponent } from './follow-swap-dialog.component';
import { FollowTreeComponent } from './follow-tree.component';
import { SavedBuildsComponent } from './saved-builds.component';
import { FollowService } from './follow.service';

type Popup = 'how' | 'change' | null;

@Component({
  selector: 'app-follow-page',
  imports: [TPipe, IconComponent, FollowStagesComponent, FollowGemsComponent, FollowDollComponent, FollowTreeComponent, FollowNotesComponent, FollowImportComponent, SavedBuildsComponent, FollowHowtoComponent, FollowHowDialogComponent, FollowSwapDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './follow-page.component.html',
  styleUrls: ['../../patrimony/patrimony.component.scss', './follow-side.scss', './follow-page.component.scss'],
})
export class FollowPageComponent {
  protected readonly follow = inject(FollowService);
  protected readonly store = inject(FollowImportStore);
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);
  readonly openLibrary = output<void>();

  protected readonly confirmStop = signal(false);
  protected readonly build = this.follow.build;
  private readonly buildId = computed(() => this.build()?.id);
  // "How it works" or "Change build" pop-up; a new build closes it.
  protected readonly popup = linkedSignal<string | undefined, Popup>({ source: () => this.buildId(), computation: () => null });
  // The side button of the open pop-up gets focus back on close.
  protected opener: HTMLElement | null = null;

  // Shared with Alt+B and Alt+T: the level's stage, or the one picked here or with Q/E on the card.
  protected readonly selected = computed(() => Math.max(0, this.follow.viewed()));
  protected readonly stage = computed(() => this.build()?.stages[this.selected()] ?? null);
  protected readonly prev = computed(() => this.build()?.stages[this.follow.bases()[this.selected()]] ?? null);
  protected readonly sharedTree = computed(() => sharesTree(this.build()?.stages ?? [], this.selected(), this.follow.bases()[this.selected()] ?? -1, this.follow.starts()[this.selected()] ?? null));
  protected readonly stageTitle = computed(() => this.stage()?.title.trim() || this.i18n.t('follow.stage.n', { n: this.selected() + 1 }));
  protected readonly hasGems = computed(() => !!this.stage()?.groups.some((g) => g.gems.length));
  protected readonly hasTree = computed(() => !!this.stage()?.tree?.nodes.length);
  protected readonly isEmptyStage = computed(() => {
    const s = this.stage();
    return !!s && !this.hasGems() && !s.items.length && !this.hasTree() && !s.notes.trim();
  });

  protected readonly portrait = computed(() => {
    const b = this.build();
    return b ? classArt(b.className, b.ascendancy) : null;
  });

  protected readonly classLine = computed(() => {
    const b = this.build();
    if (!b) return '';
    return [b.className, b.ascendancy]
      .filter(Boolean)
      .map((c) => this.data.gameName(c, 'classes'))
      .join(' · ');
  });

  protected readonly canRefresh = computed(() => isLiveLink(this.build()?.source.url ?? ''));
  protected readonly site = computed(() => ({ src: this.i18n.t('follow.src.' + (this.build()?.source.kind ?? 'ninja')) }));

  protected readonly imported = computed(() => {
    const b = this.build();
    if (!b) return '';
    const date = new Date(b.importedAt).toLocaleDateString(this.i18n.locale(), { day: '2-digit', month: '2-digit' });
    return this.i18n.t('follow.head.imported', { src: this.i18n.t('follow.src.' + b.source.kind), date });
  });

  protected pick(i: number): void {
    this.follow.viewed.set(i);
  }

  protected setSkip(e: { id: string; skipped: boolean }): void {
    void this.store.mark(this.follow.setStageSkip(e.id, e.skipped));
  }

  protected setLevel(e: { id: string; level: number | null }): void {
    void this.store.mark(this.follow.setStageLevel(e.id, e.level));
  }

  protected open(p: Exclude<Popup, null>, ev: Event): void {
    this.opener = ev.currentTarget as HTMLElement;
    this.popup.set(p);
  }

  // From "How it works" to "Change build": Esc then focuses the Change build button.
  protected toChange(btn: HTMLElement): void {
    this.opener = btn;
    this.popup.set('change');
  }

  protected library(): void {
    this.popup.set(null);
    this.openLibrary.emit();
  }

  protected async stop(): Promise<void> {
    if (!this.confirmStop()) {
      this.confirmStop.set(true);
      return;
    }
    this.confirmStop.set(false);
    await this.follow.stop();
  }
}
