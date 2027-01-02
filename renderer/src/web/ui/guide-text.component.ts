import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DataService } from '../background/data.service';
import { bonusToPt } from '../background/game-bonus-text';
import type { RewardItem } from '../background/models';
import { GameIconComponent } from './game-icon.component';

const KEYWORDS: [RegExp, string][] = [
  [/^waypoints?$/i, 'waypoint'],
  [/^portal$/i, 'portal'],
  [/^checkpoints?$/i, 'checkpoint'],
  [/^(entrada|entrance)$/i, 'entrance'],
  // Lower case only: "The Grand Arena" is an area name.
  [/^arena$/, 'arena'],
  [/^(Renly|Una|Leitis|Finn|Zarka|Asala|Alva|Oswald|Dannig|Servi|Shambrin|Halani|Rhodri|Tujen|Hilda|Doryani)$/, 'npc'],
];

// The game art has empty margins.
const ITEM_SCALE = 1.4;

interface TextPart {
  text: string;
  icon?: string;
  img?: string;
}

@Component({
  selector: 'app-guide-text',
  imports: [GameIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@for (p of parts(); track $index) {@if (p.icon) {<app-game-icon [name]="p.icon" [size]="iconSize()" class="gi" />}@if (p.img) {<img class="qi" [src]="p.img" alt="" [style.height.px]="iconSize() * itemScale" />}<span>{{ p.text }}</span>}`,
  styles: ':host{display:inline} .gi{margin:0 3px 0 1px} .qi{width:auto;vertical-align:middle;margin:-0.3em 3px -0.2em 1px;filter:drop-shadow(0 1px 2px #000)}',
})
export class GuideTextComponent {
  readonly text = input('');
  readonly iconSize = input(16);
  readonly localized = input(false);
  private data = inject(DataService);
  protected readonly itemScale = ITEM_SCALE;
  protected readonly parts = computed<TextPart[]>(() => {
    const named = this.localized() ? this.text() : this.data.localize(this.text());
    // After the names, so "Ruby Charm" is already whole.
    const text = this.data.namesMode() === 'pt' ? bonusToPt(named) : named;
    const { re, byName } = this.data.itemFinder();
    // split() with one capture group: item names land on the odd positions.
    return (re ? text.split(re) : [text]).flatMap((chunk, i): TextPart[] => {
      const en = i % 2 ? byName.get(chunk) : undefined;
      if (en) return [{ text: chunk, img: this.data.itemIcon(en) }];
      return [...chunk.matchAll(/\s+|\S+/g)].map(({ 0: w, index }) => {
        const icon = KEYWORDS.find(([kw]) => kw.test(w.replace(/[.,:;!?)]+$/, '')))?.[1];
        return { text: w, icon: icon === 'npc' && this.insideName(chunk, index) ? undefined : icon };
      });
    });
  });

  // "Sonho de Asala" is an area, "Asala, the Divine Sekhema" and "Derrote Doryani" a boss: nobody to talk to there.
  private insideName(text: string, at: number): boolean {
    if (/(?:^|\s)(?:Derrote|Mate|Defeat|Kill)\s$/i.test(text.slice(0, at))) return true;
    if (/^\p{L}+, (?:the|[ao]) \p{Lu}/u.test(text.slice(at))) return true;
    return this.data.areas().some((a) => {
      // In a sentence the article changes: "Os Portões Halani", "pelos Portões Halani".
      const name = this.data.gameName(a.name, 'areas').replace(/^(?:Os|As|O|A) /, '');
      const from = text.lastIndexOf(name, at);
      return from >= 0 && at < from + name.length;
    });
  }
}

@Component({
  selector: 'app-reward-line',
  imports: [GameIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (from()) {<app-game-icon name="npc" [size]="iconSize()" class="gi" /><span class="from">{{ from() }}:</span>}@for (it of items(); track $index) {<span class="it" [title]="it.label">@if (it.img) {<img class="qi" [src]="it.img" alt="" [style.height.px]="iconSize() * itemScale" />} @else {<app-game-icon [name]="it.icon" [size]="iconSize()" class="gi" />}@if (!compact()) {{{ it.label }}} @else if (qty(it.label)) {{{ qty(it.label) }}}</span>}`,
  styles: `:host{display:inline-flex;flex-wrap:wrap;align-items:center;gap:2px 10px}
    .gi{margin-right:4px} .qi{width:auto;margin:-0.25em 4px -0.25em 0;filter:drop-shadow(0 1px 2px #000)} .from{color:#ffd76a;font-weight:600;margin-right:2px} .it{display:inline-flex;align-items:center;white-space:nowrap}`,
})
export class RewardLineComponent {
  readonly from = input<string | undefined>();
  readonly items = input<RewardItem[]>([]);
  readonly iconSize = input(16);
  readonly compact = input(false);
  protected readonly itemScale = ITEM_SCALE;
  protected qty(label: string): string {
    return /^\d+/.exec(label)?.[0] ?? '';
  }
}
