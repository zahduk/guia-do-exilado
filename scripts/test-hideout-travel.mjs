// Usage: npm run test:travel
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { TradeClient } = require('../main/src/trade/trade.cjs');
const { setLang } = require('../main/src/app/lang.cjs');

function fakeClient(loggedIn = true) {
  const c = Object.create(TradeClient.prototype);
  c.log = () => {};
  c.spentTokens = new Set();
  c.inDemand = new Map();
  c.cache = new Map();
  c.hasLogin = async () => loggedIn;
  c.calls = [];
  c.http = async (url, init) => {
    c.calls.push({ url, init });
    return { success: true };
  };
  return c;
}

// The site's bare "Unauthorized" becomes the app's own text, on a dead login and signed out alike.
{
  const auth = require('../main/src/trade/trade-auth.cjs');
  const check = require('../main/src/trade/trade-check-window.cjs');
  const asked = [];
  const site = (who) => ({ getUserAgent: () => 'ua', fetch: async () => (asked.push(who), new Response(JSON.stringify({ error: { code: 8, message: 'Unauthorized' } }), { status: 401 })) });
  let dropped = 0;
  Object.assign(auth, { authSession: () => site('conta'), markExpired: () => dropped++ });
  Object.assign(check, { siteSession: () => site('sem conta'), siteUserAgent: () => 'ua' });
  const c = Object.create(TradeClient.prototype);
  Object.assign(c, { log: () => {}, hostBlockedUntil: new Map(), hasLogin: async () => dropped === 0 });
  const own = (err) => err.status === 401 && /pediu login|asked you to sign in/.test(err.message);
  await assert.rejects(() => c.http('https://pathofexile2.com/api/trade/whisper', { method: 'POST' }), (err) => own(err) && err.authExpired, 'login vencido');
  assert.equal(dropped, 1, 'o login recusado deixa de ser usado');
  await assert.rejects(() => c.httpOrAnonymous('https://pathofexile2.com/api/trade/exchange/poe2/Standard', { method: 'POST' }), (err) => own(err) && !err.authExpired, 'moedas sem login');
  assert.deepEqual(asked, ['conta', 'sem conta']);
}

const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.abc_DEF-123.sig';

{
  const c = fakeClient();
  const r = await c.travelToHideout(TOKEN);
  assert.deepEqual(r, { success: true });
  assert.equal(c.calls.length, 1, 'um pedido por clique');
  const { url, init } = c.calls[0];
  assert.equal(url, 'https://pathofexile2.com/api/trade/whisper');
  assert.equal(init.method, 'POST');
  assert.deepEqual(init.body, { token: TOKEN });
  assert.equal(init.requireLogin, true, 'só com login');
  assert.equal(init.maxWaitMs, 0, 'não espera na fila (o código vence rápido)');
  assert.equal(init.gate, 'travel');
}

{
  const c = fakeClient();
  c.http = async () => ({ success: false });
  assert.deepEqual(await c.travelToHideout(TOKEN), { success: false }, 'o site respondeu sem confirmar');
  c.http = async (url, init) => (c.calls.push(init.body), { success: c.calls.length > 1, continue: 7 });
  await assert.rejects(() => c.travelToHideout(TOKEN), (err) => err.code === 'demand');
  await c.travelToHideout(TOKEN);
  assert.deepEqual(c.calls, [{ token: TOKEN }, { token: TOKEN, continue: 7 }], 'item disputado sem prazo no convite: o segundo clique também confirma');
}

for (const bad of ['', 'curto', 'tem espaço no meio do token', '<script>alert(1)</script>xxxxxxxx', null, 42]) {
  const c = fakeClient();
  await assert.rejects(() => c.travelToHideout(bad), undefined, `recusa ${String(bad)}`);
  assert.equal(c.calls.length, 0, 'código inválido não vai ao site');
}

{
  const c = fakeClient(false);
  await assert.rejects(() => c.travelToHideout(TOKEN), (err) => err.code === 'login', 'sem login pede para entrar');
  assert.equal(c.calls.length, 0, 'sem login nada vai ao site');
}

{
  // Seller in another league: the site answers 400 and the token stays good (debug.log of 10/12/2026).
  const c = fakeClient();
  c.http = async () => {
    throw Object.assign(new Error('Invalid query; You must be online in the same league as the seller in order to secure and purchase the item'), { status: 400 });
  };
  await assert.rejects(() => c.travelToHideout(TOKEN), (err) => err.code === 'league' && err.status === 400 && !/Invalid query/.test(err.message), 'outra liga: aviso próprio');
  c.http = async () => {
    throw Object.assign(new Error('Invalid query'), { status: 400 });
  };
  await assert.rejects(() => c.travelToHideout(TOKEN), (err) => err.code !== 'league' && !/Invalid query/.test(err.message), 'outro 400: frase do app, não o texto do site');
}

{
  // A token the site refused leaves the saved listings, so "search again" asks for a new one; a wait keeps them.
  const c = fakeClient();
  const listings = (token) => ({ at: Date.now(), value: [{ listing: { hideout_token: token } }] });
  const fill = () => (c.cache = new Map([['search:a', { at: Date.now(), value: { result: ['aa'] } }], ['fetch:aa', listings(TOKEN)], ['fetch:bb', listings('other')], ['data', { at: Date.now(), value: {} }]]));
  const failWith = (status) => async () => {
    throw Object.assign(new Error('Resource not found'), { status });
  };
  for (const [status, left] of [[404, ['search:a', 'fetch:bb', 'data']], [429, ['search:a', 'fetch:aa', 'fetch:bb', 'data']], [503, ['search:a', 'fetch:aa', 'fetch:bb', 'data']]]) {
    fill();
    c.http = failWith(status);
    await assert.rejects(() => c.travelToHideout(TOKEN));
    assert.deepEqual([...c.cache.keys()], left, `erro ${status}`);
  }
  fill();
  c.http = async () => ({ success: true });
  await c.travelToHideout(TOKEN);
  assert.deepEqual([...c.cache.keys()], ['search:a', 'fetch:bb', 'data'], 'viagem feita: o convite usado sai da busca guardada');
  fill();
  c.forgetSearches();
  assert.deepEqual([...c.cache.keys()], ['data'], 'entrar ou sair da conta apaga só as buscas guardadas');
}

// ---------- Second click: a used or expired token is replaced by reading that listing again ----------
const jwt = (n, seconds) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ n, exp: Math.floor(Date.now() / 1000) + seconds })).toString('base64url')}.sig`;
const REF = { id: 'aa11', queryId: 'q1' };
// site(): the answer to each listing request; travel(): to each travel request.
function siteClient(site, travel = () => ({ success: true })) {
  const c = fakeClient();
  c.gates = { travel: { peekMs: () => c.wait ?? 0 } };
  c.http = async (url, init) => {
    c.calls.push(init.method === 'POST' ? init.body.token : url);
    return init.method === 'POST' ? travel(init.body.token) : { result: [site()] };
  };
  return c;
}
const listing = (token) => ({ id: REF.id, listing: { hideout_token: token } });

{
  const [first, second, third] = [jwt(1, 300), jwt(2, 300), jwt(3, 300)];
  const fresh = [second, third];
  const c = siteClient(() => listing(fresh.shift()));
  await c.travelToHideout(first, REF);
  assert.deepEqual(c.calls, [first], 'convite novo: só o pedido de viagem');
  await c.travelToHideout(first, REF);
  await c.travelToHideout(first, REF);
  const read = 'https://pathofexile2.com/api/trade/fetch/aa11?query=q1&realm=poe2';
  assert.deepEqual(c.calls, [first, read, second, read, third], 'clicar de novo: lê só aquele anúncio e pede uma viagem por clique');
}

{
  const fresh = jwt(2, 300);
  const c = siteClient(() => listing(fresh));
  await c.travelToHideout(jwt(1, -5), REF);
  assert.deepEqual([c.calls.length, c.calls[1]], [2, fresh], 'convite vencido é trocado antes do pedido');
}

{
  // In demand: the site travels on the second click, with the same token and the value of its first answer.
  const [old, fresh, other] = [jwt(1, -5), jwt(2, 300), jwt(3, 300)];
  const answers = [{ success: false, continue: 'xyz' }, { success: true }, { success: true }];
  const c = siteClient();
  const sent = [];
  c.http = async (url, init) => (init.method === 'POST' ? (sent.push(init.body), answers.shift()) : { result: [listing(sent.length > 1 ? other : fresh)] });
  await assert.rejects(() => c.travelToHideout(old, REF), (err) => err.code === 'demand' && /mesmo assim|anyway/.test(err.message), 'item disputado: avisa e espera o segundo clique');
  assert.deepEqual(await c.travelToHideout(old, REF), { success: true });
  await c.travelToHideout(old, REF);
  assert.deepEqual(sent, [{ token: fresh }, { token: fresh, continue: 'xyz' }, { token: other }], 'o segundo clique confirma, e a viagem seguinte começa do zero');
}

{
  // The PC's clock is ahead: every invite looks expired, and the second click still has to confirm.
  const answers = [{ success: false, continue: 'xyz' }, { success: true }];
  const sent = [];
  const c = siteClient();
  c.http = async (url, init) => (init.method === 'POST' ? (sent.push(init.body), answers.shift()) : { result: [listing(jwt(2, -400))] });
  await assert.rejects(() => c.travelToHideout(jwt(1, -400), REF), (err) => err.code === 'demand');
  assert.deepEqual(await c.travelToHideout(jwt(1, -400), REF), { success: true }, 'relógio adiantado: o segundo clique confirma');
  assert.equal(sent[1].continue, 'xyz');
}

{
  const token = jwt(1, 300);
  const fail = { on: true };
  const c = siteClient(() => listing(jwt(2, 300)), () => {
    if (fail.on) throw Object.assign(new Error('Resource not found'), { status: 404 });
    return { success: true };
  });
  await assert.rejects(() => c.travelToHideout(token, REF), (err) => err.status === 404);
  assert.equal(c.calls.length, 1, 'recusado: nenhuma nova tentativa sozinha');
  for (const [lang, text] of [['pt-BR', /pode ter saído do ar\. Pesquise de novo/], ['en', /may be gone\. Search again/]]) {
    setLang(lang);
    await assert.rejects(() => c.travelToHideout(jwt(lang, 300), REF), (err) => text.test(err.message), `recusado: diz o que houve e o que fazer (${lang})`);
  }
  setLang('pt-BR');
  c.calls.length = 1;
  fail.on = false;
  assert.deepEqual(await c.travelToHideout(token, REF), { success: true }, 'e o próximo clique vai com um convite novo');
  assert.equal(c.calls.length, 3);
}

{
  const token = jwt(1, -5);
  for (const [answer, why] of [[null, 'anúncio que sumiu'], [{ ...listing(jwt(2, 300)), gone: true }, 'anúncio vendido']]) {
    const c = siteClient(() => answer);
    await assert.rejects(() => c.travelToHideout(token, REF), (err) => err.code === 'sold', why);
    assert.equal(c.calls.length, 1, `${why}: nenhum pedido de viagem`);
  }
  const c = siteClient(() => listing(undefined));
  await assert.rejects(() => c.travelToHideout(token, REF), (err) => !err.code, 'sem compra imediata: avisa, mas não diz que vendeu');
  assert.equal(c.calls.length, 1);
}

{
  // The listing read again has another price: the player sees it before going.
  const [old, fresh] = [jwt(1, -5), jwt(2, 300)];
  const priced = (price) => ({ id: REF.id, listing: { hideout_token: fresh, price } });
  const seen = { amount: 1, currency: 'divine' };
  for (const now of [{ amount: 40, currency: 'divine' }, { amount: 1, currency: 'mirror' }]) {
    const c = siteClient(() => priced(now));
    c.cache = new Map([['search:a', { at: Date.now(), value: { result: ['aa11'] } }], ['fetch:aa11', { at: Date.now(), value: [{ listing: { hideout_token: old } }] }]]);
    assert.deepEqual(await c.travelToHideout(old, { ...REF, price: seen }), { success: false, changed: priced(now) }, `preço novo (${now.amount} ${now.currency}): não viaja e devolve o anúncio lido`);
    assert.deepEqual([c.calls.length, [...c.cache.keys()]], [1, ['search:a']], 'preço novo: nenhum pedido de viagem, e buscar de novo não repete o preço velho');
    assert.deepEqual(await c.travelToHideout(fresh, { ...REF, price: now }), { success: true });
    assert.deepEqual(c.calls.slice(1), [fresh], 'clicar de novo, já com o preço novo na tela: vai sem ler o anúncio outra vez');
  }
  for (const [now, on] of [[{ amount: 1, currency: 'divine' }, seen], [{ amount: '1.0', currency: 'divine' }, seen], [undefined, seen], [{ amount: 40, currency: 'divine' }, { amount: null, currency: null }], [{ amount: 40, currency: 'divine' }, undefined]]) {
    const c = siteClient(() => priced(now));
    assert.deepEqual(await c.travelToHideout(old, { ...REF, price: on }), { success: true }, 'mesmo preço, ou preço que não dá para comparar: viaja');
    assert.equal(c.calls.length, 2);
  }
}

{
  const c = siteClient(() => listing(jwt(2, 300)));
  c.wait = 3000;
  await assert.rejects(() => c.travelToHideout(jwt(1, -5), REF), (err) => err.retry === 3, 'clique cedo demais pede para esperar');
  assert.equal(c.calls.length, 0, 'e não gasta uma leitura do anúncio');
}

{
  // The second click of an item in demand skips the app's own 5 s between trips, and only that one.
  const { RateGate } = require('../main/src/trade/rate-gate.cjs');
  const auth = require('../main/src/trade/trade-auth.cjs');
  const travelClient = (answers, headers = {}) => {
    const c = fakeClient();
    delete c.http;
    c.hostBlockedUntil = new Map();
    c.gates = { travel: new RateGate([{ max: 1, period: 5 }, { max: 6, period: 60 }]) };
    const sent = [];
    Object.assign(auth, { authSession: () => ({ getUserAgent: () => 'ua', fetch: async (_url, init) => (sent.push(JSON.parse(init.body)), new Response(JSON.stringify(answers.shift()), { headers })) }) });
    return { c, sent };
  };
  const demand = { success: false, continue: 'xyz' };
  const [hot, next] = [jwt(10, 300), jwt(11, 300)];
  const code = (want) => (err) => err.code === want;
  const wait = (err) => err.retry > 0 && err.retry <= 60;

  const a = travelClient([demand, { success: true }]);
  await assert.rejects(() => a.c.travelToHideout(hot), code('demand'));
  await assert.rejects(() => a.c.travelToHideout(next), wait, 'outro anúncio ainda espera os 5 segundos');
  assert.deepEqual(await a.c.travelToHideout(hot), { success: true }, 'o segundo clique vai na hora');
  assert.deepEqual(a.sent, [{ token: hot }, { token: hot, continue: 'xyz' }], 'um pedido por clique');
  await assert.rejects(() => a.c.travelToHideout(next), wait, 'e a viagem seguinte volta a esperar');

  const b = travelClient([demand, demand, { success: true }]);
  await assert.rejects(() => b.c.travelToHideout(hot), code('demand'));
  await assert.rejects(() => b.c.travelToHideout(hot), code('demand'));
  await assert.rejects(() => b.c.travelToHideout(hot), wait, 'o site pediu de novo: clicar sem parar não fura a espera');
  assert.equal(b.sent.length, 2);

  const site = { 'x-rate-limit-rules': 'Account', 'x-rate-limit-account': '1:10:60', 'x-rate-limit-account-state': '1:10:0' };
  const d = travelClient([demand, { success: true }], site);
  await assert.rejects(() => d.c.travelToHideout(hot), code('demand'));
  await assert.rejects(() => d.c.travelToHideout(hot), wait, 'limite do próprio site vale também para o segundo clique');
  assert.equal(d.sent.length, 1);

  const e = travelClient([demand, { success: true }]);
  await assert.rejects(() => e.c.travelToHideout(hot), code('demand'));
  for (let i = 0; i < 5; i++) e.c.gates.travel.record();
  await assert.rejects(() => e.c.travelToHideout(hot), wait, 'seis viagens num minuto: o segundo clique espera');
}

console.log('viagem ao hideout: tudo certo');
