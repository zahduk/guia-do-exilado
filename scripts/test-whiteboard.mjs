// Usage: npm run test:whiteboard
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire, registerHooks } from 'node:module';
import { mock } from 'node:test';
import { installTsHarness, provide } from './fixtures/test-harness.mjs';
import { useAngularSignals } from './fixtures/angular-signals.mjs';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const web = '../renderer/src/web/whiteboard/';
const B = await import(web + 'whiteboard-board.ts');
const S = await import(web + 'whiteboard-shapes.ts');
const require = createRequire(import.meta.url);
const D = require('../main/src/whiteboard/whiteboard-data.cjs');

let failed = 0;
const test = async (name, fn) => {
  try {
    await fn();
    console.log('ok   ' + name);
  } catch (err) {
    failed++;
    console.log('FAIL ' + name + '\n     ' + String(err?.message || err).split('\n')[0]);
  }
};

const shape = (id, kind = 'pen', points = [[0.1, 0.1], [0.2, 0.2]]) => ({ id, kind, color: '#ff9b4a', width: 5, points });
const size = { w: 1000, h: 500 };

test('desfazer e refazer voltam e avançam um traço por vez', () => {
  let b = B.emptyBoard();
  b = B.addShape(b, shape(1));
  b = B.addShape(b, shape(2));
  assert.deepEqual(b.shapes.map((s) => s.id), [1, 2]);
  b = B.undo(b);
  assert.deepEqual(b.shapes.map((s) => s.id), [1]);
  b = B.undo(b);
  assert.equal(b.shapes.length, 0);
  assert.equal(B.canUndo(b), false);
  b = B.redo(b);
  b = B.redo(b);
  assert.deepEqual(b.shapes.map((s) => s.id), [1, 2]);
  assert.equal(B.canRedo(b), false);
});

test('traço novo depois de desfazer apaga o refazer', () => {
  let b = B.addShape(B.addShape(B.emptyBoard(), shape(1)), shape(2));
  b = B.addShape(B.undo(b), shape(3));
  assert.equal(B.canRedo(b), false);
  assert.deepEqual(b.shapes.map((s) => s.id), [1, 3]);
});

test('limpar e borracha também se desfazem', () => {
  let b = B.addShape(B.addShape(B.emptyBoard(), shape(1)), shape(2));
  b = B.clearBoard(b);
  assert.equal(b.shapes.length, 0);
  b = B.undo(b);
  assert.equal(b.shapes.length, 2);
  b = B.eraseShape(b, 1);
  assert.deepEqual(b.shapes.map((s) => s.id), [2]);
  b = B.undo(b);
  assert.deepEqual(b.shapes.map((s) => s.id), [1, 2]);
});

test('uma passada da borracha desfaz de uma vez', () => {
  let b = B.addShape(B.addShape(B.addShape(B.emptyBoard(), shape(1)), shape(2)), shape(3));
  b = B.eraseShape(b, 1, false);
  b = B.eraseShape(b, 2, true);
  assert.deepEqual(b.shapes.map((s) => s.id), [3]);
  b = B.undo(b);
  assert.deepEqual(b.shapes.map((s) => s.id), [1, 2, 3]);
});

test('nada muda o quadro antigo (imutável) e limpar vazio não gera passo', () => {
  const a = B.addShape(B.emptyBoard(), shape(1));
  const b = B.addShape(a, shape(2));
  assert.equal(a.shapes.length, 1);
  const e = B.emptyBoard();
  assert.equal(B.clearBoard(e), e);
  assert.equal(B.undo(e), e);
  assert.equal(B.eraseShape(a, 99), a);
  assert.notEqual(a, b);
});

test('histórico e quantidade de traços têm limite', () => {
  let b = B.emptyBoard();
  for (let i = 1; i <= B.WB_SHAPES_MAX + 20; i++) b = B.addShape(b, shape(i));
  assert.equal(b.shapes.length, B.WB_SHAPES_MAX);
  assert.equal(b.shapes[0].id, 21);
  assert.equal(b.past.length, B.WB_HISTORY_MAX);
});

test('cor só da paleta e espessura dentro do limite', () => {
  assert.equal(B.isWbColor('#FF9B4A'), true);
  assert.equal(B.isWbColor('red'), false);
  assert.equal(B.clampWidth(99), B.WB_WIDTH_MAX);
  assert.equal(B.clampWidth('x'), B.WB_WIDTH_DEFAULT);
});

test('barra encolhida começa no mesmo lugar e nunca sai da tela', () => {
  for (const x of [null, 0, 0.3]) assert.equal(B.barLeft(x, 2755, 250), B.barLeft(x, 2755, 1192));
  assert.equal(B.barLeft(null, 2755, 1192), 782);
  assert.equal(B.barLeft(1, 2755, 1192), 2755 - 1192 - 8);
  assert.equal(B.barLeft(null, 900, 884), 8);
});

test('espessura salva na barra antiga vira a mais próxima das três', () => {
  assert.deepEqual([2, 4, 5, 8, 10, 14, 'x'].map(B.nearestWidth), [3, 3, 6, 6, 12, 12, 6]);
});

test('marcador guarda ponto só depois de andar um pouco', () => {
  let pts = [[0.5, 0.5]];
  pts = S.appendPoint(pts, [0.5005, 0.5], size);
  assert.equal(pts.length, 1);
  pts = S.appendPoint(pts, [0.51, 0.5], size);
  assert.equal(pts.length, 2);
});

test('marcador rápido segue os pontos por onde o mouse passou entre dois quadros', () => {
  // A quarter of a circle (100 px) in one frame, read 16 times by the mouse.
  const arc = Array.from({ length: 17 }, (_, i) => [0.1 + 0.1 * Math.sin((i * Math.PI) / 32), 0.4 - 0.2 * Math.cos((i * Math.PI) / 32)]);
  const pts = S.appendStroke([arc[0]], arc.slice(1), size);
  assert.deepEqual([pts.at(-1), pts.length > 10], [arc.at(-1), true]);
  const off = (p) => Math.abs(Math.hypot((p[0] - 0.1) * size.w, (p[1] - 0.4) * size.h) - 100);
  const middles = pts.slice(1).map((p, i) => [(p[0] + pts[i][0]) / 2, (p[1] + pts[i][1]) / 2]);
  assert.ok(Math.max(...middles.map(off)) < 1, 'a linha não corta a curva');
  // Scribbling fast for ten seconds: the line must still follow the mouse.
  let long = [[0, 0]];
  for (let f = 1; f <= 600; f++) long = S.appendStroke(long, Array.from({ length: 16 }, (_, i) => [((f * 16 + i) % 100) / 100, (f % 50) / 50]), size);
  assert.ok(long.length < 4000 && long.at(-1)[1] === (600 % 50) / 50);
  assert.deepEqual(S.appendStroke([[0.5, 0.5]], [[0.5001, 0.5]], size), [[0.5, 0.5]], 'mouse quase parado não acrescenta pontos');
});

test('cada forma vira um caminho SVG', () => {
  assert.equal(S.shapePath(shape(1, 'pen', [[0, 0], [0.1, 0.2]]), size), 'M0 0 L100 100');
  assert.equal(S.shapePath(shape(1, 'rect', [[0.2, 0.2], [0.1, 0.1]]), size), 'M100 50 H200 V100 H100 Z');
  assert.match(S.shapePath(shape(1, 'ellipse', [[0, 0], [0.2, 0.2]]), size), /^M0 50 A100 50 0 1 0 200 50 A100 50 0 1 0 0 50 Z$/);
  const arrow = S.shapePath(shape(1, 'arrow', [[0, 0], [0.5, 0]]), size);
  assert.match(arrow, /^M0 0 L500 0 M[\d.]+ -?[\d.]+ L500 0 L[\d.]+ -?[\d.]+$/);
  assert.match(S.shapePath(shape(1, 'pen', [[0.1, 0.1]]), size), /^M100 50 L100\.1 50$/, 'um clique deixa um ponto');
});

test('borracha acha a forma de cima perto da linha', () => {
  const shapes = [shape(1, 'rect', [[0.1, 0.1], [0.5, 0.5]]), shape(2, 'pen', [[0.1, 0.1], [0.5, 0.1]])];
  assert.equal(S.hitShape(shapes, 300, 52, size), 2, 'traço por cima do lado do retângulo');
  assert.equal(S.hitShape(shapes, 100, 150, size), 1, 'lado esquerdo do retângulo');
  assert.equal(S.hitShape(shapes, 300, 150, size), null, 'meio vazio do retângulo não apaga');
  const ell = [shape(3, 'ellipse', [[0, 0], [0.2, 0.2]])];
  assert.equal(S.hitShape(ell, 200, 50, size), 3);
  assert.equal(S.hitShape(ell, 100, 50, size), null);
});

test('imagem salva só com cores da paleta', () => {
  const svg = S.boardSvg([shape(1), { ...shape(2), color: '"/><script>' }], size);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1000" height="500"/);
  assert.equal((svg.match(/<path /g) || []).length, 1);
  assert.doesNotMatch(svg, /script/);
});

test('ajustes da barra: só campos conhecidos e valores no limite', () => {
  const out = D.cleanPrefs({ color: '#7FD18B', width: 40, medalAt: { x: 2, y: -1 }, collapsed: 'yes', evil: 1 }, { enabled: true });
  assert.deepEqual(out, { enabled: true, color: '#7fd18b', width: 14, medalAt: { x: 1, y: 0 }, collapsed: false });
  assert.equal(D.cleanPrefs({ color: 'blue' }, { enabled: true, color: '#ff9b4a' }).color, '#ff9b4a');
  // Up to 0.12.2 the place was measured another way: it goes back to the middle.
  assert.deepEqual(D.cleanWhiteboard({ enabled: true, bar: { x: 0.5, y: 0.2 } }), { enabled: true, medalAt: null });
  assert.equal(D.cleanPrefs({ medalAt: null }, { enabled: true, medalAt: { x: 1, y: 1 } }).medalAt, null);
  assert.deepEqual(D.cleanWhiteboard('x'), { enabled: true });
  assert.deepEqual(D.cleanWhiteboard({ enabled: false, color: 'x', medalAt: { x: 'a', y: 0 } }), { enabled: false, medalAt: null });
});

test('salvar pelas Configurações não desfaz o que a barra guardou', () => {
  const prev = { enabled: true, color: '#ec6a5a', width: 9, medalAt: { x: 0.2, y: 0.3 }, collapsed: true };
  const next = { enabled: false, color: '#ff9b4a', width: 5, medalAt: null, collapsed: false };
  assert.deepEqual(D.keepToolbarFields(next, prev), { enabled: false, color: '#ec6a5a', width: 9, medalAt: { x: 0.2, y: 0.3 }, collapsed: true });
  assert.deepEqual(D.keepToolbarFields({ enabled: true, color: '#ff9b4a' }, undefined), { enabled: true, medalAt: null, collapsed: false });
});

test('PNG: só imagem PNG de verdade é aceita', () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('rest')]);
  assert.ok(D.decodePng('data:image/png;base64,' + png.toString('base64')));
  assert.equal(D.decodePng('data:image/png;base64,' + Buffer.from('not a png').toString('base64')), null);
  assert.equal(D.decodePng('data:text/html;base64,PGgxPg=='), null);
  assert.equal(D.decodePng('data:image/png;base64,../../etc'), null);
  assert.equal(D.decodePng(42), null);
});

test('imagem vazia ou grande demais é recusada', () => {
  assert.equal(D.pngSizeOk({ width: 1920, height: 1080 }, 8192), true);
  assert.equal(D.pngSizeOk({ width: 0, height: 0 }, 8192), false);
  assert.equal(D.pngSizeOk({ width: 9000, height: 100 }, 8192), false);
  assert.equal(D.pngSizeOk({ width: 1.5, height: 10 }, 8192), false);
  assert.equal(D.pngSizeOk(null, 8192), false);
});

test('nome do arquivo com data e sem caminho', () => {
  const d = new Date(2026, 11, 20, 9, 5, 7);
  assert.equal(D.pngFileName('lousa', d), 'lousa_2026-12-20_09-05-07.png');
  assert.equal(D.pngFileName('whiteboard', d, 2), 'whiteboard_2026-12-20_09-05-07_2.png');
  assert.equal(D.pngFileName('../x', d), 'whiteboard_2026-12-20_09-05-07.png');
});

// The board's page: the picture, the canvas and the clock are fake, and main takes one picture every 2 s, as in whiteboard-window.cjs.
{
  class ConfigService {}
  class I18n {}
  let savedAt = -Infinity;
  const pictures = [];
  const listen = () => () => undefined;
  const whiteboard = {
    onShow: listen,
    onMode: listen,
    onKey: listen,
    savePng: async (url) => {
      if (Date.now() - savedAt < 2000) return { ok: false };
      savedAt = Date.now();
      return { ok: true, name: `lousa_${pictures.push(url)}.png` };
    },
  };
  installTsHarness({
    virtual: {
      '../background/bridge': { bridge: { whiteboard } },
      '../background/config.service': { ConfigService },
      '../i18n/i18n': { I18n, TPipe: class {} },
      '../ui/busy.directive': { BusyDirective: class {} },
      '../ui/icon.component': { IconComponent: class {} },
    },
  });
  useAngularSignals();
  const viewChild = Object.assign(() => () => undefined, { required: () => () => undefined });
  Object.assign(globalThis.__harnessModules['@angular/core'], { viewChild, AfterViewInit: null, OnDestroy: null });
  provide(ConfigService, { config: () => ({ hotkeys: {} }) });
  provide(I18n, { t: (key, p) => (p?.name ? `${key} ${p.name}` : key) });
  const canvas = { getContext: () => ({ drawImage: () => undefined }), toDataURL: () => 'data:image/png;base64,' };
  Object.assign(globalThis, {
    window: globalThis,
    innerWidth: 1000,
    innerHeight: 500,
    Image: class { decode = async () => undefined; },
    document: { body: { classList: { add: () => undefined } }, createElement: () => canvas },
    addEventListener: () => undefined,
  });
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 11, 25) });
  const { WhiteboardOverlayComponent } = await import(web + 'whiteboard-overlay.component.ts');

  await test('clicar duas vezes em salvar guarda uma imagem só e não diz que falhou', async () => {
    const c = new WhiteboardOverlayComponent();
    c.board.update((b) => B.addShape(b, shape(1)));
    await c.save();
    assert.equal(c.statusText(), 'wb.saved lousa_1.png');
    for (const ms of [150, 850, 950]) {
      mock.timers.tick(ms);
      await c.save();
      assert.equal(c.statusText(), 'wb.saved lousa_1.png');
    }
    mock.timers.tick(700);
    assert.equal(c.statusText(), '');
    c.board.update((b) => B.addShape(b, shape(2)));
    await c.save();
    assert.equal(c.statusText(), 'wb.saved lousa_2.png');
  });

  await test('imagem que não foi salva: avisa, e dá para tentar de novo', async () => {
    const c = new WhiteboardOverlayComponent();
    c.board.update((b) => B.addShape(b, shape(1)));
    whiteboard.savePng = async () => ({ ok: false });
    await c.save();
    assert.equal(c.statusText(), 'wb.saveFailed');
    whiteboard.savePng = async () => ({ ok: true, name: 'lousa.png' });
    await c.save();
    assert.equal(c.statusText(), 'wb.saved lousa.png');
  });
}

if (failed) {
  console.log(`\n${failed} teste(s) da lousa falharam.`);
  process.exit(1);
}
console.log('\nLousa: tudo certo.');
