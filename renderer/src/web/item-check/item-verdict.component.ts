import { ChangeDetectionStrategy, Component, Input, computed, inject } from '@angular/core';
import type { MapInfo } from '../../parser/map-parser';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { IconsService } from '../background/icons.service';
import { I18n, TPipe } from '../i18n/i18n';
import { skullsOf } from '../map-check/map-info.service';
import { IconComponent } from '../ui/icon.component';
import { ItemInfoState } from './item-info.state';
import { ItemMapModsComponent } from './item-map-mods.component';

const MIN_TILE_COLS = 4;
// Segment 1 is always lit for listed mods, so 3 skulls fill all 4.
const METER_SLOTS = [1, 2, 3, 4];

const STATE_CHIPS: { key: 'corrupted' | 'sanctified'; icon: string }[] = [
  { key: 'corrupted', icon: 'Vaal Orb' },
  { key: 'sanctified', icon: 'Omen of Sanctification' },
];

@Component({
  selector: 'app-item-verdict',
  host: { style: 'display: contents' },
  imports: [TPipe, IconComponent, ItemMapModsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './item-verdict.component.html',
  styleUrls: ['./shared.scss', './item-verdict.component.scss'],
})
export class ItemVerdictComponent {
  private data = inject(DataService);
  private cfg = inject(ConfigService);
  private icons = inject(IconsService);
  private i18n = inject(I18n);
  protected readonly state = inject(ItemInfoState);
  @Input({ required: true }) mp!: MapInfo;

  protected readonly meterSlots = METER_SLOTS;

  constructor() {
    void this.icons.load();
  }

  protected wayName(): string {
    return this.data.gameName('Waystone', 'items');
  }

  protected readonly chips = computed(() => {
    const mp = this.state.mapInfo();
    if (!mp) return [];
    return STATE_CHIPS.filter((c) => mp[c.key]).map((c) => ({
      key: c.key,
      src: this.icons.get(c.icon),
      label: this.data.term(c.key, true),
    }));
  });

  protected readonly stats = computed(() => this.state.tiles().map((x) => ({ label: this.data.term(x.term), value: x.value, ok: x.ok })));

  // Four columns as before; more only when starred properties need them.
  protected readonly statCols = computed(() => `repeat(${Math.max(MIN_TILE_COLS, this.stats().length)}, minmax(0, 1fr))`);

  protected skulls(rank: number): number {
    return skullsOf(rank);
  }

  protected stars(n: number): string {
    return '★'.repeat(Math.max(0, Math.min(3, n)));
  }

  protected readonly profiles = computed(() => {
    const mi = this.cfg.config().mapInfo;
    // The default risk profile is stored as 'Padrão'.
    const risk = mi.profile || 'Padrão';
    return { risk: risk === 'Padrão' ? this.i18n.t('map.profile.default') : risk, farm: mi.farmProfile || 'Currency' };
  });
}
