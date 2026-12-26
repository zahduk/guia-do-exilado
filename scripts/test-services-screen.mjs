// Usage: npm run test:services-screen
// Services screen: how long a message stays, signing out when the server does not answer, and the "new listing" window.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import { parseTemplate } from '@angular/compiler';
import { useAngularSignals } from './fixtures/angular-signals.mjs';
import { collector, installTsHarness, provide } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('tela de Serviços');
const { errorText } = createRequire(import.meta.url)('../main/src/services/services-model.cjs');

class ConfigService {}
class I18n {}
const ME = { loggedIn: true, services: [], links: [] };
// The server answers only while `up`; "anyway" signs out here without it.
const server = { up: true, loggedIn: true, asked: [], links: [], published: [], slow: null };
// `lost`: the action works, but the account could not be read right after it.
const after = () => ({ ok: true, data: server.lost ? null : ME });
const bridge = {
  isElectron: true,
  services: {
    me: async () => (await server.slow, server.up ? { ok: true, data: { ...ME, loggedIn: server.loggedIn, links: server.links } } : { ok: false, code: 'offline', error: errorText('offline') }),
    login: async () => ((server.loggedIn = true), after()),
    list: async () => ({ ok: true, data: { services: [{ id: 1 }] } }),
    requests: async () => ({ ok: true, data: [] }),
    renew: async () => after(),
    addLink: async () => after(),
    remove: async () => after(),
    removeLink: async () => after(),
    vouch: async () => after(),
    request: async (_id, _mode, qty) => (server.whispers.push(qty), { ok: true, data: { sent: true } }),
    create: async (draft) => {
      server.published.push(draft);
      await server.slow;
      return server.up || server.lost ? after() : { ok: false, code: 'offline', error: errorText('offline') };
    },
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
installTsHarness({ virtual: { '../background/config.service': { ConfigService }, '../background/bridge': { bridge }, '../i18n/i18n': { I18n, TPipe: null } } });
const { flush, signal } = useAngularSignals();
class ElementRef {}
Object.assign(globalThis.__harnessModules['@angular/core'], { ElementRef, HostListener: null, Directive: null, Injector: null, afterNextRender: () => undefined, model: () => null });
provide(ConfigService, { config: () => ({ price: { league: '' } }) });
provide(I18n, { t: (k) => k });
provide(ElementRef, {});
const { ServicesState } = await import('../renderer/src/web/services/services.state.ts');
const { ServicesCreateComponent } = await import('../renderer/src/web/services/services-create.component.ts');
const { PT_BR } = await import('../renderer/src/web/i18n/pt-BR.ts');
const { EN } = await import('../renderer/src/web/i18n/en.ts');
const { ServicesMarketComponent } = await import('../renderer/src/web/services/services-market.component.ts');
const { ServicesChoices } = await import('../renderer/src/web/services/services-table.ts');
const { ServicesRequestsComponent } = await import('../renderer/src/web/services/services-requests.component.ts');
const { VouchRemindersService } = await import('../renderer/src/web/services/vouch-reminders.service.ts');

// A clock the test moves by hand.
mock.timers.enable({ apis: ['setTimeout'] });
const pass = (seconds) => mock.timers.tick(seconds * 1000);

// `up`: the server answers while the tab opens.
async function open(up = true) {
  Object.assign(server, { up, loggedIn: true, asked: [], links: [], published: [], slow: null, lost: false });
  const state = new ServicesState();
  await state.start();
  state.stop();
  await new Promise(setImmediate);
  return state;
}

// --- Messages
{
  const state = await open();
  const read = (...seconds) => seconds.map((s) => (pass(s), !!state.note()));
  state.flash('mine', 'Anúncio renovado.', false);
  same(read(3, 2), [true, false], 'aviso curto some em poucos segundos');
  const long = errorText('logout');
  state.flash('logout', long, true);
  // Even a player who reads fast (20 letters a second) gets to the end.
  same(read(long.length / 20, 20), [true, false], `aviso de ${long.length} letras fica o tempo de ler, e depois some`);
  state.flash('mine', long, true);
  pass(1);
  state.flash('mine', 'Anúncio renovado.', false);
  same(read(3, 2), [true, false], 'aviso curto depois de um longo não herda o tempo dele');
  state.flash('mine', 'Anúncio renovado.', false);
  pass(1);
  state.flash('logout', long, true);
  same(read(5), [true], 'aviso longo depois de um curto: o tempo do curto não apaga o longo');
}

// --- Signing out
{
  const state = await open();
  same([await state.logout(), state.loggedIn(), state.note()], [true, false, null], 'servidor respondendo: sai no primeiro clique');
  same(server.asked.map(Boolean), [false], 'e só com a confirmação do servidor');
}

{
  // Regression: signing out with the server down said nothing, while the listings stayed up.
  const state = await open();
  await state.loadRequests();
  server.up = false;
  same(
    [await state.logout(), state.loggedIn(), state.note()?.key],
    [false, true, 'logout'],
    'servidor fora do ar: continua conectado, com o aviso no botão Sair',
  );
  same([await state.logout(), state.loggedIn(), state.requests()], [true, false, null], 'Sair outra vez sai só neste computador e limpa o histórico');
  await state.login();
  same([await state.logout(), state.loggedIn()], [false, true], 'conectou de novo: o primeiro clique volta a esperar o servidor');
  server.up = true;
  same([await state.logout(), state.loggedIn()], [true, false], 'servidor de volta: sai normalmente');
}

{
  const state = await open();
  const renewing = state.renew(1);
  same(await state.logout(), false, 'Sair espera a ação que está em andamento');
  await renewing;
  server.up = false;
  same([await state.logout(), state.loggedIn()], [false, true], 'e esse clique não conta como o segundo');
}

const html = (name) => fs.readFileSync(new URL(`../renderer/src/web/services/${name}.component.html`, import.meta.url), 'utf8');
const attr = (tag, name) => tag.split(`${name}="`)[1].split('"')[0];
// What Angular does with the text of a listener or of a binding.
const evaluate = (win, expression, $event) => new Function('win', '$event', '$any', `with (win) return ${expression};`)(win, $event, (v) => v);

// --- Server down when the tab opens
{
  // The part of the screen that its first @if shows.
  const shown = (name, state) => {
    const firstIf = (nodes) => nodes.map((n) => (n.branches ? n : firstIf(n.children ?? []))).find(Boolean);
    const part = firstIf(parseTemplate(html(name), name, {}).nodes).branches.find((b) => !b.expression || evaluate({ state, me: state.me, links: () => [] }, b.expression.source));
    return part.sourceSpan.toString();
  };
  const SCREENS = { 'services-mine': 'svc.login.title', 'services-requests': 'svc.requests.login', 'services-create': 'svc.new.login' };
  // Regression: a signed-in player was told to sign in with Discord.
  for (const [name, signIn] of Object.entries(SCREENS)) {
    const asking = shown(name, new ServicesState());
    same([asking.includes(signIn), asking.includes("'svc.loading'")], [false, true], `${name}: enquanto a conta não chega, diz que está carregando`);
    const state = await open(false);
    const down = shown(name, state);
    same([down.includes(signIn), down.includes('state.meError()'), state.meError?.()], [false, true, errorText('offline')], `${name}: servidor fora do ar mostra o motivo, e não o convite para entrar`);
    server.up = true;
    await evaluate({ state }, attr(/<button [^>]*>[^<]*'svc\.retry'/.exec(down)?.[0] ?? '(click)="0"', '(click)'));
    same([state.loggedIn(), shown(name, state) === down], [true, false], `${name}: Tentar de novo traz a conta de volta`);
    server.up = false;
    await state.refresh();
    same([state.loggedIn(), state.meError?.()], [true, ''], `${name}: servidor caiu depois: a conta continua na tela`);
    Object.assign(server, { up: true, loggedIn: false });
    await state.refresh();
    ok(shown(name, state).includes(signIn), `${name}: sessão encerrada de verdade mostra o convite para entrar`);
  }
}

// --- The action worked, but the account could not be read after it
{
  const state = await open();
  const now = Date.now();
  state.me.set({ ...ME, links: [{ id: 1 }, { id: 2 }], services: [{ id: 1, expiresAt: now + 1e6 }, { id: 2, expiresAt: now + 1e6 }] });
  state.requests.set([{ id: 1, vouched: false }, { id: 2, vouched: false }]);
  Object.assign(server, { up: false, lost: true });
  const ids = (list) => list.map((x) => x.id);
  same([await state.create({}), state.note(), state.loggedIn()], [true, { key: 'mine', text: 'svc.created', bad: false }, true], 'anúncio publicado: avisa que publicou, e a conta continua na tela');
  same([await state.remove(1), ids(state.me().services), ids(state.me().links)], [true, [2], [1, 2]], 'anúncio retirado sai da lista');
  same([await state.removeLink(1), ids(state.me().links), ids(state.me().services)], [true, [2], [2]], 'personagem retirado sai da lista');
  same([await state.vouch(1, 5, ''), state.requests()?.map((r) => r.vouched)], [true, [true, false]], 'avaliação enviada: aquele pedido não pede outra');
  Object.assign(server, { up: true, links: [{ id: 9 }] });
  await state.addLink('Brasa', 'Ana#0001', 'Standard');
  await new Promise(setImmediate);
  same(ids(state.me().links), [9], 'o app lê a conta outra vez, e o personagem ligado aparece');
}

{
  const state = await open();
  await state.logout();
  let answer;
  Object.assign(server, { up: false, lost: true, slow: new Promise((r) => (answer = r)) });
  await state.login();
  same(state.meAsked(), false, 'entrou, mas a conta não veio: a tela diz que está carregando, e não "entre com o Discord"');
  answer();
  await new Promise(setImmediate);
  same([state.meAsked(), state.me(), state.meError()], [true, null, errorText('offline')], 'se ela não vem de novo, mostra o motivo e o Tentar de novo');
  server.up = true;
  await state.refresh();
  same([state.loggedIn(), state.meError()], [true, ''], 'e o Tentar de novo traz a conta');
}

// --- "New listing" window, used through its own template
const page = html('services-create');

async function openCreate() {
  const state = await open();
  server.links = [{ id: 7, character: 'AnaBoss', league: 'Standard', verified: true }];
  await state.refresh();
  provide(ServicesState, state);
  const win = new ServicesCreateComponent();
  const closed = [];
  win.closed = { emit: (toMine) => closed.push(toMine) };
  flush();
  return { state, win, closed, run: (expression, $event) => evaluate(win, expression, $event) };
}

{
  // Regression: nobody could type in this window, because a listener that gives false makes Angular cancel the click on a field.
  const { closed, run } = await openCreate();
  const [back] = /<div class="scrim"[^>]*>/.exec(page);
  const press = (target) => run(attr(back, '(mousedown)'), { target, currentTarget: 'fundo' });
  const release = () => run(attr(back, '(click)'), {});
  same(press('campo') === false, false, 'criar anúncio: o clique num campo não é cancelado, e dá para digitar nele');
  release();
  same(closed, [], 'criar anúncio: selecionar o texto de um campo e soltar fora não fecha a janela');
  press('fundo');
  release();
  same(closed, [false], 'criar anúncio: clicar fora fecha a janela');
}

// Types letter by letter, as the browser in Portuguese does: a number field with "0." in it says it is empty, and a new bound value replaces the text.
const numberField = (typed) => (/^\d+(,\d*|\.\d+)?$/.test(typed) ? typed.replace(/,$/, '').replace(',', '.') : '');
function typeIn(run, label, text, source = page) {
  const [field] = /<input [^>]*>/.exec(source.slice(source.indexOf(label)));
  const number = attr(field, 'type') === 'number';
  const bound = () => run(attr(field, '[value]'));
  let shown = bound();
  let typed = '';
  for (const letter of text || ['']) {
    typed += letter;
    run(attr(field, '(input)'), { target: { value: number ? numberField(typed) : typed } });
    if (Object.is(bound(), shown)) continue;
    shown = bound();
    typed = Number.isNaN(shown) ? '' : String(shown);
  }
}

{
  const publish = async (kind, fields) => {
    const { win, run } = await openCreate();
    win.kind.set(kind);
    flush();
    win.title.set('Carrego Arbiter');
    for (const [label, text] of Object.entries(fields)) typeIn(run, label, text);
    await win.publish();
    return server.published.map((d) => (kind === 'sell' ? [d.amount, d.qty, d.minQty] : d.amount));
  };
  const price = (text) => publish('service', { 'svc.new.price': text });
  // Regression: "0.5" was published as 5, and 1.500 units as 500.
  for (const [text, want] of [['0.5', 0.5], ['0,5', 0.5], ['1.25', 1.25], ['1,25', 1.25], ['12', 12]]) same(await price(text), [want], `criar anúncio: preço ${text}`);
  for (const text of ['1.500', '1.5.0', '0', '', 'dez', '-1', '1e3']) same(await price(text), [], `criar anúncio: preço "${text}" não é publicado como outro número`);
  // The message must not show a number written in a way that the field refuses.
  for (const text of [PT_BR, EN]) {
    for (const [number] of text['svc.new.err.price'].matchAll(/\d[\d.,]*\d/g)) same(await price(number), [Number(number.replace(',', '.'))], `criar anúncio: "${number}" do aviso de preço é aceito`);
  }
  const sale = (qty, min) => publish('sell', { 'svc.new.price': '0.05', 'svc.new.qty.sell': qty, 'svc.new.min': min });
  same(await sale('1.500', '1,000'), [[0.05, 1500, 1000]], 'criar anúncio: quantidade com o separador de milhar');
  same(await sale('1500', '10'), [[0.05, 1500, 10]], 'criar anúncio: quantidade sem separador');
  for (const qty of ['1.5', '15.00', '0', 'mil']) same(await sale(qty, '1'), [], `criar anúncio: quantidade "${qty}" não é publicada como outro número`);
}

// --- Buying in bulk, through the ad's own detail
{
  const market = html('services-market');
  const box = market.slice(market.indexOf('class="neg"'));
  const ad = { id: 9, kind: 'sell', title: 'Waystone', amount: 2, currency: 'exalted', qty: 2000, minQty: 200 };
  const [whisper] = /<button class="btn small buy" \[disabled\][^>]*>/.exec(box);
  const [all] = /<button [^>]*>\{\{ 'svc\.deal\.all'/.exec(box);
  const buy = async (act) => {
    const state = await open();
    state.lists.set({ service: [], sell: [ad] });
    provide(ServicesState, state);
    provide(ServicesChoices, new ServicesChoices());
    const win = new ServicesMarketComponent();
    const run = (expression, $event) => evaluate(Object.assign(win, { s: ad }), expression, $event);
    win.toggle(ad);
    server.whispers = [];
    act(run);
    if (!run(attr(whisper, '[disabled]'))) run(attr(whisper, '(click)'), { stopPropagation() {} });
    return server.whispers;
  };
  const type = (text) => buy((run) => typeIn(run, 'class="neg"', text, box));
  // Regression: 1.500 whispered for 500.
  for (const [text, want] of [['1.500', 1500], ['1,500', 1500], ['1500', 1500], ['250', 250]]) same(await type(text), [want], `comprar em quantidade: ${text}`);
  for (const text of ['1.5', '2.001', '199', '0', '', 'mil', '1e3']) same(await type(text), [], `comprar em quantidade: "${text}" não vira outro número no sussurro`);
  same([await buy(() => {}), await buy((run) => run(attr(all, '(click)')))], [[200], [2000]], 'comprar em quantidade: começa no mínimo do anúncio, e o botão leva tudo');
}

for (const up of [true, false]) {
  // Regression: closed halfway, the ad went up (or was refused) without a word.
  const { state, win, closed, run } = await openCreate();
  win.title.set('Carrego Arbiter');
  let answer;
  server.up = up;
  server.slow = new Promise((r) => (answer = r));
  const publishing = win.publish();
  const [back] = /<div class="scrim"[^>]*>/.exec(page);
  const clickOut = () => {
    run(attr(back, '(mousedown)'), { target: 'fundo', currentTarget: 'fundo' });
    run(attr(back, '(click)'), {});
  };
  clickOut();
  win.close();
  win.escape();
  same(closed, [], 'criar anúncio: Cancelar, X, Esc e clicar fora esperam a resposta do que já foi enviado');
  const buttons = page.match(/<button [^>]*\(click\)="close\(\)"[^>]*>/g);
  same(buttons.map((b) => run(attr(b, '[disabled]'))), [true, true], 'criar anúncio: enquanto publica, X e Cancelar ficam apagados');
  answer();
  await publishing;
  if (up) same([closed, state.note()?.key], [[true], 'mine'], 'criar anúncio: publicou, vai para Meus anúncios com o aviso');
  else {
    same([closed, state.note()?.key, state.note()?.bad], [[], 'create', true], 'criar anúncio: não publicou, a janela fica com o motivo');
    win.close();
    same(closed, [false], 'criar anúncio: e volta a fechar no Cancelar');
  }
}

// --- History
{
  // Regression: a rating sent from the card left the open history asking to rate the same seller again.
  const state = await open();
  const cards = { rated: signal(new Set()) };
  provide(ServicesState, state);
  provide(VouchRemindersService, cards);
  let asked = 0;
  const { requests } = bridge.services;
  bridge.services.requests = async () => (asked++, requests());
  new ServicesRequestsComponent();
  flush();
  same(asked, 1, 'histórico: busca os pedidos ao abrir');
  cards.rated.set(new Set([1]));
  flush();
  same(asked, 2, 'histórico: nota enviada pelo cartão de lembrete busca de novo');
  await state.logout();
  cards.rated.set(new Set([1, 2]));
  flush();
  same(asked, 2, 'histórico: sem conta não busca');
  bridge.services.requests = requests;
}

done();
