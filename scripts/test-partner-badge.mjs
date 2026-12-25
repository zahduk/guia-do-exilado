// Usage: npm run test:partner-badge
// The partner names in the app's footer: they roll up while the app is in front and only change, without drawing the roll, while it sits behind the game.
import { collector, installTsHarness, provide, signal } from './fixtures/test-harness.mjs';

const t = collector('parceiros no rodapé');
// The clock of the names, moved by hand.
let tick = null;
let afterRoll = null;
globalThis.setInterval = (fn) => ((tick = fn), 1);
globalThis.setTimeout = (fn) => ((afterRoll = fn), 1);

class ChannelService {}
class ConfigService {}
const PARTNERS = ['Ana', 'Beto', 'Caio'].map((name) => ({ name, links: [] }));
installTsHarness({
  virtual: {
    '../background/channel.service': { ChannelService },
    '../background/config.service': { ConfigService },
    '../background/partners': { PARTNERS },
    '../i18n/i18n': { TPipe: class {} },
  },
});
const DOCUMENT = {};
globalThis.__harnessModules['@angular/core'].DOCUMENT = DOCUMENT;
const { DestroyRef } = await import('@angular/core');

const heard = {};
const win = { addEventListener: (name, fn) => (heard[name] = fn), matchMedia: () => ({ matches: false, addEventListener: () => undefined }) };
const classList = { add: () => undefined, toggle: () => undefined };
provide(DOCUMENT, { defaultView: win, hidden: false, hasFocus: () => true, addEventListener: () => undefined, documentElement: { classList } });
const animations = signal('full');
provide(ConfigService, { config: () => ({ ui: { motion: animations() } }) });
provide(ChannelService, {});
provide(DestroyRef, { onDestroy: () => undefined });

const { MotionService } = await import('../renderer/src/web/ui/motion.service.ts');
const { PartnerBadgeComponent } = await import('../renderer/src/web/ui/partner-badge.component.ts');
const motion = new MotionService();
provide(MotionService, motion);
motion.start();
const badge = new PartnerBadgeComponent();
// The name on screen and whether it got there rolling.
const next = () => {
  tick();
  return [badge.reel[badge.pos()].name, badge.moving()];
};

t.same(next(), ['Beto', true], 'com o app na frente o nome troca rolando');
heard.blur();
t.same(next(), ['Caio', false], 'com o app atrás do jogo o nome troca sem rolar');
t.same(next(), ['Ana', false], 'atrás do jogo a volta ao primeiro nome também não rola');
afterRoll();
t.same([badge.pos(), badge.moving()], [0, false], 'depois da volta, a lista recomeça do início sem rolar para trás');
heard.focus();
t.same(next(), ['Beto', true], 'ao voltar para o app os nomes rolam de novo');
animations.set('off');
t.same(next(), ['Caio', false], 'com as animações desligadas nas Configurações o nome só troca');

t.done();
