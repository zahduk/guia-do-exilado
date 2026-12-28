// Usage: npm run test:stash-setup
// "Set up stashes": the steps, the check after an area change with a fake site, the list in the Stash Tracker, and the card's window on a fake desktop.
import { createRequire } from 'node:module';
import { fakeDesktop, isInside, rect } from './fixtures/fake-desktop.mjs';
import { collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('configurar baús');
const require = createRequire(import.meta.url);
const { LISTED_MS, RETRY_MS, cleanSetup, createSetup } = require('../main/src/patrimony/stash-setup.cjs');
const { listStashes } = require('../main/src/patrimony/patrimony.cjs');
const { itemsById, listedStashes, rowsOf, trackedNumber } = require('../main/src/patrimony/tracked-stash.cjs');

const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
// `listed`: the stash numbers the site shows; `answers`: one per question, when they change on the way.
function player({ saved = null, listed = ALL, answers = null, error = null, slow = null } = {}) {
  const p = { waits: [], seen: [], asked: [], saved, copied: [], ended: 0, released: 0, changes: 0, listed, error };
  p.setup = createSetup({
    saved,
    reason: (e) => ({ code: e.retry ? 'wait' : 'error', retry: e.retry ?? 0 }),
    hold: async () => () => p.released++,
    ask: async (stashes, signal) => {
      p.asked.push(stashes);
      p.signal = signal;
      await slow?.promise;
      const now = answers ? answers[Math.min(p.asked.length, answers.length) - 1] : p.listed;
      if (p.error || now === 'fail') throw p.error ?? new Error('x');
      return { listed: stashes.filter((n) => now.includes(n)), error: p.partial ?? null };
    },
    sleep: async (ms) => void p.waits.push(ms),
    copy: (text) => void p.copied.push(text),
    save: (s) => (p.saved = structuredClone(s)),
    onChange: () => {
      p.changes++;
      p.seen.push({ phase: p.setup.view().phase, found: p.setup.view().stashes.filter((s) => s.status === 'found').length });
    },
    onFound: () => p.ended++,
  });
  p.act = (...actions) => actions.reduce((last, a) => p.setup.act(a) ?? last, undefined);
  p.view = () => p.setup.view();
  p.status = () => p.view().stashes.map((s) => s.status);
  return p;
}
const times = (n, action) => Array.from({ length: n }, () => action);

{
  const p = player();
  p.act('next');
  same([p.view().index, p.changes], [0, 0], 'fechado: nada anda');
  p.setup.open();
  p.act('copy');
  same([p.copied, p.view().copied, p.view().stashes[0]], [['~price 99 waystone-1'], true, { name: 'Abyss', code: '~price 99 waystone-1', status: '' }], 'copia o nome do baú da vez');
  p.act('next');
  same([p.view().index, p.view().copied], [1, false], 'próximo baú começa sem copiar');
  p.act('prev', 'prev');
  same(p.view().index, 0, 'voltar para no primeiro');
  p.act('check', 'done', 'fix');
  same([p.view().phase, p.asked.length], ['step', 0], 'botão de outra etapa não faz nada');
  p.act(...times(4, 'next'), 'close');
  same([p.setup.isActive(), p.saved.index, p.ended], [false, 4, 0], 'fechar no meio guarda onde parou');
  const again = player({ saved: p.saved });
  again.setup.open();
  same(again.view().index, 4, 'reabrir continua dali');
}

{
  const p = player({ listed: [1, 3] });
  p.setup.open();
  await p.setup.onArea();
  same(p.asked.length, 0, 'trocar de área no meio dos passos não confere');
  p.act('next', 'skip', 'next', ...times(7, 'skip'));
  same(p.view().phase, 'travel', 'depois do último pede para trocar de área');
  await p.setup.onArea();
  same([p.waits, p.asked], [[LISTED_MS], [[1, 3]]], 'espera o site listar e pergunta só dos baús que ele tem');
  same([p.view().phase, p.status().slice(0, 4)], ['result', ['found', 'skipped', 'found', 'skipped']], 'mostra o resultado');
  p.act('done');
  same([p.setup.isActive(), p.ended, p.saved.index], [false, 1, 0], 'Concluir atualiza o Stash Tracker');
}

{
  const p = player({ answers: [[1, 2], [1, 2, 3], [1, 2, 3]] });
  p.setup.open();
  p.act(...times(4, 'next'), ...times(6, 'skip'));
  await p.setup.onArea();
  same([p.asked, p.waits], [[[1, 2, 3, 4], [3, 4], [4]], [LISTED_MS, RETRY_MS, RETRY_MS]], 'pergunta de novo só dos que faltam, três vezes no máximo');
  same(p.status()[3], '', 'o que não apareceu fica como não encontrado');
  same(p.seen.filter((x) => x.phase === 'check').map((x) => x.found), [0, 2, 3, 3], 'cada resposta do site aparece na hora');
  p.act('fix');
  same([p.view().phase, p.view().index], ['step', 3], 'Corrigir vai para ele');
  p.act('skip', ...times(6, 'skip'));
  p.seen = [];
  await p.act('check');
  same([p.view().phase, p.waits.length, p.asked.at(-1)], ['result', 3, [1, 2, 3]], 'Conferir agora pergunta na hora, uma vez');
  same(p.seen[0], { phase: 'check', found: 0 }, 'a conferência nova começa do zero');
  p.act('close');
  same([p.ended, p.saved.index], [1, 0], 'fechar no resultado também vale');
}

{
  const p = player();
  p.setup.open();
  p.act(...times(10, 'skip'));
  same([p.view().phase, p.asked.length], ['result', 0], 'não tem nenhum: não há o que conferir');
  p.act('done');
  same(p.ended, 0, 'nem o que ler');
}

{
  const p = player({ error: Object.assign(new Error('x'), { status: 429, retry: 474 }) });
  p.setup.open();
  p.act(...times(10, 'next'));
  await p.setup.onArea();
  same([p.view().phase, p.view().problem], ['travel', { code: 'wait', retry: 474 }], 'o site pediu para esperar: diz o tempo');
  p.error = new Error('sem internet');
  await p.act('check');
  same(p.view().problem.code, 'error', 'sem internet: avisa');
  p.error = null;
  await p.setup.onArea();
  same([p.view().phase, p.view().problem], ['result', null], 'a próxima troca de área confere de novo');
}

{
  const slow = Promise.withResolvers();
  const p = player({ slow });
  p.setup.open();
  p.act(...times(10, 'next'));
  const check = p.setup.onArea();
  void p.setup.onArea();
  same(p.view().phase, 'check', 'conferindo');
  await new Promise((r) => setImmediate(r));
  same(p.asked.length, 1, 'outra troca de área não pergunta duas vezes');
  p.act('prev');
  ok(p.signal.aborted, 'voltar no meio para a pergunta ao site');
  slow.resolve();
  await check;
  same([p.view().phase, p.view().index], ['step', 9], 'voltar no meio: a resposta atrasada não muda a tela');
}

{
  const p = player({ answers: [[1, 2], 'fail'] });
  p.setup.open();
  p.act(...times(3, 'next'), ...times(7, 'skip'));
  await p.setup.onArea();
  same([p.view().phase, p.status().slice(0, 3)], ['result', ['found', 'found', '']], 'a segunda pergunta falhou: vale o que a primeira viu');
  same([p.view().problem.code, p.released], ['error', 1], 'diz que o resto não foi conferido e devolve a vez de ler');
  p.act('close');
  same(p.ended, 1, 'e o que achou vai para o Stash Tracker');
}

{
  const p = player({ listed: [1] });
  p.partial = Object.assign(new Error('x'), { retry: 30 });
  p.setup.open();
  p.act(...times(2, 'next'), ...times(8, 'skip'));
  await p.setup.onArea();
  same([p.view().phase, p.asked.length, p.view().problem], ['result', 1, { code: 'wait', retry: 30 }], 'o site pediu para esperar no meio: não insiste');
  p.partial = null;
  p.listed = [1, 2];
  await p.act('check');
  same([p.status().slice(0, 2), p.view().problem], [['found', 'found'], null], 'Conferir agora no resultado completa');
}

for (const bad of [null, 'x', { v: 2, index: 5 }, { v: 1, index: 99, skipped: [0, 11, 'a', 3, 3], found: 'x' }]) {
  const c = cleanSetup(bad);
  ok(c.index === 0 && c.skipped.every((n) => n === 3) && c.skipped.length < 2 && !c.found.length, `arquivo estragado: ${JSON.stringify(bad)}`);
}

// Items without a price take their name and picture from the site's own list.
{
  const items = itemsById({ Currency: { lines: { divine: { name: 'Divine Orb', image: 'd', value: 1 } } } }, [{ id: 'divine', name: 'Outro', image: 'x' }, { id: 'crimson-iron', name: 'Crimson Iron', image: 'c' }]);
  const rows = rowsOf([{ stash: 3, id: 'divine', qty: 2 }, { stash: 3, id: 'crimson-iron', qty: 7 }], items, { text: String, icon: String });
  same(rows.map((r) => [r.name, r.icon, r.qty]), [['Divine Orb', 'd', 2], ['Crimson Iron', 'c', 7]], 'item sem preço tem nome e imagem do site');
}

// Which stashes the site lists: a full page may hide some, so only the ones not seen are asked again.
{
  const row = (n, i) => ({ id: `${n}-${i}`, listing: { account: { name: 'Eu#1' }, offers: [{ exchange: { currency: `waystone-${n}`, amount: 99 }, item: { currency: 'divine', amount: 1, stock: 1 } }] } });
  const site = (tabs) => {
    const asked = [];
    const ask = async ({ query }) => {
      asked.push(query.have.length);
      const all = query.have.flatMap((h) => Array.from({ length: tabs[h.split('-')[1]] ?? 0 }, (_, i) => row(h.split('-')[1], i)));
      return { total: all.length, result: all.slice(0, 100) };
    };
    return { asked, ask };
  };
  const small = site({ 1: 5, 3: 2 });
  same([await listedStashes({ ask: small.ask, account: 'eu#1', stashes: ALL }), small.asked], [{ listed: [1, 3], error: null }, [10]], 'cabe numa página: um pedido');
  const big = site({ 1: 150, 2: 150, 9: 3 });
  same([await listedStashes({ ask: big.ask, account: 'eu#1', stashes: ALL }), big.asked], [{ listed: [1, 2, 9], error: null }, [10, 9, 8]], 'baú cheio não esconde os outros');
  same([await listedStashes({ ask: small.ask, account: 'outro#1', stashes: [1] })], [{ listed: [], error: null }], 'anúncio de outra conta não conta');
  const down = Object.assign(new Error('x'), { retry: 9 });
  let left = 1;
  same(await listedStashes({ ask: (q) => (left-- ? big.ask(q) : Promise.reject(down)), account: 'eu#1', stashes: ALL }), { listed: [1], error: down }, 'parou no meio: vale o que já viu');

  // Support gems only show up in the item search.
  const gemSite = (names, fail = false) => ({
    exchange: (_l, q) => small.ask(q),
    search: async (_l, q) => {
      if (fail) throw down;
      ok(q.query.filters.type_filters.filters.category.option === 'gem.supportgem', 'procura só support gems');
      return { id: 'q', result: names.map((_, i) => i) };
    },
    fetchListings: async (ids) => ids.map((i) => ({ listing: { stash: { name: names[i] } } })),
  });
  const list = (trade, stashes = ALL) => listStashes({ trade, league: 'L', account: 'eu#1', stashes });
  const others = Array.from({ length: 60 }, () => 'Venda');
  same((await list(gemSite([...others, '~price 99 waystone-10']))).listed, [1, 3, 10], 'aba só de support gems é encontrada, com outras à venda');
  same((await list(gemSite(others))).listed, [1, 3], 'gems à venda em outra aba não contam');
  same((await list(gemSite([]))).listed, [1, 3], 'sem gems não atrapalha os outros');
  same(await list(gemSite([], true)), { listed: [1, 3], error: down }, 'a busca das gems falhou: os outros continuam valendo');
  same(['~price 99 waystone-10', ' ~price 99 waystone-3 ', '~price 5 waystone-3', null].map(trackedNumber), [10, 3, 0, 0], 'número do baú pelo nome da aba');
}

// ---------- The list in the Stash Tracker ----------
{
  const { problemText, setupRows, setupText } = await import('../renderer/src/web/patrimony/stash-setup-view.ts');
  const card = (phase, status = {}, extra = {}) => ({ phase, index: 2, copied: false, problem: null, stashes: ['Abyss', 'Breach', 'Currency', 'Delirium'].map((name, i) => ({ name, code: String(i), status: status[i] ?? '' })), ...extra });
  const marks = (c) => setupRows(c).map((r) => r.mark);
  same(marks(card('step')), ['named', 'named', 'now', 'todo'], 'lista: os que já passaram, o da vez e os que faltam');
  same(marks(card('step', { 0: 'skipped', 2: 'skipped', 3: 'found' })), ['skipped', 'named', 'now', 'found'], 'lista: Não tenho e os já encontrados continuam marcados');
  same(marks(card('travel', { 1: 'skipped' })), ['named', 'skipped', 'named', 'named'], 'lista: esperando trocar de área');
  same(marks(card('check', { 0: 'found', 1: 'skipped' })), ['found', 'skipped', 'checking', 'checking'], 'lista: só gira o que falta conferir');
  same(marks(card('result', { 0: 'found' })), ['found', 'missing', 'missing', 'missing'], 'lista: o que não apareceu');
  const wait = { problem: { code: 'wait', retry: 30 } };
  same(marks(card('result', { 0: 'found' }, wait)), ['found', 'unchecked', 'unchecked', 'unchecked'], 'lista: site parou no meio, não diz que falta');
  ok(setupRows(card('step')).every((r) => /^icons\/ninja\/.+\.png$/.test(r.pic)), 'lista: cada baú com a sua imagem');

  const all = { 0: 'found', 1: 'found', 2: 'found', 3: 'found' };
  same(setupText(card('step')), { title: { raw: 'Currency' }, sub: { key: 'setup.step', params: { a: 3, b: 4 } } }, 'texto: baú da vez');
  same(setupText(card('travel')).sub, { key: 'setup.travel.d' }, 'texto: pede para trocar de área');
  same(setupText(card('travel', {}, wait)).sub, { key: 'setup.wait', params: { s: 30 } }, 'texto: o site pediu para esperar');
  same(setupText(card('check', { 0: 'found', 1: 'skipped' })), { title: { key: 'setup.checking' }, sub: { key: 'setup.count', params: { a: 1, b: 3 } } }, 'texto: conferindo, sem contar o que ele não tem');
  same(setupText(card('result', all)), { title: { key: 'setup.count', params: { a: 4, b: 4 } }, sub: { key: 'setup.ready' } }, 'texto: tudo certo');
  same(setupText(card('result', { ...all, 3: '' })).sub, { key: 'setup.look', params: { name: 'Delirium' } }, 'texto: faltou um, diz qual');
  same(setupText(card('result', { 0: 'found' })).sub, { key: 'setup.lookN', params: { n: 3 } }, 'texto: faltaram vários');
  same(setupText(card('result', { 0: 'found' }, wait)).sub, { key: 'setup.wait', params: { s: 30 } }, 'texto: resultado com o site pedindo para esperar');
  same(setupText(card('result', { 0: 'skipped', 1: 'skipped', 2: 'skipped', 3: 'skipped' })), { title: { key: 'setup.none' }, sub: null }, 'texto: não tem nenhum baú');
  same([problemText({ code: 'login', retry: 0 }), problemText({ code: 'blocked', retry: 0 }), problemText(null)], [{ key: 'setup.login' }, { key: 'setup.failed' }, null], 'texto: login vencido e outros erros');
}

// ---------- The card's window ----------
{
  for (const name of ['ELECTRON_DEV_URL', 'GDE_SNAPSHOT_DIR']) delete process.env[name];
  const GAME = rect(0, 0, 2560, 1440);
  const desk = fakeDesktop({ monitors: [GAME] });
  desk.gameWindow = GAME;
  const windowing = (name) => `windowing/${name}.cjs`;
  const app = { electron: desk.electron, real: ['app/shared.cjs', 'app/constants.cjs', ...['stash-setup-window', 'overlay-drag', 'overlays', 'zoom', 'game-place', 'ultrawide'].map(windowing)], stubs: { 'app/win32.cjs': desk.win32 } };
  const card = requireMain(windowing('stash-setup-window'), app);
  const shared = require('../main/src/app/shared.cjs');
  shared.config = { hud: { scale: 1, sizes: {} } };
  const acts = [];
  card.registerSetupWindowIpc({ onAct: (a) => acts.push(a) });
  const shown = () => !!shared.setupWin?.isVisible();

  card.updateSetupCard({ phase: 'step' });
  await desk.wait(500);
  ok(shown() && isInside(shared.setupWin.getBounds(), GAME), 'abre por cima do jogo');
  same(shared.setupWin.webContents.heardOn('stash-setup:card').at(-1), { phase: 'step' }, 'com o passo da vez');
  card.setSetupGameFocus(false);
  ok(!shown(), 'some quando o jogo sai da frente');
  card.updateSetupCard({ phase: 'travel' });
  card.setSetupGameFocus(true);
  await desk.wait(100);
  same([shown(), shared.setupWin.webContents.heardOn('stash-setup:card').at(-1)], [true, { phase: 'travel' }], 'volta no passo certo');
  const other = new desk.electron.BrowserWindow({ show: false });
  await other.loadURL('x');
  desk.say(other, 'stash-setup:act', 'done');
  desk.say(shared.setupWin, 'stash-setup:act', 'next');
  shared.mainWin = new desk.electron.BrowserWindow({ show: false });
  desk.say(shared.mainWin, 'stash-setup:act', 'close');
  desk.say(shared.mainWin, 'stash-setup:size', 90, 90);
  same(acts, ['next', 'close'], 'só o cartão e o Stash Tracker mandam nele');
  ok(shared.setupWin.getBounds().width > 90, 'o tamanho é só do cartão');
  const before = shared.setupWin.getBounds();
  desk.say(shared.setupWin, 'stash-setup:size', 412, 480);
  ok(shared.setupWin.getBounds().height > before.height && shared.setupWin.getBounds().x === before.x, 'cresce com a lista sem sair do lugar');
  card.updateSetupCard(null);
  ok(!shown(), 'fecha quando acaba');
  for (const [width, bar] of [[2560, 0], [3440, 0], [5120, 832]]) {
    const screen = rect(0, 0, width, 1440);
    desk.plugMonitor([screen]);
    desk.gameWindow = screen;
    card.updateSetupCard({ phase: 'step' });
    await desk.wait(500);
    ok(Math.abs(shared.setupWin.getBounds().x - bar - 906) <= 1, `cartão ao lado do baú em ${width}x1440: ${shared.setupWin.getBounds().x}`);
    card.updateSetupCard(null);
  }
}

// ---------- The same setup in the card and in the main window ----------
{
  const shown = [];
  const heard = [];
  const calls = [];
  const handlers = new Map();
  const ask = (channel) => handlers.get(channel)({});
  const setupIpc = requireMain('patrimony/stash-setup-ipc.cjs', {
    electron: { app: { getPath: () => '' }, clipboard: { writeText: () => undefined }, ipcMain: { handle: (channel, fn) => handlers.set(channel, fn), on: () => undefined } },
    real: ['app/shared.cjs', 'patrimony/stash-setup.cjs', 'patrimony/tracked-stash.cjs'],
    stubs: {
      'app/win32.cjs': { foregroundInfo: () => ({ poeFocused: false }), gameWindowExists: () => true },
      'windowing/overlays.cjs': { send: (win, channel, card) => win === 'main' && channel === 'stash-setup:state' && heard.push(card) },
      'app/debug-log.cjs': { dlog: () => undefined },
      'anoints/anoints-ipc.cjs': { bringGame: async () => (calls.push('jogo'), true) },
      'host-files/store.cjs': { JsonStore: class { read() { return null; } write() {} } },
      'host-files/store-problem.cjs': { report: () => undefined },
      'windowing/stash-setup-window.cjs': { updateSetupCard: (c) => shown.push(c), setSetupGameFocus: () => undefined, registerSetupWindowIpc: ({ onAct }) => (calls.act = onAct) },
      'patrimony/patrimony.cjs': { listStashes: async ({ stashes }) => ({ listed: stashes, error: null }) },
      'patrimony/stash-source.cjs': { account: () => 'Eu#1', currentLeague: async () => 'L', stopReason: () => null, takeTurn: () => true, endTurn: () => undefined },
      'patrimony/patrimony-ipc.cjs': { whenIdle: async () => undefined, refreshNow: () => calls.push('atualizou') },
    },
  });
  const shared = require('../main/src/app/shared.cjs');
  shared.mainWin = 'main';
  setupIpc.registerStashSetupIpc();
  same(await ask('stash-setup:state'), null, 'sem configuração aberta o Stash Tracker fica como sempre');
  await ask('stash-setup:open');
  same([heard.at(-1), heard.at(-1).phase], [shown.at(-1), 'step'], 'abriu: o app mostra o mesmo passo do cartão');
  same(await ask('stash-setup:state'), shown.at(-1), 'tela aberta no meio pega o passo da vez');
  calls.act('next');
  same([heard.at(-1).index, shown.at(-1).index], [1, 1], 'os dois andam juntos');
  await ask('stash-setup:open');
  same([calls.filter((c) => c === 'jogo').length, heard.at(-1).index], [2, 1], 'Voltar ao jogo traz o jogo e não recomeça');
  for (let i = 0; i < 9; i++) calls.act('next');
  calls.act('check');
  await new Promise((r) => setImmediate(r));
  same([heard.at(-1).phase, heard.at(-1).stashes.every((s) => s.status === 'found')], ['result', true], 'o resultado chega no app');
  calls.act('done');
  same([heard.at(-1), shown.at(-1), calls.at(-1)], [null, null, 'atualizou'], 'Concluir fecha nos dois e atualiza o Stash Tracker');
}

done();
