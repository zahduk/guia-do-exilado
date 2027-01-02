import { Injectable, inject, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { IconsService } from '../background/icons.service';
import { ConfigService } from '../background/config.service';
import type { CraftClassData, CraftIndex, CraftItem, CraftRow, Omen } from './craft-types';
import { withoutHiddenStats } from './craft-runes';
import { MaterialInfo, readPrices, withoutPrices } from './craft-prices';
import { ninjaImage } from '../ui/ninja-image';

const CACHE_KEY = 'gde.craft.prices.v1';
const MAX_RETRY_S = 15;

// Options rolled for one item (`for`), rerolled at most once by Abyssal Echoes.
export interface Reveal {
  opts: CraftRow[];
  rerolled: boolean;
  for: CraftItem;
}

// Kept here to survive tab switches (the component is recreated on each visit).
export interface CraftSession {
  slug: string;
  ilvl: number;
  item: CraftItem | null;
  history: { item: CraftItem; used: Record<string, number>; omens: Omen[]; label: string }[];
  used: Record<string, number>;
  omens: Omen[];
  keepOmens: boolean;
  repeat: number;
}

// Without network, craft works with no icons and no prices.
@Injectable({ providedIn: 'root' })
export class CraftDataService {
  readonly index = signal<CraftIndex | null>(null);
  readonly error = signal('');
  readonly info = signal<Record<string, MaterialInfo>>({});
  readonly pricesReady = signal(false);
  session: CraftSession | null = null;
  // Rolled once per hidden modifier, as in the game: closing, undoing, changing the sockets or the tab shows the same options.
  readonly reveals = new Map<string, Reveal>();
  // Item text sent by the CapsLock menu or My character, taken by the simulator once it is open. confirm = asks before replacing a craft in progress.
  readonly pendingImport = signal<{ raw: string; confirm: boolean } | null>(null);
  // Bumped when the local icon map arrives so the screen rereads the icons.
  readonly localReady = signal(0);
  private readonly classes = new Map<string, Promise<CraftClassData>>();
  readonly pricesLoading = signal(false);
  readonly exPerDivine = signal(0);
  // League of the prices in `info`.
  private pricesLeague = '';

  private readonly icons = inject(IconsService);
  private readonly cfg = inject(ConfigService);

  constructor() {
    void this.icons.load().then(() => this.localReady.update((n) => n + 1));
    // Icons and prices from last time: they show instantly (the update arrives right after).
    const c = readPrices(localStorage.getItem(CACHE_KEY), Date.now());
    if (!c) return;
    this.info.set(c.info);
    this.exPerDivine.set(c.ex);
    this.pricesLeague = c.league;
  }

  private useLeague(league: string): void {
    if (league === this.pricesLeague) return;
    this.pricesLeague = league;
    this.info.set(withoutPrices(this.info()));
    this.exPerDivine.set(0);
  }

  async loadIndex(): Promise<void> {
    if (this.index()) return;
    try {
      this.index.set(await fetch('data/craft/index.json').then((r) => r.json()));
    } catch {
      this.error.set('index');
    }
  }

  loadClass(slug: string): Promise<CraftClassData> {
    let p = this.classes.get(slug);
    if (!p) {
      p = fetch(`data/craft/${slug}.json`).then(async (r) => {
        if (!r.ok) throw new Error(slug);
        return withoutHiddenStats((await r.json()) as CraftClassData);
      });
      this.classes.set(slug, p);
      p.catch(() => this.classes.delete(slug));
    }
    return p;
  }

  info1(name: string): MaterialInfo | undefined {
    return this.info()[name.toLowerCase()];
  }

  // First icon that exists among the names (not every tier is always listed).
  iconAny(names: string[]): string {
    for (const n of names) {
      const i = this.iconOf(n);
      if (i) return i;
    }
    return '';
  }

  // Alloys are not listed on poe.ninja: use the PoE2DB image.
  iconOf(name: string): string {
    this.localReady();
    const local = this.icons.get(name);
    if (local) return local;
    if (/Alloy$/.test(name)) return this.icons.get('Sovereign Alloy');
    return this.info1(name)?.icon ?? '';
  }

  // The main process answers from memory unless the quotes are old.
  loadPrices(): void {
    if (this.pricesLoading()) return;
    this.pricesLoading.set(true);
    // The league picked in Settings, like the price check and the runes overlay.
    const wanted = this.cfg.config().price.league;
    void this.fetchPrices(wanted).finally(() => {
      this.pricesLoading.set(false);
      // Changed while loading (a retry waits up to 15 s): these prices are of the other league.
      if (this.cfg.config().price.league !== wanted) this.loadPrices();
    });
  }

  private async fetchPrices(wanted: string): Promise<void> {
    try {
      // Before the network: offline, the prices of the other league must go too.
      if (wanted) this.useLeague(wanted);
      const l = await bridge.price.leagues();
      if (!l.ok) return;
      const league = wanted && l.data.list.some((x) => x.id === wanted) ? wanted : l.data.suggested;
      this.useLeague(league);
      const out: Record<string, MaterialInfo> = { ...this.info() };
      const load = async (kind: string): Promise<number | null> => {
        try {
          const r = await bridge.price.ninja(league, kind);
          if (!r.ok || !r.data) return r.ok ? null : Math.min(MAX_RETRY_S, Math.max(1, r.retry ?? 0));
          const exRate = r.data.rates['exalted'] ?? 0;
          if (kind === 'Currency' && exRate) this.exPerDivine.set(exRate);
          for (const line of Object.values(r.data.lines)) out[line.name.toLowerCase()] = { icon: ninjaImage(line.image), ex: exRate ? line.value * exRate : null };
          // Listed with no trades in this league: icon only, no quote.
          for (const it of Object.values(r.data.unpriced ?? {})) out[it.name.toLowerCase()] ??= { icon: ninjaImage(it.image), ex: null };
          this.info.set({ ...out });
          return null;
        } catch {
          return 1;
        }
      };
      const kinds = ['Currency', 'Essences', 'Ritual', 'Abyss', 'Expedition', 'Runes', 'SoulCores', 'Idols', 'Verisium', 'Breach', 'Delirium', 'Forgemarks'];
      const waits = await Promise.all(kinds.map(load));
      // Twelve requests at once can hit the site's limit: a failed category used to stay without prices until the next visit.
      const failed = kinds.filter((_, i) => waits[i] !== null);
      let missing = false;
      if (failed.length) {
        await new Promise((r) => setTimeout(r, Math.max(...waits.filter((w): w is number => w !== null)) * 1000));
        for (const kind of failed) if ((await load(kind)) !== null) missing = true;
      }
      this.pricesReady.set(true);
      // With a category still missing, the cache is not saved: the next visit asks again instead of waiting 6 h.
      if (missing) return;
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), league, info: out, ex: this.exPerDivine() }));
      } catch {
        /* no space left */
      }
    } catch {
      /* no icons and prices */
    }
  }
}
