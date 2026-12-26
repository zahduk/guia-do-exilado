// The robot crafts real items from the ladder with the simulator's engine: the average cost has to match the plan.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { E } from './fixtures/craft-engine.mjs';
import { plan, prepare } from './craft-robot/planner.mjs';
import { craftReport } from './craft-robot/report.mjs';
import { craftOnce, seeded } from './craft-robot/runner.mjs';

const read = (f) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', f), 'utf8'));
const prices = read('craft-robot-prices.json');
const QUICK = read('craft-robot-items.json').filter((i) => i.quick);

assert.ok(QUICK.length >= 5, 'poucos itens rápidos');
for (const [i, item] of QUICK.entries()) {
  const r = craftReport(item, prices, { ms: 60000, max: 150, seed: 11 + i });
  assert.ok(r.ok, `${item.base}: sem rota`);
  assert.equal(r.made, 150, `${item.base}: só ${r.made} prontos`);
  assert.ok(Math.abs(r.mean / r.plan - 1) < 0.25, `${item.base}: previsto ${r.plan.toFixed(0)}, real ${r.mean.toFixed(0)}`);
}
console.log(`ok (robô de craft) ${QUICK.length} itens craftados 150 vezes`);

// A bad modifier that keeps a target out: the robot used to repeat for ever the bone that could never bring it.
const wands = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../renderer/public/data/craft/Wands.json'), 'utf8'));
const find = (list, en) => list.find((r) => r.en === en);
const target = (r) => ({ en: r.en, gen: r.gen, lvl: r.lvl });
const chaos = find(wands.mods, '+4 to Level of all Chaos Spell Skills');
const damage = find(wands.mods, '(52—57)% more Spell Damage');
const shock = find(wands.mods, '(71—80)% increased chance to Shock');
const mod = (row, uid) => ({ uid, row, vals: [], src: 'explicit', fractured: false });
const ctx = prepare(wands, { slug: 'Wands', base: 'Siphoning Wand', ilvl: 80, mods: [target(chaos), target(damage)] }, prices);
const p = plan(ctx);
const wand = (...mods) => ({ ...ctx.start, rarity: 'rare', mods });

assert.equal(p.blocked(wand(mod(damage, 1), mod(shock, 2))), 1, 'chance de choque impede o nível de Caos');
assert.equal(p.blocked(wand(mod(damage, 1))), 0);
// With the target kept out, a move that could only bring it is skipped, even when the plan likes it best.
const use = (name, action) => ({ name, mat: E.CURRENCIES.find((m) => m.action === action), omens: [] });
const moves = [[1, use('transmute', 'transmute'), 1], [2, use('alchemy', 'alchemy'), 0]];
const follow = (kept) => craftOnce(ctx, { value: () => ({ v: 0, id: 0 }), ranked: () => moves, blocked: () => kept, done: (it) => it.rarity !== 'normal' }, seeded(1), { ms: 1000 }).log;
assert.deepEqual(follow(1), ['alchemy']);
assert.deepEqual(follow(0), ['transmute']);
console.log('ok (robô de craft) não insiste em moeda que não traz o alvo');
