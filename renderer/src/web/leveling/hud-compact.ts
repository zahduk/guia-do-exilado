export interface HudCompactState {
  manualCompact: boolean;
  bossOverride: boolean | null;
  inBoss: boolean;
}

export interface BossContextInput {
  stepKind?: string | null;
  stepArea?: string | null;
  currentAreaId?: string | null;
  areaName?: string | null;
  optionalFocus?: boolean;
  inTown?: boolean;
}

const BOSS_AREA_PATTERN = /\b(boss|arena|pinnacle|monolith|citadel|crucible)\b/i;
const BOSS_AREA_ID_PATTERN = /_(boss|arena)$/i;
const TOWN_PATTERN = /town/i;

export function initialHudCompactState(): HudCompactState {
  return { manualCompact: false, bossOverride: null, inBoss: false };
}

export function isDedicatedBossArea(
  areaId?: string | null,
  areaName?: string | null,
): boolean {
  const id = areaId?.trim() ?? '';
  const name = areaName?.trim() ?? '';
  if (id === '' && name === '') {
    return false;
  }
  if (TOWN_PATTERN.test(id) || TOWN_PATTERN.test(name)) {
    return false;
  }
  return BOSS_AREA_PATTERN.test(id) || BOSS_AREA_PATTERN.test(name) || BOSS_AREA_ID_PATTERN.test(id);
}

export function isBossContext(input: BossContextInput): boolean {
  if (input.inTown === true) {
    return false;
  }
  const areaId = input.currentAreaId?.trim() ?? '';
  if (areaId !== '' && TOWN_PATTERN.test(areaId)) {
    return false;
  }
  if (isDedicatedBossArea(input.currentAreaId, input.areaName)) {
    return true;
  }
  if (input.stepKind === 'boss' && input.optionalFocus !== true) {
    const stepArea = input.stepArea?.trim() ?? '';
    if (areaId !== '' && stepArea !== '' && areaId === stepArea) {
      return true;
    }
    if (areaId === '') {
      return true;
    }
  }
  return false;
}

export function syncHudCompactContext(state: HudCompactState, inBoss: boolean): HudCompactState {
  if (state.inBoss === inBoss) {
    return state;
  }
  return { ...state, inBoss, bossOverride: null };
}

export function isHudCompact(state: HudCompactState, autoCompactBoss: boolean): boolean {
  if (autoCompactBoss && state.inBoss) {
    return state.bossOverride !== null ? state.bossOverride : true;
  }
  return state.manualCompact;
}

export function isAutoCompacted(state: HudCompactState, autoCompactBoss: boolean): boolean {
  return autoCompactBoss && state.inBoss && state.bossOverride === null && !state.manualCompact;
}

export function toggleHudCompact(state: HudCompactState, autoCompactBoss: boolean): HudCompactState {
  const next = !isHudCompact(state, autoCompactBoss);
  if (autoCompactBoss && state.inBoss) {
    return { ...state, bossOverride: next };
  }
  return { ...state, manualCompact: next };
}
