// Shared state of the Settings screen: the open section and what every section uses.
import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';

export type Section = 'appearance' | 'game' | 'hotkeys' | 'overlays' | 'item' | 'price' | 'obs' | 'behavior' | 'version' | 'about';
const SECTION_KEY = 'gde.settings.section';

export const SECTIONS: { id: Section; icon: string }[] = [
  { id: 'appearance', icon: 'globe' },
  { id: 'game', icon: 'gamepad' },
  { id: 'hotkeys', icon: 'keyboard' },
  { id: 'overlays', icon: 'layers' },
  { id: 'item', icon: 'copy' },
  { id: 'price', icon: 'diamond' },
  { id: 'obs', icon: 'broadcast' },
  { id: 'behavior', icon: 'window' },
  { id: 'version', icon: 'download' },
  { id: 'about', icon: 'info' },
];

@Injectable()
export class SettingsState {
  private cfg = inject(ConfigService);
  private router = inject(Router);

  readonly section = signal<Section>(this.savedSection());

  c() {
    return this.cfg.config();
  }

  patchBool(section: 'updates' | 'window' | 'hud' | 'itemInfo' | 'mapInfo' | 'price' | 'pob', key: string, ev: Event): void {
    this.cfg.patch(section, { [key]: (ev.target as HTMLInputElement).checked } as never);
  }

  go(id: Section): void {
    this.section.set(id);
    try {
      localStorage.setItem(SECTION_KEY, id);
    } catch {
      /* no storage: it just does not remember the section */
    }
  }

  /** Opens another tab (e.g. Campaign › Settings). */
  open(path: string, tab?: string): void {
    void this.router.navigateByUrl(tab ? `${path}?tab=${tab}` : path);
  }

  openUrl(url: string): void {
    void bridge.files.openExternal(url);
  }

  private savedSection(): Section {
    try {
      const v = (/[?&]s=([a-z]+)/.exec(location.hash)?.[1] ?? localStorage.getItem(SECTION_KEY)) as Section | null;
      if (v && SECTIONS.some((s) => s.id === v)) return v;
    } catch {
      /* ignore */
    }
    return 'appearance';
  }
}
