import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { CLASS_ICON } from './regex';
import { RegexState } from './regex.state';
import { MOVE_SPEED_NAME, VENDOR_GROUPS } from './vendor-regex';

type LibSection = 'all' | 'suggested' | 'essentials' | 'class' | 'favs';

const SECTION_ICON: Record<string, string> = { suggested: 'bolt', essentials: 'spark', class: 'swords', favs: 'star' };

@Component({
  selector: 'app-regex-library',
  host: { style: 'display: contents' },
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './regex-library.component.html',
  styleUrls: ['./regex-common.scss', './regex-library.component.scss'],
})
export class RegexLibraryComponent {
  protected readonly state = inject(RegexState);

  protected readonly filters: readonly LibSection[] = ['favs', 'all', 'suggested', 'essentials', 'class'];

  private subtitle(sel: { mods?: string[]; moveSpeed?: number }): string {
    const mods = VENDOR_GROUPS.flatMap((g) => g.options.filter((o) => sel.mods?.includes(g.id + ':' + o.id)).map((o) => this.state.label(o).main));
    if (sel.moveSpeed) mods.unshift(this.state.label(MOVE_SPEED_NAME).main);
    return mods.join(' · ');
  }

  protected readonly sections = computed(() => {
    const sec = this.state.libSection();
    const suggested = this.state
      .dynamicItems()
      .map((e) => ({ ...e, section: 'suggested', icon: e.icon, sub: this.subtitle(e.sel) }));
    const items = this.state.libItems().map((e) => ({
      ...e,
      icon: (e.section === 'class' && CLASS_ICON[e.sel.classes?.[0] ?? '']) || e.icon,
      sub: this.subtitle(e.sel),
    }));
    const ids: readonly LibSection[] = sec === 'all' ? ['suggested', 'essentials', 'class'] : [sec];
    return ids
      .map((id) => ({
        id,
        icon: SECTION_ICON[id],
        items:
          id === 'suggested'
            ? suggested
            : sec === 'all'
              ? items.filter((e) => e.section === id)
              : id === 'favs'
                ? [...items, ...suggested.filter((e) => e.fav && !items.some((x) => x.text === e.text))]
                : items,
      }))
      .filter((s) => s.items.length);
  });
}
