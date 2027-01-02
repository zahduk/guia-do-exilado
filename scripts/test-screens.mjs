// Usage: npm run test:screens
// What every screen shares: texts with "1 item", the names inside long texts, tooltips, broken pictures and the side menu
// with the keyboard.
import fs from 'node:fs';
import path from 'node:path';
import { collector, installTsHarness, provide, ROOT, signal } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('telas');
const web = path.join(ROOT, 'renderer', 'src', 'web');
const templates = fs
  .readdirSync(web, { recursive: true })
  .filter((f) => /\.(html|ts)$/.test(f))
  .map((f) => [f, fs.readFileSync(path.join(web, f), 'utf8')]);

// ---------- Texts (i18n/i18n.ts) ----------
{
  class ConfigService {}
  class DataService {}
  installTsHarness({ virtual: { '../background/config.service': { ConfigService }, '../background/data.service': { DataService } } });
  Object.assign(globalThis.__harnessModules['@angular/core'], { Pipe: null, PipeTransform: null });
  globalThis.document = { documentElement: {} };
  const ui = signal({ lang: 'pt-BR' });
  provide(ConfigService, { config: () => ({ ui: ui() }) });
  provide(DataService, { namesMode: () => 'pt', gameName: (en) => en });
  const { I18n } = await import('../renderer/src/web/i18n/i18n.ts');
  const { PT_BR } = await import('../renderer/src/web/i18n/pt-BR.ts');
  const i18n = new I18n();
  same([1, '1', 0, 2, '1.200'].map((n) => i18n.t('live.listingsN', { n })), ['1 anúncio', '1 anúncio', '0 anúncios', '2 anúncios', '1.200 anúncios'], 'contagem com 1: usa o texto no singular');
  same(i18n.t('live.agoM', { n: 1 }), 'há 1 min', 'contagem com 1: um texto sem versão no singular fica como é');
  ui.set({ lang: 'en' });
  same([1, 2].map((n) => i18n.t('live.listingsN', { n })), ['1 listing', '2 listings'], 'contagem com 1 em inglês');
  same(['svc.unitsN', 'svc.new.lot', 'castles.lords.cmd'].map((key) => i18n.t(key, { n: 1 })), ['1 unit', 'Whole lot (1 unit)', '1 commander'], 'contagem com 1 em inglês: serviços e castelos');
  same(Object.keys(PT_BR).filter((k) => k.endsWith('.one') && /\{(?!n\b|total\b|league\b|t\b|max\b|g:)/.test(PT_BR[k])), [], 'textos no singular: só usam o que a tela já passa');
  // The singular is chosen by the number called n: a screen that gives it another name would never show it.
  const code = templates.filter(([f]) => !f.includes('i18n')).map(([, text]) => text).join('\n');
  const calls = [...code.matchAll(/'([\w.]+)'(?:\s*\|\s*t:|,)\s*\{([^}]*)\}/g)].filter(([, key]) => PT_BR[key + '.one']);
  ok(calls.length > 20, `chamadas de textos com singular: ${calls.length}`);
  same(calls.filter(([, , given]) => !/(^|[\s,])n\b/.test(given)).map((c) => c[0]), [], 'textos com singular: a tela passa o número como n');
}

// ---------- Names inside a text (background/game-text.ts) ----------
{
  const { namePairs, textToPt } = await import('../renderer/src/web/background/game-text.ts');
  const names = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`Place ${i} Name`, `Lugar ${i}`]));
  let built = 0;
  const pairs = namePairs([{ ...names, 'Clearfell Camp': 'Acampamento de Clearfell' }]).map((p) => ({
    en: p.en,
    pt: p.pt,
    get re() {
      built++;
      return p.re;
    },
  }));
  same([textToPt('Talk to Una in Clearfell Camp', pairs, 'pt-BR').includes('Acampamento de Clearfell'), built], [true, 1], 'nomes em português: só monta a busca do nome que está no texto');
}

// ---------- Tooltips ----------
// [title]="null" shows a tooltip with the word "null"; [attr.title] takes the tooltip away.
same(
  templates.flatMap(([file, text]) => [...text.matchAll(/\s\[title\]="([^"]*)"/g)].filter((m) => /\b(null|undefined)\b/.test(m[1])).map((m) => `${file}: ${m[1]}`)),
  [],
  'dicas ao passar o mouse: nenhuma mostra a palavra null',
);

// ---------- Pressing the mouse ----------
// Angular cancels the event when a listener ends in false, and then no field inside that element gets the cursor: a method, never a comparison.
{
  const pressed = templates.flatMap(([file, text]) => [...text.matchAll(/\((?:mousedown|pointerdown|touchstart)\)="([^"]*)"/g)].map((m) => [file, m[1].split(';').at(-1).trim()]));
  ok(pressed.length > 10, `telas que ouvem o apertar do mouse: ${pressed.length}`);
  same(pressed.filter(([, last]) => !/^[\w$.]+\([^()]*\)$/.test(last)).map((p) => p.join(': ')), [], 'apertar o mouse: nenhuma tela pode cancelar o clique nos campos dentro dela');
}

// ---------- Pictures that did not arrive (ui/broken-images.ts) ----------
{
  class HTMLImageElement {
    marks = new Set();
    classList = { toggle: (name, on) => void (on ? this.marks.add(name) : this.marks.delete(name)) };
  }
  globalThis.HTMLImageElement = HTMLImageElement;
  const heard = {};
  const { markBrokenImages } = await import('../renderer/src/web/ui/broken-images.ts');
  markBrokenImages({ addEventListener: (type, fn, capture) => (heard[type] = capture && fn) });
  const img = new HTMLImageElement();
  const tell = (type, target) => heard[type]({ type, target });
  tell('error', img);
  same([...img.marks], ['no-pic'], 'imagem que não chegou: some da tela');
  tell('load', img);
  same([...img.marks], [], 'imagem que chegou depois: volta');
  tell('error', { tagName: 'SCRIPT' });
  const [style] = /^img\.no-pic \{[\s\S]*?^\}/m.exec(fs.readFileSync(path.join(ROOT, 'renderer/src/assets/styles.scss'), 'utf8')) ?? [''];
  same([style.includes('visibility: hidden'), style.includes('content: attr(alt)')], [true, true], 'imagem que não chegou: o ícone rasgado some, e o nome da moeda ao lado do preço aparece no lugar');
  // A long name ("Perfect Orb of Transmutation") must not cover the button beside it nor push away the value in divines.
  const table = fs.readFileSync(path.join(ROOT, 'renderer/src/web/price-check/trade/table.scss'), 'utf8');
  same([/max-width: \d+em/.test(style), style.includes('text-overflow: ellipsis'), /\.c-price > img\.no-pic \{\s*flex: 0 1 auto;\s*min-width: 0;/.test(table)], [true, true, true], 'imagem que não chegou: nome comprido é cortado e não tira o valor em div da linha do anúncio');
  // These say which currency it is, so they cannot just disappear: they come with the app.
  const { CURRENCY_IMAGES } = await import('../renderer/src/web/services/services-view.ts');
  same(Object.values(CURRENCY_IMAGES).filter((file) => !fs.existsSync(path.join(ROOT, 'renderer', 'public', file))), [], 'Serviços: a imagem das moedas vem com o app');
}

// ---------- Side menu with the keyboard (shell/shell.component.ts) ----------
{
  // Only this method is used: every other piece of the shell is an empty class.
  const source = fs.readFileSync(path.join(web, 'shell', 'shell.component.ts'), 'utf8');
  for (const [, names, from] of source.matchAll(/^import \{([^}]+)\} from '([^']+)'/gm))
    globalThis.__harnessModules[from] ??= Object.fromEntries(names.split(',').map((n) => [n.trim(), class {}]));
  const { ShellComponent } = await import('../renderer/src/web/shell/shell.component.ts');
  const click = (detail, inLink) => {
    const did = [];
    globalThis.document.activeElement = { blur: () => did.push('solta') };
    ShellComponent.prototype.releaseFocus({ detail, target: { closest: () => inLink || null } }, { focus() { did.push('tela', this.tabIndex); } });
    return did;
  };
  same([click(1, true), click(0, true), click(0, false)], [['solta'], ['tela', -1], []], 'menu lateral: o clique solta o foco, Enter leva para a tela, e o botão de fixar fica com ele');
  const [screen] = /<main [^>]*>/.exec(fs.readFileSync(path.join(web, 'shell', 'shell.component.html'), 'utf8'));
  same([/\btabindex="/.test(screen), screen.includes('(pointerdown)="screen.removeAttribute(\'tabindex\')"')], [false, true], 'clicar na tela não prende o foco nela: Page Down e as setas continuam rolando a lista');
}

// ---------- Search of the build library (builds/builds.component.ts) ----------
{
  const modules = globalThis.__harnessModules;
  const stand = { '@angular/router': ['Router'], '../background/bridge': ['bridge'], '../background/data.service': ['DataService'], '../i18n/i18n': ['I18n', 'TPipe'], '../submissions/content-shell.component': ['ContentShellComponent'], '../ui/icon.component': ['IconComponent'], '../ui/select.component': ['SelectComponent'], './builds.service': ['BuildsService'], './follow/follow.service': ['FollowService'], './follow/follow-import.store': ['FollowImportStore'] };
  for (const [from, names] of Object.entries(stand)) modules[from] = { ...Object.fromEntries(names.map((n) => [n, class {}])), ...modules[from] };
  const give = (from, name, value) => provide(modules[from][name], value);
  const pt = { Ranger: 'Patrulheira', Deadeye: 'Atiradora', Druid: 'Druida', Oracle: 'Oráculo' };
  const entry = (id, cls, ascendancy) => ({ id, name: id, class: cls, ascendancy, skill: '', summary: '', creator: '', purposes: [], languages: [], links: [] });
  give('@angular/router', 'Router', {});
  give('../background/data.service', 'DataService', { gameName: (en) => pt[en] ?? en, localize: (text) => text });
  give('../i18n/i18n', 'I18n', { t: (key) => key });
  give('./builds.service', 'BuildsService', { builds: () => [entry('Ice Shot', 'Ranger', 'Deadeye'), entry('Grim Pillars', 'Druid', 'Oracle')], favs: () => [], creator: () => undefined });
  give('./follow/follow.service', 'FollowService', { build: () => null, current: () => 0 });
  give('./follow/follow-import.store', 'FollowImportStore', {});
  const { BuildsComponent } = await import('../renderer/src/web/builds/builds.component.ts');
  const page = new BuildsComponent();
  const found = (text) => (page.query.set(text), page.filtered().map((b) => b.id).join());
  same(['Patrulheira', 'atiradora', 'oraculo', 'Druida Oráculo'].map(found), ['Ice Shot', 'Ice Shot', 'Grim Pillars', 'Grim Pillars'], 'builds: a pesquisa acha a classe e a ascendência com o nome escrito no cartão');
  same(['Ranger', 'oracle', 'Witch'].map(found), ['Ice Shot', 'Grim Pillars', ''], 'builds: o nome em inglês continua servindo');
}

// ---------- The game's log in Help and in the footer (help/help-status.service.ts) ----------
{
  const modules = globalThis.__harnessModules;
  // Stand-ins already made for the menu above.
  const { LogWatcherService } = modules['../background/log-watcher.service'];
  modules['../background/bridge'].bridge.price = { authStatus: async () => ({ ok: false }) };
  const HelpNavService = class {};
  modules['./help-nav.service'] = { HelpNavService };
  provide(modules['../background/config.service'].ConfigService, { config: () => ({ hotkeys: {}, price: { enabled: false } }) });
  provide(HelpNavService, {});
  const { shownLogStatus } = await import('../renderer/src/web/background/log-status.ts');
  const { HelpStatusService } = await import('../renderer/src/web/help/help-status.service.ts');
  const campaign = (status, gameMissing) => {
    provide(LogWatcherService, { status: () => status, shownStatus: () => shownLogStatus(status, gameMissing), env: () => ({ gameMissing }) });
    const { tone, text, fix } = new HelpStatusService().items().find((s) => s.id === 'log');
    return [tone, text, !!fix];
  };
  // Regression: with the game only closed, Help sent the player to choose a file the app finds by itself.
  same(campaign('not-found', true), ['wait', 'log.openGame', false], 'registro não encontrado com o jogo fechado: a Ajuda pede para abrir o jogo, como o rodapé');
  same(campaign('not-found', false), ['bad', 'help.st.noLog', true], 'registro não encontrado com o jogo aberto: a Ajuda leva à escolha do arquivo');
  same([campaign('ok', true)[0], campaign('error', true)[0]], ['ok', 'bad'], 'os outros casos ficam como eram');
  const footer = fs.readFileSync(path.join(web, 'shell', 'shell.component.html'), 'utf8');
  ok(/@case \('not-found'\) \{ <a [^>]*routerLink="\/configuracoes" \[queryParams\]="\{ s: 'game' \}"/.test(footer), 'rodapé: o aviso abre a escolha do arquivo');
}

done();
