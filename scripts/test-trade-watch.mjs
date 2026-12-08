// Usage: npm run test:watch
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { TradeWatch, parseTradeUrl, decodeSearchId, MAX_WATCHES, WATCH_TTL_MS, BACKOFF_MS } = require('../main/src/trade/trade-watch.cjs');
const { TradeClient } = require('../main/src/trade/trade.cjs');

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

// Same shapes as a capture from the trade site (7/12/2026); account and tokens replaced.
const SEARCH_ID = 'H4sIAAAAAAAAE1WNQQqAMAwE_7JnX5CviEi0UQqlLU1EpPTvUr3o3oYddivU2A4FVaRsPkUQVNaj8BIEbXh6BY0VdmUBgaPDgM0Hk9KLqU0ffLX5w85r33KgjYPKz13ZZE_l-t2fwjlFtJ4brLW5TqAAAAA';
const URL_OK = `https://www.pathofexile.com/trade2/search/poe2/Standard/${SEARCH_ID}`;
const PUSH = JSON.stringify({ result: 'eyJ0eXAiOiJKV1QifQ.eyJleHAiOjF9.c2ln', count: 2 });
const LISTING = (id) => ({ id, listing: { price: { type: '~b/o', amount: 1, currency: 'exalted' }, fee: 9383, account: { name: 'seller#0001', online: null }, hideout_token: 'h.t.k' }, item: { name: 'Rapture Mast', typeLine: 'Roaring Staff' } });

function fakeTimers() {
  let t = 0;
  const list = new Map();
  let seq = 0;
  return {
    now: () => t,
    timers: { set: (fn, ms) => (list.set(++seq, { fn, at: t + ms }), seq), clear: (id) => list.delete(id) },
    pending: () => [...list.values()].map((x) => x.at - t).sort((a, b) => a - b),
    advance(ms) {
      t += ms;
      for (const [id, x] of [...list]) if (x.at <= t) (list.delete(id), x.fn());
    },
  };
}

function fakeSocket() {
  const s = { closed: false, close() { s.closed = true; } };
  return s;
}

function setup({ signed = true, fetchLive, gate } = {}) {
  const clock = fakeTimers();
  const sockets = [];
  const found = [];
  const changes = [];
  const watch = new TradeWatch({
    trade: { fetchLive: fetchLive ?? (async () => [LISTING('a'), LISTING('b')]) },
    auth: { canSign: async () => signed },
    onChange: (l) => changes.push(l),
    onFound: (id, ls) => found.push({ id, ls }),
    openSocket: async (url) => {
      if (gate) await gate;
      const s = fakeSocket();
      s.url = url;
      sockets.push(s);
      return s;
    },
    now: clock.now,
    timers: clock.timers,
  });
  return { watch, clock, sockets, found, changes };
}
const tick = () => new Promise((r) => setImmediate(r));

await test('link do trade: liga e busca saem do endereço', () => {
  assert.deepEqual(parseTradeUrl(URL_OK), { league: 'Standard', searchId: SEARCH_ID });
  assert.deepEqual(parseTradeUrl(URL_OK + '/live'), { league: 'Standard', searchId: SEARCH_ID });
  assert.deepEqual(parseTradeUrl('https://www.pathofexile.com/trade2/search/poe2/Rise%20of%20the%20Abyssal/abc'), { league: 'Rise of the Abyssal', searchId: 'abc' });
  assert.equal(parseTradeUrl('https://evil.com/trade2/search/poe2/Standard/abc'), null);
  assert.equal(parseTradeUrl('http://www.pathofexile.com/trade2/search/poe2/Standard/abc'), null);
  assert.equal(parseTradeUrl('https://www.pathofexile.com/trade/search/Standard/abc'), null);
  assert.equal(parseTradeUrl('https://www.pathofexile.com/trade2/search/poe2/Standard/ab$c'), null);
});

await test('socket abre no endereço do live search e fica "live"', async () => {
  const { watch, sockets } = setup();
  await watch.add(URL_OK, 'cajado');
  assert.equal(sockets[0].url, `wss://www.pathofexile.com/api/trade2/live/poe2/Standard/${SEARCH_ID}`);
  sockets[0].onopen();
  assert.equal(watch.list()[0].status, 'live');
});

await test('mensagem do site: busca os anúncios na hora e avisa', async () => {
  const calls = [];
  const { watch, sockets, found } = setup({ fetchLive: async (token, id) => (calls.push([token, id]), [LISTING('a'), LISTING('b')]) });
  const id = await watch.add(URL_OK);
  sockets[0].onopen();
  sockets[0].onmessage({ data: PUSH });
  await tick();
  assert.deepEqual(calls, [[JSON.parse(PUSH).result, SEARCH_ID]]);
  assert.equal(found.length, 1);
  assert.equal(found[0].id, id);
  assert.equal(found[0].ls[0].listing.hideout_token, 'h.t.k');
  assert.equal(watch.list()[0].found, 2);
});

await test('mensagens que não são anúncios são ignoradas', async () => {
  const calls = [];
  const { watch, sockets, found } = setup({ fetchLive: async () => (calls.push(1), []) });
  await watch.add(URL_OK);
  for (const data of ['not json', '{"auth":true}', '{"result":""}', '{"result":5}']) sockets[0].onmessage({ data });
  await tick();
  assert.equal(calls.length, 0);
  assert.equal(found.length, 0);
});

await test(`no máximo ${MAX_WATCHES} buscas e sem repetir a mesma`, async () => {
  const { watch } = setup();
  for (let i = 0; i < MAX_WATCHES; i++) await watch.add(`https://www.pathofexile.com/trade2/search/poe2/Standard/id${i}`);
  await assert.rejects(watch.add('https://www.pathofexile.com/trade2/search/poe2/Standard/extra'), /5/);
  await assert.rejects(watch.add('https://www.pathofexile.com/trade2/search/poe2/Standard/id0'), /já|already/);
});

await test('sem login não abre socket', async () => {
  const { watch, sockets } = setup({ signed: false });
  await watch.add(URL_OK);
  assert.equal(sockets.length, 0);
  assert.equal(watch.list()[0].status, 'auth');
});

await test('queda do socket: reconecta com espera crescente', async () => {
  const { watch, sockets, clock } = setup();
  await watch.add(URL_OK);
  for (let i = 0; i < BACKOFF_MS.length + 1; i++) {
    sockets.at(-1).onclose({ code: 1006 });
    assert.equal(watch.list()[0].status, 'reconnecting');
    const wait = BACKOFF_MS[Math.min(i, BACKOFF_MS.length - 1)];
    assert.equal(clock.pending()[0], wait, `espera ${i}`);
    clock.advance(wait);
    await tick();
  }
  assert.equal(sockets.length, BACKOFF_MS.length + 2);
});

await test('socket estável por 2 min: a espera volta ao começo', async () => {
  const { watch, sockets, clock } = setup();
  await watch.add(URL_OK);
  sockets[0].onclose({ code: 1006 });
  clock.advance(BACKOFF_MS[0]);
  await tick();
  sockets[1].onopen();
  clock.advance(2 * 60 * 1000);
  sockets[1].onclose({ code: 1006 });
  assert.equal(clock.pending()[0], BACKOFF_MS[0]);
});

await test('30 min: a busca pausa, fecha o socket e renova com um clique', async () => {
  const { watch, sockets, clock } = setup();
  const id = await watch.add(URL_OK);
  sockets[0].onopen();
  clock.advance(WATCH_TTL_MS);
  assert.equal(watch.list()[0].status, 'expired');
  assert.equal(sockets[0].closed, true);
  assert.deepEqual(clock.pending(), []);
  await watch.renew(id);
  assert.equal(sockets.length, 2);
  assert.equal(watch.list()[0].expiresAt, clock.now() + WATCH_TTL_MS);
});

await test('fechamento atrasado do socket antigo não derruba o socket renovado', async () => {
  const { watch, sockets, clock } = setup();
  const id = await watch.add(URL_OK);
  sockets[0].onopen();
  clock.advance(WATCH_TTL_MS);
  await watch.renew(id);
  sockets[1].onopen();
  sockets[0].onclose({ code: 1000 });
  assert.equal(watch.list()[0].status, 'live');
  assert.deepEqual(clock.pending(), [WATCH_TTL_MS]);
  assert.equal(sockets.length, 2);
});

await test('busca removida enquanto o socket abria: o socket fecha na chegada', async () => {
  let open;
  const { watch, sockets } = setup({ gate: new Promise((r) => (open = r)) });
  const adding = watch.add(URL_OK);
  await tick();
  watch.remove(watch.list()[0].id);
  open();
  await adding;
  assert.equal(sockets.length, 1);
  assert.equal(sockets[0].closed, true);
  assert.equal(sockets[0].onmessage, undefined);
});

await test('sessão recusada ao buscar anúncios: pausa e pede login', async () => {
  const { watch, sockets } = setup({ fetchLive: async () => { throw Object.assign(new Error('401'), { authExpired: true }); } });
  await watch.add(URL_OK);
  sockets[0].onopen();
  sockets[0].onmessage({ data: PUSH });
  await tick();
  assert.equal(watch.list()[0].status, 'auth');
  assert.equal(sockets[0].closed, true);
});

await test('outro erro ao buscar (ex.: limite): a busca continua viva', async () => {
  const { watch, sockets } = setup({ fetchLive: async () => { throw Object.assign(new Error('429'), { retry: 10 }); } });
  await watch.add(URL_OK);
  sockets[0].onopen();
  sockets[0].onmessage({ data: PUSH });
  await tick();
  assert.equal(watch.list()[0].status, 'live');
});

await test('remover fecha o socket e não reconecta', async () => {
  const { watch, sockets, clock } = setup();
  const id = await watch.add(URL_OK);
  watch.remove(id);
  assert.equal(sockets[0].closed, true);
  assert.deepEqual(clock.pending(), []);
  assert.equal(watch.list().length, 0);
});

await test('fetchLive: só aceita token e busca bem formados', async () => {
  const c = Object.create(TradeClient.prototype);
  const urls = [];
  c.http = async (url) => (urls.push(url), { result: [LISTING('a'), null] });
  const ls = await c.fetchLive('aa.bb.cc', 'H4s_-x');
  assert.equal(ls.length, 1);
  assert.equal(urls[0], 'https://www.pathofexile.com/api/trade2/fetch/aa.bb.cc?query=H4s_-x&realm=poe2');
  await assert.rejects(c.fetchLive('aa.bb', 'x'));
  await assert.rejects(c.fetchLive('aa.bb.cc/../x', 'x'));
  await assert.rejects(c.fetchLive('aa.bb.cc', 'x&realm=poe1'));
});

// Real handshake on a local server: the runtime's WebSocket must send the login cookie, Origin and User-Agent.
const URL_B = 'https://www.pathofexile.com/trade2/search/poe2/Standard/BBB';
const PREVIEW = { icon: '', title: ['Ruby Ring'], rarity: 'normal', sections: [] };
const SOURCE = { text: 'Item Class: Rings', plan: { mode: 'search' }, listing: 'securable', max: 5, currency: 'divine', preview: PREVIEW };

await test('origem da checagem de preço: fica guardada e marca a busca como editável', async () => {
  const { watch } = setup();
  const a = await watch.add(URL_OK, 'por link');
  const b = await watch.add(URL_B, 'pelo preço', SOURCE);
  assert.deepEqual(watch.list().map((w) => [w.id, w.editable]), [[a, false], [b, true]]);
  assert.deepEqual(watch.source(b), SOURCE);
  assert.equal(watch.source(a), null);
  assert.equal('source' in watch.list()[1], false);
  assert.deepEqual(watch.list().map((w) => w.preview), [null, PREVIEW]);
});

await test('editar: mesma posição e id, socket novo na busca nova, contagem zerada', async () => {
  const { watch, sockets, clock } = setup();
  const a = await watch.add(URL_OK, 'velha', SOURCE);
  const b = await watch.add(URL_B, 'outra');
  await sockets[0].onmessage({ data: PUSH });
  clock.advance(10 * 60 * 1000);
  await watch.replace(a, 'https://www.pathofexile.com/trade2/search/poe2/Standard/CCC', 'nova', { ...SOURCE, max: 3 });
  sockets[2].onopen();
  assert.equal(sockets[0].closed, true);
  assert.equal(sockets[2].url.endsWith('/Standard/CCC'), true);
  const [first, second] = watch.list();
  assert.deepEqual([first.id, first.name, first.searchId, first.found, first.status, second.id], [a, 'nova', 'CCC', 0, 'live', b]);
  assert.equal(first.expiresAt, clock.now() + WATCH_TTL_MS);
  assert.equal(watch.source(a).max, 3);
});

await test('editar para uma busca já vigiada por outra: recusa e a antiga continua viva', async () => {
  const { watch, sockets } = setup();
  const a = await watch.add(URL_OK, 'a', SOURCE);
  await watch.add(URL_B, 'b');
  sockets.forEach((x) => x.onopen());
  await assert.rejects(() => watch.replace(a, URL_B, 'x', SOURCE), /already|já/);
  assert.equal(sockets[0].closed, false);
  assert.deepEqual(watch.list().map((w) => [w.searchId, w.status]), [[SEARCH_ID, 'live'], ['BBB', 'live']]);
});

await test('editar sem mudar a busca: só renova, sem recusar como repetida', async () => {
  const { watch, sockets } = setup();
  const a = await watch.add(URL_OK, 'a', SOURCE);
  await watch.replace(a, URL_OK, 'a2', SOURCE);
  assert.equal(watch.list()[0].name, 'a2');
  assert.equal(sockets.length, 2);
});

await test('editar busca que não existe mais: erro claro', async () => {
  const { watch } = setup();
  await assert.rejects(() => watch.replace('w99', URL_OK, 'x', SOURCE), /não está mais nas buscas ao vivo|not found in the watch/);
});

await test('id da busca: é a própria busca comprimida, lida sem rede', () => {
  assert.deepEqual(decodeSearchId(SEARCH_ID), { status: { option: 'securable' }, stats: [{ type: 'and', filters: [] }], filters: { type_filters: { disabled: false, filters: { category: { option: 'weapon' } } } } });
  assert.equal(decodeSearchId('abc'), null);
  assert.equal(decodeSearchId('H4sIAAAA'), null);
  const zlib = require('node:zlib');
  const b64 = (o) => zlib.gzipSync(Buffer.from(JSON.stringify(o))).toString('base64url');
  assert.equal(decodeSearchId(b64([1, 2])), null);
  assert.equal(decodeSearchId(b64({ pad: 'x'.repeat(300_000) })), null);
});

await test('busca colada: a lista traz a busca lida do id; da checagem de preço, não', async () => {
  const { watch } = setup();
  await watch.add(URL_OK, 'colada');
  await watch.add(URL_B, 'preço', SOURCE);
  assert.equal(watch.list()[0].query.filters.type_filters.filters.category.option, 'weapon');
  assert.equal(watch.list()[1].query, null);
});

const WQ = await import('../renderer/src/web/trade-watch/watch-query.ts');
const TEXTS = { 'pseudo.pseudo_total_life': '+# total maximum Life', 'explicit.stat_1': '#% increased Spell Damage', 'pseudo.res': '+#% total Resistance' };
const textOf = (id) => TEXTS[id];

await test('editar busca colada: filtro novo numa busca sem filtros cria o grupo "and"', () => {
  const q = decodeSearchId(SEARCH_ID);
  q.stats = [];
  const stats = [WQ.newStat('explicit.stat_1', textOf)];
  stats[0].min = 80;
  const out = WQ.applyEdit(q, stats, { max: 3, option: 'divine' });
  assert.deepEqual(out.stats, [{ type: 'and', filters: [{ id: 'explicit.stat_1', value: { min: 80 }, disabled: false }] }]);
  assert.deepEqual(out.filters.trade_filters.filters.price, { option: 'divine', max: 3 });
  assert.equal(out.filters.type_filters.filters.category.option, 'weapon');
  assert.deepEqual(q.stats, []);
});

await test('editar busca colada: filtro tirado da lista sai da busca; o resto fica', () => {
  const q = { stats: [{ type: 'and', filters: [{ id: 'pseudo.pseudo_total_life', value: { min: 40 } }, { id: 'pseudo.res', value: { min: 55 }, disabled: true }] }, { type: 'count', value: { min: 1 }, filters: [{ id: 'explicit.stat_1' }] }] };
  const stats = WQ.queryStats(q, textOf).filter((x) => x.id !== 'pseudo.pseudo_total_life');
  stats.push(WQ.newStat('pseudo.pseudo_total_life', textOf));
  const out = WQ.applyEdit(q, stats, { max: null, option: '' });
  assert.deepEqual(out.stats[0].filters.map((f) => [f.id, f.value, f.disabled]), [['pseudo.res', { min: 55 }, true], ['pseudo.pseudo_total_life', {}, false]]);
  assert.deepEqual(out.stats[1], { type: 'count', value: { min: 1 }, filters: [{ id: 'explicit.stat_1', value: {}, disabled: false }] });
});

await test('prévia de busca colada sem filtros: mostra a linha de aviso, não uma caixa vazia', () => {
  const q = decodeSearchId(SEARCH_ID);
  assert.deepEqual(WQ.queryPreview(q, [], '', 'Any mods').sections, [[{ kind: 'prop', text: 'Any mods' }]]);
  assert.deepEqual(WQ.queryPreview(q, [], 'Max price: 2 divine', 'Any mods').sections, [[{ kind: 'prop', text: 'Any mods' }], [{ kind: 'prop', text: 'Max price: 2 divine' }]]);
});

function ninjaClient(byType, history) {
  const c = Object.create(TradeClient.prototype);
  c.cache = new Map();
  const urls = [];
  c.http = async (url) => {
    urls.push(url);
    const u = new URL(url);
    if (u.pathname.endsWith('/overview')) return byType[u.searchParams.get('type')] ?? { core: { rates: {} }, lines: [] };
    if (u.pathname.endsWith('/history')) return history[u.searchParams.get('id')] ?? [];
    throw new Error('unexpected ' + url);
  };
  return { c, urls };
}
const RATES = { exalted: 500, chaos: 5 };
const LINE = (id, name, baseType, extra = {}) => ({ id, name, baseType, primaryValue: 2, listingCount: 10, corrupted: false, ...extra });

await test('histórico do poe.ninja: acha o único pelo nome e base em qualquer tipo', async () => {
  const { c, urls } = ninjaClient(
    { UniqueArmours: { core: { rates: RATES }, lines: [LINE(7, 'Astramentis', 'Onyx Amulet'), LINE(8, 'Astramentis', 'Onyx Amulet', { corrupted: true, listingCount: 99 }), LINE(9, 'Astramentis', 'Onyx Amulet', { listingCount: 30, primaryValue: 3 })] } },
    { 9: [{ daysAgo: 2, value: 3.5, count: 20 }, { daysAgo: 0, value: 3, count: 30 }, { daysAgo: 'x', value: 1 }] },
  );
  const h = await c.uniqueHistory('Runes of Aldur', 'astramentis', 'Onyx Amulet');
  assert.deepEqual(h, { name: 'Astramentis', base: 'Onyx Amulet', value: 3, listings: 30, rates: { divine: 1, exalted: 500, chaos: 5 }, points: [{ daysAgo: 2, value: 3.5, count: 20 }, { daysAgo: 0, value: 3, count: 30 }] });
  assert.ok(urls.some((u) => u.includes('/history?league=Runes%20of%20Aldur&type=UniqueArmours&id=9')));
  const n = urls.length;
  await c.uniqueHistory('Runes of Aldur', 'Astramentis', 'Onyx Amulet');
  assert.equal(urls.length, n);
});

await test('histórico do poe.ninja: único que o site não tem dá null', async () => {
  const { c } = ninjaClient({}, {});
  assert.equal(await c.uniqueHistory('Runes of Aldur', 'Nada', 'Ring'), null);
});

await test('limite da vigia: vem da checagem de preço ou do preço lido do id', async () => {
  const zlib = require('node:zlib');
  const id = zlib.gzipSync(Buffer.from(JSON.stringify({ filters: { trade_filters: { filters: { price: { option: 'divine', max: 4 } } } } }))).toString('base64url');
  const { watch } = setup();
  await watch.add(URL_OK, 'sem preço');
  await watch.add('https://www.pathofexile.com/trade2/search/poe2/Standard/' + id, 'com preço');
  await watch.add(URL_B, 'checagem', SOURCE);
  assert.deepEqual(watch.list().map((w) => w.limit), [null, { max: 4, currency: 'divine' }, { max: 5, currency: 'divine' }]);
});

const WH = await import('../renderer/src/web/trade-watch/watch-history.ts');

await test('histórico: preço do poe.ninja (divine) convertido para a moeda da vigia', () => {
  assert.equal(WH.convert(2, { divine: 1, exalted: 500 }, 'exalted'), 1000);
  assert.equal(WH.convert(2, { divine: 1, exalted: 500 }, 'divine'), 2);
  assert.equal(WH.convert(2, { divine: 1 }, 'chaos'), null);
});

await test('histórico: faixas em volta do preço máximo dizem há quantos dias apareceu', () => {
  const pts = [{ daysAgo: 6, value: 6 }, { daysAgo: 5, value: 9 }, { daysAgo: 3, value: 10 }, { daysAgo: 1, value: 12 }, { daysAgo: 0, value: 13 }];
  const b = WH.bands(pts, 10, 7);
  assert.deepEqual(b.map((x) => [x.key, x.lastDaysAgo, x.days]), [['far-below', 6, 1], ['below', 5, 1], ['near', 3, 1], ['above', 0, 2], ['far-above', null, 0]]);
  assert.deepEqual(WH.bands(pts, 10, 4).map((x) => x.days), [0, 0, 1, 2, 0]);
});

await test('histórico: menor preço da janela e quando', () => {
  const pts = [{ daysAgo: 9, value: 1 }, { daysAgo: 4, value: 7 }, { daysAgo: 2, value: 5 }, { daysAgo: 0, value: 8 }];
  assert.deepEqual(WH.lowest(pts, 7), { value: 5, daysAgo: 2 });
  assert.equal(WH.lowest([], 7), null);
});

await test('histórico: último dia com preço no máximo ou abaixo', () => {
  const pts = [{ daysAgo: 40, value: 4 }, { daysAgo: 9, value: 6 }, { daysAgo: 3, value: 5 }, { daysAgo: 0, value: 12 }];
  assert.equal(WH.lastAtOrUnder(pts, 5), 3);
  assert.equal(WH.lastAtOrUnder(pts, 4.5), 40);
  assert.equal(WH.lastAtOrUnder(pts, 3), null);
});

await test('WebSocket do Node envia cookie, Origin e User-Agent', async () => {
  const seen = {};
  const server = http.createServer();
  server.on('upgrade', (req, sock) => {
    Object.assign(seen, { cookie: req.headers.cookie, origin: req.headers.origin, ua: req.headers['user-agent'], path: req.url });
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const body = Buffer.from(PUSH);
    sock.write(Buffer.concat([Buffer.from([0x81, body.length]), body]));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/trade2/live/poe2/Standard/abc`, { headers: { Cookie: 'POESESSID=x; cf_clearance=y', Origin: 'https://www.pathofexile.com', 'User-Agent': 'UA-test' } });
  const data = await new Promise((resolve, reject) => {
    ws.onmessage = (ev) => resolve(ev.data);
    ws.onerror = () => reject(new Error('socket error'));
    setTimeout(() => reject(new Error('timeout')), 3000);
  });
  ws.close();
  server.close();
  assert.equal(data, PUSH);
  assert.deepEqual(seen, { cookie: 'POESESSID=x; cf_clearance=y', origin: 'https://www.pathofexile.com', ua: 'UA-test', path: '/api/trade2/live/poe2/Standard/abc' });
});

console.log(errors ? `\n${errors} de ${checked} teste(s) falharam.` : `vigia do trade: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
