// Whether the areas of a session match a character's saved campaign. Pure: used by CampaignCharactersService.
import { areaKind } from '../map-check/session-core';
import { ENDGAME_ACT } from './campaign-acts';

// Maps have no act; no campaign area reaches this level.
export const MAP_LEVEL = 65;
// Leveling outside every act: from here on it is the endgame, not a side area of the campaign.
export const ENDGAME_LEVEL = 60;

export interface SessionArea {
  id: string;
  level: number;
  act: number | null;
}

export interface CampaignPoint {
  act: number;
  lastAct: number;
  finished: boolean;
  // It may have gone on while the app was closed, so being ahead proves nothing.
  mayBeAhead: boolean;
}

// The level-up says who is playing: that one's campaign is over, even if the app did not see the end.
// Not in a Trial (the key sets its level, also during the campaign), nor in a friend's map: below the level of the maps, only who was in the
// endgame town counts.
export function leveledInMap(level: number, log: { areaId: () => string | null; areaLevel: () => number | null; endgameTown: boolean }): boolean {
  return level >= (log.endgameTown ? ENDGAME_LEVEL : MAP_LEVEL) && (log.areaLevel() ?? 0) >= MAP_LEVEL && areaKind(log.areaId()) === 'map';
}

export function fitsCampaign(areas: SessionArea[], at: CampaignPoint): boolean {
  // From the endgame every act is a visit, except where a new character starts.
  if (at.finished) return !areas.some((a) => a.id === 'g1_1');
  let reached = at.act;
  let first = true;
  for (const { id, level, act } of areas) {
    const endgame = act ? act >= ENDGAME_ACT : level >= MAP_LEVEL && !/hideout/i.test(id);
    if (endgame) {
      if (reached < at.lastAct && !at.mayBeAhead) return false;
      continue;
    }
    if (!act) continue;
    if (act < at.act) return false;
    if (!at.mayBeAhead && act > reached + (first ? 0 : 1)) return false;
    first = false;
    reached = Math.max(reached, act);
  }
  return true;
}
