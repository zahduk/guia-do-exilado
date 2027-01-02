// Usage: npm run test:price-results
// What the price check shows once the site answers: listings, values in Divine and Exalted, the exchange of a currency,
// the league, and the whisper and hideout buttons. Real services, with the site and poe.ninja answered here.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT, collector, installTsHarness, provide, signal } from './fixtures/test-harness.mjs';

const { ok, same, throwsNot, done } = collector('resultado da checagem de preço');
globalThis.document = { documentElement: {} };
globalThis.fetch = async (url) => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer', 'public', ...String(url).split('/')), 'utf8')) });

const orbs = [['divine', 'Divine Orb'], ['exalted', 'Exalted Orb'], ['chaos', 'Chaos Orb'], ['alch', 'Orb of Alchemy'], ['mirror', 'Mirror of Kalandra']];
const SITE = {
  stats: [{ id: 'explicit', entries: [{ id: 'explicit.stat_3299347043', type: 'explicit', text: '# to maximum Life' }] }],
  items: [{ id: 'accessory', entries: [{ type: 'Ruby Ring' }] }],
  static: [{ id: 'Currency', entries: orbs.map(([id, text]) => ({ id, text })) }, { id: 'Ritual', entries: [{ id: 'omen-of-light', text: 'Omen of Light' }] }],
};
const LEAGUES = [{ id: 'Dawn', text: 'Dawn' }, { id: 'Standard', text: 'Standard' }];
const line = (name, value) => ({ name, value, change: 0, volume: 1, detailsId: name.toLowerCase().replaceAll(' ', '-'), image: '', spark: [] });
// 1 Divine = 200 Exalted = 20 Chaos.
const PRICES = {
  Currency: { primary: 'divine', rates: { exalted: 200, chaos: 20 }, lines: { exalted: line('Exalted Orb', 0.005), chaos: line('Chaos Orb', 0.05), alch: line('Orb of Alchemy', 0.001), mirror: line('Mirror of Kalandra', 900) } },
  Delirium: { rates: {}, lines: { 'liquid-ire': line('Diluted Liquid Ire', 0.02) } },
};

// What the site and the main process answer; each part of the test changes what it needs.
const site = {};
const sent = [];
const tell = (name) => async (...args) => (sent.push([name, ...args]), site[name](...args));
const bridge = {
  isElectron: true,
  price: { data: async () => ({ ok: true, data: SITE }), ...Object.fromEntries(['leagues', 'ninja', 'search', 'fetch', 'exchange', 'whisper', 'travel'].map((n) => [n, tell(n)])) },
};
class ConfigService {}
class DataService {}
installTsHarness({
  virtual: {
    '../../background/bridge': { bridge },
    '../../background/config.service': { ConfigService },
    '../background/config.service': { ConfigService },
    '../background/data.service': { DataService },
    './bridge': { bridge },
    './data.service': { DataService },
  },
});
Object.assign(globalThis.__harnessModules['@angular/core'], { Pipe: null, PipeTransform: null });
const web = '../renderer/src/web/';
const { I18n } = await import(web + 'i18n/i18n.ts');
const { PriceDataService } = await import(web + 'price-check/trade/price-data.service.ts');
const { PriceService } = await import(web + 'price-check/trade/price.service.ts');
const { buildPlan } = await import(web + 'price-check/filters/create-plan.ts');
const { parseItem } = await import('../renderer/src/parser/item-parser.ts');

const config = signal(null);
const patch = (k, v) => config.update((c) => ({ ...c, [k]: { ...c[k], ...v } }));
provide(ConfigService, { config, patch });
const PT_NAMES = { 'Ruby Ring': 'Anel de Rubi' };
provide(DataService, { namesMode: () => config().ui.gameNames, gameName: (en) => en, ptName: (en, kind) => (kind === 'bases' ? PT_NAMES[en] : undefined) });
const { TradeSiteService } = await import(web + 'background/trade-site.service.ts');
provide(TradeSiteService, new TradeSiteService());
const lists = new PriceDataService();
provide(PriceDataService, lists);
await lists.load();

const later = () => {
  let open;
  const wait = new Promise((resolve) => (open = resolve));
  return { wait, open };
};
const settle = () => new Promise((r) => setTimeout(r));

// The price window as it is when the app has just opened.
async function open({ price = {}, ui = {}, answers = {}, prepare = true } = {}) {
  config.set({ ui: { lang: 'pt-BR', gameNames: 'en', ...ui }, price: { league: '', listing: 'securable', coreCurrency: 'exalted', accountName: '', ...price } });
  Object.assign(site, {
    leagues: () => ({ ok: true, data: { list: LEAGUES, suggested: 'Dawn' } }),
    ninja: (_league, type) => ({ ok: true, data: PRICES[type] ?? { rates: {}, lines: {} } }),
    search: () => ({ ok: true, data: { id: 'q1', total: 1, result: ['a'] } }),
    fetch: (ids) => ({ ok: true, data: ids.map((id) => listing(id)) }),
    exchange: () => ({ ok: true, data: { id: 'x1', total: 0, result: [] } }),
    whisper: () => 'sent',
    travel: () => ({ ok: true, data: { success: true } }),
    ...answers,
  });
  provide(I18n, new I18n());
  const svc = new PriceService();
  if (prepare) same(await svc.prepare(), null, 'a checagem fica pronta para buscar');
  await settle();
  sent.length = 0;
  return svc;
}
const seller = (name) => ({ name, lastCharacterName: name + 'Char', online: {} });
function listing(id, [amount, currency] = [1, 'divine'], account = 'Dono' + id, extra = {}) {
  return { id, listing: { indexed: '2026-12-20T10:00:00Z', price: { amount, currency }, account: seller(account), ...extra }, item: { baseType: 'Ruby Ring', typeLine: 'Ruby Ring', ilvl: 80 } };
}
const RING = 'Item Class: Rings\nRarity: Rare\nDoom Loop\nRuby Ring\n--------\nItem Level: 80\n--------\n+80 to maximum Life';
const ORB = (name) => `Item Class: Stackable Currency\nRarity: Currency\n${name}\n--------\nStack Size: 5/20`;
const planOf = (text) => buildPlan(parseItem(text), lists, 10);
const check = (svc, text = RING) => svc.run(planOf(text), 'securable');
const values = (svc) => svc.listings().map((r) => svc.normalized(r));

// ---------- Values ----------
{
  const offers = { a: [150, 'exalted'], b: [3, 'divine'], c: [500, 'exalted'], d: [7, 'mystery-orb'], e: [2, 'mirror'] };
  const answers = { search: () => ({ ok: true, data: { id: 'q1', total: 5, result: Object.keys(offers) } }), fetch: (ids) => ({ ok: true, data: ids.map((id) => listing(id, offers[id])) }) };
  const ninja = later();
  const svc = await open({ answers: { ...answers, ninja: async (_league, type) => (await ninja.wait, { ok: true, data: PRICES[type] }) } });
  await check(svc);
  same(values(svc), ['', '', '', '', ''], 'sem os preços do poe.ninja ainda: os anúncios aparecem, só que sem o valor convertido');
  ninja.open();
  await settle();
  same(values(svc), ['', '', '2,5 div', '', '1.800 div'], 'os preços chegaram depois: cada anúncio ganha o valor em Divine, e moeda desconhecida fica sem');
  same(svc.listings().map((r) => r.div), [0.75, 3, 2.5, null, 1800], 'valor em Divine de cada anúncio');
  same([0.75, 2.5, 0.8, 12.345, 0.001].map((d) => svc.format(d)), ['150 ex', '2,5 div', '0,8 div', '12,3 div', '0,2 ex'], 'valor baixo sai em Exalted e a partir de 0,8 em Divine');
  patch('price', { coreCurrency: 'chaos' });
  same([svc.format(0.5), svc.parts(0.5).text, svc.normalized(svc.listings()[0])], ['10 c', 'Chaos Orb', '15 c'], 'com Chaos como moeda menor, a conta é em Chaos');
  patch('ui', { lang: 'en' });
  same([svc.format(1234.6), svc.format(2.5), svc.format(null), svc.parts(undefined).n], ['1,235 div', '2.5 div', '—', '—'], 'em inglês o número usa ponto, e sem valor fica um traço');
}

// ---------- Pages and searches ----------
{
  const ids = Array.from({ length: 30 }, (_, i) => 'i' + i);
  const second = later();
  const svc = await open({
    answers: {
      search: () => ({ ok: true, data: { id: 'q1', total: 30, result: ids } }),
      fetch: async (page) => (page[0] === 'i10' && (await second.wait), { ok: true, data: page.map((id) => listing(id, [Number(id.slice(1)) + 1, 'divine'])) }),
    },
  });
  const run = check(svc);
  await settle();
  same([svc.listings().length, svc.busy()], [10, true], 'a primeira página já aparece enquanto a segunda carrega');
  second.open();
  await run;
  same([svc.listings().map((r) => r.amount), svc.busy(), sent.filter(([n]) => n === 'fetch').length], [ids.slice(0, 20).map((_, i) => i + 1), false, 2], 'as duas páginas ficam na ordem do site, sem pedir uma terceira');

  site.fetch = async (page) => (page[0] === 'i0' ? { ok: false, error: 'limite', retry: 12 } : { ok: true, data: page.map((id) => listing(id, [1, 'divine'], 'MesmoDono')) });
  await check(svc);
  same([svc.listings().length, svc.error(), svc.retry()], [0, 'limite', 12], 'sem a primeira página, a segunda não passa por anúncios mais baratos: só a mensagem e a espera');
  site.fetch = async (page) => ({ ok: true, data: page.map((id) => listing(id, [1, 'divine'], 'MesmoDono')) });
  await check(svc);
  const asked = sent.filter(([n]) => n === 'fetch').slice(-3);
  same([svc.listings().map((r) => r.count), asked.map((c) => c[1][0]), svc.error()], [[30], ['i0', 'i10', 'i20'], null], 'um dono só enchendo a lista: vira uma linha, e o app olha mais uma página');
}
{
  const old = later();
  const svc = await open({ answers: { search: async () => (await old.wait, { ok: true, data: { id: 'velha', total: 9, result: ['velho'] } }) } });
  const first = check(svc);
  site.search = () => ({ ok: true, data: { id: 'nova', total: 1, result: ['novo'] } });
  await check(svc);
  old.open();
  await first;
  same([svc.listings().map((r) => r.id), svc.total(), svc.queryId(), svc.busy()], [['novo'], 1, 'nova', false], 'outro item no meio da busca: a resposta velha não entra na lista do novo');
  site.search = () => ({ ok: true, data: { id: 'x', total: 1 } });
  await throwsNot(() => check(svc), 'resposta quebrada do site');
  same([svc.error(), svc.busy()], ['Algo deu errado nesta checagem. Tente de novo.', false], 'resposta quebrada do site: mensagem, sem ficar buscando para sempre');
}
for (const [lang, refused] of [['pt-BR', /não conhece este item/], ['en', /does not know this item/]]) {
  const svc = await open({ ui: { lang }, answers: { search: () => ({ ok: false, status: 400, error: 'Unknown item base type' }) } });
  await check(svc);
  ok(refused.test(svc.error()) && svc.searched() && /^https:\/\/pathofexile2\.com\/trade\/search\/poe2\/Dawn/.test(svc.tradeUrl()), `busca recusada (${lang}): mensagem no idioma, e o botão do site abre a mesma busca: ${svc.error()}`);
}

// Regression: with the Portuguese names the site got the base in English and answered "Failed to load search state".
{
  const queryOf = (url) => JSON.parse(zlib.gunzipSync(Buffer.from(url.split('/').pop(), 'base64url')).toString('utf8'));
  const byBase = (base) => {
    const plan = planOf(RING.replace('Ruby Ring', base));
    plan.filters.byBase = true;
    return Object.assign(plan, { baseType: base });
  };
  const PT_SITE = 'https://pathofexile2.com/br/trade/search/poe2/Dawn/';
  const svc = await open({ ui: { gameNames: 'pt' } });
  await svc.run(byBase('Ruby Ring'), 'securable');
  ok(svc.tradeUrl().startsWith(PT_SITE), 'nomes em português: abre o site em português: ' + svc.tradeUrl());
  same([queryOf(svc.tradeUrl()).type, svc.lastRequest().body.query.type], ['Anel de Rubi', 'Ruby Ring'], 'com a base em português no link; a busca do app continua em inglês');
  await svc.run(byBase('Brand New Ring'), 'securable');
  same(svc.tradeUrl(), 'https://pathofexile2.com/trade/search/poe2/Dawn/q1', 'base sem tradução: site em inglês, que aceita o nome');
  await check(svc);
  same(svc.tradeUrl(), PT_SITE + 'q1', 'busca sem nome de item: a mesma busca no site em português');
  const en = await open();
  await en.run(byBase('Ruby Ring'), 'securable');
  same(en.tradeUrl(), 'https://pathofexile2.com/trade/search/poe2/Dawn/q1', 'nomes em inglês: nada muda');
}

// ---------- Exchange of a currency ----------
const offer = (account, currency, pay, get, more = []) => ({ listing: { indexed: '2026-12-20T10:00:00Z', account: seller(account), offers: [{ exchange: { currency, amount: pay }, item: { amount: get, stock: 40 } }, ...more] } });
{
  const result = [offer('Caro', 'divine', 1, 4), offer('Barato', 'exalted', 30, 1), offer('Troca', 'chaos', 1, 1, [{}]), offer('Zero', 'chaos', 1, 0), offer('Meio', 'chaos', 8, 2)];
  const ninja = later();
  const svc = await open({
    price: { accountName: ' meio ' },
    answers: { exchange: () => ({ ok: true, data: { id: 'x1', total: 5, result } }), ninja: async (_league, type) => (await ninja.wait, { ok: true, data: PRICES[type] }) },
  });
  await check(svc, ORB('Orb of Alchemy'));
  ninja.open();
  await settle();
  same(svc.bulk().map((r) => [r.account, r.rate, r.div, r.lot, r.lotPay, r.mine]), [['Barato', 30, 0.15, 1, 30, false], ['Meio', 4, 0.2, 2, 8, true], ['Caro', 0.25, 0.25, 4, 1, false]], 'câmbio: do mais barato ao mais caro, sem ofertas com duas trocas ou sem quantidade, e a sua marcada');
  same([svc.bulkHave(), svc.bulkChips().map((c) => [c.text, c.count])], ['exalted', [['Exalted Orb', 1], ['Chaos Orb', 1], ['Divine Orb', 1]]], 'as moedas para pagar, com a mais barata escolhida');
  svc.bulkPick.set('chaos');
  ok(svc.tradeUrl().startsWith('https://pathofexile2.com/trade/exchange/poe2/Dawn'), 'o botão do site abre o câmbio na mesma liga: ' + svc.tradeUrl());
  same([svc.bulkHave(), sent.find(([n]) => n === 'exchange')[2].query.have], ['chaos', ['divine', 'exalted', 'chaos']], 'e a moeda escolhida continua escolhida');
  same([svc.reference()?.name, svc.reference()?.div, svc.reference()?.related.map((r) => r.name)], ['Orb of Alchemy', 0.001, ['Exalted Orb', 'Chaos Orb']], 'o cartão do poe.ninja mostra o preço e os vizinhos dele');
  await check(svc, ORB('Orb of Alchemy'));
  same(svc.bulk().map((r) => r.account), ['Barato', 'Meio', 'Caro'], 'buscar de novo, já com os preços: a mesma ordem');
}
{
  const svc = await open({ answers: { ninja: (_league, type) => (type === 'Ritual' ? { ok: false, error: 'fora' } : { ok: true, data: { rates: {}, lines: type === 'Fragments' ? { 'omen-of-light': line('Omen of Light', 12) } : {} } }) } });
  await check(svc, ORB('Omen of Light'));
  await settle();
  same([svc.reference()?.div, svc.error()], [12, null], 'item que o poe.ninja lista em outra página: o preço de lá é achado mesmo com uma das páginas fora');
}

// ---------- League ----------
{
  const svc = await open({ price: { league: 'Antiga' } });
  same([svc.league(), svc.autoLeague(), config().price.league, svc.leagues()], ['Dawn', true, '', LEAGUES], 'liga salva que acabou: volta para a liga atual sozinho');
  const offline = await open({ price: { league: 'Antiga' }, answers: { leagues: () => ({ ok: false, error: 'sem conexão' }) } });
  same([offline.league(), config().price.league], ['Antiga', 'Antiga'], 'sem conexão, a liga salva fica');
  const own = await open({ price: { league: 'Amigos (PL12345)' } });
  same([own.league(), config().price.league], ['Amigos (PL12345)', 'Amigos (PL12345)'], 'liga privada fica, mesmo fora da lista do site');
  const none = await open({ prepare: false, answers: { leagues: () => ({ ok: false, error: 'sem conexão' }) } });
  same([await none.prepare(), none.league()], ['sem conexão', ''], 'sem conexão e sem liga salva: avisa em vez de buscar em Standard');
  const list = later();
  const slow = await open({ price: { league: 'Dawn' }, prepare: false, answers: { leagues: async () => (await list.wait, { ok: true, data: { list: LEAGUES, suggested: 'Dawn' } }) } });
  const ready = slow.prepare();
  patch('price', { league: 'Standard' });
  list.open();
  await ready;
  same(slow.league(), 'Standard', 'trocar a liga nas Configurações enquanto a lista carrega: vale a nova');
}
{
  // A new league starts while the app stays open.
  const NOVA = [{ id: 'Nova', text: 'Nova' }, ...LEAGUES];
  const launch = () => (site.leagues = () => ({ ok: true, data: { list: NOVA, suggested: 'Nova' } }));
  const nextCheck = async (svc) => (svc.reset(), svc.syncLeague(), await svc.prepare(), await check(svc), await settle(), [svc.league(), svc.autoLeague(), sent.findLast(([n]) => n === 'search')[1]]);
  const svc = await open();
  site.leagues = () => ({ ok: false, error: 'sem conexão' });
  same(await nextCheck(svc), ['Dawn', true, 'Dawn'], 'liga automática sem conexão com a lista: a busca continua na que estava');
  launch();
  site.ninja = () => ({ ok: false, error: 'fora' });
  same([await nextCheck(svc), svc.leagues(), svc.toDiv('exalted', 200)], [['Nova', true, 'Nova'], NOVA, null], 'liga nova com o app aberto: a automática passa para ela, sem os preços da antiga');

  const picked = await open();
  picked.pickLeague('Standard');
  launch();
  same(await nextCheck(picked), ['Standard', false, 'Standard'], 'liga escolhida na mão não muda');
  const ended = await open({ price: { league: 'Dawn' } });
  site.leagues = () => ({ ok: true, data: { list: NOVA.filter((l) => l.id !== 'Dawn'), suggested: 'Nova' } });
  same([await nextCheck(ended), config().price.league], [['Nova', true, 'Nova'], ''], 'liga escolhida que acaba com o app aberto: vai para a atual, como as outras telas');
  const list = later();
  const clicking = await open();
  site.leagues = async () => (await list.wait, { ok: true, data: { list: NOVA, suggested: 'Nova' } });
  const ready = clicking.prepare();
  clicking.pickLeague('Standard');
  list.open();
  await ready;
  same([clicking.league(), clicking.autoLeague()], ['Standard', false], 'nem quando a escolha é feita enquanto a lista carrega');
}
{
  const svc = await open();
  await svc.loadOils();
  same(svc.oilValues(), { 'liquid-ire': 0.02 }, 'preço das emoções do amuleto');
  const dawn = later();
  const answer = { ...PRICES.Currency, rates: { exalted: 999 }, lines: { exalted: line('Exalted Orb', 1 / 999) } };
  site.ninja = async (league) => (league === 'Dawn' ? (await dawn.wait, { ok: true, data: answer }) : { ok: true, data: { ...answer, rates: { exalted: 50 }, lines: { exalted: line('Exalted Orb', 0.02) } } });
  await svc.prepare();
  await check(svc);
  void svc.loadOils();
  svc.pickLeague('Standard');
  dawn.open();
  await settle();
  same([svc.format(0.5), svc.toDiv('exalted', 50), svc.oilValues(), svc.divRates().league, config().price.league], ['25 ex', 1, {}, 'Standard', 'Standard'], 'trocar a liga na janela: nenhum preço da liga de antes fica, nem o que chega atrasado');
  same([svc.listings(), svc.searched()], [[], false], 'e os anúncios da liga de antes saem da tela');
  site.ninja = () => ({ ok: true, data: PRICES.Delirium });
  await svc.loadOils();
  site.ninja = () => ({ ok: false, error: 'fora' });
  patch('price', { league: 'Dawn' });
  svc.syncLeague();
  await svc.prepare();
  await svc.loadOils();
  // Regression: the prices of the liquid emotions stayed from the league of before when poe.ninja did not answer.
  same([svc.league(), svc.format(0.5), svc.toDiv('exalted', 50), svc.oilValues()], ['Dawn', '0,5 div', null, {}], 'trocar a liga nas Configurações com o poe.ninja fora: sem preço, em vez do preço da outra liga');
}

// ---------- The site only answers signed in ----------
{
  const site401 = { ok: false, status: 401, error: 'O site de trade pediu login.' };
  const svc = await open({ answers: { search: () => site401 } });
  await check(svc);
  same([svc.error(), svc.errorCode()], ['O site de trade pediu login. Entre na sua conta em Configurações → Preço.', 'login'], 'o site pediu login: a janela de preço sabe que é isso, e mostra o botão Entrar');
  site.search = () => ({ ok: false, status: 403, code: 'blocked', error: 'Abra a verificação' });
  await check(svc);
  same(svc.errorCode(), 'blocked', 'o site pediu a verificação: o botão é o da verificação');
  site.search = () => ({ ok: false, status: 429, error: 'limite', retry: 12 });
  await check(svc);
  same(svc.errorCode(), '', 'limite do site: nenhum dos dois botões');
}

// ---------- Whisper and hideout ----------
{
  const token = (id) => listing(id, [1, 'divine'], 'Dono' + id, { fee: 1, hideout_token: 'tok-' + id, whisper: '@Dono oi' });
  const svc = await open({ answers: { search: () => ({ ok: true, data: { id: 'q1', total: 2, result: ['a', 'b'] } }), fetch: (ids) => ({ ok: true, data: ids.map(token) }) } });
  await check(svc);
  const tokens = () => svc.listings().map((r) => r.hideoutToken);
  for (const [reply, why] of [[{ ok: false, status: 429, error: 'Espere 5 s.' }, 'espera do site'], [{ ok: false, status: 401, error: 'Entre na sua conta.' }, 'conta desconectada']]) {
    site.travel = () => reply;
    await svc.travel(svc.listings()[0]);
    same([tokens(), svc.travelMsg()], [['tok-a', 'tok-b'], { ok: false, text: `Não deu para ir ao hideout. ${reply.error}` }], `${why}: o botão do hideout continua valendo`);
  }
  const going = later();
  sent.length = 0;
  site.travel = async () => (await going.wait, { ok: true, data: { success: true } });
  const [first, other] = svc.listings();
  const trips = [svc.travel(first), svc.travel(first), svc.travel(other)];
  going.open();
  await Promise.all(trips);
  same([sent.length, tokens(), svc.travelMsg()?.ok, svc.travelling()], [1, ['tok-a', 'tok-b'], true, false], 'clicar várias vezes manda um pedido só, e o botão continua para tentar de novo');
  const asked = [];
  site.travel = (...args) => (asked.push(args), { ok: false, code: 'sold', error: 'Este item já foi vendido.' });
  await svc.travel(svc.listings()[0]);
  same([asked, svc.listings().map((r) => r.gone), svc.travelMsg()], [[['tok-a', 'a', 'q1', { amount: 1, currency: 'divine' }]], [true, false], { ok: false, text: 'Não deu para ir ao hideout. Este item já foi vendido.' }], 'item vendido: avisa e marca só aquele anúncio');

  site.whisper = () => 'busy';
  await svc.whisper(svc.listings()[0]);
  same([sent.at(-1), svc.travelMsg()], [['whisper', '@Dono oi'], { ok: false, text: 'Espere 3 segundos para sussurrar de novo.' }], 'sussurro recusado diz por quê');
  const slow = later();
  site.whisper = async () => (await slow.wait, Promise.reject(new Error('IPC')));
  site.travel = async () => (await slow.wait, { ok: false, error: 'fora' });
  const old = [svc.whisper(svc.listings()[0]), svc.travel(svc.listings()[1])];
  svc.reset();
  slow.open();
  await Promise.all(old);
  same([svc.travelMsg(), svc.listings(), svc.travelling()], [null, [], false], 'item novo na janela: as mensagens do anúncio de antes não aparecem nele');
}
{
  // One seller with four equal rings on one row, one of them already sold when the search came.
  const ads = { a: 'Dono', b: 'Dono', c: 'Dono', d: 'Dono', e: 'Outro' };
  const token = (id) => ({ ...listing(id, [ads[id] === 'Dono' ? 1 : 2, 'divine'], ads[id], { fee: 1, hideout_token: 'tok-' + id }), gone: id === 'c' });
  const svc = await open({ answers: { search: () => ({ ok: true, data: { id: 'q1', total: 5, result: Object.keys(ads) } }), fetch: (ids) => ({ ok: true, data: ids.map(token) }) } });
  await check(svc);
  const asked = [];
  site.travel = (tok) => (asked.push(tok), { ok: false, code: 'sold', error: 'Este item já foi vendido.' });
  const rows = () => svc.listings().map((r) => [r.id, r.hideoutToken, r.count, r.gone]);
  await svc.travel(svc.listings()[0]);
  same([rows(), svc.travelMsg()?.text], [[['b', 'tok-b', 2, false], ['e', 'tok-e', 1, false]], 'Esse já foi vendido. Clique de novo para ir ao próximo do mesmo vendedor.'], 'vários anúncios iguais numa linha: vendido o primeiro, a linha passa para o próximo do mesmo dono');
  await svc.travel(svc.listings()[0]);
  await svc.travel(svc.listings()[0]);
  same([asked, rows()], [['tok-a', 'tok-b', 'tok-d'], [['d', 'tok-d', 1, true], ['e', 'tok-e', 1, false]]], 'e só marca como vendida quando não sobra nenhum, com um pedido por clique');

  await check(svc);
  const dearer = { id: 'a', ...listing('a', [600, 'exalted'], 'Dono', { hideout_token: 'tok-a2' }) };
  const paid = [];
  site.travel = (tok, id, _query, price) => (paid.push([tok, id, price]), { ok: true, data: paid.length > 1 ? { success: true } : { success: false, changed: dearer } });
  await svc.travel(svc.listings()[0]);
  const prices = () => svc.listings().map((r) => [r.id, r.amount, r.currency, r.div, r.count]);
  same(
    [prices(), svc.travelMsg()],
    [[['a', 600, 'exalted', 3, 1], ['b', 1, 'divine', 1, 2], ['e', 2, 'divine', 2, 1]], { ok: false, text: 'O vendedor mudou o preço. Confira o valor novo e clique de novo para ir.' }],
    'preço que mudou: a linha mostra o novo e avisa, e os outros do mesmo dono ficam com o deles',
  );
  ok(/listed for 600 Exalted Orb/.test(svc.listings()[0].whisper), 'preço que mudou: o sussurro também leva o preço novo: ' + svc.listings()[0].whisper);
  await svc.travel(svc.listings()[0]);
  same([paid, svc.travelMsg()?.ok], [[['tok-a', 'a', { amount: 1, currency: 'divine' }], ['tok-a2', 'a', { amount: 600, currency: 'exalted' }]], true], 'e o clique seguinte vai com o preço que está na tela');
}

done();
