import type { ServiceItem, ServiceKind, ServiceSchedule } from '../background/bridge';

// The player's own ads, kept on this PC: the server forgets one the moment it ends.
export interface PastAd {
  id: number;
  // Discord id of who posted it: the PC may have more than one account.
  owner: string;
  kind: ServiceKind;
  type: ServiceItem['type'];
  title: string;
  amount: number;
  currency: ServiceItem['currency'];
  qty: number | null;
  minQty: number | null;
  eta: ServiceItem['eta'];
  needs: string;
  schedule: ServiceSchedule | null;
  details: string;
  character: string;
}

export const PAST_KEY = 'gde.services.past.v1';
// The 6 that fit on the air at once, and as many that ended.
const KEEP = 12;
const SHOWN = 6;

export function readPast(text: string | null): PastAd[] {
  try {
    const list = JSON.parse(text ?? '[]') as PastAd[];
    return Array.isArray(list) ? list.filter((a) => a && Number.isSafeInteger(a.id) && typeof a.title === 'string' && (a.kind === 'service' || a.kind === 'sell')).slice(0, KEEP) : [];
  } catch {
    return [];
  }
}

const toPast = (s: ServiceItem, owner: string): PastAd => ({
  id: s.id,
  owner,
  kind: s.kind,
  type: s.type,
  title: s.title,
  amount: s.amount,
  currency: s.currency,
  qty: s.qty,
  minQty: s.minQty,
  eta: s.eta,
  needs: s.needs,
  schedule: s.schedule,
  details: s.details,
  character: s.character,
});

const same = (a: PastAd | ServiceItem, b: PastAd): boolean => a.kind === b.kind && a.type === b.type && a.title === b.title;

// Takes note of what is on the air now. An older ad with the same name gives way to the new one.
export function notePast(past: readonly PastAd[], owner: string, live: readonly ServiceItem[]): PastAd[] {
  const fresh = live.map((s) => toPast(s, owner));
  const rest = past.filter((a) => !(a.owner === owner && fresh.some((f) => f.id === a.id || same(f, a))));
  return [...fresh, ...rest].sort((a, b) => b.id - a.id).slice(0, KEEP);
}

// The ones that ended or were deleted, newest first.
export const offAir = (past: readonly PastAd[], owner: string, live: readonly ServiceItem[]): PastAd[] => past.filter((a) => a.owner === owner && !live.some((s) => s.id === a.id)).slice(0, SHOWN);
