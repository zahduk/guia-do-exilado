// Plans one item, crafts it many times with the real engine and sums up the cost.
import fs from 'node:fs';
import path from 'node:path';
import { E } from '../fixtures/craft-engine.mjs';
import { plan, prepare } from './planner.mjs';
import { craftOnce, seeded } from './runner.mjs';

const DATA = path.resolve(import.meta.dirname, '../../renderer/public/data/craft');
const cache = new Map();
const read = (slug) => cache.get(slug) ?? cache.set(slug, JSON.parse(fs.readFileSync(path.join(DATA, slug + '.json'), 'utf8'))).get(slug);
const loadClass = (slug) => (slug.startsWith('Body_Armours') ? E.withRingMods(read(slug), read('Rings')) : read(slug));

// `ms`: time spent crafting; `max`: stops after this many finished items. Costs in Exalted Orbs.
export function craftReport(item, prices, { ms = 10000, max = 400, seed = 1, maxStates = 160000 } = {}) {
  // Some items carry modifiers above their own level (made some other way): the base starts high enough for them.
  const ilvl = Math.max(item.ilvl, ...item.mods.map((m) => m.lvl ?? 0));
  const ctx = prepare(loadClass(item.slug), item, prices, { ilvl });
  const p = plan(ctx, { maxStates });
  if (!p.ok) return { ok: false, notes: ctx.notes };
  const rnd = seeded(seed);
  const stop = Date.now() + ms;
  const costs = [];
  let bases = 0;
  let spent = 0;
  let route = null;
  while (costs.length < max && Date.now() < stop) {
    const r = craftOnce(ctx, p, rnd, { ms: stop - Date.now() });
    bases += r.bases;
    // An unfinished one counts too, or the long ones would vanish from the average.
    spent += r.cost;
    if (!r.ok) break;
    costs.push(r.cost);
    if (!route || r.log.length < route.length) route = r.log;
  }
  costs.sort((a, b) => a - b);
  const at = (q) => costs[Math.min(costs.length - 1, Math.floor(costs.length * q))];
  return { ok: true, ilvl, plan: p.cost, chance: p.chance, made: costs.length, bases, mean: spent / costs.length, badDay: at(0.9), route, notes: ctx.notes };
}
