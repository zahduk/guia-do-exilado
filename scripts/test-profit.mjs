// Net worth / profit-per-hour logic. Usage: npm run test:profit
import assert from 'node:assert/strict';
const { parseProfitState, snapshotTotal, snapshotDelta, grossProfit, netProfit, perHour, median, strategySummaries } =
  await import('../renderer/src/web/profit/profit-logic.ts');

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

test('exemplo manual: sessão de 2h, 10 -> 16 div, comprou item de 4', () => {
  const s = { id: '1', at: 1, label: 'Breach', minutes: 120, startDiv: 10, endDiv: 16, purchasesDiv: 4 };
  assert.equal(grossProfit(s), 10); // farmou 10
  assert.equal(netProfit(s), 6); // ficaram 6
  assert.equal(perHour(grossProfit(s), s.minutes), 5);
  assert.equal(perHour(netProfit(s), s.minutes), 3);
  assert.equal(perHour(10, 0), null);
});

test('snapshot soma baú + currency e delta é dentro da mesma liga', () => {
  const snaps = [
    { id: 'a', at: 1, league: 'Conquerors', character: '', stashDiv: 5, currencyDiv: 5, note: '' },
    { id: 'b', at: 2, league: 'Standard', character: '', stashDiv: 100, currencyDiv: 0, note: '' },
    { id: 'c', at: 3, league: 'Conquerors', character: '', stashDiv: 9, currencyDiv: 5, note: '' },
  ];
  assert.equal(snapshotTotal(snaps[0]), 10);
  assert.equal(snapshotDelta(snaps, 0), null);
  assert.equal(snapshotDelta(snaps, 2), 4);
});

test('mediana não distorce com drop rara', () => {
  assert.equal(median([2, 3, 100]), 3);
  assert.equal(median([2, 4]), 3);
  assert.equal(median([]), null);
  const sessions = [2, 3, 100].map((rate, i) => ({
    id: String(i), at: i, label: 'Breach', minutes: 60, startDiv: 0, endDiv: rate, purchasesDiv: 0,
  }));
  sessions.push({ id: 'x', at: 9, label: 'Expedition', minutes: 60, startDiv: 0, endDiv: 4, purchasesDiv: 0 });
  const [first, second] = strategySummaries(sessions);
  assert.equal(first.label, 'Expedition'); // mediana 4 > mediana 3 do Breach
  assert.equal(second.medianGrossPerHour, 3);
  assert.equal(second.sessions, 3);
  assert.equal(second.hours, 3);
});

test('estado quebrado ou adulterado não quebra a tela', () => {
  assert.deepEqual(parseProfitState(null), { snapshots: [], sessions: [] });
  assert.deepEqual(parseProfitState('{ops'), { snapshots: [], sessions: [] });
  const s = parseProfitState(JSON.stringify({
    snapshots: [{ id: 'a', at: 5, league: 'L', stashDiv: -3, currencyDiv: 'x' }, { sem: 'id' }],
    sessions: [{ id: 'b', at: 6, label: 'Breach', minutes: -10, startDiv: 1, endDiv: 2 }],
  }));
  assert.equal(s.snapshots.length, 1);
  assert.equal(s.snapshots[0].stashDiv, 0);
  assert.equal(s.sessions[0].minutes, 0);
});

if (errors) {
  console.log(`\n${errors} de ${checked} testes falharam.`);
  process.exit(1);
}
console.log(`patrimônio e lucro/hora: ${checked} testes OK`);
