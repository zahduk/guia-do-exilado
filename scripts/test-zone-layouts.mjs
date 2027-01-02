// Usage: npm run test:layouts
// Area drawings: which options show, their labels, turning and mirroring them on screen, and the files that ship with the app.
import fs from 'node:fs';
import path from 'node:path';
import { installTsHarness, provide, signal } from './fixtures/test-harness.mjs';
import { transpileTs } from './fixtures/transpile-hook.mjs';

class ConfigService {}
class DataService {}
class I18n {}
class ZoneLayoutsIndexService {}
// What the main window sends to the Alt+L window.
const sent = {};
installTsHarness({
  virtual: {
    '../background/config.service': { ConfigService },
    '../background/data.service': { DataService },
    '../i18n/i18n': { I18n, TPipe: class {} },
    '../ui/icon.component': { IconComponent: class {} },
    '../ui/overlay-hero.component': { OverlayHeroComponent: class {} },
    '../background/bridge': { bridge: { layouts: { onShow: (cb) => (sent.show = cb), onArea: (cb) => (sent.area = cb) } } },
    './zone-layouts-index.service': { ZoneLayoutsIndexService },
  },
});
transpileTs();
const { ElementRef } = await import('@angular/core');
const zl = await import('../renderer/src/web/leveling/zone-layouts.ts');

const root = path.resolve(import.meta.dirname, '..');
let errors = 0;
let checked = 0;
const ok = (cond, msg) => {
  checked++;
  if (!cond && ++errors <= 30) console.log('ERRO: ' + msg);
};
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

same(zl.normalizeAreaId('G1_5'), 'g1_5', 'maiúsculas');
same(zl.normalizeAreaId('c_g2_9_2_'), 'g2_9_2', 'id torto do log');
same(zl.normalizeAreaId(null), '', 'sem área');

const v = ['1', '1_1', '1_2', '1_1_1', '2', '10', 'x', 'x_x', '2_1'];
same(zl.childrenOf(v, ''), ['1', '2', '10', 'x'], 'primeiro nível');
same(zl.childrenOf(v, '1'), ['1_1', '1_2'], 'filhos de 1');
same(zl.childrenOf(v, '1_1'), ['1_1_1'], 'neto');
same(zl.childrenOf(v, '1_2'), [], 'folha');
same(zl.childrenOf(v, 'x'), ['x_x'], 'filhos de x');
same(zl.variantNumber('1_2'), '2', 'número da opção');

ok(zl.isLegend('x_x') && !zl.isLegend('1_x') && !zl.isLegend(''), 'o que é legenda');
const w = ['1', '2', '1_1', '1_2', '2_1', 'x', 'x_x'];
same(zl.viewOf(w, ''), { options: ['1', '2'], legend: 'x', leaf: false }, 'primeiro nível com legenda');
same(zl.viewOf(w, '1'), { options: ['1_1', '1_2'], legend: 'x_x', leaf: false }, 'legenda do 2º nível vale para qualquer escolha');
same(zl.viewOf(w, '2'), { options: ['2_1'], legend: 'x_x', leaf: true }, 'opção única sem nada abaixo já é o desenho final');
same(zl.viewOf(w, '1_2'), { options: ['1_2'], legend: 'x_x', leaf: true }, 'desenho final sozinho, com a legenda do nível dele');

same(zl.validPath(v, ['1', '1_1', '1_1_1']), ['1', '1_1', '1_1_1'], 'caminho inteiro');
same(zl.validPath(v, ['1', '1_9', '1_9_1']), ['1'], 'caminho com passo sumido');
same(zl.validPath(v, ['9']), [], 'caminho inválido');
same(zl.pickKey('G1_5', '123'), 'g1_5|123', 'chave da escolha');
same(Object.keys(zl.trimOldest({ a: 1, b: 2, c: 3 }, 2)), ['b', 'c'], 'guarda só os mais novos');

same(zl.splitHighlight('(checkpoint à {esquerda})'), [{ text: '(checkpoint à ', hl: false }, { text: 'esquerda', hl: true }, { text: ')', hl: false }], 'destaque');
const legend = zl.labelView({ box: [132, 48, 415, 101], tone: 'white', en: 'direct path', pt: 'caminho direto' }, 'pt', (n) => n);
ok(!legend.centred && Math.abs(legend.left - 22) < 0.01, 'legenda fica à esquerda na coluna do texto');
const middle = zl.labelView({ box: [100, 470, 500, 525], tone: 'white', en: 'x', pt: 'x' }, 'en', (n) => n);
ok(middle.centred && Math.abs(middle.left - 50) < 0.01, 'linha do meio fica centralizada');
const named = zl.labelView({ box: [132, 162, 360, 215], en: '[[Azak Bog]]', pt: '[[Azak Bog]]' }, 'pt', (n) => (n === 'Azak Bog' ? 'O Charco Azak' : n));
same(named.parts.map((p) => p.text).join(''), 'O Charco Azak', 'nome do jogo no idioma do jogo');
const long = zl.labelView({ box: [132, 48, 237, 101], en: 'ship', pt: 'uma tradução bem mais comprida que o original' }, 'pt', (n) => n);
ok(long.size < ((101 - 48) * 0.95 * 100) / 600, 'tradução longa encolhe para caber');
same(zl.turnCss({ r: 1, f: true }), 'rotate(90deg) scaleX(-1)', 'girar e espelhar');
same(zl.turnCss({ r: 0, f: false }), '', 'sem giro');
same(zl.turnCss({ r: 'x', f: true }), 'rotate(0deg) scaleX(-1)', 'giro inválido na config vira sem giro');
same(zl.turnCss({ r: -1, f: false }), 'rotate(270deg)', 'giro negativo volta para 0–3');
same(zl.turnCss('lixo'), '', 'valor que não é giro');
// Where a corner of the drawing ends up on screen: turnCss mirrors first, then turns clockwise.
const onScreen = ({ r, f }, [x, y]) => {
  let p = [f ? -x : x, y];
  for (let i = 0; i < r; i++) p = [-p[1], p[0]];
  return p.map((n) => n + 0);
};
for (const f of [false, true])
  for (let r = 0; r < 4; r++) {
    const [x, y] = onScreen({ r, f }, [1, 2]);
    same(onScreen(zl.flipped({ r, f }), [1, 2]), [-x, y], `espelhar troca esquerda e direita na tela (giro ${r}, espelhado ${f})`);
  }
same(zl.asTurn({ r: 2.5, f: 1 }), { r: 0, f: false }, 'só inteiro e true contam');

// --- the buttons under each drawing (the real component; the choice is saved in the config) ---
{
  const config = signal({ layouts: { turns: {} } });
  provide(ConfigService, { config, loaded: () => true, patch: (key, value) => config.set({ ...config(), [key]: { ...config()[key], ...value } }) });
  provide(DataService, { load: async () => undefined, gameName: (n) => n });
  provide(I18n, { lang: () => 'pt-BR', t: (k) => k });
  provide(ZoneLayoutsIndexService, { load: () => undefined, index: () => ({}), of: (area) => (area === 'g1_5' ? { variants: ['1', '2'] } : null) });
  const { ZoneLayoutsViewComponent } = await import('../renderer/src/web/leveling/zone-layouts-view.component.ts');
  const view = new ZoneLayoutsViewComponent();
  view.areaId.set('G1_5');
  const press = (what) => view.turn(view.tiles()[0], { stopPropagation: () => undefined }, what);
  // Where the entrance, drawn in the lower right corner, shows with the CSS of the drawing.
  const entrance = () => {
    const css = view.tiles()[0].turn;
    return onScreen({ r: Number(/rotate\((\d+)deg\)/.exec(css)?.[1] ?? 0) / 90, f: css.includes('scaleX(-1)') }, [1, 2]);
  };
  press('flip');
  same(entrance(), [-1, 2], 'Espelhar no desenho sem giro troca esquerda e direita');
  press('flip');
  same([entrance(), config().layouts.turns], [[1, 2], {}], 'Espelhar de novo volta ao original e não deixa nada salvo');
  press('rotate');
  same(entrance(), [-2, 1], 'Girar leva a entrada um quarto de volta no sentido do relógio');
  press('flip');
  same(entrance(), [2, 1], 'Espelhar no desenho girado troca esquerda e direita, não em cima e embaixo');
  press('rotate');
  same(entrance(), [-1, 2], 'Girar depois de espelhar continua no sentido do relógio');
  same(view.tiles()[1].turn, '', 'o outro desenho da área fica como estava');
  press('restore');
  same([entrance(), config().layouts.turns], [[1, 2], {}], 'Restaurar volta ao desenho original');

  // The chosen drawing: each opening of the panel is a new view.
  const disk = new Map();
  globalThis.localStorage = { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => void disk.set(k, String(v)) };
  const open = (seed, remember = true) => {
    const v = new ZoneLayoutsViewComponent();
    v.areaId.set('G1_5');
    v.seed.set(seed);
    v.remember.set(remember);
    return { path: () => v.path(), back: () => v.back(), pick: (id) => v.pick(v.tiles().find((t) => t.id === id)) };
  };
  open('111').pick('2');
  open('333').pick('1');
  same([open('111').path(), open('333').path(), open('222').path()], [['2'], ['1'], []], 'o desenho escolhido volta no mesmo mapa, e outra cópia da área abre com todos');
  open('111').back();
  same([open('111').path(), open('333').path()], [[], ['1']], 'Voltar esquece a escolha só daquele mapa');
  const dialog = open('444', false);
  dialog.pick('2');
  same([dialog.path(), open('444').path()], [['2'], []], 'na tela Campanha a escolha vale enquanto a janela está aberta');
}

// --- the title of the Alt+L window ---
{
  const names = { g3_town: 'Ziggurat Encampment' };
  // As in the real service: a place outside the campaign has no name, only the id of the log.
  provide(DataService, { load: async () => undefined, loaded: () => true, area: (id) => names[id] && { id }, areaName: (id) => (id ? (names[id] ?? id) : '') });
  provide(ElementRef, {});
  globalThis.document = { body: { classList: { add: () => undefined } } };
  const { ZoneLayoutsComponent } = await import('../renderer/src/web/leveling/zone-layouts.component.ts');
  const win = new ZoneLayoutsComponent();
  const title = (areaId) => {
    sent.area({ areaId });
    return win.areaName();
  };
  same([title('G3_town'), title('HideoutFelled'), title('MapAugury')], ['Ziggurat Encampment', '', ''], 'no esconderijo e no mapa fica o título geral, não o id do log');
}

const indexFile = path.join(root, 'renderer', 'public', 'data', 'zone-layouts.json');
const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
let drawings = 0;
for (const [area, a] of Object.entries(index.areas)) {
  ok(area === zl.normalizeAreaId(area), `id de área fora do padrão: ${area}`);
  ok(Array.isArray(a.variants) && a.variants.length > 0, `${area} sem variantes`);
  ok(zl.childrenOf(a.variants, '').length > 0, `${area} sem primeiro nível`);
  for (const variant of a.variants) {
    drawings++;
    ok(fs.existsSync(path.join(root, 'renderer', 'public', 'layouts', area, `${variant}.svg`)), `falta o desenho ${area}/${variant}`);
    const parent = variant.split('_').slice(0, -1).join('_');
    // A legend explains its whole level, so it needs no drawing above it.
    ok(!parent || zl.isLegend(variant) || a.variants.includes(parent), `${area}/${variant} sem o nível de cima (${parent})`);
  }
  for (const [variant, labels] of Object.entries(a.labels || {})) {
    ok(a.variants.includes(variant), `rótulo de variante que não existe: ${area}/${variant}`);
    for (const l of labels) {
      ok(Array.isArray(l.box) && l.box.length === 4 && l.box.every((n) => n >= 0 && n <= 600) && l.box[2] > l.box[0] && l.box[3] > l.box[1], `caixa ruim em ${area}/${variant}`);
      ok(typeof l.en === 'string' && l.en && typeof l.pt === 'string' && l.pt, `rótulo sem en/pt em ${area}/${variant}`);
      ok((l.en.match(/\[\[/g) || []).length === (l.pt.match(/\[\[/g) || []).length, `nomes do jogo diferentes entre en e pt em ${area}/${variant}`);
    }
  }
}
ok(drawings > 250, `poucos desenhos no índice (${drawings})`);

console.log(errors ? `${errors} erro(s) em ${checked} conferências` : `ok: ${checked} conferências, ${Object.keys(index.areas).length} áreas, ${drawings} desenhos`);
process.exit(errors ? 1 : 0);
