// Usage: npm run test:live
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';

const require = createRequire(import.meta.url);
const { LiveSearches, parseLink, describeQuery, readMessage, readSaved, RUN_MS, WARN_MS, RETRY_MS, MAX_RETRIES, MAX_SEARCHES, MAX_SAVED, MAX_FETCH_FAILS } = require('../main/src/trade/trade-live.cjs');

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

const flush = () => new Promise((r) => setImmediate(r));

function fakeClock() {
  let now = 1_000_000;
  let seq = 0;
  const timers = new Map();
  return {
    now: () => now,
    timers: {
      set: (fn, ms) => {
        const id = ++seq;
        timers.set(id, { at: now + ms, fn });
        return id;
      },
      clear: (id) => timers.delete(id),
    },
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].fn();
        await flush();
      }
      now = end;
    },
  };
}

function setup({ signed = true, fetchNew, canSign, saved, openFails } = {}) {
  const clock = fakeClock();
  const sockets = [];
  const found = [];
  const warned = [];
  const stopped = [];
  const stoppedIds = [];
  const fetches = [];
  const live = new LiveSearches({
    openSocket: async (url) => {
      openFails?.();
      const s = {
        url,
        closed: false,
        close() {
          this.closed = true;
        },
      };
      sockets.push(s);
      return s;
    },
    fetchNew:
      fetchNew ??
      (async (_search, { signal: _signal, ...what }) => {
        fetches.push(what);
        return (what.ids ?? ['b'.repeat(32)]).map((id) => ({ id, listing: {}, item: {} }));
      }),
    canSign: canSign ?? (async () => signed),
    onFound: (id, list) => found.push({ id, list }),
    onWarn: (id) => warned.push(id),
    onStop: (id, reason) => {
      stopped.push(reason);
      stoppedIds.push(id);
    },
    onSave: (list) => saved?.push(list),
    now: clock.now,
    timers: clock.timers,
    jitter: () => 0,
  });
  return { live, clock, sockets, found, warned, stopped, stoppedIds, fetches };
}

const ID = 'a'.repeat(32);

await test('main e tela aceitam os mesmos links de busca', async () => {
  const { SEARCH_LINK_RE } = require('../main/src/trade/trade-site.cjs');
  const { TRADE_SEARCH_LINK_RE } = await import('../renderer/src/web/background/trade-site.ts');
  const links = [
    ['https://pathofexile2.com/trade/search/poe2/Standard/Ab12', true],
    ['https://pathofexile2.com/br/trade/search/poe2/Standard/Ab12', true],
    ['https://www.pathofexile.com/trade2/search/poe2/Standard/Ab12', true],
    ['https://br.pathofexile.com/trade2/search/poe2/Standard/Ab12', true],
    ['https://pathofexile2.com.evil.io/trade/search/poe2/Standard/Ab12', false],
    ['https://evilpathofexile2.com/trade/search/poe2/Standard/Ab12', false],
    ['http://pathofexile2.com/trade/search/poe2/Standard/Ab12', false],
    ['https://pathofexile2.com/trade2/search/poe2/Standard/Ab12', false],
  ];
  for (const [url, ok] of links) {
    assert.equal(SEARCH_LINK_RE.test(url), ok, 'main: ' + url);
    assert.equal(TRADE_SEARCH_LINK_RE.test(url), ok, 'tela: ' + url);
  }
});

await test('link do site vira liga e busca', () => {
  assert.deepEqual(parseLink('https://www.pathofexile.com/trade2/search/poe2/Fate%20of%20the%20Vaal/Ab12Cd34Ef'), { league: 'Fate of the Vaal', searchId: 'Ab12Cd34Ef' });
  assert.deepEqual(parseLink('https://pathofexile2.com/trade/search/poe2/Fate%20of%20the%20Vaal/Ab12Cd34Ef'), { league: 'Fate of the Vaal', searchId: 'Ab12Cd34Ef' });
  assert.deepEqual(parseLink('https://pathofexile2.com/br/trade/search/poe2/Standard/Ab12Cd34Ef/live'), { league: 'Standard', searchId: 'Ab12Cd34Ef' });
  assert.equal(parseLink('https://pathofexile2.com.evil.io/trade/search/poe2/Standard/Ab12Cd34Ef'), null);
  assert.deepEqual(parseLink('https://www.pathofexile.com/trade2/search/poe2/Standard/Ab12Cd34Ef/live'), { league: 'Standard', searchId: 'Ab12Cd34Ef' });
  assert.equal(parseLink('https://example.com/trade2/search/poe2/Standard/Ab12Cd34Ef'), null);
  assert.equal(parseLink('https://www.pathofexile.com/trade/search/Standard/Ab12Cd34Ef'), null);
  assert.equal(parseLink(''), null);
});

await test('link com a busca comprimida (PoB) vira consulta', () => {
  const inner = { status: { option: 'securable' }, stats: [{ type: 'weight', filters: [{ id: 'explicit.stat_124131830', value: { weight: 58.9 } }], value: { min: 1 } }], filters: { trade_filters: { filters: { price: { max: 5 } } } } };
  const packed = gzipSync(JSON.stringify(inner)).toString('base64url');
  assert.ok(packed.startsWith('H4sI') && packed.length > 200);
  const p = parseLink(`https://www.pathofexile.com/trade2/search/poe2/Standard/${packed}`);
  assert.deepEqual(p, { league: 'Standard', query: { query: inner, sort: { price: 'asc' } } });
  const full = { query: inner, sort: { 'statgroup.0': 'desc' } };
  assert.deepEqual(parseLink(`https://www.pathofexile.com/trade2/search/poe2/Standard?q=${encodeURIComponent(JSON.stringify(full))}`), { league: 'Standard', query: full });
  const site = gzipSync(JSON.stringify(full)).toString('base64url');
  assert.deepEqual(parseLink(`https://pathofexile2.com/trade/search/poe2/Fate%20of%20the%20Vaal/${site}/live`), { league: 'Fate of the Vaal', query: full });
  assert.equal(parseLink(`https://pathofexile2.com/trade/search/poe2/Standard/${gzipSync('[1,2]').toString('base64url')}`), null);
  assert.equal(parseLink(`https://pathofexile2.com/trade/search/poe2/Standard/${gzipSync('x'.repeat(60_000)).toString('base64url')}`), null);
  assert.equal(parseLink('https://www.pathofexile.com/trade2/search/poe2/Standard/H4sIlixo'), null);
  assert.equal(parseLink('https://www.pathofexile.com/trade2/search/poe2/Standard?q=nada'), null);
  assert.equal(parseLink('https://www.pathofexile.com/trade2/search/poe2/Standard'), null);
});

await test('busca colada sem nome mostra o que procura e o preço máximo do próprio link', async () => {
  const body = (query, price) => ({ query: { ...query, filters: { ...(query.filters ?? {}), ...(price ? { trade_filters: { filters: { price } } } : {}) } }, sort: { price: 'asc' } });
  const kind = (option) => ({ filters: { type_filters: { filters: { category: { option } } } } });
  const named = (q) => describeQuery(q).name;
  assert.deepEqual(describeQuery(body({ type: 'Sapphire Ring' }, { max: 5, option: 'divine' })), { name: 'Sapphire Ring', maxPrice: { amount: 5, currency: 'divine' } });
  assert.deepEqual(describeQuery(body({ type: 'Sapphire Ring' }, { max: 5 })).maxPrice, null, 'sem moeda o site converte: não é "até 5 Exalted"');
  assert.equal(named(body({ name: 'Headhunter', type: 'Heavy Belt' })), 'Headhunter');
  assert.equal(named(body({ type: { option: 'Ruby', discriminator: 'x' } })), 'Ruby');
  assert.equal(named(body(kind('accessory.ring'))), 'Ring');
  assert.equal(named(body(kind('armour.chest'))), 'Body Armour');
  assert.equal(named(body({ stats: [] })), '');
  for (const bad of [null, undefined, 3, { query: null }, { query: { type: 3, filters: 'x' } }]) assert.equal(typeof named(bad), 'string');

  const id = gzipSync(JSON.stringify(body({ type: 'Stellar Amulet' }, { max: 2, option: 'divine' }))).toString('base64url');
  const { live } = setup();
  await live.add({ league: 'Standard', searchId: id, name: '  ' });
  live.restore(readSaved({ searches: [{ league: 'Hardcore', searchId: id }, { league: 'Outra', searchId: id, name: 'Meu amuleto' }, { league: 'Standard', searchId: 'Ab12Cd34Ef' }] }));
  assert.deepEqual(live.list().map((s) => [s.name, s.maxPrice?.amount ?? null]), [['Stellar Amulet', 2], ['Stellar Amulet', 2], ['Meu amuleto', 2], ['', null]], 'as já guardadas sem nome também ganham um');
});

await test('mensagens do site', () => {
  assert.deepEqual(readMessage(JSON.stringify({ new: [ID, 'x'] })), { kind: 'ids', ids: [ID] });
  assert.equal(readMessage(JSON.stringify({ result: 'aaaa.bbbbbbbbbb.cccc' })).kind, 'token');
  assert.deepEqual(readMessage('{"auth":false}'), { kind: 'login' });
  assert.equal(readMessage('{"auth":true}'), null);
  assert.equal(readMessage('não é json'), null);
});

await test('sem login a busca fica pausada', async () => {
  const { live, sockets } = setup({ signed: false });
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  const [s] = live.list();
  assert.equal(s.status, 'paused');
  assert.equal(s.reason, 'login');
  assert.equal(sockets.length, 0);
});

await test('conecta, avisa aos 58 min e pausa aos 60', async () => {
  const { live, clock, sockets, warned } = setup();
  const id = await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef', name: 'Cajado' });
  assert.match(sockets[0].url, /^wss:\/\/pathofexile2\.com\/api\/trade\/live\/poe2\/Standard\/Ab12Cd34Ef$/);
  sockets[0].onopen();
  assert.equal(live.list()[0].status, 'live');
  assert.equal(live.list()[0].expiresAt, clock.now() + RUN_MS);
  await clock.advance(RUN_MS - WARN_MS - 1);
  assert.deepEqual(warned, []);
  await clock.advance(1);
  assert.deepEqual(warned, [id]);
  await clock.advance(WARN_MS);
  const s = live.list()[0];
  assert.equal(s.status, 'paused');
  assert.equal(s.reason, 'time');
  assert.ok(sockets[0].closed);
});

await test('renovar devolve a hora (rodando ou pausada)', async () => {
  const { live, clock, sockets } = setup();
  const id = await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  sockets[0].onopen();
  await clock.advance(20 * 60 * 1000);
  await live.renew(id);
  assert.equal(live.list()[0].expiresAt, clock.now() + RUN_MS);
  assert.equal(sockets.length, 1);
  await clock.advance(RUN_MS);
  assert.equal(live.list()[0].status, 'paused');
  await live.renew(id);
  assert.equal(sockets.length, 2);
  assert.equal(live.list()[0].status, 'connecting');
});

await test(`no máximo ${MAX_SEARCHES} buscas e sem repetir`, async () => {
  const { live } = setup();
  for (let i = 0; i < MAX_SEARCHES; i++) await live.add({ league: 'Standard', searchId: 'Search' + i });
  await assert.rejects(live.add({ league: 'Standard', searchId: 'Outra1' }), { code: 'full' });
  live.remove(live.list()[0].id);
  await assert.rejects(live.add({ league: 'Standard', searchId: 'Search1' }), { code: 'duplicate' });
  await assert.rejects(live.add({ league: 'Standard', searchId: '../x' }), { code: 'invalid' });
});

await test('push com mais de 10 anúncios busca em lotes, sem perder o resto', async () => {
  const { live, sockets, found, fetches } = setup();
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  sockets[0].onopen();
  const ids = Array.from({ length: 23 }, (_, i) => i.toString(16).padStart(32, '0'));
  sockets[0].onmessage({ data: JSON.stringify({ new: ids }) });
  for (let i = 0; i < 5; i++) await flush();
  const asked = fetches.filter((f) => f.ids).map((f) => f.ids.length);
  assert.deepEqual(asked, [10, 10, 3]);
  assert.equal(found.reduce((n, f) => n + f.list.length, 0), 23);
});

await test('id longo do site (busca comprimida) abre a busca ao vivo', async () => {
  const { live, sockets } = setup();
  const longId = 'H4sIAAAAAAAAA' + 'x'.repeat(1200);
  await live.add({ league: 'Standard', searchId: longId });
  assert.equal(live.list()[0].status, 'connecting');
  assert.ok(sockets[0].url.endsWith('/Standard/' + longId));
});

await test('anúncio novo busca uma vez e não repete', async () => {
  const { live, sockets, found, fetches } = setup();
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  sockets[0].onopen();
  sockets[0].onmessage({ data: JSON.stringify({ new: [ID] }) });
  await flush();
  sockets[0].onmessage({ data: JSON.stringify({ new: [ID] }) });
  await flush();
  assert.equal(fetches.length, 1);
  assert.equal(found.length, 1);
  assert.equal(live.list()[0].found, 1);
  sockets[0].onmessage({ data: JSON.stringify({ result: 'aaaa.bbbbbbbbbb.cccc' }) });
  await flush();
  assert.deepEqual(fetches[1], { token: 'aaaa.bbbbbbbbbb.cccc' });
  assert.equal(found.length, 2);
});

await test('login recusado pausa a busca', async () => {
  const { live, sockets } = setup({
    fetchNew: async () => {
      throw Object.assign(new Error('401'), { authExpired: true });
    },
  });
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  sockets[0].onopen();
  sockets[0].onmessage({ data: JSON.stringify({ new: [ID] }) });
  await flush();
  assert.equal(live.list()[0].reason, 'login');
  assert.ok(sockets[0].closed);
});

await test('site dizendo "sem login" pausa a busca', async () => {
  const { live, sockets } = setup();
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  sockets[0].onopen();
  sockets[0].onmessage({ data: '{"auth":false}' });
  await flush();
  assert.equal(live.list()[0].status, 'paused');
  assert.equal(live.list()[0].reason, 'login');
});

await test('conexão caindo tenta de novo com espera e desiste', async () => {
  const { live, clock, sockets } = setup();
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  sockets[0].onclose({ code: 1006 });
  assert.equal(live.list()[0].status, 'retrying');
  await clock.advance(RETRY_MS[0] - 1);
  assert.equal(sockets.length, 1);
  await clock.advance(1);
  assert.equal(sockets.length, 2);
  for (let i = 1; i <= MAX_RETRIES; i++) {
    sockets[sockets.length - 1].onclose({ code: 1006 });
    await clock.advance(RETRY_MS[RETRY_MS.length - 1]);
  }
  const s = live.list()[0];
  assert.equal(s.status, 'paused');
  assert.equal(s.reason, 'failed');
  assert.equal(sockets.length, MAX_RETRIES + 1);
});

// Ten searches on, with the site answering every new connection the same way from now on.
async function tenDropped(code, answer) {
  const all = setup();
  const { live, clock, sockets } = all;
  live.restore(readSaved({ searches: Array.from({ length: MAX_SEARCHES }, (_, i) => ({ league: 'Standard', searchId: 'Saved' + i })) }));
  await live.startAll();
  for (const s of sockets) s.onopen();
  const open = live.openSocket;
  const at = [];
  live.openSocket = async (url) => {
    const s = await open(url);
    at.push(clock.now());
    setImmediate(() => answer(s, at.length));
    return s;
  };
  for (const s of sockets.slice(0, MAX_SEARCHES)) s.onclose({ code });
  // Real time for the answers between one timer and the next.
  const pass = async (ms) => {
    for (let t = 0; t < ms; t += 500) {
      await clock.advance(500);
      await flush();
      await flush();
    }
  };
  return { ...all, at, pass, start: clock.now() };
}

await test('o site recusando conexões: as buscas dividem as tentativas, em vez de cada uma tentar tudo', async () => {
  const { live, at, stopped, pass } = await tenDropped(1006, (s) => s.onclose({ code: 1006 }));
  await pass(15 * 60 * 1000);
  assert.ok(at.length > 3 && at.length <= MAX_RETRIES + 1, `${at.length} conexões novas`);
  assert.ok(live.list().every((s) => s.status === 'paused' && s.reason === 'failed'));
  assert.equal(stopped.length, MAX_SEARCHES);
});

await test('a internet volta: todas as buscas religam sozinhas em seguida', async () => {
  const { live, at, pass } = await tenDropped(1006, (s, n) => (n < 4 ? s.onclose({ code: 1006 }) : s.onopen()));
  await pass(90 * 1000);
  assert.equal(live.list().filter((s) => s.status === 'live').length, MAX_SEARCHES);
  assert.equal(at.length, MAX_SEARCHES + 3);
});

await test('uma busca que o site sempre recusa não impede as outras de religar', async () => {
  for (const at of [3, 20, 60, 115, 200, 400]) {
    const { live, clock, sockets, stopped, stoppedIds } = setup();
    const open = live.openSocket;
    live.openSocket = async (url) => {
      const s = await open(url);
      setImmediate(() => (url.endsWith('Refused') ? s.onclose({ code: 1006 }) : s.onopen()));
      return s;
    };
    const ids = [];
    for (const searchId of ['Good1', 'Good2', 'Refused']) ids.push(await live.add({ league: 'Standard', searchId }));
    const pass = async (ms) => {
      for (let t = 0; t < ms; t += 500) {
        await flush();
        await clock.advance(500);
        await flush();
      }
    };
    await pass(at * 1000);
    sockets[0].onclose({ code: 1006 });
    await pass(90 * 1000);
    assert.equal(live.get(ids[0]).status, 'live', `caiu aos ${at} s`);
    await pass(20 * 60 * 1000);
    assert.deepEqual([live.list().map((s) => s.status), stopped, stoppedIds], [['live', 'live', 'paused'], ['failed'], [ids[2]]]);
  }
});

await test('uma conexão muda segura a fila só por alguns segundos, e tenta de novo sozinha', async () => {
  const { live, at, start, sockets, pass } = await tenDropped(1006, (s, n) => n > 1 && s.onopen());
  await pass(20 * 1000);
  assert.ok(at[1] - at[0] <= 5_000, `a segunda esperou ${at[1] - at[0]} ms`);
  assert.ok(at[MAX_SEARCHES - 1] - start <= 15_000, `a última esperou ${at[MAX_SEARCHES - 1] - start} ms`);
  await pass(25 * 1000);
  assert.equal(live.list().filter((s) => s.status === 'live').length, MAX_SEARCHES, 'a muda também voltou');
  assert.ok(sockets[MAX_SEARCHES].closed, 'e a conexão muda foi fechada');
});

await test('site mudo para todas: param juntas, sem ficar insistindo', async () => {
  const { live, at, stopped, pass } = await tenDropped(1006, () => {});
  await pass(15 * 60 * 1000);
  assert.deepEqual([live.list().map((s) => s.reason), stopped.length], [Array(MAX_SEARCHES).fill('failed'), MAX_SEARCHES]);
  assert.ok(at.length <= 20, `${at.length} conexões novas`);
});

await test('a fila anda na hora quando o jogador pausa a busca da vez', async () => {
  const { live, at, pass } = await tenDropped(1006, (s, n) => n > 1 && s.onopen());
  await pass(5_500);
  assert.equal(at.length, 1);
  live.stop(live.list().find((s) => s.status === 'connecting').id);
  await pass(1_000);
  assert.ok(at.length > 1);
});

await test('pausada enquanto abre, a conexão muda não volta a tentar', async () => {
  const { live, sockets, pass } = await tenDropped(1006, () => {});
  for (const s of live.list()) live.stop(s.id);
  const tried = sockets.length;
  await pass(60 * 1000);
  assert.equal(sockets.length, tried);
  assert.ok(live.list().every((s) => s.status === 'paused'));
});

await test('anúncio que já saiu do ar não vira linha vazia', async () => {
  const { live, sockets, found } = setup({ fetchNew: async () => [{ id: 'a'.repeat(32), gone: true }, { id: ID, listing: {}, item: {} }] });
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  sockets[0].onopen();
  sockets[0].onmessage({ data: JSON.stringify({ new: ['a'.repeat(32), ID] }) });
  await flush();
  assert.deepEqual(found.map((f) => f.list.map((r) => r.id)), [[ID]]);
});

await test('o site limita a conta (1013): nenhuma conexão nova, e o motivo certo', async () => {
  const { live, sockets, stopped, pass, at } = await tenDropped(1013, () => {});
  await pass(5 * 60 * 1000);
  assert.deepEqual([at.length, live.list().map((s) => s.reason), stopped.length], [0, Array(MAX_SEARCHES).fill('limit'), MAX_SEARCHES]);
  const id = live.list()[0].id;
  const other = live.list()[1].id;
  await live.renew(id);
  await live.renew(other);
  sockets.at(-2).onopen();
  sockets.at(-1).onclose({ code: 1013 });
  assert.deepEqual([live.get(id).status, live.get(other).reason], ['live', 'limit'], 'a busca que segue conectada continua');
});

await test('o site reiniciando (1012): espera 30 segundos antes de religar', async () => {
  const { live, at, start, pass } = await tenDropped(1012, (s) => s.onopen());
  await pass(60 * 1000);
  assert.ok(at[0] - start >= 30_000, `${at[0] - start} ms`);
  assert.equal(live.list().filter((s) => s.status === 'live').length, MAX_SEARCHES);
});

await test('busca que o site parou avisa uma vez; a que o jogador parou, não', async () => {
  const { live, clock, sockets, stopped, stoppedIds } = setup();
  const ids = [];
  for (let i = 0; i < 6; i++) ids.push(await live.add({ league: 'Standard', searchId: 'Search' + i }));
  for (const s of sockets) s.onopen();
  sockets[0].onmessage({ data: '{"auth":false}' });
  assert.deepEqual([stopped, stoppedIds], [['login'], [ids[0]]]);
  live.fetchNew = async () => {
    throw Object.assign(new Error('x'), { status: 500 });
  };
  for (let i = 0; i < MAX_FETCH_FAILS; i++) {
    sockets[1].onmessage({ data: JSON.stringify({ new: [String(i).repeat(32)] }) });
    await flush();
    await clock.advance(10_000);
  }
  assert.deepEqual([stopped.splice(0), stoppedIds], [['login', 'failed'], [ids[0], ids[1]]]);
  live.stop(ids[2]);
  live.remove(ids[3]);
  await clock.advance(RUN_MS / 2);
  await live.renew(ids[4]);
  await clock.advance(RUN_MS / 2);
  assert.equal(live.get(ids[5]).reason, 'time');
  live.pauseAll('login');
  live.canSign = async () => false;
  await live.renew(ids[4]);
  assert.deepEqual([live.get(ids[4]).reason, stopped], ['login', []]);
});

await test('jogo fechado pausa todas', async () => {
  const { live, sockets } = setup();
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  await live.add({ league: 'Standard', searchId: 'Gh56Ij78Kl' });
  live.pauseAll('game');
  assert.ok(live.list().every((s) => s.status === 'paused' && s.reason === 'game'));
  assert.ok(sockets.every((s) => s.closed));
});

await test('remover fecha a conexão', async () => {
  const { live, sockets } = setup();
  const id = await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  live.remove(id);
  assert.equal(live.list().length, 0);
  assert.ok(sockets[0].closed);
});

await test('erros seguidos do site pausam a busca; bloqueio pausa na hora', async () => {
  let n = 0;
  const { live, sockets, clock, stopped } = setup({ fetchNew: async () => { n++; throw Object.assign(new Error('x'), { status: 500 }); } });
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  sockets[0].onopen();
  for (let i = 0; i < MAX_FETCH_FAILS; i++) {
    if (i === 1) sockets[0].onmessage({ data: JSON.stringify({ new: ['9'.repeat(32)] }) });
    sockets[0].onmessage({ data: JSON.stringify({ new: [String(i).repeat(32)] }) });
    await flush();
    await clock.advance(6000);
  }
  assert.equal(n, MAX_FETCH_FAILS + 1, 'dois erros no mesmo segundo contam uma vez');
  assert.equal(live.list()[0].reason, 'failed');
  assert.deepEqual(stopped, ['failed'], 'e o jogador é avisado');
  const b = setup({ fetchNew: async () => { throw Object.assign(new Error('x'), { status: 403 }); } });
  await b.live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  b.sockets[0].onopen();
  b.sockets[0].onmessage({ data: JSON.stringify({ new: [ID] }) });
  await flush();
  assert.equal(b.live.list()[0].reason, 'failed');
  assert.deepEqual(b.stopped, ['failed']);
});

await test('limite do site (429): espera o tempo pedido e volta sozinha; três recusas seguidas pausam', async () => {
  let refuse = true;
  const { live, sockets, clock, found, stopped } = setup({ fetchNew: async (_s, { ids }) => { if (refuse) throw Object.assign(new Error('x'), { status: 429, retry: 600 }); return ids.map((id) => ({ id })); } });
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  await live.add({ league: 'Standard', searchId: 'Zz12Cd34Ef' });
  for (const s of sockets) s.onopen();
  const push = async (c) => { sockets[0].onmessage({ data: JSON.stringify({ new: [c.repeat(32)] }) }); await flush(); };
  const view = () => live.list().map((s) => [s.status, s.heldUntil && s.heldUntil - clock.now()]);
  await push('1');
  assert.deepEqual(view(), [['live', 600_000], ['live', 600_000]], 'as duas dizem quando volta: o limite é o mesmo');
  await clock.advance(600_000);
  refuse = false;
  await push('2');
  assert.deepEqual([view()[0], found.length, stopped], [['live', 0], 1, []], 'voltou sozinha, sem aviso de pausa');
  refuse = true;
  for (const c of ['3', '4', '5']) { await push(c); await clock.advance(600_000); }
  assert.deepEqual([live.list()[0].reason, stopped, live.list()[1].status], ['limit', ['limit'], 'live']);
});

await test('sem vaga no limite: a busca continua ligada e diz até quando', async () => {
  let fail = Object.assign(new Error('x'), { retry: 3 });
  const { live, sockets, clock } = setup({ fetchNew: async (_s, what) => { if (fail) throw fail; return what.ids.map((id) => ({ id })); } });
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  sockets[0].onopen();
  const push = async (c) => { sockets[0].onmessage({ data: JSON.stringify({ new: [c.repeat(32)] }) }); await flush(); return live.list()[0]; };
  assert.equal((await push('1')).heldUntil - clock.now(), 3000, 'o anúncio se perdeu: até a espera curta aparece');
  fail = Object.assign(new Error('x'), { retry: 600 });
  assert.deepEqual((({ status, heldUntil }) => [status, heldUntil - clock.now()])(await push('2')), ['live', 600_000]);
  await clock.advance(600_000);
  assert.equal(live.list()[0].heldUntil, 0, 'some quando a espera acaba');
  await push('3');
  fail = null;
  assert.equal((await push('4')).heldUntil, 0, 'some quando volta a baixar');
});

await test('a espera de uma busca não some quando outra, pedida antes, responde', async () => {
  const answers = [];
  const { live, sockets, clock } = setup({ fetchNew: () => new Promise((ok, no) => answers.push({ ok, no })) });
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  await live.add({ league: 'Standard', searchId: 'Zz12Cd34Ef' });
  for (const s of sockets) s.onopen();
  sockets[0].onmessage({ data: JSON.stringify({ new: ['1'.repeat(32)] }) });
  sockets[1].onmessage({ data: JSON.stringify({ new: ['2'.repeat(32)] }) });
  answers[0].no(Object.assign(new Error('x'), { retry: 7 }));
  await flush();
  answers[1].ok([{ id: '2'.repeat(32) }]);
  await flush();
  assert.deepEqual(live.list().map((s) => s.heldUntil - clock.now()), [7000, 7000]);
});

await test('link já salvo acompanhado com outro nome fica com o nome novo', async () => {
  const { live } = setup();
  const id = await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef', name: 'Anel' });
  live.stop(id);
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef', name: 'Anel caro' });
  live.stop(id);
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  assert.equal(live.list()[0].name, 'Anel caro');
});

await test('o mesmo anúncio com outro preço aparece de novo', async () => {
  let amount = 5;
  const { live, sockets, found } = setup({ fetchNew: async () => [{ id: ID, listing: { price: { amount, currency: 'divine' } } }] });
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  sockets[0].onopen();
  const push = async () => { sockets[0].onmessage({ data: JSON.stringify({ result: 'x'.repeat(40), count: 1 }) }); await flush(); };
  await push();
  await push();
  assert.equal(found.length, 1);
  amount = 3;
  await push();
  assert.equal(found.length, 2);
});

await test('desligar cancela o que esperava vaga e não conta como erro', async () => {
  const signals = [];
  const { live, sockets, stopped } = setup({ fetchNew: (_s, { signal }) => new Promise((_ok, no) => { signals.push(signal); signal.addEventListener('abort', () => no(Object.assign(new Error('x'), { code: 'cancelled' }))); }) });
  const id = await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  sockets[0].onopen();
  sockets[0].onmessage({ data: JSON.stringify({ new: [ID] }) });
  await flush();
  live.stop(id);
  assert.equal(signals[0].aborted, true);
  await live.renew(id);
  await flush();
  assert.deepEqual([live.get(id).fails, stopped], [0, []], 'desligada pelo jogador: sem aviso');
});

await test('o site pede para esperar: a conexão tenta de novo sem gastar as tentativas', async () => {
  let held = true;
  let tries = 0;
  const { live, sockets, clock, stopped } = setup({ openFails: () => { tries++; if (held) throw Object.assign(new Error('x'), { code: 'limited', waitMs: 20 * 60_000 }); } });
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  assert.equal(live.list()[0].heldUntil - clock.now(), 20 * 60_000, 'ligada durante a espera, já diz quando volta');
  await clock.advance(20 * 60_000);
  assert.deepEqual([live.list()[0].status, stopped], ['retrying', []]);
  assert.ok(tries <= 45, `espera longa não enche o registro: ${tries} tentativas em 20 min`);
  held = false;
  await clock.advance(35_000);
  assert.equal(sockets.length, 1);
});

await test('o mesmo anúncio não é buscado duas vezes ao mesmo tempo', async () => {
  let release;
  const fetches = [];
  const { live, sockets } = setup({ fetchNew: (_s, what) => { fetches.push(what); return new Promise((r) => (release = r)); } });
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  sockets[0].onopen();
  sockets[0].onmessage({ data: JSON.stringify({ new: [ID] }) });
  sockets[0].onmessage({ data: JSON.stringify({ new: [ID] }) });
  await flush();
  assert.equal(fetches.length, 1);
  release([{ id: ID }]);
  await flush();
});

await test('pausar e renovar enquanto reconecta não deixa conexão sobrando', async () => {
  let gate;
  let slow = false;
  const { live, sockets, clock } = setup({ canSign: () => (slow ? new Promise((r) => (gate = r)) : Promise.resolve(true)) });
  const id = await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  sockets[0].onopen();
  slow = true;
  sockets[0].onclose({ code: 1006 });
  await clock.advance(RETRY_MS[0]);
  const oldGate = gate;
  live.pauseAll('game');
  slow = false;
  await live.renew(id);
  oldGate(true);
  await flush();
  assert.equal(sockets.length, 2);
  assert.equal(live.list()[0].status, 'connecting');
});

await test('se a conferência do login falhar, a busca pausa em vez de ficar presa', async () => {
  let broken = false;
  const { live, sockets, clock } = setup({ canSign: async () => {
    if (broken) throw new Error('cookie store');
    return true;
  } });
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  sockets[0].onopen();
  broken = true;
  sockets[0].onclose({ code: 1006 });
  await clock.advance(RETRY_MS[0] * 2);
  const [s] = live.list();
  assert.equal(s.status, 'paused');
  assert.equal(s.reason, 'failed');
});

await test('toda busca adicionada fica guardada; apagar tira do arquivo', async () => {
  const saved = [];
  const { live, clock } = setup({ saved });
  await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef', name: ' Botas ', maxPrice: { amount: 5, currency: 'divine' } });
  const last = saved.at(-1);
  assert.equal(last.length, 1);
  assert.deepEqual(last[0], { league: 'Standard', searchId: 'Ab12Cd34Ef', name: 'Botas', maxPrice: { amount: 5, currency: 'divine' }, savedAt: clock.now(), lastUsedAt: clock.now() });
  await clock.advance(RUN_MS);
  assert.equal(live.list()[0].status, 'paused');
  assert.equal(saved.at(-1).length, 1, 'busca vencida continua guardada');
  live.pauseAll('game');
  assert.equal(saved.at(-1).length, 1);
  live.remove(live.list()[0].id);
  assert.deepEqual(saved.at(-1), []);
});

await test('busca guardada volta desligada e não conecta sozinha', async () => {
  const { live, sockets, clock } = setup();
  live.restore(readSaved({ searches: [{ league: 'Standard', searchId: 'Ab12Cd34Ef', name: 'A', savedAt: 5, lastUsedAt: 6 }] }));
  await clock.advance(3 * RUN_MS);
  const [s] = live.list();
  assert.equal(s.status, 'paused');
  assert.equal(s.reason, 'saved');
  assert.equal(s.expiresAt, 0);
  assert.equal(sockets.length, 0);
});

await test('ligar uma busca guardada conecta e marca o uso', async () => {
  const saved = [];
  const { live, sockets, clock } = setup({ saved });
  live.restore(readSaved({ searches: [{ league: 'Standard', searchId: 'Ab12Cd34Ef', savedAt: 5, lastUsedAt: 6 }] }));
  await clock.advance(1000);
  await live.renew(live.list()[0].id);
  assert.equal(sockets.length, 1);
  sockets[0].onopen();
  assert.equal(live.list()[0].status, 'live');
  assert.equal(saved.at(-1)[0].lastUsedAt, clock.now());
  assert.equal(saved.at(-1)[0].savedAt, 5);
});

await test('adicionar de novo uma busca guardada liga a mesma', async () => {
  const { live, sockets } = setup();
  live.restore(readSaved({ searches: [{ league: 'Standard', searchId: 'Ab12Cd34Ef' }] }));
  const id = await live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' });
  assert.equal(live.list().length, 1);
  assert.equal(live.list()[0].id, id);
  assert.equal(sockets.length, 1);
  await assert.rejects(live.add({ league: 'Standard', searchId: 'Ab12Cd34Ef' }), { code: 'duplicate' });
});

await test('desligar uma busca fecha a conexão e deixa ela na lista', async () => {
  const saved = [];
  const { live, sockets } = setup({ saved });
  const id = await live.add({ league: 'Standard', searchId: ID });
  sockets[0].onopen();
  live.stop(id);
  assert.ok(sockets[0].closed);
  assert.equal(live.list()[0].status, 'paused');
  assert.equal(live.list()[0].reason, 'saved');
  assert.equal(live.running(), 0);
  assert.equal(saved.at(-1).length, 1);
  live.stop(id);
  assert.throws(() => live.stop('s99'), { code: 'missing' });
  await live.renew(id);
  assert.equal(live.running(), 1);
});

await test('conexão antiga que falha não derruba a busca religada', async () => {
  const { live } = setup();
  const id = await live.add({ league: 'Standard', searchId: ID });
  const open = live.openSocket;
  let fail;
  live.openSocket = () => new Promise((_, reject) => (fail = reject));
  live.stop(id);
  const pending = live.renew(id);
  await new Promise((r) => setImmediate(r));
  live.stop(id);
  live.openSocket = open;
  await live.renew(id);
  fail(new Error('caiu'));
  await pending;
  assert.notEqual(live.list()[0].status, 'retrying');
});

await test(`no máximo ${MAX_SEARCHES} ligadas; ligar todas para no limite`, async () => {
  const { live, sockets } = setup();
  live.restore(readSaved({ searches: Array.from({ length: 14 }, (_, i) => ({ league: 'Standard', searchId: 'Saved' + i })) }));
  await live.renew(live.list()[0].id);
  const n = await live.startAll();
  assert.equal(n, MAX_SEARCHES - 1);
  assert.equal(live.running(), MAX_SEARCHES);
  assert.equal(sockets.length, MAX_SEARCHES);
  const off = live.list().filter((s) => s.status === 'paused');
  assert.equal(off.length, 4);
  await assert.rejects(live.renew(off[0].id), { code: 'full' });
  await assert.rejects(live.add({ league: 'Standard', searchId: 'Nova1234' }), { code: 'full' });
  assert.equal(await live.startAll(), 0);
  live.remove(live.list()[0].id);
  await live.renew(off[0].id);
  assert.equal(live.running(), MAX_SEARCHES);
});

await test('ligar todas começa pelas usadas por último e pula a liga que acabou', async () => {
  const { live } = setup();
  const entry = (league, i, lastUsedAt) => ({ league, searchId: league.slice(0, 5) + i, savedAt: 1000 + i, lastUsedAt });
  const old = Array.from({ length: 12 }, (_, i) => entry('Antiga', i, 9000 + i));
  const now = Array.from({ length: 12 }, (_, i) => entry('Atual', i, i === 0 ? 8000 : 2000));
  live.restore(readSaved({ searches: [...old, ...now] }));
  assert.equal(await live.startAll((s) => s.league === 'Antiga'), MAX_SEARCHES);
  const on = live.list().filter((s) => s.status !== 'paused').map((s) => s.searchId);
  assert.deepEqual(on, ['Atual0', ...Array.from({ length: 9 }, (_, i) => 'Atual' + (i + 3))], 'a última usada e, no empate, as mais novas');
  assert.equal(await live.startAll((s) => s.league === 'Antiga'), 0);
});

await test(`no máximo ${MAX_SAVED} guardadas`, async () => {
  const { live } = setup();
  live.restore(readSaved({ searches: Array.from({ length: MAX_SAVED + 5 }, (_, i) => ({ league: 'Standard', searchId: 'Saved' + i })) }));
  assert.equal(live.list().length, MAX_SAVED);
  await assert.rejects(live.add({ league: 'Standard', searchId: 'Nova1234' }), { code: 'saved-full' });
});

await test('arquivo ruim: só entram buscas válidas', () => {
  assert.deepEqual(readSaved(null), []);
  assert.deepEqual(readSaved('lixo'), []);
  assert.deepEqual(readSaved({ searches: 'x' }), []);
  const out = readSaved(
    {
      searches: [
        null,
        { league: 'Standard', searchId: '../etc' },
        { league: 'Liga<script>', searchId: 'Ab12Cd34Ef' },
        { league: 'Standard', searchId: 123 },
        { league: 'Standard', searchId: 'Ab12Cd34Ef', name: 'x'.repeat(200), maxPrice: { amount: -1, currency: 'divine' }, savedAt: 'ontem', lastUsedAt: -5 },
        { league: 'Standard', searchId: 'Ab12Cd34Ef' },
        { league: 'Fate of the Vaal', searchId: 'Zz99Yy88', maxPrice: { amount: 3, currency: 'mirror' } },
        { league: 'Fate of the Vaal', searchId: 'Qq11', maxPrice: { amount: '7', currency: 'exalted' }, savedAt: 10, lastUsedAt: 20 },
      ],
    },
    777,
  );
  assert.equal(out.length, 3);
  assert.equal(out[0].name.length, 60);
  assert.equal(out[0].maxPrice, null);
  assert.equal(out[0].savedAt, 777);
  assert.equal(out[0].lastUsedAt, 777);
  assert.equal(out[1].maxPrice, null);
  assert.deepEqual(out[2], { league: 'Fate of the Vaal', searchId: 'Qq11', name: '', maxPrice: { amount: 7, currency: 'exalted' }, savedAt: 10, lastUsedAt: 20 });
});

await test('depois de fechar o app nada grava lista vazia nem liga busca', async () => {
  const saved = [];
  const { live, sockets } = setup({ saved });
  await live.add({ league: 'Standard', searchId: ID });
  live.restore(readSaved({ searches: [{ league: 'Standard', searchId: 'Saved1234' }] }));
  const writes = saved.length;
  live.stopAll();
  assert.ok(sockets.every((s) => s.closed));
  await assert.rejects(live.add({ league: 'Standard', searchId: 'Nova1234' }), { code: 'closed' });
  await assert.rejects(live.renew('s1'), { code: 'closed' });
  assert.equal(await live.startAll(), 0);
  live.remove('s1');
  live.save();
  assert.equal(saved.length, writes);
  assert.equal(sockets.length, 1);
});

await test('card sobre o jogo: a janela fica pronta antes do primeiro anúncio, só com busca ligada', async () => {
  const { requireMain } = await import('./fixtures/test-harness.mjs');
  const run = (searches, card = true) => {
    const made = [];
    class BrowserWindow {
      constructor() {
        made.push(this);
        this.webContents = { on: () => undefined };
      }
      setAlwaysOnTop() {}
      loadURL() {}
      on() {}
    }
    const shared = { config: { live: { card } }, liveWin: null };
    const w = requireMain('windowing/live-window.cjs', { real: ['windowing/overlay-card.cjs'], electron: { BrowserWindow, ipcMain: { on: () => undefined } }, stubs: { 'app/shared.cjs': shared, 'app/win32.cjs': { foregroundInfo: () => ({ poeFocused: true }) }, 'windowing/overlay-resize.cjs': { createCardResize: () => ({}) }, 'windowing/overlay-drag.cjs': { createWindowDrag: () => ({}), unpin: () => undefined } } });
    w.registerLiveWindowIpc({ onClose: () => undefined, payload: () => ({ searches, rows: [], warnings: [] }), running: () => searches.some((s) => s.status !== 'paused') });
    w.setLiveGameFocus(false);
    const away = made.length;
    w.setLiveGameFocus(true);
    w.setLiveGameFocus(true);
    shared.liveWin = null;
    w.setLiveGameFocus(true);
    return [away, made.length, w.isLiveOpen()];
  };
  assert.deepEqual(run([{ status: 'paused' }, { status: 'connected' }]), [0, 1, false], 'uma janela só, escondida, e se a página cair não abre outra na mesma hora');
  assert.deepEqual(run([{ status: 'paused' }]), [0, 0, false], 'buscas desligadas');
  assert.deepEqual(run([{ status: 'connected' }], false), [0, 0, false], 'card desligado nas configurações');
});

console.log(errors ? `\n${errors} de ${checked} teste(s) falharam.` : `busca ao vivo: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
