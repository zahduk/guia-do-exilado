// Usage: npm run test:intro
// The opening animation: it plays once, when the player can see the window. "Start minimised" opens the app hidden in the tray.
import { collector, installTsHarness, provide } from './fixtures/test-harness.mjs';

const { same, done } = collector('animação de abertura');

class ConfigService {}
installTsHarness({ virtual: { './emblem.component': { EmblemComponent: class {} }, '../background/config.service': { ConfigService } } });
// Names this file imports that the harness does not have.
Object.assign(globalThis.__harnessModules['@angular/core'], { HostListener: null, OnInit: null });

const window = new EventTarget();
let focused = false;
globalThis.window = window;
// Always visible, even with the window hidden: the main window runs with backgroundThrottling off.
globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible', hidden: false, hasFocus: () => focused });

let runs = 0;
async function openApp({ startMinimized, front }) {
  focused = front;
  provide(ConfigService, { config: () => ({ window: { startMinimized } }) });
  // A new copy each time, as in a new run of the app.
  const { IntroComponent } = await import(`../renderer/src/web/ui/intro.component.ts?run=${++runs}.ts`);
  const intro = new IntroComponent();
  intro.ngOnInit();
  return { IntroComponent, intro };
}
const showWindow = () => {
  focused = true;
  window.dispatchEvent(new Event('focus'));
};

{
  const { intro } = await openApp({ startMinimized: false, front: false });
  same(intro.show(), true, 'abrindo na tela: toca logo, mesmo com o jogo na frente');
}
{
  const { intro, IntroComponent } = await openApp({ startMinimized: true, front: false });
  same(intro.show(), false, 'abrindo na bandeja: não toca com a janela escondida');
  showWindow();
  same(intro.show(), true, 'abrindo na bandeja: toca quando a janela aparece');
  const again = new IntroComponent();
  again.ngOnInit();
  showWindow();
  same(again.show(), false, 'só uma vez por abertura do app');
}
{
  const { intro } = await openApp({ startMinimized: true, front: true });
  same(intro.show(), true, 'janela já na frente: não espera');
}

done();
