import { Injectable, computed, inject, signal } from '@angular/core';
import type { FollowBuild, FollowItem, FollowStage } from '../../../../../../ipc/models';
import { bridge } from '../../../background/bridge';
import { ConfigService } from '../../../background/config.service';
import { I18n } from '../../../i18n/i18n';
import type { Listing, StatFilter } from '../../../price-check/filters/interfaces';
import { PriceDataService } from '../../../price-check/trade/price-data.service';
import { searchSiteUrl } from '../../../price-check/trade/pathofexile-trade';
import type { FetchedItem } from '../../../price-check/trade/price.models';
import { PriceService } from '../../../price-check/trade/price.service';
import { FollowGemData } from '../card/follow-gem-data';
import { FollowArtService } from '../follow-art.service';
import { FollowItemTips, followRarity } from '../follow-item-tip.service';
import { ENOUGH_SELLERS, chosenStats, gemKey, gemQuery, itemKind, lineageGems, rareQuery, splitMoney, sumRows, toggleMod, typicalPrice, uniquePrice, uniqueQuery, uniqueTypes, wantedStats, type LowCurrency, type MoneyPart, type MoneyRates, type UniqueLine, type ValueRow } from './stage-value';

// The trade site only lets a few searches out per minute: a clicked item waits for its turn instead of failing.
// The longest window of the site is 5 minutes; past that something is wrong.
const MAX_WAIT_S = 330;
const MAX_WAITS = 12;
// Prices of rare items move slowly next to the size of the estimate; the same item in another stage reuses its answer.
const KEEP_MS = 30 * 60 * 1000;
const PAGE = 10;
// The site answers 502 for a second now and then: the same request goes again after these pauses.
const GLITCH_PAUSES_MS = [1500, 4000];

export interface StageEstimate {
  at: number;
  league: string;
  rows: ValueRow[];
  rates: MoneyRates;
  // Divine value of each currency, for the listings.
  values: ReadonlyMap<string, number>;
  loading: boolean;
  // Searching the items the player clicked.
  running: boolean;
  // Seconds the trade site asked to wait (0 = not waiting).
  waiting: number;
  error: string;
  // The site asked for a check in the browser.
  blocked: boolean;
}

// Why the trade searches ended before the last item.
class SearchStop extends Error {
  constructor(
    message: string,
    readonly blocked = false,
  ) {
    super(message);
  }
}

type Found = Pick<ValueRow, 'status' | 'div' | 'source' | 'asked' | 'mods' | 'sellers' | 'url'>;

// Value of a stage. The button brings what poe.ninja knows (uniques and Lineage gems) without any trade search;
// rare and magic items are searched when the player clicks them, one at a time.
@Injectable({ providedIn: 'root' })
export class StageValueService {
  private readonly cfg = inject(ConfigService);
  private readonly price = inject(PriceService);
  private readonly data = inject(PriceDataService);
  private readonly art = inject(FollowArtService);
  private readonly gems = inject(FollowGemData);
  private readonly tips = inject(FollowItemTips);
  private readonly i18n = inject(I18n);

  private readonly estimates = signal<Record<string, StageEstimate>>({});
  private readonly found = new Map<string, { at: number; value: Found }>();
  // Mods the player chose for each item (modId); the same item in another stage keeps the choice.
  private readonly picks = signal<Record<string, readonly string[]>>({});
  // Bumped by a new estimate, another stage or the stop button: the old run ends at its next step.
  private run = 0;
  private runningKey = '';

  readonly core = computed<LowCurrency>(() => (this.cfg.config().price.coreCurrency === 'chaos' ? 'chaos' : 'exalted'));

  key(build: FollowBuild, stage: FollowStage): string {
    return `${build.id}:${build.importedAt}:${stage.id}`;
  }

  of(key: string): StageEstimate | null {
    return this.estimates()[key] ?? null;
  }

  money(div: number, rates: MoneyRates): MoneyPart[] {
    return splitMoney(div, rates, this.core());
  }

  // What was already found stays; the items in the queue go back to their buttons.
  stop(): void {
    this.run++;
    const key = this.runningKey;
    this.runningKey = '';
    if (key) this.patch(key, (e) => ({ ...e, running: false, waiting: 0, rows: e.rows.map((r) => (r.status === 'pending' ? { ...r, status: 'ask' as const } : r)) }));
  }

  private patch(key: string, change: (e: StageEstimate) => StageEstimate): void {
    this.estimates.update((all) => (all[key] ? { ...all, [key]: change(all[key]) } : all));
  }

  async estimate(key: string, stage: FollowStage): Promise<void> {
    if (this.of(key)?.loading) return;
    if (this.runningKey === key) this.stop();
    const start: StageEstimate = { at: Date.now(), league: '', rows: [], rates: { mirror: null, exalted: null, chaos: null }, values: new Map(), loading: true, running: false, waiting: 0, error: '', blocked: false };
    this.estimates.update((all) => ({ ...all, [key]: start }));
    let done: Partial<StageEstimate>;
    try {
      done = await this.firstPrices(stage);
    } catch {
      done = { error: this.i18n.t('price.unexpected') };
    }
    this.patch(key, (e) => ({ ...e, ...done, loading: false }));
  }

  private async firstPrices(stage: FollowStage): Promise<Partial<StageEstimate>> {
    this.gems.load();
    this.price.syncLeague();
    const [problem] = await Promise.all([this.price.prepare(), this.art.load()]);
    if (problem) return { error: problem };
    const league = this.price.league();
    const money = await bridge.price.ninja(league, 'Currency');
    if (!money.ok) return { error: money.error };
    if (!money.data) return { error: this.i18n.t('price.unexpected') };
    const { rates, lines, primary } = money.data;
    const values = new Map(Object.entries(lines).map(([id, l]) => [id, l.value]));
    values.set(primary || 'divine', 1);
    const [uniques, gems] = await Promise.all([this.uniqueLines(league, stage), this.gemRows(league, stage)]);
    const rows = [...stage.items.map((item) => this.firstRow(item, uniques)), ...gems].map((r) => {
      const old = r.status === 'ask' ? this.kept(this.searchId(league, r)) : null;
      return old ? { ...r, ...old } : r;
    });
    return { league, values, rates: { mirror: values.get('mirror') || null, exalted: rates['exalted'] || null, chaos: rates['chaos'] || null }, rows };
  }

  // The mods of a rare the site can search, or null when there is nothing to choose.
  wanted(row: ValueRow): { category: string; stats: StatFilter[]; unknown: number } | null {
    const item = row.item;
    if (!item || !item.mods.length || followRarity(item) === 'unique') return null;
    const kind = itemKind(item, this.art.itemIcon(item.name, item.base));
    if (!kind) return null;
    const { stats, unknown } = wantedStats(item, kind.itemClass, this.data);
    return stats.length ? { category: kind.category, stats, unknown } : null;
  }

  picked(row: ValueRow): readonly string[] | null {
    return (row.item && this.picks()[this.itemId(row.item)]) || null;
  }

  // id null: all of them again. The old price answered another question, so the item goes back to its button.
  pick(key: string, index: number, all: readonly string[], id: string | null): void {
    const row = this.of(key)?.rows[index];
    if (!row?.item || row.status === 'pending') return;
    const item = this.itemId(row.item);
    const before = this.picked(row);
    const next = id === null ? null : toggleMod(all, before, id);
    if (JSON.stringify(next) === JSON.stringify(before)) return;
    this.picks.update((p) => {
      const { [item]: _old, ...rest } = p;
      return next ? { ...rest, [item]: next } : rest;
    });
    this.patch(key, (e) => ({
      ...e,
      rows: e.rows.map((r) => {
        if (!r.item || r.status === 'pending' || this.itemId(r.item) !== item) return r;
        const old = this.kept(this.searchId(e.league, r));
        const blank: ValueRow = { ...r, status: 'ask', source: '', asked: undefined, mods: undefined, sellers: undefined, url: undefined, changed: r.changed || r.status !== 'ask' };
        return old ? { ...blank, ...old } : blank;
      }),
    }));
  }

  // One row, or every one left (index null). More clicks while it searches join the queue.
  async search(key: string, index: number | null): Promise<void> {
    const again = (r: ValueRow) => r.status === 'ask' || r.status === 'failed';
    this.patch(key, (e) => ({ ...e, error: '', blocked: false, rows: e.rows.map((r, i) => ((index === null || index === i) && again(r) ? { ...r, status: 'pending' as const } : r)) }));
    if (this.runningKey === key) return;
    this.stop();
    const my = ++this.run;
    const alive = () => my === this.run;
    this.runningKey = key;
    this.patch(key, (e) => ({ ...e, running: true }));
    try {
      while (alive()) {
        const e = this.of(key);
        const i = e?.rows.findIndex((r) => r.status === 'pending') ?? -1;
        if (!e || i < 0) break;
        const hit = await this.priceOf(e, e.rows[i], alive, (s) => alive() && this.patch(key, (x) => ({ ...x, waiting: s })));
        if (alive()) this.patch(key, (x) => ({ ...x, at: Date.now(), rows: x.rows.map((r, n) => (n === i ? { ...r, ...hit } : r)) }));
      }
    } catch (err) {
      const stop = err instanceof SearchStop ? err : null;
      if (alive()) this.patch(key, (e) => ({ ...e, error: stop?.message ?? this.i18n.t('price.unexpected'), blocked: !!stop?.blocked }));
    } finally {
      if (alive()) this.stop();
    }
  }

  private firstRow(item: FollowItem, uniques: readonly UniqueLine[]): ValueRow {
    const row: ValueRow = { slot: item.slot, name: this.tips.name(item), icon: this.art.itemIcon(item.name, item.base), status: 'ask', div: 0, source: '', item };
    const rarity = followRarity(item);
    if (rarity === 'unique') {
      const line = uniquePrice(uniques, item.name, item.base);
      return line ? { ...row, status: 'ok', div: line.value, source: 'ninja', icon: row.icon || line.image || '' } : row;
    }
    if (item.mods.length) return row;
    return { ...row, status: rarity === 'normal' ? 'common' : 'noMods' };
  }

  // A page that fails leaves its uniques to the trade site.
  private async uniqueLines(league: string, stage: FollowStage): Promise<UniqueLine[]> {
    const types = new Set(stage.items.filter((i) => followRarity(i) === 'unique').flatMap((i) => uniqueTypes(i.slot)));
    const pages = await Promise.all([...types].map((t) => bridge.price.ninja(league, t).catch(() => null)));
    return pages.flatMap((p) => (p?.ok && p.data ? Object.values(p.data.lines) : []));
  }

  private async gemRows(league: string, stage: FollowStage): Promise<ValueRow[]> {
    if (!stage.groups.length) return [];
    const r = await bridge.price.ninja(league, 'LineageSupportGems').catch(() => null);
    if (!r?.ok || !r.data) return this.gemList(stage, new Map());
    const priced = new Map(Object.values(r.data.lines).map((l) => [gemKey(l.name), l.value]));
    return this.gemList(stage, priced);
  }

  private gemList(stage: FollowStage, priced: ReadonlyMap<string, number>): ValueRow[] {
    return lineageGems(stage, priced).map((g) => ({
      slot: 'gem',
      name: this.gems.name(g.name),
      icon: this.gems.icon(g.name),
      ...(g.div ? { status: 'ok', div: g.div, source: 'ninja' } : { status: 'ask', div: 0, source: '', gem: g.name }),
    }));
  }

  private itemId(i: FollowItem): string {
    return JSON.stringify([i.slot.replace(/\d+$/, ''), i.name, i.base, i.mods]);
  }

  private searchId(league: string, row: ValueRow): string {
    const i = row.item;
    return JSON.stringify([league, this.cfg.config().price.listing, row.gem ?? '', ...(i ? [this.itemId(i), this.picked(row)] : [])]);
  }

  private kept(id: string): Found | null {
    const old = this.found.get(id);
    return old && Date.now() - old.at < KEEP_MS ? old.value : null;
  }

  private async priceOf(e: StageEstimate, row: ValueRow, alive: () => boolean, waiting: (s: number) => void): Promise<Found> {
    const id = this.searchId(e.league, row);
    const old = this.kept(id);
    if (old) return old;
    const value = await this.searchNow(e.league, this.cfg.config().price.listing, row, e.values, alive, waiting);
    if (alive() && value.status !== 'failed') this.found.set(id, { at: Date.now(), value });
    return value;
  }

  private async searchNow(league: string, listing: Listing, row: ValueRow, values: ReadonlyMap<string, number>, alive: () => boolean, waiting: (s: number) => void): Promise<Found> {
    const none: Found = { status: 'none', div: 0, source: 'trade' };
    const ask = async (body: unknown): Promise<{ div: number; sellers: number; url: string } | 'empty' | 'complex' | 'refused'> => {
      const s = await this.inTurn(() => bridge.price.search(league, body, true), alive, waiting);
      if (!s) return 'refused';
      if (!s.ok) return /too complex/i.test(s.error) ? 'complex' : 'refused';
      if (!s.data.result.length) return 'empty';
      const f = await this.inTurn(() => bridge.price.fetch(s.data.result.slice(0, PAGE), s.data.id), alive, waiting);
      if (!f?.ok) return 'refused';
      const offers = (f.data as FetchedItem[]).map((r) => {
        const unit = r.listing?.price ? values.get(r.listing.price.currency) : undefined;
        return { account: r.listing?.account?.name ?? '', div: unit === undefined ? null : unit * r.listing.price!.amount };
      });
      const typical = typicalPrice(offers);
      return typical === null ? 'empty' : { ...typical, url: searchSiteUrl(league, s.data.id, body) };
    };

    const item = row.item;
    if (!item || followRarity(item) === 'unique') {
      const r = await ask(item ? uniqueQuery(item.name, item.base, listing) : gemQuery(row.gem ?? '', listing));
      return typeof r === 'object' ? { status: 'ok', source: 'trade', ...r } : { ...none, status: r === 'empty' ? 'none' : 'failed' };
    }
    const wanted = this.wanted(row);
    if (!wanted) return { ...none, status: 'noMods' };
    const total = wanted.stats.length + wanted.unknown;
    const { stats, steps } = chosenStats(wanted.stats, this.picked(row));
    let best: Found | null = null;
    for (const step of steps) {
      let r = await ask(rareQuery(stats, wanted.category, step, listing));
      if (r === 'complex') r = await ask(rareQuery(stats, wanted.category, step, listing, true));
      if (!alive()) return { ...none, status: 'failed' };
      if (typeof r === 'object') {
        best = { status: 'ok', source: 'trade', asked: step.count, mods: total, ...r };
        if (r.sellers >= ENOUGH_SELLERS) return best;
      } else if (r !== 'empty') return best ?? { ...none, status: 'failed' };
    }
    return best ?? none;
  }

  // Waits when the site asks to; null = stopped by the player.
  private async inTurn<T extends { ok: true } | { ok: false; error: string; retry?: number; status?: number; code?: string }>(call: () => Promise<T>, alive: () => boolean, waiting: (s: number) => void): Promise<T | null> {
    let glitches = 0;
    for (let waits = 0; alive(); waits++) {
      const r = await call();
      if (r.ok) return r;
      if (r.code === 'blocked') throw new SearchStop(r.error, true);
      const retry = r.retry ?? 0;
      if (!retry && (r.status ?? 0) >= 500 && glitches < GLITCH_PAUSES_MS.length) {
        const pause = GLITCH_PAUSES_MS[glitches++];
        await new Promise((done) => setTimeout(done, pause));
        continue;
      }
      if (!retry) return r;
      if (retry > MAX_WAIT_S || waits >= MAX_WAITS) throw new SearchStop(r.error);
      for (let left = retry; left > 0 && alive(); left--) {
        waiting(left);
        await new Promise((done) => setTimeout(done, 1000));
      }
      waiting(0);
    }
    return null;
  }

  total(e: StageEstimate): { div: number; ask: number; missing: number } {
    return sumRows(e.rows);
  }
}
