import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { bridge } from '../background/bridge';
import { DataService } from '../background/data.service';
import { CHARACTER_PROFILE_ID, PobService } from '../background/pob.service';
import { FollowGemData } from '../builds/follow/card/follow-gem-data';
import { FollowDollComponent } from '../builds/follow/follow-doll.component';
import { FollowGemsComponent } from '../builds/follow/follow-gems.component';
import { FollowTreeComponent } from '../builds/follow/follow-tree.component';
import { FollowService } from '../builds/follow/follow.service';
import { itemsWithWeapons, weaponSets } from '../builds/follow/weapon-sets';
import { CraftDataService } from '../craft/craft-data.service';
import { I18n, TPipe } from '../i18n/i18n';
import { nodeFor } from '../passive-tree/node-for';
import { classArt } from '../ui/class-art';
import { IconComponent } from '../ui/icon.component';
import { WeaponSetsComponent } from '../ui/weapon-sets.component';
import { UpgraderGearService } from '../upgrader/upgrader-gear.service';
import type { FollowItem } from '../../../../ipc/models';
import { characterDiff, type CharacterDiff } from './character-diff';
import { DEMO_CHARACTER } from './character-demo';
import { CharacterPasteComponent } from './character-paste.component';
import { CharacterRefreshComponent } from './character-refresh.component';
import { CharacterService } from './character.service';
import { ItemMenuComponent } from './item-menu.component';
import { LevelBoxComponent } from './level-box.component';

type DiffRowId = 'gems' | 'notables' | 'small' | 'extra';
interface DiffRow {
  id: DiffRowId;
  label: string;
  count: number;
  bad: boolean;
  icon: string;
  // Art in the place of the icon, when there is one.
  img?: string;
  // What the row has, shown while it is closed.
  names: string;
}

interface OpenMenu {
  item: FollowItem;
  button: HTMLElement;
}

@Component({
  selector: 'app-my-character',
  imports: [NgTemplateOutlet, TPipe, IconComponent, RouterLink, CharacterPasteComponent, CharacterRefreshComponent, FollowDollComponent, FollowGemsComponent, FollowTreeComponent, ItemMenuComponent, LevelBoxComponent, WeaponSetsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './my-character.component.html',
  styleUrls: ['../patrimony/patrimony.component.scss', '../builds/follow/follow-side.scss', './my-character.component.scss'],
})
export class MyCharacterComponent {
  protected readonly pob = inject(PobService);
  protected readonly character = inject(CharacterService);
  protected readonly follow = inject(FollowService);
  private readonly data = inject(DataService);
  private readonly gems = inject(FollowGemData);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly simulator = inject(CraftDataService);
  private readonly upgrader = inject(UpgraderGearService);

  protected readonly confirmRemove = signal(false);
  protected readonly pasting = signal(false);
  private readonly opened = signal<ReadonlySet<DiffRowId>>(new Set<DiffRowId>(['gems']));

  // Browser test: #/meu-personagem?demo=1.
  private readonly demo = this.character.demo;
  private readonly demoPastedAt = Date.now();
  protected readonly active = this.character.shown;
  protected readonly pastedDate = computed(() => (this.demo ? this.character.formatDate(this.demoPastedAt) : this.character.pastedDate()));

  private readonly info = computed(() => (this.demo ? DEMO_CHARACTER : this.character.info()));
  // The ascendancy names the character; the class stands in while there is none.
  protected readonly classTitle = computed(() => {
    const c = this.info();
    return c ? this.data.gameName(c.ascendancy || c.className, 'classes') : '';
  });
  protected readonly classLine = computed(() => {
    const c = this.info();
    return c?.ascendancy ? this.data.gameName(c.className, 'classes') : '';
  });
  protected readonly portrait = computed(() => {
    const c = this.info();
    return c ? classArt(c.className, c.ascendancy ?? '') : null;
  });
  protected readonly level = computed(() => this.info()?.level ?? null);
  protected readonly levelText = computed(() => {
    const level = this.level();
    return level ? `${this.i18n.t('level.char')} ${level}` : '';
  });

  private readonly stage = computed(() => {
    const b = this.follow.build();
    return b ? (b.stages[Math.max(0, this.follow.current())] ?? null) : null;
  });

  // Re-read when the code is pasted again or the followed build or its stage changes.
  // The character info is a new object on every settings save; only a new paste loads the panels again.
  private readonly pastedAt = computed(() => this.character.info()?.pastedAt ?? 0);
  private readonly diffData = resource({
    params: () => {
      const pastedAt = this.pastedAt();
      if (!this.active() || (!bridge.isElectron && !this.demo)) return undefined;
      return { pastedAt, stage: this.stage(), kind: this.follow.build()?.source.kind ?? null };
    },
    loader: async ({ params }): Promise<CharacterDiff | null> => {
      const res = await this.pob.buildData(CHARACTER_PROFILE_ID);
      if (!res.ok) return null;
      const spec = res.data.treeSpecs.find((s) => s.active) ?? res.data.treeSpecs[0];
      const tree = spec && params.stage?.tree ? await this.pob.pob2Tree(spec.treeVersion || undefined).then((r) => (r.ok ? r.data : null), () => null) : null;
      return characterDiff(res.data, params.stage, params.kind, tree && ((id) => nodeFor(tree, id, spec?.classId, spec?.ascendClassId) ?? null));
    },
  });
  // Items, gems and tree of the pasted character, drawn by the Build do guia panels.
  private readonly mineData = resource({
    params: () => (this.active() ? { pastedAt: this.pastedAt() } : undefined),
    loader: () => bridge.character.stage().catch(() => null),
  });
  protected readonly mine = computed(() => (this.mineData.hasValue() ? this.mineData.value() : null));
  protected readonly sets = computed(() => weaponSets(this.mine()));
  protected readonly weaponSet = linkedSignal({ source: this.mine, computation: () => 1 });
  protected readonly worn = computed(() => {
    const m = this.mine();
    return m && { ...m, items: itemsWithWeapons(m, this.weaponSet()) };
  });
  protected readonly menu = linkedSignal<unknown, OpenMenu | null>({ source: this.worn, computation: () => null });
  // A list, so another item gets a menu of its own, placed beside it.
  protected readonly openMenus = computed(() => [this.menu()].filter((m) => m !== null));
  protected readonly mineLoading = computed(() => this.mineData.isLoading() && !this.mine());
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
    const gems = d.missingSkills.length + d.missingSupports.reduce((n, s) => n + s.supports.length + s.lower.length, 0);
    const skills = [...d.missingSkills, ...d.missingSupports.map((s) => s.skill)];
    const rows: DiffRow[] = [
      { id: 'gems', label: 'character.diff.gems', count: gems, bad: true, icon: 'gem', img: skills.map((s) => this.gems.icon(s)).find(Boolean), names: this.gemNames(skills) },
    ];
    if (d.hasTree) {
      rows.push(
        { id: 'notables', label: 'character.side.notables', count: d.missingNotables.length, bad: true, icon: 'star', names: d.missingNotables.join(', ') },
        { id: 'small', label: 'character.side.small', count: d.missingSmall, bad: false, icon: 'branch', names: '' },
        { id: 'extra', label: 'character.diff.treeExtra', count: d.extraNotables.length + d.extraSmall, bad: false, icon: 'minus', names: d.extraNotables.join(', ') },
      );
    }
    return rows;
  });

  constructor() {
    this.gems.load();
  }

  protected isOpen(id: DiffRowId): boolean {
    return this.opened().has(id);
  }

  protected toggle(id: DiffRowId): void {
    const next = new Set(this.opened());
    if (!next.delete(id)) next.add(id);
    this.opened.set(next);
  }

  protected togglePaste(): void {
    this.pasting.update((v) => !v);
  }

  protected async remove(): Promise<void> {
    this.confirmRemove.set(false);
    await this.pob.clearCharacter();
  }

  protected supportNames(s: CharacterDiff['missingSupports'][number]): string {
    const lower = s.lower.map((x) => this.i18n.t('character.diff.lower', { name: this.gems.name(x.name), have: this.gems.name(x.have) }));
    return [...s.supports.map((n) => this.gems.name(n)), ...lower].join(', ');
  }

  protected gemNames(names: readonly string[]): string {
    return names.map((n) => this.gems.name(n)).join(', ');
  }

  protected switchWeapons(set: number): void {
    this.weaponSet.set(set);
  }

  protected openMenu(m: OpenMenu): void {
    this.menu.set(this.menu()?.item.slot === m.item.slot ? null : m);
  }

  protected closeMenu({ button }: OpenMenu): void {
    if (this.menu()?.button !== button) return;
    this.menu.set(null);
    // Closed by the keyboard: the focus goes back to the item.
    setTimeout(() => document.activeElement === document.body && button.focus({ preventScroll: true }));
  }

  protected craft(item: FollowItem): void {
    this.simulator.pendingImport.set(item.raw ? { raw: item.raw, confirm: true } : null);
    void this.router.navigate(['/ferramentas'], { queryParams: { tab: 'craft' } });
  }

  protected better(item: FollowItem): void {
    this.upgrader.open(item.slot, this.sets().length ? this.weaponSet() : 0);
    void this.router.navigate(['/upgrader'], { queryParams: { sub: 'gear' } });
  }
}
