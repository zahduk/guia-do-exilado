// Finds the cheapest way to craft an item: which material to use in each situation, and when to drop the item and take another base.
// The odds come from the simulator's own pools; runner.mjs then crafts with the real engine.
import { E } from '../fixtures/craft-engine.mjs';

const C = await import('../../renderer/src/web/craft/craft-core.ts');

const Q = await import('../../renderer/src/web/craft/craft-quality.ts');

const INFLUENCE_FAM = Object.fromEntries(Object.entries(C.INFLUENCE_RUNES).map(([fam, id]) => [id, fam]));
const START_R = 1e8;
const INNER = 8;
const MAX_JUNK = 3;
// The engine's reveal shows this many options.
const REVEALED = 3;
const popcount = (x) => {
  let n = 0;
  for (; x; x &= x - 1) n++;
  return n;
};

export const satisfies = (row, t) => row.gen === t.gen && row.lvl >= t.lvl && C.variantKey(row) === t.key;

const allRows = (d) => [...d.mods, ...d.desecrated, ...d.essences, ...(d.alloys ?? []), ...(d.liquids ?? []), ...(d.sources ?? []).flatMap((s) => s.rows)];

// `item`: { slug, base, ilvl, mods: [{ en, gen, lvl }] }
// A white base, in Exalted Orbs: a guess, the market has no price for it.
const BASE_COST = 5;

export function prepare(raw, item, prices, opts = {}) {
  const base = raw.bases.find((b) => b.name === item.base);
  const data = E.dataFor(raw, base);
  const rows = allRows(data);
  const targets = item.mods.map((m) => {
    const row = rows.find((r) => r.en === m.en && r.gen === m.gen && r.lvl === m.lvl);
    if (!row) throw new Error('modificador fora dos dados: ' + m.en);
    return { key: C.variantKey(row), lvl: row.lvl, gen: row.gen, fam: row.fam, row, en: m.en };
  });
  const price = (n) => prices[n.toLowerCase()];
  const start = { slug: raw.slug, base, ilvl: opts.ilvl ?? item.ilvl, rarity: 'normal', mods: [], sockets: E.defaultSockets(data), socketed: [], cap: E.rareCap(data) };
  let prep = BASE_COST;
  const notes = [];
  // Modifiers of a rune's influence need the rune on the base first.
  const wanted = new Set();
  for (const t of targets) {
    if (data.mods.some((r) => satisfies(r, t)) || data.desecrated.some((r) => satisfies(r, t))) continue;
    for (const s of data.sources ?? []) if (INFLUENCE_FAM[s.id] && s.rows.some((r) => satisfies(r, t))) wanted.add(INFLUENCE_FAM[s.id]);
  }
  // Two modifiers only crafting gives: the rune that allows a second one.
  const onlyCrafted = (t) => ![...data.mods, ...data.desecrated, ...(data.sources ?? []).flatMap((s) => s.rows)].some((r) => satisfies(r, t));
  if (targets.filter(onlyCrafted).length > 1 && data.sockets.some((s) => s.fam === C.ASTRID_FAM)) wanted.add(C.ASTRID_FAM);
  for (const fam of wanted) {
    const s = data.sockets.find((x) => x.fam === fam);
    if (!s) throw new Error('runa fora dos dados: ' + fam);
    start.socketed.push(s);
    const cost = price(s.name.en);
    if (cost === undefined) throw new Error('runa sem preço: ' + s.name.en);
    prep += cost;
    notes.push(s.name.en);
  }
  if (start.socketed.length > start.sockets) throw new Error('mais runas que soquetes');
  return { data, targets, start, prep, notes, price };
}

export function plan(ctx, opts = {}) {
  const { data, targets: T, start, price } = ctx;
  const n = T.length;
  const FULL = (1 << n) - 1;
  const sideMask = [0, 0, 0];
  T.forEach((t, i) => (sideMask[t.gen] |= 1 << i));
  const essMax = C.essenceMax(start);
  const omen = Object.fromEntries(E.OMENS.map((o) => [o.id, o]));
  const cost = (mat, oms = []) => [mat, ...oms].reduce((s, x) => s + (price(x.name) ?? Infinity), 0);

  // --- odds: junk doesn't take its family out of the draw here, so the real cost can come out a little lower ---
  const fake = (mask) => ({ ...start, rarity: 'rare', mods: T.flatMap((t, i) => (mask & (1 << i) ? [{ uid: i, row: t.row, vals: [], src: 'explicit', fractured: false }] : [])) });
  const memo = new Map();
  const caps = (mask) => {
    const k = 'cap' + mask;
    if (!memo.has(k)) memo.set(k, [0, C.sideMax(fake(mask), 1, 'rare'), C.sideMax(fake(mask), 2, 'rare')]);
    return memo.get(k);
  };
  const sum = (rows, weight) => {
    const W = [0, 0, 0];
    const hit = new Array(n).fill(0);
    const same = [0, 0, 0];
    for (const r of rows) {
      const w = weight ? weight(r) : r.w;
      W[r.gen] += w;
      let good = false;
      for (let i = 0; i < n; i++)
        if (satisfies(r, T[i])) {
          hit[i] += w;
          good = true;
        }
      if (!good && T.some((x) => x.fam === r.fam)) same[r.gen] += w;
    }
    return { W, hit, same };
  };
  const open = (rows, it) => {
    const fams = new Set(it.mods.map((m) => m.row.fam));
    return rows.filter((r) => r.w > 0 && r.lvl <= start.ilvl && !fams.has(r.fam) && C.fitsItem(it, r));
  };
  const odds = (mask, min, kind) => {
    const k = mask + '|' + min + '|' + (kind ?? '');
    let o = memo.get(k);
    if (!o) {
      const it = fake(mask);
      const weight = kind ? Q.catalysedWeight({ ...it, quality: { kind, value: 20 } }) : undefined;
      o = sum(C.aboveMinimum(open(C.poolOf(start, data), it), min, start.ilvl), weight);
      memo.set(k, o);
    }
    return o;
  };
  const boneOdds = (mask, bone, gen, lord) => {
    const k = 'b' + mask + bone.id + gen + (lord ?? '');
    let o = memo.get(k);
    if (o) return o;
    const it = fake(mask);
    const rows = C.aboveMinimum(open([...C.poolOf(start, data), ...data.desecrated, ...(bone.altered ? C.sourceRows(data, 'otherworldly') : [])], it).filter((r) => r.gen === gen), bone.minLvl, start.ilvl);
    // One entry per family: how often it is drawn and how much of it is each target.
    const byFam = (list, even) => {
      const fams = new Map();
      for (const r of list) (fams.get(r.fam) ?? fams.set(r.fam, []).get(r.fam)).push(r);
      return [...fams].map(([fam, tiers]) => {
        const w = tiers.reduce((a, r) => a + r.w, 0);
        const hits = T.map((t, i) => [i, tiers.reduce((a, r) => a + (satisfies(r, t) ? r.w : 0), 0) / w]).filter((x) => x[1]);
        return { fam, w: even ? 1 : w, hits };
      });
    };
    const abyss = rows.filter((r) => data.desecrated.includes(r));
    const lords = byFam(lord ? abyss.filter((r) => r.lord === lord) : []);
    const own = byFam(abyss, true);
    const rest = byFam(rows.filter((r) => !data.desecrated.includes(r)));
    const p = new Array(n).fill(0);
    const draw = (list, taken, chance, next) => {
      const left = list.filter((x) => !taken.includes(x.fam));
      const total = left.reduce((a, x) => a + x.w, 0);
      for (const x of left) {
        const q = (chance * x.w) / total;
        for (const [i, share] of x.hits) p[i] += q * share;
        if (taken.length + 1 < REVEALED) next([...taken, x.fam], q);
      }
      return left.length > 0;
    };
    const counts = E.ABYSS_SHARE.map((w, i) => [i + 1, w]).filter(([c]) => c <= own.length && c >= Math.min(own.length, REVEALED - rest.length));
    const sure = counts.reduce((a, x) => a + x[1], 0);
    for (const [want, w] of counts.length ? counts : [[0, 1]]) {
      const fill = (taken, q) => (taken.length < want && draw(own, taken, q, fill)) || draw(rest, taken, q, fill) || draw(own, taken, q, fill);
      if (!draw(lords, [], w / (sure || 1), fill)) fill([], w / (sure || 1));
    }
    o = { p, any: rows.length > 0, lord: lords.length > 0 };
    memo.set(k, o);
    return o;
  };
  // Level band of the bad modifier a bone leaves: the lowest of the options, the easiest one to take off later.
  const boneBands = (bone, gen) => {
    const k = 'bb' + bone.id + gen;
    if (!memo.has(k)) {
      const own = data.desecrated.filter((r) => r.gen === gen && r.lvl <= start.ilvl);
      const abyss = [0, 1, 2].map((b) => own.filter((r) => bandOf(r.lvl) === b).length / (own.length || 1));
      const normal = bandsAt(bone.minLvl, gen);
      const above = (list, b) => list.slice(b).reduce((x, y) => x + y, 0);
      const atLeast = (b) => (own.length ? E.ABYSS_SHARE.reduce((x, w, i) => x + w * above(abyss, b) ** (i + 1) * above(normal, b) ** (REVEALED - i - 1), 0) : above(normal, b) ** REVEALED);
      memo.set(k, [0, 1, 2].map((b) => atLeast(b) - (b < 2 ? atLeast(b + 1) : 0)));
    }
    return memo.get(k);
  };
  // Level band of a bad modifier: Whittling takes a good one when every bad one is above it. Two cuts keep the plan small.
  const levels = [...new Set(T.map((x) => x.lvl))].sort((x, y) => x - y);
  const CUTS = [levels[0], levels[Math.ceil((levels.length - 1) / 2)]];
  const BANDS = 3;
  // How many bad ones of a side are in each band, as one number: Whittling twice in a row needs the next lowest too.
  const IN_BAND = [1, 4, 16];
  const CODES = 64;
  const inBand = (code, b) => (code >> (2 * b)) & 3;
  const leastOf = (code) => (inBand(code, 0) ? 0 : inBand(code, 1) ? 1 : code ? 2 : BANDS);
  const bandOf = (lvl) => (lvl < CUTS[0] ? 0 : lvl < CUTS[1] ? 1 : 2);
  const bandsAt = (min, gen) => {
    const k = 'band' + min + '|' + gen;
    if (!memo.has(k)) {
      const share = [0, 0, 0];
      const pool = C.aboveMinimum(open(C.poolOf(start, data), fake(0)), min, start.ilvl).filter((y) => y.gen === gen);
      const all = pool.reduce((x, y) => x + y.w, 0);
      for (const y of pool) share[bandOf(y.lvl)] += y.w / all;
      memo.set(k, share);
    }
    return memo.get(k);
  };

  // Situation: r rarity; targets m on it, f fractured, c crafted; q fractured junk side; jp/js junk, b1/b2 its level bands; d desecrated (0 none, i+1 target, above n junk: its side and level band).
  const S = [];
  const ids = new Map();
  const idOf = (s) => {
    const k = ((((((((s.r * 64 + s.m) * 64 + s.f) * 4 + s.q) * 5 + s.jp) * 5 + s.js) * (n + 7) + s.d) * 64 + s.c) * CODES + s.b1) * CODES + s.b2;
    let i = ids.get(k);
    if (i === undefined) {
      i = S.length;
      ids.set(k, i);
      S.push(s);
    }
    return i;
  };
  const junkBone = (gen, band) => n + gen + 2 * band;
  const boneSide = (s) => (s.d > n ? ((s.d - n - 1) % 2) + 1 : 0);
  const boneBand = (s) => (s.d > n ? (s.d - n - 1) >> 1 : BANDS);
  const used = (s, gen) => popcount(s.m & sideMask[gen]) + (gen === 1 ? s.jp : s.js) + (boneSide(s) === gen ? 1 : 0) + (s.q & gen ? 1 : 0);
  const cap = (s, gen, r = s.r) => (r === 2 ? caps(s.m)[gen] : r === 1 ? Math.min(1, caps(s.m)[gen]) : 0);
  const freeOn = (s, gen, r) => cap(s, gen, r) - used(s, gen);
  const lowest = (s) => {
    let lvl = Infinity;
    for (let i = 0; i < n; i++) if (s.m & (1 << i) && !(s.f & (1 << i)) && T[i].lvl < lvl) lvl = T[i].lvl;
    return lvl;
  };
  const chances = (b) => (typeof b === 'number' ? [[b, 1]] : [...b]);
  const recode = (s, gen, by, step) => {
    const [j, b] = gen === 1 ? ['jp', 'b1'] : ['js', 'b2'];
    const out = new Map();
    for (const [code, p] of chances(s[b])) for (const [to, q] of step(code)) if (q) out.set(to, (out.get(to) ?? 0) + p * q);
    return { ...s, [j]: s[j] + by, [b]: out };
  };
  const addJunk = (s, gen, min) => recode(s, gen, 1, (code) => bandsAt(min, gen).map((q, x) => [code + IN_BAND[x], q]));
  const dropJunk = (s, gen, low = false) => {
    const j = gen === 1 ? s.jp : s.js;
    return recode(s, gen, -1, (code) => (low ? [[code - IN_BAND[leastOf(code)], 1]] : IN_BAND.map((one, x) => [code - one, inBand(code, x) / j])));
  };
  const merge = (list) => {
    const out = new Map();
    for (const [p, s] of list) {
      if (p <= 0) continue;
      // With this many bad modifiers another base is always cheaper.
      if (s === null || s.jp + s.js + (s.d > n ? 1 : 0) > MAX_JUNK) {
        out.set(-1, (out.get(-1) ?? 0) + p);
        continue;
      }
      for (const [b1, x] of chances(s.b1))
        for (const [b2, y] of chances(s.b2)) {
          if (x * y < 1e-12) continue;
          const k = idOf({ ...s, b1, b2 });
          out.set(k, (out.get(k) ?? 0) + p * x * y);
        }
    }
    return [...out];
  };
  // A side with a target still missing cannot spare a place for something that never leaves.
  const roomFor = (s, gen) => popcount(sideMask[gen]) + (s.q & gen ? 1 : 0) + 1 <= caps(FULL)[gen];

  const addOne = (s, min, side, kind) => {
    const o = odds(s.m, min, kind);
    const gens = [1, 2].filter((g) => (!side || side === g) && freeOn(s, g) > 0);
    const total = gens.reduce((a, g) => a + o.W[g], 0);
    if (!total) return null;
    const out = [];
    for (const g of gens) {
      let junk = o.W[g];
      for (let i = 0; i < n; i++)
        if (T[i].gen === g && !(s.m & (1 << i)) && o.hit[i]) {
          junk -= o.hit[i];
          out.push([o.hit[i] / total, { ...s, m: s.m | (1 << i) }]);
        }
      if (junk > 1e-9) out.push([junk / total, addJunk(s, g, min)]);
    }
    return out;
  };
  const chain = (list, step) => {
    const out = [];
    for (const [p, s] of list) {
      const next = step(s);
      if (!next) return null;
      for (const [p2, s2] of next) out.push([p * p2, s2]);
    }
    return out;
  };
  const without = (s, i) => ({ ...s, m: s.m & ~(1 << i), d: s.d === i + 1 ? 0 : s.d, c: s.c & ~(1 << i) });
  const removeAny = (s, side) => {
    const out = [];
    for (let i = 0; i < n; i++) if (s.m & (1 << i) && !(s.f & (1 << i)) && (!side || T[i].gen === side)) out.push([1, without(s, i)]);
    for (const g of [1, 2]) {
      if (side && side !== g) continue;
      const j = g === 1 ? s.jp : s.js;
      if (j) out.push([j, dropJunk(s, g)]);
      if (boneSide(s) === g) out.push([1, { ...s, d: 0 }]);
    }
    const total = out.reduce((a, x) => a + x[0], 0);
    return total ? out.map(([w, x]) => [w / total, x]) : null;
  };
  const removeLowest = (s) => {
    let low = -1;
    for (let i = 0; i < n; i++) if (s.m & (1 << i) && !(s.f & (1 << i)) && (low < 0 || T[i].lvl < T[low].lvl)) low = i;
    const j = s.jp + s.js;
    if (!j && s.d <= n) return null;
    // A band the lowest free target falls in counts as above it.
    const level = lowest(s);
    const least = Math.min(leastOf(s.b1), leastOf(s.b2), boneBand(s));
    if ((least < 2 ? CUTS[least] : Infinity) > level) return [[1, without(s, low)]];
    // Two in the same band count as equally low.
    const out = [];
    for (const g of [1, 2]) {
      const k = inBand(g === 1 ? s.b1 : s.b2, least);
      if (k) out.push([k, dropJunk(s, g, true)]);
    }
    if (boneBand(s) === least) out.push([1, { ...s, d: 0 }]);
    const total = out.reduce((a, x) => a + x[0], 0);
    return out.map(([w, x]) => [w / total, x]);
  };

  // --- moves ---
  const cur = (id) => E.CURRENCIES.find((m) => m.id === id);
  const three = (id) => [id, id + ':greater', id + ':perfect'].map(cur).filter(Boolean);
  const crafts = [];
  for (const mat of [...E.essenceMaterials(data), ...E.alloyMaterials(data), ...E.liquidMaterials(data)]) {
    const rows = mat.rows ?? [mat.row];
    for (let i = 0; i < n; i++) {
      const share = rows.filter((r) => satisfies(r, T[i])).length / rows.length;
      const row = rows.find((r) => satisfies(r, T[i]));
      if (!share || row.lvl > start.ilvl || cost(mat) === Infinity) continue;
      const removes = ['perfect', 'corrupted', 'alloy', 'liquid'].includes(mat.tier) || !!row.removes;
      crafts.push({ mat, i, share, gen: T[i].gen, removes, frac: /Essence of the Breach$|Liquid Contempt$/.test(mat.name) });
    }
  }
  const bones = E.boneMaterials(data).filter((b) => cost(b) < Infinity && !(b.maxIlvl && start.ilvl > b.maxIlvl) && b.minLvl <= start.ilvl);
  const lordsOf = new Set(T.map((t) => t.row.lord).filter(Boolean));
  const lordOmens = ['weapon', 'jewellery'].includes(data.group) ? E.OMENS.filter((o) => lordsOf.has(o.effect)) : [];
  const marks = E.markMaterials(data).filter((m) => !m.upgrade && cost(m) < Infinity && !(m.maxIlvl && start.ilvl > m.maxIlvl) && (m.vial ? 65 : m.minLvl) <= start.ilvl);
  const vialOdds = (mat, mask) => {
    const rows = C.sourceRows(data, 'bloodmark').filter((r) => r.vials?.includes(mat.vial) && r.lvl <= start.ilvl && r.w > 0);
    return sum(rows.filter((r) => !T.some((t, i) => mask & (1 << i) && t.fam === r.fam)));
  };
  const cats = E.catalystMaterials(data).filter((m) => cost(m) < Infinity && T.some((t) => t.row.tags.includes(m.quality)));
  // Each catalyst gives 1 or 2.
  const CATALYSTS = 14;

  const MOVES = [];
  const move = (name, price, use, steps) => {
    if (price < Infinity) MOVES.push({ name, cost: price, use, group: steps.marks ? name : [steps.mat.action, steps.target ?? '', ...steps.omens.filter((o) => ['sinistral', 'dextral', 'greater', 'whittling', 'light'].includes(o.effect)).map((o) => o.effect)].join(), ...steps });
  };
  const sided = (sin, dex) => [[0, []], [1, [omen[sin]]], [2, [omen[dex]]]];
  for (const mat of three('transmute')) move(mat.name, cost(mat), (s) => (s.r === 0 ? addOne({ ...s, r: 1 }, mat.minLvl) : null), { mat, omens: [] });
  for (const mat of three('augment')) move(mat.name, cost(mat), (s) => (s.r === 1 ? addOne(s, mat.minLvl) : null), { mat, omens: [] });
  for (const mat of three('regal')) move(mat.name, cost(mat), (s) => (s.r === 1 ? addOne({ ...s, r: 2 }, mat.minLvl) : null), { mat, omens: [] });
  move('Orb of Alchemy', cost(cur('alchemy')), (s) => {
    if (s.r === 2 || s.m || s.jp || s.js) return null;
    let list = [[1, { ...s, r: 2 }]];
    for (let i = 0; i < 4 && list; i++) list = chain(list, (x) => addOne(x, 0));
    return list;
  }, { mat: cur('alchemy'), omens: [] });
  const total = (s) => popcount(s.m) + s.jp + s.js + (s.d > n ? 1 : 0) + popcount(s.q);
  for (const mat of three('exalt'))
    for (const [side, oms] of sided('om-sin-exal', 'om-dex-exal')) {
      const list = [[oms, 1, undefined], [[...oms, omen['om-gr-exal']], 2, undefined], ...cats.map((c) => [[...oms, omen['om-cat-exal']], 1, c])];
      for (const [all, k, cat] of list) {
        move([mat, ...all, ...(cat ? [cat] : [])].map((x) => x.name).join(' + '), cost(mat, all) + (cat ? cost(cat) * CATALYSTS : 0), (s) => {
          if (s.r !== 2 || total(s) + k > caps(s.m)[1] + caps(s.m)[2]) return null;
          let out = [[1, s]];
          for (let i = 0; i < k && out; i++) out = chain(out, (x) => addOne(x, mat.minLvl, side || undefined, cat?.quality));
          return out;
        }, { mat, omens: all, catalyst: cat });
      }
    }
  const junky = (s) => s.jp + s.js + (s.d > n ? 1 : 0) > 0;
  for (const mat of three('chaos')) {
    for (const [side, oms] of sided('om-sin-eras', 'om-dex-eras')) move([mat, ...oms].map((x) => x.name).join(' + '), cost(mat, oms), (s) => {
      const out = s.r === 2 && junky(s) ? removeAny(s, side || undefined) : null;
      return out && chain(out, (x) => addOne(x, mat.minLvl));
    }, { mat, omens: oms });
    move(mat.name + ' + Omen of Whittling', cost(mat, [omen['om-whit']]), (s) => {
      const out = s.r === 2 ? removeLowest(s) : null;
      return out && chain(out, (x) => addOne(x, mat.minLvl));
    }, { mat, omens: [omen['om-whit']] });
  }
  const annul = cur('annul');
  for (const [side, oms] of sided('om-sin-ann', 'om-dex-ann')) move([annul, ...oms].map((x) => x.name).join(' + '), cost(annul, oms), (s) => (s.r && junky(s) ? (removeAny(s, side || undefined)?.map(([p, x]) => [p, x.r === 1 && !total(x) ? { ...x, r: 0 } : x]) ?? null) : null), { mat: annul, omens: oms });
  move('Orb of Annulment + Omen of Light', cost(annul, [omen['om-light']]), (s) => (s.d > n ? [[1, { ...s, d: 0 }]] : null), { mat: annul, omens: [omen['om-light']] });
  const fracture = cur('fracture');
  move(fracture.name, cost(fracture), (s) => {
    if (s.r !== 2 || s.f || s.q) return null;
    const good = [];
    for (let i = 0; i < n; i++) if (s.m & (1 << i) && s.d !== i + 1) good.push(i);
    const all = good.length + s.jp + s.js;
    if (all < 4 || !good.length) return null;
    return [...good.map((i) => [1 / all, { ...s, f: 1 << i }]), ...[1, 2].map((g) => [(g === 1 ? s.jp : s.js) / all, roomFor(s, g) ? { ...dropJunk(s, g), q: g } : null])];
  }, { mat: fracture, omens: [] });

  const crys = sided('om-sin-crys', 'om-dex-crys');
  for (const c of crafts) {
    for (const [side, oms] of c.removes && c.mat.tier !== 'liquid' ? crys : [[0, []]]) {
      move([c.mat, ...oms].map((x) => x.name).join(' + '), cost(c.mat, oms), (s) => {
        const bit = 1 << c.i;
        if (s.r !== (c.removes ? 2 : 1) || s.m & bit || popcount(s.c) >= essMax) return null;
        const put = (x) => {
          if (freeOn(x, c.gen, 2) <= 0) return null;
          const got = { ...x, r: 2, m: x.m | bit, c: x.c | bit, f: c.frac ? x.f | bit : x.f };
          return c.share === 1 ? [[1, got]] : [[c.share, got], [1 - c.share, null]];
        };
        if (!c.removes) return put(s);
        const out = removeAny(s, side || (freeOn(s, c.gen) > 0 ? undefined : c.gen));
        return out && chain(out, put);
      }, { mat: c.mat, omens: oms, target: c.i });
    }
  }

  for (const bone of bones)
    for (const [side, oms] of sided('om-sin-necro', 'om-dex-necro'))
      for (const lord of [null, ...lordOmens])
        for (const echo of [false, true]) {
          const all = [...oms, ...(lord ? [lord] : [])];
          const echoCost = echo ? (price(omen['om-echoes'].name) ?? Infinity) : 0;
          if (echoCost === Infinity) continue;
          move([bone, ...all, ...(echo ? [omen['om-echoes']] : [])].map((x) => x.name).join(' + '), cost(bone, all), (s) => {
            if (s.r !== 2 || s.d) return null;
            let sides = [1, 2].filter((g) => !side || g === side);
            if (lord) sides = sides.filter((g) => boneOdds(0, bone, g, lord.effect).lord);
            if (!sides.length) return null;
            const reveal = (x, g) => {
              const o = boneOdds(x.m, bone, g, lord?.effect);
              const order = T.map((_, i) => i).filter((i) => o.p[i] > 0).sort((a, b) => o.p[a] - o.p[b]);
              const out = [];
              let left = 1;
              let missAll = 1;
              for (const i of order) missAll *= 1 - o.p[i];
              for (const i of order) {
                out.push([left * o.p[i] * (echo ? 1 + missAll : 1), { ...x, m: x.m | (1 << i), d: i + 1 }]);
                left *= 1 - o.p[i];
              }
              boneBands(bone, g).forEach((p, b) => out.push([(echo ? missAll * missAll : missAll) * p, { ...x, d: junkBone(g, b) }]));
              out.miss = missAll;
              return out;
            };
            const free = sides.filter((g) => freeOn(s, g) > 0);
            let res;
            let extra = 0;
            if (free.length) {
              const open = free.filter((g) => boneOdds(s.m, bone, g, lord?.effect).any);
              if (!open.length) return null;
              res = open.flatMap((g) => {
                const r = reveal(s, g);
                extra += r.miss / open.length;
                return r.map(([p, x]) => [p / open.length, x]);
              });
            } else {
              const gone = removeAny(s, sides.length === 1 ? sides[0] : undefined);
              if (!gone) return null;
              res = gone.flatMap(([p, x]) => {
                const g = used(x, 1) < used(s, 1) ? 1 : 2;
                const r = reveal(x, g);
                extra += p * r.miss;
                return r.map(([q, y]) => [p * q, y]);
              });
            }
            res.extra = extra * echoCost;
            return res;
          }, { mat: bone, omens: all, echo });
        }

  // Marks: one junk of a side, or all of them, then the bench.
  for (const mat of marks)
    for (const which of mat.vial ? ['s'] : ['p', 's', 'all'])
      move(mat.name + ' + Reforging Bench' + (which === 'all' ? ' (todos os ruins)' : which === 'p' ? ' (prefixo)' : ' (sufixo)'), cost(mat), (s) => {
        if (s.r !== 2 || s.f || s.q) return null;
        const list = which === 'p' ? [1] : which === 's' ? [2] : [...Array(s.jp).fill(1), ...Array(s.js).fill(2)];
        if ((which === 'p' && !s.jp) || (which === 's' && !s.js) || (which === 'all' && list.length < 2)) return null;
        let out = [[1, list.reduce((x, g) => dropJunk(x, g), s)]];
        for (const g of list)
          out = chain(out, (x) => {
            if (!x) return [[1, null]];
            const o = mat.vial ? vialOdds(mat, x.m) : odds(x.m, mat.minLvl);
            const W = o.W[g];
            if (!W) return [[1, null]];
            const res = [];
            let junk = 1;
            for (let i = 0; i < n; i++)
              if (T[i].gen === g && !(x.m & (1 << i)) && o.hit[i]) {
                junk -= o.hit[i] / W;
                res.push([o.hit[i] / W, { ...x, m: x.m | (1 << i), f: x.f | (1 << i) }]);
              }
            // Fractured in the family of a target, it keeps that target out for good.
            const stuck = o.same[g] / W;
            res.push([junk - stuck, roomFor(x, g) && !(x.q & g) ? { ...x, q: x.q | g } : null], [stuck, null]);
            return res;
          });
        out.extra = cost(mat) * (list.length - 1);
        return out;
      }, { mat, omens: [], marks: which });

  // --- every situation that can happen, and what each move does there ---
  const first = idOf({ r: 0, m: 0, f: 0, q: 0, jp: 0, js: 0, d: 0, c: 0, b1: 0, b2: 0 });
  const limit = opts.maxStates ?? 60000;
  const moveOf = [];
  const costOf = [];
  const to = [];
  const prob = [];
  const begin = [0];
  const stateBegin = [0];
  for (let i = 0; i < S.length; i++) {
    if (S.length > limit) throw new Error('situações demais');
    const s = S[i];
    if (s.m !== FULL) {
      const here = popcount(s.m);
      const groups = new Map();
      for (let a = 0; a < MOVES.length; a++) {
        const res = MOVES[a].use(s);
        if (!res) continue;
        const list = merge(res);
        let self = 0;
        let useful = false;
        const wins = new Map();
        for (const [k, p] of list) {
          if (k === i) self += p;
          else useful ||= k !== -1;
          if (k >= 0 && popcount(S[k].m) > here) wins.set(k, p);
        }
        if (!useful || self > 1 - 1e-12) continue;
        const x = { a, list, self, wins, cost: MOVES[a].cost + (res.extra ?? 0) };
        (groups.get(MOVES[a].group) ?? groups.set(MOVES[a].group, []).get(MOVES[a].group)).push(x);
      }
      for (const same of groups.values()) {
        same.sort((x, y) => x.cost - y.cost);
        const kept = [];
        for (const x of same) {
          // Costs more and gives nothing better than a cheaper one of the same kind.
          if (kept.some((y) => [...x.wins].every(([k, p]) => (y.wins.get(k) ?? 0) >= p * (1 - 1e-9)))) continue;
          kept.push(x);
        }
        for (const x of kept) {
          for (const [k, p] of x.list) {
            if (k === i) continue;
            to.push(k);
            prob.push(p / (1 - x.self));
          }
          moveOf.push(x.a);
          costOf.push(x.cost / (1 - x.self));
          begin.push(to.length);
        }
      }
    }
    stateBegin.push(moveOf.length);
  }
  const N = S.length;
  const [mv, co, bg, sb, tt, pp] = [Int32Array.from(moveOf), Float64Array.from(costOf), Int32Array.from(begin), Int32Array.from(stateBegin), Int32Array.from(to), Float64Array.from(prob)];

  // --- cheapest choice in each situation; R = what starting over costs ---
  const order = Int32Array.from([...S.keys()].sort((a, b) => popcount(S[b].m) - popcount(S[a].m) || S[b].r - S[a].r));
  const V = new Float64Array(N).fill(START_R);
  const best = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) if (S[i].m === FULL) V[i] = 0;
  const qOf = (e, R) => {
    let v = co[e];
    for (let k = bg[e]; k < bg[e + 1]; k++) v += pp[k] * (tt[k] < 0 ? R : V[tt[k]]);
    return v;
  };
  // Situations that differ only in the junk loop among themselves (Chaos until it hits): each group is solved exactly for the chosen moves.
  const groups = new Map();
  for (const i of order) {
    const s = S[i];
    if (s.m === FULL) continue;
    const k = [s.r, s.m, s.f, s.q, s.c, s.d > n ? 0 : s.d, s.jp + s.js].join();
    (groups.get(k) ?? groups.set(k, []).get(k)).push(i);
  }
  const place = new Int32Array(N).fill(-1);
  // x = cost + chances · x inside the group; `outside` gives what a step out of it is worth.
  const solve = (group, cols, outside, store) => {
    const on = group.filter((i) => best[i] >= 0);
    const size = on.length;
    if (!size) return;
    on.forEach((i, k) => (place[i] = k));
    const w = size + cols;
    const M = new Float64Array(size * w);
    for (let a = 0; a < size; a++) {
      const e = best[on[a]];
      M[a * w + a] = 1;
      for (let c = 0; c < cols; c++) M[a * w + size + c] = outside(c, -2, e);
      for (let k = bg[e]; k < bg[e + 1]; k++) {
        const j = tt[k];
        if (j >= 0 && place[j] >= 0) M[a * w + place[j]] -= pp[k];
        else for (let c = 0; c < cols; c++) M[a * w + size + c] += pp[k] * outside(c, j);
      }
    }
    for (const i of on) place[i] = -1;
    for (let a = 0; a < size; a++) {
      let top = a;
      for (let b = a + 1; b < size; b++) if (Math.abs(M[b * w + a]) > Math.abs(M[top * w + a])) top = b;
      if (Math.abs(M[top * w + a]) < 1e-14) return;
      if (top !== a) for (let c = a; c < w; c++) [M[a * w + c], M[top * w + c]] = [M[top * w + c], M[a * w + c]];
      for (let b = a + 1; b < size; b++) {
        const g = M[b * w + a] / M[a * w + a];
        if (g) for (let c = a; c < w; c++) M[b * w + c] -= g * M[a * w + c];
      }
    }
    for (let a = size - 1; a >= 0; a--)
      for (let c = 0; c < cols; c++) {
        let v = M[a * w + size + c];
        for (let b = a + 1; b < size; b++) v -= M[a * w + b] * M[b * w + size + c];
        M[a * w + size + c] = v / M[a * w + a];
      }
    for (let a = 0; a < size; a++) store(on[a], M, a * w + size);
  };

  // Full sweeps look at every move, the ones in between only at the chosen; moves far from the best sit out until the last check.
  const live = new Uint8Array(mv.length).fill(1);
  const improve = (R, tol, max) => {
    for (let i = 0; i < N; i++) if (V[i] > R) ((V[i] = R), (best[i] = -1));
    for (let it = 0; it < max; it++) {
      let worst = 0;
      for (const i of order) {
        if (S[i].m === FULL) continue;
        let v = V[i];
        const all = it % 6 === 0;
        for (let e = sb[i]; e < sb[i + 1]; e++) {
          if (!all && !live[e]) continue;
          const q = qOf(e, R);
          if (all) live[e] = q < V[i] + 0.25 * (R - V[i]) + 1e-6 * R ? 1 : 0;
          if (q < v - 1e-7) {
            v = q;
            best[i] = e;
          }
        }
        worst = Math.max(worst, Math.abs(V[i] - v) / (R - v + 1e-6 * R));
        V[i] = v;
      }
      if (worst < tol) {
        if (it % 6 === 0) return it + 1;
        it += 5 - (it % 6);
        continue;
      }
      const step = (_, j, e) => (j === -2 ? co[e] : j < 0 ? R : V[j]);
      for (let k = 0; k < INNER; k++) {
        let moved = 0;
        for (const group of groups.values())
          solve(group, 1, step, (i, M, at) => {
            const v = M[at];
            if (!(v < V[i])) return;
            moved = Math.max(moved, (V[i] - v) / (R - v + 1e-6 * R));
            V[i] = v;
          });
        if (moved < tol) break;
      }
    }
    return max;
  };
  // What following the chosen moves costs until the item is done or dropped, and how often it is dropped.
  const again = new Float64Array(N).map((_, i) => (S[i].m === FULL ? 0 : 1));
  const spent = new Float64Array(N);
  const follow = () => {
    const seen = new Uint8Array(N);
    const todo = [first];
    seen[first] = 1;
    while (todo.length) {
      const e = best[todo.pop()];
      if (e < 0) continue;
      for (let k = bg[e]; k < bg[e + 1]; k++)
        if (tt[k] >= 0 && !seen[tt[k]]) {
          seen[tt[k]] = 1;
          todo.push(tt[k]);
        }
    }
    for (let i = 0; i < N; i++) if (best[i] < 0 && S[i].m !== FULL) ((again[i] = 1), (spent[i] = 0));
    const used = [...groups.values()].map((g) => g.filter((i) => seen[i])).filter((g) => g.length);
    const step = (c, j, e) => (j === -2 ? (c ? co[e] : 0) : j < 0 ? (c ? 0 : 1) : c ? spent[j] : again[j]);
    for (let it = 0; it < 3000; it++) {
      let worst = 0;
      for (const group of used)
        solve(group, 2, step, (i, M, at) => {
          worst = Math.max(worst, Math.abs(M[at] - again[i]) / (1 - M[at] + 1e-6), Math.abs(M[at + 1] - spent[i]) / (M[at + 1] + 1e-9));
          again[i] = M[at];
          spent[i] = M[at + 1];
        });
      if (worst < 1e-5) break;
    }
    return again[first];
  };
  let R = START_R;
  let share = 1;
  for (let round = 0; round < 40; round++) {
    improve(R, 1e-3, 400);
    share = follow();
    if (share >= 1 - 1e-13) return { ok: false };
    const next = (ctx.prep + spent[first]) / (1 - share);
    const done = next > R * (1 - 1e-3);
    // Values only go down from here: a pair of moves that swap one modifier for another never looks like progress.
    R = Math.min(R, next);
    if (done) break;
  }

  improve(R, 1e-4, 200);

  // What the item in hand looks like to the plan.
  const look = (it) => {
    const s = { r: it.rarity === 'rare' ? 2 : it.rarity === 'magic' ? 1 : 0, m: 0, f: 0, q: 0, jp: 0, js: 0, d: 0, c: 0, b1: 0, b2: 0 };
    for (const m of it.mods) {
      const i = T.findIndex((t, k) => !(s.m & (1 << k)) && satisfies(m.row, t));
      if (i >= 0) {
        s.m |= 1 << i;
        if (m.fractured) s.f |= 1 << i;
        if (m.src === 'desecrated') s.d = i + 1;
        if (m.src === 'essence') s.c |= 1 << i;
      } else if (m.fractured) s.q |= m.row.gen;
      else if (m.src === 'desecrated') s.d = junkBone(m.row.gen, bandOf(m.row.lvl));
      else {
        const [j, b] = m.row.gen === 1 ? ['jp', 'b1'] : ['js', 'b2'];
        s[j]++;
        s[b] += IN_BAND[bandOf(m.row.lvl)];
      }
    }
    return s;
  };
  const lockedJunk = (it, s, gen) => it.mods.filter((m) => m.fractured && m.row.gen === gen && !T.some((t, i) => s.m & (1 << i) && satisfies(m.row, t))).length;
  const stuck = (it, s) => lockedJunk(it, s, 1) > 1 || lockedJunk(it, s, 2) > 1 || it.mods.some((m) => m.fractured && T.some((t, i) => !(s.m & (1 << i)) && t.fam === m.row.fam));
  const value = (it) => {
    const s = look(it);
    if (stuck(it, s)) return { v: R, id: -1 };
    const i = ids.get(((((((((s.r * 64 + s.m) * 64 + s.f) * 4 + s.q) * 5 + s.jp) * 5 + s.js) * (n + 7) + s.d) * 64 + s.c) * CODES + s.b1) * CODES + s.b2);
    return i === undefined ? { v: R, id: -1 } : { v: V[i], id: i };
  };
  // Moves from the cheapest to the dearest, only the ones better than starting over.
  const ranked = (id) => {
    const out = [];
    for (let e = sb[id]; e < sb[id + 1]; e++) {
      const q = qOf(e, R);
      // A white base has nothing to lose: the best first step is always taken.
      if (q >= R && id !== first) continue;
      let gain = 0;
      for (let k = bg[e]; k < bg[e + 1]; k++) if (tt[k] >= 0) gain |= S[tt[k]].m & ~S[id].m;
      out.push([q, MOVES[mv[e]], gain]);
    }
    return out.sort((a, b) => a[0] - b[0]);
  };
  // Targets that cannot come while a bad modifier stays: it has their family, or a damage type that keeps them out.
  const blocked = (it) => {
    const { m } = look(it);
    const bad = it.mods.filter((x) => !T.some((t) => satisfies(x.row, t)));
    return T.reduce((mask, t, i) => (!(m & (1 << i)) && bad.some((x) => x.row.fam === t.fam || C.keptOut(t.row, x.row)) ? mask | (1 << i) : mask), 0);
  };
  return { ok: true, blocked, cost: R, chance: 1 - share, value, ranked, done: (it) => look(it).m === FULL };
}
