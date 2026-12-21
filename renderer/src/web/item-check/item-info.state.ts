import { Injectable, computed, inject, signal } from '@angular/core';
import { parseItem } from '../../parser/item-parser';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { I18n } from '../i18n/i18n';
import { MapInfoService } from '../map-check/map-info.service';
import { mapVerdict, statTiles } from '../map-check/map-verdict';
import { ItemLangService } from './item-lang.service';

@Injectable()
export class ItemInfoState {
  private i18n = inject(I18n);
  private lang = inject(ItemLangService);
  private maps = inject(MapInfoService);
  private cfg = inject(ConfigService);

  readonly raw = signal('');
  readonly langError = signal('');
  readonly item = computed(() => parseItem(this.lang.translate(this.raw())));
  unsub: (() => void) | null = null;
  ro: ResizeObserver | null = null;

  // Same options as the stash search of the Maps tab.
  private readonly prefs = computed(() => this.maps.searchPrefs());

  readonly mapInfo = computed(() => {
    const it = this.item();
    if (!it || !this.cfg.config().mapInfo.enabled || !this.maps.isMap(it)) return null;
    return this.maps.parse(it, this.prefs().round);
  });

  readonly expanded = signal(false);

  private readonly mapSearch = computed(() => this.maps.searchBy(this.prefs()));

  readonly verdict = computed(() => {
    const mp = this.mapInfo();
    if (!mp) return { key: [], wanted: [], rest: [], missing: [], kind: 'good' as const };
    return mapVerdict(mp, this.maps.profileNow(), this.prefs(), this.mapSearch());
  });

  readonly allWanted = computed(() => this.prefs().all);

  readonly tiles = computed(() => {
    const mp = this.mapInfo();
    return mp ? statTiles(mp, this.maps.profileNow()) : [];
  });

  // good / low / mid / high risk, or "miss": no danger but the search would hide it for lacking what the player wants.
  readonly status = computed(() => {
    const kind = this.verdict().kind;
    return { kind, title: this.mapInfo() ? this.i18n.t('map.st.' + kind + 't') : '' };
  });

  interactive(on: boolean): void {
    bridge.item.interactive(on);
  }
}
