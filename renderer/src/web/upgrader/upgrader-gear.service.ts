import { Injectable, computed, inject, resource } from '@angular/core';
import { bridge } from '../background/bridge';
import { DataService } from '../background/data.service';
import { PobService } from '../background/pob.service';
import type { ArtItem } from '../builds/follow/follow-art-lookup';
import { FollowArtService } from '../builds/follow/follow-art.service';
import { fallbackIcon, slotKind } from '../builds/follow/follow-doll-layout';
import { FollowItemTips } from '../builds/follow/follow-item-tip.service';
import { slotLabel } from '../compare/compare-text';
import { I18n } from '../i18n/i18n';
import { isWeaponSlot, weaponSets } from '../builds/follow/weapon-sets';
import { gearSlots, pobSlotName, type GearSlot } from './gear-slots';
import { PobUpgradeStore, type SearchedSlot } from './pob-upgrade.store';
import { UpgradeSearchService } from './upgrade-search.service';

// What the pasted character wears, and the slot picked in the Upgrader (one for its three tabs).
@Injectable({ providedIn: 'root' })
export class UpgraderGearService {
  private readonly pob = inject(PobService);
  private readonly store = inject(PobUpgradeStore);
  private readonly search = inject(UpgradeSearchService);
  private readonly art = inject(FollowArtService);
  private readonly tips = inject(FollowItemTips);
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);

  // The sets PoB2 really has on: a loadout changes both.
  readonly itemSetId = computed(() => String(this.pob.activeProfile()?.itemSetId || this.pob.presets()?.item_sets?.active_id || ''));
  readonly treeSetId = computed(() =>
    String(this.pob.presets()?.tree_sets?.tree_sets?.find((s) => s.active)?.id || this.pob.activeProfile()?.treeSetId || ''),
  );

  // Compared by content: other settings being saved do not read the character again.
  private readonly stageParams = computed(
    () => (this.pob.activeProfile() ? { at: this.store.pastedAt(), items: this.itemSetId(), tree: this.treeSetId() } : undefined),
    { equal: (a, b) => a?.at === b?.at && a?.items === b?.items && a?.tree === b?.tree },
  );
  private readonly stage = resource({
    params: () => this.stageParams(),
    loader: ({ params }) => bridge.character.stage(params.items, params.tree).catch(() => null),
  });
  // Slot nobody clicked: the first one shown, or the one picked for the last item compared.
  autoSlot = 'Weapon 1';
  readonly loading = computed(() => this.stage.isLoading());
  private readonly worn = computed(() => (this.stage.hasValue() ? this.stage.value() : null));
  readonly slots = computed(() => gearSlots(this.worn(), this.search.meta()?.slots, this.pob.weaponSet()));
  readonly weaponSets = computed(() => weaponSets(this.worn()));
  readonly jewels = computed(() => this.slots().filter((s) => s.kind === 'jewel'));
  readonly selected = computed(() => this.slots().find((s) => s.key === this.search.selectedKey()) ?? null);

  loadArt(): void {
    this.art.load();
  }

  pick(s: GearSlot): void {
    this.pickSlot(s.slotName, s.nodeId);
  }

  pickSlot(slotName: string, nodeId: number | null): void {
    this.autoSlot = '';
    this.search.pickSlot(slotName, nodeId);
  }

  // The last search was of that slot, against what is worn there.
  showResult(of: SearchedSlot): void {
    this.pickSlot(of.slotName, of.nodeId);
    this.search.clearTempBaseline();
  }

  // From another screen: that slot, with the weapon set it was seen in (0 = the build has one only).
  open(slot: string, weaponSet: number): void {
    this.autoSlot = '';
    this.search.pickSlot(pobSlotName(slot), null);
    this.search.clearTempBaseline();
    // Armour seen with the build's own weapons is measured with them again.
    if (weaponSet && (isWeaponSlot(slot) || this.pob.isOwnWeaponSet(weaponSet))) void this.pob.useWeaponSet(weaponSet);
  }

  label(s: GearSlot): string {
    if (s.kind === 'jewel') return this.i18n.t('upg.jewel', { n: this.jewels().findIndex((j) => j.key === s.key) + 1 });
    return slotLabel(this.i18n, s.slotName);
  }

  image(s: GearSlot): string {
    return s.item ? this.imageOf(s.item) : '';
  }

  // English names.
  imageOf(item: ArtItem): string {
    return item.name || item.base ? this.art.itemIcon(item) : '';
  }

  baseImage(base: string): string {
    return this.imageOf({ name: base, base, rarity: 'rare' });
  }

  icon(s: GearSlot): string {
    if (s.kind === 'jewel') return 'gem';
    const kind = slotKind(s.slot);
    return fallbackIcon(s.item ?? { name: '', base: '' }, kind);
  }

  baseName(base: string | undefined): string {
    return base ? this.data.gameName(base, 'bases') : '';
  }

  name(s: GearSlot): string {
    return s.item ? this.tips.name(s.item) : this.i18n.t('upg.empty');
  }
}
