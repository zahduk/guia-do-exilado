import { Injectable, signal } from '@angular/core';
import { bridge } from './bridge';
import type { AppConfig, SavedString } from './models';
import { osLang, seedName, translateDefaults, vendorCategory } from './default-names';

export const SEED_STRINGS: SavedString[] = [
  { id: 'seed-ms', name: 'Botas com velocidade de movimento', category: 'Vendedor', variants: ['"movement speed"'] },
  { id: 'seed-res', name: 'Resistências elementais', category: 'Vendedor', variants: ['"to (fire|cold|lightning) res"', '"all elemental res"'] },
  { id: 'seed-life', name: 'Vida máxima', category: 'Vendedor', variants: ['"to maximum life"'] },
  { id: 'seed-lvl', name: '+ nível de gemas', category: 'Vendedor', variants: ['"level of all"'] },
];

/** Config format version; goes up when a default changes and needs migration. */
export const CONFIG_VERSION = 9;

export const DEFAULT_CONFIG: AppConfig = {
  version: CONFIG_VERSION,
  log: { file: null, character: '' },
  guide: { leagueStart: true, showOptionals: true, autoAdvance: true },
  timer: { enabled: true, autoStart: true, pauseOnFocusLoss: true, pauseAfk: true, afkSeconds: 10, pauseInHideout: true },
  hud: { enabled: true, locked: true, onlyWithGame: true, opacity: 0.94, showTimers: true, hideOutsideCampaign: true, scale: 1 },
  hotkeys: { prev: '', next: '', pause: '', toggleHud: '', omnikey: 'Capslock', hideout: 'F5', macroMenu: 'F3', regexMenu: 'F6', priceCheck: 'Ctrl+D', priceLocked: 'Ctrl+Alt+D', pobCompare: 'Shift+C' },
  price: { enabled: true, league: '', statRange: 10, exact: true, listing: 'securable', coreCurrency: 'exalted', showSeller: false, accountName: '', defaultAll: false },
  pob: { enabled: true, pobPath: '', activeProfileId: '', profiles: [], overlayPosition: 'cursor' },
  macros: {
    items: [
      { id: 'm-hideout', label: 'Hideout', command: '/hideout' },
      { id: 'm-exit', label: 'Sair para a seleção', command: '/exit' },
      { id: 'm-dnd', label: 'Não perturbe', command: '/dnd' },
      { id: 'm-afk', label: 'AFK', command: '/afk' },
      { id: 'm-played', label: 'Tempo jogado', command: '/played' },
      { id: 'm-deaths', label: 'Mortes', command: '/deaths' },
    ],
  },
  itemInfo: { enabled: true, omnikey: true },
  updates: { autoCheck: true },
  ui: { lang: 'pt-BR', gameNames: 'en', appScale: 1.1 },
  window: { escMenu: true, startMinimized: false, disableGpu: false },
  obs: { enabled: false, port: 47631, key: '' },
  mapInfo: { enabled: true, ranks: {}, hidden: {}, profile: 'Padrão', profiles: {}, interest: { 'p-quantity': 3, 'p-rarity': 2, 'p-monsterRarity': 2 }, mins: {}, farmProfile: 'Currency', farmProfiles: {} },
  regex: { saved: [], seeded: false, quick: { onlyFavorites: true, closeAfter: true, remember: true } },
};

function merge<T>(base: T, over: unknown): T {
  if (!over || typeof over !== 'object' || Array.isArray(base)) return (over as T) ?? base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over as Record<string, unknown>)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) ? merge(b, v) : v;
  }
  return out as T;
}

/**
 * Defaults completed with what was saved. The farm stars are the player's own list: the saved one replaces the default,
 * otherwise a star the profile does not have would come back from the default.
 */
function withDefaults(stored: unknown): AppConfig {
  const cfg = merge(structuredClone(DEFAULT_CONFIG), stored ?? {});
  const interest = (stored as Partial<AppConfig> | null | undefined)?.mapInfo?.interest;
  return interest ? { ...cfg, mapInfo: { ...cfg.mapInfo, interest: { ...interest } } } : cfg;
}

@Injectable({ providedIn: 'root' })
export class ConfigService {
  readonly config = signal<AppConfig>(structuredClone(DEFAULT_CONFIG));
  readonly loaded = signal(false);

  async load(): Promise<void> {
    const stored = await bridge.config.get();
    let cfg = withDefaults(stored);
    if (!stored?.ui?.lang) {
      // 1st launch (or old config without a language): follows the Windows language; whoever already used the app in Portuguese stays in Portuguese.
      const first = !stored || Object.keys(stored).length === 0;
      cfg = { ...cfg, ui: { ...cfg.ui, lang: first ? osLang() : 'pt-BR' } };
      cfg = translateDefaults(cfg, cfg.ui.lang);
    }
    if ((cfg.version ?? 1) < 2) {
      // v2: omnikey is now on by default, on CapsLock (Exile-UI default).
      cfg = { ...cfg, version: 2, hotkeys: { ...cfg.hotkeys, omnikey: cfg.hotkeys.omnikey || 'Capslock' }, itemInfo: { ...cfg.itemInfo, omnikey: true } };
      await bridge.config.set(cfg);
    }
    if ((cfg.version ?? 1) < 3) {
      // v3: the "English + Portuguese" option was removed; it becomes English only (as in the game client).
      const gn = (cfg.ui?.gameNames as string) === 'pt' ? 'pt' : 'en';
      cfg = { ...cfg, version: 3, ui: { ...cfg.ui, gameNames: gn } };
      await bridge.config.set(cfg);
    }
    if ((cfg.version ?? 1) < 4) {
      // v4: default hotkeys F5 (hideout) and F3 (macro menu), without erasing what the player already chose.
      cfg = { ...cfg, version: 4, hotkeys: { ...cfg.hotkeys, hideout: cfg.hotkeys.hideout || 'F5', macroMenu: cfg.hotkeys.macroMenu || 'F3' } };
      await bridge.config.set(cfg);
    }
    if ((cfg.version ?? 1) < 5) {
      // v5: farm interest per mod; starts with the "Currency" template (quantity, rarity, pack size).
      cfg = { ...cfg, version: 5, mapInfo: { ...cfg.mapInfo, interest: { '001': 2, '002': 2, '005': 2 }, farmProfile: 'Currency' } };
      await bridge.config.set(cfg);
    }
    if ((cfg.version ?? 1) < 6) {
      // v6: rarity, quantity, pack size and waystones are waystone properties (current game version),
      // not mods. Stars on the old mods move to the properties; a minimum without a star gets 1.
      const move: Record<string, string> = { '002': 'p-rarity', '001': 'p-quantity', '005': 'p-pack', '202': 'p-waystones' };
      const fix = (interest: Record<string, number> = {}, mins: Record<string, number> = {}) => {
        const out = { ...interest };
        for (const [from, to] of Object.entries(move)) if (out[from] && !out[to]) out[to] = out[from];
        for (const [k, v] of Object.entries(mins)) if (v > 0 && !out['p-' + k]) out['p-' + k] = 1;
        return out;
      };
      const mi = cfg.mapInfo;
      const farmProfiles = Object.fromEntries(Object.entries(mi.farmProfiles ?? {}).map(([n, p]) => [n, { ...p, interest: fix(p.interest, p.mins) }]));
      cfg = { ...cfg, version: 6, mapInfo: { ...mi, interest: fix(mi.interest, mi.mins), farmProfiles } };
      await bridge.config.set(cfg);
    }
    if ((cfg.version ?? 1) < 7) {
      // v7: interest now has 3 stars (before: 1 = nice to have, 2 = priority) → 2 and 3 stars.
      const up = (r: Record<string, number> = {}) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v > 0 ? Math.min(3, v + 1) : v]));
      const mi = cfg.mapInfo;
      const farmProfiles = Object.fromEntries(Object.entries(mi.farmProfiles ?? {}).map(([n, p]) => [n, { ...p, interest: up(p.interest) }]));
      cfg = { ...cfg, version: 7, mapInfo: { ...mi, interest: up(mi.interest), farmProfiles } };
      await bridge.config.set(cfg);
    }
    if ((cfg.version ?? 1) < 8) {
      // v8: overlay size 100% is now what used to be 80% (the current look stays the same: old scale ÷ 0.8).
      const old = cfg.hud?.scale ?? 1;
      const scale = Math.max(0.6, Math.min(1.6, Math.round((old / 0.8) * 20) / 20));
      cfg = { ...cfg, version: 8, hud: { ...cfg.hud, scale } };
      await bridge.config.set(cfg);
    }
    if ((cfg.version ?? 1) < 9) {
      // v9: PoB2 comparison hotkey without conflicting with any key already bound by the player.
      const used = new Set(
        Object.entries(cfg.hotkeys)
          .filter(([k]) => k !== 'pobCompare')
          .map(([, v]) => String(v || '').trim().toLowerCase())
          .filter(Boolean),
      );
      const current = String(cfg.hotkeys.pobCompare || '').trim();
      let pobCompare = current && !used.has(current.toLowerCase()) ? current : '';
      if (!pobCompare) {
        pobCompare = ['Shift+C', 'Ctrl+Shift+C', ''].find((cand) => !cand || !used.has(cand.toLowerCase())) ?? '';
      }
      cfg = { ...cfg, version: 9, hotkeys: { ...cfg.hotkeys, pobCompare } };
      await bridge.config.set(cfg);
    }
    if (!cfg.regex.seeded) {
      const lg = cfg.ui.lang;
      const seeds = SEED_STRINGS.map((x) => ({ ...x, name: seedName(x.id, lg, x.name), category: vendorCategory(lg) }));
      cfg = { ...cfg, regex: { ...cfg.regex, saved: [...seeds, ...cfg.regex.saved], seeded: true } };
      await bridge.config.set(cfg);
    }
    // Saves the new defaults (e.g. macros) so the main process sees them too.
    if (JSON.stringify(stored ?? {}) !== JSON.stringify(cfg)) await bridge.config.set(cfg);
    this.config.set(cfg);
    this.loaded.set(true);
    // Changes made by the main process (e.g. show/hide HUD hotkey).
    bridge.config.onChanged((c) => this.config.set(withDefaults(c)));
  }

  update(fn: (c: AppConfig) => AppConfig): void {
    const prev = this.config();
    let next = fn(structuredClone(prev));
    if (next.ui?.lang && next.ui.lang !== prev.ui?.lang) next = translateDefaults(next, next.ui.lang);
    this.config.set(next);
    void bridge.config.set(next);
  }

  patch<K extends Exclude<keyof AppConfig, 'version'>>(section: K, values: Partial<AppConfig[K]>): void {
    this.update((c) => ({ ...c, [section]: { ...c[section], ...values } }));
  }
}
