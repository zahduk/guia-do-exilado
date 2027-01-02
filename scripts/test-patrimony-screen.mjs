// Usage: npm run test:patrimony-screen
// The Stash Tracker screen: the way out when the trade site asks for a check, and what the value chart tells.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, collector, installTsHarness, provide } from './fixtures/test-harness.mjs';
import { transpileTs } from './fixtures/transpile-hook.mjs';

const { same, done } = collector('tela do stash tracker');
const calls = [];
const saved = { league: 'Dawn', account: 'Eu#1234', at: 3, pricesAt: 3, exPerDiv: 342, unread: 0, capped: false, partial: null, off: [], items: [{ name: 'Exalted Orb', base: '', icon: '', qty: 34_200, price: 1 / 342, tab: 'A', kind: 'Currency', unique: false }] };
let state = { account: 'Eu#1234', league: 'Dawn', reading: false, progress: null, readyAt: 0, noTabs: false, saved };
let reply = { ok: false, code: 'blocked', error: 'Abra a verificação' };
const bridge = {
  patrimony: { onProgress() {}, state: async () => state, refresh: async () => ({ ...reply, data: state }), cancel() {}, setTabs: async () => state },
  price: { openCheck: () => calls.push('check') },
};
class ConfigService {}
class DataService {}
class IconsService {}
class I18n {}
installTsHarness({
  virtual: {
    '../background/bridge': { bridge },
    '../background/config.service': { ConfigService },
    '../background/data.service': { DataService },
    '../background/icons.service': { IconsService },
    '../i18n/i18n': { I18n, TPipe: class {} },
    '../ui/icon.component': { IconComponent: class {} },
    '../ui/select.component': { SelectComponent: class {} },
  },
});
transpileTs();
const core = globalThis.__harnessModules['@angular/core'];
Object.assign(core, { afterNextRender: () => undefined, Injector: class {} });
const web = pathToFileURL(path.join(ROOT, 'renderer/src/web/')).href;
provide(core.DestroyRef, { onDestroy() {} });
provide(core.Injector, {});
provide(ConfigService, { patch: async () => true });
provide(DataService, { gameName: (n) => n });
provide(IconsService, { load: async () => {}, get: () => '' });
provide(I18n, { t: (key, p) => (p ? `${key} ${Object.values(p).join(' ')}` : key), locale: () => 'pt-BR' });
const { PatrimonyService } = await import(web + 'patrimony/patrimony.service.ts');
const { PatrimonyComponent } = await import(web + 'patrimony/patrimony.component.ts');

async function open(history = [], more = {}) {
  state = { ...state, saved: { ...saved, history, ...more } };
  const svc = new PatrimonyService();
  provide(PatrimonyService, svc);
  await svc.load();
  return { svc, page: new PatrimonyComponent() };
}

// ---------- Site check ----------
{
  const { svc, page } = await open();
  same(page.needsCheck(), false, 'sem erro: nenhum botão');
  await svc.update();
  same([page.error(), page.needsCheck()], ['Abra a verificação', true], 'o site pediu a verificação: o botão aparece com o aviso');
  page.openCheck();
  same(calls, ['check'], 'o botão abre a mesma janela do price check');
  reply = { ok: false, code: 'login', error: 'Entre' };
  await svc.update();
  same(page.needsCheck(), false, 'outro erro não tem verificação para abrir');
}

// ---------- Chart ----------
{
  const { page } = await open([{ at: 1, div: 10 }, { at: 2, div: 100 }, { at: 3, div: 55 }]);
  same([page.chart().high, page.chart().low], ['100,0', '10,0'], 'o gráfico diz o maior e o menor valor');
  same(page.point(), null, 'sem o mouse em cima não marca ponto nenhum');
  page.look({ offsetX: 95, currentTarget: { clientWidth: 200 } });
  same([page.point().value, Math.round(page.point().x)], ['100,0', 50], 'com o mouse em cima: valor da atualização mais perto');
  page.look({ offsetX: 190, currentTarget: { clientWidth: 200 } });
  same(page.point().value, '55,0');
  page.look(null);
  same(page.point(), null, 'o mouse saiu: a marca some');
}

done();
