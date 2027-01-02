// Usage: npm run test:sessions
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, installTsHarness, provide } from './fixtures/test-harness.mjs';
import { registerHooks } from 'node:module';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (spec.startsWith('.') && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const sc = await import('../renderer/src/web/map-check/session-core.ts');

const T0 = 1_800_000_000_000;
const SEC = 1000;
const MIN = 60 * SEC;

// Area kinds from the Client.txt area IDs.
assert.equal(sc.areaKind('mapaugury'), 'map', 'mapa');
assert.equal(sc.areaKind('MapBurialBog_NoBoss'), 'map', 'mapa sem chefe');
assert.equal(sc.areaKind('hideoutfelled'), 'hideout', 'esconderijo');
assert.equal(sc.areaKind('maphideoutcanal'), 'hideout', 'esconderijo com prefixo de mapa');
assert.equal(sc.areaKind('g1_town'), 'town', 'cidade do ato');
assert.equal(sc.areaKind('g_endgame_town'), 'town', 'cidade do endgame');
assert.equal(sc.areaKind('g1_2'), 'other', 'área da campanha');
assert.equal(sc.areaKind(null), 'other', 'sem área');
// IDs seen in a real PoE 2 Client.txt (Generating level ... area "X").
for (const [id, kind] of [
  ['PlayerAtlasHideout', 'hideout'],
  ['MapHideoutCanal_Claimable', 'hideout'],
  ['HideoutRemidusMonastery_', 'hideout'],
  ['P2_Town', 'town'],
  ['MapUberBoss_Ritual', 'map'],
  ['MapSpring_', 'map'],
  ['Abyss_Hub', 'other'],
  ['Abyss_Depths1', 'map'],
  ['ExpeditionLogBook_Tundra', 'map'],
  ['RitualLeagueBoss', 'map'],
  ['BreachDomain_01', 'map'],
]) {
  assert.equal(sc.areaKind(id), kind, `área real ${id}`);
}

// Endgame runs without "Map" in the id, and what is left out of them: names and levels are in PoB2's WorldAreas.
for (const [id, kind] of [
  ['Conquerors_Prison_Endgame', 'map'],
  ['Conquerors_Village_Offense_Endgame_Story', 'map'],
  ['Conquerors_Castle_Karui', 'map'],
  ['Conquerors_Castle_Vampire_Arena', 'map'],
  ['ExpeditionLeagueBoss', 'map'],
  ['Abyss_Pinnacle', 'map'],
  // The Simulacrum: its id ends in "town", as the one of another Delirium area.
  ['Delirium_Act1Town', 'map'],
  ['Delirium_Act3Town', 'other'],
  // The same battle in the campaign, the recruiter, and a castle that may be the player's own.
  ['Conquerors_Prison', 'other'],
  ['Conquerors_Endgame_Recruit', 'other'],
  ['Conquerors_Castle_KaruiPvP', 'other'],
  // The Trials use one id in the campaign and in the endgame.
  ['Sanctum_1', 'other'],
  ['G3_10', 'other'],
]) {
  assert.equal(sc.areaKind(id), kind, `área ${id}`);
}
// Side areas of a logbook (PoB2's WorldAreas); the ones with an act are met in the campaign.
assert.equal(sc.areaKind('ExpeditionSubArea_OlrothBoss'), 'map', 'chefe do diário');
assert.equal(sc.areaKind('ExpeditionSubArea_Kalguur'), 'map', 'caverna do diário');
assert.equal(sc.areaKind('ExpeditionSubArea_Kalguur_Act1'), 'other', 'a caverna da campanha');

// Runs one tick per second for `secs` seconds with the same input.
function run(st, secs, input) {
  let state = st;
  for (let i = 0; i < secs; i++) {
    const now = state.lastTick + SEC;
    const r = sc.tick(state, { idleSec: 0, gameGone: false, paused: false, blind: false, idleEndMin: 30, areaId: null, ...input, now });
    state = r.state;
    if (r.ended) return { state, ended: r.ended };
  }
  return { state, ended: null };
}

const start = () => ({ open: sc.newSession(T0, 'Kaelith', 90), lastTick: T0, loadingSince: null, lastLogAt: T0 });

// Time goes to the kind of the current area; loading counts first.
{
  let st = { ...start(), loadingSince: T0 };
  ({ state: st } = run(st, 5, { areaId: 'mapaugury' }));
  assert.equal(st.open.time.loading, 5, '5 s carregando');
  st = { ...st, loadingSince: null };
  ({ state: st } = run(st, 240, { areaId: 'mapaugury' }));
  ({ state: st } = run(st, 60, { areaId: 'hideoutfelled' }));
  ({ state: st } = run(st, 30, { areaId: 'g1_town' }));
  ({ state: st } = run(st, 20, { areaId: 'g1_2' }));
  assert.deepEqual(st.open.time, { map: 240, hideout: 60, town: 30, loading: 5, other: 20 }, 'tempo por tipo de área');
  assert.equal(sc.playedSecs(st.open), 355, 'soma do tempo jogado');
  assert.equal(st.open.end, T0 + 355 * SEC, 'fim acompanha o último segundo jogado');
}

// AFK seconds are not counted; loading still is.
{
  let st = start();
  ({ state: st } = run(st, 10, { areaId: 'mapaugury', idleSec: sc.AFK_SECONDS }));
  assert.equal(sc.playedSecs(st.open), 0, 'parado não conta');
  st = { ...st, loadingSince: st.lastTick };
  ({ state: st } = run(st, 4, { areaId: 'mapaugury', idleSec: 20 }));
  assert.equal(st.open.time.loading, 4, 'tela de carregamento conta mesmo sem mexer');
}

// A stuck loading (no "loaded" line) stops counting as loading after 2 min.
{
  let st = { ...start(), loadingSince: T0 };
  ({ state: st } = run(st, 150, { areaId: 'mapaugury' }));
  assert.equal(st.open.time.loading, 119, 'carregamento limitado a 2 min');
  assert.equal(st.open.time.map, 31, 'o resto vai para o mapa');
}

// End by inactivity, by the configured minutes.
{
  let st = start();
  ({ state: st } = run(st, 60, { areaId: 'mapaugury' }));
  const r1 = run(st, 1, { areaId: 'mapaugury', idleSec: 29 * 60 });
  assert.equal(r1.ended, null, '29 min parado ainda não encerra');
  const r2 = run(st, 1, { areaId: 'mapaugury', idleSec: 30 * 60 });
  assert.equal(r2.ended?.endedBy, 'idle', '30 min parado encerra');
  assert.equal(r2.ended.end, T0 + 60 * SEC, 'fim é o último momento jogado');
  assert.equal(r2.state.open, null, 'sem sessão aberta depois do fim');
  const r3 = run(st, 1, { areaId: 'mapaugury', idleSec: 10 * 60, idleEndMin: 10 });
  assert.equal(r3.ended?.endedBy, 'idle', 'tempo configurável (10 min)');
  const r4 = run(st, 1, { areaId: 'mapaugury', idleSec: 4 * 60, idleEndMin: 1 });
  assert.equal(r4.ended, null, 'mínimo de 5 min mesmo com valor menor');
}

// End when the game closes.
{
  let st = start();
  ({ state: st } = run(st, 90, { areaId: 'hideoutfelled' }));
  const r = run(st, 1, { gameGone: true });
  assert.equal(r.ended?.endedBy, 'closed', 'jogo fechado encerra');
  assert.equal(sc.playedSecs(r.ended), 90, 'tempo guardado');
}

// A long jump (PC asleep) adds at most 5 s.
{
  const st = start();
  const r = sc.tick(st, { now: T0 + 10 * MIN, areaId: 'mapaugury', idleSec: 0, gameGone: false, paused: false, blind: false, idleEndMin: 30 });
  assert.equal(r.state.open.time.map, 5, 'salto limitado');
}

// Game window missing (or not confirmed yet): nothing counts, even with the player active.
{
  let st = start();
  ({ state: st } = run(st, 30, { areaId: 'mapaugury' }));
  const r = run(st, 120, { areaId: 'mapaugury', paused: true });
  assert.equal(r.ended, null, 'pausado não encerra');
  assert.equal(sc.playedSecs(r.state.open), 30, 'sem jogo não soma tempo');
  assert.equal(r.state.open.end, T0 + 30 * SEC, 'fim fica no último segundo jogado');
  const back = run(r.state, 10, { areaId: 'mapaugury' });
  assert.equal(sc.playedSecs(back.state.open), 40, 'volta a contar sem salto');
}

// Focus detection off: a long gap in Client.txt ends the session even with the player active.
{
  let st = start();
  const r1 = run(st, 29 * 60, { areaId: 'hideoutfelled', blind: true });
  assert.equal(r1.ended, null, '29 min sem linha nova ainda não encerra');
  const r2 = run(r1.state, 60, { areaId: 'hideoutfelled', blind: true });
  assert.equal(r2.ended?.endedBy, 'idle', '30 min sem linha nova encerra');
  st = { ...r1.state, lastLogAt: r1.state.lastTick };
  const r3 = run(st, 60, { areaId: 'hideoutfelled', blind: true });
  assert.equal(r3.ended, null, 'linha nova no log renova o prazo');
  const r4 = run(r1.state, 60, { areaId: 'hideoutfelled' });
  assert.equal(r4.ended, null, 'com o jogo visível o log parado não encerra');
}

// A session opens by itself when the player is back in the game with none open.
{
  const ok = { hasOpen: false, focusDetection: true, poeFocused: true, gameMissing: false, idleSec: 0, areaId: 'mapaugury', atLogin: false };
  assert.equal(sc.shouldAutoOpen(ok), true, 'jogo na frente, mexendo, numa área: abre');
  assert.equal(sc.shouldAutoOpen({ ...ok, hasOpen: true }), false, 'já tem sessão aberta');
  assert.equal(sc.shouldAutoOpen({ ...ok, idleSec: sc.AFK_SECONDS }), false, 'parado não abre');
  assert.equal(sc.shouldAutoOpen({ ...ok, poeFocused: false }), false, 'jogo atrás de outra janela não abre');
  assert.equal(sc.shouldAutoOpen({ ...ok, gameMissing: true }), false, 'jogo fechado não abre');
  assert.equal(sc.shouldAutoOpen({ ...ok, focusDetection: false }), false, 'sem detecção do jogo não abre sozinho');
  assert.equal(sc.shouldAutoOpen({ ...ok, areaId: null }), false, 'sem área conhecida não abre');
  assert.equal(sc.shouldAutoOpen({ ...ok, atLogin: true }), false, 'tela de personagens não abre');
}

// Summary, shares and the list.
{
  const s = { ...sc.newSession(T0, 'K', 90), time: { map: 7200, hideout: 2400, town: 600, loading: 600, other: 0 } };
  const maps = [
    { mapId: 'augury', level: 79, at: T0 + 1, secs: 228, deaths: 0 },
    { mapId: 'sandspit', level: 79, at: T0 + 2, secs: 192, deaths: 1 },
    { mapId: 'grotto', level: 79, at: T0 + 3, secs: 340, deaths: 0 },
  ];
  const sum = sc.summarize({ ...s, maps });
  assert.equal(sum.played, 10800, 'tempo jogado');
  assert.equal(sum.maps, 3, 'mapas');
  assert.equal(sum.perHour, 1, 'mapas por hora');
  assert.equal(sum.avgSecs, 253, 'tempo médio');
  assert.equal(sum.mapShare, 67, '% em mapas');
  assert.equal(sc.summarize({ ...s, maps: [] }).avgSecs, 0, 'sem mapas');
  assert.deepEqual(sc.mapsBetween(maps, T0 + 2, T0 + 3).map((m) => m.mapId), ['sandspit', 'grotto'], 'mapas dentro da sessão');
  assert.deepEqual(sc.mapsBetween([{ ...maps[0], secs: 0 }], T0, T0 + 9), [], 'passada sem tempo fica fora');

  let list = [];
  for (let i = 0; i < 105; i++) list = sc.pushSession(list, { ...s, id: String(i) });
  assert.equal(list.length, sc.MAX_SESSIONS, 'guarda as últimas 100');
  assert.equal(list[0].id, '104', 'mais nova primeiro');
  assert.equal(sc.keepSession({ ...s, time: sc.emptyTime() }), false, 'sessão sem tempo é descartada');
}

// A session left open by an app that closed.
{
  const open = { ...sc.newSession(T0, 'K', 90), end: T0 + 10 * MIN };
  assert.equal(sc.resumeOrClose(open, T0 + 20 * MIN, 30).open, open, 'app reaberto logo: continua');
  const late = sc.resumeOrClose(open, T0 + 60 * MIN, 30);
  assert.equal(late.open, null, 'app reaberto tarde: fecha');
  assert.equal(late.closed.endedBy, 'app', 'motivo do fim');
}

assert.equal(sc.formatDuration(12480), '3h 28m', 'horas');
assert.equal(sc.formatDuration(252), '4m 12s', 'minutos');
assert.equal(sc.formatDuration(40), '40s', 'segundos');
assert.equal(sc.clampIdleEnd('abc'), sc.IDLE_END_DEFAULT_MIN, 'valor inválido volta ao padrão');
assert.equal(sc.csvLine(['a"b', 3]), '"a""b";"3"', 'CSV com aspas');
assert.equal(sc.isSession({ id: '1', start: 1, end: 2, time: {}, maps: [] }), true, 'sessão válida');
assert.equal(sc.isSession({ id: 1 }), false, 'sessão danificada');
assert.deepEqual(sc.normalizeSession({ id: '1', start: 1, end: 2, time: {}, maps: [{ mapId: 'abyss', secs: 60 }, { secs: 5 }] }).maps, [{ mapId: 'abyss', secs: 60, level: 0, at: 0, deaths: 0 }], 'mapa salvo sem nível');

// After the history is cleared, both parts of the map in progress are one map.
{
  const m = (mapId, at, secs, deaths = 0) => ({ mapId, level: 79, at, secs, deaths });
  assert.deepEqual(sc.mergeMaps([], [m('a', 1, 10)]), [m('a', 1, 10)], 'nada guardado');
  assert.deepEqual(sc.mergeMaps([m('a', 1, 10), m('b', 5, 60, 1)], [m('b', 5, 30, 1), m('c', 9, 20)]), [m('a', 1, 10), m('b', 5, 90, 2), m('c', 9, 20)], 'mapa em andamento soma as duas partes');
}

// The real services with a fake clock: Client.txt events in, map runs and sessions out.
{
  let now = T0;
  const realNow = Date.now;
  const realInterval = globalThis.setInterval;
  Date.now = () => now;
  let tickFn = null;
  globalThis.setInterval = (fn) => {
    tickFn = fn;
    return 0;
  };
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) };
  const atlas = JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/public/data/atlas-maps.json'), 'utf8'));
  let newMaps = [];
  globalThis.fetch = async () => ({ json: async () => ({ ...atlas, maps: [...atlas.maps, ...newMaps] }) });
  let onLog;
  let onEnv;
  const bridge = { isElectron: true, log: { onEvent: (f) => (onLog = f), restart: async () => ({ file: 'x' }) }, env: { onUpdate: (f) => (onEnv = f) }, sessions: { reveal() {} } };
  class ConfigService {}
  class DataService {}
  class I18n {}
  installTsHarness({ virtual: { '../background/bridge': { bridge }, './bridge': { bridge }, '../background/config.service': { ConfigService }, './config.service': { ConfigService }, '../background/data.service': { DataService }, '../i18n/i18n': { I18n } } });
  // Kept to run by hand, as the page does after each change.
  let effects = [];
  globalThis.__harnessModules['@angular/core'].effect = (fn) => void effects.push(fn);
  provide(ConfigService, { config: () => ({ log: { character: '' }, sessions: { idleMin: 30, summary: false } }) });
  provide(DataService, {});
  provide(I18n, {});
  const web = '../renderer/src/web/';
  const { LogWatcherService } = await import(web + 'background/log-watcher.service.ts');
  const { MapTrackerService } = await import(web + 'map-check/map-tracker.service.ts');
  const { SessionTrackerService } = await import(web + 'map-check/session-tracker.service.ts');


  let app;
  const env = (over = {}) => onEnv({ focusDetection: true, poeFocused: true, appFocused: false, idleSec: 0, gameMissing: false, ...over });
  const secs = (n) => {
    for (let i = 0; i < n; i++) {
      now += SEC;
      tickFn();
    }
  };
  const area = (areaId, seed, initial = false) => onLog({ type: 'area', areaId, areaLevel: 79, seed, time: null, initial });
  const enter = (areaId, seed) => {
    area(areaId, seed);
    onLog({ type: 'scene', initial: false });
  };
  // `keep`: the same profile, like closing and opening the app.
  const boot = async (keep = false) => {
    if (keep) for (const fn of effects) fn();
    else store.clear();
    effects = [];
    const log = new LogWatcherService();
    provide(LogWatcherService, log);
    log.start();
    const maps = new MapTrackerService();
    provide(MapTrackerService, maps);
    await new Promise((r) => setImmediate(r));
    app = { maps, sess: new SessionTrackerService() };
  };
  const runs = () => app.maps.runs().map((r) => [r.mapId, r.secs]);
  const open = () => app.sess.mapsOf(app.sess.current()).map((m) => [m.mapId, m.secs]);

  // Standing still in a map until the session ends: the map stays in the session where it began, once.
  await boot();
  env();
  enter('mapsteppe', '1');
  secs(100);
  for (let i = 1; i <= 1800; i++) {
    env({ idleSec: i });
    secs(1);
  }
  env();
  secs(50);
  enter('hideoutfelled', '9');
  secs(5);
  assert.equal(app.sess.sessions()[0].endedBy, 'idle', 'parado: a sessão acabou');
  assert.deepEqual(app.sess.sessions()[0].maps.map((m) => [m.mapId, m.secs]), [['steppe', 109]], 'o mapa fica na sessão em que começou, só com o tempo jogado nela');
  assert.deepEqual(open(), [], 'e não conta de novo na seguinte');
  assert.deepEqual(runs(), [['steppe', 1950]], 'o histórico segue com o tempo inteiro');

  // Clearing the map history leaves the open session alone and keeps recording the map in progress.
  await boot();
  env();
  enter('mapsteppe', '1');
  secs(100);
  enter('hideoutfelled', '9');
  secs(10);
  enter('mapmire', '2');
  secs(60);
  enter('hideoutfelled', '9');
  secs(10);
  enter('mapmire', '2');
  secs(20);
  app.maps.clear();
  assert.deepEqual(app.maps.runs().filter((r) => r.secs > 0), [], 'histórico vazio');
  assert.deepEqual(open(), [['steppe', 100], ['mire', 60]], 'a sessão aberta não muda');
  secs(20);
  enter('hideoutfelled', '9');
  assert.deepEqual(runs(), [['mire', 40]], 'o mapa em andamento continua sendo gravado');
  assert.deepEqual(open(), [['steppe', 100], ['mire', 100]], 'e conta uma vez só na sessão');
  // Cleared between two portals of the same map.
  app.maps.clear();
  secs(5);
  enter('mapmire', '2');
  secs(30);
  enter('hideoutfelled', '9');
  assert.deepEqual(runs(), [['mire', 30]], 'volta ao mesmo mapa depois de apagar');
  assert.deepEqual(open(), [['steppe', 100], ['mire', 130]], 'ainda um mapa só');
  env({ gameMissing: true });
  secs(1);
  assert.deepEqual(app.sess.sessions()[0].maps.map((m) => m.secs), [100, 130], 'a sessão fechada guarda os mapas');
  const kept = [app.sess.sessions(), app.maps.runs()];
  await boot(true);
  assert.deepEqual([app.sess.sessions(), app.maps.runs()], kept, 'fechar e abrir o app: as sessões e o histórico continuam lá');

  // First death in a map, then a clear: the death is not lost.
  await boot();
  env();
  enter('mapsteppe', '1');
  secs(10);
  onLog({ type: 'death', character: 'K', initial: false });
  app.maps.clear();
  secs(10);
  enter('hideoutfelled', '9');
  assert.deepEqual(app.sess.mapsOf(app.sess.current()).map((m) => [m.secs, m.deaths]), [[20, 1]], 'morte antes de apagar');

  // The depths of an Abyss are part of the map that opened them; a logbook is a run of its own.
  await boot();
  env();
  enter('mapsteppe', '1');
  secs(100);
  enter('Abyss_Depths1', '3');
  secs(50);
  onLog({ type: 'death', character: 'K', initial: false });
  secs(10);
  enter('mapsteppe', '1');
  secs(20);
  enter('hideoutfelled', '9');
  secs(5);
  enter('ExpeditionLogBook_Tundra', '4');
  secs(30);
  enter('hideoutfelled', '9');
  secs(5);
  enter('Abyss_Hub', '5');
  secs(5);
  enter('hideoutfelled', '9');
  assert.deepEqual(app.maps.runs().map((r) => [r.mapId, r.secs, r.deaths]), [['steppe', 180, 1], ['expeditionlogbook', 30, 0]]);

  // The side areas of a logbook are part of it, bosses included.
  await boot();
  env();
  enter('ExpeditionLogBook_Tundra', '4');
  secs(120);
  enter('ExpeditionSubArea_OlrothBoss', '5');
  secs(180);
  onLog({ type: 'death', character: 'K', initial: false });
  secs(5);
  enter('ExpeditionLogBook_Tundra', '4');
  secs(60);
  enter('hideoutfelled', '9');
  assert.deepEqual(app.maps.runs().map((r) => [r.mapId, r.secs, r.deaths]), [['expeditionlogbook', 365, 1]], 'tempo e morte no chefe do diário');
  assert.equal(app.sess.current().time.other, 0, 'nada em outras áreas');

  // Boss arenas with an id of their own are runs too. The Abyss boss is part of the map that opened it, and the campaign is not a run.
  await boot();
  env();
  for (const [areaId, seed, stay] of [
    ['RitualLeagueBoss', '1', 40],
    ['hideoutfelled', '9', 5],
    ['BreachDomain_01', '2', 50],
    ['hideoutfelled', '9', 5],
    ['mapsteppe', '3', 60],
    ['Abyss_Boss', '4', 30],
    ['mapsteppe', '3', 10],
    ['g1_2', '5', 20],
    ['hideoutfelled', '9', 0],
  ]) {
    enter(areaId, seed);
    secs(stay);
  }
  const arenas = [['ritualleagueboss', 40], ['breachdomain_01', 50], ['steppe', 100]];
  assert.deepEqual(runs(), arenas, 'chefes do Ritual e da Fenda entram no histórico; o do Abismo soma no mapa; a campanha fica fora');
  assert.deepEqual(open(), arenas, 'a sessão conta os mesmos mapas');

  // A map newer than the app's list. Campsites and merchants stay out, also a new one.
  await boot();
  env();
  for (const [areaId, seed, stay] of [
    ['MapNewPatchMap', '1', 200],
    ['hideoutfelled', '9', 5],
    ['MapNewPatchMap', '1', 100],
    ['Map_HildaCampsite', '2', 30],
    ['MapUniqueMerchant07_Tundra', '3', 30],
    ['MapNewPatchMap_NoBoss', '4', 50],
    ['mapsteppe', '5', 60],
    ['hideoutfelled', '9', 0],
  ]) {
    enter(areaId, seed);
    secs(stay);
  }
  const newer = [['NewPatchMap', 300], ['NewPatchMap', 50], ['steppe', 60]];
  assert.deepEqual(runs(), newer, 'mapa que o app ainda não conhece entra no histórico');
  assert.deepEqual(open(), newer, 'e na conta da sessão');
  const { finishedRuns, mapRows } = await import(web + 'map-check/history-view.ts');
  const rows = () => mapRows(finishedRuns(app.maps.runs(), (id) => app.maps.find(id)), (id) => app.maps.find(id)).map((r) => [r.map.id, r.map.name, r.count]);
  assert.deepEqual(rows(), [['NewPatchMap', 'New Patch Map', 2], ['steppe', 'Steppe', 1]], 'aparece com um nome legível');
  // The app update that brings the map also gives its name to what was saved.
  newMaps = [{ id: 'newpatchmap', name: 'The New Map', boss: 'x' }];
  await boot(true);
  assert.deepEqual(rows(), [['newpatchmap', 'The New Map', 2], ['steppe', 'Steppe', 1]], 'ganha o nome certo quando a lista chega');
  assert.equal(app.maps.find('NewPatchMap').name, 'The New Map', 'também nas sessões já fechadas');
  newMaps = [];

  // War battles, a lord's castle and a Simulacrum go to the history under their own name.
  await boot();
  env();
  for (const [areaId, seed, stay] of [
    ['Conquerors_Prison_Endgame', '1', 40],
    ['hideoutfelled', '9', 5],
    ['Conquerors_Castle_Karui', '2', 50],
    ['hideoutfelled', '9', 5],
    ['Delirium_Act1Town', '3', 60],
    ['hideoutfelled', '9', 5],
    ['Conquerors_Prison', '4', 20],
    ['Sanctum_1', '5', 20],
    ['hideoutfelled', '9', 0],
  ]) {
    enter(areaId, seed);
    secs(stay);
  }
  const names = new Map(app.maps.maps().map((m) => [m.id, m.name]));
  assert.deepEqual(app.maps.runs().map((r) => [names.get(r.mapId), r.secs]), [['Fortified Penitentiary', 40], ['Morukoa Castle', 50], ['Simulacrum of Delusion', 60]], 'a batalha da campanha e a Provação ficam fora');
  assert.equal(app.sess.current().time.other, 40);

  // App opened with the player already inside a map.
  await boot();
  area('mapsteppe', '1', true);
  env();
  secs(120);
  assert.equal(app.maps.current()?.id, 'steppe', 'sabe o mapa atual');
  enter('hideoutfelled', '9');
  assert.deepEqual(runs(), [['steppe', 119]], 'conta desde que o app abriu');
  assert.deepEqual(open(), [['steppe', 119]]);

  // App closed and opened again inside the same map: same run.
  enter('mapsteppe', '1');
  secs(30);
  enter('hideoutfelled', '9');
  secs(5);
  enter('mapsteppe', '1');
  await boot(true);
  area('mapsteppe', '1', true);
  env();
  secs(41);
  enter('hideoutfelled', '9');
  assert.deepEqual(runs(), [['steppe', 119 + 30 + 40]], 'continua a mesma passada');

  // The log ends in a map but the game is closed, or at the login screen: nothing is counted.
  await boot();
  area('mapsteppe', '1', true);
  env({ gameMissing: true, poeFocused: false });
  secs(20);
  env();
  secs(60);
  assert.deepEqual(runs(), [], 'jogo aberto depois do app: a área do log é velha');
  await boot();
  area('mapsteppe', '1', true);
  onLog({ type: 'login' });
  env();
  secs(60);
  assert.deepEqual(runs(), [], 'na tela de login');

  // App closed, updated or killed inside a map: the time so far was saved apart and goes back into the run.
  const TRIP = 'gde.maptracker.trip.v1';
  const near = (list, want, name) => {
    assert.equal(list.length, 1, name);
    assert.ok(Math.abs(list[0][1] - want) <= 16, `${name}: ${list[0][1]} s, esperado perto de ${want} s`);
  };
  await boot();
  enter('mapsteppe', '1');
  env();
  secs(480);
  now += MIN;
  await boot(true);
  area('mapsteppe', '1', true);
  env();
  secs(61);
  enter('hideoutfelled', '9');
  near(runs(), 540, 'reabriu dentro do mapa');
  await boot(true);
  await boot(true);
  near(runs(), 540, 'reabrir de novo não soma outra vez');

  await boot();
  enter('mapsteppe', '1');
  env();
  secs(480);
  await boot(true);
  await boot(true);
  near(runs(), 480, 'abrir e fechar duas vezes sem voltar ao jogo também não');

  await boot();
  enter('mapsteppe', '1');
  env();
  secs(200);
  onLog({ type: 'death', character: 'Kaelith', initial: false });
  secs(280);
  await boot(true);
  area('hideoutfelled', '9', true);
  env();
  secs(5);
  near(runs(), 480, 'já tinha saído do mapa quando reabriu');
  assert.equal(app.maps.runs()[0].deaths, 1, 'com a morte');

  // Away until the session ended: that time is not map time, nor after a restart.
  await boot();
  enter('mapsteppe', '1');
  env();
  secs(300);
  for (let i = 0; i < 1800; i += 5) {
    env({ idleSec: i + 5 });
    secs(5);
  }
  const before = runs();
  await boot(true);
  assert.deepEqual(runs(), before, 'parado até a sessão terminar');

  // A damaged value, a run that is gone or a stay over the limit leave the saved runs as they were.
  await boot();
  enter('mapsteppe', '1');
  env();
  secs(100);
  enter('hideoutfelled', '9');
  const saved = runs();
  const at = app.maps.runs()[0].at;
  for (const bad of ['{bad', '7', '[]', '{}', `{"mapId":"steppe","at":${at},"secs":-5}`, `{"mapId":"steppe","at":${at},"secs":"x"}`, `{"mapId":"augury","at":${at},"secs":90}`, `{"mapId":"steppe","at":${at + 1},"secs":90}`]) {
    store.set(TRIP, bad);
    await boot(true);
    assert.deepEqual(runs(), saved, `valor salvo: ${bad}`);
  }
  env();
  enter('mapsteppe', '2');
  secs(30);
  assert.ok(JSON.parse(store.get(TRIP)), 'a visita em andamento está salva');
  now += 61 * MIN;
  enter('hideoutfelled', '9');
  assert.equal(store.get(TRIP), 'null', 'e sai de lá quando entra no histórico');
  assert.deepEqual(runs(), [...saved, ['steppe', 30]], 'mais de uma hora sem jogar: só o tempo de antes entra no histórico');
  enter('mapsteppe', '3');
  now += 59 * MIN;
  enter('hideoutfelled', '9');
  assert.deepEqual(runs().at(-1), ['steppe', 59 * 60], '59 minutos ainda contam');
  // The app closed after more than an hour in the same map.
  await boot();
  enter('mapsteppe', '1');
  env();
  secs(30);
  now += 61 * MIN;
  secs(30);
  await boot(true);
  near(runs(), 60, 'mais de uma hora sem jogar e o app fechou: fica só o tempo jogado');

  // Away from the keyboard inside a map: the session and the list of all maps show only what was played.
  const away = (n) => {
    for (let i = 1; i <= n; i++) {
      env({ idleSec: i });
      secs(1);
    }
    env();
  };
  await boot();
  env();
  enter('mapsteppe', '1');
  secs(5 * 60);
  away(20 * 60);
  secs(1);
  enter('hideoutfelled', '9');
  enter('mapmire', '2');
  secs(5 * 60);
  enter('hideoutfelled', '9');
  assert.deepEqual(runs(), [['steppe', 25 * 60 + 1], ['mire', 5 * 60]]);
  const [longest, other] = app.sess.mapsOf(app.sess.current()).map((m) => m.secs);
  assert.ok(longest < 6 * 60 && other === 5 * 60, `tempo parado fora da média da sessão: ${longest} s`);
  const listed = mapRows(finishedRuns(app.maps.runs(), (id) => app.maps.find(id)), (id) => app.maps.find(id));
  assert.deepEqual(Object.fromEntries(listed.map((r) => [r.map.id, r.avg])), { steppe: longest, mire: other }, 'a lista de todos os mapas mostra o mesmo tempo da sessão');

  // Updated in the middle of a map: what the version before saved has no time played apart.
  await boot();
  env();
  enter('mapsteppe', '1');
  secs(8 * 60);
  const trip = JSON.parse(localStorage.getItem(TRIP));
  assert.ok(trip.played > 0);
  localStorage.setItem(TRIP, JSON.stringify({ ...trip, played: undefined }));
  await boot(true);
  assert.equal(app.sess.summaryOf(app.sess.current()).maps, 1, 'o mapa aberto na atualização continua na sessão');

  // A break in the middle of a long map must not lose the map nor its deaths.
  await boot();
  env();
  enter('mapsteppe', '1');
  secs(20 * 60);
  onLog({ type: 'death', character: 'Kaelith', initial: false });
  away(25 * 60);
  secs(20 * 60);
  enter('hideoutfelled', '9');
  assert.deepEqual(app.maps.runs().map((r) => [r.secs, r.deaths]), [[65 * 60, 1]], 'mais de uma hora no mapa com uma pausa no meio');
  assert.equal(app.sess.summaryOf(app.sess.current()).maps, 1, 'e a sessão conta o mapa');

  // The session ended by itself and then the game was closed: the time with it closed is not map time.
  await boot();
  env();
  enter('mapsteppe', '1');
  secs(5 * 60);
  away(31 * 60);
  env({ gameMissing: true, poeFocused: false, idleSec: 9999 });
  secs(20 * 60);
  env();
  onLog({ type: 'login' });
  assert.ok(runs()[0][1] <= 36 * 60 + 1, `jogo fechado não é tempo no mapa: ${runs()[0][1]} s`);

  // The spreadsheet: every column with its own name, in both languages.
  await boot();
  env();
  enter('mapsteppe', '1');
  secs(100);
  for (const [file, dict] of [['pt-BR', 'PT_BR'], ['en', 'EN']]) {
    const texts = (await import(`${web}i18n/${file}.ts`))[dict];
    let csv = '';
    bridge.files = { saveExport: async (_name, text) => ((csv = text), 'x') };
    app.sess.i18n = { t: (k) => texts[k] ?? k, locale: () => file };
    await app.sess.exportCsv();
    const [header, row] = csv.split('\r\n').map((l) => l.split(';'));
    assert.equal(new Set(header).size, header.length, `CSV ${file}: colunas repetidas em ${header}`);
    assert.equal(row.length, header.length, `CSV ${file}: uma célula por coluna`);
  }

  Date.now = realNow;
  globalThis.setInterval = realInterval;
}

console.log('sessões: ok');
