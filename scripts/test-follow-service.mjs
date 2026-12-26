// Usage: npm run test:follow-service
// The followed build while the player plays: from the game log to the stage on the Alt+B card and the in-game notice. And the sites the import screen names.
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import { computed, linkedSignal, signal } from '@angular/core';
import { collector, installTsHarness, provide } from './fixtures/test-harness.mjs';

const { same, done } = collector('build seguida');
const require = createRequire(import.meta.url);
const { makeBuild, makeStage } = require('../main/src/follow/follow-model.cjs');
const { HOSTS } = require('../main/src/follow/import-input.cjs');

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)) };

class ConfigService {}
class DataService {}
class PobService {}
class FollowImportStore {}
const game = { event: () => undefined };
const screen = { card: null, notices: [], build: null };
const bridge = {
  isElectron: true,
  log: { onEvent: (cb) => (game.event = cb), restart: async () => ({ file: 'Client.txt' }) },
  env: { onUpdate: () => undefined },
  follow: {
    active: async () => ({ ok: true, data: screen.build }),
    onChanged: (cb) => (game.changed = cb),
    onViewed: () => undefined,
    publish: (card) => (screen.card = card),
    notify: (notice) => screen.notices.push(notice.stageTitle),
  },
};
installTsHarness({
  virtual: {
    './config.service': { ConfigService },
    '../../background/config.service': { ConfigService },
    '../../background/data.service': { DataService },
    '../../background/pob.service': { PobService },
    './bridge': { bridge },
    '../../background/bridge': { bridge },
    './follow-import.store': { FollowImportStore },
    '../../i18n/i18n': { TPipe: class {} },
    '../../ui/icon.component': { IconComponent: class {} },
  },
});
// Angular's own signals; the effects run after each event of the game.
let effects = [];
const settle = () => effects.forEach((fn) => fn());
Object.assign(globalThis.__harnessModules['@angular/core'], { signal, computed, linkedSignal, effect: (fn) => effects.push(fn) });
const web = '../renderer/src/web/';
const { LogWatcherService } = await import(web + 'background/log-watcher.service.ts');
const { FollowService } = await import(web + 'builds/follow/follow.service.ts');
const { FollowImportComponent } = await import(web + 'builds/follow/follow-import.component.ts');

const ACTS = [
  [1, 1],
  [2, 13],
  [3, 28],
  [4, 40],
].map(([act, levelMin]) => ({ act, levelMin }));
provide(DataService, { areas: () => ACTS });
provide(PobService, { profiles: () => [], setFollowed: () => undefined });

const buildOf = (titles, more = {}) => ({ ...makeBuild({ id: 'b', name: 'Build', stages: titles.map((title, i) => makeStage({ id: i, title, notes: title })) }), ...more });

// Opens the app with this build followed.
async function start(build, { follow = {}, pob = {} } = {}) {
  store.clear();
  effects = [];
  Object.assign(screen, { card: null, notices: [], build });
  provide(ConfigService, { config: () => ({ log: {}, character: {}, pob, follow: { enabled: true, notify: true, ...follow } }) });
  const log = new LogWatcherService();
  provide(LogWatcherService, log);
  const service = new FollowService();
  log.start();
  service.init();
  await new Promise(setImmediate);
  settle();
  return service;
}

// Follows a build with these stage titles and plays: ['g2_1', 14] = enters that area, then levels up to 14.
async function play(titles, steps, follow = {}) {
  await start(buildOf(titles), { follow });
  const out = [];
  for (const [areaId, level] of steps) {
    if (areaId) game.event({ type: 'area', areaId, areaLevel: null, seed: null, initial: false });
    settle();
    if (level) game.event({ type: 'level', character: 'Brasa', className: 'Witch', level, initial: false });
    settle();
    out.push(screen.card.build.stages[screen.card.current].title);
  }
  return { stages: out, notices: screen.notices };
}

// The finished build with its price comes first in the creator's list; on screen it goes after the campaign.
const PRICED = ['Endgame (50+ div)', 'Act 1', 'Act 2', 'Early maps (Level 65+)', 'Level 80+'];
{
  const { stages, notices } = await play(PRICED, [
    ['g1_1', 3],
    ['g2_1', 14],
    [null, 65],
    ['MapBluff', 66],
    [null, 79],
    [null, 80],
    [null, 81],
  ]);
  // Regression: in the maps, the card stayed on the priced build and the level 80 notice never came.
  same(
    stages,
    ['Act 1', 'Act 2', ...Array(3).fill('Early maps (Level 65+)'), 'Level 80+', 'Level 80+'],
    'endgame com preço no começo da lista: Alt+B segue as etapas de nível',
  );
  same(notices, ['Act 2', 'Early maps (Level 65+)', 'Level 80+'], 'e o aviso sai uma vez em cada etapa nova');
}

{
  const { stages, notices } = await play(
    ['Act 1', 'Act 2', 'Early Endgame', 'Level 90+'],
    [
      ['g1_1', 3],
      ['g2_1', 20],
      ['MapBluff', 70],
      [null, 71],
      [null, 90],
    ],
  );
  same(
    stages,
    ['Act 1', 'Act 2', 'Early Endgame', 'Early Endgame', 'Level 90+'],
    'lista já em ordem: a etapa de endgame começa nos mapas e dá lugar à do nível 90',
  );
  same(notices, ['Act 2', 'Early Endgame', 'Level 90+'], 'e avisa ao entrar em cada uma');
}

{
  const { stages, notices } = await play(
    ['Endgame', 'Act 1', 'Act 2'],
    [
      ['g1_1', 3],
      ['g2_1', 20],
      ['MapBluff', 70],
    ],
  );
  same([stages.at(-1), notices.at(-1)], ['Endgame', 'Endgame'], 'sem outra etapa para os mapas, o endgame do começo da lista é o que vale');
}

{
  const { stages, notices } = await play(PRICED, [['g1_1', 3], [null, 80], ['MapBluff']], { notify: false });
  same([stages.at(-1), notices], ['Level 80+', []], 'com o aviso desligado, só o cartão muda');
}

// ---------- Following, changing and stopping ----------
{
  const saved = { followed: '', linked: [], removed: [] };
  provide(PobService, {
    profiles: () => [{ id: 'old', xmlPath: 'old.xml' }],
    setFollowed: (id) => (saved.followed = id),
    addLinkedProfile: (p) => saved.linked.push([p.id, p.name]),
    fillClass: () => undefined,
    deleteProfile: async (id) => saved.removed.push(id),
  });
  const asked = [];
  const answer = { ok: false, code: 'network', error: 'sem internet' };
  const main = (name, value) => async (...args) => (asked.push([name, ...args]), value ? { ok: true, data: value(...args) } : answer);
  const pobBuild = (id) => buildOf(PRICED, { id, name: `Build ${id}`, pob: { profileId: id, xmlPath: `${id}.xml` } });
  Object.assign(bridge.follow, { import: main('import'), refresh: main('refresh'), stop: main('stop'), fromProfile: main('fromProfile', pobBuild) });
  const shown = () => screen.card.build && [screen.card.build.name, screen.card.build.stages[screen.card.current].title];
  const after = async (work) => {
    const r = await work;
    settle();
    return r;
  };

  let service = await start(buildOf(['Act 1', 'Act 2']));
  await after(service.importBuild('  \n'));
  same(asked, [], 'importar vazio não pede nada');
  const failed = await after(service.importBuild(' https://site/build '));
  await after(service.refresh());
  same([asked, failed.code, shown()], [[['import', 'https://site/build'], ['refresh']], 'network', ['Build', 'Act 1']], 'importar ou atualizar sem internet mantém a build que tinha');
  bridge.follow.import = main('import', () => pobBuild('new'));
  await after(service.importBuild('https://site/build'));
  same([shown(), saved.followed, saved.linked], [['Build new', 'Act 1'], 'new', [['new', 'Build new']]], 'a build importada entra nas salvas, marcada como seguida');

  await after(service.removeProfile('old'));
  same([shown()?.[0], saved.followed], ['Build new', 'new'], 'excluir outra build não para de seguir esta');
  asked.length = 0;
  await after(service.removeProfile('new'));
  same([shown(), saved.followed, asked, saved.removed], [null, '', [['stop']], ['old', 'new']], 'excluir a build seguida para de seguir');

  same([(await after(service.followProfile('old'))).ok, shown()?.[0], saved.followed], [true, 'Build old', 'old'], 'escolher uma build salva passa a seguir ela');

  await start(null, { pob: { activeProfileId: 'old' } });
  same([shown()?.[0], saved.followed], ['Build old', 'old'], 'versão antiga: a build escolhida no Upgrader vira a seguida');
  asked.length = 0;
  await start(null, { pob: { activeProfileId: 'gone' } });
  same([shown(), asked], [null, []], 'e uma que já foi excluída não volta');

  const active = bridge.follow.active;
  saved.followed = 'mine';
  bridge.follow.active = async () => ({ ok: false, error: 'arquivo ocupado' });
  await start(null);
  same([screen.card.build, saved.followed], [null, 'mine'], 'build que não deu para ler agora não perde a marca nas salvas');
  // No build before and none now: no signal changes, so nothing else would take the mark off.
  game.changed(null);
  same(saved.followed, '', 'mas parar de seguir tira a marca');
  bridge.follow.active = active;
}

// ---------- Skipped stages and Q/E on the card ----------
{
  let build = buildOf(['Act 1', 'Act 2', 'Act 3', 'Early maps (Level 65+)']);
  bridge.follow.onViewed = (cb) => (game.viewed = cb);
  bridge.follow.setStageSkip = async (id, skipped) => ({ ok: true, data: (build = { ...build, stages: build.stages.map((s) => (s.id === id ? { ...s, skipped } : s)) }) });
  const service = await start(build);
  game.event({ type: 'area', areaId: 'g1_1', areaLevel: null, seed: null, initial: false });
  game.event({ type: 'level', character: 'Brasa', className: 'Witch', level: 5, initial: false });
  await service.setStageSkip(build.stages[1].id, true);
  settle();
  const card = () => [screen.card.build.stages.map((s) => s.title), screen.card.current, screen.card.here];
  same(card(), [['Act 1', 'Act 3', 'Early maps (Level 65+)'], 0, 0], 'etapa pulada some do cartão');
  game.viewed(1);
  settle();
  same([card().slice(1), service.build().stages[service.viewed()].title], [[1, 0], 'Act 3'], 'Q/E passa para a próxima etapa que não foi pulada');

  mock.timers.enable({ apis: ['setTimeout'] });
  screen.notices.length = 0;
  same([service.testNotice(), screen.notices.length], [true, 0], 'testar aviso: dá tempo de voltar para o jogo');
  mock.timers.tick(4000);
  same(screen.notices, [], 'depois de 4 s ainda não');
  mock.timers.tick(1000);
  same(screen.notices, ['Act 3'], 'e mostra a próxima etapa que não foi pulada');
  await service.stop();
  settle();
  same([service.testNotice(), screen.card.build], [false, null], 'sem build não há aviso para testar');
  mock.timers.reset();
}

// --- Import screen: a site the app reads but the screen does not name is one the player never tries
{
  provide(FollowImportStore, {});
  const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const named = new FollowImportComponent().sites.map(plain);
  // api.pob.codes and the like only serve the data of a site.
  const accepted = Object.values(HOSTS).filter((h) => h.split('.').length === 2);
  same(accepted.filter((h) => !named.some((n) => plain(h).startsWith(n))), [], 'a tela de importar mostra todos os sites aceitos');
}

done();
