import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { plainText } from '../background/plain-text';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { TrimmedIconDirective } from './trimmed-icon.directive';
import { FLUXES, OMENS, essenceType, isLord, maxSockets, waitsReveal } from './craft-engine';
import type { Material, Omen } from './craft-types';
import { CraftState, Group } from './craft.state';

type MatTab = 'currencies' | 'marks' | 'catalysts' | 'emotions' | 'essences' | 'desecrate' | 'alloys' | 'fluxes' | 'sockets' | 'omens';

@Component({
  selector: 'app-craft-materials',
  host: { style: 'display: contents' },
  imports: [TPipe, IconComponent, TrimmedIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './craft-materials.component.html',
  styleUrls: ['./shared.scss', './craft-materials.component.scss'],
})
export class CraftMaterialsComponent {
  protected readonly state = inject(CraftState);

  private groupsOf(tab: MatTab): Group[] {
    switch (tab) {
      case 'currencies':
        return CraftState.group(this.state.currencies(), (m) => m.action);
      case 'marks':
        return this.state.marks().map((m) => ({ key: m.id, list: [m] }));
      case 'catalysts':
        return this.state.catalysts().map((m) => ({ key: m.id, list: [m] }));
      case 'emotions':
        return this.state.emotions().map((m) => ({ key: m.id, list: [m] }));
      case 'essences':
        return CraftState.group(this.state.essenceMats(), (m) => essenceType(m.name));
      case 'desecrate':
        return this.state.bones().length ? [{ key: 'bones', list: this.state.bones() }] : [];
      case 'alloys':
        return CraftState.group(this.state.alloyMats(), (m) => m.name);
      case 'fluxes':
        return FLUXES.map((m) => ({ key: m.id, list: [m] }));
      case 'sockets':
        return CraftState.group(this.state.socketMats(), (m) => essenceType(m.name));
      default:
        return [];
    }
  }

  protected readonly tabs = computed(() => {
    const d = this.state.data();
    const t: { id: MatTab; label: string; icon: string[] }[] = [{ id: 'currencies', label: 'craft.currencies', icon: ['Chaos Orb'] }];
    const first = (names: (string | undefined)[]) => names.filter(Boolean) as string[];
    t.push({ id: 'marks', label: 'craft.marks', icon: first(this.state.marks().map((m) => m.name)) });
    if (this.state.emotions().length) t.push({ id: 'emotions', label: 'craft.emotions', icon: first([this.state.emotions()[0].name]) });
    if (this.state.essenceMats().length) t.push({ id: 'essences', label: 'craft.essences', icon: first([...this.state.essenceMats().map((m) => m.name), 'Essence of Abrasion']) });
    t.push({ id: 'desecrate', label: 'craft.desecrate', icon: first([(this.state.bones()[1] ?? this.state.bones()[0])?.name, 'Preserved Rib']) });
    if (this.state.alloyMats().length) t.push({ id: 'alloys', label: 'craft.alloys', icon: first([this.state.alloyMats()[0].name]) });
    if (this.state.catalysts().length) t.push({ id: 'catalysts', label: 'craft.catalysts', icon: first([this.state.catalysts()[0].name]) });
    t.push({ id: 'fluxes', label: 'craft.fluxes', icon: ['Blazing Flux'] });
    if (d && maxSockets(d) > 0 && this.state.socketMats().length) t.push({ id: 'sockets', label: 'craft.augments', icon: first([...this.state.socketMats().map((m) => m.name), 'Desert Rune']) });
    t.push({ id: 'omens', label: 'craft.omens', icon: ['Omen of Whittling'] });
    return t;
  });

  // The chosen tab waits when the class has no such materials.
  protected readonly tab = computed(() => {
    const id = this.state.matTab();
    return id === 'all' || this.tabs().some((t) => t.id === id) ? id : 'currencies';
  });

  // A search looks in every tab; otherwise only the chosen one ('all' shows them all).
  protected readonly sections = computed(() => {
    const q = plainText(this.state.matQuery().trim());
    const tab = this.tab();
    const usable = this.state.onlyUsable();
    const blocked = this.state.blocked();
    const hit = (n: string): boolean => !q || plainText(n).includes(q) || plainText(this.state.shown(n)).includes(q);
    const out: { id: MatTab; label: string; icon: string[]; groups: Group[]; omens: Omen[] }[] = [];
    for (const t of this.tabs()) {
      if (!q && tab !== 'all' && t.id !== tab) continue;
      if (t.id === 'omens') {
        const omens = this.omenList().filter((o) => hit(o.name));
        if (omens.length) out.push({ ...t, groups: [], omens });
        continue;
      }
      const groups = this.groupsOf(t.id)
        .map((g) => (usable ? { ...g, list: g.list.filter((m) => !blocked.has(m.id)) } : g))
        .filter((g) => g.list.length && g.list.some((m) => hit(m.name)));
      if (groups.length) out.push({ ...t, groups, omens: [] });
    }
    return out;
  });

  protected readonly counts = computed(() => {
    const blocked = this.state.blocked();
    const all = this.state.allMats();
    return { ok: all.filter((m) => !blocked.has(m.id)).length, total: all.length };
  });

  protected pickTab(id: string): void {
    this.state.matTab.set(id);
    this.state.savePref('gde.craft.tab', id);
  }

  protected setUsable(on: boolean): void {
    this.state.onlyUsable.set(on);
    this.state.savePref('gde.craft.usable', on ? '1' : '');
  }

  protected readonly omenList = computed(() => OMENS);

  protected choose(m: Material, ev?: MouseEvent): void {
    if (ev) {
      this.state.mx = ev.clientX;
      this.state.my = ev.clientY;
    }
    this.state.sel.set(this.state.sel()?.id === m.id ? null : m);
  }

  // Omens for other currencies and the opposite side (Sinistral x Dextral) are removed.
  protected chooseOmen(o: Omen): void {
    const cur = this.state.omens();
    if (cur.some((x) => x.id === o.id)) {
      this.state.switchOffOmens([o.id]);
      return;
    }
    const side = o.effect === 'sinistral' || o.effect === 'dextral';
    const stays = (x: Omen): boolean => (waitsReveal(x) || waitsReveal(o) || x.actions.some((a) => o.actions.includes(a))) && !(side && (x.effect === 'sinistral' || x.effect === 'dextral')) && !(isLord(o) && isLord(x));
    this.state.switchOffOmens(cur.filter((x) => !stays(x)).map((x) => x.id));
    this.state.omens.update((v) => [...v, o]);
  }

  protected omenOn(o: Omen): boolean {
    return this.state.omens().some((x) => x.id === o.id);
  }

  protected tierShort(m: Material): string {
    return this.state.tierLabel(m).charAt(0).toUpperCase();
  }

}
