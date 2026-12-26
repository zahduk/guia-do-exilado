import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { SelectComponent, SelectOption } from '../ui/select.component';
import { CraftDataService } from './craft-data.service';
import { CATEGORIES, CraftCategory, baseHint, categoryOf, isBound, maxSockets } from './craft-engine';
import { CraftState, shownRange } from './craft.state';

@Component({
  selector: 'app-craft-setup',
  host: { style: 'display: contents' },
  imports: [TPipe, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './craft-setup.component.html',
  styleUrls: ['./shared.scss', './craft-setup.component.scss'],
})
export class CraftSetupComponent {
  protected readonly cd = inject(CraftDataService);
  protected readonly i18n = inject(I18n);
  protected readonly state = inject(CraftState);

  private readonly classes = computed(() => this.cd.index()?.classes ?? []);

  protected readonly category = computed<CraftCategory>(() => {
    const c = this.classes().find((x) => x.slug === this.state.slug());
    return c ? categoryOf(c) : 'weapon2';
  });

  protected readonly categoryOptions = computed<SelectOption[]>(() => {
    const have = new Set(this.classes().map(categoryOf));
    return CATEGORIES.filter((c) => have.has(c)).map((c) => ({ value: c, label: this.i18n.t('craft.cat.' + c) }));
  });

  protected readonly classOptions = computed<SelectOption[]>(() =>
    this.classes()
      .filter((c) => categoryOf(c) === this.category())
      .map((c) => ({ value: c.slug, label: this.i18n.t('craft.class.' + c.slug) })),
  );

  protected pickCategory(cat: CraftCategory): void {
    const first = this.classes().find((c) => categoryOf(c) === cat);
    if (first && cat !== this.category()) void this.state.pickClass(first.slug);
  }

  protected readonly baseOptions = computed<SelectOption[]>(() => {
    const d = this.state.data();
    if (!d) return [];
    const lang = this.state.lang();
    return d.bases
      .map((b, i) => ({ b, i }))
      .sort((x, y) => y.b.lvl - x.b.lvl)
      .map(({ b, i }) => {
        const hint = shownRange(baseHint(b, d, lang));
        return { value: i, label: (lang === 'pt' ? b.pt : b.name) + (b.lvl ? ` (${b.lvl})` : '') + (hint ? ` · ${hint}` : '') };
      });
  });

  protected readonly baseValue = computed(() => {
    const base = this.state.item()?.base;
    return base ? (this.state.data()?.bases.indexOf(base) ?? null) : null;
  });

  protected readonly socketMax = computed(() => (this.state.data() ? maxSockets(this.state.data()!) : 0));

  protected pickBase(i: number): void {
    this.state.resetItem(this.state.data()?.bases[i]);
  }

  // The field gets the number in use back: a kept value would leave the typed text there.
  protected setIlvl(field: HTMLInputElement): void {
    const n = Math.max(1, Math.min(100, Math.round(Number(field.value)) || 82));
    field.value = String(n);
    this.state.ilvl.set(n);
    const it = this.state.item();
    if (it) this.state.item.set({ ...it, ilvl: n });
  }

  protected setSockets(field: HTMLInputElement): void {
    const it = this.state.item();
    if (!it) return;
    const bound = it.socketed.filter(isBound).length;
    const n = Math.max(bound, Math.min(this.socketMax(), Math.round(Number(field.value)) || 0));
    field.value = String(n);
    this.state.item.set({ ...it, sockets: n, socketed: [...it.socketed.filter(isBound), ...it.socketed.filter((s) => !isBound(s))].slice(0, n) });
  }
}
