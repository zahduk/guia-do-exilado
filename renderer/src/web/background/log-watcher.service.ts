import { Injectable, computed, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { MAP_LEVEL } from '../leveling/campaign-fit';
import { bridge } from './bridge';
import { acceptLevel, outOfPlace } from './character-pick';
import { ConfigService } from './config.service';
import { shownLogStatus, type LogStatus } from './log-status';
import type { EnvInfo, LogAreaEvent, LogEvent, LogLevelEvent } from './models';

const LEVEL_KEY = 'gde.lastLevel';

interface SavedLevel {
  character: string;
  className: string;
  level: number;
  // Earlier level lines of another name do not undo it.
  at?: number;
}

function readSavedLevel(): SavedLevel | null {
  try {
    const v = JSON.parse(localStorage.getItem(LEVEL_KEY) ?? 'null') as Partial<SavedLevel> | null;
    if (!v || typeof v.character !== 'string' || !v.character || typeof v.level !== 'number') return null;
    if (!Number.isInteger(v.level) || v.level < 1 || v.level > 100) return null;
    return { character: v.character, className: typeof v.className === 'string' ? v.className : '', level: v.level, at: typeof v.at === 'number' ? v.at : 0 };
  } catch {
    return null;
  }
}

@Injectable({ providedIn: 'root' })
export class LogWatcherService {
  readonly areaId = signal<string | null>(null);
  readonly areaLevel = signal<number | null>(null);
  readonly areaSeed = signal<string | null>(null);
  // Login or character selection screen: the area above is the one left behind.
  readonly atLogin = signal(false);
  readonly away = signal(false);
  // Only the name set by the player is certain: the log cannot tell a friend being carried from a new character.
  readonly sure = computed(() => {
    const wanted = this.cfg.config().log.character?.trim().toLowerCase();
    return !!wanted && wanted === this.character().toLowerCase();
  });
  // The area's name as the game wrote it once it loaded ('' until then): the only source of a hideout's name.
  readonly sceneName = signal('');
  readonly character = signal<string>('');
  readonly className = signal<string>('');
  readonly level = signal<number | null>(null);
  readonly file = signal<string | null>(null);
  readonly status = signal<LogStatus>('waiting');
  readonly env = signal<EnvInfo>({ focusDetection: false, poeFocused: true, appFocused: true, idleSec: 0 });
  readonly shownStatus = computed(() => shownLogStatus(this.status(), this.env().gameMissing));

  // Live only (excludes the initial history read).
  readonly areaEntered$ = new Subject<LogAreaEvent>();
  readonly levelUp$ = new Subject<LogLevelEvent>();
  // Before `levelUp$`, and also from the history read: the campaign changes hands first.
  readonly ownLevel$ = new Subject<LogLevelEvent>();
  readonly area$ = new Subject<LogAreaEvent>();
  readonly login$ = new Subject<void>();
  // The next area is the respawn, not a route advance.
  readonly death$ = new Subject<void>();
  // The area finished loading.
  readonly sceneLoaded$ = new Subject<void>();

  private started = false;
  private seeded = false;
  // When the character shown last changed or leveled.
  private shownAt = 0;
  // The session (see character-pick): from a login line, or the app opening, to the next one.
  private leveled = false;
  private picked = false;
  private inARow = { name: '', times: 0 };
  rankOf: (name: string) => number = () => 0;
  // Seen leveling here before: the player's other character, or a friend from an older session (they cannot be told apart).
  isKnown: (name: string) => boolean = () => false;
  // Known and never seen as a visitor.
  isOwn: (name: string) => boolean = () => false;
  // Someone else leveled after the one playing did: a friend.
  onOther: (name: string) => void = () => undefined;
  // The endgame town was seen since the login: who plays has finished the campaign.
  endgameTown = false;
  private cfg = inject(ConfigService);

  start(): void {
    if (this.started) return;
    this.started = true;
    this.seedLevel();
    bridge.log.onEvent((ev) => this.handle(ev));
    bridge.env.onUpdate((env) => this.env.set(env));
    void bridge.log.restart().then((s) => {
      this.file.set(s.file);
      if (!bridge.isElectron) this.status.set('waiting');
    });
  }

  private handle(ev: LogEvent): void {
    switch (ev.type) {
      case 'status':
        this.file.set(ev.file);
        this.status.set(ev.ok ? 'ok' : ev.error === 'not-found' ? 'not-found' : 'error');
        break;
      case 'area':
        this.atLogin.set(false);
        this.away.set(false);
        this.sceneName.set('');
        this.areaId.set(ev.areaId);
        this.areaLevel.set(ev.areaLevel);
        if (/^g_endgame_town/i.test(ev.areaId)) this.endgameTown = true;
        this.areaSeed.set(ev.seed);
        this.area$.next(ev);
        if (!ev.initial) this.areaEntered$.next(ev);
        break;
      case 'level':
        if (!this.pickLevel(ev)) {
          if (!ev.initial && this.leveled) this.onOther(ev.character);
          break;
        }
        this.seeded = false;
        if (ev.character !== this.character()) this.newSession(false);
        if (!ev.initial) this.leveled = true;
        this.show(ev);
        this.ownLevel$.next(ev);
        if (!ev.initial) this.levelUp$.next(ev);
        break;
      case 'scene':
        if (ev.initial) break;
        if (!this.sceneName()) this.sceneName.set(ev.name);
        this.sceneLoaded$.next();
        break;
      case 'away':
      case 'back':
        if (!ev.initial) this.away.set(ev.type === 'away');
        break;
      case 'death':
        // Ignores deaths of other characters (party) once we know which one is ours.
        if (!ev.initial && this.isOwnDeath(ev.character)) this.death$.next();
        break;
      case 'login':
        this.endgameTown = false;
        this.atLogin.set(true);
        this.away.set(false);
        this.newSession(false);
        this.login$.next();
        break;
    }
  }

  // The player chose who is playing; the log is still open to another one.
  // `playing` = the one that leveled before the choice: a single level-up more takes the place back.
  follow(c: { character: string; className: string; level: number | null }, s: { leveled: boolean; playing: string }): void {
    this.seeded = false;
    this.newSession(true);
    this.leveled = s.leveled;
    if (s.playing) this.inARow = { name: s.playing, times: 1 };
    this.show(c);
  }

  // `now` = false: not a new choice, so what the log says since the last one still counts.
  show(c: { character: string; className: string; level: number | null }, now = true): void {
    this.character.set(c.character);
    this.className.set(c.className);
    this.level.set(c.level);
    if (now) this.shownAt = Date.now();
    if (c.level != null) this.saveLevel({ character: c.character, className: c.className, level: c.level });
  }

  // Before the first level-up of the session the character shown is a guess. A name the app does not know may be the
  // player's only in the campaign: with the app just opened, or where a new character starts.
  private isOwnDeath(name: string): boolean {
    if (!this.character() || name === this.character()) return true;
    if (this.leveled || this.picked) return false;
    return this.seeded ? this.isKnown(name) || (this.areaLevel() ?? 0) < MAP_LEVEL : this.isOwn(name) || this.areaId() === 'g1_1';
  }

  private newSession(picked: boolean): void {
    this.leveled = false;
    this.picked = picked;
    this.inARow = { name: '', times: 0 };
  }

  private pickLevel(ev: LogLevelEvent): boolean {
    if (!ev.initial) this.inARow = { name: ev.character, times: this.inARow.name === ev.character ? this.inARow.times + 1 : 1 };
    const current = this.character();
    const configured = !!this.cfg.config().log.character?.trim();
    if (ev.initial && !configured && ev.time && ev.character !== current && Date.parse(ev.time) < this.shownAt) return false;
    return acceptLevel(
      {
        current,
        seeded: this.seeded,
        configured,
        leveled: this.leveled,
        picked: this.picked,
        times: this.inARow.times,
        rank: this.rankOf(ev.character),
        currentRank: this.rankOf(current),
        outOfPlace: outOfPlace(ev.level, this.areaId(), this.areaLevel()),
      },
      ev,
    );
  }

  // The log only has level lines on level-up, so show the last known level until it does.
  private seedLevel(): void {
    if (this.level() != null) return;
    const saved = readSavedLevel();
    if (!saved) return;
    const wanted = (this.cfg.config().log.character ?? '').trim().toLowerCase();
    if (wanted && saved.character.toLowerCase() !== wanted) return;
    this.seeded = true;
    this.shownAt = saved.at ?? 0;
    this.character.set(saved.character);
    this.className.set(saved.className);
    this.level.set(saved.level);
  }

  private saveLevel({ character, className, level }: SavedLevel): void {
    const saved: SavedLevel = { character, className, level, at: Date.now() };
    try {
      localStorage.setItem(LEVEL_KEY, JSON.stringify(saved));
    } catch {
      /* storage full or blocked: the level just is not remembered */
    }
  }
}
