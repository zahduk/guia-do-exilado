import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import type { FollowErrorCode } from '../../background/bridge';
import { DataService } from '../../background/data.service';
import type { FollowLibraryBuild } from '../../background/models';
import { I18n, TPipe } from '../../i18n/i18n';
import { IconComponent } from '../../ui/icon.component';
import { SelectComponent, type SelectOption } from '../../ui/select.component';
import { FollowImportStore } from './follow-import.store';
import { FollowService } from './follow.service';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// The player's characters and the builds of the one on screen: top of Minha build and the Upgrader's list.
@Component({
  selector: 'app-follow-library',
  imports: [TPipe, IconComponent, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './follow-library.component.html',
  styleUrl: './follow-library.component.scss',
})
export class FollowLibraryComponent {
  // In the Upgrader: marks the builds that cannot be compared there.
  readonly markNoPob = input(false);
  protected readonly follow = inject(FollowService);
  private readonly store = inject(FollowImportStore);
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);

  protected readonly adding = signal(false);
  protected readonly newName = signal('');
  protected readonly renaming = signal('');
  protected readonly renameText = signal('');
  protected readonly confirmBuild = signal('');
  protected readonly confirmCharacter = signal(false);
  protected readonly error = signal<FollowErrorCode | null>(null);
  private readonly working = signal(false);
  // An import follows its build on the character it started on: no switching until it ends.
  protected readonly locked = computed(() => this.working() || this.store.busy());

  protected readonly character = computed(() => this.follow.library().character);

  // "No character" only shows while it has builds, is on screen or is the only one.
  protected readonly tabs = computed(() => {
    const lib = this.follow.library();
    return lib.characters
      .map((c) => ({ name: c.name, count: lib.builds.filter((b) => b.character === c.name).length, playing: !!c.name && same(c.name, this.follow.playing()) }))
      .filter((c) => c.name || c.count || lib.character === '' || lib.characters.length === 1);
  });

  protected readonly activeId = computed(() => this.follow.build()?.id ?? '');
  protected readonly builds = computed(() => this.follow.library().builds.filter((b) => b.character === this.character()));

  // Character in the game with no place in the library yet.
  protected readonly suggested = computed(() => {
    const name = this.follow.playing();
    return name && !this.follow.library().characters.some((c) => same(c.name, name)) ? name : '';
  });

  protected readonly moveOptions = computed<SelectOption[]>(() =>
    this.follow.library().characters.map((c) => ({ value: c.name, label: c.name || this.i18n.t('follow.chars.none') })),
  );

  protected line(b: FollowLibraryBuild): string {
    const cls = b.ascendancy || b.className;
    const stages = this.i18n.t(b.stages === 1 ? 'follow.lib.stage1' : 'follow.lib.stages', { n: b.stages });
    return [cls && this.data.gameName(cls, 'classes'), this.i18n.t('follow.src.' + b.kind), stages].filter(Boolean).join(' · ');
  }

  protected select(name: string): void {
    if (name !== this.character()) void this.run(() => this.follow.selectCharacter(name));
  }

  protected startAdd(): void {
    this.newName.set('');
    this.adding.set(true);
  }

  protected async add(name: string): Promise<void> {
    if (await this.run(() => this.follow.addCharacter(name))) this.adding.set(false);
  }

  protected removeCharacter(): void {
    if (!this.confirmCharacter()) return this.confirmCharacter.set(true);
    void this.run(() => this.follow.removeCharacter(this.character()));
  }

  protected open(b: FollowLibraryBuild): void {
    if (b.id !== this.activeId()) void this.run(() => this.follow.openBuild(b.id));
  }

  protected startRename(b: FollowLibraryBuild): void {
    this.renameText.set(b.name);
    this.renaming.set(b.id);
  }

  protected async rename(id: string): Promise<void> {
    if (await this.run(() => this.follow.renameBuild(id, this.renameText()))) this.renaming.set('');
  }

  protected move(b: FollowLibraryBuild, to: string | number): void {
    void this.run(() => this.follow.moveBuild(b.id, String(to)));
  }

  protected remove(id: string): void {
    if (this.confirmBuild() !== id) return this.confirmBuild.set(id);
    void this.run(() => this.follow.deleteBuild(id));
  }

  private async run(work: () => Promise<FollowErrorCode | null>): Promise<boolean> {
    if (this.locked()) return false;
    this.working.set(true);
    this.error.set(null);
    this.confirmBuild.set('');
    this.confirmCharacter.set(false);
    try {
      const code = await work();
      this.error.set(code);
      return !code;
    } catch {
      this.error.set('invalid');
      return false;
    } finally {
      this.working.set(false);
    }
  }
}
