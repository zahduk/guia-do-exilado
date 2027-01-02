// Usage: npm run test:obs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ObsServer } = require('../main/src/server/obs-server.cjs');
const WEB = path.resolve(import.meta.dirname, '../renderer/src/web');
const templates = () => fs.readdirSync(WEB, { recursive: true }).filter((f) => /\.(html|component\.ts)$/.test(f)).map((f) => ({ file: f.replaceAll('\\', '/'), text: fs.readFileSync(path.join(WEB, f), 'utf8') }));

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

const KEY = 'chave-de-teste-123';
const PORT = 47000 + Math.floor(Math.random() * 900);
const config = { obs: { enabled: true, key: KEY, port: PORT } };

function get(urlPath, { host = `127.0.0.1:${PORT}`, waitMs = 0 } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: urlPath, headers: { host } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      if (waitMs) setTimeout(() => (req.destroy(), resolve({ status: res.statusCode, body })), waitMs);
    });
    req.on('error', (err) => (err.code === 'ECONNRESET' ? null : reject(err)));
  });
}

const events = (body) =>
  body
    .split('\n\n')
    .filter((b) => b.startsWith('event:'))
    .map((b) => ({ event: /^event: (.*)$/m.exec(b)[1], data: JSON.parse(/^data: (.*)$/m.exec(b)[1]) }));

const appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-obs-'));
fs.writeFileSync(path.join(appDir, 'index.html'), '<html><head><base href="/"></head><body></body></html>');
for (const name of ['font.woff2', 'foto.jpg', 'leia.txt']) fs.writeFileSync(path.join(appDir, name), 'x');

const server = new ObsServer(() => config, () => {});
server.rendererDir = appDir;
server.start(PORT);
await new Promise((r) => setTimeout(r, 200));

await test('página do OBS sai sem chave e só reproduz as janelas gravadas', async () => {
  const r = await get('/');
  assert.equal(r.status, 200);
  assert.match(r.body, /rrweb\.Replayer/);
  assert.match(r.body, /'drop'/, 'sem o aviso de janela fechada');
  assert.doesNotMatch(r.body, /createElement\('iframe'\)|GDE_OBS_BUS|obs-api\/layer\//, 'sobrou a remontagem de telas');
});

await test('lousa: só o desenho vai para a live, a barra de ferramentas fica de fora', async () => {
  const r = await get('/');
  assert.match(r.body, /app-whiteboard \.wb-bar \{ display: none !important; \}/);
});

await test('na live só o campo marcado como privado vira asterisco; nome de conta é público', async () => {
  const file = path.resolve(import.meta.dirname, '../renderer/src/web/background/obs-app-view.service.ts');
  const [, body] = /export const maskPrivate = \(.*?\): string => (.*);/.exec(fs.readFileSync(file, 'utf8'));
  const mask = vm.runInNewContext(`(text, el) => ${body}`);
  const field = (inside) => ({ closest: (sel) => (sel === '[data-obs-private]' && inside ? {} : null) });
  assert.equal(mask('Minha tablet', null), 'Minha tablet');
  assert.equal(mask('Nome#1234', field(false)), 'Nome#1234');
  assert.equal(mask('senha', field(true)), '*****');
  const fields = templates().flatMap(({ text }) => text.match(/<(?:input|textarea)\b(?:"[^"]*"|[^">])*>/g) ?? []);
  assert.ok(fields.length > 50, 'não achou os campos');
  const password = (tag) => /type="password"/.test(tag);
  const hidden = (tag) => /data-obs-private/.test(tag);
  assert.deepEqual(fields.filter((tag) => password(tag) !== hidden(tag)), [], 'todo campo de senha leva data-obs-private, e só ele');
  const sent = [];
  ObsServer.prototype.publishApp.call({ clients: new Set([1]), broadcast: (t) => sent.push(t) }, 'main', '', { data: { textContent: 'Conta Lobo#4004' } });
  assert.match(sent[0], /Conta Lobo#4004/);
});

await test('mouse na live: realce, dica e balões são refeitos na página do OBS', async () => {
  const { body } = await get('/');
  assert.match(body, /classList\.add\(':hover'\)/);
  assert.match(body, /showPopover\(\)/);
  assert.match(body, /'\.obs-frame \{ display: block !important; \}'/, 'desenho da árvore não aparece');
  const shell = fs.readFileSync(path.resolve(import.meta.dirname, '../renderer/src/web/shell/shell.component.scss'), 'utf8');
  assert.doesNotMatch(shell, /\.side[^{]*:hover[^{]*\{|:not\(:hover\)/, 'menu voltou a abrir só com :hover');
});

await test('caixa do item de um pedido de compra nunca vai para a live', async () => {
  const read = (f) => fs.readFileSync(path.resolve(import.meta.dirname, '..', f), 'utf8');
  assert.match(read('renderer/src/web/trade-requests/requests-tip.ts'), /offStream: true/);
  assert.match(read('renderer/src/web/price-check/trade/price-tip.component.ts'), /@if \(t\.offStream\) \{\s*<app-item-box class="tip rr-block"/);
});

await test('o que a janela dos pedidos e a dica dela gravam é jogado fora, e a dica volta com um quadro inteiro', async () => {
  const { requireMain } = await import('./fixtures/test-harness.mjs');
  const heard = {};
  const asked = [];
  const published = [];
  const windowAt = (id) => ({
    id,
    webContents: { id, getURL: () => 'gde://price/index.html#/price-tip', on: () => undefined },
    isDestroyed: () => false,
    isVisible: () => true,
    isMinimized: () => false,
    getBounds: () => ({ x: 0, y: 0, width: 10, height: 10 }),
    getBackgroundColor: () => '',
    getNativeWindowHandle: () => id,
    on: () => undefined,
  });
  const [treq, tip, macros] = [windowAt(1), windowAt(2), windowAt(3)];
  const wins = [treq, tip];
  let ofRequests = false;
  let namesBuyer = false;
  const bounds = { x: 0, y: 0, width: 100, height: 100 };
  const nothing = () => undefined;
  class FakeServer {
    hasClients = true;
    start() {
      this.running = true;
    }
    stop = nothing;
    setScreen = nothing;
    setLayer = nothing;
    hideLayer = nothing;
    removeLayer = nothing;
    publishApp = (name, _base, event) => published.push(event.id);
  }
  const mirror = requireMain('server/obs-mirror.cjs', {
    electron: {
      app: { on: nothing },
      ipcMain: { on: (ch, fn) => (heard[ch] = fn), handle: nothing },
      BrowserWindow: { getAllWindows: () => wins, getFocusedWindow: () => null, fromWebContents: (c) => wins.find((w) => w.id === c.id), fromId: (id) => wins.find((w) => w.id === id) },
      screen: { getPrimaryDisplay: () => ({ bounds }), getDisplayMatching: () => ({ bounds }), getCursorScreenPoint: () => ({ x: 0, y: 0 }) },
    },
    real: ['server/obs-focus.cjs'],
    stubs: {
      'app/shared.cjs': { obs: null, config: { obs: { enabled: true, key: 'k', port: 47000 } }, treqWin: treq, priceTipWin: tip, macroWin: macros, mainWin: null, hudWin: null, widgetWins: {}, lastFg: { available: true, poeFocused: true }, dragTimer: null, resizing: false },
      'app/constants.cjs': { DRAG_MS: 16, RENDERER_DIR: 'C:/app', DEV_URL: '' },
      'server/obs-server.cjs': { ObsServer: FakeServer },
      'windowing/price-tip.cjs': { isTreqTip: (w) => w === tip && ofRequests },
      'windowing/macro-menu.cjs': { showsName: () => namesBuyer },
      'windowing/overlays.cjs': { send: (w, ch, on) => asked.push([w.id, ch, on]) },
    },
  });
  const tick = () => new Promise((r) => setTimeout(r, 260));
  const send = (win, id, type = 3) => heard['obs:app-event']({ sender: win.webContents }, { base: '', event: { id, type } });
  mirror.registerObsIpc();
  mirror.startObs();
  try {
    await tick();
    send(tip, 'quadro', 2);
    send(tip, 'item da Trade');
    send(treq, 'pedido');
    ofRequests = true;
    send(tip, 'dica do pedido');
    assert.deepEqual(published, ['quadro', 'item da Trade'], 'algo do pedido foi para a live');
    ofRequests = false;
    asked.length = 0;
    await tick();
    assert.deepEqual(asked, [[2, 'obs:app-view', true]], 'depois de perder mudanças a dica precisa de um quadro inteiro');
    // The macro menu writes the name of whoever whispered last in the place of {last}.
    wins.splice(0, 2, macros);
    published.length = 0;
    namesBuyer = true;
    await tick();
    send(macros, 'nome do comprador', 2);
    namesBuyer = false;
    await tick();
    send(macros, 'só comandos', 2);
    assert.deepEqual(published, ['só comandos'], 'o nome do comprador foi para a live no menu de macros');
  } finally {
    mirror.stopObsMirror();
  }
});

await test('dica e exemplo de um campo escondido nem saem do app', async () => {
  const { blankHints } = await import('../renderer/src/web/background/obs-css.ts');
  const secret = 'C:\\Users\\Fulano\\Client.txt';
  const page = { id: 1, attributes: { title: 'Ajuda' }, childNodes: [{ id: 2, attributes: { title: secret, class: 'st-item' }, childNodes: [{ id: 3, attributes: { placeholder: secret } }] }] };
  blankHints(page, (id) => id > 1);
  assert.deepEqual(page, { id: 1, attributes: { title: 'Ajuda' }, childNodes: [{ id: 2, attributes: { title: '', class: 'st-item' }, childNodes: [{ id: 3, attributes: { placeholder: '' } }] }] });
  const view = fs.readFileSync(path.join(WEB, 'background/obs-app-view.service.ts'), 'utf8');
  assert.match(view, /data\.attributes/, 'a dica que muda depois também');
});

await test('caminho mostrado na tela não leva a pasta do usuário do Windows', async () => {
  const { shortPath } = await import('../renderer/src/web/settings/short-path.ts');
  const { shortenPath } = createRequire(import.meta.url)('../main/src/pob/pob-discovery.cjs');
  assert.equal(shortPath('C:\\Users\\Fulano\\Desktop\\PoB'), '…\\Desktop\\PoB');
  assert.equal(shortPath('C:\\Users\\Fulano\\PoB'), '…\\PoB');
  assert.equal(shortPath('D:\\Jogos\\PoE2\\logs\\Client.txt'), '…\\PoE2\\logs\\Client.txt');
  for (const p of ['C:\\Users\\Fulano\\PoB', 'C:/Users/Fulano/AppData/Roaming/' + 'x'.repeat(60) + '/PoB']) assert.doesNotMatch(shortenPath(p), /Fulano/);
  assert.equal(shortenPath('D:\\PoB'), 'D:\\PoB');
});

await test('regra de estilo que o navegador devolve vazia vai com o texto original', async () => {
  const { restoreCss, absoluteUrls, focusRules } = await import('../renderer/src/web/background/obs-css.ts');
  const good = '.a { color: red; }';
  const page = { id: 1, childNodes: [{ id: 2, tagName: 'style', attributes: { _cssText: '.b { font-size: ; font-weight: ; }' } }, { id: 3, tagName: 'style', attributes: { _cssText: good } }, { id: 4, attributes: { _cssText: '.c { margin: ; }' } }] };
  restoreCss(page, (id) => (id === 2 ? '.b{font:700 var(--x) serif}' : ''));
  assert.deepEqual(page.childNodes.map((n) => n.attributes._cssText), ['.b{font:700 var(--x) serif}', good, '.c { margin: ; }']);
  const base = 'gde://hud/index.html';
  assert.equal(absoluteUrls('a{b:url(media/x.png) url("./y.png")}', base), 'a{b:url("gde://hud/media/x.png") url("gde://hud/y.png")}');
  const grain = `a{b:url("data:image/svg+xml,%3Csvg filter='url(%23n)'/%3E")}`;
  assert.equal(absoluteUrls(grain, base), grain);
  assert.equal(focusRules('a:focus,b:focus-visible,c:focus-within,.focus-x{}'), 'a[data-obs-focus],b[data-obs-focus="key"],c:is([data-obs-focus], :has([data-obs-focus])),.focus-x{}');
  assert.equal(absoluteUrls('a{b:url(data:x) url(#m) url("https://w.x/y")}', base), 'a{b:url(data:x) url(#m) url("https://w.x/y")}');
});

await test('link antigo de fonte individual (&only=) não desenha nada', async () => {
  const r = await get('/');
  assert.match(r.body, /if \(qs\.get\('only'\)\) return;[\s\S]*new EventSource/);
});

await test('dados exigem a chave', async () => {
  assert.equal((await get('/obs-api/events')).status, 401);
  assert.equal((await get('/obs-api/rrweb.js?key=errada-errada-errad')).status, 401);
});

await test('Host diferente é recusado (DNS rebinding)', async () => {
  assert.equal((await get('/', { host: 'example.com' })).status, 403);
});

await test('fluxo manda a versão e cada janela com ordem, canto e fundo', async () => {
  server.setLayer('main', { x: 10, y: 20, w: 1320, h: 822 }, 1, { round: 8, bg: '#181613' });
  server.setLayer('w7', { x: 5, y: 5, w: 338, h: 360 }, 3, { round: 0, bg: '' });
  server.setLayer('w9', { x: 0, y: 0, w: 100, h: 50 }, 2, { round: 0, bg: '' });
  server.hideLayer('w9');
  const ev = events((await get(`/obs-api/events?key=${KEY}`, { waitMs: 300 })).body);
  assert.ok(ev[0].event === 'ver' && ev[0].data > 0, 'a versão não veio primeiro');
  const main = ev.find((e) => e.event === 'layer' && e.data.name === 'main').data;
  assert.deepEqual(main, { name: 'main', x: 10, y: 20, w: 1320, h: 822, z: 1, round: 8, bg: '#181613' });
  const item = ev.find((e) => e.event === 'layer' && e.data.name === 'w7').data;
  assert.equal(item.bg, '', 'janela transparente veio com fundo');
  assert.ok(ev.some((e) => e.event === 'hide' && e.data.name === 'w9'), 'janela escondida não veio escondida');
  assert.equal(ev.some((e) => e.event === 'ov'), false, 'ainda manda dados de overlay para remontar telas');
});

await test('janela fechada sai do OBS e não volta para quem conecta depois', async () => {
  server.removeLayer('w7');
  const ev = events((await get(`/obs-api/events?key=${KEY}`, { waitMs: 300 })).body);
  assert.equal(ev.some((e) => e.event === 'layer' && e.data.name === 'w7'), false);
  assert.equal(server.layers.has('w7'), false);
});

await test('app fechado ou OBS desligado nas Configurações: as janelas saem da live, e voltam quando ele conecta de novo', async () => {
  // Runs the page's own script over the few pieces of a browser that it uses.
  const element = () => ({
    style: {},
    kids: [],
    appendChild(kid) {
      this.kids.push(kid);
      kid.remove = () => this.kids.splice(this.kids.indexOf(kid), 1);
    },
  });
  const screen = element();
  const page = { reloads: 0 };
  class EventSource {
    heard = {};
    constructor() {
      page.source = this;
    }
    addEventListener(type, fn) {
      this.heard[type] = fn;
    }
    get(type, data) {
      this.heard[type]?.({ data: JSON.stringify(data) });
    }
    fail() {
      this.onerror?.({});
      this.heard.error?.({});
    }
  }
  const [, script] = /<script>([\s\S]*)<\/script>/.exec((await get('/')).body);
  const document = { getElementById: () => screen, createElement: element, head: element() };
  vm.runInNewContext(script, { window: {}, document, location: { search: '?key=x', reload: () => page.reloads++ }, URLSearchParams, EventSource, setTimeout() {}, clearTimeout() {}, addEventListener() {}, innerWidth: 1600, innerHeight: 900 });
  const connect = async () => {
    for (const e of events((await get(`/obs-api/events?key=${KEY}`, { waitMs: 300 })).body)) page.source.get(e.event, e.data);
  };
  await connect();
  assert.ok(screen.kids.length > 0, 'nenhuma janela na live');
  const open = screen.kids.length;
  page.source.fail();
  assert.equal(screen.kids.length, 0, 'a última imagem do app fica parada na live');
  page.source.fail();
  await connect();
  assert.equal(screen.kids.length, open, 'as janelas não voltam sozinhas');
  assert.equal(page.reloads, 0, 'a página recarrega sem precisar');
});

await test('depois da rolagem o realce vai para a linha que ficou debaixo do mouse', async () => {
  const [, script] = /<script>([\s\S]*)<\/script>/.exec((await get('/')).body);
  let timers = [];
  const run = () => {
    const now = timers;
    timers = [];
    now.forEach((fn) => fn());
  };
  const row = () => {
    const on = new Set();
    return { on, parentElement: null, closest: () => null, classList: { add: (c) => on.add(c), remove: (c) => on.delete(c) } };
  };
  const [before, after] = [row(), row()];
  let under = before;
  let looks = 0;
  const heard = {};
  const doc = { images: [], querySelectorAll: () => [], elementFromPoint: () => (looks++, under), addEventListener: (type, fn) => (heard[type] = fn) };
  class Replayer {
    iframe = { contentDocument: doc };
    wrapper = { style: {} };
    ready = [];
    on(type, fn) {
      if (type === 'fullsnapshot-rebuilded') this.ready.push(fn);
    }
    startLive() {}
    addEvent(e) {
      if (e.type === 2) this.ready.forEach((fn) => fn());
    }
  }
  let source;
  class EventSource {
    heard = {};
    constructor() {
      source = this;
    }
    addEventListener(type, fn) {
      this.heard[type] = fn;
    }
  }
  const element = () => ({ style: {}, appendChild: () => undefined, remove: () => undefined });
  const rrweb = { Replayer };
  vm.runInNewContext(script, { window: { rrweb }, rrweb, HTMLElement: class {}, document: { getElementById: element, createElement: element, head: element() }, location: { search: '?key=x' }, URLSearchParams, EventSource, setTimeout: (fn) => timers.push(fn), clearTimeout() {}, addEventListener() {}, innerWidth: 1600, innerHeight: 900 });
  const get2 = (type, data) => source.heard[type]({ data: JSON.stringify(data) });
  get2('layer', { name: 'main', x: 0, y: 0, w: 100, h: 100, z: 1 });
  get2('app', { w: 'main', e: { type: 4, data: { width: 100, height: 100 } } });
  get2('app', { w: 'main', e: { type: 2, data: {} } });
  get2('cur', { i: true, x: 0.5, y: 0.5, d: false });
  run();
  assert.ok(before.on.has(':hover'));
  // The player glides to the new place long after the recorded change arrived.
  under = after;
  looks = 0;
  for (let i = 0; i < 10; i++) heard.scroll?.();
  run();
  assert.deepEqual([before.on.has(':hover'), after.on.has(':hover')], [false, true], 'realce ficou na linha antiga');
  assert.equal(looks, 1, 'uma conta só para várias rolagens seguidas');
});

await test('dica com caminho de pasta (nome do Windows) não vai para a live', () => {
  const web = path.resolve(import.meta.dirname, '../renderer/src/web');
  const hints = fs.readdirSync(web, { recursive: true }).filter((f) => /\.(html|component\.ts)$/.test(f)).flatMap((f) => fs.readFileSync(path.join(web, f), 'utf8').match(/<[^>]*\[title\]="[^"]*(log\.file\(\)|pobPath|errorDetail)[^>]*>/g) ?? []);
  assert.ok(hints.length >= 4, 'não achou as dicas');
  for (const h of hints) assert.match(h, /data-obs-private/, h);
});

await test('a live não congela quando uma mudança chega atrasada, e janela fechada sai na hora', async () => {
  const r = await get('/');
  assert.match(r.body, /new rrweb\.Replayer\([^\n]*useVirtualDom: false/, 'mudança atrasada para a live na tela antiga');
  assert.match(fs.readFileSync(path.resolve(import.meta.dirname, '../main/src/server/obs-mirror.cjs'), 'utf8'), /win\.on\('hide', \(\) => obsMirrorTick\(\)\)/);
});

await test('o que o jogador digita aparece na live antes do Enter', () => {
  const file = path.resolve(import.meta.dirname, '../renderer/src/web/background/obs-app-view.service.ts');
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /input: 'last'/);
});

await test('página troca o reprodutor a cada quadro completo (memória não cresce sem fim)', async () => {
  const r = await get('/');
  assert.match(r.body, /m\.type === 4 && rec\.ready\) swap\(/, 'quadro novo não troca o reprodutor');
  assert.match(r.body, /r\.destroy\(\)/, 'reprodutor antigo não é destruído');
  assert.match(r.body, /fullsnapshot-rebuilded/, 'troca sem esperar o quadro novo ficar pronto');
  assert.match(r.body, /style\.display === 'none'\) \{\s*kill\(rec\.shown\);/, 'janela reaberta pode mostrar a tela anterior');
});

await test('OBS travado (não lê) é desligado em vez de acumular dados', async () => {
  const sock = net.connect(PORT, '127.0.0.1');
  await new Promise((r) => sock.once('connect', r));
  sock.write(`GET /obs-api/events?key=${KEY} HTTP/1.1\r\nHost: 127.0.0.1:${PORT}\r\n\r\n`);
  sock.pause();
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(server.clients.size, 1);
  const chunk = 'x'.repeat(1024 * 1024);
  for (let i = 0; i < 80 && server.clients.size; i++) server.publishApp('main', '', { type: 3, data: chunk });
  assert.equal(server.clients.size, 0, 'cliente parado continua recebendo');
  sock.destroy();
});

await test('endereços antigos não existem mais', async () => {
  for (const p of ['/obs-api/shim.js', '/obs-api/config', '/obs-api/layer/main.png']) assert.equal((await get(`${p}?key=${KEY}`)).status, 404, p);
});

await test('arquivos do app saem como estão, só de dentro da pasta do app', async () => {
  const page = await get('/app/index.html');
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.body, /<script/, 'o app ainda recebe o shim');
  const font = await get('/app/font.woff2');
  assert.equal(font.status, 200);
  assert.match(String(font.headers['cache-control']), /max-age=\d+/, 'ícones e fontes sem cache no OBS');
  assert.equal((await get('/app/%2e%2e%2fsegredo.txt')).status, 404);
});

await test('fotos, fontes e textos do app saem com o tipo certo', async () => {
  const types = { 'index.html': 'text/html; charset=utf-8', 'font.woff2': 'font/woff2', 'foto.jpg': 'image/jpeg', 'leia.txt': 'text/plain; charset=utf-8' };
  for (const [name, type] of Object.entries(types)) assert.equal((await get('/app/' + name)).headers['content-type'], type, name);
});

server.stop();
fs.rmSync(appDir, { recursive: true, force: true });
console.log(errors ? `\n${errors} de ${checked} testes falharam.` : `OBS: ${checked} testes ok.`);
process.exit(errors ? 1 : 0);
