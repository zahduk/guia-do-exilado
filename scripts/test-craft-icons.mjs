// Usage: npm run test:craft-icons
// Craft material pictures: a search lists every tab at once, so only a few are cut at a time and one that fails does not stop the rest.
import { collector, installTsHarness } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('ícones do craft');

const pc = { open: 0, most: 0, asked: 0 };
const canvas = { getContext: () => ({ drawImage() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) }), toDataURL: () => 'data:cut' };
Object.assign(globalThis, {
  location: { origin: 'gde://app' },
  document: { createElement: () => ({ ...canvas }) },
  createImageBitmap: async () => ({ width: 1, height: 1, close() {} }),
  fetch: async (src) => {
    pc.asked++;
    pc.most = Math.max(pc.most, ++pc.open);
    await new Promise((r) => setTimeout(r, 1));
    pc.open--;
    return src.endsWith('/7.webp') ? { ok: false, status: 404 } : { ok: true, blob: async () => ({}) };
  },
});
let src = '';
const imgs = [];
const input = {
  required: () => {
    const own = src;
    return () => own;
  },
};
installTsHarness({ virtual: { '@angular/core': { Directive: () => () => undefined, ElementRef: class {}, effect: (fn) => fn(), inject: () => ({ nativeElement: imgs.at(-1) }), input } } });
const { TrimmedIconDirective } = await import('../renderer/src/web/craft/trimmed-icon.directive.ts');

for (let i = 0; i < 50; i++) {
  src = `craft/${i}.webp`;
  imgs.push({ src: '' });
  new TrimmedIconDirective();
}
ok(imgs.every((img, i) => img.src === `craft/${i}.webp`), 'todas aparecem na hora, ainda sem o corte');
for (let n = 0; n < 200 && pc.asked < 50; n++) await new Promise((r) => setTimeout(r, 5));
await new Promise((r) => setTimeout(r, 30));
ok(pc.most <= 4, `no máximo 4 de cada vez (${pc.most})`);
same(imgs[7].src, 'craft/7.webp', 'a que falhou fica como veio');
same(imgs.filter((img) => img.src === 'data:cut').length, 49, 'as outras ficam cortadas');
done();
