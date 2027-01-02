import { Injectable, Injector, computed, effect, inject, signal } from '@angular/core';
import type { DiscordStatus } from '../../../../ipc/types';
import { I18n } from '../i18n/i18n';
import { areaKind, runWithoutMapId } from '../map-check/session-core';
import { MapTrackerService } from '../map-check/map-tracker.service';
import { bridge } from './bridge';
import { ConfigService } from './config.service';
import { DataService } from './data.service';
import { buildPresence, findHero, type PresenceInput } from './discord-presence';
import { LogWatcherService } from './log-watcher.service';

// The main window knows who is playing and where; this hands the profile text to the main process.
@Injectable({ providedIn: 'root' })
export class DiscordPresenceService {
  private cfg = inject(ConfigService);
  private data = inject(DataService);
  private i18n = inject(I18n);
  private log = inject(LogWatcherService);
  private maps = inject(MapTrackerService);
  private injector = inject(Injector);

  readonly status = signal<DiscordStatus>({ connected: false });

  // Compared as text: the same profile is not sent twice.
  private readonly payload = computed(() => JSON.stringify(this.presence()));

  init(): void {
    void bridge.discord.status().then((s) => this.status.set(s));
    bridge.discord.onStatus((s) => this.status.set(s));
    effect(() => bridge.discord.setPresence(JSON.parse(this.payload())), { injector: this.injector });
  }

  private presence() {
    // Off, or no game running: nothing about the character even reaches the main process.
    if (!this.cfg.config().discord.presence || this.log.env().gameMissing || !this.data.loaded()) return null;
    const sure = this.log.sure();
    const written = sure ? this.log.className() : '';
    const hero = findHero(this.data.heroes(), written);
    const name = (en: string) => this.data.gameName(en, 'classes');
    const className = hero ? name(hero.ascendancy || hero.base) : written;
    const classLabel = hero?.ascendancy ? `${className} (${name(hero.base)})` : className;
    return buildPresence(
      {
        atLogin: this.log.atLogin(),
        character: sure ? this.log.character() : '',
        level: sure ? this.log.level() : null,
        away: this.log.away(),
        className,
        classLabel,
        classArt: hero?.ascendancy || hero?.base || '',
        area: this.area(),
      },
      (key, params) => this.i18n.t(key, params),
    );
  }

  private area(): PresenceInput['area'] {
    const id = this.log.areaId();
    if (!id) return null;
    const kind = areaKind(id);
    const known = this.data.area(id);
    // Maps are not in areas.json; inside a map's side area the map stays the one shown.
    const key = runWithoutMapId(id) ?? (id.startsWith('map') ? id.slice(3).replace(/_noboss$/, '') : id);
    const map = known ? undefined : (this.maps.listed(key) ?? this.maps.listed(this.maps.current()?.id ?? ''));
    // An unknown area never shows its internal ID.
    const listed = known ? this.data.areaName(id) : map && kind !== 'hideout' ? this.data.gameName(map.name, 'areas') : '';
    // What the game called the loaded area covers hideouts and areas newer than the app's lists.
    const name = listed || this.log.sceneName();
    return { kind, name, level: this.log.areaLevel(), act: /^g\d_/.test(id) ? this.data.actOf(id) : null };
  }
}
