// Usage: npm run test:castles-war
// War history of the castles: the file the app reads, power, the land on the map and the numbers of the war report.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { installTsHarness } from './fixtures/test-harness.mjs';

// The hours below are UTC; the report cuts them by the computer's clock.
process.env.TZ = 'UTC';
const require = createRequire(import.meta.url);
const { WarReports, cleanHistory, KEEP_MS, MANUAL_MIN_MS } = require('../main/src/castles/castles-report.cjs');
installTsHarness();
const { powerTrend, fullPower, castlePower } = await import('../renderer/src/web/castles/castles-power.ts');
const geo = await import('../renderer/src/web/castles/castles-geo.ts');
const war = await import('../renderer/src/web/castles/castles-war.ts');
const { indexMap } = await import('../renderer/src/web/castles/castles-data.ts');
const { demoCastlesState, demoWarHistory } = await import('../renderer/src/web/castles/castles-demo.ts');

let checked = 0;
let errors = 0;
async function test(name, fn) {
  checked++;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
}

const LEAGUE = 'Conquerors of Wraeclast';
const H = war.HOUR;
const T0 = Date.UTC(2026, 11, 20);
const at = (h) => T0 + h * H;
const C = (index, faction, extra = {}) => ({ index, name: '', x: index, y: 0, captured: new Date(T0).toISOString(), faction, account: '', strength: 0.5, commanders: 0, adjacent: [], flags: [], underAttack: false, bloodMoon: false, ...extra });
const file = (extra = {}) => ({ v: 1, league: LEAGUE, start: T0 / 1000, updated: T0 / 1000 + 3600, source: 1, accounts: ['Ana#1111', 'Bia#2222'], places: [[1, 0, 0], [2, 4, 1]], base: [[1, 0, 0, T0 / 1000 - 60], [2, -1, -1, T0 / 1000]], changes: [[T0 / 1000 + 60, 1, 2, 1]], ...extra });

await test('arquivo do histórico: vira nomes e milissegundos; linha ruim sai, arquivo de outra liga é recusado', () => {
  const h = cleanHistory(file({ changes: [[T0 / 1000 + 60, 1, 2, 1], ['x', 1, 2, 1], [T0 / 1000, 1, 9, 1], null, [T0 / 1000, -4, 1, 1]] }), LEAGUE);
  assert.deepEqual(h.base, [{ index: 1, faction: 'Ezomyte', account: 'Ana#1111', captured: T0 - 60_000 }, { index: 2, faction: null, account: '', captured: T0 }]);
  assert.deepEqual(h.changes, [{ at: T0 + 60_000, index: 1, faction: 'Karui', account: 'Bia#2222' }]);
  for (const bad of [null, {}, file({ v: 2 }), file({ league: 'Outra' }), file({ base: {} }), file({ start: 'ontem' })]) assert.throws(() => cleanHistory(bad, LEAGUE));
});

await test('leitura: só quando pedem, com espera, sem dado do jogador no endereço; erro mostra o último histórico', async () => {
  let now = T0;
  const calls = [];
  let reply = () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(file()) });
  const r = new WarReports({ now: () => now, fetch: async (url, opts) => (calls.push([url, Object.keys(opts.headers)]), reply()) });
  const [a, b] = await Promise.all([r.get(LEAGUE), r.get(LEAGUE)]);
  assert.equal(a, b);
  assert.deepEqual(calls, [['https://raw.githubusercontent.com/zahduk/guia-do-exilado-status/castles/conquerors-of-wraeclast.json', ['Cache-Control']]]);
  now += MANUAL_MIN_MS - 1;
  await r.get(LEAGUE, true);
  assert.equal(calls.length, 1, 'atualizar cedo demais');
  now += 1;
  await r.get(LEAGUE, true);
  assert.equal(calls.length, 2);
  now += KEEP_MS - 1;
  await r.get(LEAGUE);
  assert.equal(calls.length, 2, 'abrir a aba de novo');
  now += 1;
  reply = () => ({ ok: false, status: 500 });
  const old = await r.get(LEAGUE);
  assert.deepEqual([old.status, old.history.changes.length], ['error', 1]);
  reply = () => ({ ok: false, status: 404 });
  assert.deepEqual(await r.get(LEAGUE), { status: 'none', history: null });
  assert.deepEqual(await r.get('../segredo'), { status: 'none', history: null });
  assert.equal(calls.length, 4);
});

await test('poder: a tabela por castelos da facção, e um décimo quando a força acaba', () => {
  assert.deepEqual([5, 10, 15, 60, 75, 100, 140].map(fullPower), [8285714, 8285714, 6142857, 300000, 150000, 10000, 10000]);
  const held = new Map([['Karui', 60]]);
  assert.deepEqual([0, 0.5, 1].map((strength) => castlePower(C(1, 'Karui', { strength }), held)), [30000, 165000, 300000]);
});

await test('poder por hora: inimigo ao lado tira, comandante de sobra devolve', () => {
  const list = [C(1, 'Karui', { adjacent: [2, 3, 4], strength: 0.6 }), C(2, 'Ezomyte', { commanders: 10 }), C(3, 'Maraketh'), C(4, 'Karui')];
  const by = indexMap(list);
  assert.deepEqual(powerTrend(list[0], by), { perHour: -1.5, full: false, emptyIn: 40 });
  assert.equal(powerTrend({ ...list[0], commanders: 30 }, by).perHour, -0.5);
  assert.deepEqual(powerTrend({ ...list[3], strength: 1 }, by), { perHour: 0, full: true, emptyIn: null });
  assert.equal(powerTrend(list[3], by).perHour, 0.5);
});

await test('mapa: o que está mais ao norte fica em cima, e cada facção tem terra em volta dos seus castelos', () => {
  const list = [C(1, 'Ezomyte', { x: 0, y: 9 }), C(2, 'Karui', { x: 0, y: 0 }), C(3, 'Karui', { x: 1, y: 0 })];
  const g = geo.mapGeo(list);
  assert.ok(g.pos.get(1).y < g.pos.get(2).y);
  const lands = geo.territories(g, (i) => list.find((c) => c.index === i).faction);
  assert.deepEqual(['Ezomyte', 'Karui', 'Maraketh'].map((f) => lands.get(f).split('M').length - 1), [1, 1, 0], 'os dois Karui vizinhos formam uma terra só');
  const nums = lands.get('Ezomyte').match(/-?[\d.]+/g).map(Number);
  const xs = nums.filter((_, i) => i % 2 === 0);
  const ys = nums.filter((_, i) => i % 2);
  const p = g.pos.get(1);
  assert.ok(Math.min(...xs) < p.x && Math.max(...xs) > p.x && Math.min(...ys) < p.y && Math.max(...ys) > p.y);
  assert.deepEqual(geo.mapGeo([]).pos.size, 0);
});

await test('mapa: o replay consegue redesenhar as terras várias vezes por segundo', () => {
  const s = demoCastlesState();
  const g = geo.mapGeo([...s.castles, ...s.destroyed]);
  const by = indexMap(s.castles);
  // The fastest of ten: the tests run side by side, so an average also counts the time other tests held the processor.
  let best = Infinity;
  for (let i = 0; i < 10; i++) {
    const t = performance.now();
    geo.territories(g, (k) => by.get(k)?.faction ?? null, 9);
    best = Math.min(best, performance.now() - t);
  }
  assert.ok(best < 60, `${best.toFixed(1)} ms por desenho`);
});

await test('nomes no mapa: o escolhido entra primeiro e nenhum fica em cima de outro', () => {
  const spot = (index, x, rank) => ({ index, text: 'Castelo comprido', x, y: 0, r: 15, rank });
  const out = geo.placeLabels([spot(1, 0, 4), spot(2, 20, 4), spot(3, 40, 0), spot(4, 60, 4), spot(5, 400, 4)], 12);
  assert.equal(out[0].index, 3);
  assert.ok(out.some((l) => l.index === 5));
  for (const a of out) for (const b of out) if (a !== b) assert.ok(Math.abs(a.lx - b.lx) >= 16 * 12 * 0.5 || Math.abs(a.ly - b.ly) >= 12, `${a.index} sobre ${b.index}`);
});

await test('rotas: cada par uma vez, mesmo quando só um lado lista o outro', () => {
  const list = [C(1, 'Karui', { adjacent: [2] }), C(2, 'Karui', { adjacent: [1] }), C(9, 'Karui', { adjacent: [2, 77] })];
  assert.deepEqual(geo.neighbourPairs(list, indexMap(list)).map((p) => p.map((c) => c.index)), [[1, 2], [9, 2]]);
});

const hist = (base, changes, updated = at(48)) => ({
  league: LEAGUE,
  start: T0,
  updated,
  places: base.map(([index]) => ({ index, x: index, y: 0 })),
  base: base.map(([index, faction, account, h = -10]) => ({ index, faction, account, captured: at(h) })),
  changes: changes.map(([h, index, faction, account = '']) => ({ at: at(h), index, faction, account })),
});
const small = () => hist(
  [[1, 'Ezomyte', 'Ana#1111'], [2, 'Ezomyte', 'Ana#1111'], [3, 'Karui', 'Bia#2222'], [4, 'Maraketh', 'Caio#3333']],
  [[30, 1, 'Karui', 'Bia#2222'], [31, 1, 'Karui', 'Novo#9999'], [32, 2, 'Karui', 'Bia#2222'], [40, 1, 'Ezomyte', 'Ana#1111'], [41, 4, null]],
);

await test('história: quem tinha cada castelo em cada hora, e só troca de facção conta como tomada', () => {
  const log = war.warLog(small(), [], [], 0);
  assert.deepEqual(log.takes.map((t) => [t.index, t.faction, t.account, t.fromAccount, t.held / H]), [[1, 'Karui', 'Bia#2222', 'Ana#1111', 40], [2, 'Karui', 'Bia#2222', 'Ana#1111', 42], [1, 'Ezomyte', 'Ana#1111', 'Novo#9999', 10]]);
  assert.deepEqual([...war.ownersAt(log, at(35)).values()], ['Karui', 'Karui', 'Karui', 'Maraketh']);
  assert.deepEqual([...war.ownersAt(log, at(48)).values()], ['Ezomyte', 'Karui', 'Karui', null]);
  assert.deepEqual([0, 29.9, 30, 35, 48].map((h) => Object.values(war.countsAt(log, at(h)))), [[2, 1, 1], [2, 1, 1], [1, 1, 2], [0, 1, 3], [1, 0, 2]]);
});

await test('história: a leitura do próprio app completa o que falta, e uma leitura velha não devolve castelo', () => {
  const live = (faction, h) => C(2, faction, { account: 'Ana#1111', captured: new Date(at(h)).toISOString() });
  const fresh = war.warLog(small(), [live('Ezomyte', 49)], [], at(50));
  assert.deepEqual([fresh.takes.at(-1).at, fresh.takes.at(-1).index, fresh.end], [at(49), 2, at(50)]);
  assert.equal(war.warLog(small(), [live('Ezomyte', -10)], [], at(20)).takes.length, 3);
  const late = war.warLog(small(), [live('Ezomyte', 38)], [], at(50));
  assert.deepEqual(late.steps.map((s) => s.at), late.steps.map((s) => s.at).sort((a, b) => a - b), 'tomada que o servidor perdeu entra na hora certa');
  assert.equal(war.countsAt(late, at(39)).Ezomyte, 1);
  const gone = war.warLog(small(), [], [{ index: 3 }], at(50));
  assert.equal(war.ownersAt(gone, at(50)).get(3), null);
  assert.equal(gone.takes.length, 3, 'destruído não é tomado');
});

await test('relatório: placar, trocas de liderança, horários, disputados, jogadores e recordes', () => {
  const r = war.warReport(war.warLog(small(), [], [], 0), 'day', (t) => new Date(t).getUTCHours());
  assert.deepEqual([r.from, r.to, r.partial], [at(24), at(48), false]);
  assert.deepEqual([r.takes.length, r.previousTakes, r.leader, r.second, r.leaderChanged, r.leadChanges], [3, 0, 'Karui', 'Ezomyte', true, 1]);
  assert.deepEqual([r.taken, r.lost], [{ Ezomyte: 1, Maraketh: 0, Karui: 2 }, { Ezomyte: 2, Maraketh: 0, Karui: 1 }]);
  assert.deepEqual(r.hours.map((h, i) => [i, h.n]).filter(([, n]) => n), [[6, 1], [8, 1], [16, 1]]);
  assert.ok(r.hours.every((h) => h.level === 0), 'com poucas tomadas nenhuma hora é disputada');
  assert.deepEqual([r.contested[0].index, r.contested[0].times, r.contested[0].hops.map((h) => [h.faction, h.ms / H, h.now])], [1, 2, [['Ezomyte', 40, false], ['Karui', 10, false], ['Ezomyte', 8, true]]]);
  assert.deepEqual(r.topTakers, [{ account: 'Bia#2222', faction: 'Karui', taken: 2, lost: 0, has: 2 }, { account: 'Ana#1111', faction: 'Ezomyte', taken: 1, lost: 2, has: 1 }]);
  assert.deepEqual([r.takers, r.owners], [2, 2]);
  assert.deepEqual([r.records.longest.ms / H, r.records.shortest.ms / H, r.records.most.n, r.records.most.account, r.records.busiest.n], [42, 10, 2, 'Ana#1111', 1]);
});

await test('recorde de castelos ao mesmo tempo: castelo recebido de um companheiro conta só depois da troca', () => {
  const log = war.warLog(hist([[1, 'Karui', 'Bia#2222'], [2, 'Karui', 'Novo#9999']], [[2, 2, 'Ezomyte', 'Ana#1111'], [5, 1, 'Karui', 'Novo#9999']], at(10)), [], [], 0);
  assert.equal(war.warReport(log, 'all').records.most.n, 1);
  assert.equal(log.takes.length, 1);
  const live = war.warLog(hist([[1, 'Karui', 'Bia#2222']], [], at(5)), [C(1, 'Karui', { account: 'Novo#9999', captured: new Date(at(6)).toISOString() })], [], at(7));
  assert.deepEqual([live.takes.length, live.holds.get(1).map((h) => h.account)], [0, ['Novo#9999']]);
});

await test('relatório: horas tranquilas, médias e disputadas', () => {
  const changes = [];
  const put = (hour, n) => { for (let i = 0; i < n; i++) changes.push([24 + hour + i / 20, 1, changes.length % 2 ? 'Ezomyte' : 'Karui', 'X#1111']); };
  put(1, 2); put(5, 4); put(9, 6);
  const r = war.warReport(war.warLog(hist([[1, 'Ezomyte', 'X#1111']], changes), [], [], 0), 'day', (t) => new Date(t).getUTCHours());
  assert.deepEqual([1, 5, 9, 12].map((h) => r.hours[h].level), [0, 1, 2, 0]);
  assert.equal(r.peakHour, 9);
});

await test('relatório: hora que o histórico cobriu duas vezes não parece mais disputada', () => {
  const steady = Array.from({ length: 120 }, (_, i) => [i / 4 + 0.05, 1, i % 2 ? 'Karui' : 'Ezomyte', 'X#1111']);
  const r = war.warReport(war.warLog(hist([[1, 'Karui', 'X#1111']], steady, at(30)), [], [], 0), 'all', (t) => new Date(t).getUTCHours());
  assert.deepEqual([r.hours[2].n, r.hours[12].n], [8, 4]);
  assert.deepEqual([...new Set(r.hours.map((h) => `${h.rate} ${h.level}`))], ['4 2']);
});

await test('relatório: hora que o histórico ainda não cobriu não conta como tranquila', () => {
  const utc = (t) => new Date(t).getUTCHours();
  const seen = (from, to, period = 'day') => war.warReport(war.warLog({ ...hist([[1, 'Karui', 'Bia#2222']], [], at(to)), start: at(from) }, [], [], 0), period, utc).hours.flatMap((h, i) => (h.seen ? [i] : []));
  assert.deepEqual(seen(3.6, 5.6), [3, 4, 5]);
  assert.deepEqual(seen(3.6, 6.1), [3, 4, 5, 6]);
  assert.deepEqual(seen(22.5, 25.2), [0, 1, 22, 23]);
  assert.equal(seen(0, 60).length, 24);
  assert.equal(seen(0, 60, 'all').length, 24);
});

await test('relatório: histórico curto, sem tomada nenhuma ou recém-criado não quebra', () => {
  const log = war.warLog(hist([[1, 'Karui', 'Bia#2222'], [2, 'Ezomyte', 'Ana#1111']], [], at(5)), [], [], 0);
  for (const p of ['day', 'week', 'all']) {
    const r = war.warReport(log, p);
    assert.deepEqual([r.from, r.partial, r.takes.length, r.previousTakes, r.leader, r.peakHour, r.contested, r.records.longest], [T0, p !== 'all', 0, null, null, -1, [], null]);
  }
  const zero = war.warLog(hist([[1, 'Karui', 'Bia#2222']], [], T0), [], [], 0);
  const pts = war.chartPoints(zero, zero.start, zero.end, 13);
  assert.ok(pts.every((p) => p.counts.Karui === 1));
});

await test('gráfico: as pontas são o número exato e nenhuma facção some no meio', () => {
  const log = war.warLog(demoWarHistory(), demoCastlesState().castles, demoCastlesState().destroyed, Date.now());
  const r = war.warReport(log, 'week');
  const pts = war.chartPoints(log, r.from, r.to, 33);
  assert.deepEqual([pts[0].counts, pts.at(-1).counts], [r.before, r.now]);
  assert.deepEqual([pts[0].at, pts.at(-1).at], [r.from, r.to]);
  const now = demoCastlesState().castles.reduce((m, c) => ({ ...m, [c.faction]: (m[c.faction] ?? 0) + 1 }), {});
  assert.deepEqual({ ...r.now }, { Ezomyte: now.Ezomyte, Maraketh: now.Maraketh, Karui: now.Karui }, 'o fim da história é o placar de agora');
});

console.log(errors ? `\n${errors} de ${checked} teste(s) falharam.` : `guerra dos castelos: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
