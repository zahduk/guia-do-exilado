import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { bridge, type ServiceDraft, type ServiceItem, type ServiceKind, type ServiceRequest, type ServicesMe, type ServicesReply } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { I18n } from '../i18n/i18n';
import type { SelectOption } from '../ui/select.component';
import { DEMO_LEAGUE } from './services-demo';
import { PAST_KEY, notePast, offAir, readPast, type PastAd } from './services-past';
import { MAX_ACTIVE, typeKey, type DivRates, type ServicesView } from './services-view';

export interface ServicesNote {
  key: string;
  text: string;
  bad: boolean;
}

type PerKind<T> = Record<ServiceKind, T>;
const NOTE_MS = 4000;
// A long text stays long enough to be read.
const NOTE_MS_PER_LETTER = 60;
const TICK_MS = 30_000;
const LOGOUT_AGAIN_MS = 2 * 60_000;
// Ads expire and are taken down while the list stays open.
const LIST_OLD_MS = 5 * 60_000;
const EMPTY_LISTS: PerKind<ServiceItem[] | null> = { service: null, sell: null };

function stored(): string | null {
  try {
    return localStorage.getItem(PAST_KEY);
  } catch {
    return null;
  }
}

// One per open tab (provided by ServicesComponent): nothing keeps running after the tab closes.
@Injectable()
export class ServicesState {
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);

  readonly view = signal<ServicesView>('services');
  readonly league = signal('');
  readonly leagues = signal<SelectOption[]>([]);
  // null = not loaded yet for this league.
  readonly lists = signal<PerKind<ServiceItem[] | null>>(EMPTY_LISTS);
  readonly errors = signal<PerKind<string>>({ service: '', sell: '' });
  readonly loading = signal<ServiceKind | ''>('');
  readonly rates = signal<DivRates | null>(null);
  readonly me = signal<ServicesMe | null>(null);
  readonly requests = signal<ServiceRequest[] | null>(null);
  readonly requestsError = signal('');
  // '' or the key of the action running (one at a time).
  readonly busy = signal('');
  // False until the first answer about the sign-in: the screens say "loading", not "sign in".
  readonly meAsked = signal(false);
  // The account could not be read and there is nothing to show: not the same as signed out.
  readonly meError = signal('');
  readonly refreshing = signal(false);
  readonly note = signal<ServicesNote | null>(null);
  readonly now = signal(Date.now());
  readonly creating = signal(false);
  // The ended ad the "new listing" window starts from.
  readonly creatingFrom = signal<PastAd | null>(null);
  private readonly past = signal<PastAd[]>(readPast(stored()));

  readonly kind = computed<ServiceKind>(() => (this.view() === 'market' ? 'sell' : 'service'));
  // My listings and History show the user's own things, not the league lists.
  readonly ownView = computed(() => this.view() === 'mine' || this.view() === 'history');
  readonly loggedIn = computed(() => this.me()?.loggedIn === true);
  readonly myIds = computed(() => new Set((this.me()?.services ?? []).map((s) => s.id)));
  // Only verified characters may post.
  readonly verifiedLinks = computed(() => (this.me()?.links ?? []).filter((l) => l.verified));
  readonly activeCount = computed<PerKind<number>>(() => {
    const live = this.live();
    return { service: live.filter((s) => s.kind === 'service').length, sell: live.filter((s) => s.kind === 'sell').length };
  });
  readonly fullKinds = computed<PerKind<boolean>>(() => {
    const n = this.activeCount();
    return { service: n.service >= MAX_ACTIVE.service, sell: n.sell >= MAX_ACTIVE.sell };
  });

  readonly live = computed(() => (this.me()?.services ?? []).filter((s) => s.expiresAt > this.now()));
  readonly offAir = computed(() => offAir(this.past(), this.me()?.user?.id ?? '', this.live()));

  private timer: ReturnType<typeof setInterval> | null = null;
  private noteTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    effect(() => {
      const me = this.me();
      if (me?.user) this.savePast(notePast(untracked(this.past), me.user.id, me.services));
    });
  }

  private savePast(list: PastAd[]): void {
    this.past.set(list);
    try {
      localStorage.setItem(PAST_KEY, JSON.stringify(list));
    } catch {
      // Without storage they last until the screen closes.
    }
  }

  forgetAd(id: number): void {
    this.savePast(this.past().filter((a) => a.id !== id));
  }

  openCreate(from: PastAd | null = null): void {
    this.creatingFrom.set(from);
    this.creating.set(true);
  }

  // Category as the screen shows it, for the search.
  readonly typeName = (s: ServiceItem): string => this.i18n.t(typeKey(s.kind, s.type));

  async start(): Promise<void> {
    this.timer = setInterval(() => this.now.set(Date.now()), TICK_MS);
    void this.loadMe();
    await this.loadLeagues();
    await this.ensure();
  }

  // Without a league nothing can be listed: the lists show an error and Refresh or Try again asks again.
  private async loadLeagues(): Promise<void> {
    const l = await bridge.price.leagues().catch(() => null);
    const wanted = this.cfg.config().price.league;
    if (l?.ok) {
      this.leagues.set(l.data.list.map((x) => ({ value: x.id, label: x.text })));
      this.league.set(wanted && l.data.list.some((x) => x.id === wanted) ? wanted : l.data.suggested);
    } else if (wanted) this.league.set(wanted);
    // Browser preview only: the sample lists need a league name.
    else if (!bridge.isElectron) this.league.set(DEMO_LEAGUE);
    if (!this.league()) {
      const err = this.i18n.t('svc.noLeague');
      this.errors.set({ service: err, sell: err });
      return;
    }
    this.errors.set({ service: '', sell: '' });
    void this.loadRates();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.noteTimer) clearTimeout(this.noteTimer);
  }

  setView(view: ServicesView): void {
    this.view.set(view);
    void this.ensure();
  }

  async setLeague(league: string): Promise<void> {
    if (league === this.league()) return;
    this.league.set(league);
    this.lists.set(EMPTY_LISTS);
    this.rates.set(null);
    void this.loadRates();
    await this.ensure();
  }

  async refresh(): Promise<void> {
    this.refreshing.set(true);
    try {
      if (!this.league()) await this.loadLeagues();
      else void this.loadRates();
      const skipList = this.ownView() || !this.league();
      await Promise.all([skipList ? null : this.loadList(this.kind(), true), this.loadMe(), this.view() === 'history' && this.loggedIn() ? this.loadRequests() : null]);
    } finally {
      this.refreshing.set(false);
    }
  }

  // Loads the list of the open screen; coming back to an old one reads it again.
  private async ensure(): Promise<void> {
    if (this.ownView() || !this.league()) return;
    const kind = this.kind();
    const old = !this.lists()[kind] || Date.now() - this.readAt[kind] > LIST_OLD_MS;
    if (old && this.inFlight !== `${this.league()}|${kind}`) await this.loadList(kind, false);
  }

  private readAt: PerKind<number> = { service: 0, sell: 0 };

  // League and kind of the load in flight; a load for another league must not block this one.
  private inFlight = '';

  async loadList(kind: ServiceKind, force: boolean): Promise<void> {
    if (!this.league()) await this.loadLeagues();
    const wanted = this.league();
    if (!wanted) return;
    const key = `${wanted}|${kind}`;
    this.inFlight = key;
    this.loading.set(kind);
    try {
      const r = await bridge.services.list(wanted, kind, force);
      // A slower reply for the previous league must not land under the new one.
      if (wanted !== this.league()) return;
      if (r.ok) {
        this.readAt[kind] = Date.now();
        this.lists.update((l) => ({ ...l, [kind]: r.data.services }));
        this.errors.update((e) => ({ ...e, [kind]: '' }));
      } else this.errors.update((e) => ({ ...e, [kind]: r.error }));
    } finally {
      if (this.inFlight === key) {
        this.inFlight = '';
        this.loading.set('');
      }
    }
  }

  // Divine value of each currency from the Economy prices, for "lowest price" across currencies.
  private async loadRates(): Promise<void> {
    const league = this.league();
    const r = await bridge.price.ninja(league, 'Currency', false).catch(() => null);
    if (!r?.ok || !r.data || league !== this.league()) return;
    const { lines, rates } = r.data;
    const inverse = (n: number | undefined) => (n && n > 0 ? 1 / n : undefined);
    const mirror = Object.keys(lines).find((k) => /^mirror/i.test(k));
    this.rates.set({
      divine: 1,
      exalted: lines['exalted']?.value || inverse(rates['exalted']),
      chaos: lines['chaos']?.value || inverse(rates['chaos']),
      mirror: mirror ? lines[mirror].value : undefined,
    });
  }

  private async loadMe(): Promise<void> {
    const r = await bridge.services.me().finally(() => this.meAsked.set(true));
    if (!r.ok) {
      if (!this.me()) this.meError.set(r.error);
      return;
    }
    this.meError.set('');
    this.me.set(r.data);
    // History opened before the sign-in was known.
    if (this.view() === 'history' && this.loggedIn() && !this.requests()) void this.loadRequests();
  }

  async loadRequests(): Promise<void> {
    const r = await bridge.services.requests();
    if (r.ok) {
      this.requests.set(r.data);
      this.requestsError.set('');
    } else this.requestsError.set(r.error);
  }

  flash(key: string, text: string, bad: boolean): void {
    this.note.set({ key, text, bad });
    if (this.noteTimer) clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => this.note.set(null), Math.max(NOTE_MS, text.length * NOTE_MS_PER_LETTER));
  }

  // Runs one action at a time; the reply's error shows next to the button that asked for it.
  private async run<T>(key: string, fn: () => Promise<ServicesReply<T>>, done?: (data: T) => void): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(key);
    try {
      const r = await fn();
      if (!r.ok) {
        this.flash(key, r.error, true);
        // The server knows better: refresh the sign-in or the listing counts. An ad whose answer got lost may be on the air.
        const lost = key === 'create' && (r.code === 'offline' || r.code === 'server');
        if (lost) void this.findLostAd();
        else if (r.code === 'login' || r.code === 'full_service' || r.code === 'full_sell') void this.loadMe();
        return false;
      }
      const old = this.note();
      if (old?.bad && old.key === key) this.note.set(null);
      done?.(r.data);
      return true;
    } finally {
      this.busy.set('');
    }
  }

  private async findLostAd(): Promise<void> {
    const before = this.me()?.services.length ?? 0;
    await this.loadMe();
    const me = this.me();
    if (me && me.services.length > before) this.changed(me);
  }

  // Own listings changed: every list is read again when next shown.
  // Without the new account, it is read again; until it comes, `known` is what the action surely changed.
  private changed = (me: ServicesMe | null, known: Partial<ServicesMe> = {}) => {
    if (me) this.me.set(me);
    else {
      this.me.update((old) => old && { ...old, ...known });
      void this.loadMe();
    }
    this.lists.set(EMPTY_LISTS);
    void this.ensure();
  };

  login(): Promise<boolean> {
    return this.run('login', () => bridge.services.login(), (me) => {
      this.me.set(me);
      if (me) return void this.loadRequests();
      this.meAsked.set(false);
      void this.loadMe();
    });
  }

  // When the server last did not confirm: another click soon after signs out here even without it.
  private logoutFailedAt = 0;

  async logout(): Promise<boolean> {
    if (this.busy()) return false;
    // Signing out takes the user's ads down, so the lists reload too.
    const ok = await this.run('logout', () => bridge.services.logout(Date.now() - this.logoutFailedAt < LOGOUT_AGAIN_MS), (me) => {
      this.changed(me);
      this.requests.set(null);
      this.savePast([]);
    });
    this.logoutFailedAt = ok ? 0 : Date.now();
    return ok;
  }

  addLink(character: string, account: string, league: string): Promise<boolean> {
    return this.run('link', () => bridge.services.addLink(character, account, league), this.changed);
  }

  removeLink(id: number): Promise<boolean> {
    return this.run(`link:${id}`, () => bridge.services.removeLink(id), (me) => this.changed(me, { links: (this.me()?.links ?? []).filter((l) => l.id !== id) }));
  }

  async create(draft: ServiceDraft): Promise<boolean> {
    const ok = await this.run('create', () => bridge.services.create(draft), this.changed);
    if (ok) this.flash('mine', this.i18n.t('svc.created'), false);
    return ok;
  }

  remove(id: number): Promise<boolean> {
    return this.run(`mine:${id}`, () => bridge.services.remove(id), (me) => this.changed(me, { services: (this.me()?.services ?? []).filter((s) => s.id !== id) }));
  }

  renew(id: number): Promise<boolean> {
    const key = `mine:${id}`;
    return this.run(key, () => bridge.services.renew(id), (me) => {
      this.changed(me);
      this.flash(key, this.i18n.t('svc.renewed'), false);
    });
  }

  request(s: ServiceItem, mode: 'whisper' | 'copy', qty?: number): Promise<boolean> {
    const key = `svc:${s.id}`;
    return this.run(key, () => bridge.services.request(s.id, mode, qty), (r) => {
      const text = this.i18n.t(r.copied ? 'svc.copied' : 'svc.sent');
      // Without a sign-in nothing is ever saved, so there is nothing to warn about.
      const unsaved = !r.recorded && this.loggedIn();
      this.flash(key, unsaved ? `${text} ${this.i18n.t('svc.unsaved')}` : text, false);
      if (unsaved) void this.loadMe();
    });
  }

  vouch(requestId: number, stars: number, text: string): Promise<boolean> {
    return this.run(`req:${requestId}`, () => bridge.services.vouch(requestId, stars, text), (list) => {
      this.requests.update((old) => list ?? old?.map((r) => (r.id === requestId ? { ...r, vouched: true } : r)) ?? null);
      this.flash(`req:${requestId}`, this.i18n.t('svc.vouched'), false);
    });
  }
}
