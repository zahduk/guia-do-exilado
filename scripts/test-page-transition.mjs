// Usage: npm run test:page-transition
// The animation between screens: only when the screen changes, because nothing can be clicked while it plays.
import { collector, installTsHarness, provide } from './fixtures/test-harness.mjs';

const { same, done } = collector('animação de tela');

const token = (name) => ({ [name]: class {} });
const router = { onViewTransitionCreated: () => undefined };
class MotionService {}
installTsHarness({
  virtual: {
    '@angular/router': {
      ActivatedRouteSnapshot: null,
      provideRouter: () => null,
      withHashLocation: () => null,
      withViewTransitions: (options) => Object.assign(router, options),
    },
    './app.routes': { routes: [] },
    './background/bridge': { bridge: {} },
    './background/config.service': token('ConfigService'),
    './background/data.service': token('DataService'),
    './background/discord-presence.service': token('DiscordPresenceService'),
    './background/log-watcher.service': token('LogWatcherService'),
    './background/obs-app-view.service': token('ObsAppViewService'),
    './background/update.service': token('UpdateService'),
    './leveling/campaign-characters.service': token('CampaignCharactersService'),
    './leveling/guide-engine.service': token('GuideEngine'),
    './leveling/persisted-state.service': token('PersistedStateService'),
    './leveling/timer.service': token('TimerService'),
    './ui/motion.service': { MotionService },
  },
});
// Names this file imports that the harness does not have.
Object.assign(globalThis.__harnessModules['@angular/core'], {
  ApplicationConfig: null,
  provideAppInitializer: () => null,
  provideBrowserGlobalErrorListeners: () => null,
});
await import('../renderer/src/web/app.config.ts');

// The tree the router hands over: the root, the frame with the menu and the screen, one route object per screen.
const routes = new Map();
const routeOf = (path) => routes.get(path) ?? routes.set(path, { path }).get(path);
function screen(address) {
  const [path, query] = address.split('?');
  const queryParamMap = new URLSearchParams(query);
  const levels = [
    [null, []],
    [routeOf(''), []],
    [routeOf(path), [{ path }]],
  ];
  const nodes = levels.map(([routeConfig, url]) => ({ routeConfig, url, queryParamMap, firstChild: null }));
  nodes.forEach((n, i) => Object.assign(n, { firstChild: nodes[i + 1] ?? null, pathFromRoot: nodes.slice(0, i + 1) }));
  return nodes[0];
}

// Like the browser: skipping an animation makes its two promises fail.
async function plays(from, to, { motion = 'full', main = true } = {}) {
  provide(MotionService, { level: () => motion });
  globalThis.document = { documentElement: { classList: { contains: (c) => main && c === 'app-main' } } };
  let played = true;
  const fails = [];
  const promise = () => new Promise((_, reject) => fails.push(reject));
  const transition = { ready: promise(), finished: promise(), skipTransition: () => ((played = false), fails.forEach((f) => f(new Error('skipped')))) };
  router.onViewTransitionCreated({ transition, from: screen(from), to: screen(to) });
  await new Promise(setImmediate);
  return played;
}

for (const [from, to, what] of [
  ['campanha', 'filtro', 'da Campanha para o Filtro'],
  ['ferramentas?tab=alarm', 'ferramentas?tab=notes', 'dos Alarmes para as Notas'],
  ['ferramentas?tab=craft', 'ferramentas', 'do Craft para os Macros'],
])
  same(await plays(from, to), true, `${what}: outra tela, com animação`);

// Regression: a click right after changing tabs was lost.
for (const [from, to, what] of [
  ['servicos', 'servicos?tab=mine', 'de Serviços para Meus anúncios'],
  ['servicos?tab=market', 'servicos?tab=history', 'do Mercado para o Histórico'],
  ['regex?type=vendor', 'regex?type=maps', 'do regex do vendedor para o de mapas'],
  ['ferramentas', 'ferramentas?tab=macros', 'dos Macros para os Macros pelo menu'],
])
  same(await plays(from, to), false, `${what}: a tela é a mesma, sem animação`);

same(await plays('campanha', 'filtro', { motion: 'off' }), false, 'animações desligadas: outra tela abre sem animação');
same(await plays('campanha', 'filtro', { main: false }), false, 'janelas por cima do jogo não animam');

done();
