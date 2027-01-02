import { Injectable, computed, inject, signal } from '@angular/core';
import { bridge, type CastlesState } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { I18n } from '../i18n/i18n';
import type { Castle, CastleFaction, CastleWarReply } from '../../../../ipc/types';
import { type FollowError, addFollowed, bestTargets, defaultFaction, factionScores, indexMap, lords, myCastles, sameAccount } from './castles-data';
import { DEMO_FOLLOW } from './castles-demo';
import { castlePower } from './castles-power';
import { parseTime } from './castles-time';
import { type WarPeriod, warLog } from './castles-war';

const TICK_MS = 20_000;
const WAIT_NOTE_MS = 6_000;

export type CastlesTab = 'map' | 'report';

@Injectable({ providedIn: 'root' })
export class CastlesService {
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);
  private started = false;

  readonly state = signal<CastlesState | null>(null);
  // The nav button shows at once for a league that had a war before, else after the first good answer; it hides when the league has no war.
  private readonly seenOk = signal(false);
  readonly available = computed(() => (this.seenOk() || this.state()?.known === true) && this.state()?.status !== 'no-war');
  readonly busy = signal(false);
  // The last button action failed (league change refused, no answer): the page bar shows a short line.
  readonly failed = signal(false);
  // Update clicked too soon: seconds left, shown for a moment (0 = nothing to say).
  readonly waitS = signal(0);
  private waitTimer = 0;
  // Ticks so "3 min ago" texts stay current.
  readonly now = signal(Date.now());

  readonly account = computed(() => this.cfg.config().castles?.account || this.state()?.account || '');
  readonly castles = computed(() => this.state()?.castles ?? []);
  readonly scores = computed(() => {
    const s = this.state();
    return s ? factionScores(s) : [];
  });
  readonly mine = computed(() => myCastles(this.castles(), this.account()));
  readonly lords = computed(() => lords(this.castles(), this.account()));
  readonly byIndex = computed(() => indexMap(this.castles()));
  readonly destroyed = computed(() => this.state()?.destroyed ?? []);
  private readonly held = computed(() => new Map(this.scores().map((f) => [f.info.id, f.count])));

  power(c: Castle): number {
    return castlePower(c, this.held());
  }

  // --- names ---

  private readonly names = computed(() => new Map([...this.castles(), ...this.destroyed()].map((c) => [c.index, c.name])));
  readonly hasNames = computed(() => [...this.names().values()].some(Boolean));

  // "Morukoa Castle", or "Castle 63" while the name is not known.
  name(index: number): string {
    return this.names().get(index) || this.i18n.t('castles.named', { n: index });
  }

  // Inside a sentence, where the generic name takes an article in Portuguese.
  nameIn(index: number): string {
    return this.names().get(index) || this.i18n.t('castles.namedIn', { n: index });
  }

  // On the map the number alone is enough.
  mapLabel(index: number): string {
    return this.names().get(index) || String(index);
  }

  // --- war report ---

  readonly tab = signal<CastlesTab>('map');
  readonly period = signal<WarPeriod>('day');
  private readonly warReply = signal<{ league: string; reply: CastleWarReply; at: number } | null>(null);
  readonly warBusy = signal(false);
  // 'loading' until the history of the league on screen is here.
  readonly warStatus = computed(() => {
    const w = this.warReply();
    return w && w.league === this.state()?.league ? w.reply.status : 'loading';
  });
  // When the app last read the history.
  readonly warAt = computed(() => this.warReply()?.at ?? 0);
  // Last time the server saved this history.
  readonly savedAt = computed(() => this.warReply()?.reply.history?.updated ?? 0);
  readonly log = computed(() => {
    const s = this.state();
    const w = this.warReply();
    if (!s || !w?.reply.history || w.league !== s.league) return null;
    // The app's own reading joins in only while it is good: an old one says nothing new.
    return warLog(w.reply.history, s.castles, s.destroyed, parseTime(s.updatedAt) || s.fetchedAt);
  });

  private warAsk = 0;

  async loadWar(force = false): Promise<void> {
    const league = this.state()?.league;
    if (!league) return;
    const ask = ++this.warAsk;
    this.warBusy.set(true);
    let reply: CastleWarReply;
    try {
      reply = await bridge.castles.war(league, force);
    } catch {
      reply = { status: 'error', history: null };
    }
    // A newer request answers for itself.
    if (ask !== this.warAsk) return;
    this.warBusy.set(false);
    // The player may have picked another league meanwhile.
    if (this.state()?.league !== league) return;
    // Both clocks move together: a lagging one would make the open report ask again at once.
    const at = Date.now();
    this.now.set(at);
    this.warReply.set({ league, reply, at });
  }

  // Map search ("48", a name or part of an account); the ranking and the friends list fill it too.
  readonly query = signal('');
  // Castle picked on the map or in a list (official index).
  readonly selected = signal<number | null>(null);
  readonly selectedCastle = computed(() => {
    const i = this.selected();
    return i === null ? null : (this.byIndex().get(i) ?? null);
  });

  // The browser preview keeps its sample friends in memory only, so it never writes to the config.
  private readonly demo = /[?&]demo=1/.test(location.hash);
  private readonly demoFollow = signal<readonly string[]>(DEMO_FOLLOW);
  readonly followed = computed(() => (this.demo ? this.demoFollow() : (this.cfg.config().castles?.follow ?? [])));
  readonly myFaction = computed<CastleFaction>(() => defaultFaction(this.cfg.config().castles?.faction ?? '', this.mine(), this.scores()));
  // Best enemy castles to attack for the chosen faction.
  readonly targets = computed(() => bestTargets(this.castles(), this.myFaction(), (c) => this.power(c)));

  toggleQuery(text: string): void {
    this.query.update((cur) => (sameAccount(cur, text) ? '' : text));
  }

  // A list row asks the map to centre on a castle; a new object each time so the same castle can be shown twice.
  readonly focusOn = signal<{ index: number } | null>(null);

  show(index: number): void {
    this.selected.set(index);
    this.focusOn.set({ index });
  }

  select(index: number | null): void {
    this.selected.update((cur) => (cur === index ? null : index));
  }

  setFaction(faction: CastleFaction): void {
    this.cfg.patch('castles', { faction });
  }

  follow(account: string): FollowError {
    const r = addFollowed(this.followed(), account, this.account());
    if (!r.error) this.saveFollowed(r.list);
    return r.error;
  }

  unfollow(account: string): void {
    this.saveFollowed(this.followed().filter((a) => !sameAccount(a, account)));
  }

  private saveFollowed(list: string[]): void {
    if (this.demo) this.demoFollow.set(list);
    else this.cfg.patch('castles', { follow: list });
  }

  init(): void {
    if (this.started) return;
    this.started = true;
    setInterval(() => this.now.set(Date.now()), TICK_MS);
    bridge.castles.onState((s) => this.set(s));
    void bridge.castles.state().then((s) => this.set(s));
  }

  private set(s: CastlesState): void {
    this.state.set(s);
    if (s.status === 'ok') this.seenOk.set(true);
  }

  watch(on: boolean): void {
    bridge.castles.watch(on);
  }

  async refresh(): Promise<void> {
    const readyAt = this.state()?.readyAt ?? 0;
    const left = () => Math.max(0, Math.ceil((readyAt - Date.now()) / 1000));
    this.stopWaitNote();
    if (this.tab() === 'report') void this.loadWar(true);
    if (left() > 0) {
      const until = Date.now() + WAIT_NOTE_MS;
      this.waitS.set(left());
      this.waitTimer = window.setInterval(() => {
        this.waitS.set(Date.now() < until ? left() : 0);
        if (!this.waitS()) this.stopWaitNote();
      }, 1000);
      return;
    }
    await this.run(() => bridge.castles.refresh());
  }

  async setLeague(league: string): Promise<void> {
    this.stopWaitNote();
    // Castle 48 of one league is not castle 48 of another.
    this.selected.set(null);
    this.query.set('');
    await this.run(() => bridge.castles.setLeague(league));
  }

  private stopWaitNote(): void {
    clearInterval(this.waitTimer);
    this.waitS.set(0);
  }

  setAccount(account: string): void {
    this.cfg.patch('castles', { account: account.trim() });
  }

  private async run(fn: () => Promise<CastlesState>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      this.set(await fn());
      this.failed.set(false);
    } catch {
      this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}
