import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, inject, input, linkedSignal, output, viewChild } from '@angular/core';
import type { FollowItem, FollowStage } from '../../../../../ipc/models';
import { NgTemplateOutlet } from '@angular/common';
import { ItemSocketsComponent } from '../../ui/item-sockets.component';
import { TPipe } from '../../i18n/i18n';
import { IconComponent } from '../../ui/icon.component';
import { placeTip } from '../../ui/tip-place';
import { FollowArtService } from './follow-art.service';
import { FollowItemTips, followRarity } from './follow-item-tip.service';
import { ItemBoxComponent } from '../../price-check/trade/item-box.component';
import { changedSlots, DOLL_AREA, FLASK_SLOTS, LEFT_SLOTS, RIGHT_SLOTS, fallbackIcon, labelOf, slotKind } from './follow-doll-layout';

interface SlotView {
  slot: string;
  area: string;
  label: string;
  icon: string;
  fallback: string;
  item: FollowItem;
  rarity: string;
  // Game-language name, or "Rare item" and the like when the source gave none.
  name: string;
  isNew: boolean;
  charm: boolean;
  // Text key of why it can't be picked; '' when it can.
  locked: string;
}

interface EmptySlot {
  slot: string;
  area: string;
  label: string;
  charm: boolean;
}

interface TipView {
  slot: string;
  left: number;
  top: number;
  // Slot box, to flip the tip to the other side or clamp it once its size is known.
  anchor: { left: number; right: number; top: number };
}

const TIP_GAP = 10;

type DollSlot = { empty: false; view: SlotView } | ({ empty: true } & EmptySlot);

@Component({
  selector: 'app-follow-doll',
  imports: [TPipe, IconComponent, NgTemplateOutlet, ItemBoxComponent, ItemSocketsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './follow-doll.component.html',
  styleUrls: ['./follow-box.scss', './follow-doll.component.scss'],
})
export class FollowDollComponent {
  private readonly art = inject(FollowArtService);
  private readonly tips = inject(FollowItemTips);
  private readonly tipEl = viewChild<ElementRef<HTMLElement>>('tipEl');
  readonly stage = input.required<FollowStage>();
  readonly prev = input<FollowStage | null>(null);
  readonly title = input('');
  // What a click on an item does: opens a menu beside it (My character, right click too; the slot with the menu open keeps its highlight) or picks it (Craft).
  readonly action = input<'' | 'menu' | 'pick'>('');
  // Text key of why an item can't be picked; '' when it can.
  readonly locked = input<(item: FollowItem) => string>(() => '');
  readonly opened = input('');
  readonly picked = output<{ item: FollowItem; button: HTMLElement }>();
  // Like the game: the item box shows while the mouse (or keyboard focus) is on the slot.
  // A stage without that slot drops it: the removed slot never gets its mouseleave.
  protected readonly tip = linkedSignal<FollowStage, TipView | null>({
    source: this.stage,
    computation: (stage, prev) => (prev?.value && stage.items.some((i) => i.slot === prev.value?.slot) ? prev.value : null),
  });
  // Looked up in the current stage, so a stage change under the mouse never shows the old item.
  protected readonly tipView = computed(() => {
    const slot = this.tip()?.slot;
    return (slot && this.views().find((v) => v.slot === slot)) || null;
  });
  // Drawn by the same box as the price check eye.
  protected readonly tipItem = computed(() => {
    const view = this.tipView();
    return view ? this.tips.tip(view.item) : null;
  });
  protected readonly hint = computed(() => ({ '': 'follow.items.hint', menu: 'follow.items.hintMenu', pick: 'follow.items.hintPick' })[this.action()]);

  private readonly views = computed<SlotView[]>(() => {
    const changed = changedSlots(this.prev(), this.stage());
    return this.stage().items.map((item) => {
      const kind = slotKind(item.slot);
      return {
        slot: item.slot,
        area: DOLL_AREA[item.slot] ?? '',
        label: labelOf(kind),
        icon: this.art.itemIcon(item),
        fallback: fallbackIcon(item, kind),
        item,
        rarity: followRarity(item),
        name: this.tips.name(item),
        isNew: changed.has(item.slot),
        charm: kind === 'charm',
        locked: this.locked()(item),
      };
    });
  });

  // Every equipment slot keeps its place, like the game inventory; missing ones show empty.
  protected readonly doll = computed<DollSlot[]>(() => {
    const bySlot = new Map(this.views().map((v) => [v.slot, v]));
    return Object.entries(DOLL_AREA).map(([slot, area]): DollSlot => {
      const view = bySlot.get(slot);
      return view ? { empty: false, view } : { empty: true, slot, area, label: labelOf(slot), charm: false };
    });
  });

  // Flasks always show their two places; charms and anything else only when the build has them.
  protected readonly belt = computed<DollSlot[]>(() => {
    const rest = this.views().filter((v) => !v.area);
    const flasks = FLASK_SLOTS.map((slot): DollSlot => {
      const view = rest.find((v) => v.slot === slot);
      return view ? { empty: false, view } : { empty: true, slot, area: '', label: labelOf('flask'), charm: false };
    });
    const others = rest.filter((v) => !FLASK_SLOTS.includes(v.slot)).map((view): DollSlot => ({ empty: false, view }));
    return [...flasks, ...others];
  });

  // Each side in its own order; rank = place in the single list of a narrower panel (gear in the doll order, then flasks and charms).
  private readonly list = computed(() => {
    const order = Object.keys(DOLL_AREA);
    const at = (s: string) => (order.includes(s) ? order.indexOf(s) : order.length);
    const sorted = [...this.views()].sort((a, b) => at(a.slot) - at(b.slot));
    return sorted.map((view, rank) => ({ view, rank }));
  });
  private side(slots: readonly string[], others: boolean) {
    const pos = (s: string) => (slots.includes(s) ? slots.indexOf(s) : slots.length);
    return this.list()
      .filter((r) => slots.includes(r.view.slot) || (others && !LEFT_SLOTS.includes(r.view.slot)))
      .sort((a, b) => pos(a.view.slot) - pos(b.view.slot) || a.rank - b.rank);
  }
  protected readonly left = computed(() => this.side(LEFT_SLOTS, false));
  protected readonly right = computed(() => this.side(RIGHT_SLOTS, true));
  protected readonly newCount = computed(() => this.views().filter((v) => v.isNew).length);

  constructor() {
    this.art.load();
    // Once the box is drawn its size is known: keep it beside the slot and inside the window.
    afterRenderEffect(() => {
      const t = this.tip();
      const el = this.tipEl()?.nativeElement;
      if (!t || !el) return;
      const { left, top } = placeTip(el, t.anchor, TIP_GAP);
      if (left !== t.left || top !== t.top) this.tip.set({ ...t, left, top });
    });
  }

  protected pick(view: SlotView, ev: Event): void {
    if (!this.action() || view.locked) return;
    this.hideTip();
    this.picked.emit({ item: view.item, button: ev.currentTarget as HTMLElement });
  }

  protected onRightClick(view: SlotView, ev: Event): void {
    if (this.action() !== 'menu') return;
    ev.preventDefault();
    this.pick(view, ev);
  }

  protected showTip(view: SlotView, ev: Event): void {
    if (this.opened()) return;
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const anchor = { left: r.left, right: r.right, top: r.top };
    this.tip.set({ slot: view.slot, left: r.right + TIP_GAP, top: r.top, anchor });
  }

  protected hideTip(): void {
    this.tip.set(null);
  }
}
