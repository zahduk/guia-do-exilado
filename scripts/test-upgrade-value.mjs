// Cost-benefit ranking of the Upgrader. Usage: npm run test:upgrade-value
import assert from 'node:assert/strict';

const { gainPerDivine, dpsPerDivine, sortByValuePerDivine, listingAgeDays, breaksBuild, medianPriceDiv } =
  await import('../renderer/src/web/upgrader/pob-upgrade-value.ts');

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

const item = (score, price, extra = {}) => ({
  score_percent: score,
  dps_pct: score,
  ehp_pct: 0,
  price_div: price,
  indexed: '',
  ...extra,
});

test('ganho por divine: +8% por 4 div = 2%/div', () => {
  assert.equal(gainPerDivine(item(8, 4)), 2);
  assert.equal(dpsPerDivine(item(8, 4)), 2);
});

test('sem preço convertível não há ganho por divine', () => {
  assert.equal(gainPerDivine(item(8, null)), null);
  assert.equal(gainPerDivine(item(8, 0)), null);
});

test('ranking: o barato que rende mais por divine ganha do caro absoluto', () => {
  const caro = item(10, 100, { indexed: 'caro' }); // 0,1%/div
  const barato = item(4, 2, { indexed: 'barato' }); // 2%/div
  const semPreco = item(50, null, { indexed: 'sem-preco' });
  const ranked = sortByValuePerDivine([caro, semPreco, barato]);
  assert.deepEqual(
    ranked.map((i) => i.indexed),
    ['barato', 'caro', 'sem-preco'],
  );
});

test('ranking não muda a lista original', () => {
  const list = [item(1, 10), item(9, 1)];
  sortByValuePerDivine(list);
  assert.equal(list[0].score_percent, 1);
});

test('idade do anúncio em dias, com data inválida virando null', () => {
  const now = Date.parse('2026-12-11T12:00:00Z');
  assert.equal(listingAgeDays('2026-12-08T12:00:00Z', now), 3);
  assert.equal(listingAgeDays('', now), null);
  assert.equal(listingAgeDays('ontem', now), null);
  assert.equal(listingAgeDays('2026-12-12T12:00:00Z', now), 0);
});

test('quebra a build só com aviso crítico', () => {
  assert.equal(breaksBuild(item(5, 1, { warnings: [{ code: 'RES_CAP_LOST', severity: 'critical' }] })), true);
  assert.equal(breaksBuild(item(5, 1, { warnings: [{ code: 'RES_DEFICIT_WORSENED', severity: 'high' }] })), false);
  assert.equal(breaksBuild(item(5, 1)), false);
});

test('mediana de preço ignora anúncio sem preço', () => {
  assert.equal(medianPriceDiv([item(1, 1), item(1, 3), item(1, 100), item(1, null)]), 3);
  assert.equal(medianPriceDiv([item(1, 2), item(1, 4)]), 3);
  assert.equal(medianPriceDiv([item(1, null)]), null);
});

if (errors) {
  console.log(`\n${errors} de ${checked} testes falharam.`);
  process.exit(1);
}
console.log(`custo-benefício do upgrader: ${checked} testes OK`);
