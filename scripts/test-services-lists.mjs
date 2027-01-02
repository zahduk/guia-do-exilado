// Usage: npm run test:services-lists
// Services lists: filters and order, and what the app reads again when the server did not confirm.
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import { useAngularSignals } from './fixtures/angular-signals.mjs';
import { collector, installTsHarness, provide } from './fixtures/test-harness.mjs';

const { same, done } = collector('listas de Serviços');
const { errorText } = createRequire(import.meta.url)('../main/src/services/services-model.cjs');

class ConfigService {}
class I18n {}
const ME = { loggedIn: true, services: [], links: [] };
// The server answers only while `up`; "anyway" signs out here without it.
const server = { up: true, loggedIn: true, asked: [] };
const bridge = {
  isElectron: true,
  services: {
    me: async () => (server.meAsked++, { ok: true, data: { ...ME, loggedIn: server.loggedIn, services: server.ads ?? [] } }),
    login: async () => ((server.loggedIn = true), { ok: true, data: ME }),
    list: async () => (server.listed++, { ok: true, data: { services: [{ id: 1 }] } }),
    requests: async () => ({ ok: true, data: [] }),
    create: async () => ({ ok: false, code: server.lost, error: server.lost }),
    request: async (_id, mode) => ({ ok: true, data: { sent: mode !== 'copy', copied: mode === 'copy', recorded: server.recorded } }),
    renew: async () => ({ ok: true, data: ME }),
    logout: async (anyway) => {
      server.asked.push(anyway);
      if (!server.up && !anyway) return { ok: false, code: 'logout', error: errorText('logout') };
      server.loggedIn = false;
      return { ok: true, data: { ...ME, loggedIn: false } };
    },
  },
  price: {
    leagues: async () => ({ ok: true, data: { list: [{ id: 'Standard', text: 'Standard' }], suggested: 'Standard' } }),
    ninja: async () => (server.prices ? { ok: true, data: server.prices } : { ok: false }),
  },
};
installTsHarness({ virtual: { '../background/config.service': { ConfigService }, '../background/bridge': { bridge }, '../i18n/i18n': { I18n } } });
const { signal } = useAngularSignals();
provide(ConfigService, { config: () => ({ price: { league: '' } }) });
provide(I18n, { t: (k) => k });
const { ServicesState } = await import('../renderer/src/web/services/services.state.ts');

// A clock the test moves by hand.
mock.timers.enable({ apis: ['setTimeout'] });
const pass = (seconds) => mock.timers.tick(seconds * 1000);

async function open() {
  Object.assign(server, { up: true, loggedIn: true, asked: [] });
  const state = new ServicesState();
  await state.start();
  state.stop();
  await new Promise(setImmediate);
  return state;
}

// --- What the server did not confirm
{
  const state = await open();
  const asks = async (code) => {
    Object.assign(server, { lost: code, meAsked: 0 });
    await state.create({});
    await new Promise(setImmediate);
    return server.meAsked;
  };
  same([await asks('offline'), await asks('server'), await asks('bad_input')], [1, 1, 0], 'anunciar sem resposta: os meus anúncios são lidos de novo, porque ele pode ter entrado');
  const listsRead = async (ads) => {
    Object.assign(server, { ads, listed: 0 });
    await asks('offline');
    return server.listed;
  };
  same([await listsRead([]), await listsRead([{ id: 9 }])], [0, 1], 'anúncio que entrou sem resposta: a lista também é lida de novo');
  server.ads = [];
  const said = async (recorded, mode) => {
    server.recorded = recorded;
    await state.request({ id: 1 }, mode);
    await new Promise(setImmediate);
    return state.note().text;
  };
  same([await said(true, 'copy'), await said(false, 'copy'), await said(false, 'whisper')], ['svc.copied', 'svc.copied svc.unsaved', 'svc.sent svc.unsaved'], 'pedido que o servidor não anotou: avisa');
  server.loggedIn = false;
  await said(false, 'copy');
  same([state.loggedIn(), await said(false, 'copy')], [false, 'svc.copied'], 'sessão vencida aparece; sem conta não há Histórico, então não avisa');
}

// --- Filters and order of a list
{
  const { ServicesChoices, listingsTable } = await import('../renderer/src/web/services/services-table.ts');
  const HOUR = 60 * 60 * 1000;
  const noon = Date.UTC(2026, 11, 23, 12, 0);
  const until = (h) => ({ days: 127, fromMin: 8 * 60, toMin: h * 60, tz: 0 });
  const ad = (id, owner, toHour) => ({ id, type: 'boss', title: 'Chefe', character: owner, owner: { id: owner, name: owner }, rep: { tier: 'none', count: 0, average: null }, amount: id, currency: 'divine', schedule: until(toHour), createdAt: 0, expiresAt: noon + 7 * 24 * HOUR - id });
  const list = [ad(1, 'ana', 13), ad(2, 'bia', 20), ad(3, 'ana', 10)];
  const state = { lists: signal({ service: list, sell: null }), rates: signal(null), now: signal(noon) };
  const choices = new ServicesChoices();
  const table = listingsTable(state, choices, 'service');
  const ids = () => table.rows().map((r) => r.s.id);
  const groups = () => table.rows().filter((r) => r.group).map((r) => [r.group.open, r.group.count]);

  same([ids(), groups()], [[1, 2, 3], [[true, 2], [false, 1]]], 'no horário primeiro');
  state.now.set(noon + 2 * HOUR);
  same([ids(), groups()], [[1, 2, 3], [[true, 2], [false, 1]]], 'o horário virou: a lista aberta não se mexe');
  state.lists.set({ service: [...list], sell: null });
  same([ids(), groups()], [[2, 1, 3], [[true, 1], [false, 2]]], 'Atualizar refaz a ordem');
  same(table.rows().map((r) => r.open), [true, false, false], 'cada linha sabe em que grupo está');
  table.patch({ query: 'an', max: 2 });
  same(table.players().map((p) => [p.name, p.count]), [['ana', 1]], 'a contagem do jogador respeita os outros filtros');
  table.clear();
  table.pickPlayer(list[0]);
  same([ids(), table.filter().player], [[1, 3], { id: 'ana', name: 'ana' }], 'só os anúncios de um jogador');
  table.patch({ max: 2 });
  same(ids(), [1], 'os filtros se somam');
  const again = listingsTable(state, choices, 'service');
  same([again.rows().map((r) => r.s.id), listingsTable(state, choices, 'sell').filter().player], [[1], null], 'sair da tela e voltar mantém os filtros, cada aba com os seus');
  table.clear();
  table.sort.set('price');
  same([ids(), groups()], [[1, 2, 3], []], 'limpar volta tudo e mantém a ordem escolhida; os títulos são só dos Recomendados');
}

// --- A list left open
{
  const { ServicesChoices, listingsTable } = await import('../renderer/src/web/services/services-table.ts');
  const HOUR = 60 * 60 * 1000;
  const state = await open();
  const ad = (id, hours) => ({ id, type: 'boss', title: 'Chefe', character: 'Ana', owner: { id: '1', name: 'ana' }, rep: { tier: 'none', count: 0, average: null }, amount: id, currency: 'divine', schedule: null, expiresAt: state.now() + hours * HOUR });
  state.lists.set({ service: [ad(1, 1), ad(2, 9)], sell: null });
  const table = () => listingsTable(state, new ServicesChoices(), 'service');
  const left = table();
  const ids = (t) => t.rows().map((r) => r.s.id);
  for (const sort of ['price', 'best']) {
    left.sort.set(sort);
    same(ids(left).sort(), [1, 2], 'os dois no ar');
  }
  left.sort.set('price');
  ids(left);
  state.now.set(state.now() + 2 * HOUR);
  same(ids(left), [1, 2], 'expirou com a lista na tela: a linha não some debaixo do mouse');
  left.patch({ type: 'boss' });
  same([ids(left), ids(table()), left.all().length], [[2], [2], 1], 'filtrou, mudou a ordem ou voltou à aba: o anúncio expirado não aparece nem é contado');

  const { now } = Date;
  const visit = async (minutes) => {
    server.listed = 0;
    Date.now = () => now() + minutes * 60 * 1000;
    state.setView('mine');
    state.setView('services');
    await new Promise(setImmediate);
    return server.listed;
  };
  same([await visit(4), await visit(6), await visit(10), await visit(12)], [0, 1, 0, 1], 'voltar à aba lê a lista de novo quando ela tem mais de 5 minutos');
  Date.now = now;
}

// --- Prices in different currencies
{
  const { ServicesChoices, listingsTable } = await import('../renderer/src/web/services/services-table.ts');
  const ad = (amount, currency) => ({ id: `${amount} ${currency}`, type: 'boss', title: 'Chefe', character: 'Ana', owner: { id: '1', name: 'ana' }, rep: { tier: 'none' }, amount, currency, schedule: null, expiresAt: Infinity });
  const ads = [ad(1, 'mirror'), ad(300, 'chaos'), ad(1, 'divine'), ad(50, 'exalted')];
  // As poe.ninja gives them: how many of each make one Divine, and the Mirror as a line with its value.
  const priced = async (prices) => {
    server.prices = prices;
    const state = await open();
    state.lists.set({ service: ads, sell: null });
    const table = listingsTable(state, new ServicesChoices(), 'service');
    table.sort.set('price');
    return { state, table, ids: () => table.rows().map((r) => r.s.id) };
  };
  const rates = { exalted: 341.9, chaos: 25.7 };
  const cheapestFirst = ['50 exalted', '1 divine', '300 chaos', '1 mirror'];
  const { state, table, ids } = await priced({ lines: { mirror: { value: 2000 } }, rates });
  same(state.rates(), { divine: 1, exalted: 1 / 341.9, chaos: 1 / 25.7, mirror: 2000 }, 'quanto vale cada moeda em Divine');
  same(ids(), cheapestFirst, 'Menor preço compara as moedas pelo valor');
  table.patch({ max: 1, currency: 'divine' });
  same(ids(), ['50 exalted', '1 divine'], 'até 1 Divine: entra o que vale menos em outra moeda');
  same((await priced({ lines: {}, rates })).ids(), cheapestFirst, 'Mirror ainda sem cotação: fica no fim, e as outras continuam pelo valor');
  same((await priced(null)).ids(), ['50 exalted', '300 chaos', '1 divine', '1 mirror'], 'sem cotação nenhuma: agrupa por moeda, da que vale menos para a que vale mais');
  const late = await priced(null);
  late.table.patch({ max: 1, currency: 'divine' });
  same(late.ids(), ['1 divine'], 'sem cotação, até 1 Divine só mostra anúncios em Divine');
  server.prices = { lines: {}, rates };
  await late.state.refresh();
  late.state.lists.set({ service: ads, sell: null });
  same(late.ids(), ['50 exalted', '1 divine'], 'a cotação não veio ao abrir: Atualizar busca de novo');
}

done();
