import { Injectable, computed, inject, resource, signal } from '@angular/core';
import type { PobDamageSkill } from '../background/bridge';
import { PobService } from '../background/pob.service';
import { FollowGemData } from '../builds/follow/card/follow-gem-data';
import { I18n } from '../i18n/i18n';
import type { SelectOption } from '../ui/select.component';
import { dealsNoDamage, sheetNumber } from './pob-sheet';
import { PobUpgradeStore } from './pob-upgrade.store';

// The numbers and the slots of the new choice are asked for first, and quick clicks ask for no list.
const LIST_WAIT_MS = 500;

// The skill the damage is measured by, when the build's main one deals none.
@Injectable({ providedIn: 'root' })
export class UpgraderSkillService {
  private readonly pob = inject(PobService);
  private readonly store = inject(PobUpgradeStore);
  private readonly gems = inject(FollowGemData);
  private readonly i18n = inject(I18n);

  // '' when nothing was chosen, or when the build no longer has the chosen skill.
  readonly chosen = computed(() => this.pob.loadedBuild()?.build?.chosen_skill ?? '');
  // Other weapons: the skill that uses them can be picked too.
  readonly shown = computed(() => !this.mute() && (!!this.chosen() || (!!this.pob.weaponSet() && !this.pob.loadedBuild()?.build?.weapon_set_unused)));
  readonly mute = computed(() => dealsNoDamage(this.pob.loadedBuild()));

  // PoB2 recalculates the build once per skill: only asked for when there is something to choose, never again for another choice.
  private readonly key = computed(() => {
    const p = this.pob.activeProfile();
    if (!p || !(this.mute() || this.shown())) return '';
    return `${this.pob.pobConfig().pobPath}|${this.store.pastedAt()}|${p.context}|${p.itemSetId ?? ''}|${p.treeSetId ?? ''}|${p.loadoutId ?? ''}|${this.pob.weaponSet()}`;
  });
  private readonly lists = signal<ReadonlyMap<string, PobDamageSkill[]>>(new Map());
  private readonly known = computed(() => this.lists().get(this.key()));
  // Coming back to a choice whose list is still on its way waits for that one.
  private readonly asking = new Map<string, Promise<void>>();
  private readonly list = resource({
    params: () => (this.key() && !this.known() && !this.pob.busy() ? this.key() : undefined),
    loader: async ({ params }) => {
      this.gems.load();
      await new Promise((done) => setTimeout(done, LIST_WAIT_MS));
      if (params !== this.key()) return;
      const asked = this.asking.get(params) ?? this.ask(params).finally(() => this.asking.delete(params));
      this.asking.set(params, asked);
      await asked;
    },
  });
  readonly failed = computed(() => this.list.status() === 'error');
  readonly loading = computed(() => !!this.key() && !this.known() && !this.failed());
  readonly none = computed(() => this.known()?.length === 0);

  readonly options = computed<SelectOption[]>(() => {
    const list = this.known();
    if (!list) return [];
    const skills = list.map((s) => ({ value: s.id, label: `${this.gems.name(s.name)}${s.part ? ` (${s.part})` : ''} · ${sheetNumber(s.dps, this.i18n.locale())}` }));
    const own = this.pob.weaponSet() ? this.pob.loadedBuild()?.build?.own_skill_fits : this.chosen();
    return own ? [{ value: '', label: this.i18n.t('upg.skill.own') }, ...skills] : skills;
  });

  private async ask(key: string): Promise<void> {
    const res = await this.pob.damageSkills();
    if (!res.ok) throw new Error(res.error);
    this.lists.update((m) => new Map(m).set(key, res.data));
  }

  retry(): void {
    this.list.reload();
  }

  choose(id: string): void {
    void this.pob.chooseSkill(id);
  }
}
