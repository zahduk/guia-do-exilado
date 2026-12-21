import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, inject, Injector, resource, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { bridge } from '../background/bridge';
import { DataService } from '../background/data.service';
import { CHARACTER_PROFILE_ID, PobService } from '../background/pob.service';
import { FollowDollComponent } from '../builds/follow/follow-doll.component';
import { FollowGemsComponent } from '../builds/follow/follow-gems.component';
import { FollowTreeComponent } from '../builds/follow/follow-tree.component';
import { FollowService } from '../builds/follow/follow.service';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { characterDiff, type CharacterDiff } from './character-diff';
import { DEMO_CHARACTER } from './character-demo';
import { CharacterService } from './character.service';

const ERROR_KEYS: Record<string, string> = {
  'not-pob': 'character.err.notPob',
  empty: 'character.err.empty',
  fetch: 'character.err.fetch',
  invalid: 'character.err.invalid',
};

type DiffRowId = 'gems' | 'notables' | 'small' | 'extra';
interface DiffRow {
  id: DiffRowId;
  label: string;
  count: number;
  bad: boolean;
}

@Component({
  selector: 'app-my-character',
  imports: [TPipe, IconComponent, FormsModule, RouterLink, FollowDollComponent, FollowGemsComponent, FollowTreeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './my-character.component.html',
  styleUrl: './my-character.component.scss',
})
export class MyCharacterComponent {
  protected readonly pob = inject(PobService);
  protected readonly character = inject(CharacterService);
  protected readonly follow = inject(FollowService);
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);

  protected readonly code = signal('');
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly confirmRemove = signal(false);
  protected readonly pasting = signal(false);
  private readonly opened = signal<ReadonlySet<DiffRowId>>(new Set());
  private readonly pasteBox = viewChild<ElementRef<HTMLTextAreaElement>>('pasteBox');
  private readonly injector = inject(Injector);

  // Browser test: #/meu-personagem?demo=1 shows a sample character (character-demo.ts).
  private readonly demo = !bridge.isElectron && /[?&]demo=1\b/.test(location.hash);
  private readonly demoPastedAt = Date.now();
  protected readonly active = computed(() => this.demo || this.character.active());
  protected readonly pastedDate = computed(() => (this.demo ? this.character.formatDate(this.demoPastedAt) : this.character.pastedDate()));

  private readonly info = computed(() => (this.demo ? DEMO_CHARACTER : this.character.info()));
  protected readonly classTitle = computed(() => {
    const c = this.info();
    return c ? [c.className, c.ascendancy].filter(Boolean).map((x) => this.data.gameName(x, 'classes')).join(' · ') : '';
  });
  protected readonly levelText = computed(() => {
    const level = this.info()?.level;
    return level ? `${this.i18n.t('level.char')} ${level}` : '';
  });

  private readonly stage = computed(() => {
    const b = this.follow.build();
    return b ? (b.stages[Math.max(0, this.follow.current())] ?? null) : null;
  });

  // Re-read when the code is pasted again or the followed build or its stage changes.
  private readonly diffData = resource({
    params: () => {
      const pastedAt = this.character.info()?.pastedAt ?? 0;
      if (!this.active() || (!bridge.isElectron && !this.demo)) return undefined;
      return { pastedAt, stage: this.stage(), kind: this.follow.build()?.source.kind ?? null };
    },
    loader: async ({ params }): Promise<CharacterDiff | null> => {
      const res = await this.pob.buildData(CHARACTER_PROFILE_ID);
      if (!res.ok) return null;
      const spec = res.data.treeSpecs.find((s) => s.active) ?? res.data.treeSpecs[0];
      const tree = spec && params.stage?.tree ? await this.pob.pob2Tree(spec.treeVersion || undefined).then((r) => (r.ok ? r.data : null), () => null) : null;
      return characterDiff(res.data, params.stage, params.kind, (id) => tree?.nodes[String(id)] ?? null);
    },
  });
  // Items, gems and tree of the pasted character, drawn by the Build do guia panels.
  private readonly mineData = resource({
    params: () => (this.active() ? { pastedAt: this.character.info()?.pastedAt ?? 0 } : undefined),
    loader: () => bridge.character.stage().catch(() => null),
  });
  protected readonly mine = computed(() => (this.mineData.hasValue() ? this.mineData.value() : null));
  protected readonly mineGems = computed(() => !!this.mine()?.groups.some((g) => g.gems.length));
  protected readonly mineTree = computed(() => (this.mine()?.tree?.nodes.length ? this.mine()!.tree : null));

  protected readonly diff = computed(() => (this.diffData.hasValue() ? this.diffData.value() : null));
  protected readonly diffLoading = computed(() => this.diffData.isLoading());
  protected readonly diffEmpty = computed(() => {
    const d = this.diff();
    return !!d && !d.missingSkills.length && !d.missingSupports.length && !d.missingNotables.length && !d.extraNotables.length && !d.missingSmall && !d.extraSmall;
  });

  // Comparison rows of the side column; each one opens its list on click.
  protected readonly rows = computed((): DiffRow[] => {
    const d = this.diff();
    if (!d) return [];
    const gems = d.missingSkills.length + d.missingSupports.reduce((n, s) => n + s.supports.length, 0);
    const rows: DiffRow[] = [{ id: 'gems', label: 'character.diff.gems', count: gems, bad: true }];
    if (d.hasTree) {
      rows.push(
        { id: 'notables', label: 'character.side.notables', count: d.missingNotables.length, bad: true },
        { id: 'small', label: 'character.side.small', count: d.missingSmall, bad: false },
        { id: 'extra', label: 'character.diff.treeExtra', count: d.extraNotables.length + d.extraSmall, bad: false },
      );
    }
    return rows;
  });

  protected isOpen(id: DiffRowId): boolean {
    return this.opened().has(id);
  }

  protected toggle(id: DiffRowId): void {
    const next = new Set(this.opened());
    if (!next.delete(id)) next.add(id);
    this.opened.set(next);
  }

  protected togglePaste(): void {
    const open = !this.pasting();
    this.pasting.set(open);
    this.error.set('');
    if (open) afterNextRender(() => this.pasteBox()?.nativeElement.focus(), { injector: this.injector });
  }

  protected async save(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    try {
      const res = await this.pob.setCharacter(this.code());
      if (res.ok) {
        this.code.set('');
        this.pasting.set(false);
      }
      else this.error.set(this.i18n.t(ERROR_KEYS[res.code] ?? 'character.err.invalid'));
    } catch {
      this.error.set(this.i18n.t('character.err.fetch'));
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(): Promise<void> {
    this.confirmRemove.set(false);
    await this.pob.clearCharacter();
  }
}
