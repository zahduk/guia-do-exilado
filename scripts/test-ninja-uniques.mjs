// Usage: npm run test:ninja-uniques
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { NINJA_UNIQUES } from './fixtures/ninja-types.mjs';

const require = createRequire(import.meta.url);
const electron = { net: {}, app: { getPath: () => '' }, session: {}, BrowserWindow: class {} };
const load = Module._load;
Module._load = (id, ...rest) => (id === 'electron' ? electron : load(id, ...rest));
const { TradeClient, TradeError } = require('../main/src/trade/trade.cjs');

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

// The real constructor needs Electron: only the methods under test, without the price timer.
const client = (answer) => {
  const t = Object.create(TradeClient.prototype);
  t.prices = new Map();
  t.watchPrices = () => {};
  t.logs = [];
  t.log = (...args) => t.logs.push(args);
  t.urls = [];
  t.http = async (url) => {
    t.urls.push(url);
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return t;
};

await test('site que não responde: cada caso com o seu código, para a tela escrever no idioma dela', async () => {
  let answer = null;
  const get = async () => answer ?? Promise.reject(new Error('net::ERR_INTERNET_DISCONNECTED'));
  electron.net.fetch = get;
  electron.session.defaultSession = { fetch: get, getUserAgent: () => '', webRequest: { onHeadersReceived: () => {} } };
  const t = Object.assign(Object.create(TradeClient.prototype), { hostBlockedUntil: new Map(), hasLogin: async () => false, userAgent: () => '', log: () => {} });
  const leagues = 'https://www.pathofexile.com/api/trade2/data/leagues';
  await assert.rejects(t.http('https://poe.ninja/x'), { code: 'offline-ninja', network: true });
  await assert.rejects(t.http(leagues), { code: 'offline-trade', network: true });
  answer = { ok: false, status: 502, headers: new Headers(), text: async () => '' };
  await assert.rejects(t.http(leagues), { code: 'down', status: 502 });
});

const PAGE = {
  core: { primary: 'divine', rates: { exalted: 150, chaos: 26 } },
  lines: [
    { detailsId: 'temporalis-silk-robe', name: 'Temporalis', baseType: 'Silk Robe', icon: 'https://web.poecdn.com/a.png', primaryValue: 699.4, listingCount: 5, sparkLine: { totalChange: 12, data: [null, null, 1, 5, 12] } },
    { detailsId: 'temporalis-runemastered-silk-robe', name: 'Temporalis', baseType: 'Runemastered Silk Robe', icon: '', primaryValue: 1113, listingCount: 1, sparkLine: { totalChange: 0, data: [null, null, null, null, 0] } },
    { detailsId: 'no-price', name: 'X', baseType: 'Y' },
  ],
};

await test('únicos vêm da página de anúncios e cada base é uma linha', async () => {
  const t = client(PAGE);
  const r = await t.ninja('Conquerors of Wraeclast', 'UniqueArmours');
  assert.match(t.urls[0], /\/poe2\/api\/economy\/stash\/current\/item\/overview\?league=Conquerors%20of%20Wraeclast&type=UniqueArmours$/);
  assert.deepEqual(Object.keys(r.lines), ['temporalis-silk-robe', 'temporalis-runemastered-silk-robe']);
  const a = r.lines['temporalis-silk-robe'];
  assert.equal(a.base, 'Silk Robe');
  assert.equal(a.value, 699.4);
  assert.equal(a.listings, 5);
  assert.equal(a.change, 12);
  assert.deepEqual(a.spark, [1, 5, 12]);
  assert.deepEqual(r.lines['temporalis-runemastered-silk-robe'].spark, []);
  assert.equal(r.rates.exalted, 150);
});

await test('toda categoria de únicos do poe.ninja abre com os preços, relíquias também', async () => {
  for (const type of NINJA_UNIQUES) {
    const t = client(PAGE);
    assert.equal(Object.keys((await t.ninja('Conquerors of Wraeclast', type))?.lines ?? {}).length, 2, type);
    assert.equal(new URL(t.urls[0]).searchParams.get('type'), type);
  }
});

await test('404 do poe.ninja vem vazio, sem erro, e fica no log', async () => {
  const t = client(new TradeError('404', { status: 404 }));
  const r = await t.ninja('Conquerors of Wraeclast', 'UniqueJewels');
  assert.deepEqual(r.lines, {});
  assert.deepEqual(t.logs.map(([, info]) => info), [{ league: 'Conquerors of Wraeclast', type: 'UniqueJewels' }]);
});

await test('outro erro do site continua sendo erro', async () => {
  const t = client(new TradeError('500', { status: 500 }));
  await assert.rejects(() => t.ninja('Conquerors of Wraeclast', 'UniqueJewels'));
});

await test('categoria desconhecida não pede nada', async () => {
  const t = client(PAGE);
  assert.equal(await t.ninja('Conquerors of Wraeclast', 'UniqueNothing'), null);
  assert.equal(t.urls.length, 0);
});

const currency = (id, primaryValue, totalChange, data) => ({ id, primaryValue, sparkline: { totalChange, data } });
const STANDARD = {
  core: { primary: 'exalted', rates: { divine: 0.0625, chaos: 0.25 } },
  items: [{ id: 'exalted', name: 'Exalted Orb' }, { id: 'divine', name: 'Divine Orb' }, { id: 'chaos', name: 'Chaos Orb' }],
  lines: [currency('exalted', 1, -80, [0, -80]), currency('divine', 16, -50, [0, -50]), currency('chaos', 4, 200, [0, 200])],
};
// One answer per page type, like the real site.
const pages = (byType) => {
  const t = client(null);
  t.http = async (url) => {
    t.urls.push(url);
    return byType[new URL(url).searchParams.get('type')];
  };
  return t;
};

await test('liga cotada em Exalted: tudo sai em Divine', async () => {
  const r = await pages({ Currency: STANDARD }).ninja('Standard', 'Currency');
  assert.equal(r.primary, 'divine');
  assert.deepEqual(r.rates, { exalted: 16, chaos: 4 });
  assert.equal(r.lines.divine.value, 1);
  assert.equal(r.lines.exalted.value, 0.0625);
  assert.equal(r.lines.chaos.value, 0.25);
});

await test('liga cotada em Exalted: a variação também é contra o Divine', async () => {
  const r = await pages({ Currency: STANDARD }).ninja('Standard', 'Currency');
  // Divine halved, Chaos tripled (both in Exalted): against the Divine, Chaos went up 6 times and Exalted twice.
  assert.equal(r.lines.chaos.change, 500);
  assert.deepEqual(r.lines.chaos.spark, [0, 500]);
  assert.equal(r.lines.exalted.change, 100);
  assert.deepEqual(r.lines.exalted.spark, [0, 100]);
});

await test('liga cotada em Exalted: as outras páginas usam a mesma conta', async () => {
  const rune = { core: STANDARD.core, items: [{ id: 'r', name: 'Masterwork Rune' }], lines: [currency('r', 48, 50, [0, 50])] };
  const uniques = { core: STANDARD.core, lines: [{ detailsId: 'x', name: 'X', baseType: 'Y', primaryValue: 32, sparkLine: { totalChange: 0, data: [0, 0] } }] };
  const t = pages({ Currency: STANDARD, Runes: rune, UniqueWeapons: uniques });
  const r = await t.ninja('Standard', 'Runes');
  assert.equal(r.lines.r.value, 3);
  assert.equal(r.lines.r.change, 200);
  assert.deepEqual(r.rates, { exalted: 16, chaos: 4 });
  const u = await t.ninja('Standard', 'UniqueWeapons');
  assert.equal(u.lines.x.value, 2);
  assert.equal(u.lines.x.change, 100);
  assert.equal(t.urls.filter((x) => /type=Currency/.test(x)).length, 1);
});

await test('sem taxa do Divine nada vira preço em Divine', async () => {
  const page = { core: { primary: 'exalted', rates: { chaos: 0.25 } }, items: STANDARD.items, lines: [currency('exalted', 1, 0, []), currency('chaos', 4, 0, [])] };
  const r = await pages({ Currency: page }).ninja('Nova', 'Currency');
  assert.deepEqual(r.lines, {});
  assert.deepEqual(r.rates, {});
  assert.deepEqual(Object.keys(r.unpriced).sort(), ['chaos', 'divine', 'exalted']);
});

await test('liga cotada em Divine: valores iguais e o Divine sem variação própria', async () => {
  const page = { core: { primary: 'divine', rates: { exalted: 300, chaos: 25 } }, items: STANDARD.items, lines: [currency('divine', 1, -14.78, [-27, -14.78]), currency('exalted', 0.003325, -31.49, [-16, -31.49])] };
  const t = pages({ Currency: page });
  const r = await t.ninja('Conquerors of Wraeclast', 'Currency');
  assert.deepEqual(r.rates, { exalted: 300, chaos: 25 });
  assert.equal(r.lines.exalted.value, 0.003325);
  assert.equal(r.lines.exalted.change, -31.49);
  // The site quotes the Divine's own line in another currency.
  assert.equal(r.lines.divine.change, null);
  assert.deepEqual(r.lines.divine.spark, []);
  assert.equal(t.urls.length, 1);
});

await test('sem internet: o aviso fala do poe.ninja, não do site de trade', async () => {
  const { net } = electron;
  net.fetch = async () => { throw new Error('offline'); };
  const t = Object.create(TradeClient.prototype);
  Object.assign(t, { hostBlockedUntil: new Map(), gates: {}, userAgent: () => 'x', log: () => {} });
  await assert.rejects(() => t.http('https://poe.ninja/x'), /poe\.ninja/);
});

// ---------- A search in Economy asks for every category at once ----------
const ALL = ['Currency', 'Fragments', 'Abyss', 'UncutGems', 'LineageSupportGems', 'Essences', 'SoulCores', 'Idols', 'Runes', 'Ritual', 'Expedition', 'Delirium', 'UniqueWeapons', 'UniqueArmours', 'UniqueJewels'];
// The real request, with `answer(url)` in place of the internet. → what went out and how many were open together at most.
async function askAll(answer) {
  const seen = { sent: 0, open: 0, most: 0 };
  electron.net.fetch = async (url) => {
    seen.sent++;
    seen.most = Math.max(seen.most, ++seen.open);
    await new Promise((r) => setTimeout(r, 1));
    seen.open--;
    return answer(url);
  };
  const t = Object.create(TradeClient.prototype);
  Object.assign(t, { prices: new Map(), watchPrices: () => {}, hostBlockedUntil: new Map(), gates: {}, userAgent: () => 'x', log: () => {} });
  const results = await Promise.allSettled(ALL.map((type) => t.ninja('Standard', type)));
  return { ...seen, results, failed: results.filter((r) => r.status === 'rejected').length };
}

await test('todas as categorias de uma vez: no máximo 4 páginas abertas no poe.ninja, e todas chegam', async () => {
  // Quoted in Exalted: every page also waits for the Currency one, which must not hold a place it needs.
  const r = await askAll(() => Response.json(STANDARD));
  assert.deepEqual([r.most, r.sent, r.failed], [4, ALL.length, 0]);
});

await test('poe.ninja diz que foram pedidos demais: as páginas da fila não saem', async () => {
  const r = await askAll(() => new Response('{}', { status: 429, headers: { 'retry-after': '60' } }));
  assert.deepEqual([r.sent, r.failed], [4, ALL.length]);
  assert.match(r.results.at(-1).reason.message, /60 s/);
});

await test('poe.ninja não responde: a fila não espera tudo de novo, e uma falha rápida não derruba as outras', async () => {
  const now = Date.now;
  let ms = 0;
  Date.now = () => now() + ms;
  try {
    const slow = await askAll(() => {
      ms += 15_000;
      throw new Error('timeout');
    });
    assert.deepEqual([slow.sent, slow.failed], [4, ALL.length]);
  } finally {
    Date.now = now;
  }
  let first = true;
  const quick = await askAll(() => {
    if (!first) return Response.json(STANDARD);
    first = false;
    throw new Error('ECONNRESET');
  });
  assert.equal(quick.sent, ALL.length);
  assert.equal((await askAll(() => Response.json(STANDARD))).failed, 0, 'depois da falha tudo volta ao normal');
});

console.log(errors ? `${errors} de ${checked} testes falharam.` : `únicos do poe.ninja: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
