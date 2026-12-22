import { ChangeDetectionStrategy, Component, computed, effect, inject, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { CompareSlotEntry, PobEvaluateData } from '../background/bridge';
import { PobService } from '../background/pob.service';
import { CompareResultComponent } from '../compare/compare-result.component';
import { readItemText, slotIcon } from '../compare/item-text';
import { TPipe } from '../i18n/i18n';
import { ItemLangService } from '../item-check/item-lang.service';
import { IconComponent } from '../ui/icon.component';
import { keepsPickedSlot } from './gear-slots';
import { GearStripComponent } from './gear-strip.component';
import { EMPTY_CARD, cardOfEquipped, cardOfText } from './item-card';
import { ItemCardComponent } from './item-card.component';
import { UpgraderGearService } from './upgrader-gear.service';

@Component({
  selector: 'app-compare-tab',
  imports: [TPipe, FormsModule, IconComponent, GearStripComponent, ItemCardComponent, CompareResultComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './compare-tab.component.html',
  styleUrl: './compare-tab.component.scss',
})
export class CompareTabComponent {
  protected readonly pob = inject(PobService);
  protected readonly gear = inject(UpgraderGearService);
  private readonly lang = inject(ItemLangService);
  // Search for something better than the copied item.
  readonly better = output<string>();

  protected readonly raw = signal('');
  protected readonly result = signal<PobEvaluateData | null>(null);
  protected readonly clipError = signal(false);
  private runSeq = 0;
  private readonly slots = computed<CompareSlotEntry[]>(() => this.result()?.slots ?? []);
  protected readonly slotNames = computed(() => this.slots().map((s) => s.pob_slot));
  // The slot picked in the row; an item that does not fit there is measured in its best slot.
  protected readonly slot = computed(() => {
    const picked = this.gear.selected()?.slotName;
    const hit = this.slots().find((s) => s.pob_slot === picked) ?? this.slots().find((s) => s.is_recommended) ?? this.slots()[0];
    return hit?.pob_slot ?? picked ?? '';
  });

  protected readonly current = computed(() => this.gear.slots().find((s) => s.slotName === this.slot()) ?? null);
  protected readonly currentBase = computed(() => this.gear.baseName(this.current()?.item?.base));
  protected readonly currentCard = computed(() => {
    const it = this.current()?.item;
    return it ? cardOfEquipped(it) : EMPTY_CARD;
  });

  protected readonly item = computed(() => readItemText(this.raw()));
  protected readonly itemCard = computed(() => {
    const it = this.item();
    return it ? cardOfText(it) : EMPTY_CARD;
  });
  // Art and icon are looked up by the English base.
  private readonly itemBase = computed(() => {
    const en = readItemText(this.lang.translate(this.raw()));
    return { name: en?.name ?? '', base: en?.base || en?.name || '', rarity: en?.rarity ?? '' };
  });
  protected readonly itemImage = computed(() => this.gear.imageOf(this.itemBase()));
  protected readonly itemIcon = computed(() => slotIcon(this.slot(), this.itemBase().base));

  constructor() {
    // Another character, Map/Boss or set: the comparison on screen is worked out again.
    let first = true;
    effect(() => {
      const loaded = this.pob.loadedBuild();
      if (first) {
        first = false;
        return;
      }
      untracked(() => {
        // Another character is loading: the old one's numbers leave the screen.
        this.runSeq++;
        this.result.set(loaded ? this.result() : null);
        if (loaded && readItemText(this.raw())) void this.run();
      });
    });
  }

  async pasteAndRun(): Promise<void> {
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      // Clipboard not available: the text box is still there.
    }
    this.test(text);
  }

  // pickSlot off: an item for sale is compared with the slot it was searched for.
  test(text: string, pickSlot = true): void {
    this.runSeq++;
    const ok = !!readItemText(text);
    this.clipError.set(!ok);
    // Without an item the field is what is left on screen, never an older comparison.
    this.raw.set(ok ? text : '');
    this.result.set(null);
    if (ok) void this.run(pickSlot);
  }

  protected onInput(text: string): void {
    this.raw.set(text);
    this.clipError.set(false);
    this.result.set(null);
    this.runSeq++;
    if (readItemText(text)) void this.run(true);
  }

  // Only an item just sent picks its slot; working it out again leaves the player's choice alone.
  private async run(pickSlot = false): Promise<void> {
    const raw = this.raw().trim();
    if (!raw) return;
    const my = ++this.runSeq;
    const res = await this.pob.evaluateText(raw);
    // A newer item was sent meanwhile: this older answer must not cover it.
    if (my !== this.runSeq) return;
    this.result.set(res.ok ? res.data : null);
    if (!res.ok || !pickSlot) return;
    const picked = this.gear.selected()?.slotName ?? '';
    const best = this.gear.slots().find((s) => s.slotName === res.data.recommended_slot);
    const keep = !best || keepsPickedSlot(picked, this.gear.autoSlot, res.data.slots);
    if (keep) return;
    this.gear.pick(best);
    this.gear.autoSlot = best.slotName;
  }
}
