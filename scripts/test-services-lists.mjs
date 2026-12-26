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
    ninja: async () => ({ ok: false }),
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
  const ad = (id, owner, toHour) => ({ id, type: 'boss', title: 'Chefe', character: owner, owner: { id: owner, name: owner }, rep: { tier: 'none', count: 0, average: null }, amount: id, currency: 'divine', schedule: until(toHour), createdAt: 0, expiresAt: 100 - id });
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

done();
