// The stash setup as the card over the game and the Stash Tracker screen show it. Pure: no Angular.
import type { StashSetupCard } from '../../../../ipc/types';

// One picture per stash, in the order of the card.
const PICS = ['abyss-preserved-cranium', 'breach-breachstone', 'currency-divine', 'fragments-simulacrum', 'essences-perfect-essence-of-the-body', 'expedition-expedition-logbook', 'fragments-kulemaks-invitation', 'ritual-omen-of-light', 'runes-greater-desert-rune', 'lineagesupportgems-kulemaks-dominion'];

export const setupPic = (i: number): string => `icons/ninja/${PICS[i]}.png`;

export interface SetupLabel {
  key: string;
  params?: Record<string, string | number>;
}

// named = already renamed in this round, not checked yet.
export type SetupMark = 'now' | 'named' | 'todo' | 'skipped' | 'checking' | 'found' | 'missing' | 'unchecked';

export interface SetupRow {
  name: string;
  code: string;
  pic: string;
  mark: SetupMark;
}

export function problemText(p: StashSetupCard['problem']): SetupLabel | null {
  if (!p) return null;
  if (p.code === 'wait') return { key: 'setup.wait', params: { s: p.retry } };
  return { key: p.code === 'login' ? 'setup.login' : 'setup.failed' };
}

function markOf(card: StashSetupCard, i: number): SetupMark {
  const { status } = card.stashes[i];
  if (card.phase === 'step' && i === card.index) return 'now';
  if (status === 'skipped') return 'skipped';
  if (card.phase === 'travel') return 'named';
  if (status === 'found') return 'found';
  if (card.phase === 'step') return i < card.index ? 'named' : 'todo';
  if (card.phase === 'check') return 'checking';
  return card.problem ? 'unchecked' : 'missing';
}

export function setupRows(card: StashSetupCard): SetupRow[] {
  return card.stashes.map((s, i) => ({ name: s.name, code: s.code, pic: setupPic(i), mark: markOf(card, i) }));
}

const missingNames = (card: StashSetupCard): string[] => card.stashes.filter((s) => !s.status).map((s) => s.name);

export const hasMissing = (card: StashSetupCard): boolean => missingNames(card).length > 0;

export function setupText(card: StashSetupCard): { title: SetupLabel | { raw: string }; sub: SetupLabel | null } {
  const problem = problemText(card.problem);
  if (card.phase === 'step') return { title: { raw: card.stashes[card.index].name }, sub: { key: 'setup.step', params: { a: card.index + 1, b: card.stashes.length } } };
  if (card.phase === 'travel') return { title: { key: 'setup.travel' }, sub: problem ?? { key: 'setup.travel.d' } };
  const expected = card.stashes.filter((s) => s.status !== 'skipped').length;
  if (!expected) return { title: { key: 'setup.none' }, sub: null };
  const count = { key: 'setup.count', params: { a: card.stashes.filter((s) => s.status === 'found').length, b: expected } };
  if (card.phase === 'check') return { title: { key: 'setup.checking' }, sub: count };
  const missing = missingNames(card);
  if (!missing.length) return { title: count, sub: { key: 'setup.ready' } };
  return { title: count, sub: problem ?? (missing.length === 1 ? { key: 'setup.look', params: { name: missing[0] } } : { key: 'setup.lookN', params: { n: missing.length } }) };
}
