// Usage: npm run test:live-screen
// The buttons of the live search, on the screen and on the card over the game: one click is one request, every answer is
// said, and a button that would do nothing looks off.
import fs from 'node:fs';
import path from 'node:path';
import { mock } from 'node:test';
import { ROOT, collector, installTsHarness, provide, signal } from './fixtures/test-harness.mjs';
import { PT_BR } from '../renderer/src/web/i18n/pt-BR.ts';

const { ok, same, done } = collector('botões da busca ao vivo');
class ConfigService {}
class I18n {}
class GameTextService {}
class DestroyRef {}
const bridge = { live: {}, price: {}, files: {} };
const base = '../renderer/src/web/';
const angular = { DestroyRef, ElementRef: class ElementRef {} };
installTsHarness({
  virtual: {
    '../background/bridge': { bridge },
    '../background/config.service': { ConfigService },
    '../i18n/i18n': { I18n, TPipe: class {} },
    '../price-check/game-text.service': { GameTextService },
    '../price-check/trade/item-box.component': { ItemBoxComponent: class {} },
    '../ui/click-outside.directive': { ClickOutsideDirective: class {} },
    '../ui/busy.directive': { BusyDirective: class {} },
    '../ui/icon.component': { IconComponent: class {} },
    '../ui/overlay-hero.component': { OverlayHeroComponent: class {} },
    '../ui/progress-ring.component': { ProgressRingComponent: class {} },
    '../ui/resize-grip.component': { ResizeGripComponent: class {} },
    '@angular/common': { NgTemplateOutlet: class {} },
    './live-tip': { liveTip: (row) => (row?.item ? { name: row.name } : null) },
  },
});
Object.assign(globalThis.__harnessModules['@angular/core'], angular, { afterRenderEffect: () => undefined, AfterViewInit: 0, OnDestroy: 0 });
const mouse = { move: null };
globalThis.window = { addEventListener: (_n, fn) => (mouse.move = fn), removeEventListener: () => undefined };
globalThis.document = { body: { classList: { add: () => undefined } } };
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 0, 1) });
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

provide(ConfigService, { config: signal({ live: { pinned: false, sound: true, card: true }, hotkeys: { liveSearch: 'Alt+L' } }), patch: () => undefined });
provide(I18n, { t: (k) => PT_BR[k] ?? `!!${k}`, locale: () => 'pt-BR' });
provide(GameTextService, { keepReady: () => undefined });
provide(DestroyRef, { onDestroy: () => undefined });
provide(angular.ElementRef, { nativeElement: {} });

const good = (data) => ({ ok: true, data });
const bad = (error) => ({ ok: false, error });
const asked = [];
let pending = [];
// Every request waits for `answer`, as over the network.
const later = (name) => (...args) => new Promise((resolve) => {
  asked.push([name, ...args]);
  pending.push(resolve);
});
const answer = async (r) => {
  const [first, ...rest] = pending;
  pending = rest;
  first?.(r);
  await settle();
};
const STATE = { searches: [], found: [], max: 10, maxSaved: 30, runMs: 3600000, warnMs: 120000 };
let toCard;
Object.assign(bridge.live, {
  onState: () => () => undefined,
  onCard: (fn) => ((toCard = fn), () => undefined),
  state: async () => good(STATE),
  tip: (...a) => void asked.push(['tip', ...a]),
  size: () => undefined,
});
for (const name of ['travel', 'whisper', 'renew', 'remove', 'start', 'stop', 'startAll', 'addLink', 'clearFound']) bridge.live[name] = later(name);
let signedIn = true;
bridge.price.authStatus = async () => good({ loggedIn: signedIn });
const requests = () => asked.filter(([n]) => n !== 'tip');
const reset = () => {
  asked.length = 0;
  pending = [];
};

const row = (key, extra = {}) => ({ key, searchId: 's1', name: key, item: {}, canTravel: true, canWhisper: true, at: Date.now(), tokenExp: Date.now() + 300000, ...extra });
const A = row('a');
const B = row('b');
const REFUSED = PT_BR['live.sent.travelNo'];

// ---------- How long the site's limit still holds a search ----------
{
  const { heldText } = await import(base + 'live-search/live-view.ts');
  const now = 1_000_000;
  const held = (status, ms) => heldText({ status, heldUntil: ms && now + ms }, now);
  same([held('live', 45_000), held('retrying', 720_000)], ['45 s', '12 min'], 'busca segurada pelo limite: diz quanto falta');
  same([held('paused', 45_000), held('live', 0), held('live', -1000)], ['', '', ''], 'busca pausada ou sem espera: não diz nada');
}

// ---------- The screen ----------
{
  const { LiveSearchComponent } = await import(base + 'live-search/live-search.component.ts');
  const c = new LiveSearchComponent();
  await settle();
  for (const [name, said] of [['travel', 'live.sent.travel'], ['whisper', 'live.sent.whisper']]) {
    reset();
    void c[name](A);
    void c[name](A);
    void c[name](B);
    same([requests(), c.busy()], [[[name, 'a']], 'a'], `tela, ${name}: clicar várias vezes faz um pedido só`);
    await answer(good({ success: true }));
    same([c.note(), c.busy()], [{ key: 'a', text: PT_BR[said], bad: false }, ''], `tela, ${name}: diz que foi, na linha do anúncio`);
    void c[name](B);
    await answer(bad('O anúncio expirou.'));
    same([c.note(), c.busy()], [{ key: 'b', text: 'O anúncio expirou.', bad: true }, ''], `tela, ${name}: diz o motivo quando não vai, e o botão volta`);
    mock.timers.tick(3100);
    same(c.note(), null, `tela, ${name}: o aviso some sozinho`);
  }
  void c.travel(A);
  await answer(good({ success: false }));
  same(c.note(), { key: 'a', text: REFUSED, bad: true }, 'tela: o site não aceitou a viagem e o app avisa');
  // The login ended while a listing was on screen: the Sign in button has to come back.
  signedIn = false;
  void c.travel(A);
  await answer(bad('O site de trade pediu login.'));
  await settle();
  same(c.auth(), { loggedIn: false }, 'tela: viagem recusada relê o login');
  signedIn = true;

  const search = { id: 's1', status: 'live', expiresAt: Date.now() + 3600000 };
  const next = { ...STATE, searches: [search] };
  for (const [run, name] of [[() => c.renew(search), 'renew'], [() => c.toggle(search), 'stop'], [() => c.toggle({ ...search, status: 'paused' }), 'start'], [() => c.startAll(), 'startAll']]) {
    reset();
    void run();
    void run();
    same(requests().map((x) => x[0]), [name], `tela, ${name}: dois cliques, um pedido`);
    await answer(good(next));
    same([c.st().searches.length, c.busy()], [1, ''], `tela, ${name}: mostra o estado novo`);
    void run();
    await answer(bad('Limite de buscas ligadas.'));
    same([c.note()?.text, c.note()?.bad, c.busy()], ['Limite de buscas ligadas.', true, ''], `tela, ${name}: mostra o motivo quando falha`);
    c.st.set(STATE);
  }

  reset();
  c.url.set('  ');
  await c.add();
  same(requests(), [], 'tela, acompanhar: sem link não pede nada');
  c.url.set(' https://exemplo/busca ');
  c.name.set(' Meu cinto ');
  void c.add();
  void c.add();
  same(requests(), [['addLink', 'https://exemplo/busca', 'Meu cinto']], 'tela, acompanhar: um pedido, sem os espaços');
  await answer(bad('Link de outra coisa.'));
  same([c.error(), c.url()], ['Link de outra coisa.', ' https://exemplo/busca '], 'tela, acompanhar: link recusado fica no campo, com o motivo');
  void c.add();
  await answer(good(next));
  same([c.error(), c.url(), c.name(), c.st().searches.length], ['', '', '', 1], 'tela, acompanhar: deu certo, os campos limpam e a busca aparece');
}

// ---------- The card over the game ----------
{
  const { LiveCardComponent } = await import(base + 'live-search/live-card.component.ts');
  const c = new LiveCardComponent();
  const card = (rows, extra = {}) => ({ rows, more: 0, panel: false, warnings: [], searches: [], ding: false, sound: false, volume: 0, ...extra });
  const at = (x = 100, y = 100) => ({ screenX: x, screenY: y });
  // The note goes after 2.5 s and the lines move again.
  const calm = () => [3000, 1000].forEach((ms) => mock.timers.tick(ms));
  mouse.move(at());
  toCard(card([A, B]));
  calm();

  reset();
  c.travel(A, at());
  c.travel(A, at());
  c.travel(B, at());
  same([requests(), c.busy()], [[['travel', 'a']], 'a'], 'card: clicar várias vezes faz um pedido só');
  await answer(good({ success: true }));
  same([c.note(), c.busy()], [null, ''], 'card: a viagem foi aceita, sem aviso (o jogo já está levando)');
  c.travel(A, at());
  await answer(good({ success: false }));
  same([c.note(), c.busy()], [{ key: 'a', text: REFUSED }, ''], 'card: o site não aceitou a viagem e o card avisa, como a tela');
  calm();
  same(c.note(), null, 'card: o aviso some sozinho');
  c.whisper(B, at());
  await answer(bad('Abra o jogo para sussurrar.'));
  same(c.note(), { key: 'b', text: 'Abra o jogo para sussurrar.' }, 'card: o sussurro não foi e o motivo aparece');
  calm();
  for (const name of ['renew', 'stop']) {
    c[name]('s1', at());
    await answer(bad('Limite.'));
    same(c.note(), { key: 's1', text: 'Limite.' }, `card, ${name}: o motivo aparece`);
    calm();
  }

  // A new listing pushes the old one down while the mouse is about to click.
  reset();
  c.hover(A, { currentTarget: { getBoundingClientRect: () => ({ top: 40 }) } });
  same(asked.at(-1), ['tip', { name: 'a' }, 40], 'card: o mouse no item abre a caixa dele');
  const NEW = row('novo');
  toCard(card([NEW, A, B]));
  same(asked.at(-1), ['tip', null, 0], 'card: a lista andou e a caixa do item antigo fecha');
  c.travel(NEW, at());
  mock.timers.tick(100);
  c.travel(NEW, at(300, 300));
  mock.timers.tick(200);
  c.travel(NEW, at(102, 101));
  same(requests(), [], 'card: clique que ia no item de antes não viaja para o que entrou no lugar');
  c.travel(NEW, at(140, 100));
  same(requests(), [['travel', 'novo']], 'card: mexeu o mouse até o item novo e clicou, viaja');
  await answer(good({ success: true }));
  reset();
  calm();
  toCard(card([NEW, A, B]));
  c.travel(A, at());
  same(requests(), [['travel', 'a']], 'card: atualizou sem mudar a lista, o clique vale na hora');
  await answer(good({ success: true }));
}

// ---------- A button that a request in progress turns off has to look off ----------
for (const name of ['live-search', 'live-card']) {
  const dir = path.join(ROOT, 'renderer/src/web/live-search');
  const code = fs.readFileSync(path.join(dir, `${name}.component.ts`), 'utf8');
  const guarded = [...code.matchAll(/protected (?:async )?(\w+)\([^)]*\): (?:Promise<void>|void) \{\r?\n(?:[^\n]*\n)?[^\n]*(?:if \([^\n]*this\.busy\(\)\)|this\.run\()/g)].map((m) => m[1]);
  ok(guarded.length >= 4, `${name}: achou os botões que esperam (${guarded.join(', ')})`);
  const html = fs.readFileSync(path.join(dir, `${name}.component.html`), 'utf8');
  const wrong = [...html.matchAll(/<button\b[^]*?\(click\)="(\w+)\([^]*?>/g)].filter(([tag, fn]) => guarded.includes(fn) && !/\[disabled\]="!!busy\(\)/.test(tag)).map((m) => m[1]);
  same(wrong, [], `${name}: enquanto um pedido está indo, todo botão que não vai responder aparece desligado`);
}
done();
