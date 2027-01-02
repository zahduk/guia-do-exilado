// Usage: npm run test:upgrade
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { TradeClient, TradeError } = require('../main/src/trade/trade.cjs');
const tradeAuth = require('../main/src/trade/trade-auth.cjs');
let signedIn = false;
tradeAuth.status = async () => ({ loggedIn: signedIn });

let errors = 0;
let checked = 0;
const test = async (name, fn) => {
  checked++;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
};

const weightBody = (min = 10, n = 3) => ({
  query: { stats: [{ type: 'weight', value: { min }, filters: Array.from({ length: n }, (_, i) => ({ id: `explicit.s${i}`, value: { weight: n - i } })) }] },
  sort: { 'statgroup.0': 'desc' },
});
const countBody = (min = 3) => ({ query: { stats: [{ type: 'count', value: { min }, filters: [{ id: 'explicit.a' }, { id: 'explicit.b' }, { id: 'explicit.c' }] }] } });
const listing = (id, sum = 0) => ({ id, item: { pseudoMods: [`Sum: ${sum}`] } });

function fakeClient(site) {
  const c = Object.create(TradeClient.prototype);
  c.log = () => {};
  c.cache = new Map();
  c.searches = [];
  c.precheck = async () => {};
  c.search = async (_league, body, opts) => {
    c.searches.push({ body: structuredClone(body), anon: !!opts.forceAnonymous });
    return site(body, !!opts.forceAnonymous);
  };
  c.fetchListings = async (ids) => ids.map((id) => listing(id, 50));
  return c;
}
const ids = (n, prefix = 'x') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

await test('sem login: usa a busca simples e baixa as páginas pedidas', async () => {
  const c = fakeClient(() => ({ id: 'q1', total: 80, result: ids(80) }));
  const r = await c.searchUpgradesPaginated({ league: 'Standard', postBody: weightBody(), anonymousPostBody: countBody(), fetchPages: 3 });
  assert.equal(c.searches[0].anon, true);
  assert.equal(c.searches[0].body.query.stats[0].type, 'count');
  assert.equal(r.items.length, 30);
  assert.equal(r.usedAnonymousFallback, true);
  assert.equal(r.authenticated, false);
});

await test('o site cai no meio da busca: fica com os anúncios já lidos e avisa que a lista está incompleta', async () => {
  const run = async (failAt, err, site = () => ({ id: 'q1', total: 100, result: ids(100) }), body = countBody()) => {
    const c = fakeClient(site);
    let page = 0;
    c.fetchListings = async (batch) => {
      if (++page === failAt) throw err;
      return batch.map((id) => listing(id, 50));
    };
    const r = await c.searchUpgradesPaginated({ league: 'Standard', anonymousPostBody: body }).catch((e) => e);
    return r instanceof Error ? r : [r.items.length, r.fetchedCount, r.partial, page];
  };
  const down = new TradeError('fora do ar', { status: 502 });
  const check = new TradeError('verificação', { status: 403, blocked: true });
  const login = new TradeError('entre', { status: 401 });
  assert.deepEqual(await run(8, down), [70, 70, true, 8], 'e não insiste com o site fora do ar');
  assert.deepEqual(await run(0, down), [100, 100, false, 10]);
  assert.equal(await run(1, down), down, 'nada lido: o erro aparece');
  assert.equal(await run(3, check), check, 'a verificação do site é o jogador que passa');
  assert.equal(await run(3, login), login);
  // Too many listings: the first page of the broad search completes a narrower one.
  const narrow = (body) => (body.query.stats[0].value.min > 10 ? { id: 'n', total: 100, result: ids(20, 'n') } : { id: 'w', total: 20000, result: ids(100) });
  assert.deepEqual(await run(5, down, narrow, weightBody(10)), [40, 40, true, 5], 'também quando falha ao completar com a busca larga');
});

for (const [name, total, deny] of [['a segunda pesquisa', 30, 'search'], ['a segunda pesquisa, com anúncios demais', 10000, 'search'], ['as páginas da segunda pesquisa', 10000, 'fetch'], ['as páginas da segunda, ainda com anúncios demais', 20000, 'fetch']]) {
  // With the site down there is only something to show once a page has been read.
  for (const [what, limit] of [['o limite acaba', new TradeError('limit', { retry: 60 })], ...(total >= 10000 ? [['o site cai', new TradeError('down', { status: 502 })]] : [])]) await test(`${what} n${name}: mostra o que a primeira achou`, async () => {
    const found = Math.min(100, total);
    const c = fakeClient((body) => {
      if (c.searches.length === 1) return { id: 'one', total, result: ids(found) };
      if (deny === 'search') throw limit;
      return { id: 'two', total: total === 20000 ? 10000 : 200, result: ids(100, 'y') };
    });
    let pages = 0;
    c.fetchListings = async (page, queryId) => {
      if (queryId === 'two') throw limit;
      pages++;
      return page.map((id) => listing(id, 50));
    };
    signedIn = true;
    const r = await c.searchUpgradesPaginated({ league: 'Standard', postBody: weightBody(), anonymousPostBody: countBody() }).finally(() => (signedIn = false));
    const all = deny === 'search' ? found : 10;
    assert.deepEqual([r.partial, r.items.length, new Set(r.items.map((x) => x.id)).size, r.queryId, pages], [true, all, all, 'one', all / 10]);
  });
}

await test('a segunda pesquisa falha por outro motivo: fica com o que a primeira achou', async () => {
  const run = async (err, { signed = true, found = 60, total = found } = {}) => {
    const c = fakeClient(() => {
      if (c.searches.length > 1) throw err;
      return { id: 'one', total, result: ids(found) };
    });
    signedIn = signed;
    const r = await c.searchUpgradesPaginated({ league: 'Standard', postBody: weightBody(), anonymousPostBody: countBody() }).catch((e) => e).finally(() => (signedIn = false));
    return r instanceof Error ? r : [r.items.length, r.queryId, r.partial, r.authenticated, r.sessionExpired];
  };
  for (const err of [new TradeError('fora do ar', { status: 502 }), new TradeError('sem internet', { network: true }), new TradeError('Invalid query', { status: 400 })]) {
    assert.deepEqual(await run(err), [60, 'one', true, true, false]);
    assert.deepEqual(await run(err, { found: 100, total: 10000 }), [100, 'one', true, true, false], 'com anúncios demais');
    assert.deepEqual(await run(err, { signed: false, found: 12 }), [12, 'one', true, false, false], 'sem login');
    assert.equal(await run(err, { found: 0 }), err, 'a primeira não achou nada: o erro aparece');
  }
  const login = new TradeError('entre', { status: 401 });
  assert.deepEqual(await run(login), [60, 'one', true, false, true], 'login recusado: a tela diz que ele venceu');
  assert.deepEqual(await run(login, { signed: false, found: 12 }), [12, 'one', true, false, false], 'quem está sem conta não tem login para vencer');
  const check = new TradeError('verificação', { status: 403, blocked: true });
  assert.equal(await run(check), check, 'a verificação do site é o jogador que passa');
  assert.equal(await run(check, { signed: false, found: 12 }), check);
});

await test('10000+ e as páginas da segunda pesquisa falham: mostra tudo o que já veio', async () => {
  const run = async (failAt, narrow) => {
    const c = fakeClient((body) => (body.query.stats[0].value.min > 10 ? narrow : { id: 'w', total: 20000, result: ids(100) }));
    let page = 0;
    c.fetchListings = async (list, queryId) => {
      if (queryId === 'n' && ++page >= failAt) throw new TradeError('fora do ar', { status: 502 });
      return list.map((id) => listing(id, 50));
    };
    const r = await c.searchUpgradesPaginated({ league: 'Standard', anonymousPostBody: weightBody(10) });
    return [r.items.length, r.queryId, r.total, r.partial];
  };
  assert.deepEqual(await run(1, { id: 'n', total: 10000, result: ids(100, 'n') }), [10, 'w', 20000, true], 'ainda com anúncios demais');
  assert.deepEqual(await run(2, { id: 'n', total: 300, result: ids(100, 'n') }), [20, 'n', 20000, true], 'junto com a página já lida da busca larga');
});

await test('lista completada com a busca larga: o total é o dela', async () => {
  const run = async (total) => {
    const c = fakeClient((body) => (body.query.stats[0].value.min > 10 ? { id: 'n', total, result: ids(Math.min(100, total), 'n') } : { id: 'w', total: 20000, result: ids(100) }));
    const r = await c.searchUpgradesPaginated({ league: 'Standard', anonymousPostBody: weightBody(10) });
    return [r.items.length, r.total];
  };
  assert.deepEqual([await run(2), await run(300)], [[100, 20000], [100, 300]]);
});

await test('nota mínima digitada: não baixa sozinha', async () => {
  const run = async (total, opts) => {
    const c = fakeClient((body) => ({ id: 'q', total: body.query.stats[0].value.min >= 10 ? total : 200, result: ids(Math.min(100, total)) }));
    const r = await c.searchUpgradesPaginated({ league: 'Standard', anonymousPostBody: weightBody(10), ...opts });
    return [c.searches.length, r.finalQuery.query.stats[0].value.min, r.items.length];
  };
  assert.deepEqual(await run(5, { keepMinimum: true }), [1, 10, 5]);
  assert.deepEqual(await run(0, { keepMinimum: true }), [1, 10, 0]);
  assert.deepEqual((await run(5)).slice(0, 2), [2, 0.625], 'a do app ainda baixa');
  assert.equal((await run(20000, { keepMinimum: true }))[0] > 1, true, 'com anúncios demais ainda sobe');
});

await test('poucos anúncios com peso: a nota mínima cai de uma vez só', async () => {
  const c = fakeClient((body) => {
    const min = body.query.stats[0].value.min;
    return min >= 10 ? { id: 'a', total: 5, result: ids(5) } : { id: 'b', total: 200, result: ids(200) };
  });
  const r = await c._adjustUpgradeWeight('Standard', { res: { id: 'a', total: 5, result: ids(5) }, body: weightBody(10) }, 100, false, false);
  assert.equal(r.body.query.stats[0].value.min, 0.625);
  assert.equal(r.res.total, 200);
  const few = fakeClient(() => ({ id: 'a', total: 5, result: ids(5) }));
  await few._adjustUpgradeWeight('Standard', { res: { id: 'a', total: 5, result: ids(5) }, body: weightBody(500) }, 100, false, false);
  assert.equal(few.searches.length, 1, 'continua com poucos: não pesquisa de novo');
});

await test('sem vaga para baixar os anúncios: a pesquisa nem sai', async () => {
  const c = fakeClient(() => ({ id: 'q', total: 80, result: ids(80) }));
  const asked = [];
  c.precheck = async (...a) => {
    asked.push(a);
    throw new TradeError('limit', { retry: 600 });
  };
  await assert.rejects(c.searchUpgradesPaginated({ league: 'Standard', postBody: weightBody(), anonymousPostBody: countBody() }), (e) => e.retry === 600);
  assert.deepEqual([asked, c.searches.length], [[[['search', 'fetch'], 15_000]], 0]);
});

await test('o limite acaba no meio: mostra o que já baixou e avisa', async () => {
  const run = async (failAt, err) => {
    const c = fakeClient(() => ({ id: 'q', total: 80, result: ids(80) }));
    let page = 0;
    c.fetchListings = async (list) => {
      if (++page === failAt) throw err;
      return list.map((id) => listing(id, 50));
    };
    return c.searchUpgradesPaginated({ league: 'Standard', postBody: weightBody(), anonymousPostBody: countBody(), fetchPages: 5 });
  };
  const limit = new TradeError('limit', { retry: 60 });
  const cut = await run(3, limit);
  assert.deepEqual([cut.items.length, cut.partial], [20, true]);
  assert.deepEqual((({ items, partial }) => [items.length, partial])(await run(0)), [50, false]);
  await assert.rejects(run(1, limit), (e) => e === limit);
});

await test('10000+ anúncios: a nota sobe até a metade do melhor e guarda a busca larga', async () => {
  const c = fakeClient((body) => ({ id: 'n', total: body.query.stats[0].value.min > 10 ? 300 : 20000, result: ids(100) }));
  const start = { res: { id: 'w', total: 20000, result: ids(100) }, body: weightBody(10) };
  const r = await c._adjustUpgradeWeight('Standard', start, 100, false, false);
  assert.equal(r.body.query.stats[0].value.min, 30); // (50 + 10) / 2
  assert.equal(r.broad.id, 'w');
  assert.equal(start.body.query.stats[0].value.min, 10, 'a busca original não muda');
});

await test('busca por contagem: pede um mod a menos quando vem pouca coisa', async () => {
  const c = fakeClient((body) => ({ id: 'c', total: body.query.stats[0].value.min === 3 ? 2 : 50, result: ids(50) }));
  const r = await c._adjustUpgradeCount('Standard', { res: { id: 'c', total: 2, result: ids(2) }, body: countBody(3) }, 100, true, false);
  assert.equal(r.body.query.stats[0].value.min, 2);
});

await test('busca por contagem: os que têm mais mods vêm primeiro e nunca ficam de fora', async () => {
  const run = async (found, failAt = 0) => {
    const c = fakeClient((body) => {
      const list = found[body.query.stats[0].value.min];
      return { id: `q${body.query.stats[0].value.min}`, total: list.length === 100 ? 500 : list.length, result: list };
    });
    const pages = [];
    c.fetchListings = async (list, queryId) => {
      if (pages.push(queryId) === failAt) throw new TradeError('fora do ar', { status: 502 });
      return list.map((id) => listing(id));
    };
    return { c, pages, r: await c.searchUpgradesPaginated({ league: 'Standard', anonymousPostBody: countBody(3) }) };
  };
  const { c, r } = await run({ 3: ids(5, 'a'), 2: ids(100, 'b') });
  assert.deepEqual([r.items.map((x) => x.id), r.total, r.queryId, r.partial, c.searches.length], [[...ids(5, 'a'), ...ids(95, 'b')], 500, 'q2', false, 2]);
  const three = await run({ 3: ids(2, 'a'), 2: [...ids(2, 'a'), ...ids(3, 'b')], 1: [...ids(1, 'b'), ...ids(99, 'c')] });
  assert.deepEqual(three.r.items.map((x) => x.id), [...ids(2, 'a'), ...ids(3, 'b'), ...ids(95, 'c')], 'também quando cai duas vezes');
  assert.deepEqual([...new Set(three.pages)], ['q3', 'q2', 'q1'], 'cada anúncio é pedido pela busca que o achou');
  const none = await run({ 3: [], 2: ids(100, 'b') });
  assert.deepEqual([none.r.items.length, none.pages.length], [100, 10], 'a primeira sem nada não custa página');
  const down = await run({ 3: ids(5, 'a'), 2: ids(100, 'b') }, 3);
  assert.deepEqual([down.r.items.length, down.r.partial, down.pages.length], [15, true, 3], 'o site cai no meio: fica com o que veio');
});

await test('completa com a busca larga sem repetir anúncios', async () => {
  const c = fakeClient(() => ({}));
  const out = await c._backfillUpgrades([listing('a'), listing('b')], { id: 'w', ids: ['a', 'c', 'd', 'e'], items: [listing('a'), listing('c')] }, 4, false);
  assert.deepEqual(
    out.map((x) => x.id),
    ['a', 'b', 'c', 'd'],
  );
  c.fetchListings = async () => {
    throw new TradeError('limit', { retry: 60 });
  };
  const cut = await c._backfillUpgrades([listing('a')], { id: 'w', ids: ['a', 'c', 'd'], items: [listing('c')] }, 4, false);
  assert.deepEqual([cut.map((x) => x.id), cut.cut], [['a', 'c'], true], 'o limite acabou aqui: fica o que já veio');
});

await test('sem busca nenhuma: erro claro', async () => {
  const c = fakeClient(() => ({}));
  await assert.rejects(() => c.searchUpgradesPaginated({ league: 'Standard' }), TradeError);
});

await test('soma ponderada vira "pelo menos N dos mods mais pesados"', async () => {
  const c = fakeClient(() => ({}));
  const next = c._weightToCount(weightBody(10, 15), 12);
  assert.equal(next.query.stats[0].type, 'count');
  assert.equal(next.query.stats[0].filters.length, 12);
  assert.equal(next.query.stats[0].value.min, 3);
  assert.deepEqual(next.sort, { 'stat.explicit.s0': 'desc' });
});

await test('busca complexa: metade dos mods, nunca menos que 6', async () => {
  const c = fakeClient(() => ({}));
  const half = c._reduceStatFilters(weightBody(10, 16));
  assert.equal(half.query.stats[0].filters.length, 8);
  assert.equal(half.query.stats[0].value.min, 5);
  assert.equal(c._reduceStatFilters(weightBody(10, 6)), null);
});

await test('lê a soma do anúncio ("Sum: 12.5")', async () => {
  const c = fakeClient(() => ({}));
  assert.equal(c._entryWeight(listing('a', 12.5)), 12.5);
  assert.equal(c._entryWeight({}), 0);
});

const failingSite = (errs) => {
  const c = fakeClient((body) => {
    const err = errs.shift();
    if (err) throw err;
    return { id: 'ok', total: 50, result: ids(50), body };
  });
  return c;
};

await test('limite (429), login e rede: a busca não é repetida', async () => {
  for (const err of [new TradeError('limit', { retry: 10 }), new TradeError('login', { status: 401 }), new TradeError('net', { network: true })]) {
    const c = failingSite([err]);
    const body = { ...weightBody(10, 20), sort: { 'total.dps': 'desc' } };
    await assert.rejects(() => c._upgradeSearch('Standard', body, true, true), (e) => e === err);
    assert.equal(c.searches.length, 1);
  }
});

await test('busca recusada (400): ajusta e tenta de novo', async () => {
  const c = failingSite([new TradeError('Query is too complex', { status: 400 }), new TradeError('Query is too complex', { status: 400 })]);
  const r = await c._upgradeSearch('Standard', weightBody(10, 24), false, false);
  assert.equal(c.searches.length, 3);
  assert.equal(r.body.query.stats[0].filters.length, 6);
});

await test('busca grande demais: o resultado diz que a busca enviada foi outra', async () => {
  const run = async (errs, signed, body = weightBody(10, 24)) => {
    const c = failingSite(errs.map((text) => new TradeError(text, { status: 400 })));
    signedIn = signed;
    const r = await c.searchUpgradesPaginated({ league: 'Standard', postBody: body, anonymousPostBody: body, adjustWeight: false }).finally(() => (signedIn = false));
    return [r.converted, r.finalQuery.query.stats[0].type, r.finalQuery.query.stats[0].filters.length];
  };
  const big = 'Query is too complex';
  assert.deepEqual(await run([], false), [false, 'weight', 24]);
  assert.deepEqual(await run([big], false), [true, 'count', 12], 'sem login vira contagem');
  assert.deepEqual(await run([big], true), [true, 'weight', 12], 'com login perde mods');
  assert.deepEqual(await run([big, big], true, weightBody(10, 6)), [true, 'count', 6], 'recusada com login e refeita sem ele');
  assert.deepEqual(await run(['Unknown sort key'], false, { ...weightBody(10, 24), sort: { 'stat.explicit.s0': 'desc' } }), [false, 'weight', 24], 'só a ordem mudou');
});

// The real search and listing pages, with only the network faked.
function memoryClient(sum) {
  const c = Object.create(TradeClient.prototype);
  Object.assign(c, { log: () => {}, cache: new Map(), searching: new Map(), sent: [], precheck: async () => {} });
  c.http = async (url, { body } = {}) => {
    c.sent.push(url.includes('/search/') ? 'busca' : 'página');
    if (body) {
      c.weights = body.query.stats[0].filters.map((f) => f.value.weight);
      return { id: `q${c.sent.length}`, total: 200, result: ['aa', 'bb'] };
    }
    return { result: [listing('aa', sum(c.weights)), listing('bb', 1)] };
  };
  return c;
}

await test('outros pesos com os mesmos anúncios: a soma lida é a da busca nova', async () => {
  const c = memoryClient(([weight]) => weight * 10);
  const run = async (body) => c._entryWeight((await c.searchUpgradesPaginated({ league: 'Standard', anonymousPostBody: body })).items[0]);
  const heavier = weightBody();
  heavier.query.stats[0].filters[0].value.weight = 8;
  assert.deepEqual([await run(weightBody()), await run(heavier), c.sent], [30, 80, ['busca', 'página', 'busca', 'página']]);
  assert.deepEqual([await run(weightBody()), await run(heavier), c.sent.length], [30, 80, 4], 'as mesmas buscas de novo não pedem nada ao site');
  assert.deepEqual([await run(weightBody(5)), c.sent.slice(4)], [30, ['busca']], 'só a nota mínima mudou: a página serve');
});

await test('voltar a um item pesquisado há pouco: vem da memória, mesmo com o limite do site cheio', async () => {
  const c = memoryClient(() => 5);
  const run = (min) => c.searchUpgradesPaginated({ league: 'Standard', anonymousPostBody: weightBody(min) });
  const { items } = await run(10);
  c.precheck = async () => {
    throw new TradeError('limit', { retry: 51 });
  };
  assert.deepEqual([(await run(10)).items, c.sent.length], [items, 2]);
  await assert.rejects(run(20), (e) => e.retry === 51, 'uma busca nova ainda espera');
  assert.equal(c.sent.length, 2);
});

await test('"too complex ... Logging in will increase this limit" (texto real do site) não é login vencido', async () => {
  const c = fakeClient(() => ({ id: 'q', total: 0, result: [] }));
  const msg = 'Query is too complex. Please reduce the amount of filters used.\nLogging in will increase this limit.';
  assert.equal(c._isLoginError(new TradeError(msg, { status: 400 })), false);
  assert.equal(c._isComplexityError(new TradeError(msg, { status: 400 })), true);
  assert.equal(c._isLoginError(new TradeError('x', { status: 401 })), true);
});

await test('arma sem login: ordem por DPS total recusada (400) vira ordem por DPS', async () => {
  const c = failingSite([new TradeError('Unknown sort key', { status: 400 })]);
  const r = await c._upgradeSearch('Standard', { ...weightBody(), sort: { 'total.dps': 'desc' } }, true, true);
  assert.deepEqual(r.body.sort, { dps: 'desc' });
  assert.equal(c.searches.length, 2);
});

await test('ligas: sem poe.ninja a lista do trade fica guardada e falha do site não repete', async () => {
  const c = Object.create(TradeClient.prototype);
  Object.assign(c, { log: () => {}, leagueList: null, leagueGuess: null, failures: new Map(), calls: [] });
  let siteDown = false;
  c.http = async (url) => {
    c.calls.push(url);
    if (url.includes('poe.ninja')) throw new TradeError('ninja down');
    if (siteDown) throw new TradeError('site down', { status: 503 });
    return { result: [{ id: 'Standard' }, { id: 'Dawn' }] };
  };
  const a = await c.leagues();
  const b = await c.leagues();
  assert.equal(a.suggested, 'Dawn');
  assert.equal(b, a);
  assert.equal(c.calls.length, 2);
  c.leagueGuess = null;
  siteDown = true;
  await assert.rejects(() => c.leagues());
  await assert.rejects(() => c.leagues());
  assert.equal(c.calls.filter((u) => u.includes('/data/leagues')).length, 2);
});

await test('ligas: endereço antigo bloqueado usa os nomes do poe.ninja', async () => {
  const c = Object.create(TradeClient.prototype);
  Object.assign(c, { log: () => {}, leagueList: null, leagueGuess: null, failures: new Map(), calls: [] });
  c.http = async (url) => {
    if (url.includes('poe.ninja')) return { economyLeagues: [{ name: 'Dawn', indexed: true, hardcore: false }, { name: 'Standard', indexed: true }] };
    throw new TradeError('blocked', { status: 403, blocked: true });
  };
  const r = await c.leagues();
  assert.deepEqual(r.list.map((l) => l.id), ['Dawn', 'Standard']);
  assert.equal(r.suggested, 'Dawn');
});

// 23/12/2026: the site answered 200 with {"result":[]} and a 4 h cache; the app fell back to Standard with no message.
await test('ligas: lista vazia do site usa os nomes do poe.ninja e pergunta de novo depois', async () => {
  const c = Object.create(TradeClient.prototype);
  Object.assign(c, { log: () => {}, leagueList: null, leagueGuess: null, failures: new Map(), calls: [] });
  let empty = true;
  c.http = async (url, init = {}) => {
    if (url.includes('poe.ninja')) return { economyLeagues: [{ name: 'Dawn', indexed: true, hardcore: false }, { name: 'Standard' }] };
    c.calls.push(init);
    return { result: empty ? [] : [{ id: 'Dawn' }, { id: 'HC Dawn' }, { id: 'Standard' }] };
  };
  const r = await c.leagues();
  assert.equal(r.suggested, 'Dawn');
  assert.equal(await c.leagues(), r, 'guardada por alguns minutos');
  assert.equal(c.calls.length, 1);
  assert.equal(c.calls[0].noStore, true, 'a resposta vazia não pode vir do cache');
  empty = false;
  c.forgetFailures();
  assert.deepEqual((await c.leagues()).list.map((l) => l.id), ['Dawn', 'HC Dawn', 'Standard']);
});

await test('ligas: site vazio e poe.ninja fora viram erro, nunca Standard calado', async () => {
  const c = Object.create(TradeClient.prototype);
  Object.assign(c, { log: () => {}, leagueList: null, leagueGuess: null, failures: new Map() });
  c.http = async (url) => {
    if (url.includes('poe.ninja')) throw new TradeError('ninja down');
    return { result: [] };
  };
  await assert.rejects(() => c.leagues(), /manutenção|maintenance/);
});

await test('ligas: com o app aberto há horas, a liga nova entra sem ninguém esperar por ela', async () => {
  const c = Object.create(TradeClient.prototype);
  Object.assign(c, { log: () => {}, leagueList: null, leagueGuess: null, failures: new Map() });
  const site = { ninja: true, now: 'Dawn', asked: 0, slow: null };
  c.http = async (url) => {
    const name = site.now;
    if (!url.includes('poe.ninja')) return { result: [{ id: name }, { id: 'Standard' }] };
    site.asked++;
    await site.slow;
    if (!site.ninja) throw new TradeError('ninja down');
    return { economyLeagues: [{ name, indexed: true, hardcore: false }, { name: 'Standard', indexed: true }] };
  };
  const settle = () => new Promise((r) => setImmediate(r));
  const suggested = () => Promise.race([c.leagues().then((r) => r.suggested), new Promise((r) => setTimeout(r, 200, 'esperando'))]);
  const realNow = Date.now;
  let minutes = 0;
  Date.now = () => realNow() + minutes * 60_000;
  try {
    // poe.ninja down when the app opened: the guess answers, and is asked again later.
    site.ninja = false;
    assert.equal(await suggested(), 'Dawn');
    site.ninja = true;
    minutes += 5;
    let open;
    site.slow = new Promise((r) => (open = r));
    assert.equal(await suggested(), 'Dawn', 'o poe.ninja demorando não segura a busca');
    open();
    await settle();
    site.asked = 0;
    minutes += 30;
    site.now = 'Nova';
    assert.deepEqual([await suggested(), site.asked], ['Dawn', 0], 'lista recente: não pergunta de novo');

    minutes += 60;
    site.slow = new Promise((r) => (open = r));
    assert.deepEqual([await suggested(), await suggested(), site.asked], ['Dawn', 'Dawn', 1], 'lista antiga: responde na hora e pergunta uma vez só');
    open();
    await settle();
    assert.deepEqual([await suggested(), (await c.leagues()).list.map((l) => l.id)], ['Nova', ['Nova', 'Standard']]);

    site.ninja = false;
    minutes += 90;
    await suggested();
    await settle();
    assert.deepEqual([await suggested(), site.asked], ['Nova', 2], 'sem resposta: a lista de antes fica, e o site não é perguntado a cada busca');
    site.ninja = true;
    site.now = 'Outra';
    minutes += 5;
    await suggested();
    await settle();
    assert.equal(await suggested(), 'Outra');
  } finally {
    Date.now = realNow;
  }
});

await test('dados do site: lista vazia não é guardada', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-trade-'));
  try {
    const c = Object.create(TradeClient.prototype);
    Object.assign(c, { log: () => {}, cache: new Map(), loading: new Map(), failures: new Map(), dataDir: dir });
    let items = [];
    c.http = async (url) => {
      if (url.endsWith('/items')) return { result: items };
      return { result: [{ id: 'explicit', entries: [] }] };
    };
    await assert.rejects(() => c.data(), /manutenção|maintenance/);
    assert.equal(fs.existsSync(path.join(dir, 'trade-data-en.json')), false);
    items = [{ id: 'armour', entries: [] }];
    c.forgetFailures();
    assert.equal((await c.data()).items.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

await test('ligas: só no endereço antigo e sem login (o site novo responde 401 até logado)', async () => {
  const c = Object.create(TradeClient.prototype);
  Object.assign(c, { log: () => {}, leagueList: null, leagueGuess: null, failures: new Map(), calls: [] });
  c.http = async (url, init = {}) => {
    c.calls.push({ url, anon: !!init.forceAnonymous });
    if (url.includes('poe.ninja')) return { economyLeagues: [] };
    return { result: [{ id: 'Standard' }, { id: 'Dawn' }] };
  };
  const r = await c.leagues();
  assert.equal(r.suggested, 'Dawn');
  const leagues = c.calls.filter((x) => x.url.includes('/data/leagues'));
  assert.deepEqual(leagues, [{ url: 'https://www.pathofexile.com/api/trade2/data/leagues', anon: true }]);
});

const LVL = { disabled: false, filters: { lvl: { max: 63 } } };
const withLevel = (body) => ({ ...body, query: { ...body.query, status: { option: 'securable' }, filters: { req_filters: LVL } } });
const assertLevel = (c) => {
  assert.ok(c.searches.length > 0);
  for (const s of c.searches) assert.deepEqual(s.body.query.filters.req_filters, LVL, 'toda busca enviada leva o nível máximo');
};

await test('nível máximo: segue em todas as buscas (sem login, contagem, menos mods, ordem e nota ajustadas)', async () => {
  const errs = [new TradeError('Query is too complex', { status: 400 }), new TradeError('Query is too complex', { status: 400 }), new TradeError('Unknown sort key', { status: 400 })];
  const c = fakeClient((body) => {
    const err = errs.shift();
    if (err) throw err;
    return { id: 'q', total: body.query.stats[0].value.min >= 3 ? 2 : 50, result: ids(50) };
  });
  const r = await c.searchUpgradesPaginated({ league: 'Standard', postBody: withLevel(weightBody(10, 30)), anonymousPostBody: withLevel(weightBody(10, 30)), fetchPages: 2 });
  assert.ok(c.searches.length >= 4);
  assert.deepEqual(r.finalQuery.query.filters.req_filters, LVL);
  assertLevel(c);
});

await test('nível máximo: segue na nota que sobe e desce', async () => {
  const c = fakeClient((body) => ({ id: 'n', total: body.query.stats[0].value.min > 10 ? 300 : 20000, result: ids(100) }));
  await c._adjustUpgradeWeight('Standard', { res: { id: 'w', total: 20000, result: ids(100) }, body: withLevel(weightBody(10)) }, 100, false, false);
  const d = fakeClient((body) => ({ id: 'n', total: body.query.stats[0].value.min >= 5 ? 5 : 200, result: ids(5) }));
  await d._adjustUpgradeWeight('Standard', { res: { id: 'a', total: 5, result: ids(5) }, body: withLevel(weightBody(10)) }, 100, false, false);
  assertLevel(c);
  assertLevel(d);
});

if (errors) {
  console.log(`\n${errors} de ${checked} testes falharam.`);
  process.exit(1);
}
console.log(`busca de upgrades: ${checked} testes OK`);
