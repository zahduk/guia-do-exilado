// Craft odds math. Usage: npm run test:craft-odds
import assert from 'node:assert/strict';
const { attemptStats, attemptsForConfidence, chanceWithin, costStats, craftVerdict, simulateAttempts } =
  await import('../renderer/src/web/craft/craft-odds.ts');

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

test('caso manual pelos pesos: peso 100 num pool de 1000 = 10% por tentativa', () => {
  const p = 100 / 1000;
  const a = attemptStats(p);
  assert.equal(a.mean, 10);
  assert.equal(a.median, 7); // 1-(0.9^7) = 52%
  assert.equal(a.p90, 22); // 1-(0.9^22) = 90,2%
  assert.ok(Math.abs(chanceWithin(p, 10) - 0.6513) < 0.001);
  assert.equal(attemptsForConfidence(p, 0.5), 7);
});

test('custo muda com o preço do material', () => {
  const cheap = costStats(0.1, 0.5);
  const dear = costStats(0.1, 2);
  assert.equal(cheap.mean, 5);
  assert.equal(dear.mean, 20);
  assert.equal(dear.p90, 44);
});

test('veredito craftar vs comprar', () => {
  const cost = costStats(0.1, 0.5); // média 5, p90 11
  assert.equal(craftVerdict(cost, 15), 'craft'); // até o p90 ganha
  assert.equal(craftVerdict(cost, 4), 'buy'); // média já perde
  assert.equal(craftVerdict(cost, 8), 'close'); // depende da sorte
  assert.equal(craftVerdict(cost, 0), null);
});

test('Monte Carlo com semente fixa é reproduzível e bate com o analítico', () => {
  const a = simulateAttempts(0.1, 20000, 42);
  const b = simulateAttempts(0.1, 20000, 42);
  assert.deepEqual(a, b);
  assert.ok(Math.abs(a.mean - 10) < 0.5, `média simulada ${a.mean}`);
  assert.equal(a.median, 7);
  assert.ok(Math.abs(a.p90 - 22) <= 1, `p90 simulado ${a.p90}`);
});

test('entradas inválidas não fingem precisão', () => {
  assert.equal(attemptStats(0), null);
  assert.equal(attemptStats(1.5), null);
  assert.equal(chanceWithin(0.1, -1), null);
  assert.deepEqual(attemptStats(1), { mean: 1, median: 1, p90: 1 });
});

if (errors) {
  console.log(`\n${errors} de ${checked} testes falharam.`);
  process.exit(1);
}
console.log(`probabilidade de craft: ${checked} testes OK`);
