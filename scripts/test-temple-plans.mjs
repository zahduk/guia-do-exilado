// Usage: npm run test:temple-plans
// Vaal Temple, "Meu templo": the order the planner gives can be played in the game, on many different temples, and a round
// closed halfway comes back the same.
import { mock } from 'node:test';
import { useAngularSignals } from './fixtures/angular-signals.mjs';
import { collector, installTsHarness, provide } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('planos do templo');
const clipboard = { works: true, text: '' };
const bridge = { clipboard: { write: async (text) => (clipboard.works ? ((clipboard.text = text), true) : Promise.reject(new Error('clipboard busy'))) } };
class ConfigService {}
class I18n {}
class DataService {}
installTsHarness({ virtual: { '../background/bridge': { bridge }, '../background/config.service': { ConfigService }, '../i18n/i18n': { I18n }, '../background/data.service': { DataService } } });
const { signal, flush } = useAngularSignals();
const dir = '../renderer/src/web/vaal-temple/';
const E = await import(dir + 'temple-engine.ts');
const { BUILD_ROOMS, GOALS, SPECIAL_ROOMS } = await import(dir + 'temple-types.ts');
const codec = await import(dir + 'temple-codec.ts');
const at = (s) => 'ABCDEFGHI'.indexOf(s[0]) + 9 * (Number(s[1]) - 1);

// The same numbers on every computer (mulberry32).
function seeded(a) {
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const below = (n) => Math.floor(next() * n);
  return { below, pick: (list) => list[below(list.length)] };
}
const card = (r, id) => E.tile(id, 1, id === 'path' ? r.pick(E.paths) : 15);

const linkedStay = (before, after) => [...E.reachable(before)].every((i) => E.reachable(after).has(i));
const cuts = [];
// These change into other rooms side by side, and a changed room may stop linking its neighbours.
const BARRACKS = ['path', 'path', 'garrison', 'spymaster', 'commander', 'synth', 'armoury'];

// A temple in the middle of a run: rooms placed one by one as the game allows.
function temple(r, cap) {
  const cards = r.below(2) ? BUILD_ROOMS : BARRACKS;
  let b = E.putRoom(E.start(), r.below(72), E.tile('architect'), cap);
  if (r.below(2)) b = E.blockReason(b, 40, 'reward', 15) ? b : E.putRoom(b, 40, E.tile(r.pick(SPECIAL_ROOMS.slice(1))), cap);
  for (let tries = 20 + r.below(500); tries; tries--) {
    const c = card(r, r.pick(cards));
    const i = r.below(81);
    if (E.blockReason(b, i, c.id, c.mask)) continue;
    const next = E.putRoom(b, i, c, cap);
    if (!linkedStay(b, next)) cuts.push(`${c.id} em ${E.coord(i)}`);
    b = next;
  }
  return b;
}
const rooms = (b) => b.map((c) => (c ? `${c.id} ${c.t} ${c.mask}` : '')).join();
// Also what the medallions left on each room.
const marked = (b) => b.map((c) => (c ? `${c.id} ${c.t} ${c.mask} ${!!c.upgraded} ${!!c.locked} ${!!c.converted}` : '')).join();
const royalAlone = (b) => E.goalChecks(b, 'rush').some((c) => c.key === 'royal');
const MEDALS = ['lock', 'upgrade', 'reroll', 'add:smithy', 'add:garrison', 'add:generator', 'add:synth'];

// ---------- What the plan says, done in the game step by step ----------
// A round whose plan ends with the reroll medallion.
let rerolled = null;
{
  const problems = [];
  let moves = 0;
  let medals = 0;
  for (let seed = 1; seed <= 32; seed++) {
    const r = seeded(seed);
    const tier4 = r.below(2) === 1;
    const cap = E.capOf(tier4);
    const before = temple(r, cap);
    const hand = Array.from({ length: 1 + r.below(9) }, () => card(r, r.pick(BUILD_ROOMS)));
    const bag = Array.from({ length: r.below(E.MEDALLION_MAX + 1) }, () => r.pick(MEDALS));
    const goal = GOALS[seed % 3];
    const check = (good, what) => good || problems.push(`${what} (templo ${seed}, ${goal})`);
    const plan = E.planTurn(before, hand, bag, goal, tier4);
    if (plan.reroll) rerolled ??= { board: before, hand, inventory: bag, goal, tier4 };
    let b = before;
    for (const m of plan.moves) {
      const c = plan.cards[m.index];
      check(!E.blockReason(b, m.i, c.id, c.mask), `${c.id} não entra em ${E.coord(m.i)}`);
      b = E.putRoom(b, m.i, c, cap);
    }
    for (const s of plan.spend.filter((x) => bag[x.n] === 'upgrade')) {
      check(E.canRaise(b[s.i], cap), `medalhão de tier gasto à toa em ${E.coord(s.i)}`);
      b = E.raiseRoom(b, s.i, cap);
    }
    check(rooms(b) === rooms(plan.board), 'o templo mostrado não é o que sai dessas jogadas');
    check(linkedStay(before, plan.board), 'uma sala ligada ficou solta');
    check(plan.board.every((c) => !c || c.t <= cap), 'sala acima do tier permitido');
    check(royalAlone(before) || !royalAlone(plan.board), 'abre o Royal Access sem chegar à porta da Atziri');
    check(plan.spend.every((s) => bag[s.n] !== 'lock' || plan.board[s.i].locked), 'medalhão de trava sem a sala travada');
    const used = plan.moves.map((m) => m.index);
    check(new Set(used).size === used.length, 'a mesma carta usada duas vezes');
    const count = (list) => MEDALS.map((k) => list.filter((x) => x === k).length);
    const spent = [...plan.spend.map((s) => bag[s.n]), ...(plan.reroll ? ['reroll'] : [])];
    const left = count(bag).map((n, i) => n - count(spent)[i]);
    check(new Set(plan.spend.map((s) => s.n)).size === plan.spend.length && left.every((n) => n >= 0), 'medalhão que o jogador não tem');
    same(count(E.spentInventory(bag, plan)), left, `templo ${seed}: os medalhões que sobram`);
    moves += used.length;
    medals += plan.spend.length;
  }
  same(problems, [], 'ordem da rodada: o jogo aceita cada passo e o resultado é o mostrado');
  ok(moves > 60 && medals > 8, `os templos sorteados têm o que jogar (${moves} cartas, ${medals} medalhões)`);
}

// With exits to every side the way to the Architect is always possible: as many Paths as tiles in between.
{
  const missed = [];
  for (const place of ['A1', 'E1', 'I1', 'C5', 'D8', 'F9', 'I8']) {
    const i = at(place);
    const b = E.putRoom(E.start(), i, E.tile('architect'), 4);
    const gap = Math.abs((i % 9) - (E.ENTRANCE % 9)) + (8 - Math.floor(i / 9)) - 1;
    const linked = (paths) => E.goalChecks(E.planTurn(b, Array(paths).fill(E.tile('path')), [], 'rush', true).board, 'rush').find((c) => c.key === 'architect').ok;
    if (!linked(gap) || (gap && linked(gap - 1))) missed.push(place);
  }
  same(missed, [], 'rush: chega ao Architect com o menor número de Paths');
  // An open Royal Access closes after the run: the way to the door comes before any other goal.
  const royal = E.putRoom(E.start(), at('D9'), E.tile('access'), 4);
  const door = (goal) => E.goalChecks(E.planTurn(royal, Array(8).fill(E.tile('path')), [], goal, true).board, 'rush').find((c) => c.key === 'door').ok;
  same(GOALS.map(door), GOALS.map(() => true), 'Royal Access já aberto: a ordem leva até a porta da Atziri em qualquer objetivo');
}

// ---------- After the run ----------
{
  const problems = [];
  for (let seed = 1; seed <= 60; seed++) {
    const r = seeded(seed);
    let before = temple(r, 4);
    const here = before.flatMap((c, i) => (c ? [i] : []));
    for (let n = 0; n < 4; n++) before = E.raiseRoom(before, r.pick(here), 4);
    const locked = r.pick(here);
    before = before.map((c, i) => (i === locked ? { ...c, locked: true } : c));
    const lost = new Set([r.pick(here), r.pick(here), r.pick(here)]);
    const after = E.afterRun(before, lost, 4);
    const on = E.reachable(after);
    const kept = [...E.reachable(before)].filter((i) => !lost.has(i));
    if (kept.some((i) => !on.has(i))) problems.push(`templo ${seed}: uma sala que ficou perdeu a ligação`);
    if (kept.some((i) => after[i]?.id !== before[i].id)) problems.push(`templo ${seed}: uma sala que ficou mudou`);
    if ([...lost].some((i) => i !== E.ENTRANCE && after[i] && after[i].id !== 'path')) problems.push(`templo ${seed}: uma sala perdida continua`);
    if (after.some((c) => c?.locked)) problems.push(`templo ${seed}: a trava vale só uma corrida`);
    for (const b of [before, after]) if (marked(codec.readBoard(codec.packBoard(b)) ?? []) !== marked(b)) problems.push(`templo ${seed}: não volta igual do arquivo`);
  }
  same(problems, [], 'depois da corrida: só saem as salas marcadas e o resto continua ligado');
  same(cuts, [], 'uma sala que o app deixa colocar nunca solta outra');
}

// ---------- The app closed in the middle of a round ----------
mock.timers.enable({ apis: ['setTimeout'] });
const SAVED = 1000;
const disk = { temple: { current: null, saved: [], run: null } };
const config = signal(disk);
const loaded = signal(true);
let writes = 0;
provide(ConfigService, { config, loaded, update: async (fn) => (writes++, config.set(JSON.parse(JSON.stringify(fn(config()))))) });
provide(I18n, { t: (k) => k });
provide(DataService, { term: (k) => k, namesMode: () => 'en' });
const { TempleNames } = await import(dir + 'temple-names.service.ts');
provide(TempleNames, new TempleNames());
const { TempleStore } = await import(dir + 'temple.store.ts');
const { TempleRunStore } = await import(dir + 'temple-run.store.ts');
const wait = (ms) => {
  flush();
  mock.timers.tick(ms);
  flush();
};
function openApp() {
  const build = new TempleStore();
  provide(TempleStore, build);
  const run = new TempleRunStore();
  wait(SAVED);
  return { build, run };
}
const seen = (run) => [run.phase() === 'plan' ? 'cards' : run.phase(), marked(run.board()), run.hand().map((c) => c.id), run.inventory(), run.turn(), [...run.lost()], run.goal(), run.tier4()];

{
  const { build, run } = openApp();
  const reopened = (label) => {
    wait(SAVED);
    same(seen(openApp().run), seen(run), `fechar o app ${label}: a rodada volta igual`);
  };
  run.setGoal('smith');
  run.brush.set('smithy');
  run.pickCell(at('E8'));
  run.endEdit();
  ['golem', 'path', 'garrison'].forEach((id) => run.addCard(id));
  ['upgrade', 'lock'].forEach((m) => run.addMedallion(m));
  reopened('com as cartas escolhidas');
  run.solve();
  wait(50);
  same([run.phase(), run.solving()], ['plan', false], 'mostra a ordem');
  reopened('com a ordem na tela');
  const left = run.inventory().length - run.plan().spend.length;
  run.placed();
  same([run.phase(), run.inventory().length], ['after', left], 'depois de colocar, só saem os medalhões usados');
  run.pickCell(run.board().findIndex((c, i) => c && i !== E.ENTRANCE));
  reopened('marcando o que sumiu');
  run.nextTurn();
  reopened('na rodada seguinte');

  for (const [k, v] of Object.entries(rerolled)) run[k].set(v);
  const turn = run.turn();
  run.solve();
  wait(50);
  run.placed();
  const rerolls = (list) => list.filter((m) => m === 'reroll').length;
  same([run.phase(), run.turn(), run.hand().length, rerolls(rerolled.inventory) - rerolls(run.inventory())], ['cards', turn, 0, 1], 'medalhão de trocar as cartas: a mesma rodada continua e pede as cartas novas');

  // Regression: a click on the tier already marked took off the tier a medallion had given.
  run.startEdit();
  run.board.set(E.raiseRoom(E.putRoom(E.start(), at('E8'), E.tile('alchemy'), 4), at('E8'), 4));
  run.setTier(at('E8'), 2);
  same(run.board()[at('E8')].t, 2, 'ajustar salas: clicar no tier que a sala já tem não muda nada');
  run.setTier(at('E8'), 3);
  same([run.board()[at('E8')].t, E.canRaise(run.board()[at('E8')], 4)], [3, true], 'ajustar salas: clicar em outro tier muda, e a sala aceita medalhão de novo');

  build.brush.set('garrison');
  build.pickCell(at('E8'));
  build.save('Meu', false);
  wait(SAVED);
  const again = openApp().build;
  same([rooms(again.board()), again.openSaved()?.name], [rooms(build.board()), 'Meu'], 'Montar: o templo volta ligado ao arquivo salvo');
  const before = writes;
  openApp();
  same(writes - before, 0, 'abrir a tela sem mexer em nada não grava');
}

// ---------- Slow or damaged file ----------
{
  const kept = config();
  const onDisk = (x) => [x.temple.current, x.temple.run, x.temple.saved.length];
  // Until the file is read the app has the values of a new installation.
  loaded.set(false);
  config.set({ temple: { current: null, saved: [], run: null } });
  const before = writes;
  const { build, run } = openApp();
  same(writes - before, 0, 'antes de o arquivo carregar, nada é gravado');
  config.set(kept);
  loaded.set(true);
  wait(SAVED);
  same([rooms(build.board()), marked(run.board())], [rooms(codec.readBoard(kept.temple.current.cells)), marked(codec.readBoard(kept.temple.run.cells))], 'quando carrega, os templos salvos aparecem');
  same(onDisk(config()), onDisk(kept), 'e o vazio da tela não passa por cima deles');

  for (const bad of ['texto', 7, [], { cells: ['76:path:1:15:', '1:castelo:1:15:'] }]) {
    config.set({ temple: { ...kept.temple, current: bad, run: bad } });
    const { build: b, run: r } = openApp();
    same([b.board().filter(Boolean).length, r.phase(), b.saved().length], [1, 'edit', 1], `templo aberto estragado (${JSON.stringify(bad)}): começa vazio e os salvos continuam`);
  }

  // The last one has a room of a newer version of the app: that version still finds it later.
  const newer = config().temple.run;
  const { build: b, run: r } = openApp();
  same([config().temple.current, config().temple.run], [newer, newer], 'templo com uma sala que esta versão não conhece continua guardado enquanto o jogador não mexe');
  b.brush.set('garrison');
  b.pickCell(at('E8'));
  r.addCard('smithy');
  wait(SAVED);
  same([rooms(codec.readBoard(config().temple.current.cells)), config().temple.run.hand], [rooms(b.board()), ['smithy']], 'e a primeira mudança volta a ser salva');
}

// ---------- Sharing ----------
{
  const { build } = openApp();
  build.openReady('rush');
  await build.copyCurrent();
  const sent = [build.toast(), rooms(codec.fromCode(clipboard.text).board)];
  same(sent, ['temple.copy.done', rooms(build.board())], 'copiar: o código tem o templo da tela');
  clipboard.works = false;
  await build.copyCurrent();
  same(build.toast(), 'temple.copy.fail', 'copiar com a área de transferência ocupada: avisa');
  wait(4000);
  same(build.toast(), '', 'e o aviso some');
}

done();
