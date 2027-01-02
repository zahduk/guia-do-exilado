// Usage: node --no-warnings scripts/test-guide-engine.mjs
// Campaign guide (GuideEngine) driven by log events, with the real guide.json/areas.json and some small made-up guides.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInInjectionContext } from '@angular/core';
import { createApp, clock, defaultConfig, realAreas, realGuide } from './leveling-harness.mjs';

const bonuses = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../renderer/public/data/campaign-bonuses.json'), 'utf8')).bonuses;
const { guideStyleOf, optionalShown, showsLeague, visibleOptionals } = await import(pathToFileURL(path.resolve('renderer/src/web/leveling/guide-style.ts')).href);

let checked = 0;
let errors = 0;
const test = (name, fn) => {
  checked++;
  try {
    fn();
  } catch (err) {
    errors++;
    console.error(`FALHOU: ${name}\n  ${err.message}`);
  }
};

// One app session: saved step (or what another session saved), then the history area the log sends when it opens (if any).
function open({ step = null, finished = false, after, initial, config, guide, areas } = {}) {
  clock.now += 60_000;
  const app = createApp({ config, guide, areas, saved: after?.state.get() ?? { guide: { stepId: step, finished }, timer: { run: null, currentAct: 1, manualPause: false }, history: [] } });
  const e = app.engine();
  e.init();
  if (initial) app.area(initial, true);
  const go = (...ids) => {
    for (const id of ids) {
      clock.now += 30_000;
      app.area(id);
    }
  };
  return { app, e, go, id: () => e.current()?.id };
}

// ---------- saved progress ----------

test('no saved step: starts at the first step of Act 1', () => {
  const { e, id } = open();
  assert.equal(id(), 'a1-01');
  assert.equal(e.index(), 0);
  assert.equal(e.hasPrev(), false);
  assert.equal(e.currentAct(), 1);
});

test('saved step removed from the guide (a1-10) resumes where the guide says (a1-11)', () => {
  assert.equal(open({ step: 'a1-10' }).id(), 'a1-11');
});

test('saved step that no longer exists resumes at the start of its act', () => {
  assert.equal(open({ step: 'a2-99' }).id(), 'a2-01');
  assert.equal(open({ step: 'a4-77' }).id(), 'a4-01');
});

test('saved id that is not a step at all falls back to the first step', () => {
  for (const bad of ['xyz', '', 'a-1', 'A3-05']) assert.equal(open({ step: bad }).id(), 'a1-01', JSON.stringify(bad));
});

test('acts list comes from the guide in order; acts with no steps have no steps to show', () => {
  const { e } = open();
  assert.deepEqual(e.acts(), [1, 2, 3, 4, 5, 6]);
  assert.equal(e.stepsOfAct(7).length, 0);
  assert.equal(e.stepsOfAct(1)[0].id, 'a1-01');
  assert.equal(e.stepsOfAct(5)[0].id, 'a5-01');
  assert.equal(e.stepsOfAct(6)[0].id, 'a6-01');
});

test('saved "finished" only shows as finished on the last step', () => {
  assert.equal(open({ step: 'a6-05', finished: true }).e.finished(), true);
  assert.equal(open({ step: 'a2-01', finished: true }).e.finished(), false);
});

// ---------- walking the route ----------

test('Act 1 opening: each target area moves one step', () => {
  const { go, id } = open({ initial: 'g1_1' });
  assert.equal(id(), 'a1-01');
  go('g1_town');
  assert.equal(id(), 'a1-02');
  go('g1_2');
  assert.equal(id(), 'a1-05');
  go('g1_4');
  assert.equal(id(), 'a1-06');
  go('g1_5');
  assert.equal(id(), 'a1-07');
  go('g1_town');
  assert.equal(id(), 'a1-08');
});

test('the history area equal to the step target does not advance (it is where the player is, not a new entry)', () => {
  const { id } = open({ initial: 'g1_town' });
  assert.equal(id(), 'a1-01');
});

test('optional side area (Mud Burrow g1_3) does not move the step; coming back neither', () => {
  const { go, id } = open({ step: 'a1-05', initial: 'g1_2' });
  go('g1_3');
  assert.equal(id(), 'a1-05');
  go('g1_2');
  assert.equal(id(), 'a1-05');
  go('g1_4');
  assert.equal(id(), 'a1-06');
});

test('Act 3 optional areas (g3_4, g3_7, g3_9) never take the place of the main step', () => {
  for (const [step, area, side] of [['a3-03', 'g3_3', 'g3_4'], ['a3-12', 'g3_2_2', 'g3_7'], ['a3-13', 'g3_8', 'g3_9']]) {
    const { go, id } = open({ step, initial: area });
    go(side);
    assert.equal(id(), step, side);
  }
});

// Side areas with a permanent bonus: [step before, its area, side area, its step, main area after it, step there].
const ACT5_BONUS_AREAS = [
  ['a5-05', 'g5_5', 'g5_6', 'a5-05b', 'g5_7', 'a5-06'],
  ['a5-07', 'g5_8_1', 'g5_8_2', 'a5-07b', 'g5_9', 'a5-08'],
  ['a5-09', 'g5_10', 'g5_4', 'a5-09b', 'g5_11', 'a5-10'],
];

test('Act 5: each side area with a permanent bonus has its own step, and the way back keeps it until the next main area', () => {
  for (const [step, area, side, sideStep, next, nextStep] of ACT5_BONUS_AREAS) {
    const { go, id } = open({ step, initial: area });
    go(side);
    assert.equal(id(), sideStep, side);
    go('g5_town', area);
    assert.equal(id(), sideStep, `${side} → ${area}`);
    go(next);
    assert.equal(id(), nextStep, next);
  }
});

test('Act 5: with the side area done, relogging or opening the app on the way back does not ask for it again', () => {
  for (const [step, area, side, sideStep, next, nextStep] of ACT5_BONUS_AREAS) {
    const { app, go, id } = open({ step, initial: area });
    go(side, area);
    app.login();
    go(area);
    assert.equal(id(), sideStep, `relog in ${area}`);
    app.login();
    go('g5_town', area, next);
    assert.equal(id(), nextStep, `relog, then ${next}`);
    const reopened = open({ step: sideStep, initial: area });
    assert.equal(reopened.id(), sideStep, `app opened in ${area}`);
    reopened.go(next);
    assert.equal(reopened.id(), nextStep, `app opened, then ${next}`);
  }
});

test('Act 5: who skips a side area goes on with the main route, and entering it later does not go back', () => {
  for (const [step, area, side, , next, nextStep] of ACT5_BONUS_AREAS) {
    const { go, id } = open({ step, initial: area });
    go(next);
    assert.equal(id(), nextStep, next);
    go(area, side);
    assert.equal(id(), nextStep, side);
  }
});

test('Act 5: a player in the middle of it keeps the place saved by the version before', () => {
  const before = ['a5-01', 'a5-02', 'a5-03', 'a5-04', 'a5-05', 'a5-06', 'a5-07', 'a5-08', 'a5-09', 'a5-10', 'a5-11', 'a5-12', 'a5-13', 'a5-14', 'a5-15', 'a6-01', 'a6-02', 'a6-03', 'a6-04', 'a6-05'];
  for (const step of before) assert.equal(open({ step }).id(), step);
  // The app was closed with these steps saved and the player already inside the side area.
  for (const [step, , side, sideStep] of ACT5_BONUS_AREAS) assert.equal(open({ step, initial: side }).id(), sideStep, side);
});

test('Act 5: the bonus of a side area walked past is not counted as done before the act ends', () => {
  const { app } = open({ step: 'a5-06' });
  const bonuses = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../renderer/public/data/campaign-bonuses.json'), 'utf8')).bonuses;
  app.data.bonusesPt.set(bonuses);
  const stepsOf = (area) => {
    const { stepId, doneId } = app.rewards().stepsOfBonus(app.data.bonuses().find((b) => b.area === area));
    return { stepId, doneId };
  };
  for (const [, , side, sideStep] of ACT5_BONUS_AREAS) assert.deepEqual(stepsOf(side), { stepId: sideStep, doneId: 'a5-15' }, side);
  // On the main route the step itself is the proof.
  assert.deepEqual(stepsOf('g5_3_1'), { stepId: 'a5-04', doneId: 'a5-04' });
});

test('Act 5 from start to end, area by area', () => {
  const { go, id } = open({ step: 'a5-01', initial: 'g5_1' });
  const route = [
    ['g5_town', 'a5-02'], ['g5_2', 'a5-03'], ['g5_3_1', 'a5-04'], ['g5_5', 'a5-05'], ['g5_6', 'a5-05b'], ['g5_7', 'a5-06'], ['g5_8_1', 'a5-07'], ['g5_8_2', 'a5-07b'], ['g5_9', 'a5-08'],
    ['g5_10', 'a5-09'], ['g5_4', 'a5-09b'], ['g5_11', 'a5-10'], ['g5_12', 'a5-11'], ['g5_13', 'a5-12'], ['g5_14', 'a5-13'], ['g5_15', 'a5-14'], ['g5_16', 'a5-15'], ['g6_town', 'a6-01'],
  ];
  for (const [area, step] of route) {
    go(area);
    assert.equal(id(), step, area);
  }
});

test('no permanent bonus is left as an optional: each one is a reward of its own step', () => {
  const permanent = /Passive Skill Points|maximum (Life|Mana)|\+\d+ Spirit|Resistance/i;
  for (const s of realGuide.acts.flatMap((a) => a.steps)) for (const o of s.optionals ?? []) assert.ok(!permanent.test(o.reward?.items ?? ''), `${s.id}: ${o.text}`);
  const act5 = realGuide.acts.find((a) => a.act === 5).steps;
  const got = act5.filter((s) => (s.rewards ?? []).some((r) => permanent.test(r.items))).map((s) => [s.id, s.area]);
  assert.deepEqual(got, [['a5-04', 'g5_3_1'], ['a5-05b', 'g5_6'], ['a5-07b', 'g5_8_2'], ['a5-09b', 'g5_4']]);
});

test('Act 5 notes read right with the game names in Portuguese, in the app in Portuguese and in English', () => {
  const json = (file) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../renderer/public/data', file), 'utf8'));
  const none = { classes: {}, bases: {}, uniques: {}, areas: {}, items: {}, monsters: {} };
  const notes = (lang) => {
    const { app } = open({ config: { ...defaultConfig(), ui: { lang, gameNames: 'pt' } } });
    app.data.namesPt.set({ ...none, ...json('names-pt.json') });
    app.data.guideEn.set(json('en/guide.json'));
    return Object.fromEntries(app.data.allSteps().map((s) => [s.id, (s.notes ?? []).map((n) => app.data.localize(n)).join(' ')]));
  };
  const [pt, en] = ['pt-BR', 'en'].map(notes);
  assert.match(pt['a5-09b'], /^A entrada de Propriedade do Sumo Templário fica em Propriedades Caídas\./);
  assert.match(en['a5-09b'], /^The entrance to Propriedade do Sumo Templário is in Propriedades Caídas\./);
  assert.match(pt['a5-07b'], /fale com Elwynian no Refúgio para receber a recompensa\./);
  assert.match(en['a5-07b'], /talk to Elwynian in O Refúgio to get the reward\./);
});

test('Act 6 dreams in any order stay on the dreams step until Oriana\'s Dream', () => {
  for (const order of [['g6_2', 'g6_3', 'g6_4'], ['g6_4', 'g6_3', 'g6_2'], ['g6_3', 'g6_2', 'g6_4']]) {
    const { go, id } = open({ step: 'a6-01', initial: 'g6_town' });
    go('g6_1');
    for (const dream of order) {
      go(dream, 'g6_1');
      assert.equal(id(), 'a6-02', order.join(' '));
    }
    go('g6_town', 'g6_1', 'g6_5');
    assert.equal(id(), 'a6-03', order.join(' '));
  }
});

test('end of Act 1 goes into Act 2, end of Act 3 into Act 4, Act 4 into Act 5, Act 5 into Act 6', () => {
  let s = open({ step: 'a1-23', initial: 'g1_15' });
  s.go('g2_1');
  assert.equal(s.id(), 'a2-01');
  s = open({ step: 'a3-19', initial: 'g3_17' });
  s.go('g4_town');
  assert.equal(s.id(), 'a4-01');
  assert.equal(s.e.currentAct(), 4);
  s = open({ step: 'a4-22', initial: 'g4_11_2' });
  s.go('g4_town', 'g5_1');
  assert.equal(s.id(), 'a5-01');
  assert.equal(s.e.currentAct(), 5);
  s = open({ step: 'a5-15', initial: 'g5_16' });
  s.go('g5_town', 'g5_16', 'g6_town');
  assert.equal(s.id(), 'a6-01');
  assert.equal(s.e.currentAct(), 6);
});

test('Act 6 to the end, then the endgame town finishes the campaign', () => {
  const { app, e, go, id } = open({ step: 'a6-02', initial: 'g6_1' });
  go('g6_5', 'g6_6_1', 'g6_6_2');
  assert.equal(id(), 'a6-05');
  assert.equal(e.isLast(), true);
  assert.equal(e.finished(), false);
  go('g_endgame_town');
  assert.equal(e.finished(), true);
  assert.equal(app.state.get().guide.finished, true);
  assert.equal(id(), 'a6-05');
});

test('on the last step, an area past the campaign acts also ends it', () => {
  const { e, go } = open({ step: 'a6-05', initial: 'g6_6_2' });
  go('mapcreek', 'g_endgame_town');
  assert.equal(e.finished(), true);
});

test('on the last step, a waypoint back to an old act does not end it', () => {
  const { e, go } = open({ step: 'a6-05', initial: 'g6_6_2' });
  go('g6_town', 'g1_town', 'g2_3');
  assert.equal(e.finished(), false);
});

test('a finished campaign stays finished when the player logs in and visits a town, an old act or a Trial', () => {
  for (const visit of ['g4_town', 'g3_10_airlock', 'g1_town', 'g2_3', 'g6_town']) {
    const { app, e, go, id } = open({ step: 'a6-05', finished: true, initial: 'g_endgame_town' });
    app.login();
    go(visit);
    assert.equal(id(), 'a6-05', visit);
    assert.equal(e.finished(), true, visit);
    go('g_endgame_town', visit);
    assert.equal(e.finished(), true, visit);
    const reopened = open({ step: 'a6-05', finished: true, initial: visit });
    assert.equal(reopened.e.finished(), true, `app opened in ${visit}`);
  }
});

test('a finished campaign starts over for a new character at the Riverbank, by the restart button or by a picked step', () => {
  const s = open({ step: 'a6-05', finished: true, initial: 'g_endgame_town' });
  s.app.login();
  s.go('g1_1');
  assert.equal(s.id(), 'a1-01');
  assert.equal(s.e.finished(), false);
  s.go('g1_town');
  assert.equal(s.id(), 'a1-02');
  const r = open({ step: 'a6-05', finished: true });
  r.e.reset();
  assert.deepEqual([r.id(), r.e.finished()], ['a1-01', false]);
  const p = open({ step: 'a6-05', finished: true });
  p.e.goTo('a3-01');
  assert.deepEqual([p.id(), p.e.finished()], ['a3-01', false]);
});

test('next() on the last step marks it finished; going back clears it', () => {
  const { e } = open({ step: 'a6-05' });
  e.next();
  assert.equal(e.finished(), true);
  e.prev();
  assert.equal(e.finished(), false);
  assert.equal(e.current().id, 'a6-04');
});

test('mid Act 5, an unknown area does nothing', () => {
  const { e, go, id } = open({ step: 'a5-05', initial: 'g5_5' });
  go('g9_1');
  assert.equal(id(), 'a5-05');
  assert.equal(e.finished(), false);
});

test('app opened in the endgame town with the guide still in Act 6: campaign is over', () => {
  const { e, id } = open({ step: 'a6-03', initial: 'g_endgame_town' });
  assert.ok(e.finished() || id() === 'a6-05', `step ${id()}, finished ${e.finished()}`);
});

test('mid Act 6, walking into the endgame town ends the campaign on the last step', () => {
  const { e, go, id } = open({ step: 'a6-02', initial: 'g6_1' });
  go('g_endgame_town');
  assert.equal(id(), 'a6-05');
  assert.equal(e.finished(), true);
});

test('last acts played with the app closed: levelling up in a map finishes the guide', () => {
  const { app, e, go, id } = open({ step: 'a5-15', initial: 'g_endgame_town' });
  go('mapaugury');
  assert.equal(id(), 'a5-15');
  app.level('Zed', 66);
  assert.deepEqual([id(), e.finished()], ['a6-05', true]);
});

test('levelling up in a map leaves the step alone: picked by hand, automatic advance off, or a low level character', () => {
  const s = open({ step: 'a6-05', finished: true, initial: 'g_endgame_town' });
  s.e.goTo('a3-05');
  s.go('mapaugury');
  s.app.level('Zed', 80);
  assert.equal(s.id(), 'a3-05');
  const off = open({ step: 'a5-15', config: defaultConfig({ guide: { autoAdvance: false } }) });
  off.go('mapaugury');
  off.app.level('Zed', 66);
  assert.equal(off.id(), 'a5-15');
  const low = open({ step: 'a3-05' });
  low.go('mapaugury');
  low.app.level('Zed', 40);
  assert.equal(low.id(), 'a3-05');
});

// ---------- skipped steps (lookahead) ----------

test('skipping ahead in the same act syncs to the step of that area (within 8 steps)', () => {
  const { go, id } = open({ step: 'a1-02', initial: 'g1_town' });
  go('g1_9');
  assert.equal(id(), 'a1-13');
});

test('an area more than 8 steps ahead does not sync', () => {
  const { go, id } = open({ step: 'a1-02', initial: 'g1_town' });
  go('g1_8');
  assert.equal(id(), 'a1-02');
});

test('towns never trigger the lookahead', () => {
  const { go, id } = open({ step: 'a1-05', initial: 'g1_2' });
  go('g1_town');
  assert.equal(id(), 'a1-05');
});

test('a forward jump of one or more acts goes to that act (first step in that area)', () => {
  let s = open({ step: 'a1-09', initial: 'g1_4' });
  s.go('g2_town');
  assert.equal(s.id(), 'a2-02');
  s = open({ step: 'a1-09', initial: 'g1_4' });
  s.go('g3_town');
  assert.equal(s.id(), 'a3-02');
  s = open({ step: 'a2-10', initial: 'g2_4_1' });
  s.go('g4_7');
  assert.equal(s.id(), 'a4-14');
});

test('a forward jump to an act area with no step of its own goes to the start of that act', () => {
  const { go, id } = open({ step: 'a1-09', initial: 'g1_4' });
  go('g2_13');
  assert.equal(id(), 'a2-01');
});

// Each area and the step the guide shows there.
function walk({ go, id }, ...stops) {
  for (const [area, step] of stops) {
    go(area);
    assert.equal(id(), step, area);
  }
}

test('Act 1: a look into an area ahead for its waypoint does not lose the steps in between', () => {
  walk(open({ step: 'a1-06', initial: 'g1_4' }), ['g1_6', 'a1-11'], ['g1_4', 'a1-06'], ['g1_5', 'a1-07'], ['g1_town', 'a1-08'], ['g1_4', 'a1-09'], ['g1_6', 'a1-11'], ['g1_7', 'a1-12']);
  walk(open({ step: 'a1-06', initial: 'g1_4' }), ['g1_6', 'a1-11'], ['g1_town', 'a1-11'], ['g1_4', 'a1-06']);
  walk(open({ step: 'a1-18', initial: 'g1_11' }), ['g1_13_1', 'a1-20'], ['g1_11', 'a1-18'], ['g1_12', 'a1-19'], ['g1_13_1', 'a1-20'], ['g1_13_2', 'a1-21']);
});

test('jumping ahead counts what is behind as done: the guide does not go back to it alone', () => {
  walk(open({ step: 'a1-06', initial: 'g1_4' }), ['g1_6', 'a1-11'], ['g1_5', 'a1-11'], ['g1_4', 'a1-11']);
  walk(open({ step: 'a1-18', initial: 'g1_11' }), ['g1_13_1', 'a1-20'], ['g1_13_2', 'a1-21'], ['g1_12', 'a1-21'], ['g1_11', 'a1-21']);
  walk(open({ step: 'a1-12', initial: 'g1_7' }), ['g1_8', 'a1-15'], ['g1_7', 'a1-16'], ['g1_9', 'a1-16']);
  walk(open({ step: 'a4-01', initial: 'g4_town' }), ['g4_3_1', 'a4-08'], ['g4_3_2', 'a4-09'], ['g4_town', 'a4-10'], ['g4_1_1', 'a4-10'], ['g4_2_1', 'a4-10']);
  // Lachlann dead and straight on to Hunting Grounds, without the town.
  walk(open({ step: 'a1-16', initial: 'g1_7' }), ['g1_11', 'a1-18'], ['g1_7', 'a1-18']);
});

test('a look ahead is forgotten on a level-up, a login, a closed app or a step picked by hand', () => {
  const peek = () => {
    const s = open({ step: 'a1-06', initial: 'g1_4' });
    s.go('g1_6');
    return s;
  };
  const leveled = peek();
  leveled.app.level('Zed', 9);
  walk(leveled, ['g1_4', 'a1-11']);
  const relogged = peek();
  relogged.app.login();
  walk(relogged, ['g1_town', 'a1-11'], ['g1_4', 'a1-11']);
  walk(open({ after: peek().app, initial: 'g1_town' }), ['g1_4', 'a1-11']);
  const picked = peek();
  picked.e.next();
  picked.e.prev();
  walk(picked, ['g1_4', 'a1-11']);
});

// ---------- going backward ----------

test('live waypoint back to an earlier act keeps the progress', () => {
  const { go, id } = open({ step: 'a2-05', initial: 'g2_town' });
  go('g1_7', 'g1_town', 'g1_4');
  assert.equal(id(), 'a2-05');
});

test('portal to town in the middle of a boss area: the step comes back with the player, every time', () => {
  const steps = realGuide.acts.flatMap((a) => a.steps.map((s) => ({ ...s, act: a.act })));
  // Lachlann (a1-16) has its own test below.
  const inTown = steps.filter((s) => s.target === `g${s.act}_town` && s.id !== 'a1-16');
  assert.ok(inTown.length > 15);
  for (const s of inTown) {
    const next = steps[steps.indexOf(s) + 1];
    const { go, id } = open({ step: s.id, initial: s.area });
    go(s.target);
    assert.equal(id(), next.id, `${s.id}: in town`);
    go(s.area);
    assert.equal(id(), s.id, `${s.id}: back`);
    go(s.target, 'hideoutfelled', s.target, s.area);
    assert.equal(id(), s.id, `${s.id}: back again, through the hideout`);
    go(s.target, next.target);
    assert.equal(id(), steps[steps.indexOf(next) + 1].id, `${s.id}: boss killed, on with the route`);
  }
});

test('Lachlann dead and Una visited: crossing the Cemetery again to Hunting Grounds does not ask for him again', () => {
  const { go, id } = open({ step: 'a1-16', initial: 'g1_7' });
  go('g1_town', 'g1_7');
  assert.equal(id(), 'a1-17');
  go('g1_11');
  assert.equal(id(), 'a1-18');
});

test('a finished boss area does not come back: next area entered, next act reached, step picked by hand or another character', () => {
  const at = () => open({ step: 'a4-03', initial: 'g4_1_2' });
  const next = at();
  next.go('g4_town', 'g4_2_1', 'g4_1_2');
  assert.equal(next.id(), 'a4-05');
  const other = at();
  other.go('g4_town', 'g4_1_1', 'g4_1_2');
  assert.equal(other.id(), 'a4-04', 'another area first');
  const act = open({ step: 'a3-19', initial: 'g3_17' });
  act.go('g4_town', 'g3_17');
  assert.equal(act.id(), 'a4-01');
  const picked = at();
  picked.go('g4_town');
  picked.e.goTo('a4-04');
  picked.go('g4_1_2');
  assert.equal(picked.id(), 'a4-04', 'picked by hand');
  const changed = at();
  changed.go('g4_town');
  changed.e.takeOver({ stepId: 'a4-04', finished: false }, null);
  changed.go('g4_1_2');
  assert.equal(changed.id(), 'a4-04', 'another character');
});

test('app opened with the history in an earlier act: goes back to it', () => {
  assert.equal(open({ step: 'a3-05', initial: 'g1_4' }).id(), 'a1-06');
  assert.equal(open({ step: 'a4-10', initial: 'g2_town' }).id(), 'a2-02');
});

test('after the character selection, one area may go back (another character); the one after it may not', () => {
  const { app, go, id } = open({ step: 'a2-05', initial: 'g2_town' });
  app.login();
  go('g1_7');
  assert.equal(id(), 'a1-12');
  go('g1_town', 'g1_7');
  assert.equal(id(), 'a1-12');
});

test('after the character selection, a hideout first does not use up the way back', () => {
  const { app, go, id } = open({ step: 'a2-05', initial: 'g2_town' });
  app.login();
  go('hideoutfelled', 'g1_7');
  assert.equal(id(), 'a1-12');
  go('g1_town', 'g1_7');
  assert.equal(id(), 'a1-12');
});

test('after the character selection, same act: an unrelated area goes to its own step', () => {
  const { app, go, id } = open({ step: 'a1-16', initial: 'g1_7' });
  app.login();
  go('g1_4');
  assert.equal(id(), 'a1-06');
});

test('after the character selection, the current step target still just advances', () => {
  const { app, go, id } = open({ step: 'a1-01', initial: 'g1_1' });
  app.login();
  go('g1_town');
  assert.equal(id(), 'a1-02');
});

test('after the character selection, a town in the same act does not move the step', () => {
  const { app, go, id } = open({ step: 'a1-14', initial: 'g1_7' });
  app.login();
  go('g1_town');
  assert.equal(id(), 'a1-14');
});

test('log read again (a change in the settings) while visiting an old act keeps the progress', () => {
  const { app, go, id } = open({ step: 'a3-11', initial: 'g3_town' });
  go('g1_town');
  app.area('g1_town', true);
  assert.equal(id(), 'a3-11');
  go('g3_town');
  assert.equal(id(), 'a3-11');
  const done = open({ step: 'a6-05', finished: true, initial: 'g_endgame_town' });
  done.go('g1_1');
  done.app.area('g1_1', true);
  assert.deepEqual([done.id(), done.e.finished()], ['a6-05', true]);
});

test('log read again after the character selection: another character may be further back', () => {
  const { app, id } = open({ step: 'a3-11', initial: 'g3_town' });
  app.login();
  app.area('g1_4', true);
  assert.equal(id(), 'a1-06');
});

// ---------- deaths, reloads and manual moves ----------

test('death then respawn does not count as reaching the target; the next real area does', () => {
  const { app, go, id } = open({ step: 'a1-13', initial: 'g1_9' });
  app.death('Zed');
  go('g1_7');
  assert.equal(id(), 'a1-13', 'respawn area ignored');
  go('g1_9', 'g1_7');
  assert.equal(id(), 'a1-14');
});

test('respawn in town after dying: then the waypoint to the target advances', () => {
  const { app, go, id } = open({ step: 'a1-13', initial: 'g1_9' });
  app.death('Zed');
  go('g1_town', 'g1_7');
  assert.equal(id(), 'a1-14');
});

test('a death more than 5 minutes before the next area is not a respawn', () => {
  const { app, id } = open({ step: 'a1-13', initial: 'g1_9' });
  app.death('Zed');
  clock.now += 5 * 60_000 + 1;
  app.area('g1_7');
  assert.equal(id(), 'a1-14');
});

test('a party member dying does not swallow our next area', () => {
  const { app, go, id } = open({ step: 'a1-13', initial: 'g1_9' });
  app.level('Zed', 12);
  app.death('Amigo');
  go('g1_7');
  assert.equal(id(), 'a1-14');
});

test('a death in the history (initial) is not a pending respawn', () => {
  const { app, go, id } = open({ step: 'a1-13', initial: 'g1_9' });
  app.death('Zed', true);
  go('g1_7');
  assert.equal(id(), 'a1-14');
});

test('the same area generated again (reload) does not advance a step that targets it', () => {
  const { e, go, id } = open({ step: 'a1-12', initial: 'g1_7' });
  clock.now += 10_000;
  e.next();
  assert.equal(id(), 'a1-13');
  clock.now += 5_000;
  go('g1_7');
  assert.equal(id(), 'a1-13');
});

test('within 2 s of a manual move, an area change is ignored; after that it counts', () => {
  const { app, e, id } = open({ step: 'a1-01', initial: 'g1_1' });
  e.next();
  assert.equal(id(), 'a1-02');
  clock.now += 1_500;
  app.area('g1_2');
  assert.equal(id(), 'a1-02');
  clock.now += 1_000;
  app.area('g1_town');
  app.area('g1_2');
  assert.equal(id(), 'a1-05');
});

test('goTo, goToAct, reset and prev at the first step', () => {
  const { e, id } = open();
  e.goTo('a3-12');
  assert.equal(id(), 'a3-12');
  e.goTo('nope');
  assert.equal(id(), 'a3-12');
  e.goToAct(4);
  assert.equal(id(), 'a4-01');
  e.goToAct(5);
  assert.equal(id(), 'a5-01');
  e.goToAct(6);
  assert.equal(id(), 'a6-01');
  e.goToAct(7);
  assert.equal(id(), 'a6-01');
  e.reset();
  assert.equal(id(), 'a1-01');
  e.prev();
  assert.equal(id(), 'a1-01');
});

test('every move is saved in the persisted state', () => {
  const { app, go } = open({ initial: 'g1_1' });
  go('g1_town');
  assert.equal(app.state.get().guide.stepId, 'a1-02');
});

// ---------- odd area ids ----------

test('unknown, empty, hideout, map and non-campaign ids never move the step', () => {
  for (const area of ['', 'zz_unknown', 'g9_1', 'g10_1', 'hideoutfelled', 'mapcrypt', 'p1_1', 'g1_10', 'g_endgame_town']) {
    const { go, id, e } = open({ step: 'a2-05', initial: 'g2_town' });
    go(area);
    assert.equal(id(), 'a2-05', JSON.stringify(area));
    assert.equal(e.finished(), false, JSON.stringify(area));
  }
});

test('auto-advance off: no area moves the step, not even the history', () => {
  const config = defaultConfig({ guide: { autoAdvance: false } });
  const { go, id } = open({ step: 'a1-01', initial: 'g3_town', config });
  assert.equal(id(), 'a1-01');
  go('g1_town', 'g2_1');
  assert.equal(id(), 'a1-01');
});

// ---------- made-up guides: optional-tagged steps and empty data ----------

const AREAS = [
  { id: 'g1_1', act: 1 }, { id: 'g1_town', act: 1, town: true }, { id: 'g1_2', act: 1 }, { id: 'g1_3', act: 1 }, { id: 'g1_4', act: 1 }, { id: 'g1_5', act: 1 },
  { id: 'g2_1', act: 2 }, { id: 'g_endgame_town', act: 8, town: true },
];
const tagged = {
  meta: {},
  acts: [
    {
      act: 1,
      steps: [
        { id: 'a1-01', area: 'g1_1', target: 'g1_2', kind: 'travel', title: '' },
        { id: 'a1-02', area: 'g1_2', target: 'g1_4', kind: 'quest', title: '' },
        { id: 'a1-03', area: 'g1_3', target: 'g1_2', kind: 'quest', title: '', tags: ['optional'] },
        { id: 'a1-04', area: 'g1_4', target: 'g1_5', kind: 'boss', title: '' },
        { id: 'a1-05', area: 'g1_5', target: 'g2_1', kind: 'travel', title: '' },
      ],
    },
    { act: 2, steps: [{ id: 'a2-01', area: 'g2_1', kind: 'quest', title: '' }] },
  ],
};
const optionalsOff = defaultConfig({ guide: { style: 'rush' } });

test('optional-tagged steps are hidden in Basic too (no style tag = Complete only)', () => {
  const { e } = open({ guide: tagged, areas: AREAS, config: defaultConfig({ guide: { style: 'basic' } }) });
  assert.deepEqual(e.steps().map((s) => s.id), ['a1-01', 'a1-02', 'a1-04', 'a1-05', 'a2-01']);
});

test('optional-tagged steps are hidden when optionals are off', () => {
  const { e } = open({ guide: tagged, areas: AREAS, config: optionalsOff });
  assert.deepEqual(e.steps().map((s) => s.id), ['a1-01', 'a1-02', 'a1-04', 'a1-05', 'a2-01']);
});

test('saved on a hidden optional step: shows the next visible one', () => {
  const { id } = open({ step: 'a1-03', guide: tagged, areas: AREAS, config: optionalsOff });
  assert.equal(id(), 'a1-04');
});

test('optionals off: entering the optional area does not jump to the hidden step', () => {
  const { go, id } = open({ step: 'a1-02', initial: 'g1_2', guide: tagged, areas: AREAS, config: optionalsOff });
  go('g1_3');
  assert.equal(id(), 'a1-02');
  go('g1_4');
  assert.equal(id(), 'a1-04');
});

test('optionals on: entering the optional area goes to the optional step', () => {
  const { go, id } = open({ step: 'a1-02', initial: 'g1_2', guide: tagged, areas: AREAS });
  go('g1_3');
  assert.equal(id(), 'a1-03');
});

test('optionals on: reaching the main target skips the optional the player did not enter', () => {
  const { go, id } = open({ step: 'a1-02', initial: 'g1_2', guide: tagged, areas: AREAS });
  go('g1_4');
  assert.equal(id(), 'a1-04');
});

test('optionals on: reaching a target that is the optional step\'s area goes to the optional step', () => {
  const { go, id } = open({ step: 'a1-01', initial: 'g1_1', guide: tagged, areas: AREAS });
  go('g1_2');
  assert.equal(id(), 'a1-02');
  const t = open({ step: 'a1-02', initial: 'g1_2', guide: { ...tagged, acts: [{ act: 1, steps: tagged.acts[0].steps.map((x) => (x.id === 'a1-02' ? { ...x, target: 'g1_3' } : x)) }, tagged.acts[1]] }, areas: AREAS });
  t.go('g1_3');
  assert.equal(t.id(), 'a1-03');
});

test('guide not loaded yet: no current step and area events do nothing', () => {
  const { e, go } = open({ guide: null });
  assert.equal(e.current(), null);
  assert.equal(e.index(), -1);
  go('g1_town', 'g2_1');
  assert.equal(e.current(), null);
});

// ---------- texts of the real guide ----------

const areaNames = new Map(realAreas.map((a) => [a.id, a.name.replace(/^The /, '')]));
const enSteps = JSON.parse(fs.readFileSync(path.resolve('renderer/public/data/en/guide.json'), 'utf8'));

test('boss steps say who to fight or what to do, not only the area name', () => {
  for (const s of realGuide.acts.flatMap((a) => a.steps).filter((x) => x.kind === 'boss')) {
    for (const title of [s.title, enSteps[s.id].title]) {
      const rest = title.replace(/^\S+\s+/, '').replace(/^(o|a|os|as|the) /i, '').replace(areaNames.get(s.area), '').trim();
      assert.ok(rest, `${s.id}: ${title}`);
    }
  }
});

test('steps whose next area is not next door say how to get there', () => {
  // poe2db "Connections": none of these areas touches its destination.
  for (const id of ['a2-05', 'a2-19', 'a3-11', 'a3-12', 'a3-15', 'a3-16', 'a3-19', 'a4-20', 'a4-22']) {
    const s = realGuide.acts.flatMap((a) => a.steps).find((x) => x.id === id);
    assert.ok(s.notes?.length && enSteps[id].notes?.length === s.notes.length, id);
  }
});

test('a quest reward shows on one step only', () => {
  const seen = new Map();
  for (const s of realGuide.acts.flatMap((a) => a.steps)) {
    for (const r of [...(s.rewards ?? []), ...(s.optionals ?? []).map((o) => o.reward).filter(Boolean)]) {
      if (/Passive Skill Points/.test(r.items)) continue; // The Edge of Oblivion pays twice, in two areas
      const key = r.quest + '|' + r.items;
      assert.ok(!seen.has(key), `${key} em ${seen.get(key)} e ${s.id}`);
      seen.set(key, s.id);
    }
  }
  const at = (quest, items) => [...seen].find(([k]) => k.startsWith(quest + '|') && k.includes(items))?.[1];
  assert.equal(at('The Trail of Corruption', 'Level 5'), 'a1-21', 'Leitis pays after The Executioner');
  assert.equal(at('The Trail of Corruption', 'Level 7'), 'a2-09', 'Zarka pays after Halani Gates');
  assert.equal(at('Dark Mists', 'Level 13'), 'a4-06', "Tujen pays after Journey's End");
  assert.equal(at('Treasures of Utzaal', 'Level 11'), 'a3-13', 'Oswald pays for the Molten Vault');
});

// ---------- the campaign panel over the game ----------

const web = (file) => import(pathToFileURL(path.resolve('renderer/src/web', file)).href);
const ng = await import('@angular/core');
const { HudSyncService } = await web('leveling/hud-sync.service.ts');
const { LevelService } = await web('leveling/level.service.ts');
const { ToolsService } = await web('tools/tools.service.ts');
globalThis.location ??= { hash: '' };
const { CampaignState } = await web('leveling/campaign.state.ts');
const { CampaignStripComponent } = await web('leveling/campaign-strip.component.ts');
const { CampaignRewardsComponent } = await web('leveling/campaign-rewards.component.ts');

// `press`: a button of the panel. `shown`: what the panel gets.
function openHud(opts) {
  const s = open({ ...opts, config: { ...defaultConfig(), hud: {}, regex: { saved: [] }, hotkeys: {} } });
  s.app.data.bonusesPt.set(bonuses);
  const hud = { onCommand: (fn) => (hud.press = (type) => fn({ type })), onRequestState: (fn) => (hud.ask = fn), sendState: (state) => (hud.state = state) };
  globalThis.__gdeBridge.hud = hud;
  const providers = [
    { provide: ToolsService, useValue: { hudAlarms: () => [] } },
    { provide: ng.ɵChangeDetectionScheduler, useValue: { notify: () => undefined } },
    { provide: ng.ɵEffectScheduler, useValue: { add: () => undefined, schedule: () => undefined, flush: () => undefined, remove: () => undefined } },
    ...[LevelService, HudSyncService].map((service) => ({ provide: service, useFactory: () => new service(), deps: [] })),
  ];
  ng.Injector.create({ parent: s.app.injector, providers }).get(HudSyncService).init();
  return { ...s, press: hud.press, shown: () => (hud.ask(), hud.state) };
}

test('panel over the game: the right arrow goes to the next step and the left one comes back', () => {
  const { press, id } = openHud({ step: 'a2-03' });
  press('next');
  assert.equal(id(), 'a2-04');
  press('prev');
  press('prev');
  assert.equal(id(), 'a2-02');
});

// The Campaign screen on the same guide as the panel.
function screenOf(app) {
  const providers = [
    { provide: ng.ɵChangeDetectionScheduler, useValue: { notify: () => undefined } },
    { provide: CampaignState, useFactory: () => new CampaignState(), deps: [] },
  ];
  const injector = ng.Injector.create({ parent: app.injector, providers });
  const make = (C) => runInInjectionContext(injector, () => new C());
  return { state: injector.get(CampaignState), strip: make(CampaignStripComponent), rewards: make(CampaignRewardsComponent) };
}

test('panel over the game and the strip at the top count the same steps, also after a jump ahead', () => {
  const s = openHud({ step: 'a1-06', initial: 'g1_4' });
  const { state, strip } = screenOf(s.app);
  const same = (id) => {
    assert.equal(s.id(), id);
    const inStrip = strip.strip().reduce((n, a) => n + (a.pct / 100) * s.e.stepsOfAct(a.act).length, 0);
    assert.deepEqual([Math.round(s.shown().done * s.e.steps().length), Math.round(inStrip), state.stepsDone()], Array(3).fill(s.e.index()));
  };
  same('a1-06');
  s.go('g1_6');
  same('a1-11');
  s.press('next');
  same('a1-12');
  s.press('prev');
  same('a1-11');
});

test('next and previous: the permanent bonuses before the step count as done, and the ones after it do not', () => {
  const { app, e } = openHud({ step: 'a4-03' });
  const { rewards } = screenOf(app);
  const got = () => rewards.rows().filter((r) => r.b.act === 4 && r.behind).map((r) => r.b.area);
  const before = got();
  assert.ok(!before.includes('g4_2_2'));
  for (let i = 0; i < 4; i++) e.next();
  assert.ok(got().includes('g4_2_2'));
  for (let i = 0; i < 4; i++) e.prev();
  assert.deepEqual(got(), before);
});

test('panel over the game: no step notes in the panel, two in the bar, and the Act 6 bosses are in them', () => {
  const html = (file) => fs.readFileSync(path.resolve('renderer/src/web/leveling', file), 'utf8');
  assert.doesNotMatch(html('hud.component.html'), /stepNotes/);
  assert.match(html('hud-bar.component.html'), /stepNotes\.slice\(0, 2\)/);
  assert.match(openHud({ step: 'a6-02' }).shown().stepNotes.slice(0, 2).join(' '), /Asala.*Doryani.*Tavakai/);
  assert.match(enSteps['a6-02'].notes.slice(0, 2).join(' '), /Asala.*Doryani.*Tavakai/);
});

test('panel over the game: shows the permanent bonus of the step, and nothing on a step without one', () => {
  const { shown, press } = openHud({ step: 'a5-05b' });
  assert.deepEqual(shown().bonuses.map((b) => b.title), ['+2 pontos passivos']);
  press('next');
  assert.deepEqual([shown().stepTitle.startsWith('Fale com Innocence'), shown().bonuses], [true, []]);
});

test('panel over the game: the level difference is + when the character is above the area', () => {
  const { app, shown } = openHud({ step: 'a5-05', initial: 'g5_5' });
  const area = app.data.area('g5_5').levelMin;
  const diff = (over) => (app.level('Zed', area + over), shown().level.diff);
  assert.deepEqual([diff(2), diff(-3), diff(0)], ['+2', '-3', '0']);
});

test('panel over the game: the color of the level follows the experience range of the game, the same above and below the area', () => {
  const { app, shown } = openHud({ step: 'a2-15', initial: 'g2_5_2' });
  // Characters below level 16, up to 31 and up to 47: 3, 4 and 5 levels of difference are safe.
  for (const [char, safe] of [[10, 3], [21, 4], [40, 5]]) {
    app.level('Zed', char);
    const state = (diff) => {
      app.emit({ type: 'area', areaId: 'g2_5_2', areaLevel: char - diff, seed: null, time: null, initial: false });
      return shown().level.state;
    };
    for (const side of [1, -1]) {
      const got = [1, 2, safe - 1, safe, safe + 1, safe + 2].map((n) => state(n * side));
      assert.deepEqual(got, ['ok', 'ok', 'ok', 'edge', 'warn', 'danger'], `level ${char}, ${side > 0 ? 'above' : 'below'}`);
    }
  }
});

// ---------- guide style: which optionals of the real guide show ----------

const realSteps = realGuide.acts.flatMap((a) => a.steps.map((s) => ({ ...s, act: a.act, draft: false })));
const shownEn = (style) => realSteps.flatMap((s) => visibleOptionals(s, style).map((o) => `${s.id} ${typeof o === 'string' ? o : o.en}`));
const BASIC = [
  'a1-05 The Devourer (Mud Burrow)', 'a1-05 Mysterious Camp', "a1-06 The Brambleghast (arena)", "a1-06 Witch's Hut", 'a1-11 The Rotten Druid', 'a1-13 Tomb treasure',
  'a1-15 Forgotten Riches', 'a1-18 Extra ritual', 'a1-20 Crop Circle', 'a2-01 Raided Camp', 'a2-11 Golden Tomb', 'a3-01 Rootdredge (arena)',
  'a3-13 Mektul (Molten Vault)', 'a4-09 Whakapanu Island quest', 'a4-12 Abandoned Prison quest', 'a5-10 Gemling Apparatus',
];
const total = realSteps.reduce((n, s) => n + (s.optionals?.length ?? 0), 0);
const startsWithAny = (list) => (x) => list.some((p) => x.startsWith(p));

test('style Complete: every optional of the guide shows', () => {
  assert.equal(shownEn('complete').length, total);
});

test('style Rush: no extras (every permanent bonus is a step)', () => {
  assert.deepEqual(shownEn('rush'), []);
});

test('style Basic: only the gem/bonus extras', () => {
  const got = shownEn('basic');
  assert.equal(got.length, BASIC.length);
  assert.ok(got.every(startsWithAny(BASIC)), got.join(' | '));
  assert.ok(!got.some((x) => /Refined Arms|Venom Crypts|Fair Marylene|Profane Colossus|Discarded Prototype/.test(x)));
});

test('style: untagged optionals and plain strings show only in Complete', () => {
  assert.equal(optionalShown('Some text', 'complete'), true);
  assert.equal(optionalShown('Some text', 'basic'), false);
  assert.equal(optionalShown({ text: 'x' }, 'rush'), false);
  assert.equal(optionalShown({ text: 'x', style: 'basic' }, 'rush'), false);
  assert.equal(optionalShown({ text: 'x', style: 'rush' }, 'basic'), true);
});

test('style: league rewards hidden only in Rush; unknown values act as Complete', () => {
  assert.deepEqual(['complete', 'basic', 'rush'].map(showsLeague), [true, true, false]);
  assert.deepEqual([guideStyleOf('rush'), guideStyleOf('fast'), guideStyleOf(undefined), guideStyleOf(true)], ['rush', 'complete', 'complete', 'complete']);
});

// The sentence as the screen shows it: "[npc]" stands for the sign before a word.
const { GuideTextComponent } = await import(pathToFileURL(path.resolve('renderer/src/web/ui/guide-text.component.ts')).href);
const namesPt = JSON.parse(fs.readFileSync('renderer/public/data/names-pt.json', 'utf8'));
function shownText(text, { lang = 'pt-BR', gameNames = 'en', localized = false } = {}) {
  const app = createApp({ config: { ...defaultConfig(), ui: { lang, gameNames } } });
  app.data.namesPt.set(namesPt);
  const line = runInInjectionContext(app.injector, () => new GuideTextComponent());
  line.text = () => (localized ? app.data.localize(text) : text);
  line.localized = () => localized;
  return line.parts().map((p) => (p.icon ? `[${p.icon}]` : '') + p.text).join('');
}
const noteOf = (id, i = 0) => realGuide.acts.flatMap((a) => a.steps).find((s) => s.id === id).notes[i];

test('guide text: the NPC sign stays out of area and boss names', () => {
  const pt = { gameNames: 'pt' };
  assert.equal(shownText('Atravesse Halani Gates e enfrente Jamanra', pt), 'Atravesse Os Portões Halani e enfrente Jamanra');
  assert.equal(shownText('Cross Halani Gates and face Jamanra', { ...pt, lang: 'en' }), 'Cross Os Portões Halani and face Jamanra');
  assert.equal(shownText('Atravesse Halani Gates e enfrente Jamanra'), 'Atravesse Halani Gates e enfrente Jamanra');
  assert.equal(shownText("Asala's Dream e Doryani's Dream", pt), 'Sonho de Asala e Sonho de Doryani');
  for (const line of ['Derrote Doryani', 'Defeat Doryani']) assert.equal(shownText(line), line);
  assert.equal(shownText('Chefes: Asala, the Divine Sekhema; Doryani, the Prodigium.'), 'Chefes: Asala, the Divine Sekhema; Doryani, the Prodigium.');
  assert.equal(shownText("Vá até Asala's Dream e fale com Asala.", pt), 'Vá até Sonho de Asala e fale com [npc]Asala.');
  assert.equal(shownText('Fale com Una, depois use o waypoint'), 'Fale com [npc]Una, depois use o [waypoint]waypoint');
});

test('guide text: bonuses inside a sentence follow the game language', () => {
  assert.equal(shownText(noteOf('a5-07')), 'Blighted Crypt dá +40 Spirit.');
  assert.equal(shownText(noteOf('a5-07'), { gameNames: 'pt' }), 'Cripta Infestada dá +40 de espírito.');
  assert.ok(!/Resistance/.test(shownText(noteOf('a5-15'), { gameNames: 'pt' })));
  const { bonuses } = JSON.parse(fs.readFileSync('renderer/public/data/campaign-bonuses.json', 'utf8'));
  for (const b of bonuses) assert.ok(!/Sun Clan|Charm Slot|Spirit\b/.test(shownText(b.how, { gameNames: 'pt', localized: true })), b.how);
});

console.log(errors ? `\n${errors} de ${checked} testes falharam.` : `guia da campanha: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
