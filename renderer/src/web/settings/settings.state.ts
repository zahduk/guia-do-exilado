import { Injectable, computed, inject, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { ConfigService, type BoolKey } from '../background/config.service';
import type { AppConfig } from '../background/models';
import { knownSection, type Section } from './settings-sections';

const SECTION_KEY = 'gde.settings.section';

@Injectable()
export class SettingsState {
  private cfg = inject(ConfigService);

  readonly section = signal<Section>(this.savedSection());
  readonly query = signal('');
  readonly searching = computed(() => this.query().trim().length > 0);

  c() {
    return this.cfg.config();
  }

  patchBool<S extends Exclude<keyof AppConfig, 'version'>>(section: S, key: BoolKey<AppConfig[S]>, ev: Event): void {
    this.cfg.patch(section, { [key]: (ev.target as HTMLInputElement).checked } as Partial<AppConfig[S]>);
  }

  go(id: Section): void {
    this.query.set('');
    this.section.set(id);
    try {
      localStorage.setItem(SECTION_KEY, id);
    } catch {
      /* no storage: it just does not remember the section */
    }
  }

  openUrl(url: string): void {
    void bridge.files.openExternal(url);
  }

  private savedSection(): Section {
    try {
      const v = knownSection(/[?&]s=([a-z]+)/.exec(location.hash)?.[1] ?? localStorage.getItem(SECTION_KEY));
      if (v) return v;
    } catch {
      /* ignore */
    }
    return 'interface';
  }
}
