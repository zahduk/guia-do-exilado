// Usage: npm run test:long-lists
// Lists drawn in steps (a search in the Economy tab finds over a thousand items): the top at once, all of it soon after.
import { useAngularSignals } from './fixtures/angular-signals.mjs';
import { collector, installTsHarness } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('listas longas');
let idle = new Map();
let asked = 0;
globalThis.requestIdleCallback = (fn) => (idle.set(++asked, fn), asked);
globalThis.cancelIdleCallback = (id) => void idle.delete(id);
installTsHarness({});
const { signal, flush } = useAngularSignals();
const { drawnInSteps } = await import('../renderer/src/web/ui/drawn-in-steps.ts');

const items = (n, name = 'item') => Array.from({ length: n }, (_, i) => `${name} ${i}`);
const rows = signal(items(1029));
const search = signal('a');
const drawn = drawnInSteps(rows, search);
// One idle moment of the page.
const rest = () => {
  flush();
  const now = [...idle.values()];
  idle = new Map();
  now.forEach((fn) => fn());
  flush();
};

const top = drawn().length;
ok(top >= 30 && top < 100, 'busca com mais de mil itens: desenha só o começo na hora');
same(drawn(), rows().slice(0, top), 'busca: o começo é o começo da lista');
rest();
ok(drawn().length > top && drawn().length < 200, 'busca: o resto entra aos poucos');
rows.set(items(1029, 'novo'));
ok(drawn().length > top && drawn()[0] === 'novo 0', 'preços novos para a mesma busca: a lista não encolhe');
let steps = 1;
for (; steps < 100 && drawn().length < rows().length; steps++) rest();
same(drawn(), rows(), 'busca: a lista fica inteira');
ok(steps <= 12, `busca: a lista fica inteira em poucos passos, porque cada um refaz a lista toda (foram ${steps})`);
flush();
same(idle.size, 0, 'lista inteira: nada mais fica esperando');

search.set('an');
rows.set(items(194));
same(drawn().length, top, 'outra busca: começa do alto de novo');
rest();
search.set('anel');
rows.set(items(3));
flush();
same([drawn(), idle.size], [rows(), 0], 'lista curta: inteira na hora, e o passo da busca de antes não corre mais');

done();
