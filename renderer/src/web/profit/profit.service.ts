import { Injectable, computed, inject, signal } from '@angular/core';
import { bridge, type ProfitNinjaCatalog, type ProfitProgress, type TradeAuthState } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { IconsService } from '../background/icons.service';
import {
  buildPriceIndex,
  computeSessionResult,
  normalizeAccountName,
  summarizeTabs,
  type PriceIndex,
  type ProfitSnapshot,
  type SessionResult,
} from './profit-core';

export interface ActiveProfitSession {
  id: number;
  title: string;
  start: ProfitSnapshot;
  invest: { amount: number; cur: 'div' | 'ex' };
  maps: number;
  partials: { at: number; div: number; gross: number }[];
  lastPartAt: number;
}

export interface FinishedProfitSummary {
  id: number;
  title: string;
  league: string;
  startAt: number;
  endAt: number;
  div: number;
  gross: number;
  spent: number;
  maps: number;
  perHour: number | null;
}

export interface OpenedProfitSession {
  id: number;
  title: string;
  start: ProfitSnapshot;
  end: ProfitSnapshot;
  invest: { amount: number; cur: 'div' | 'ex' };
  maps: number;
  selectedTabs: string[];
  result: SessionResult;
}

export interface WorthPoint {
  at: number;
  div: number;
}

interface PersistedProfitState {
  on: string[];
  snap: ProfitSnapshot | null;
  session: ActiveProfitSession | null;
  history: FinishedProfitSummary[];
  worth: WorthPoint[];
  selectedTab: string;
}

const PARTIAL_EVERY_MS = 30 * 60 * 1000;
const REUSE_SNAP_MS = 5 * 60 * 1000;
const COOLDOWN_MS = 10_000;
const MAX_WORTH = 400;

@Injectable({ providedIn: 'root' })
export class ProfitService {
  private readonly cfg = inject(ConfigService);
  private readonly icons = inject(IconsService);

  readonly ready = signal(false);
  readonly auth = signal<TradeAuthState | null>(null);
  readonly authChecked = signal(false);
  readonly authBusy = signal(false);
  readonly authError = signal('');

  readonly onTabs = signal<string[]>([]);
  readonly snap = signal<ProfitSnapshot | null>(null);
  readonly session = signal<ActiveProfitSession | null>(null);
  readonly history = signal<FinishedProfitSummary[]>([]);
  readonly worth = signal<WorthPoint[]>([]);
  readonly selectedTab = signal<string>('');
  readonly opened = signal<OpenedProfitSession | null>(null);
  readonly peek = signal<OpenedProfitSession | null>(null);

  readonly league = signal('');
  readonly catalog = signal<ProfitNinjaCatalog | null>(null);
  readonly busy = signal<{ kind: string; stage: string; searches?: number; done?: number; of?: number; wait?: number } | null>(null);
  readonly error = signal('');
  readonly now = signal(Date.now());
  readonly coolUntil = signal(0);

  readonly loggedIn = computed(() => !!this.auth()?.loggedIn);
  readonly account = computed(() => {
    return normalizeAccountName(this.auth()?.account) || normalizeAccountName(this.cfg.config().price.accountName);
  });

  readonly idx = computed<PriceIndex>(() => {
    // Track local icon map signal so views update once icons finish loading.
    this.icons.get('divine orb');
    return buildPriceIndex(this.catalog(), (name) => this.icons.get(name));
  });
  readonly tabTotals = computed(() => summarizeTabs(this.snap(), this.idx()));
  readonly coolLeft = computed(() => Math.max(0, this.coolUntil() - this.now()));
  readonly isBlocked = computed(() => !!this.busy() || this.coolLeft() > 0 || !this.loggedIn());

  readonly nextPartialIn = computed(() => {
    const s = this.session();
    if (!s) return 0;
    const base = Math.max(s.start.at, s.lastPartAt || 0);
    return Math.max(0, base + PARTIAL_EVERY_MS - this.now());
  });

  readonly sessionElapsed = computed(() => {
    const s = this.session();
    return s ? Math.max(0, this.now() - s.start.at) : 0;
  });

  readonly liveSessionResult = computed<SessionResult | null>(() => {
    const s = this.session();
    if (!s) return null;
    const curSnap = this.snap();
    const endSnap: ProfitSnapshot = curSnap && curSnap.at >= s.start.at ? curSnap : s.start;
    const res = computeSessionResult(s.start, endSnap, this.idx(), this.onTabs(), s.invest, s.maps);
    const elapsed = Math.max(res.durationMs, this.sessionElapsed());
    const hours = elapsed / 3_600_000;
    const perHour = hours >= 1 / 60 ? res.div / hours : null;
    return { ...res, durationMs: elapsed, perHour };
  });

  private unsubProgress: (() => void) | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    void this.init();
  }

  private async init(): Promise<void> {
    const st = (await bridge.profit.stateGet()) as (Partial<PersistedProfitState> & { publicBau?: string }) | null;
    if (st && typeof st === 'object') {
      if (Array.isArray(st.on)) this.onTabs.set(st.on);
      if (st.snap) this.snap.set(st.snap);
      if (st.session) this.session.set(st.session);
      if (Array.isArray(st.history)) this.history.set(st.history);
      if (Array.isArray(st.worth)) this.worth.set(st.worth);
      const tab = typeof st.selectedTab === 'string' && st.selectedTab ? st.selectedTab : typeof st.publicBau === 'string' ? st.publicBau : '';
      if (tab) this.selectedTab.set(tab);
    }
    this.ready.set(true);

    this.unsubProgress = bridge.profit.onProgress((p: ProfitProgress) => {
      const cur = this.busy();
      if (!cur) return;
      this.busy.set({ ...cur, ...p });
    });

    this.tickTimer = setInterval(() => {
      this.now.set(Date.now());
      const s = this.session();
      if (s && this.loggedIn() && !this.busy() && this.coolLeft() <= 0 && this.nextPartialIn() <= 0) {
        void this.capturePartial();
      }
    }, 1000);

    await this.loadAuth(false);
    void this.icons.load();
    void this.loadLeague();
    void this.loadPrices(false);
  }

  persist(): void {
    const payload: PersistedProfitState = {
      on: this.onTabs(),
      snap: this.snap(),
      session: this.session(),
      history: this.history().slice(0, 40),
      worth: this.worth().slice(-MAX_WORTH),
      selectedTab: this.selectedTab(),
    };
    void bridge.profit.stateSet(payload as unknown as Record<string, unknown>);
  }

  async loadAuth(force = false): Promise<TradeAuthState | null> {
    try {
      const r = await bridge.price.authStatus(force).catch(() => null);
      if (r?.ok) this.auth.set(r.data);
      return this.auth();
    } finally {
      this.authChecked.set(true);
    }
  }

  async loginAuth(): Promise<TradeAuthState | null> {
    this.authBusy.set(true);
    this.authError.set('');
    try {
      const r = await bridge.price.login();
      if (r.ok) {
        this.auth.set(r.data);
        this.authChecked.set(true);
        if (r.data.loggedIn && !this.snap()) {
          void this.readStash('refresh');
        }
        return r.data;
      }
      this.authError.set(r.error);
      return null;
    } finally {
      this.authBusy.set(false);
    }
  }

  async logoutAuth(): Promise<void> {
    this.authBusy.set(true);
    this.authError.set('');
    try {
      const r = await bridge.price.logout();
      if (r.ok) this.auth.set(r.data);
      else this.authError.set(r.error);
    } finally {
      this.authBusy.set(false);
    }
  }

  async loadLeague(): Promise<string> {
    const lg = await bridge.profit.league().catch(() => '');
    if (lg) this.league.set(lg);
    return lg || this.league();
  }

  async loadPrices(force = false): Promise<ProfitNinjaCatalog | null> {
    const cur = this.catalog();
    if (!force && cur?.items?.length && Date.now() - (cur.at || 0) < 25 * 60 * 1000) return cur;
    const res = await bridge.profit.prices(force).catch(() => null);
    if (res && !res.error && res.items?.length) {
      this.catalog.set(res);
      if (res.league) this.league.set(res.league);
    }
    return this.catalog();
  }

  toggleTabSelected(name: string): void {
    const cur = this.onTabs();
    this.onTabs.set(cur.includes(name) ? cur.filter((x) => x !== name) : [...cur, name]);
    this.persist();
  }

  selectAllDiscoveredTabs(select: boolean): void {
    const names = this.tabTotals().map((t) => t.name);
    this.onTabs.set(select ? names : []);
    this.persist();
  }

  setSelectedTab(tabName: string): void {
    this.selectedTab.set(tabName);
    this.persist();
  }

  cancelRead(): void {
    bridge.profit.cancel();
  }

  private recordWorth(snap: ProfitSnapshot): void {
    const allowed = new Set(this.onTabs());
    const all = summarizeTabs(snap, this.idx());
    const total = (allowed.size ? all.filter((t) => allowed.has(t.name)) : all).reduce((sum, t) => sum + t.div, 0);
    const next = [...this.worth(), { at: snap.at, div: total }].slice(-MAX_WORTH);
    this.worth.set(next);
  }

  async readStash(kind = 'refresh'): Promise<ProfitSnapshot | null> {
    if (!this.loggedIn()) return null;
    this.error.set('');
    this.busy.set({ kind, stage: 'search', searches: 0 });
    await this.loadPrices(false);
    try {
      const res = await bridge.profit.read({ account: this.account() || undefined, known: [], kind });
      if (res.error) {
        this.error.set(res.error);
        if (res.wait && res.wait > 0) this.coolUntil.set(Date.now() + res.wait);
        return null;
      }
      const snap: ProfitSnapshot = {
        at: res.at || Date.now(),
        league: res.league || this.league(),
        items: res.items || [],
        partial: res.partial || [],
        total: res.total || 0,
        lastChar: res.lastChar || '',
      };
      this.snap.set(snap);
      const discovered = summarizeTabs(snap, this.idx()).map((t) => t.name);
      const cur = this.onTabs();
      const hasAny = discovered.some((n) => cur.includes(n));
      if (!hasAny && discovered.length) this.onTabs.set(discovered);
      if (!this.selectedTab() && discovered.length) this.selectedTab.set(discovered[0]);
      this.recordWorth(snap);
      this.persist();
      this.coolUntil.set(Date.now() + COOLDOWN_MS);
      return snap;
    } finally {
      this.busy.set(null);
    }
  }

  async startSession(opts: { title: string; amount: number; cur: 'div' | 'ex'; maps: number; forceFresh: boolean }): Promise<boolean> {
    const existing = this.snap();
    const lg = await this.loadLeague();
    const canReuse = !opts.forceFresh && existing && existing.league === lg && Date.now() - existing.at <= REUSE_SNAP_MS;
    const startSnap = canReuse ? existing : await this.readStash('start');
    if (!startSnap) return false;
    const s: ActiveProfitSession = {
      id: startSnap.at,
      title: opts.title.trim().slice(0, 60),
      start: startSnap,
      invest: { amount: Math.max(0, Number(opts.amount) || 0), cur: opts.cur === 'ex' ? 'ex' : 'div' },
      maps: Math.max(0, Math.floor(Number(opts.maps) || 0)),
      partials: [],
      lastPartAt: startSnap.at,
    };
    this.session.set(s);
    this.opened.set(null);
    this.persist();
    return true;
  }

  updateActiveSession(patch: Partial<Pick<ActiveProfitSession, 'title' | 'invest' | 'maps'>>): void {
    const cur = this.session();
    if (!cur) return;
    this.session.set({ ...cur, ...patch });
    this.persist();
  }

  async capturePartial(): Promise<void> {
    const cur = this.session();
    if (!cur) return;
    const mid = await this.readStash('mid');
    if (!mid) return;
    const res = computeSessionResult(cur.start, mid, this.idx(), this.onTabs(), cur.invest, cur.maps);
    const updated: ActiveProfitSession = {
      ...cur,
      lastPartAt: mid.at,
      partials: [...cur.partials, { at: mid.at, div: res.div, gross: res.gross }].slice(-24),
    };
    this.session.set(updated);
    this.persist();
  }

  async finishSession(): Promise<OpenedProfitSession | null> {
    const cur = this.session();
    if (!cur) return null;
    const endSnap = await this.readStash('end');
    if (!endSnap) return null;
    const selected = [...this.onTabs()];
    const result = computeSessionResult(cur.start, endSnap, this.idx(), selected, cur.invest, cur.maps);
    const full: OpenedProfitSession = {
      id: cur.id,
      title: cur.title,
      start: cur.start,
      end: endSnap,
      invest: cur.invest,
      maps: cur.maps,
      selectedTabs: selected,
      result,
    };
    const summary: FinishedProfitSummary = {
      id: cur.id,
      title: cur.title,
      league: endSnap.league || cur.start.league,
      startAt: cur.start.at,
      endAt: endSnap.at,
      div: result.div,
      gross: result.gross,
      spent: result.spent,
      maps: cur.maps,
      perHour: result.perHour,
    };
    await bridge.profit.sessionSave(cur.id, full as unknown as Record<string, unknown>);
    this.history.set([summary, ...this.history().filter((x) => x.id !== cur.id)].slice(0, 40));
    this.session.set(null);
    this.opened.set(full);
    this.persist();
    return full;
  }

  async reReadOpenedEnd(): Promise<void> {
    const cur = this.opened();
    if (!cur) return;
    const endSnap = await this.readStash('end');
    if (!endSnap) return;
    const result = computeSessionResult(cur.start, endSnap, this.idx(), cur.selectedTabs, cur.invest, cur.maps);
    const updated: OpenedProfitSession = { ...cur, end: endSnap, result };
    await bridge.profit.sessionSave(cur.id, updated as unknown as Record<string, unknown>);
    const summary: FinishedProfitSummary = {
      id: cur.id,
      title: cur.title,
      league: endSnap.league || cur.start.league,
      startAt: cur.start.at,
      endAt: endSnap.at,
      div: result.div,
      gross: result.gross,
      spent: result.spent,
      maps: cur.maps,
      perHour: result.perHour,
    };
    this.history.set([summary, ...this.history().filter((x) => x.id !== cur.id)].slice(0, 40));
    this.opened.set(updated);
    this.persist();
  }

  discardSession(): void {
    this.session.set(null);
    this.persist();
  }

  async openHistorySession(id: number): Promise<void> {
    const raw = (await bridge.profit.sessionLoad(id)) as OpenedProfitSession | null;
    if (!raw?.start || !raw?.end) return;
    const result = computeSessionResult(raw.start, raw.end, this.idx(), raw.selectedTabs || this.onTabs(), raw.invest, raw.maps);
    this.opened.set({ ...raw, result });
  }

  async deleteHistorySession(id: number): Promise<void> {
    await bridge.profit.sessionDelete(id);
    this.history.set(this.history().filter((x) => x.id !== id));
    if (this.opened()?.id === id) this.opened.set(null);
    if (this.peek()?.id === id) this.peek.set(null);
    this.persist();
  }

  peekOpenedInStash(): void {
    const cur = this.opened();
    if (cur) this.peek.set(cur);
  }

  clearPeek(): void {
    this.peek.set(null);
  }
}
