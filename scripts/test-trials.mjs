// Trials honour math + search. Usage: npm run test:trials
import assert from 'node:assert/strict';
const { honourLoss, effectiveHonour, hitsSurvivable, matchesQuery } = await import('../renderer/src/web/trials/trials-logic.ts');
const { AFFLICTIONS, BOONS, CHAOS_MODS } = await import('../renderer/src/web/trials/trials-data.ts');

let errors = 0;
let checked = 0;
const test = (name, fn) => {
  checked++;
  try {
    fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
};

test('exemplo conhecido: hit de 1000 de fogo, 75% res + 75% honour res = 62,5', () => {
  assert.equal(honourLoss(1000, 75, 75), 62.5);
  assert.equal(honourLoss(1000, 0, 0), 1000);
  assert.equal(honourLoss(1000, 75, 0), 250);
});

test('honour efetivo quadruplica no cap de 75%', () => {
  assert.equal(effectiveHonour(1000, 75), 4000);
  assert.equal(effectiveHonour(1000, 0), 1000);
  assert.equal(hitsSurvivable(1000, 1000, 75, 75), 16);
  assert.equal(hitsSurvivable(0, 1000, 75, 75), null);
});

test('busca acha pelo nome e pelo motivo, sem acento', () => {
  assert.ok(matchesQuery('Worn Sandals', '25% de velocidade de movimento reduzida', 'sandals'));
  assert.ok(matchesQuery('Worn Sandals', 'velocidade reduzida', 'velocidade'));
  assert.ok(matchesQuery('Orb of Negation', 'relíquias sem efeito', 'reliquias'));
  assert.ok(!matchesQuery('Worn Sandals', 'velocidade', 'honra'));
  assert.ok(matchesQuery('Qualquer', 'coisa', ''));
});

test('dados: toda entrada tem veredito e motivo', () => {
  for (const list of [AFFLICTIONS, BOONS, CHAOS_MODS]) {
    assert.ok(list.length >= 10);
    for (const e of list) {
      assert.ok(e.name && e.reasonKey.startsWith('trials.'));
      assert.ok(['avoid', 'take', 'depends'].includes(e.verdict));
    }
  }
});

if (errors) {
  console.log(`\n${errors} de ${checked} testes falharam.`);
  process.exit(1);
}
console.log(`trials de ascendência: ${checked} testes OK`);
