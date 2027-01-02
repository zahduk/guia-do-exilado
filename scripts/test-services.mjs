// Usage: npm run test:services
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { installTsHarness, provide, requireMain } from './fixtures/test-harness.mjs';

// The app imports TypeScript files without extension.
registerHooks({ resolve: (spec, ctx, next) => next(/^\.\.?\/.*\/[^.]+$/.test(spec) && ctx.parentURL?.endsWith('.ts') ? spec + '.ts' : spec, ctx) });
const require = createRequire(import.meta.url);
const m = require('../main/src/services/services-model.cjs');
const { setLang } = require('../main/src/app/lang.cjs');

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

const badInput = (fn) => assert.throws(fn, (e) => e instanceof m.ServiceError && e.code === 'bad_input');
// Free text says why it was refused.
const badText = (fn) => assert.throws(fn, (e) => e instanceof m.ServiceError && e.code === 'text' && /@/.test(m.errorText('text')));
const BASE = 'https://guia-servicos.zahduk.workers.dev';

await test('personagem: aceita letras com acento, números e _', () => {
  assert.deepEqual(m.validateLink('Exilado_Ção9', 'Nome#1234', 'Standard'), { character: 'Exilado_Ção9', account: 'Nome#1234', league: 'Standard' });
  assert.equal(m.validateLink('  Brasa  ', 'a#0001', "Hardcore Conquerors of Wraeclast").character, 'Brasa');
});

await test('personagem: recusa curto, longo, espaço e símbolo', () => {
  for (const c of ['ab', 'a'.repeat(24), 'dois nomes', 'Nome-1', 'x@y', '/kick', '']) badInput(() => m.validateLink(c, 'Nome#1234', 'Standard'));
});

await test('conta e liga: regras do servidor', () => {
  for (const a of ['Nome', 'Nome#123', 'No me#1234', '#1234', 'a'.repeat(33) + '#1234']) badInput(() => m.validateLink('Brasa', a, 'Standard'));
  for (const l of ['S', 'Liga/Nova', 'a'.repeat(41), '']) badInput(() => m.validateLink('Brasa', 'Nome#1234', l));
  assert.equal(m.needLeague("Dawn of the Hunt - SSF"), 'Dawn of the Hunt - SSF');
});

const SCHED = { days: 62, fromMin: 1140, toMin: 1380, tz: -180 };
const svc = (o = {}) => ({ linkId: 1, kind: 'service', type: 'boss', title: 'Arbiter of Ash', amount: 2, currency: 'divine', eta: '30m', needs: '', ...SCHED, details: '', ...o });
const bulk = (o = {}) => ({ linkId: 1, kind: 'sell', type: 'gold', title: 'Chaos Orb', amount: 0.3, currency: 'exalted', qty: 500, minQty: 50, ...SCHED, details: '', ...o });

await test('serviço: limpa e confere título, preço, prazo, horário e detalhes', () => {
  const ok = m.validateService(svc({ linkId: '7', title: '  Arbiter\u0000 of   Ash ', amount: '1.5', needs: ' 3 chaves ' }));
  assert.deepEqual(ok, { linkId: 7, kind: 'service', type: 'boss', title: 'Arbiter of Ash', amount: 1.5, currency: 'divine', eta: '30m', needs: '3 chaves', ...SCHED, details: '' });
  for (const t of ['atlas', 'campaign', 'ascendancy', 'maps', 'craft', 'other']) assert.equal(m.validateService(svc({ type: t })).type, t);
  badInput(() => m.validateService(svc({ type: 'pvp' })));
  badInput(() => m.validateService(svc({ type: 'gold' })));
  badInput(() => m.validateService(svc({ linkId: 0 })));
  badInput(() => m.validateService(svc({ title: 'ab' })));
  badInput(() => m.validateService(svc({ title: 'a'.repeat(61) })));
  badInput(() => m.validateService(svc({ details: 'x'.repeat(301) })));
  badInput(() => m.validateService(svc({ needs: 'x'.repeat(81) })));
  badInput(() => m.validateService(svc({ eta: '2h' })));
  badInput(() => m.validateService(svc({ eta: undefined })));
  badInput(() => m.validateService(svc({ kind: 'trade' })));
  badInput(() => m.validateService(null));
  // Service fields never carry a quantity.
  assert.equal('qty' in m.validateService(svc({ qty: 5, minQty: 1 })), false);
});

await test('preço: maior que 0, até 1 milhão, 2 casas, só as 4 moedas', () => {
  for (const a of [0.01, 1, 2.5, 999999.99, 1e6]) assert.equal(m.validateService(svc({ amount: a })).amount, a);
  for (const a of [0, -1, 0.001, 1.234, 1e6 + 1, NaN, Infinity, '', 'dois', '1e3', null]) badInput(() => m.validateService(svc({ amount: a })));
  for (const c of ['exalted', 'chaos', 'divine', 'mirror']) assert.equal(m.validateService(svc({ currency: c })).currency, c);
  for (const c of ['gold', 'Divine', '', undefined]) badInput(() => m.validateService(svc({ currency: c })));
});

await test('em quantidade: categoria, quantidade e mínimo', () => {
  const ok = m.validateService(bulk({ eta: '15m', needs: 'nada' }));
  assert.deepEqual(ok, { linkId: 1, kind: 'sell', type: 'gold', title: 'Chaos Orb', amount: 0.3, currency: 'exalted', qty: 500, minQty: 50, ...SCHED, details: '' });
  badInput(() => m.validateService(bulk({ kind: 'buy', type: 'waystone' })));
  assert.equal(m.needKind('sell'), 'sell');
  badInput(() => m.needKind('buy'));
  for (const t of ['abyss', 'gold', 'bases', 'expedition', 'relic', 'fragment', 'gem', 'tablet', 'trial', 'waystone', 'other']) assert.equal(m.validateService(bulk({ type: t })).type, t);
  badInput(() => m.validateService(bulk({ type: 'boss' })));
  for (const q of [0, -1, 1.5, 100001, '', null]) badInput(() => m.validateService(bulk({ qty: q, minQty: 1 })));
  for (const n of [0, 501, 2.5, null]) badInput(() => m.validateService(bulk({ minQty: n })));
  assert.equal(m.validateService(bulk({ qty: 100000, minQty: 100000 })).minQty, 100000);
  assert.equal(m.validateService(bulk({ qty: '10', minQty: '1' })).qty, 10);
});

await test('horário: dias, minutos e fuso obrigatórios pelo app', () => {
  assert.deepEqual(m.validateService(svc({ days: 127, fromMin: 1320, toMin: 120, tz: 840 })).days, 127);
  assert.equal(m.validateService(svc({ tz: -720 })).tz, -720);
  for (const d of [0, 128, 1.5, null]) badInput(() => m.validateService(svc({ days: d })));
  for (const t of [-1, 1440, 3.5, undefined]) {
    badInput(() => m.validateService(svc({ fromMin: t })));
    badInput(() => m.validateService(svc({ toMin: t })));
  }
  for (const z of [-721, 841, 1.5, undefined]) badInput(() => m.validateService(svc({ tz: z })));
});

const HIDDEN_LINKS = ['discord\u2060.gg/abc', 'dis\u00adcord.gg/abc', 'discord。gg/abc', 'discord．gg/abc', 'loja․com', 'golpe.com™ barato', '[Pagar](discord://-/channels/1/2)', 'steam://run/1'];
await test('serviço: sem links, comandos ou menções', () => {
  for (const t of ['veja https://x.y', 'www.site.net', 'entra discord.gg/abc', 'loja.com/item', '/kick Nome', '@Nome oi', 'Faço rápido.me chama no jogo']) badText(() => m.validateService(svc({ type: 'other', title: t })));
  badText(() => m.validateService(svc({ details: 'http://golpe' })));
  badText(() => m.validateService(svc({ needs: 'loja.net' })));
  badText(() => m.validateService(bulk({ title: 'compra em site.com' })));
  for (const d of ['loja.net', 'meusite.gg agora', 'bit.ly/x', 'bit . ly barato', 'entra no discord .gg/abc', 'discord . gg abc', 'chama @everyone', 'oi @here', 'vendo.shop', 'meusite.pro', 'carry.ai barato', 'loja.de', 't . me/abc', 'T.me/abc', 'MEUSITE.ME', 'site.Me/abc', 'golpe.Shop?x=1', 'golpe.Shop:8080', 'golpe.Top#a']) {
    badText(() => m.validateService(svc({ details: d })));
  }
  // Invisible characters, look-alike dots and addresses of apps.
  for (const d of HIDDEN_LINKS) badText(() => m.validateService(svc({ details: d })));
  for (const d of ['½ div 🙂', '[PT] Carry', 'Ação às 19h – 23h', 'Feito. Me chama, 1.5 div', 'T15+ e ato 3.', 'Craft.Rápido', 'boss.', 'Mapa T15.Me passa', 'Ato 3 pronto.To online', 'chefe.Prontinho', 'boss.debaixo', 'Craft pronto.Pro mapa eu levo', 'Fechado.Ai te chamo', "I can't. Me and you"]) {
    assert.equal(m.validateService(svc({ details: d })).details, d);
  }
});

await test('filtro de links: igual ao do Worker', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../cloudflare/servicos/worker.js', import.meta.url), 'utf8');
  const worker = /const LINK_RE =\s*(\/.+\/[a-z]*);/.exec(src)[1];
  assert.equal(worker, String(m.LINK_RE));
  const foldedIn = (text) => /const folded = .+;/.exec(text)[0];
  assert.equal(foldedIn(src), foldedIn(fs.readFileSync(new URL('../main/src/services/services-model.cjs', import.meta.url), 'utf8')));
});

// The Worker is pasted by hand in the dashboard: a category only there would make its listings vanish from the app.
await test('categorias, moedas e limites: iguais no Worker, no app e na tela', async () => {
  const fs = await import('node:fs');
  const constantsOf = (file) => {
    const src = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    return Object.assign((name) => new RegExp(`const ${name}\\b[^=]*= ([^;]+);`).exec(src)?.[1], { src });
  };
  const worker = constantsOf('cloudflare/servicos/worker.js');
  const screen = (file) => constantsOf('renderer/src/web/services/' + file);
  const app = constantsOf('main/src/services/services-model.cjs');
  const view = screen('services-view.ts');
  const create = screen('services-create.component.ts');
  const same = (where, valueOf, name, wanted = worker(name)) => assert.ok(wanted && valueOf(name) === wanted, `${where}: ${name} é ${valueOf(name)}, e no Worker é ${wanted}`);
  for (const [where, valueOf, names] of [
    ['app', app, ['KINDS', 'SERVICE_TYPES', 'BULK_TYPES', 'ETAS', 'MAX_AMOUNT', 'MAX_QTY']],
    ['tela', view, ['SERVICE_TYPES', 'BULK_TYPES', 'ETAS', 'MAX_ACTIVE']],
    ['anunciar', create, ['KINDS', 'MAX_AMOUNT', 'MAX_QTY']],
    ['meus anúncios', screen('services-mine.component.ts'), ['MAX_LINKS']],
  ]) {
    for (const name of names) same(where, valueOf, name);
  }
  // The Worker keeps the currencies and their names in one table; the app and the screen, in two.
  const currencies = worker('CURRENCIES').match(/\w+(?=:)/g);
  for (const [where, valueOf] of [['app', app], ['tela', view]]) {
    same(where, valueOf, 'CURRENCIES', `[${currencies.map((c) => `'${c}'`).join(', ')}]`);
    same(where, valueOf, 'CURRENCY_NAMES', worker('CURRENCIES'));
  }
  // Shortest and longest text of each field.
  const { title, needs, details } = Object.fromEntries([...worker.src.matchAll(/(\w+): cleanText\(input\.\w+, (\d+), (\d+)\)/g)].map(([, field, ...lengths]) => [field, lengths]));
  assert.ok(app('LIMITS').startsWith(`{ title: [${title.join(', ')}], needs: [${needs.join(', ')}], details: [${details.join(', ')}],`), `app: tamanho dos textos ${app('LIMITS')}`);
  same('anunciar', create, 'TITLE', `[${title.join(', ')}] as const`);
  same('anunciar', create, 'NEEDS_MAX', needs[1]);
  same('anunciar', create, 'DETAILS_MAX', details[1]);
});

await test('avaliação: 1 a 5 estrelas inteiras', () => {
  assert.deepEqual(m.validateVouch(3, 5, ' ótimo '), { requestId: 3, stars: 5, text: 'ótimo' });
  for (const s of [0, 6, 2.5, '4', null]) {
    if (s === '4') assert.equal(m.validateVouch(3, s, '').stars, 4);
    else badInput(() => m.validateVouch(3, s, ''));
  }
  badInput(() => m.validateVouch(-1, 5, ''));
});

await test('ids: só inteiros positivos', () => {
  assert.equal(m.cleanId(5), 5);
  assert.equal(m.cleanId('12'), 12);
  for (const v of [0, -1, 1.5, '1e3', '../1', 'abc', {}, Number.MAX_SAFE_INTEGER + 2]) assert.equal(m.cleanId(v), 0);
});

await test('corpo: no máximo 4 KB', () => {
  assert.equal(m.bodyOf({ a: 1 }), '{"a":1}');
  badInput(() => m.bodyOf({ a: 'x'.repeat(5000) }));
});

await test('sussurro: texto certo nos dois idiomas', () => {
  assert.equal(m.buildWhisper('BrasaViva', 'Trial 4', 'pt', 2, 'divine'), '@BrasaViva Olá, quero contratar seu serviço "Trial 4" por 2 Divine (Guia do Exilado).');
  assert.equal(m.buildWhisper('BrasaViva', 'Trial 4', 'en'), '@BrasaViva Hi, I want to hire your "Trial 4" service (Guia do Exilado).');
});

await test('sussurro: quebra de linha, aspas e comando no título não escapam', () => {
  const w = m.buildWhisper('Brasa', 'ok"\n/kick Fulano\r\n@outro', 'pt');
  assert.ok(w.startsWith('@Brasa '));
  assert.ok(!/[\r\n\u2028\u2029]/.test(w));
  assert.equal((w.match(/"/g) || []).length, 2);
  assert.ok(w.includes('ok /kick Fulano @outro'));
  assert.ok(!m.buildWhisper('Brasa', 'a\u2028b', 'en').includes('\u2028'));
});

await test('sussurro: personagem inválido não gera nada', () => {
  for (const c of ['/kick', 'Nome Dois', '@Nome', 'ab', 'x'.repeat(24), 'a\nb', '']) assert.equal(m.buildWhisper(c, 'Trial', 'pt'), '');
});

await test('sussurro: título longo cabe em 256', () => {
  const w = m.buildWhisper('x'.repeat(23), 'T'.repeat(400), 'pt');
  assert.ok(w.length <= m.WHISPER_MAX, `tamanho ${w.length}`);
  assert.ok(w.includes('…'));
  assert.ok(w.startsWith('@'));
  assert.ok(m.buildWhisper('x'.repeat(23), 'T'.repeat(400), 'en').length <= 256);
});

await test('sussurro em quantidade: anúncio de venda vira "quero comprar"', () => {
  assert.equal(m.buildBulkWhisper('BrasaViva', 'sell', 'Chaos Orb', 50, 0.3, 'exalted', 'pt'), '@BrasaViva Olá, quero comprar 50x Chaos Orb por 15 Exalted (Guia do Exilado).');
  assert.equal(m.buildBulkWhisper('BrasaViva', 'sell', 'Chaos Orb', 50, 0.3, 'exalted', 'en'), '@BrasaViva Hi, I want to buy 50x Chaos Orb for 15 Exalted (Guia do Exilado).');
  assert.equal(m.buildBulkWhisper('BrasaViva', 'sell', 'Breach Tablet', 3, 1.25, 'mirror', 'en'), '@BrasaViva Hi, I want to buy 3x Breach Tablet for 3.75 Mirror (Guia do Exilado).');
  assert.equal(m.buildBulkWhisper('BrasaViva', 'sell', 'Chaos Orb', 3, 0.33, 'chaos', 'pt'), '@BrasaViva Olá, quero comprar 3x Chaos Orb por 0,99 Chaos (Guia do Exilado).');
});

await test('sussurro em quantidade: entrada ruim não gera nada e não escapa da linha', () => {
  for (const args of [['/kick', 'sell', 'X', 1, 1, 'divine'], ['Brasa', 'service', 'X', 1, 1, 'divine'], ['Brasa', 'buy', 'X', 1, 1, 'divine'], ['Brasa', 'sell', 'X', 0, 1, 'divine'], ['Brasa', 'sell', 'X', 1.5, 1, 'divine'], ['Brasa', 'sell', 'X', 1, 0, 'divine'], ['Brasa', 'sell', 'X', 1, 1, 'gold']]) {
    assert.equal(m.buildBulkWhisper(...args, 'pt'), '', String(args));
  }
  const w = m.buildBulkWhisper('Brasa', 'sell', 'ok"\n/kick Fulano', 2, 1, 'divine', 'pt');
  assert.ok(w.startsWith('@Brasa ') && !/[\r\n"]/.test(w));
  const long = m.buildBulkWhisper('x'.repeat(23), 'sell', 'T'.repeat(400), 100000, 999999.99, 'mirror', 'en');
  assert.ok(long.length <= m.WHISPER_MAX && long.includes('…'), `tamanho ${long.length}`);
});

await test('pedido em quantidade: entre o mínimo e o total do anúncio', () => {
  const s = { kind: 'sell', qty: 100, minQty: 10 };
  assert.equal(m.needDealQty(s, 10), 10);
  assert.equal(m.needDealQty(s, 100), 100);
  for (const q of [9, 101, 0, 5.5, null, undefined, 'x']) badInput(() => m.needDealQty(s, q));
  assert.equal(m.needDealQty({ kind: 'service' }, 999), null);
  const listing = { kind: 'sell', character: 'Brasa', title: 'Rune', amount: 2, currency: 'exalted', qty: 10, minQty: 2 };
  assert.equal(m.whisperFor(listing, 'pt', 4), '@Brasa Olá, quero comprar 4x Rune por 8 Exalted (Guia do Exilado).');
  assert.equal(m.whisperFor({ ...listing, kind: 'buy' }, 'pt', 4), '', 'no whisper for the dropped buy side');
  assert.equal(m.whisperFor({ kind: 'service', character: 'Brasa', title: 'Trial' }, 'en', null), '@Brasa Hi, I want to hire your "Trial" service (Guia do Exilado).');
});

await test('PKCE: desafio = base64url(sha256(verificador))', () => {
  const v = m.makeVerifier();
  assert.match(v, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(v, m.makeVerifier());
  assert.equal(m.challengeOf(v), crypto.createHash('sha256').update(v).digest('base64url'));
  // RFC 7636 appendix B example.
  assert.equal(m.challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});

await test('login: só a página done do nosso Worker conta', () => {
  assert.equal(m.doneState(`${BASE}/oauth/done?state=abcdefgh12345678`, BASE), 'abcdefgh12345678');
  assert.equal(m.doneState(`http://guia-servicos.zahduk.workers.dev/oauth/done?state=abcdefgh12345678`, BASE), '');
  assert.equal(m.doneState(`https://evil.example/oauth/done?state=abcdefgh12345678`, BASE), '');
  assert.equal(m.doneState(`${BASE}/oauth/donex?state=abcdefgh12345678`, BASE), '');
  assert.equal(m.doneState(`${BASE}/oauth/done?state=<script>`, BASE), '');
  assert.equal(m.doneState('não é url', BASE), '');
});

await test('resposta: lista suja vira só anúncios válidos', () => {
  const good = { id: 1, kind: 'service', type: 'boss', title: 'Arbiter\nof Ash', amount: 2, currency: 'divine', qty: 9, minQty: 1, eta: '30m', needs: 'x'.repeat(100), schedule: { ...SCHED }, details: 'x'.repeat(500), league: 'Standard', character: 'Brasa', verified: 'yes', owner: { id: '123', name: 'brasa' }, rep: { count: 3, average: 9, tier: 'mythic' }, createdAt: 1, expiresAt: 2, price: 'velho' };
  const r = m.cleanServices({
    services: [good, { ...good, id: 'x' }, { ...good, type: 'pvp' }, { ...good, type: 'gold' }, { ...good, character: '/kick' }, { ...good, owner: { id: 'abc' } }, { ...good, amount: 0 }, { ...good, currency: 'gold' }, null, 'lixo', { __proto__: { id: 2 } }],
    at: 'ontem',
  });
  assert.equal(r.services.length, 1);
  const s = r.services[0];
  assert.equal(s.title, 'Arbiter of Ash');
  assert.equal(s.details.length, 300);
  assert.equal(s.needs.length, 80);
  assert.equal(s.qty, null);
  assert.equal(s.minQty, null);
  assert.equal('price' in s, false);
  assert.equal(s.verified, false);
  assert.deepEqual(s.schedule, SCHED);
  assert.deepEqual(s.rep, { count: 3, average: null, tier: 'none', total: null });
  assert.ok(r.at > 0);
  assert.deepEqual(m.cleanServices('lixo').services, []);
  assert.equal(m.cleanServices({ services: Array.from({ length: 300 }, (_, i) => ({ ...good, id: i + 1 })) }).services.length, 100);
});

await test('resposta: anúncio cheio de emoji chega inteiro, e o corte nunca deixa meio emoji', () => {
  const text = (max) => 'a' + '🔥'.repeat(max - 2) + 'z';
  const sent = { title: text(60), needs: text(80), details: text(300) };
  const ad = { id: 1, kind: 'service', type: 'boss', ...sent, amount: 2, currency: 'divine', eta: '30m', league: 'Standard', character: 'Brasa', owner: { id: '123', name: text(32) } };
  const shown = (o) => m.cleanServices({ services: [{ ...ad, ...o }] }).services[0];
  const { title, needs, details, owner } = shown();
  assert.deepEqual({ title, needs, details, name: owner.name }, { ...sent, name: text(32) });
  assert.equal(shown({ title: text(70) }).title, 'a' + '🔥'.repeat(59));
  const whisper = m.whisperFor({ ...shown(), kind: 'sell', character: 'x'.repeat(23), amount: 1e6 }, 'pt', 100000);
  assert.ok(whisper.includes(sent.title) && whisper.length <= m.WHISPER_MAX, 'o sussurro leva o título inteiro');
});

await test('resposta: anúncio em quantidade e horário sujo', () => {
  const good = { id: 5, kind: 'sell', type: 'gold', title: 'Chaos Orb', amount: 0.3, currency: 'exalted', qty: 500, minQty: 50, eta: '1h', needs: 'algo', schedule: null, details: '', league: 'Standard', character: 'Brasa', verified: true, owner: { id: '1', name: 'b' }, rep: null, createdAt: 1, expiresAt: 2 };
  const [s] = m.cleanServices({ services: [good] }).services;
  assert.equal(s.kind, 'sell');
  assert.equal(s.eta, null);
  assert.equal(s.needs, '');
  assert.equal(s.schedule, null);
  const bad = [{ ...good, type: 'boss' }, { ...good, qty: 0 }, { ...good, minQty: 501 }, { ...good, qty: null }, { ...good, kind: 'buy' }, { ...good, kind: 'buy', type: 'other' }];
  assert.equal(m.cleanServices({ services: bad }).services.length, 0);
  for (const sc of [{ ...SCHED, days: 0 }, { ...SCHED, fromMin: 1440 }, { ...SCHED, tz: 900 }, { ...SCHED, toMin: '10' }, 'x']) {
    assert.equal(m.cleanServices({ services: [{ ...good, schedule: sc }] }).services[0].schedule, null);
  }
  // A reply without kind is an old service.
  const { kind, ...old } = { ...good, type: 'boss' };
  assert.equal(m.cleanServices({ services: [old] }).services[0].kind, 'service');
});

await test('resposta: me, pedidos e claim', () => {
  const me = m.cleanMe({ user: { id: '42', name: 'eu\u0007' }, links: [{ id: 1, character: 'Brasa', account: 'a#0001', league: 'Standard', verified: true, verifiedAt: 5 }, { id: 2, character: 'x y' }], services: 'nada', rep: null });
  assert.equal(me.user.name, 'eu');
  assert.equal(me.links.length, 1);
  assert.deepEqual(me.services, []);
  assert.deepEqual(me.rep, { count: 0, average: null, tier: 'none', total: null });
  assert.throws(() => m.cleanMe({ user: { id: 'abc' } }), (e) => e.code === 'server');
  const reqs = m.cleanRequests({ requests: [{ id: 3, serviceId: null, character: 'Brasa', title: 't', createdAt: 9, canVouch: 1, vouched: true }, { id: 0 }] });
  assert.deepEqual(reqs, [{ id: 3, serviceId: null, character: 'Brasa', title: 't', qty: null, kind: null, createdAt: 9, canVouch: false, vouched: true, ratedSeller: null }]);
  assert.equal(m.cleanRequests({ requests: [{ id: 4, qty: 20 }] })[0].qty, 20);
  assert.equal(m.cleanRequests({ requests: [{ id: 5, kind: 'sale' }] })[0].kind, 'sale');
  assert.equal(m.cleanRequests({ requests: [{ id: 6, kind: 'service' }] })[0].kind, 'service');
  assert.equal(m.cleanRequests({ requests: [{ id: 7, kind: 'buy' }] })[0].kind, null);
  assert.equal(m.cleanClaim({ token: 'A'.repeat(43), user: { id: '1', name: 'n' } }).token, 'A'.repeat(43));
  assert.throws(() => m.cleanClaim({ token: 'curto' }), (e) => e.code === 'server');
  assert.throws(() => m.cleanClaim({ token: 'a b'.repeat(20) }), (e) => e.code === 'server');
});

await test('erros: código do servidor ou pelo status, texto nos dois idiomas', () => {
  assert.equal(m.codeOf(409, { error: 'taken' }), 'taken');
  assert.equal(m.codeOf(409, { error: 'full_service' }), 'full_service');
  assert.equal(m.codeOf(409, { error: 'full_sell' }), 'full_sell');
  assert.match(m.errorText('full_service'), /2 serviços/);
  assert.match(m.errorText('full_sell'), /4 vendas/);
  // An answer without the Worker's own code came from Cloudflare: it says nothing about the player, and must not sign them out.
  for (const status of [401, 403, 404, 409, 429]) assert.equal(m.codeOf(status, null), 'server', String(status));
  assert.equal(m.codeOf(429, { error: 'qualquer' }), 'limit');
  assert.equal(m.codeOf(500, '<html>'), 'server');
  assert.equal(new m.ServiceError('inventado').code, 'server');
  setLang('pt-BR');
  const pt = m.errorText('focus');
  setLang('en');
  const en = m.errorText('focus');
  setLang('pt-BR');
  assert.equal(pt, 'Abra o jogo para sussurrar.');
  assert.equal(en, 'Open the game to whisper.');
  for (const c of ['bad_input', 'text', 'login', 'banned', 'not_found', 'taken', 'limit', 'full_service', 'full_sell', 'too_soon', 'self', 'already', 'server', 'offline', 'busy', 'failed', 'cancelled']) assert.ok(m.errorText(c).length > 5, c);
});

await test('lista: categoria, busca e só quem está no horário', async () => {
  const { NO_FILTER, filterItems } = await import('../renderer/src/web/services/services-view.ts');
  const now = Date.UTC(2026, 11, 23, 15, 0);
  const open = { days: 127, fromMin: 14 * 60, toMin: 16 * 60, tz: 0 };
  const item = (id, type, title, character, schedule) => ({ id, type, title, character, owner: { name: 'dono' }, schedule });
  const items = [item(1, 'boss', 'Arbiter of Ash', 'Martelo', open), item(2, 'boss', 'Simulacrum', 'Brasa', null), item(3, 'craft', 'Arco', 'Brasa', { ...open, fromMin: 18 * 60, toMin: 20 * 60 })];
  const ids = (f) => filterItems(items, { ...NO_FILTER, ...f }, now, null).map((s) => s.id);
  assert.deepEqual(ids({}), [1, 2, 3]);
  assert.deepEqual(ids({ type: 'boss' }), [1, 2]);
  assert.deepEqual(ids({ query: ' BRASA ' }), [2, 3]);
  assert.deepEqual(ids({ nowOnly: true }), [1]);
  assert.deepEqual(ids({ type: 'craft', nowOnly: true }), []);
  assert.equal(items.length, 3);
  assert.deepEqual(filterItems([item(4, 'boss', 'Pedra-guia grátis', 'Ação', null)], { ...NO_FILTER, query: 'gratis' }, now, null).map((s) => s.id), [4]);
  assert.deepEqual(filterItems([item(4, 'boss', 'Pedra-guia', 'Acao', null)], { ...NO_FILTER, query: 'AÇÃO' }, now, null).map((s) => s.id), [4]);

  // Recommended order: hours, then the band of ratings, then who posted or renewed last.
  const { recommended } = await import('../renderer/src/web/services/services-view.ts');
  const allDay = { days: 127, fromMin: 0, toMin: 0, tz: 0 };
  const never = { ...allDay, days: 0 };
  const tierOf = (n) => (n >= 100 ? 'platinum' : n >= 40 ? 'gold' : n >= 15 ? 'silver' : n >= 5 ? 'bronze' : 'none');
  const ad = (id, schedule, count, renewedHoursAgo) => ({ id, schedule, rep: { count, average: null, tier: tierOf(count) }, createdAt: 0, expiresAt: now + 7 * 864e5 - renewedHoursAgo * 36e5 });
  const order = (list) => recommended(list, now).map((s) => s.id);
  assert.deepEqual(order([ad(5, never, 120, 1), ad(4, allDay, 0, 1), ad(3, allDay, 9, 48), ad(2, allDay, 6, 1), ad(1, allDay, 45, 72)]), [1, 2, 3, 4, 5]);
  assert.deepEqual(order([ad(1, never, 200, 1), ad(2, allDay, 0, 160)]), [2, 1], 'dentro do horário vem antes de qualquer avaliação');
  assert.deepEqual(order([ad(1, allDay, 0, 1), ad(2, allDay, 1, 160)]), [2, 1], 'uma avaliação já passa de nenhuma');
  assert.deepEqual(order([ad(1, allDay, 4, 90), ad(2, allDay, 1, 2)]), [2, 1], 'de 1 a 4 é uma faixa só: vale a renovação');
  assert.deepEqual(order([ad(1, allDay, 4, 1), ad(2, allDay, 5, 90)]), [2, 1], 'com 5 já é Bronze');
  assert.deepEqual(order([ad(1, null, 0, 1), ad(2, never, 9, 90), ad(3, allDay, 0, 90)]), [3, 2, 1], 'sem horário fica junto de quem está fora');
  const before = [ad(1, never, 0, 1), ad(2, allDay, 0, 1)];
  recommended(before, now);
  assert.deepEqual(before.map((s) => s.id), [1, 2], 'a lista recebida não muda');

  const rated = (a, average) => ({ ...a, rep: { ...a.rep, average } });
  assert.deepEqual(order([rated(ad(1, allDay, 120, 1), 3.9), ad(2, allDay, 0, 90), rated(ad(3, allDay, 6, 90), 4), rated(ad(4, never, 200, 1), 5)]), [3, 2, 1, 4], 'média abaixo de 4 vai para o fim do seu grupo de horário');
  const { sortItems } = await import('../renderer/src/web/services/services-view.ts');
  const stars = [rated(ad(1, allDay, 5, 1), 2.8), ad(2, allDay, 0, 1), rated(ad(3, allDay, 4, 1), 5), rated(ad(4, allDay, 6, 1), 4.9), rated(ad(5, allDay, 0, 1), 1)];
  assert.deepEqual(sortItems(stars, 'rep', null, now).map((s) => s.id), [4, 1, 3, 5, 2], 'melhor reputação: nível, quantidade de avaliações boas e média, nessa ordem');
  const part = { ...allDay, fromMin: 14 * 60, toMin: 16 * 60 };
  assert.deepEqual(order([ad(1, allDay, 50, 1), ad(2, part, 45, 90)]), [2, 1], 'na mesma faixa, dia todo perde para um horário de verdade');
  assert.deepEqual(order([ad(1, allDay, 50, 90), ad(2, part, 9, 1)]), [1, 2], 'mas a faixa continua valendo mais');

  // Titles of the two groups, and stripes that start again in each.
  const { listRows } = await import('../renderer/src/web/services/services-view.ts');
  const shown = recommended([ad(1, allDay, 50, 1), ad(2, allDay, 0, 1), ad(3, never, 9, 1)], now);
  assert.deepEqual(listRows(shown, now, true).map((r) => [r.s.id, r.group, r.striped]), [[1, { open: true, count: 2 }, true], [2, null, false], [3, { open: false, count: 1 }, true]]);
  assert.deepEqual(listRows(shown, now, false).map((r) => [r.group, r.striped]), [[null, true], [null, false], [null, true]]);
  assert.deepEqual(listRows([], now, true), []);
});

await test('busca: por palavras, em qualquer ordem, na categoria e nos detalhes', async () => {
  const { NO_FILTER, filterItems, playersNamed } = await import('../renderer/src/web/services/services-view.ts');
  const { PT_BR } = await import('../renderer/src/web/i18n/pt-BR.ts');
  const ad = (id, type, title, details = '') => ({ id, kind: 'service', type, title, details, needs: '', character: 'Brasa', owner: { id: '1', name: 'dono' }, rep: { tier: 'none' }, schedule: null });
  const ads = [ad(1, 'boss', 'Arbiter of Ash', 'carry completo'), ad(2, 'boss', 'Simulacrum'), ad(3, 'craft', 'Arco com mods bons'), ad(4, 'ascendancy', '4ª Ascensão (Trial of the Sekhemas)')];
  const ids = (query) => filterItems(ads, { ...NO_FILTER, query }, 0, null, (s) => PT_BR['svc.type.' + s.type]).map((s) => s.id);
  assert.deepEqual([ids('chefes'), ids('craft'), ids('arbiter carry'), ids('ash arbiter'), ids('sekhemas 4'), ids('ascensao')], [[1, 2], [3], [1], [1], [4], [4]]);
  assert.deepEqual([ids('arbiter craft'), ids('  ')], [[], [1, 2, 3, 4]]);
  assert.deepEqual(playersNamed(ads, 'arbiter'), [], 'as sugestões de jogador continuam só pelos nomes');
});

await test('meus anúncios: o que saiu do ar fica no PC para publicar de novo', async () => {
  const { notePast, offAir, readPast } = await import('../renderer/src/web/services/services-past.ts');
  const ad = (id, title, o = {}) => ({ id, kind: 'service', type: 'boss', title, amount: 2, currency: 'divine', qty: null, minQty: null, eta: '30m', needs: 'chaves', schedule: SCHED, details: 'x', character: 'Brasa', league: 'Standard', expiresAt: 1, ...o });
  const titles = (l) => l.map((a) => a.title);
  let past = notePast([], '7', [ad(1, 'Arbiter'), ad(2, 'Xesht')]);
  assert.deepEqual(titles(offAir(past, '7', [ad(1, 'Arbiter'), ad(2, 'Xesht')])), [], 'no ar não aparece');
  assert.deepEqual(titles(offAir(past, '7', [ad(2, 'Xesht')])), ['Arbiter']);
  assert.deepEqual(offAir(past, '7', []).map((a) => [a.amount, a.eta, a.needs, a.schedule, a.character])[0], [2, '30m', 'chaves', SCHED, 'Brasa'], 'guarda os campos da janela');
  assert.deepEqual(offAir(past, '8', []), [], 'de outra conta não aparece');
  // Posted again with another price: the new one takes its place.
  past = notePast(past, '7', [ad(9, 'Arbiter', { amount: 3 })]);
  assert.deepEqual([titles(offAir(past, '7', [ad(9, 'Arbiter')])), past.find((a) => a.title === 'Arbiter').amount], [['Xesht'], 3]);
  past = notePast(past, '7', Array.from({ length: 20 }, (_, i) => ad(100 + i, 'T' + i)));
  assert.deepEqual([past.length, offAir(past, '7', []).length], [12, 6]);
  assert.deepEqual(readPast(JSON.stringify(past)), past);
  assert.deepEqual([readPast(null), readPast('{'), readPast('{"a":1}'), readPast('[null,{"id":1}]')], [[], [], [], []]);
});

await test('horário: passa da meia-noite e aparece no fuso de quem olha', async () => {
  const { inHours, toViewer } = await import('../renderer/src/web/services/services-view.ts');
  // Monday to Friday, 19:00 to 01:00, in UTC-3.
  const night = { days: 62, fromMin: 1140, toMin: 60, tz: -180 };
  // December 2026: the 25th is a Friday. Hour in UTC-3.
  const at = (day, hour, min) => inHours(night, Date.UTC(2026, 11, day, hour + 3, min));
  assert.deepEqual([at(25, 18, 59), at(25, 19, 0), at(26, 0, 30), at(26, 1, 1)], [false, true, true, false], 'sexta à noite vai até a madrugada de sábado');
  assert.deepEqual([at(28, 0, 30), at(28, 19, 0)], [false, true], 'domingo não tem horário: a madrugada de segunda está fora');
  const from = process.env.TZ;
  const seen = (tz) => {
    process.env.TZ = tz;
    return toViewer(night, Date.UTC(2026, 11, 25));
  };
  try {
    assert.deepEqual(seen('America/Sao_Paulo'), { days: 62, fromMin: 19 * 60, toMin: 60 });
    assert.deepEqual(seen('Africa/Lagos'), { days: 62, fromMin: 23 * 60, toMin: 5 * 60 }, 'UTC+1: 23:00 às 05:00');
    assert.deepEqual(seen('Asia/Tokyo'), { days: 62 << 1, fromMin: 7 * 60, toMin: 13 * 60 }, 'UTC+9: já é o dia seguinte');
  } finally {
    if (from === undefined) delete process.env.TZ;
    else process.env.TZ = from;
  }
});

await test('filtros: jogador, nível e preço', async () => {
  const { NO_FILTER, filterItems, playersNamed, tierCounts } = await import('../renderer/src/web/services/services-view.ts');
  const now = Date.UTC(2026, 11, 23, 15, 0);
  const rates = { divine: 1, exalted: 1 / 300, chaos: 1 / 25, mirror: 2000 };
  const item = (id, owner, tier, amount, currency) => ({ id, type: 'boss', title: 'Chefe', character: owner.char, owner: { id: owner.id, name: owner.name }, rep: { tier }, amount, currency, schedule: null });
  const bruna = { id: '7', char: 'BrasaViva', name: 'bruna' };
  const alt = { ...bruna, char: 'OutroNome' };
  const caio = { id: '8', char: 'Brasão', name: 'caio' };
  const items = [item(1, bruna, 'gold', 2, 'divine'), item(2, alt, 'gold', 700, 'exalted'), item(3, caio, 'none', 40, 'chaos'), item(4, caio, 'none', 1, 'mirror')];
  const ids = (f, r = rates) => filterItems(items, { ...NO_FILTER, ...f }, now, r).map((s) => s.id);

  assert.deepEqual(ids({ player: { id: '7', name: 'BrasaViva' } }), [1, 2], 'todos os personagens da mesma pessoa');
  assert.deepEqual(ids({ player: { id: '7', name: 'BrasaViva' }, query: 'outro' }), [2]);
  assert.deepEqual(ids({ tiers: ['gold'] }), [1, 2]);
  assert.deepEqual(ids({ tiers: ['gold', 'none'] }), [1, 2, 3, 4]);
  assert.deepEqual(ids({ max: 2, currency: 'divine' }), [1, 3], '700 Exalted passam de 2 Divine; 40 Chaos não');
  assert.deepEqual(ids({ max: 600, currency: 'exalted' }), [1, 3], 'o valor exato entra');
  assert.deepEqual(ids({ max: 0, currency: 'divine' }), [1, 2, 3, 4], 'sem valor não filtra');
  assert.deepEqual(ids({ max: 1000, currency: 'exalted' }, null), [2], 'sem cotação só vale a mesma moeda');

  assert.deepEqual(tierCounts(items, { ...NO_FILTER, tiers: ['gold'], max: 2 }, now, rates), { platinum: 0, gold: 1, silver: 0, bronze: 0, none: 1 }, 'conta com os outros filtros, sem o próprio nível');
  assert.deepEqual(playersNamed(items, ' BRAS ').map((p) => [p.id, p.name, p.count]), [['7', 'BrasaViva', 2], ['8', 'Brasão', 2]]);
  assert.deepEqual(playersNamed(items, 'bruna').map((p) => p.id), ['7'], 'acha também pelo nome do Discord');
  assert.deepEqual([playersNamed(items, 'chefe'), playersNamed(items, ' ')], [[], []]);
});

await test('histórico: as estrelas aparecem aos 15 minutos sem ler a lista de novo', async () => {
  const { ratable, tooSoon } = await import('../renderer/src/web/services/services-view.ts');
  const MIN = 60 * 1000;
  const r = { createdAt: 1e12, canVouch: false, vouched: false };
  const at = (min, o = {}) => ratable({ ...r, ...o }, r.createdAt + min * MIN);
  assert.deepEqual([tooSoon(r, r.createdAt + 14 * MIN), at(14)], [true, false]);
  assert.deepEqual([tooSoon(r, r.createdAt + 15 * MIN), at(15)], [false, true]);
  assert.equal(at(15, { vouched: true }), false);
  assert.equal(at(14 * 24 * 60 + 1), false);
  assert.equal(at(1, { canVouch: true }), true);
  assert.equal(at(15, { ratedSeller: true }), false, 'já avaliou esse vendedor em outro pedido');
});

await test('menos de um minuto: o tempo combina com a frase em volta', async () => {
  const { span } = await import('../renderer/src/web/services/services-view.ts');
  const { PT_BR } = await import('../renderer/src/web/i18n/pt-BR.ts');
  const { EN } = await import('../renderer/src/web/i18n/en.ts');
  const say = (dict, ms) => {
    const t = (key, params = {}) => dict[key].replace(/\{(\w+)\}/g, (_, name) => params[name]);
    return ['svc.ago', 'svc.expires', 'svc.vouch.wait'].map((key) => t(key, { t: span({ t }, ms) }));
  };
  // It used to read "há agora" and "now ago".
  assert.deepEqual(say(PT_BR, 59_000), ['há instantes', 'expira em instantes', 'Avalie daqui a instantes']);
  assert.deepEqual(say(EN, 59_000), ['moments ago', 'expires in moments', 'Rate in moments']);
  assert.deepEqual(say(PT_BR, 60_000), ['há 1 min', 'expira em 1 min', 'Avalie daqui a 1 min']);
});

await test('avaliação: poucas notas ruins não ficam iguais a nenhuma', async () => {
  const { repText } = await import('../renderer/src/web/services/services-view.ts');
  const { PT_BR } = await import('../renderer/src/web/i18n/pt-BR.ts');
  // As the app does: ".one" is the text for one.
  const t = (key, { n } = {}) => (PT_BR[n === 1 ? key + '.one' : key] ?? PT_BR[key]).replace('{n}', n);
  const say = (rep) => repText({ t }, m.cleanRep(rep));
  assert.deepEqual([say({ count: 0, average: null, total: 1 }), say({ count: 0, average: null, total: 2 })], ['1 avaliação, ainda sem média', '2 avaliações, ainda sem média']);
  assert.deepEqual([say({ count: 0, average: 1, total: 6 }), say({ count: 1, average: null, total: 2 }), say({ count: 5, average: 4.8, total: 5 })], ['0 avaliações boas', '1 avaliação boa', '5 avaliações boas']);
  assert.deepEqual([say({ count: 0, average: null, total: 0 }), say({ count: 0, average: null })], ['Sem avaliação', 'Sem avaliação'], 'sem nota nenhuma, ou um servidor antigo que não diz');
});

await test('lista grande do servidor cabe, e resposta sem fim continua recusada', async () => {
  let body = '';
  const headers = { date: 'Thu, 24 Dec 2026 12:00:00 GMT' };
  const client = requireMain('services/services-client.cjs', { electron: { net: { fetch: async () => new Response(body, { headers }) }, session: {} }, real: ['services/services-model.cjs', 'app/read-capped.cjs'] });
  // The longest list, with every field full, in letters that take 3 bytes.
  const full = { id: 123456789, kind: 'service', type: 'ascendancy', title: '€'.repeat(60), needs: '€'.repeat(80), details: '€'.repeat(300), owner: { id: '1'.repeat(20), name: '€'.repeat(80) }, character: '€'.repeat(23), amount: 999999.99, currency: 'exalted', extra: 'x'.repeat(400) };
  body = JSON.stringify({ services: Array(100).fill(full) });
  assert.ok(body.length > 64 * 1024);
  assert.equal((await client.call('GET', '/v1/services')).services.length, 100);
  body = JSON.stringify({ x: 'x'.repeat(1024 * 1024) });
  await assert.rejects(client.call('GET', '/v1/services'), (e) => e.code === 'server');
});

await test('sair: sem resposta do servidor continua conectado e avisa; insistir sai só neste computador', async () => {
  let token = '';
  let answer = '';
  const login = requireMain('services/services-login.cjs', {
    electron: { app: {}, BrowserWindow: class {}, session: { fromPartition: () => ({ setPermissionRequestHandler() {}, clearStorageData: async () => {} }) } },
    real: ['services/services-model.cjs'],
    stubs: {
      'services/services-client.cjs': {
        BASE_URL: 'https://x.test',
        getToken: async () => token,
        clearToken: async () => (token = ''),
        call: async () => {
          if (answer) throw new m.ServiceError(answer);
          return { ok: true };
        },
      },
    },
  });
  const run = async (reply, anyway) => {
    token = 'T';
    answer = reply;
    const code = await login.logout(anyway).then(() => '', (e) => e.code);
    return [code, token];
  };
  assert.deepEqual(await run('', false), ['', '']);
  assert.deepEqual(await run('login', false), ['', ''], 'o servidor já tinha encerrado a sessão');
  for (const code of ['offline', 'busy', 'server']) {
    assert.deepEqual(await run(code, false), ['logout', 'T'], code);
    assert.deepEqual(await run(code, true), ['', ''], `${code}, de novo`);
  }
  assert.match(m.errorText('logout'), /só neste computador/);
});

await test('sair: só um segundo clique logo em seguida sai sem o servidor', async () => {
  class ConfigService {}
  class I18n {}
  const asked = [];
  const bridge = {
    services: {
      logout: async (anyway) => {
        asked.push(anyway);
        return anyway ? { ok: true, data: { loggedIn: false } } : { ok: false, code: 'logout', error: 'x' };
      },
    },
  };
  installTsHarness({ virtual: { '../background/bridge': { bridge }, '../background/config.service': { ConfigService }, '../i18n/i18n': { I18n } } });
  provide(ConfigService, {});
  provide(I18n, {});
  const { ServicesState } = await import('../renderer/src/web/services/services.state.ts');
  const state = new ServicesState();
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  try {
    await state.logout();
    clock += 10_000;
    await state.logout();
    await state.logout();
    clock += 3600_000;
    await state.logout();
  } finally {
    Date.now = realNow;
    state.stop();
  }
  assert.deepEqual(asked, [false, true, false, false]);
});

await test('avaliar não tira da mão os anúncios que estão na tela', async () => {
  const Module = require('node:module');
  const handlers = {};
  const copied = [];
  let asked = 0;
  let token = null;
  let recorded = 0;
  const service = { id: 1, kind: 'service', type: 'boss', expiresAt: Infinity };
  const stubs = {
    electron: { app: { getPath: () => '' }, ipcMain: { handle: (c, f) => (handlers[c] = f), on() {} }, clipboard: { writeText: (t) => copied.push(t) } },
    '../host-files/store.cjs': { JsonStore: class { read() { return null; } write() {} } },
    '../app/debug-log.cjs': { dlog() {} },
    '../app/shared.cjs': {},
    '../windowing/overlays.cjs': { send() {} },
    '../app/win32.cjs': {},
    '../trade/trade-ipc.cjs': {},
    '../anoints/anoints-ipc.cjs': {},
    './services-client.cjs': { call: async (method, p) => (p.startsWith('/v1/services?') && asked++, method === 'POST' && p === '/v1/requests' && recorded++, {}), getToken: async () => token, clockSkew: () => 0 },
    './services-login.cjs': { forgetOldLoginData() {} },
    './services-model.cjs': { ...m, cleanServices: () => ({ services: [service] }), cleanRequests: () => [], needDealQty: () => 0, whisperFor: () => '@Ana oi' },
  };
  const load = Module._load;
  Module._load = function (request, ...rest) {
    return stubs[request] ?? load.call(this, request, ...rest);
  };
  try {
    require('../main/src/services/services-ipc.cjs').registerServicesIpc();
  } finally {
    Module._load = load;
  }
  await handlers['services:list'](null, 'Standard', 'service', false);
  assert.equal((await handlers['services:vouch'](null, 5, 5, '')).ok, true);
  assert.deepEqual([(await handlers['services:request'](null, 1, 'copy')).ok, copied], [true, ['@Ana oi']]);
  await handlers['services:list'](null, 'Standard', 'service', false);
  assert.equal(asked, 2, 'a próxima lista vem do servidor, com a nota nova');

  await handlers['services:create'](null, { linkId: 1, kind: 'service', type: 'boss', title: 'Carrego Arbiter', amount: 1, currency: 'divine', eta: '30m', needs: '', days: 1, fromMin: 0, toMin: 60, tz: 0, details: '' });
  copied.length = 0;
  assert.deepEqual([(await handlers['services:request'](null, 1, 'copy')).ok, copied], [true, ['@Ana oi']], 'anunciar não apaga os anúncios que estão na tela');

  token = 'x';
  const buy = () => handlers['services:request'](null, 1, 'copy');
  await buy();
  await buy();
  assert.equal(recorded, 1, 'o mesmo pedido não vai duas vezes');
  await handlers['services:vouch'](null, 5, 5, '');
  await buy();
  assert.equal(recorded, 2, 'comprou de novo depois de avaliar: é outro pedido');
});

// Another copy of a module, with its own fakes (requireMain gives back the one already loaded).
function loadFresh(file, opts) {
  for (const f of [file, ...opts.real]) delete require.cache[require.resolve('../main/src/' + f)];
  return requireMain(file, opts);
}

await test('entrar: nada da página do Discord fica no computador', async () => {
  // Electron writes a "persist:" session to the disk and forgets the others when the app closes.
  const page = { onDisk: null, left: [] };
  const ses = {
    setPermissionRequestHandler() {},
    clearStorageData: async () => (page.left = []),
    cookies: { set: async (c) => void page.left.push(c.name) },
  };
  class BrowserWindow {
    constructor() {
      this.on = (ev, fn) => (this[ev] = fn);
      this.webContents = { setWindowOpenHandler() {}, on: (ev, fn) => (this[ev] = fn) };
    }
    removeMenu() {}
    isDestroyed() {
      return false;
    }
    close() {
      this.closed();
    }
    async loadURL() {
      page.left.push('sessão do Discord');
      this['did-navigate']({}, `${BASE}/oauth/done?state=abcdefgh12345678`);
    }
  }
  const user = { id: '42', name: 'eu' };
  let token = '';
  const { login } = loadFresh('services/services-login.cjs', {
    electron: { app: {}, BrowserWindow, session: { fromPartition: (name) => ((page.onDisk = name.startsWith('persist:')), ses) } },
    real: ['services/services-model.cjs'],
    stubs: {
      'app/shared.cjs': { mainWin: null },
      'services/services-client.cjs': { BASE_URL: BASE, setToken: async (t) => (token = t), call: async () => ({ token: 'A'.repeat(43), user }) },
    },
  });
  assert.deepEqual([(await login()).user, token], [user, 'A'.repeat(43)]);
  assert.deepEqual(page, { onDisk: false, left: [] });
});

await test('entrar sem internet: a janela fecha e avisa, em vez de ficar vazia', async () => {
  // Plays what the window hears; undefined = still open.
  const openAndHear = async (...events) => {
    class BrowserWindow {
      constructor() {
        this.on = (ev, fn) => (this[ev] = fn);
        this.webContents = { setWindowOpenHandler() {}, on: (ev, fn) => (this[ev] = fn) };
      }
      removeMenu() {}
      isDestroyed() {
        return false;
      }
      close() {
        this.closed();
      }
      async loadURL() {
        for (const [code, mainFrame] of events) this['did-fail-load']({}, code, '', 'x', mainFrame);
      }
    }
    const { login } = loadFresh('services/services-login.cjs', {
      electron: { app: {}, BrowserWindow, session: { fromPartition: () => ({ setPermissionRequestHandler() {}, clearStorageData: async () => {}, cookies: { set: async () => {} } }) } },
      real: ['services/services-model.cjs'],
      stubs: { 'app/shared.cjs': { mainWin: null }, 'services/services-client.cjs': { BASE_URL: BASE } },
    });
    return Promise.race([login().then(() => 'ok', (err) => err.code), new Promise((r) => setTimeout(r, 20))]);
  };
  assert.equal(await openAndHear([-106, true]), 'offline');
  assert.equal(await openAndHear([-3, true], [-106, false]), undefined, 'página trocada por outra, ou só uma imagem que faltou');
});

const offline = async () => {
  throw new m.ServiceError('offline');
};
// The error class of the handlers opened last: openServices loads the modules again.
const refuse = (code) => {
  throw new (require('../main/src/services/services-model.cjs').ServiceError)(code);
};
// Every line sent to the game chat.
const whispers = [];
// The Services handlers as the app opens them, with a folder of its own and a server that never answers (or answers with `call`).
function openServices(userData, account, call = offline, BrowserWindow = class {}) {
  const handlers = {};
  const electron = {
    app: { getPath: () => userData },
    BrowserWindow,
    session: { fromPartition: () => ({ setPermissionRequestHandler() {}, clearStorageData: async () => {}, cookies: { set: async () => {} } }) },
    ipcMain: { handle: (channel, fn) => (handlers[channel] = fn) },
  };
  loadFresh('services/services-ipc.cjs', {
    electron,
    real: ['services/services-login.cjs', 'services/services-model.cjs', 'services/vouch-reminders.cjs', 'host-files/store.cjs', 'app/lang.cjs'],
    stubs: {
      'app/shared.cjs': { mainWin: null },
      'trade/trade-ipc.cjs': { sendWhisper: async (line) => (whispers.push(line), 'sent') },
      'anoints/anoints-ipc.cjs': { bringGame: async () => true },
      'services/services-client.cjs': {
        BASE_URL: BASE,
        clockSkew: () => account.skew ?? 0,
        getToken: async () => account.token,
        setToken: async (t) => (account.token = t),
        clearToken: async () => (account.token = ''),
        call,
      },
    },
  }).registerServicesIpc();
  return handlers;
}

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-services-'));

await test('abrir o app apaga o que a tela de login antiga guardava, e só isso', async () => {
  const cookies = ['guia-servicos-login', 'guia-trade'].map((name) => path.join(userData, 'Partitions', name, 'Network', 'Cookies'));
  for (const file of cookies) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'x');
  }
  openServices(userData, { token: '' });
  // The app does not wait for the deletion.
  for (let i = 0; i < 200 && fs.existsSync(cookies[0]); i++) await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(cookies.map((file) => fs.existsSync(file)), [false, true]);
});

await test('botão Sair sem servidor: o primeiro clique avisa, o segundo sai neste computador', async () => {
  const account = { token: 'T' };
  const handlers = openServices(userData, account);
  const first = await handlers['services:logout']({});
  assert.deepEqual([first.ok, first.error, account.token], [false, m.errorText('logout'), 'T']);
  const second = await handlers['services:logout']({}, true);
  assert.deepEqual([second.ok, second.data?.loggedIn, account.token], [true, false, '']);
});

const listed = (id, character, o = {}) => ({ ...svc({ title: 'Carrego Arbiter', ...o }), id, character, owner: { id: String(id), name: character }, expiresAt: Date.now() + 60 * 60 * 1000 });

await test('relógio do PC adiantado: os seus anúncios acabam na hora certa, como na lista', async () => {
  const skew = -3 * 60 * 60 * 1000;
  const ad = { ...listed(1, 'AnaBoss'), expiresAt: Date.now() + skew + 2 * 60 * 60 * 1000 };
  const server = async (_method, p) => (p === '/v1/me' ? { loggedIn: true, user: { id: '1', name: 'Ana' }, links: [], services: [ad] } : { services: [ad] });
  const handlers = openServices(fs.mkdtempSync(path.join(userData, 'conta-')), { token: 'T', skew }, server);
  const list = (await handlers['services:list']({}, 'Standard', 'service', false)).data;
  const mine = (await handlers['services:me']({})).data;
  assert.deepEqual([list, mine].map((r) => Math.round((r.services[0].expiresAt - Date.now()) / 60_000)), [120, 120]);
});

await test('publicar não deu certo: os anúncios que estão na tela continuam respondendo', async () => {
  let refusal;
  let read = 0;
  const server = async (method) => {
    if (method === 'POST') refuse(refusal);
    return ++read, { services: [listed(1, 'AnaBoss')] };
  };
  const handlers = openServices(fs.mkdtempSync(path.join(userData, 'conta-')), { token: '' }, server);
  const list = () => handlers['services:list']({}, 'Standard', 'service', false);
  await list();
  for (refusal of ['offline', 'limit']) {
    assert.equal((await handlers['services:create']({}, svc())).code, refusal);
    whispers.length = 0;
    assert.deepEqual([(await handlers['services:request']({}, 1, 'whisper')).error, whispers.length], [undefined, 1], refusal);
  }
  await list();
  assert.equal(read, 2, 'a próxima lista vem do servidor: o anúncio pode ter entrado');
});

await test('comprar em quantidade: o sussurro vai para o vendedor da linha clicada, e a quantidade entra no pedido', async () => {
  const sale = (id, character, title) => listed(id, character, bulk({ title, amount: 0.5, minQty: 10 }));
  const saved = [];
  const server = async (method, route, { body } = {}) => {
    if (method === 'GET') return { services: [sale(1, 'CaioVende', 'Djinn Barya'), sale(2, 'AnaBoss', 'Heavy Belt')] };
    saved.push([route, body]);
    return { request: { id: 7, serviceId: body.serviceId, character: 'AnaBoss', title: 'Heavy Belt', qty: body.qty, createdAt: Date.now() } };
  };
  const handlers = openServices(fs.mkdtempSync(path.join(userData, 'conta-')), { token: 'T' }, server);
  await handlers['services:list']({}, 'Standard', 'sell', false);
  whispers.length = 0;
  assert.deepEqual((await handlers['services:request']({}, 2, 'whisper', 20)).data, { sent: true, copied: false, recorded: true });
  assert.deepEqual(whispers, ['@AnaBoss Olá, quero comprar 20x Heavy Belt por 10 Exalted (Guia do Exilado).']);
  assert.deepEqual(saved, [['/v1/requests', { serviceId: 2, qty: 20 }]]);
});

await test('anúncio que expirou com a lista aberta: o app não manda nem copia o sussurro', async () => {
  const HOUR = 60 * 60 * 1000;
  const account = { token: '' };
  const handlers = openServices(fs.mkdtempSync(path.join(userData, 'conta-')), account, async () => ({ services: [{ ...listed(1, 'AnaBoss'), expiresAt: Date.now() + 2 * HOUR }, { ...listed(2, 'BiaBoss'), expiresAt: Date.now() - 1000 }] }));
  const ask = async (id, mode) => (await handlers['services:request']({}, id, mode)).code;
  const expiry = async () => (await handlers['services:list']({}, 'Standard', 'service', true)).data.services.map((s) => Math.round((s.expiresAt - Date.now()) / HOUR));
  await expiry();
  whispers.length = 0;
  assert.deepEqual([await ask(2, 'whisper'), await ask(2, 'copy'), whispers.length], ['not_found', 'not_found', 0]);
  assert.deepEqual([await ask(1, 'whisper'), whispers.length], [undefined, 1]);
  // This computer is 5 hours ahead of the server: its ads must not look expired.
  account.skew = -5 * HOUR;
  assert.deepEqual([await expiry(), await ask(2, 'whisper')], [[7, 5], undefined], 'vale o relógio do servidor');
});

await test('já avaliou o vendedor: o histórico e os lembretes não pedem outra nota que o servidor recusaria', async () => {
  const HOUR = 60 * 60 * 1000;
  const createdAt = Date.now() - 2 * HOUR;
  // Brasa and Martelo are characters of the same seller: only the newer server says so.
  const answers = async ({ tells, rate, rated = true }) => {
    const sent = [];
    const requests = [[1, 'Brasa'], [2, 'Brasa'], [3, 'Martelo'], [4, 'Noturno']].map(([id, character]) => ({ id, character, title: 't', createdAt, canVouch: true, vouched: false }));
    const server = async (method, route, { body } = {}) => {
      sent.push(`${method} ${route}`);
      if (route === '/v1/me') return { user: { id: '1', name: 'Ana' } };
      if (method === 'POST') {
        requests.find((r) => r.id === body.requestId).vouched = true;
        if (tells) for (const r of requests.slice(0, 3)) Object.assign(r, { ratedSeller: rated, canVouch: !rated && !r.vouched });
      }
      return { requests: structuredClone(requests) };
    };
    const handlers = openServices(fs.mkdtempSync(path.join(userData, 'conta-')), { token: 'T' }, server);
    await handlers['services:me']({});
    await handlers['services:requests']({});
    const waiting = () => handlers['services:reminders']({}).map((r) => r.id).sort();
    assert.deepEqual(waiting(), [1, 2, 3, 4]);
    sent.length = 0;
    const reply = await handlers[rate]({}, 1, 5, '');
    await new Promise(setImmediate);
    return { waiting: waiting(), history: Array.isArray(reply.data) && reply.data.filter((r) => ratable(r, Date.now())).map((r) => r.id), sent };
  };
  const { ratable } = await import('../renderer/src/web/services/services-view.ts');
  const history = { rate: 'services:vouch' };
  const card = { rate: 'services:reminder-rate' };
  const both = ['POST /v1/vouches', 'GET /v1/requests'];
  assert.deepEqual(await answers({ tells: true, ...history }), { waiting: [4], history: [4], sent: both });
  assert.deepEqual(await answers({ tells: true, ...card }), { waiting: [4], history: false, sent: both });
  // The staff erased that rating: the server takes another one, and its answer wins over what this PC remembers.
  assert.deepEqual((await answers({ tells: true, rated: false, ...history })).history, [2, 3, 4]);
  // The server before this change: at least the same character is not asked about twice.
  assert.deepEqual(await answers({ tells: false, ...history }), { waiting: [3, 4], history: [3, 4], sent: both });
});

await test('"já avaliado" no cartão de lembrete: se foi outra compra do mesmo vendedor, dá para avaliar esta no dia seguinte', async () => {
  // The ratings went in on Discord. `server`: what the history says of the purchase still on the card.
  const nextDay = async (server) => {
    const purchase = { id: 1, character: 'Brasa', title: 't', createdAt: Date.now() - 2 * 60 * 60 * 1000, canVouch: true, vouched: false };
    const answers = async (method) => (method === 'POST' ? refuse('already') : { requests: [purchase] });
    const handlers = openServices(fs.mkdtempSync(path.join(userData, 'conta-')), { token: 'T' }, answers);
    const waiting = () => handlers['services:reminders']({}).length;
    await handlers['services:requests']({});
    assert.equal(waiting(), 1);
    Object.assign(purchase, server);
    assert.equal((await handlers['services:reminder-rate']({}, 1, 5, '')).code, 'already');
    assert.equal(waiting(), 0, 'o cartão recusado sai da tela');
    Object.assign(purchase, 'ratedSeller' in server && { ratedSeller: false });
    await handlers['services:requests']({});
    return waiting();
  };
  assert.equal(await nextDay({ ratedSeller: true }), 1, 'avaliou outro personagem do vendedor');
  assert.equal(await nextDay({ ratedSeller: true, vouched: true }), 0, 'avaliou esta mesma compra');
  assert.equal(await nextDay({}), 0, 'servidor antigo, que não diz por que recusou');
});

await test('a ação deu certo e só a leitura da conta depois dela falhou: não é erro, e tentar de novo não repete', async () => {
  class Discord {
    constructor() {
      this.on = (ev, fn) => (this[ev] = fn);
      this.webContents = { setWindowOpenHandler() {}, on: this.on };
    }
    removeMenu() {}
    isDestroyed = () => false;
    close() {
      this.closed();
    }
    async loadURL() {
      this['did-navigate']({}, `${BASE}/oauth/done?state=abcdefgh12345678`);
    }
  }
  const sent = [];
  let up = true;
  const server = async (method, route) => {
    if (!up || method === 'GET') return offline();
    sent.push(`${method} ${route}`);
    return route === '/oauth/claim' ? { token: 'T'.repeat(43), user: { id: '1', name: 'Ana' } } : {};
  };
  const account = { token: '' };
  const handlers = openServices(fs.mkdtempSync(path.join(userData, 'conta-')), account, server, Discord);
  const ad = { linkId: 1, kind: 'service', type: 'boss', title: 'Carrego Arbiter', amount: 1, currency: 'divine', eta: '30m', needs: '', days: 1, fromMin: 0, toMin: 60, tz: 0, details: '' };
  const actions = [['login'], ['add-link', 'Brasa', 'Ana#0001', 'Standard'], ['create', ad], ['renew', 5], ['remove', 5], ['remove-link', 1], ['vouch', 5, 5, '']];
  const run = async () => {
    const out = [];
    for (const [name, ...args] of actions) out.push([name, (await handlers[`services:${name}`]({}, ...args)).ok]);
    return out;
  };
  assert.deepEqual(await run(), actions.map(([name]) => [name, true]));
  const routes = ['POST /oauth/claim', 'POST /v1/links', 'POST /v1/services', 'POST /v1/services/5/renew', 'DELETE /v1/services/5', 'DELETE /v1/links/1', 'POST /v1/vouches'];
  assert.deepEqual(sent, routes, 'cada botão chama só o seu caminho');
  up = false;
  assert.deepEqual(await run(), actions.map(([name]) => [name, false]), 'a ação que não chegou ao servidor continua sendo erro');
});

await test('conta no computador: vale depois de reabrir, some quando o servidor recusa e fica quando ele só não responde', async () => {
  // As in Chromium: a cookie reaches the disk on a flush, and one with no expiry goes away with the app.
  const jar = { value: '', expires: 0, disk: '', broken: false };
  const cookies = {
    get: async () => (jar.value ? [{ value: jar.value }] : []),
    set: async (c) => {
      if (jar.broken) throw new Error('disk full');
      Object.assign(jar, { value: c.value, expires: c.expirationDate ?? 0 });
    },
    flushStore: async () => void (jar.disk = jar.expires * 1000 > Date.now() ? jar.value : ''),
  };
  const sent = [];
  let server;
  const open = () => {
    jar.value = jar.disk;
    const fetch = async (_url, { headers }) => (sent.push(headers.authorization ?? ''), server());
    const electron = { net: { fetch }, session: { fromPartition: () => ({ cookies, clearStorageData: async () => (jar.value = '') }) } };
    return loadFresh('services/services-client.cjs', { electron, real: ['services/services-model.cjs', 'app/read-capped.cjs'] });
  };
  const answers = (status, body) => (server = async () => new Response(JSON.stringify(body), { status }));
  const me = (client) => client.call('GET', '/v1/me', { auth: true }).then(() => 'ok', (e) => e.code);
  const [first, second] = ['A', 'B'].map((c) => c.repeat(43));
  answers(200, {});
  assert.deepEqual(await me(open()), 'login', 'sem conta: não chega a pedir');
  await open().setToken(first);
  let client = open();
  assert.deepEqual([await me(client), sent.splice(0)], ['ok', [`Bearer ${first}`]], 'depois de reabrir o app');
  for (const [status, body, code] of [[500, {}, 'server'], [429, { error: 'limit' }, 'limit'], [503, 'Cloudflare', 'server']]) {
    answers(status, body);
    assert.deepEqual([await me(client), jar.value], [code, first], `resposta ${status}: continua conectado`);
  }
  server = async () => {
    throw new Error('ERR_INTERNET_DISCONNECTED');
  };
  assert.deepEqual([await me(client), jar.value], ['offline', first], 'sem internet: continua conectado');
  // The refusal of the old session arrives after the player signed in again.
  server = async () => {
    await client.setToken(second);
    return new Response('{"error":"login"}', { status: 401 });
  };
  assert.deepEqual([await me(client), jar.value], ['login', second], 'recusa atrasada da sessão antiga não derruba a nova');
  answers(401, { error: 'login' });
  sent.length = 0;
  assert.deepEqual([await me(client), jar.value, await me(client), sent.length], ['login', '', 'login', 1], 'sessão recusada: sai e não pede de novo');
  assert.deepEqual([await me(open()), jar.value], ['login', ''], 'sessão recusada: não volta quando o app reabre');
  jar.disk = 'cookie estragado';
  client = open();
  sent.length = 0;
  assert.deepEqual([await me(client), sent], ['login', []], 'conta guardada estragada: nada dela vai para o servidor');
  jar.broken = true;
  await assert.rejects(client.setToken(first), /disk full/, 'não deu para guardar a conta: quem entrou fica sabendo');
});

fs.rmSync(userData, { recursive: true, force: true, maxRetries: 5 });

console.log(errors ? `\n${errors} de ${checked} teste(s) falharam.` : `serviços: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
