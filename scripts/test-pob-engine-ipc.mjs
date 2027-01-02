// Usage: npm run test:pob-ipc
// What the Upgrader and the item comparison ask from Path of Building 2: which folder may run, the build, the comparison, the search
// for upgrades, and the engine that crashes, hangs or rests. Real modules and a real engine process; only its lua51.dll is faked.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { mock } from 'node:test';
import { makePob, writeFiles } from './fixtures/fake-pob2.mjs';
import { collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('motor do PoB2 no app');
const require = createRequire(import.meta.url);
const shared = require('../main/src/app/shared.cjs');
const { setLang } = require('../main/src/app/lang.cjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-motor-'));
const userData = path.join(dir, 'app');
const log = path.join(dir, 'lua.log');
fs.writeFileSync(log, '');
process.env.GDE_FAKE_LUA_LOG = log;
process.execArgv.push('--require', path.join(import.meta.dirname, 'fixtures', 'fake-lua51.cjs'));
process.on('exit', () => {
  // The engine's process still has the PoB2 folder open for a moment on Windows.
  shared.pobWorker?.proc?.kill();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});
// What the engine did since the last look.
let read = 0;
const engine = () => {
  // The last piece may still be half written.
  const lines = fs.readFileSync(log, 'utf8').split('\n').slice(0, -1).map((l) => JSON.parse(l));
  return lines.slice(read, (read = lines.length));
};
const engineCalls = (...names) => engine().map(([name]) => name).filter((name) => names.includes(name));

// ---------- The app around it ----------
const handlers = {};
const heard = [];
const questions = [];
let button = 1;
let folderPicked = null;
const page = () => Object.assign(new EventEmitter(), { isDestroyed: () => false, isLoading: () => false });
const window = () => ({ webContents: page(), isDestroyed: () => false, isVisible: () => true, isMinimized: () => false });
shared.mainWin = window();
const overlay = window();
const electron = {
  app: { getPath: () => userData },
  BrowserWindow: { fromWebContents: (wc) => [shared.mainWin, overlay].find((w) => w.webContents === wc) ?? null },
  dialog: {
    showMessageBox: async (_win, opts) => (questions.push(opts), { response: button }),
    showOpenDialog: async () => ({ canceled: !folderPicked, filePaths: [folderPicked].filter(Boolean) }),
  },
  ipcMain: { handle: (channel, fn) => (handlers[channel] = fn), on() {} },
};
const real = ['pob/pob-worker.cjs', 'pob/pob-trust.cjs', 'pob/pob-build-data.cjs', 'pob/pob2-data.cjs', 'pob/unique-search.cjs', 'pob/pob-discovery.cjs', 'pob/lua-table.cjs', 'host-files/store.cjs', 'trade/trade-site.cjs', 'app/shared.cjs', 'app/lang.cjs', 'app/security.cjs'];
const pobIpc = requireMain('pob/pob-ipc.cjs', { electron, real, stubs: { 'windowing/overlays.cjs': { send: (win, channel, data) => heard.push([win === shared.mainWin ? 'app' : 'overlay', channel, data]) } } });
const ask = (channel, ...args) => handlers[channel]({ sender: shared.mainWin.webContents }, ...args);
const heardOn = (channel) => heard.splice(0).filter(([, c]) => c === channel);
const startApp = () => pobIpc.initPobWorker();

const saved = makePob(path.join(dir, 'PoB salvo'));
const other = makePob(path.join(dir, 'PoB\u202egpj.exe'));
// A copied folder keeps the dates of its files.
for (const folder of [saved, other]) fs.utimesSync(path.join(folder, 'manifest.xml'), 1e9, 1e9);
const xml = (itemSet) => `<PathOfBuilding2><Build className="Ranger" level="90"/><Skills/><Items><ItemSet id="${itemSet}"/></Items><Tree/></PathOfBuilding2>`;
const [buildPath, characterPath] = ['minha.xml', 'personagem.xml'].map((name) => path.join(dir, 'builds', name));
writeFiles(path.join(dir, 'builds'), { 'minha.xml': xml(2), 'personagem.xml': xml(7) });
const build = { pobPath: saved, buildPath, itemSet: '2' };
const item = (text) => `Item Class: Rings\nRarity: Rare\nGale Loop\nRuby Ring\n--------\n${text}`;

// ---------- Which folder may run ----------
{
  shared.config = { pob: { pobPath: saved } };
  startApp();
  pobIpc.registerPobIpc();
  const res = await ask('pob:load-build', build);
  same([res.ok, res.data?.build.build.itemSet, questions.length], [true, '2', 0], 'pasta que já estava nas configurações: abre a build no conjunto escolhido, sem perguntar');
  same(heardOn('pob:status').map(([win, , st]) => [win, st.state, st.running]), [['app', 'starting', false], ['app', 'ready', true]], 'a tela acompanha: abrindo e pronto');

  same((await ask('pob:load-build', { ...build, pobPath: other })).code, 'POB_PATH_UNTRUSTED', 'pasta que ninguém escolheu: o jogador diz não e nada dela roda');
  same(engineCalls('boot').length, 1, 'pasta recusada: o motor dela não abriu');
  const { message, buttons, detail, defaultId } = questions[0];
  same([message, buttons, buttons[defaultId]], ['Usar o Path of Building desta pasta?', ['Usar esta pasta', 'Cancelar'], 'Cancelar'], 'pergunta em português, com Cancelar já marcado');
  ok(detail.includes('PoB?gpj.exe') && !detail.includes('\u202e'), 'a pergunta não deixa o nome da pasta virar outro texto na tela');
  setLang('en');
  button = 0;
  const answers = await Promise.all([ask('pob:load-build', { ...build, pobPath: other }), ask('pob:load-build', { ...build, pobPath: other })]);
  same([answers.map((r) => r.ok), questions.length, questions[1].buttons[0]], [[true, true], 2, 'Use this folder'], 'pasta aceita: uma pergunta só, em inglês com o app em inglês');
  same(engineCalls('close', 'boot'), ['close', 'boot'], 'pasta aceita: o motor da outra pasta fecha antes');
  setLang('pt-BR');
  await pobIpc.shutdownPobWorker();
  startApp();
  same([(await ask('pob:load-build', { ...build, pobPath: other })).ok, questions.length], [true, 2], 'app aberto de novo: lembra a pasta aceita');

  // The page can write the settings: a damaged list of folders must not make it trust what is there.
  button = 1;
  await pobIpc.shutdownPobWorker();
  fs.writeFileSync(path.join(userData, 'pob-trust.json'), '{ "paths": [');
  fs.rmSync(path.join(userData, 'pob-trust.bak.json'), { force: true });
  startApp();
  same((await ask('pob:load-build', build)).code, 'POB_PATH_UNTRUSTED', 'lista de pastas estragada: pergunta de novo');
  folderPicked = saved;
  same([await ask('pob:pick-folder'), (await ask('pob:load-build', build)).ok], [saved, true], 'pasta escolhida na janela do Windows: vale sem pergunta');
  folderPicked = null;
  same([await ask('pob:pick-folder'), await ask('pob:pick-xml')], [null, null], 'janela do Windows fechada sem escolher');
}

// ---------- Build and comparison ----------
{
  engine();
  const evaluate = (text, more) => ask('pob:evaluate', { ...build, itemRaw: item(text), ...more });
  const better = await evaluate('Adds 500 Damage');
  same([better.data?.recommended_slot, better.data?.presentation.verdict], ['Ring 1', 'MEANINGFUL_UPGRADE'], 'comparar: o item melhor é dito melhor');
  same((await evaluate('Adds 0 Damage')).data?.presentation.verdict, 'SIDEGRADE', 'comparar: o item igual não');
  same(engineCalls('build loaded'), [], 'comparar: a build já aberta não é montada de novo');
  same((await evaluate('x', { buildPath: path.join(dir, 'apagada.xml') })).code, 'BUILD_NOT_FOUND', 'arquivo da build apagado: diz qual é o problema');
  same((await evaluate('x', { loadout: 'Boss' })).code, 'LOADOUT_NOT_FOUND', 'loadout que sumiu da build: diz qual é o problema');
  for (const tier of ['', ' (Tier 2)']) await ask('pob:evaluate', { ...build, itemRaw: `Item Class: Helmets\r\nRarity: Rare\r\nCryptic Helm\r\n--------\r\nUnidentified${tier}\r\n` });
  const helms = engine().filter(([name]) => name === 'evaluate_item_slots').map(([, raw]) => raw);
  same([helms.length, /\nUnidentified\r\n$/.test(helms.at(-1))], [1, true], 'item não identificado com nível vai ao PoB2 como o sem nível (e nem é medido de novo)');
  fs.writeFileSync(path.join(saved, 'first.run'), '');
  await pobIpc.shutdownPobWorker();
  same((await evaluate('x')).code, 'POB_FIRST_RUN', 'PoB2 nunca aberto: não roda o instalador dele');
  fs.rmSync(path.join(saved, 'first.run'));
  ok((await evaluate('x')).ok, 'PoB2 aberto uma vez: passa a funcionar sem reabrir o app');
}

// ---------- Search for upgrades ----------
{
  let sent = null;
  let trouble = null;
  let meanwhile = null;
  let listings = [{ id: 'a' }, { id: 'b', spirit: -5 }];
  shared.trade = {
    async searchUpgradesPaginated(opts) {
      if (trouble) throw trouble;
      sent = opts;
      await meanwhile?.();
      opts.onProgress({ stage: 'fetching', fetched: 2, total: 40 });
      return { items: listings, finalQuery: {}, queryId: 'Q1', total: 40, fetchedCount: 2, converted: true, usedAnonymousFallback: true, sessionExpired: true, authenticated: false };
    },
    ninja: async () => ({ lines: { exalted: { value: 0.005 }, chaos: { value: 0 } } }),
  };
  const search = (opts, sender = shared.mainWin.webContents) => handlers['pob-trader:search-upgrades']({ sender }, { ...build, slotName: 'Ring 1', league: 'Runes of Aldur', fetchPages: 2, ...opts });
  heard.length = 0;
  const found = await search({}, overlay.webContents);
  const stages = heardOn('pob-trader:progress').map(([win, , p]) => `${win} ${p.stage}`);
  same(stages, ['overlay weights', 'overlay searching', 'overlay fetching', 'overlay evaluating'], 'busca: a janela que pediu acompanha cada passo, em ordem');
  same([found.data.queryId, found.data.total, found.data.league, found.data.items.map((i) => [i.id, i.spirit_short?.missing ?? 0])], ['Q1', 40, 'Runes of Aldur', [['a', 0], ['b', 5]]], 'busca: os anúncios voltam, com o aviso do que deixa sem Espírito');
  same([found.data.equippedLabel, found.data.currencyRates], ['Ring do conjunto 2', { divine: 1, exalted: 0.005 }], 'busca: medida no conjunto escolhido, com as moedas que têm preço');
  same([found.data.usedAnonymousFallback, found.data.sessionExpired, found.data.authenticated], [true, true, false], 'busca: diz que saiu sem o login do site');
  same(found.data.converted, false, 'busca: simplificar a busca do próprio app não é trocar o link do jogador');
  const keeps = async (minWeight) => (await search({ minWeight }), sent.keepMinimum);
  same([await keeps(5), await keeps(0), await keeps(undefined)], [true, false, false], 'busca: a nota mínima que o jogador digitou não é baixada');
  const [count, not] = sent.anonymousPostBody.query.stats;
  same([sent.postBody.query.stats[0].type, count.type, count.value, count.filters.length + not.filters.length, count.filters[0].id], ['weight', 'count', { min: 3 }, 12, 'explicit.stat_19'], 'busca sem login: no máximo 12 filtros, começando pelo mod que mais ajuda');

  same((await search({ slotName: 'Belt' })).code, 'TYPE_MODS_FAILED', 'busca: o erro do motor chega à tela');
  trouble = Object.assign(new Error('Muitas buscas.'), { status: 429, retry: 60 });
  same(await search(), { ok: false, error: 'Muitas buscas.', code: 'TRADER_ERROR', status: 429, retry: 60 }, 'busca: o site pediu para esperar, e a tela sabe quanto');
  trouble = Object.assign(new Error('Abra a verificação.'), { status: 403, blocked: true, code: 'blocked' });
  same(await search(), { ok: false, error: 'Abra a verificação.', code: 'TRADER_BLOCKED', status: 403, retry: 0 }, 'busca: o site pediu a verificação, e a tela sabe que pode abrir a janela dela');
  trouble = null;

  listings = ['a', 'b', 'c', 'd'].map((id) => ({ id }));

  // Currency prices of poe.ninja: they come with the search, and one that hangs holds the list for 3 seconds only.
  const uniques = () => search({ rarity: 'unique', copiesOf: 'Astramentis' });
  Object.assign(shared.trade, { data: async () => null, precheck: async () => {}, cachedSearch: () => null, hasLogin: async () => true, search: async () => ({ id: 'q', total: 1, result: ['a'] }), fetchListings: async () => [{ id: 'a' }] });
  const prices = (res) => [res.data?.ratesKnown, res.data?.currencyRates];
  same([prices(await search()), prices(await uniques())], Array(2).fill([true, { divine: 1, exalted: 0.005 }]), 'preço das moedas: veio, também na busca de únicos');
  shared.trade.ninja = async () => Promise.reject(new Error('sem internet'));
  same([prices(await search()), prices(await uniques())], Array(2).fill([false, { divine: 1 }]), 'preço das moedas: sem ele os anúncios ainda aparecem, e a tela sabe');
  shared.trade.ninja = async () => ({ lines: {} });
  same(prices(await search()), [false, { divine: 1 }], 'preço das moedas: liga sem preço nenhum é o mesmo que não ter vindo');
  let asked = false;
  let early = false;
  shared.trade.ninja = () => ((asked = true), new Promise(() => {}));
  meanwhile = () => (early = asked);
  mock.timers.enable({ apis: ['setTimeout'] });
  for (const [name, run] of [['', search], [' na busca de únicos', uniques]]) {
    let res = null;
    void run().then((r) => (res = r));
    const answer = async (ms) => {
      for (const end = performance.now() + ms; !res && performance.now() < end; ) await new Promise((r) => setImmediate(r));
      return res;
    };
    await answer(300);
    mock.timers.tick(2900);
    const waited = !(await answer(300));
    mock.timers.tick(100);
    await answer(5000);
    same([waited, res && prices(res)], [true, [false, { divine: 1 }]], `preço das moedas que não chega${name}: espera 3 segundos e mostra a lista`);
  }
  mock.timers.reset();
  same(early, true, 'preço das moedas: pedido junto com a busca, não depois dela');
  meanwhile = null;
  shared.trade.ninja = async () => ({ lines: {} });

  // The engine opens again for the pasted link.
  await pobIpc.shutdownPobWorker();
  engine();
  const link = (url) => ask('pob-trader:evaluate-url', { ...build, slotName: 'Ring 1', league: 'Standard', url });
  const LINK = ' https://pathofexile2.com/trade/search/Runes%20of%20Aldur/abc ';
  const byLink = await link(LINK);
  same([byLink.data?.league, sent.league, sent.adjustWeight, byLink.data?.equippedLabel], ['Runes of Aldur', 'Runes of Aldur', false, 'Ring do conjunto 2'], 'link colado: busca na liga do link, sem mexer nos filtros do jogador');
  same(byLink.data?.converted, true, 'link colado: diz quando o site só aceitou uma busca mais simples que a do link');
  same(engineCalls('build loaded', 'set_active_item_set'), ['build loaded', 'set_active_item_set'], 'link colado: a build é montada uma vez só, já no conjunto escolhido');
  // The comparison card uses the player's character: another file, with other sets.
  const compare = () => ask('pob:evaluate', { ...build, buildPath: characterPath, itemSet: '7', itemRaw: item('x') });
  same((await compare()).ok, true, 'comparar com o personagem no meio das buscas');
  const after = await link(LINK);
  same([after.code, after.data?.equippedLabel], [undefined, 'Ring do conjunto 2'], 'link colado depois de comparar com o personagem: vale o conjunto da build do Upgrader');
  meanwhile = compare;
  same((await link(LINK)).data?.equippedLabel, 'Ring do conjunto 2', 'comparar enquanto o site responde: os anúncios ainda são medidos no conjunto da build do Upgrader');
  engine();
  setLang('en');
  same(await link('https://example.com/trade/search/x/abc'), { ok: false, error: 'Invalid search link.', code: 'INVALID_URL' }, 'link de outro site: recusado antes do motor, com a mensagem no idioma do app');
  setLang('pt-BR');
  same(engine(), [], 'link de outro site: o motor nem é chamado');
}

// ---------- The engine that crashes, hangs or rests ----------
{
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 11, 24) });
  const until = async (what) => {
    for (const end = performance.now() + 10_000; !(await what()) && performance.now() < end; ) await new Promise((r) => setImmediate(r));
  };
  const evaluate = (text) => ask('pob:evaluate', { ...build, itemRaw: item(text) });
  const crashed = await evaluate('Crash one');
  same([crashed.ok, crashed.code], [false, 'WORKER_UNHEALTHY'], 'motor que cai no meio da conta: a comparação responde em vez de esperar para sempre');
  ok(crashed.error.includes('PANIC: Crash one'), 'motor que cai: o motivo que ele escreveu vai junto');
  same((await ask('pob:status')).state, 'error', 'motor que cai: a tela mostra');
  ok((await evaluate('Adds 1 Damage')).ok, 'motor que caiu: a próxima comparação abre outro');
  const again = (await evaluate('Crash two')).error;
  same([again.includes('Crash two'), again.includes('Crash one')], [true, false], 'motor que cai de novo: diz só o motivo desta vez');

  engine();
  const stuck = evaluate('Stuck');
  const behind = evaluate('Adds 2 Damage');
  await until(() => engineCalls('evaluate_item_slots').length);
  const { pid } = await ask('pob:status');
  mock.timers.tick(4 * 60_000);
  same((await stuck).code, 'WORKER_UNHEALTHY', 'motor travado: desiste depois de 4 minutos');
  ok((await behind).ok && (await ask('pob:status')).pid !== pid, 'motor travado: a comparação que esperava na fila sai num motor novo');

  heard.length = 0;
  mock.timers.tick(5 * 60_000);
  await until(async () => !(await ask('pob:status')).running);
  same(heardOn('pob:status').map(([, , st]) => [st.state, st.lastError]).at(-1), ['idle', ''], 'cinco minutos sem uso: o motor fecha e devolve a memória, sem virar erro');
  ok((await evaluate('Adds 3 Damage')).ok, 'motor em repouso: abre de novo no próximo pedido');
}

// ---------- The player's files ----------
{
  const own = writeFiles(path.join(userData, 'pob-builds'), { 'a.xml': '', 'b.xml': '', 'notas.txt': '' });
  const left = () => [...fs.readdirSync(own), fs.existsSync(buildPath)];
  for (const file of [buildPath, path.join(own, 'notas.txt'), path.join(own, '..', 'pob-trust.json'), '']) same(await ask('pob:delete-xml', file), false, `apagar build: "${path.basename(file)}" não é uma build do app`);
  same(handlers['pob:delete-xml']({ sender: overlay.webContents }, path.join(own, 'a.xml')), false, 'apagar build: só a janela principal pode');
  same([await ask('pob:delete-xml', path.join(own, 'a.xml')), left()], [true, ['b.xml', 'notas.txt', true]], 'apagar build: apaga só a escolhida');

  shared.config.pob.profiles = [{ id: 'p1', name: 'Minha', xmlPath: buildPath }, { id: 'p2', name: 'Outra', xmlPath: path.join(own, 'notas.txt') }, { id: 'p3', xmlPath: path.join(dir, 'apagada.xml') }];
  const data = await ask('pob:build-data', 'p1');
  same([data.data?.profileId, data.data?.name, data.data?.meta.className], ['p1', 'Minha', 'Ranger'], 'dados da build: a que o jogador adicionou');
  same([await ask('pob:build-data', buildPath), await ask('pob:build-data', 'p2'), await ask('pob:build-data', 'p3')].map((r) => r.code), ['NO_BUILD', 'INVALID_XML', 'READ_FAILED'], 'dados da build: um caminho pedido pela página, um arquivo que não é build e um apagado');

  shared.config.pob.pobPath = path.join(dir, 'nada');
  const missing = async () => (await ask('pob2:gems')).error;
  same([await missing(), (setLang('en'), await missing())], ['Esta função precisa do Path of Building 2 instalado no computador.', 'This feature needs Path of Building 2 installed on this computer.'], 'sem o PoB2: a tela diz do que precisa, nos dois idiomas');
}

mock.timers.reset();
await pobIpc.shutdownPobWorker();
done();
