// Conquerors league tracker state/logic. Usage: npm run test:league
import assert from 'node:assert/strict';
import path from 'node:path';
import { registerHooks } from 'node:module';

registerHooks({
  resolve: (spec, ctx, next) =>
    (spec.startsWith('./') || spec.startsWith('../')) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx),
});
const { parseLeagueState, rewardsEarned, nextRewardAt, commanderLeftMs, canAddCommander } =
  await import('../renderer/src/web/league/conquerors-logic.ts');
const { FACTIONS, FORGEMARK_MATERIALS, CHALLENGE_REWARDS } = await import('../renderer/src/web/league/conquerors-data.ts');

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

test('estado vazio e estado quebrado viram o padrão', () => {
  assert.deepEqual(parseLeagueState(null), { faction: '', battlesDone: 0, challengesDone: 0, commanders: [] });
  assert.equal(parseLeagueState('{quebrado').faction, '');
});

test('estado salvo é limitado aos tetos da liga', () => {
  const s = parseLeagueState(JSON.stringify({ faction: 'karui', battlesDone: 99, challengesDone: 99, commanders: [] }));
  assert.equal(s.battlesDone, 23);
  assert.equal(s.challengesDone, 8);
  assert.equal(parseLeagueState(JSON.stringify({ faction: 'outra' })).faction, '');
});

test('no máximo 3 comandantes, mesmo com estado adulterado', () => {
  const many = Array.from({ length: 6 }, (_, i) => ({ id: String(i), name: 'C' + i, returnsAt: 0, note: '' }));
  const s = parseLeagueState(JSON.stringify({ commanders: many }));
  assert.equal(s.commanders.length, 3);
  assert.equal(canAddCommander(s), false);
  assert.equal(canAddCommander(parseLeagueState(null)), true);
});

test('recompensas do set Lordsworn em 2/4/6/8 desafios', () => {
  assert.deepEqual([...CHALLENGE_REWARDS], [2, 4, 6, 8]);
  assert.equal(rewardsEarned(0), 0);
  assert.equal(rewardsEarned(3), 1);
  assert.equal(rewardsEarned(8), 4);
  assert.equal(nextRewardAt(0), 2);
  assert.equal(nextRewardAt(2), 4);
  assert.equal(nextRewardAt(8), null);
});

test('comandante: parado, em missão e já de volta', () => {
  const now = 1_000_000;
  assert.equal(commanderLeftMs({ id: '1', name: '', returnsAt: 0, note: '' }, now), null);
  assert.equal(commanderLeftMs({ id: '1', name: '', returnsAt: now + 60_000, note: '' }, now), 60_000);
  assert.equal(commanderLeftMs({ id: '1', name: '', returnsAt: now - 5, note: '' }, now), 0);
});

test('dados da liga: 3 facções e materiais por tipo de item', () => {
  assert.equal(FACTIONS.length, 3);
  assert.equal(FORGEMARK_MATERIALS[0].tiers[0], 'Crimson Iron');
  assert.equal(FORGEMARK_MATERIALS[3].tiers[0], 'Raw Bloodstone');
});

if (errors) {
  console.log(`\n${errors} de ${checked} testes falharam.`);
  process.exit(1);
}
console.log(`liga Conquerors: ${checked} testes OK`);
