import { ChangeDetectionStrategy, Component, computed, inject, resource } from '@angular/core';
import { modifiersPage } from '../../parser/item-parser';
import { ConfigService } from '../background/config.service';
import { TPipe } from '../i18n/i18n';
import { ItemInfoState } from './item-info.state';
import { classTiers, craftSlug } from './mod-tiers-data';
import { tierView } from './item-tiers-view';
import { tierCountKey } from './mod-tiers';

// Tier and roll bar per modifier on the item card (CapsLock).
@Component({
  selector: 'app-item-tiers',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './item-tiers.component.html',
  styleUrl: './item-tiers.component.scss',
})
export class ItemTiersComponent {
  private cfg = inject(ConfigService);
  protected readonly state = inject(ItemInfoState);

  private readonly slug = computed(() => {
    const it = this.state.item();
    return it && this.cfg.config().itemInfo.tiers !== false ? craftSlug(modifiersPage(it)) : '';
  });
  private readonly index = resource({ params: () => this.slug() || undefined, loader: ({ params }) => classTiers(params) });

  protected readonly view = computed(() => {
    const it = this.state.item();
    if (!it || this.cfg.config().itemInfo.tiers === false) return null;
    const v = tierView(it, this.state.raw(), this.index.value() ?? null);
    return v.rows.length ? v : null;
  });

  protected ofKey(tiers: number | null): string {
    return tierCountKey('tiers.of', tiers);
  }

  protected pct(roll: number): number {
    return Math.round(roll * 100);
  }
}
