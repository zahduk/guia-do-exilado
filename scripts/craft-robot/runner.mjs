// Crafts with the real engine, following the plan. No undo and no picked modifiers: when it goes wrong, another base.
import { E } from '../fixtures/craft-engine.mjs';
import { satisfies } from './planner.mjs';

const CATALYST_FULL = 20;

export function seeded(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One move on the item in hand. Returns the new item, what it spent, or null when the simulator refuses it.
function step(it, ctx, p, move, rnd, spend) {
  const { data, targets } = ctx;
  if (move.marks) {
    const good = (m) => targets.some((t) => satisfies(m.row, t));
    const bad = it.mods.filter((m) => !good(m) && !m.fractured && m.src !== 'desecrated');
    const picked = move.marks === 'all' ? bad : bad.filter((m) => m.row.gen === (move.marks === 'p' ? 1 : 2)).slice(0, 1);
    let cur = it;
    for (const m of picked) {
      const r = E.apply(cur, data, move.mat, [], rnd, m.uid);
      if (!r.ok) return null;
      cur = r.item;
      spend(move.mat);
    }
    const r = E.reforge(cur, data, rnd);
    return r.ok ? r.item : null;
  }
  let cur = it;
  if (move.catalyst)
    while ((cur.quality?.kind === move.catalyst.quality ? cur.quality.value : 0) < CATALYST_FULL) {
      const r = E.apply(cur, data, move.catalyst, [], rnd);
      if (!r.ok) return null;
      cur = r.item;
      spend(move.catalyst);
    }
  const r = E.apply(cur, data, move.mat, move.omens, rnd);
  if (!r.ok) return null;
  spend(move.mat, ...move.omens);
  if (move.mat.action !== 'desecrate') return r.item;
  const show = () => E.revealOptions(r.item, data, rnd).map((row) => E.reveal(r.item, row, rnd).item).sort((a, b) => p.value(a).v - p.value(b).v);
  let options = show();
  if (move.echo && !options.some((o) => targets.some((t) => satisfies(o.mods.find((m) => !it.mods.some((x) => x.uid === m.uid) && m.src === 'desecrated').row, t)))) {
    spend(E.OMENS.find((o) => o.id === 'om-echoes'));
    options = show();
  }
  return options[0] ?? null;
}

const ONLY_ADDS = ['transmute', 'augment', 'regal', 'exalt', 'desecrate'];

export function craftOnce(ctx, p, rnd, opts = {}) {
  let cost = 0;
  let bases = 0;
  const spend = (...mats) => {
    for (const m of mats) {
      cost += ctx.price(m.name);
    }
  };
  const stop = Date.now() + (opts.ms ?? 60000);
  for (;;) {
    bases++;
    cost += ctx.prep;
    let it = { ...ctx.start, mods: [], socketed: [...ctx.start.socketed] };
    const log = [];
    for (;;) {
      if (p.done(it)) return { ok: true, item: it, cost, bases, log };
      if (Date.now() > stop) return { ok: false, cost, bases };
      const at = p.value(it);
      let next = null;
      const blocked = p.blocked(it);
      if (at.id >= 0)
        for (const [, move, gain] of p.ranked(at.id)) {
          // The plan does not see a bad modifier keeping a target out: adding one more would never bring it.
          if (gain && !(gain & ~blocked) && ONLY_ADDS.includes(move.mat.action)) continue;
          next = step(it, ctx, p, move, rnd, spend);
          if (next) {
            log.push(move.name);
            break;
          }
        }
      if (!next) break;
      it = next;
    }
  }
}
