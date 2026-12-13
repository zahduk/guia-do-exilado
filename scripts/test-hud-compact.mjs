import assert from 'node:assert/strict';
import {
  initialHudCompactState,
  isDedicatedBossArea,
  isBossContext,
  syncHudCompactContext,
  isHudCompact,
  isAutoCompacted,
  toggleHudCompact,
} from '../renderer/src/web/leveling/hud-compact.ts';

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
  console.log(`  ok - ${name}`);
};

// 1. isDedicatedBossArea
check('isDedicatedBossArea: "Boss" in name', () => {
  assert.equal(isDedicatedBossArea(null, 'The Boss'), true);
});
check('isDedicatedBossArea: "Arena" in name', () => {
  assert.equal(isDedicatedBossArea(null, 'Glory Arena'), true);
});
check('isDedicatedBossArea: "Pinnacle" in name', () => {
  assert.equal(isDedicatedBossArea(null, 'Pinnacle of Trials'), true);
});
check('isDedicatedBossArea: "Monolith"/"Citadel"/"Crucible" in name', () => {
  assert.equal(isDedicatedBossArea(null, 'Ancient Monolith'), true);
  assert.equal(isDedicatedBossArea(null, 'Dark Citadel'), true);
  assert.equal(isDedicatedBossArea(null, 'The Crucible'), true);
});
check('isDedicatedBossArea: "_boss" area id', () => {
  assert.equal(isDedicatedBossArea('zone_boss', null), true);
});
check('isDedicatedBossArea: "_arena" area id', () => {
  assert.equal(isDedicatedBossArea('pvp_arena', null), true);
});
check('isDedicatedBossArea: normal zone returns false', () => {
  assert.equal(isDedicatedBossArea('forest_01', 'Forest'), false);
});
check('isDedicatedBossArea: town returns false', () => {
  assert.equal(isDedicatedBossArea('town_01', 'Rogue Harbour Town'), false);
  assert.equal(isDedicatedBossArea('boss_town', 'Boss Town'), false);
});
check('isDedicatedBossArea: empty id and name returns false', () => {
  assert.equal(isDedicatedBossArea('', ''), false);
  assert.equal(isDedicatedBossArea(null, null), false);
  assert.equal(isDedicatedBossArea(undefined, undefined), false);
});
check('isDedicatedBossArea: trims whitespace', () => {
  assert.equal(isDedicatedBossArea('  ', '  Arena  '), true);
});

// 2. isBossContext
check('isBossContext: boss step in matching area', () => {
  assert.equal(isBossContext({ stepKind: 'boss', stepArea: 'zone_boss', currentAreaId: 'zone_boss' }), true);
});
check('isBossContext: boss step while in town', () => {
  assert.equal(isBossContext({ stepKind: 'boss', stepArea: 'town_01', currentAreaId: 'town_01', inTown: true }), false);
});
check('isBossContext: boss step with town area id', () => {
  assert.equal(isBossContext({ stepKind: 'boss', stepArea: 'town_01', currentAreaId: 'town_01' }), false);
});
check('isBossContext: boss step when optionalFocus is true', () => {
  assert.equal(isBossContext({ stepKind: 'boss', stepArea: 'g1_2', currentAreaId: 'g1_3', optionalFocus: true }), false);
});
check('isBossContext: non-boss step in normal zone', () => {
  assert.equal(isBossContext({ stepKind: 'quest', stepArea: 'forest_01', currentAreaId: 'forest_01' }), false);
});
check('isBossContext: non-boss step in dedicated boss arena', () => {
  assert.equal(isBossContext({ stepKind: 'quest', stepArea: 'forest_01', currentAreaId: 'zone_boss' }), true);
});
check('isBossContext: non-boss step in area named Arena', () => {
  assert.equal(isBossContext({ stepKind: 'quest', currentAreaId: 'x', areaName: 'Victory Arena' }), true);
});
check('isBossContext: boss step with empty currentAreaId', () => {
  assert.equal(isBossContext({ stepKind: 'boss', stepArea: 'zone_boss', currentAreaId: '' }), true);
  assert.equal(isBossContext({ stepKind: 'boss', currentAreaId: '   ' }), true);
});
check('isBossContext: boss step mismatched area id', () => {
  assert.equal(isBossContext({ stepKind: 'boss', stepArea: 'zone_boss', currentAreaId: 'forest_01' }), false);
});

// 3. Compact state transitions
check('initial state is not compact', () => {
  const state = initialHudCompactState();
  assert.deepEqual(state, { manualCompact: false, bossOverride: null, inBoss: false });
  assert.equal(isHudCompact(state, true), false);
  assert.equal(isAutoCompacted(state, true), false);
});

check('manual toggle outside boss turns compact on and off', () => {
  let state = initialHudCompactState();
  state = toggleHudCompact(state, true);
  assert.equal(state.manualCompact, true);
  assert.equal(isHudCompact(state, true), true);
  state = toggleHudCompact(state, true);
  assert.equal(state.manualCompact, false);
  assert.equal(isHudCompact(state, true), false);
});

check('entering boss auto-compacts when autoCompactBoss is true', () => {
  let state = initialHudCompactState();
  state = syncHudCompactContext(state, true);
  assert.equal(state.inBoss, true);
  assert.equal(state.bossOverride, null);
  assert.equal(isHudCompact(state, true), true);
  assert.equal(isAutoCompacted(state, true), true);
});

check('leaving boss restores non-compact state', () => {
  let state = syncHudCompactContext(initialHudCompactState(), true);
  state = syncHudCompactContext(state, false);
  assert.equal(state.inBoss, false);
  assert.equal(state.bossOverride, null);
  assert.equal(isHudCompact(state, true), false);
  assert.equal(isAutoCompacted(state, true), false);
});

check('syncHudCompactContext returns the same reference when unchanged', () => {
  const state = initialHudCompactState();
  assert.equal(syncHudCompactContext(state, false), state);
  const inBossState = syncHudCompactContext(state, true);
  assert.equal(syncHudCompactContext(inBossState, true), inBossState);
});

check('manual override during boss expands it', () => {
  let state = syncHudCompactContext(initialHudCompactState(), true);
  state = toggleHudCompact(state, true);
  assert.equal(state.bossOverride, false);
  assert.equal(state.manualCompact, false);
  assert.equal(isHudCompact(state, true), false);
  assert.equal(isAutoCompacted(state, true), false);
});

check('manual override during boss re-compacts', () => {
  let state = syncHudCompactContext(initialHudCompactState(), true);
  state = toggleHudCompact(state, true);
  state = toggleHudCompact(state, true);
  assert.equal(state.bossOverride, true);
  assert.equal(isHudCompact(state, true), true);
  assert.equal(isAutoCompacted(state, true), false);
});

check('override stays across repeated syncHudCompactContext(true) calls', () => {
  let state = syncHudCompactContext(initialHudCompactState(), true);
  state = toggleHudCompact(state, true);
  for (let i = 0; i < 5; i += 1) {
    state = syncHudCompactContext(state, true);
    assert.equal(isHudCompact(state, true), false);
  }
});

check('leaving boss resets the override so next boss auto-compacts again', () => {
  let state = syncHudCompactContext(initialHudCompactState(), true);
  state = toggleHudCompact(state, true);
  assert.equal(isHudCompact(state, true), false);
  state = syncHudCompactContext(state, false);
  assert.equal(state.bossOverride, null);
  state = syncHudCompactContext(state, true);
  assert.equal(state.bossOverride, null);
  assert.equal(isHudCompact(state, true), true);
  assert.equal(isAutoCompacted(state, true), true);
});

check('manual compact before entering boss is preserved across boss entry', () => {
  let state = initialHudCompactState();
  state = toggleHudCompact(state, true);
  assert.equal(isHudCompact(state, true), true);
  state = syncHudCompactContext(state, true);
  assert.equal(state.manualCompact, true);
  assert.equal(state.bossOverride, null);
  assert.equal(isHudCompact(state, true), true);
  assert.equal(isAutoCompacted(state, true), false);
  state = syncHudCompactContext(state, false);
  assert.equal(state.manualCompact, true);
  assert.equal(isHudCompact(state, true), true);
});

check('autoCompactBoss false: entering boss does not change compact state', () => {
  let state = initialHudCompactState();
  state = syncHudCompactContext(state, true);
  assert.equal(state.inBoss, true);
  assert.equal(isHudCompact(state, false), false);
  assert.equal(isAutoCompacted(state, false), false);
  state = toggleHudCompact(state, false);
  assert.equal(state.manualCompact, true);
  assert.equal(state.bossOverride, null);
  assert.equal(isHudCompact(state, false), true);
  state = syncHudCompactContext(state, false);
  assert.equal(isHudCompact(state, false), true);
});

console.log(`hud compact: ${passed} testes OK`);
