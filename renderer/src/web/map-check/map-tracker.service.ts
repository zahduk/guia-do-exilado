import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { LogWatcherService } from '../background/log-watcher.service';
import { MAX_STEP_MS, isInsideMap, runWithoutMapId } from './session-core';

export interface AtlasMap {
  id: string;
  name: string;
  boss: string | null;
  // Other area ids of the same map.
  aliases?: string[];
}

export interface MapRun {
  mapId: string;
  seed: string | null;
  level: number;
  at: number;
  // Sum of the trips to the same instance.
  secs: number;
  /** Part of `secs` without the time away from the keyboard. */
  played?: number;
  deaths: number;
}

// "NewPatchMap" -> "New Patch Map".
function nameOfId(id: string): string {
  return id
    .replaceAll('_', ' ')
    .replace(/([a-z])(?=[A-Z\d])/g, '$1 ')
    .replace(/(^| )[a-z]/g, (c) => c.toUpperCase())
    .trim();
}

const KEY = 'gde.maptracker.v1';
// The visit in progress, on its own: closing the app inside a map must not lose it.
const TRIP_KEY = 'gde.maptracker.trip.v1';
const MAX_RUNS = 2000;
/** Longer with no play is not time in the map: closing the game inside it logs nothing until it is opened again. */
const MAX_AWAY_MS = 60 * 60 * 1000;

const withTime = (run: MapRun, secs: number, played: number): MapRun => ({ ...run, secs: run.secs + secs, played: (run.played ?? run.secs) + played });

// Only from Client.txt ("Generating level ...", "has been slain"); reads neither the screen nor the game.
@Injectable({ providedIn: 'root' })
export class MapTrackerService {
  private log = inject(LogWatcherService);

  readonly maps = signal<AtlasMap[]>([]);
  // Campsites, merchants and other areas whose id says map but are not a run: how these ids begin.
  private notRuns: readonly string[] = [];
  private readonly byId = computed(() => new Map(this.maps().flatMap((m) => [m.id, ...(m.aliases ?? [])].map((id) => [id, m] as const))));

  readonly runs = signal<MapRun[]>(this.withSavedTrip(this.load()));
  readonly current = signal<AtlasMap | null>(null);

  // Runs taken out by a clear: an open session still counts them.
  readonly cleared$ = new Subject<MapRun[]>();

  // Time not in the run yet (`ms`, and `playedMs` without the time away), counted up to `since`.
  private open: { run: MapRun; since: number; ms: number; playedMs: number } | null = null;
  // Last run before a clear: going back to that instance is still the same map.
  private lastCleared: MapRun | null = null;

  constructor() {
    void fetch('data/atlas-maps.json')
      .then((r) => r.json())
      .then((d: { maps: AtlasMap[]; notRuns: string[] }) => {
        this.notRuns = d.notRuns;
        this.maps.set(d.maps);
        // Runs saved under an id that is now another name of the same map, or before the app knew the map.
        this.runs.update((l) => l.map((r) => ({ ...r, mapId: this.byId().get(r.mapId.toLowerCase())?.id ?? r.mapId })));
      })
      .catch(() => undefined);

    effect(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(this.runs().slice(-MAX_RUNS)));
      } catch {
        /* no space left: carries on without saving */
      }
    });

    this.log.areaEntered$.subscribe((ev) => this.onArea(ev.areaId, ev.areaLevel, ev.seed));
    this.log.death$.subscribe(() => this.onDeath());
    // Character selection (or the game opening again): the player is no longer in the map.
    this.log.login$.subscribe(() => {
      this.closeOpen();
      this.current.set(null);
    });
  }

  /** Only a map the app has in its list. */
  listed(mapId: string): AtlasMap | undefined {
    return this.byId().get(mapId.toLowerCase());
  }

  // A map newer than the app's list is a run too: it keeps the id as the game writes it, which also gives it a readable name.
  // Undefined = not a run, or the list is still loading.
  find(mapId: string): AtlasMap | undefined {
    const id = mapId.toLowerCase();
    const known = this.listed(id);
    if (known || !this.maps().length || this.notRuns.some((start) => id.startsWith(start))) return known;
    return { id: mapId, name: nameOfId(mapId), boss: null };
  }

  private load(): MapRun[] {
    try {
      const raw = localStorage.getItem(KEY);
      const list: unknown = raw ? JSON.parse(raw) : [];
      // A damaged value must not stop the Maps and sessions screen from opening.
      if (!Array.isArray(list)) return [];
      return list
        .filter((r): r is MapRun => !!r && typeof r === 'object' && typeof r.mapId === 'string' && typeof r.secs === 'number')
        .map((r) => ({ ...r, level: Number(r.level) || 0, at: Number(r.at) || 0, deaths: Number(r.deaths) || 0, played: typeof r.played === 'number' ? r.played : undefined }));
    } catch {
      return [];
    }
  }

  private withSavedTrip(list: MapRun[]): MapRun[] {
    const last = list.at(-1);
    try {
      const t = JSON.parse(localStorage.getItem(TRIP_KEY) ?? 'null') as { mapId?: string; at?: number; secs?: number; played?: number } | null;
      const secs = Math.round(Number(t?.secs));
      if (!last || !t || t.mapId !== last.mapId || t.at !== last.at || !(secs > 0)) return list;
      this.storeTrip(null);
      return [...list.slice(0, -1), withTime(last, secs, Number(t.played ?? secs) || 0)];
    } catch {
      return list;
    }
  }

  // Called on every second of play.
  play(now: number): void {
    const o = this.open;
    if (!o || now <= o.since) return;
    const gap = now - o.since;
    if (gap <= MAX_AWAY_MS) o.ms += gap;
    o.playedMs += Math.min(gap, MAX_STEP_MS);
    o.since = now;
  }

  // Called every few seconds of play.
  saveTrip(): void {
    if (!this.open) return;
    const { run, ms, playedMs } = this.open;
    this.storeTrip({ mapId: run.mapId, at: run.at, secs: Math.round(ms / 1000), played: Math.round(playedMs / 1000) });
  }

  private storeTrip(trip: { mapId: string; at: number; secs: number; played: number } | null): void {
    try {
      localStorage.setItem(TRIP_KEY, JSON.stringify(trip));
    } catch {
      /* no space left: carries on without saving */
    }
  }

  // The boss-only variant ("_noboss") counts as the same map.
  private mapKey(areaId: string): string | null {
    const special = runWithoutMapId(areaId);
    if (special) return special;
    return /^map/i.test(areaId) ? areaId.slice(3).replace(/_noboss$/i, '') : null;
  }

  private onArea(areaId: string, level: number, seed: string | null): void {
    if (this.open && isInsideMap(areaId)) return;
    this.closeOpen();
    const key = this.mapKey(areaId);
    const map = key ? this.find(key) : undefined;
    this.current.set(map ?? null);
    if (!map) return;
    const now = Date.now();
    // Went back to the same instance (portal): continues the previous run.
    const last = this.runs()[this.runs().length - 1];
    if (last && seed && last.seed === seed && last.mapId === map.id) {
      this.open = { run: last, since: now, ms: 0, playedMs: 0 };
      return;
    }
    const before = this.lastCleared;
    this.lastCleared = null;
    const at = before && seed && before.seed === seed && before.mapId === map.id ? before.at : now;
    const run: MapRun = { mapId: map.id, seed, level, at, secs: 0, deaths: 0 };
    this.runs.update((l) => [...l, run]);
    this.open = { run, since: now, ms: 0, playedMs: 0 };
  }

  // App opened with the player already in this area. False while the map list is still loading.
  resume(areaId: string, level: number, seed: string | null): boolean {
    if (!this.maps().length) return false;
    this.onArea(areaId, level, seed);
    return true;
  }

  // The session ended but the player may still be in the map: its time so far is saved and the trip goes on.
  settle(until: number): void {
    if (!this.open) return;
    this.play(until);
    const { run, since, ms, playedMs } = this.open;
    const next = withTime(run, Math.round(ms / 1000), Math.round(playedMs / 1000));
    this.replace(run, next);
    this.open = { run: next, since, ms: 0, playedMs: 0 };
    // Already in the run. If the app closes now the time away is left out; if the player comes back it still counts.
    this.storeTrip(null);
  }

  // Game closed inside a map: the log says nothing more, so the trip ends now.
  flush(): void {
    this.closeOpen();
    this.current.set(null);
  }

  private closeOpen(): void {
    this.settle(Date.now());
    if (this.open) this.storeTrip(null);
    this.open = null;
  }

  private onDeath(): void {
    if (!this.open) return;
    const { run } = this.open;
    const next = { ...run, deaths: run.deaths + 1 };
    this.replace(run, next);
    this.open.run = next;
  }

  private replace(old: MapRun, next: MapRun): void {
    this.runs.update((l) => l.map((r) => (r === old ? next : r)));
  }

  // The map in progress goes on from zero, with the same start.
  clear(): void {
    const removed = this.runs();
    if (this.open) {
      const { run } = this.open;
      const fresh = run.secs ? { ...run, secs: 0, played: 0, deaths: 0 } : run;
      this.open = { ...this.open, run: fresh };
      this.runs.set([fresh]);
    } else {
      this.lastCleared = removed[removed.length - 1] ?? null;
      this.runs.set([]);
    }
    this.cleared$.next(removed);
  }
}
