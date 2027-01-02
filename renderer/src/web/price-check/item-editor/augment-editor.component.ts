import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { plainText } from '../../background/plain-text';
import { TPipe } from '../../i18n/i18n';
import { GamePipe, GameTextService } from '../game-text.service';
import { ClickOutsideDirective } from '../../ui/click-outside.directive';
import { value } from '../filters/util';
import { PriceCheckState } from '../price-check.state';
import { startTyping, stopTyping } from '../text-focus';
import { PriceDataService } from '../trade/price-data.service';
import { lowerIsBetter } from '../trade/stat-extra';

@Component({
  selector: 'app-augment-editor',
  imports: [TPipe, GamePipe, ClickOutsideDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './augment-editor.component.html',
  styleUrl: './augment-editor.component.scss',
})
export class AugmentEditorComponent {
  protected state = inject(PriceCheckState);
  private data = inject(PriceDataService);
  private game = inject(GameTextService);

  protected readonly augKind = signal<'rune' | 'soulcore' | 'idol'>('rune');
  protected readonly augKinds = ['rune', 'soulcore', 'idol'] as const;

  protected readonly augRows = computed(() => {
    const p = this.state.plan();
    if (!p?.augCategory) return [];
    const n = Math.max(1, this.state.emptySockets());
    const q = plainText(this.state.augQuery().trim());
    const kind = this.augKind();
    const rows: { name: string; icon: string; tier: string; text: string; id: string; value: number }[] = [];
    for (const a of this.state.augAll()) {
      if (a.kind !== kind) continue;
      const e = a.effects.find((x) => x.cats.some((c) => p.augCategory!.includes(c)));
      if (!e) continue;
      // One value per "#" of the text; "Adds # to #" is searched by the average.
      let i = 0;
      const text = e.text.replace(/#/g, () => String((e.values[i++] ?? 0) * n));
      if (q && ![a.name, text, this.game.name(a.name), this.game.stat(text)].some((x) => plainText(x).includes(q))) continue;
      rows.push({ name: a.name, icon: a.icon, tier: a.tier, text, id: e.id, value: (value(e.values.slice(0, i)) ?? e.values[0] ?? 0) * n });
    }
    return rows.slice(0, 60);
  });

  protected async toggleAug(): Promise<void> {
    this.state.augOpen.set(!this.state.augOpen());
    if (this.state.augOpen() && !this.state.augAll().length) this.state.augAll.set(await this.data.augments());
  }

  // The filter counts the total of the empty sockets.
  protected pickAug(r: { name: string; text: string; id: string; value: number }): void {
    const same = this.state.augPicked() === r.name;
    this.state.augPicked.set(same ? '' : r.name);
    const lowerBetter = lowerIsBetter(r.id) || undefined;
    this.state.plan.update((p) => {
      if (!p) return p;
      const stats = p.stats.filter((s) => s.key !== 'aug');
      if (!same) stats.unshift({ key: 'aug', kind: 'stat', tradeId: r.id, tag: 'rune', text: `${r.text} (${r.name})`, textPt: this.game.pt() ? `${this.game.stat(r.text)} (${this.game.name(r.name)})` : undefined, value: r.value, enabled: true, min: lowerBetter ? null : r.value, max: lowerBetter ? r.value : null, lowerBetter, editor: r.name });
      return { ...p, stats };
    });
    this.state.dirty.set(true);
  }

  protected readonly editText = startTyping;
  protected readonly doneText = stopTyping;
}
