// Pure valuation, session delta, and visual stash mapping logic for Profit & Stash.
import type { ProfitItem, ProfitNinjaCatalog } from '../background/bridge';
import { STASH_BOARD_SIZE, STASH_FARMS, type StashFrame } from './profit-stash-map';

export interface FarmTabDef {
  id: string;
  name: string;
  icon: string;
}

export const FARM_TABS: readonly FarmTabDef[] = [
  { id: 'abyss', name: 'Abyss', icon: 'skull' },
  { id: 'breach', name: 'Breach', icon: 'bolt' },
  { id: 'currency', name: 'Currency', icon: 'coins' },
  { id: 'delirium', name: 'Delirium', icon: 'snowflake' },
  { id: 'essence', name: 'Essence', icon: 'drop' },
  { id: 'expedition', name: 'Expedition', icon: 'compass' },
  { id: 'fragment', name: 'Fragment', icon: 'diamond' },
  { id: 'ritual', name: 'Ritual', icon: 'flame' },
  { id: 'socketable', name: 'Socketable', icon: 'gem' },
];

const FARM_ICON_MAP = new Map(FARM_TABS.map((f) => [f.id, f.icon]));
const ACCOUNT_RE = /^[^#\s]{2,40}#\d{3,6}$/;

const FARM_NAME_ALIASES: Record<string, RegExp> = {
  abyss: /\b(abyss|abismo)\b/i,
  breach: /\b(breach|fenda)\b/i,
  currency: /\b(currency|moedas?)\b/i,
  delirium: /\b(delirium|del[ií]rio)\b/i,
  essence: /\b(essences?|ess[eê]ncias?)\b/i,
  expedition: /\b(expedition|expedi[cç][aã]o)\b/i,
  fragment: /\b(fragments?|fragmentos?)\b/i,
  ritual: /\b(ritual)\b/i,
  socketable: /\b(socketables?|augments?|runes?|runas?|encaix[aá]veis?)\b/i,
};

// Precomputed map: farmId -> Map<coord, lowercaseItemName> for fast special-tab recognition.
const FARM_SLOT_NAMES = new Map<string, Map<string, string>>(
  FARM_TABS.map((f) => {
    const map = new Map<string, string>();
    for (const slot of STASH_FARMS[f.id]?.slots || []) {
      map.set(slot[0], slot[8].toLowerCase());
    }
    return [f.id, map];
  }),
);

export function farmIcon(farmId: string | null | undefined): string {
  return (farmId && FARM_ICON_MAP.get(farmId)) || 'bag';
}

export function normalizeAccountName(raw: string | null | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (ACCOUNT_RE.test(s)) return s;
  // GGG profile URLs encode Name#1234 as Name-1234.
  const converted = s.replace(/-(\d{3,6})$/, '#$1');
  return ACCOUNT_RE.test(converted) ? converted : '';
}

export interface PriceIndex {
  map: Map<string, number>;
  img: Map<string, string>;
  resolveIcon: (name: string, remote?: string) => string;
  exDiv: number | null;
  league: string;
  at: number;
}

export interface ProfitSnapshot {
  at: number;
  league: string;
  items: ProfitItem[];
  partial: unknown[];
  total: number;
  lastChar?: string;
}

export interface TabTotal {
  name: string;
  div: number;
  qty: number;
  unpriced: number;
  farmId: string | null;
}

export interface SessionItemDelta {
  key: string;
  name: string;
  icon: string;
  qty: number;
  div: number;
  unit: number;
  priced: boolean;
  tabs: string[];
}

export interface SessionTabDelta {
  name: string;
  farmId: string | null;
  startDiv: number;
  endDiv: number;
  div: number;
}

export interface SessionResult {
  gross: number;
  spent: number;
  div: number;
  durationMs: number;
  perHour: number | null;
  maps: number;
  perMap: number | null;
  tabs: SessionTabDelta[];
  gains: SessionItemDelta[];
  losses: SessionItemDelta[];
  unpricedStart: number;
  unpricedEnd: number;
  tradeAt: number;
  stale: boolean;
}

export interface StashSlotVm {
  coord: string;
  x: number;
  y: number;
  w: number;
  h: number;
  frame: StashFrame;
  page: number;
  name: string;
  icon: string;
  has: boolean;
  qty: number;
  unit: number;
  div: number;
  how: 'ninja' | 'own' | '';
  rank: number;
}

export interface StashTabView {
  farmId: string;
  pages: number;
  boardSize: number;
  slots: StashSlotVm[];
  loose: { name: string; icon: string; qty: number; div: number; unit: number }[];
  total: number;
  qty: number;
  unpriced: number;
}

export interface CustomStashItemVm {
  key: string;
  name: string;
  icon: string;
  qty: number;
  unit: number;
  div: number;
  how: 'ninja' | 'own' | '';
}

export interface CustomStashTabView {
  tabName: string;
  total: number;
  qty: number;
  unpriced: number;
  items: CustomStashItemVm[];
}

export function displayTabName(item: ProfitItem): string {
  return String(item.tab || '').trim() || '—';
}

export function buildPriceIndex(catalog: ProfitNinjaCatalog | null, localIcon?: (name: string) => string): PriceIndex {
  const map = new Map<string, number>();
  const img = new Map<string, string>();
  const pickLocal = (name: string) => (localIcon && name ? localIcon(name) || '' : '');
  if (catalog?.items) {
    for (const it of catalog.items) {
      if (!it.name || !(it.div > 0)) continue;
      const lower = it.name.toLowerCase();
      map.set(lower, it.div);
      const local = pickLocal(it.name);
      if (local) img.set(lower, local);
      else if (it.image) img.set(lower, it.image);
    }
  }
  const resolveIcon = (name: string, remote?: string): string => {
    const local = pickLocal(name);
    if (local) return local;
    const fromIdx = name ? img.get(name.toLowerCase()) || '' : '';
    return fromIdx || remote || '';
  };
  return {
    map,
    img,
    resolveIcon,
    exDiv: catalog?.exDiv ?? null,
    league: catalog?.league || '',
    at: catalog?.at || 0,
  };
}

export function itemKey(item: ProfitItem): string {
  const base = String(item.base || item.name || '').trim();
  if (/^Uncut (Skill|Spirit|Support) Gem$/i.test(base) && item.gemLevel > 0) {
    return `${base} (Level ${item.gemLevel})`;
  }
  return base;
}

export function valueOf(item: ProfitItem, idx: PriceIndex): { div: number; unit: number; how: 'ninja' | 'own' | '' } {
  const rarity = String(item.rarity || '');
  const isEquipRarity = /^(Unique|Rare|Magic)$/i.test(rarity);
  const stack = Math.max(1, Number(item.stack) || 1);

  if (!isEquipRarity) {
    const key = itemKey(item).toLowerCase();
    const unit = idx.map.get(key);
    if (unit && unit > 0) return { div: unit * stack, unit, how: 'ninja' };
  }

  const p = item.priced;
  if (p && p.amount > 0 && p.currency) {
    if (p.currency === 'divine') return { div: p.amount * stack, unit: p.amount, how: 'own' };
    if (p.ex != null && idx.exDiv && idx.exDiv > 0) {
      const unit = p.ex * idx.exDiv;
      return { div: unit * stack, unit, how: 'own' };
    }
  }

  return { div: 0, unit: 0, how: '' };
}

// Identifies whether a public stash tab matches one of the 9 PoE 2 special stash boards
// by comparing item coordinates + item names (works regardless of how the user named the tab).
export function inferFarmIdForTab(snap: ProfitSnapshot | null, tabName: string): string | null {
  const items = (snap?.items || []).filter((it) => displayTabName(it) === tabName);
  if (!items.length) return null;

  let bestId: string | null = null;
  let bestHits = 0;
  let bestNameBonus = 0;

  for (const f of FARM_TABS) {
    const slotMap = FARM_SLOT_NAMES.get(f.id);
    if (!slotMap) continue;
    let exactHits = 0;
    let coordHits = 0;
    for (const it of items) {
      if (it.x == null || it.y == null) continue;
      const expected = slotMap.get(`${it.x},${it.y}`);
      if (expected === undefined) continue;
      coordHits++;
      if (expected && expected === itemKey(it).toLowerCase()) exactHits++;
    }
    const nameMatch = FARM_NAME_ALIASES[f.id]?.test(tabName) ? 1 : 0;
    if (exactHits > bestHits || (exactHits === bestHits && exactHits > 0 && nameMatch > bestNameBonus)) {
      bestHits = exactHits;
      bestNameBonus = nameMatch;
      bestId = f.id;
    } else if (bestHits === 0 && nameMatch && coordHits > 0 && !bestId) {
      bestId = f.id;
    }
  }

  if (bestHits >= 2) return bestId;
  if (bestHits === 1 && (bestNameBonus > 0 || items.length <= 3)) return bestId;
  return bestHits === 0 ? bestId : null;
}

export function summarizeTabs(snap: ProfitSnapshot | null, idx: PriceIndex): TabTotal[] {
  if (!snap?.items?.length) return [];
  const byTab = new Map<string, TabTotal>();
  for (const it of snap.items) {
    const name = displayTabName(it);
    let row = byTab.get(name);
    if (!row) {
      row = { name, div: 0, qty: 0, unpriced: 0, farmId: null };
      byTab.set(name, row);
    }
    const v = valueOf(it, idx);
    row.div += v.div;
    row.qty += Math.max(1, Number(it.stack) || 1);
    if (!v.how) row.unpriced += 1;
  }
  for (const row of byTab.values()) {
    row.farmId = inferFarmIdForTab(snap, row.name);
  }
  return [...byTab.values()].sort((a, b) => b.div - a.div);
}

export function costInDiv(invest: { amount: number; cur: 'div' | 'ex' } | null | undefined, exDiv: number | null): number {
  const amt = Number(invest?.amount) || 0;
  if (!(amt > 0)) return 0;
  if (invest?.cur === 'ex') return exDiv && exDiv > 0 ? amt * exDiv : 0;
  return amt;
}

export function computeSessionResult(
  start: ProfitSnapshot,
  end: ProfitSnapshot,
  idx: PriceIndex,
  selectedTabs: readonly string[],
  invest?: { amount: number; cur: 'div' | 'ex' } | null,
  maps = 0,
): SessionResult {
  const allow = selectedTabs.length ? new Set(selectedTabs) : null;
  const keep = (it: ProfitItem) => !allow || allow.has(displayTabName(it));

  const tally = (snap: ProfitSnapshot) => {
    const byTab = new Map<string, { div: number; farmId: string | null }>();
    const byItem = new Map<
      string,
      { name: string; icon: string; qty: number; div: number; unit: number; priced: boolean; tabs: Set<string> }
    >();
    let unpriced = 0;
    let maxIndexed = 0;
    for (const it of snap.items || []) {
      if (!keep(it)) continue;
      if (it.indexed) {
        const ts = Date.parse(it.indexed);
        if (Number.isFinite(ts) && ts > maxIndexed) maxIndexed = ts;
      }
      const tName = displayTabName(it);
      const v = valueOf(it, idx);
      if (!v.how) unpriced += 1;
      const tCur = byTab.get(tName) ?? { div: 0, farmId: inferFarmIdForTab(snap, tName) };
      tCur.div += v.div;
      byTab.set(tName, tCur);

      const k = itemKey(it) || it.name || it.id;
      const stack = Math.max(1, Number(it.stack) || 1);
      const cur = byItem.get(k) ?? {
        name: k,
        icon: idx.resolveIcon(k, it.icon),
        qty: 0,
        div: 0,
        unit: v.unit,
        priced: !!v.how,
        tabs: new Set<string>(),
      };
      cur.qty += stack;
      cur.div += v.div;
      cur.tabs.add(tName);
      if (v.unit > 0) cur.unit = v.unit;
      if (v.how) cur.priced = true;
      if (!cur.icon && it.icon) cur.icon = it.icon;
      byItem.set(k, cur);
    }
    return { byTab, byItem, unpriced, maxIndexed };
  };

  const a = tally(start);
  const b = tally(end);

  const tabNames = new Set([...a.byTab.keys(), ...b.byTab.keys()]);
  const tabs: SessionTabDelta[] = [...tabNames]
    .map((name) => {
      const st = a.byTab.get(name)?.div ?? 0;
      const en = b.byTab.get(name)?.div ?? 0;
      const farmId = b.byTab.get(name)?.farmId ?? a.byTab.get(name)?.farmId ?? null;
      return { name, farmId, startDiv: st, endDiv: en, div: en - st };
    })
    .sort((x, y) => Math.abs(y.div) - Math.abs(x.div));

  const itemKeys = new Set([...a.byItem.keys(), ...b.byItem.keys()]);
  const gains: SessionItemDelta[] = [];
  const losses: SessionItemDelta[] = [];
  for (const key of itemKeys) {
    const sa = a.byItem.get(key);
    const sb = b.byItem.get(key);
    const dq = (sb?.qty ?? 0) - (sa?.qty ?? 0);
    const dd = (sb?.div ?? 0) - (sa?.div ?? 0);
    if (dq === 0 && Math.abs(dd) < 1e-6) continue;
    const tabSet = new Set<string>([...(sa?.tabs ?? []), ...(sb?.tabs ?? [])]);
    const row: SessionItemDelta = {
      key,
      name: sb?.name || sa?.name || key,
      icon: sb?.icon || sa?.icon || '',
      qty: dq,
      div: dd,
      unit: sb?.unit || sa?.unit || 0,
      priced: !!(sb?.priced || sa?.priced),
      tabs: [...tabSet],
    };
    if (dd > 1e-6 || (Math.abs(dd) <= 1e-6 && dq > 0)) gains.push(row);
    else losses.push(row);
  }
  gains.sort((x, y) => y.div - x.div || y.qty - x.qty);
  losses.sort((x, y) => x.div - y.div || x.qty - y.qty);

  const gross = tabs.reduce((sum, t) => sum + t.div, 0);
  const spent = costInDiv(invest, idx.exDiv);
  const div = gross - spent;
  const durationMs = Math.max(0, (end.at || 0) - (start.at || 0));
  const hours = durationMs / 3_600_000;
  const perHour = hours >= 1 / 60 ? div / hours : null;
  const cleanMaps = Math.max(0, Math.floor(Number(maps) || 0));
  const perMap = cleanMaps > 0 ? div / cleanMaps : null;

  return {
    gross,
    spent,
    div,
    durationMs,
    perHour,
    maps: cleanMaps,
    perMap,
    tabs,
    gains,
    losses,
    unpricedStart: a.unpriced,
    unpricedEnd: b.unpriced,
    tradeAt: b.maxIndexed,
    stale: b.maxIndexed > 0 && b.maxIndexed <= start.at,
  };
}

export function buildStashView(snap: ProfitSnapshot | null, farmId: string, idx: PriceIndex, tabName: string): StashTabView | null {
  const def = FARM_TABS.find((f) => f.id === farmId);
  const layout = STASH_FARMS[farmId];
  if (!def || !layout) return null;

  const byCoord = new Map<string, ProfitItem[]>();
  const tabItems = (snap?.items || []).filter((it) => displayTabName(it) === tabName);
  for (const it of tabItems) {
    if (it.x != null && it.y != null) {
      const coord = `${it.x},${it.y}`;
      const list = byCoord.get(coord) ?? [];
      list.push(it);
      byCoord.set(coord, list);
    }
  }

  const used = new Set<string>();
  const slots: StashSlotVm[] = layout.slots.map(([coord, x, y, cols, rows, cell, frame, page, fallbackName]) => {
    const matched = byCoord.get(coord) || [];
    if (matched.length) used.add(coord);
    const has = matched.length > 0;
    const first = matched[0];
    const name = first ? itemKey(first) || first.name || fallbackName : fallbackName;
    let qty = 0;
    let div = 0;
    let unit = 0;
    let how: 'ninja' | 'own' | '' = '';
    for (const it of matched) {
      qty += Math.max(1, Number(it.stack) || 1);
      const v = valueOf(it, idx);
      div += v.div;
      if (v.unit > 0) unit = v.unit;
      if (v.how) how = v.how;
    }
    if (!has && fallbackName) {
      unit = idx.map.get(fallbackName.toLowerCase()) ?? 0;
    }
    const icon = idx.resolveIcon(name, first?.icon);
    return {
      coord,
      x,
      y,
      w: cols * cell,
      h: rows * cell,
      frame,
      page,
      name,
      icon,
      has,
      qty,
      unit,
      div,
      how,
      rank: 0,
    };
  });

  const ranked = slots
    .filter((s) => s.has && s.div > 0)
    .sort((a, b) => b.div - a.div)
    .slice(0, 3);
  ranked.forEach((s, i) => {
    s.rank = i + 1;
  });

  const loose: StashTabView['loose'] = [];
  let looseDiv = 0;
  let looseQty = 0;
  let looseUnpriced = 0;
  for (const it of tabItems) {
    const coord = it.x != null && it.y != null ? `${it.x},${it.y}` : '';
    if (coord && used.has(coord)) continue;
    const v = valueOf(it, idx);
    const q = Math.max(1, Number(it.stack) || 1);
    looseDiv += v.div;
    looseQty += q;
    if (!v.how) looseUnpriced += 1;
    loose.push({ name: itemKey(it) || it.name || 'Item', icon: idx.resolveIcon(itemKey(it) || it.name || '', it.icon), qty: q, div: v.div, unit: v.unit });
  }

  const slotTotal = slots.reduce((sum, s) => sum + s.div, 0);
  const slotQty = slots.reduce((sum, s) => sum + (s.has ? s.qty : 0), 0);
  const slotUnpriced = slots.filter((s) => s.has && !s.how).length;

  return {
    farmId,
    pages: layout.pages,
    boardSize: STASH_BOARD_SIZE,
    slots,
    loose,
    total: slotTotal + looseDiv,
    qty: slotQty + looseQty,
    unpriced: slotUnpriced + looseUnpriced,
  };
}

export function buildCustomStashView(snap: ProfitSnapshot | null, tabName: string, idx: PriceIndex): CustomStashTabView {
  const tabItems = (snap?.items || []).filter((it) => displayTabName(it) === tabName);
  const grouped = new Map<string, CustomStashItemVm>();
  let unpriced = 0;
  for (const it of tabItems) {
    const k = itemKey(it) || it.name || it.id;
    const stack = Math.max(1, Number(it.stack) || 1);
    const v = valueOf(it, idx);
    if (!v.how) unpriced += 1;
    const prev = grouped.get(k);
    if (prev) {
      prev.qty += stack;
      prev.div += v.div;
      if (v.unit > 0) prev.unit = v.unit;
      if (v.how) prev.how = v.how;
      if (!prev.icon && it.icon) prev.icon = it.icon;
    } else {
      grouped.set(k, {
        key: k,
        name: k,
        icon: idx.resolveIcon(k, it.icon),
        qty: stack,
        unit: v.unit,
        div: v.div,
        how: v.how,
      });
    }
  }
  const items = [...grouped.values()].sort((a, b) => b.div - a.div || b.qty - a.qty);
  const total = items.reduce((sum, x) => sum + x.div, 0);
  const qty = items.reduce((sum, x) => sum + x.qty, 0);
  return { tabName, total, qty, unpriced, items };
}

export function buildLiveStashRows(
  snap: ProfitSnapshot | null,
  idx: PriceIndex,
  selectedTabs: readonly string[],
): SessionItemDelta[] {
  if (!snap?.items?.length) return [];
  const allow = selectedTabs.length ? new Set(selectedTabs) : null;
  const grouped = new Map<
    string,
    { key: string; name: string; icon: string; qty: number; div: number; unit: number; priced: boolean; tabs: Set<string> }
  >();
  for (const it of snap.items) {
    const tName = displayTabName(it);
    if (allow && !allow.has(tName)) continue;
    const k = itemKey(it) || it.name || it.id;
    const stack = Math.max(1, Number(it.stack) || 1);
    const v = valueOf(it, idx);
    const prev = grouped.get(k);
    if (prev) {
      prev.qty += stack;
      prev.div += v.div;
      prev.tabs.add(tName);
      if (v.unit > 0) prev.unit = v.unit;
      if (v.how) prev.priced = true;
      if (!prev.icon && it.icon) prev.icon = it.icon;
    } else {
      grouped.set(k, {
        key: k,
        name: k,
        icon: idx.resolveIcon(k, it.icon),
        qty: stack,
        div: v.div,
        unit: v.unit,
        priced: !!v.how,
        tabs: new Set([tName]),
      });
    }
  }
  return [...grouped.values()]
    .map((x) => ({ ...x, tabs: [...x.tabs] }))
    .sort((a, b) => b.div - a.div || b.qty - a.qty);
}

export function formatMoney(div: number, exDiv: number | null, signed = false): string {
  const abs = Math.abs(div);
  const sign = signed ? (div > 0.0001 ? '+' : div < -0.0001 ? '-' : '') : div < -0.0001 ? '-' : '';
  if (abs < 0.0001) return signed ? '0 ex' : '0';
  if (abs >= 1 || !exDiv || exDiv <= 0) {
    const n = abs >= 100 ? Math.round(abs).toString() : abs >= 10 ? abs.toFixed(1).replace(/\.0$/, '') : abs.toFixed(2).replace(/\.?0+$/, '');
    return `${sign}${n} div`;
  }
  const ex = abs / exDiv;
  const n = ex >= 100 ? Math.round(ex).toString() : ex >= 10 ? ex.toFixed(1).replace(/\.0$/, '') : ex.toFixed(1).replace(/\.0$/, '');
  return `${sign}${n === '0' ? '<0.1' : n} ex`;
}

// Formats a value in PoE 2 "Xd Yex" notation (e.g. "+10d 16ex", "-3d 203ex", "0d 4ex").
export function formatDivEx(div: number, exDiv: number | null, signed = false): string {
  const abs = Math.abs(div);
  const sign = signed ? (div > 0.0001 ? '+' : div < -0.0001 ? '-' : '') : div < -0.0001 ? '-' : '';
  if (!exDiv || exDiv <= 0) {
    const n = abs < 0.0001 ? '0' : abs >= 100 ? String(Math.round(abs)) : abs.toFixed(1).replace(/\.0$/, '');
    return `${sign}${n}d`;
  }
  if (abs < 0.0001) return `${sign}0d 0ex`;
  const exPerDiv = Math.max(1, Math.round(1 / exDiv));
  let wholeDiv = Math.floor(abs + 1e-7);
  let remEx = Math.round((abs - wholeDiv) / exDiv);
  if (remEx >= exPerDiv) {
    wholeDiv += 1;
    remEx = 0;
  }
  return `${sign}${wholeDiv}d ${remEx}ex`;
}

// Compact PoE 2 currency string for tables, breakdown, and rates (e.g. "+3.4d", "-54ex", "+117ex").
export function formatCompactMoney(div: number, exDiv: number | null, signed = false): string {
  const abs = Math.abs(div);
  const sign = signed ? (div > 0.0001 ? '+' : div < -0.0001 ? '-' : '') : div < -0.0001 ? '-' : '';
  if (abs < 0.0001) return signed ? '0ex' : '0ex';
  if (abs >= 1 || !exDiv || exDiv <= 0) {
    const n = abs >= 100 ? String(Math.round(abs)) : abs.toFixed(1).replace(/\.0$/, '');
    return `${sign}${n}d`;
  }
  const ex = abs / exDiv;
  const n = ex >= 10 ? String(Math.round(ex)) : ex >= 1 ? ex.toFixed(1).replace(/\.0$/, '') : ex.toFixed(2).replace(/\.?0+$/, '');
  return `${sign}${n === '0' ? '<0.01' : n}ex`;
}

// Formats a single-item unit price in ex (or d when >= 1 div).
export function formatUnitPrice(unitDiv: number, exDiv: number | null): string {
  if (!(unitDiv > 0)) return '?';
  if (!exDiv || exDiv <= 0 || unitDiv >= 1) {
    const n = unitDiv >= 100 ? String(Math.round(unitDiv)) : unitDiv.toFixed(2).replace(/\.?0+$/, '');
    return `${n}d`;
  }
  const ex = unitDiv / exDiv;
  if (ex >= 100) return `${Math.round(ex)}ex`;
  if (ex >= 1) return `${ex.toFixed(1).replace(/\.0$/, '')}ex`;
  if (ex >= 0.01) return `${ex.toFixed(2).replace(/\.?0+$/, '')}ex`;
  return '<0.01ex';
}

export function formatShort(div: number, exDiv: number | null): { n: string; cur: 'div' | 'ex' } {
  const inDiv = div >= 1 || !exDiv || exDiv <= 0;
  const v = inDiv ? div : div / exDiv;
  const n =
    v >= 1000
      ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k`
      : v >= 100
        ? String(Math.round(v))
        : v >= 10
          ? v.toFixed(1).replace(/\.0$/, '')
          : v.toFixed(2).replace(/\.?0+$/, '');
  return { n: n === '0' ? '<0.01' : n, cur: inDiv ? 'div' : 'ex' };
}

export function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

export function formatClock(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
