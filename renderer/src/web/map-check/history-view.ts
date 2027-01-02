// Pure helpers of the Maps and sessions screen.
import type { I18n } from '../i18n/i18n';
import type { AtlasMap, MapRun } from './map-tracker.service';
import { playedTime } from './session-core';
import { type GainItem, type SessionGain, itemValue } from './session-gain';

type MapVisit = Pick<MapRun, 'mapId' | 'level' | 'at' | 'secs' | 'played'>;

export interface MapRow {
  map: AtlasMap;
  count: number;
  avg: number;
  topLevel: number;
  last: number;
}

export interface GainRow {
  name: string;
  icon: string;
  qty: number;
  div: number;
}

// Tier 1 waystones open level 65 areas.
const TIER_BASE = 64;
const MAX_TIER = 16;

export function clock(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function waystoneIcon(areaLevel: number): string {
  return `icons/misc/Waystone_Tier_${Math.max(1, Math.min(MAX_TIER, areaLevel - TIER_BASE))}.png`;
}

type FindMap = (mapId: string) => AtlasMap | undefined;

export function finishedRuns(runs: readonly MapRun[], find: FindMap): MapRun[] {
  return runs.filter((r) => playedTime(r) > 0 && find(r.mapId));
}

export function mapRows(runs: readonly MapVisit[], find: FindMap): MapRow[] {
  const byMap = new Map<string, MapVisit[]>();
  for (const r of runs) {
    const own = byMap.get(r.mapId);
    if (own) own.push(r);
    else byMap.set(r.mapId, [r]);
  }
  return [...byMap]
    .flatMap(([id, own]) => {
      const map = find(id);
      if (!map) return [];
      return [{ map, count: own.length, avg: Math.round(own.reduce((sum, r) => sum + playedTime(r), 0) / own.length), topLevel: Math.max(...own.map((r) => r.level)), last: Math.max(...own.map((r) => r.at)) }];
    })
    .sort((a, b) => b.count - a.count || b.last - a.last);
}

// The same currency of several sessions in one row, the most valuable first. What came in and went out at another price still counts in the total.
export function gainRows(items: readonly GainItem[]): GainRow[] {
  const rows = new Map<string, GainRow>();
  for (const it of items) {
    const old = rows.get(it.name);
    rows.set(it.name, { name: it.name, icon: old?.icon || it.icon, qty: (old?.qty ?? 0) + it.qty, div: (old?.div ?? 0) + itemValue(it) });
  }
  return [...rows.values()].filter((r) => r.qty || Math.abs(r.div) >= 0.1).sort((a, b) => Math.abs(b.div) - Math.abs(a.div) || a.name.localeCompare(b.name));
}

// Every session together. Null = none of them has a gain.
export function sumGains(gains: readonly SessionGain[]): Pick<SessionGain, 'total' | 'secs' | 'maps' | 'items'> | null {
  if (!gains.length) return null;
  const sum = (of: (g: SessionGain) => number): number => gains.reduce((n, g) => n + of(g), 0);
  return { total: sum((g) => g.total), secs: sum((g) => g.secs), maps: sum((g) => g.maps), items: gains.flatMap((g) => g.items) };
}

// Small values keep two decimals, so a gain does not show as zero.
export function signedNum(i18n: I18n, n: number): string {
  const text = Math.abs(n).toLocaleString(i18n.locale(), { maximumFractionDigits: Math.abs(n) < 1 ? 2 : 1 });
  return /[1-9]/.test(text) ? `${n > 0 ? '+' : '−'}${text}` : text;
}

export function dayOf(ms: number, now: number): 'today' | 'yesterday' | null {
  const n = new Date(now);
  const day = new Date(ms).toDateString();
  if (day === n.toDateString()) return 'today';
  return day === new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1).toDateString() ? 'yesterday' : null;
}

// Building a formatter is slow, and the open session redraws its list every second.
const formats = new Map<string, { day: Intl.DateTimeFormat; hour: Intl.DateTimeFormat }>();
function formatsOf(locale: string): { day: Intl.DateTimeFormat; hour: Intl.DateTimeFormat } {
  const saved = formats.get(locale);
  if (saved) return saved;
  const made = {
    day: new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit' }),
    hour: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }),
  };
  formats.set(locale, made);
  return made;
}

export function dayLabel(i18n: I18n, ms: number): string {
  const day = dayOf(ms, Date.now());
  return day ? i18n.t('hist.' + day) : formatsOf(i18n.locale()).day.format(ms);
}

export function hourLabel(i18n: I18n, ms: number): string {
  return formatsOf(i18n.locale()).hour.format(ms);
}

export function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
