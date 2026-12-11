// Pure state/logic for the Conquerors league tracker, testable without the UI.
import { CAMPAIGN_BATTLES, CHALLENGE_REWARDS, MAX_COMMANDERS, TOTAL_CHALLENGES, type FactionId } from './conquerors-data';

export interface Commander {
  id: string;
  name: string;
  // When the commander is expected back (epoch ms); 0 = no mission running.
  returnsAt: number;
  note: string;
}

export interface LeagueState {
  faction: FactionId | '';
  battlesDone: number;
  challengesDone: number;
  commanders: Commander[];
}

export const EMPTY_STATE: LeagueState = { faction: '', battlesDone: 0, challengesDone: 0, commanders: [] };

const clampInt = (v: unknown, max: number) => Math.min(max, Math.max(0, Math.floor(Number(v) || 0)));

/** Reads persisted state defensively: anything malformed falls back to empty. */
export function parseLeagueState(raw: string | null): LeagueState {
  if (!raw) return { ...EMPTY_STATE, commanders: [] };
  try {
    const data = JSON.parse(raw) as Partial<LeagueState>;
    const faction = data.faction === 'karui' || data.faction === 'ezomyte' || data.faction === 'maraketh' ? data.faction : '';
    const commanders = (Array.isArray(data.commanders) ? data.commanders : [])
      .filter((c): c is Commander => !!c && typeof c === 'object' && typeof c.id === 'string')
      .slice(0, MAX_COMMANDERS)
      .map((c) => ({
        id: c.id,
        name: String(c.name ?? '').slice(0, 60),
        returnsAt: Number.isFinite(c.returnsAt) ? Math.max(0, c.returnsAt) : 0,
        note: String(c.note ?? '').slice(0, 120),
      }));
    return {
      faction,
      battlesDone: clampInt(data.battlesDone, CAMPAIGN_BATTLES),
      challengesDone: clampInt(data.challengesDone, TOTAL_CHALLENGES),
      commanders,
    };
  } catch {
    return { ...EMPTY_STATE, commanders: [] };
  }
}

export function rewardsEarned(challengesDone: number): number {
  return CHALLENGE_REWARDS.filter((n) => challengesDone >= n).length;
}

/** Next challenge count that unlocks a Lordsworn piece; null when complete. */
export function nextRewardAt(challengesDone: number): number | null {
  return CHALLENGE_REWARDS.find((n) => challengesDone < n) ?? null;
}

/** Milliseconds until the commander returns; null = idle, 0 = already back. */
export function commanderLeftMs(commander: Commander, now: number = Date.now()): number | null {
  if (!commander.returnsAt) return null;
  return Math.max(0, commander.returnsAt - now);
}

export function canAddCommander(state: LeagueState): boolean {
  return state.commanders.length < MAX_COMMANDERS;
}
