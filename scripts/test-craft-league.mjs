// Usage: npm run test:craft-league
// Forgemarks, Bloodmarks, corruption, catalysts, Liquid Emotions and Hinekora's Lock: how each one works and how it refuses.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { E } from './fixtures/craft-engine.mjs';

const root = path.resolve(import.meta.dirname, '..');
const cache = new Map();
const load = (slug) => cache.get(slug) ?? cache.set(slug, JSON.parse(fs.readFileSync(path.join(root, `renderer/public/data/craft/${slug}.json`), 'utf8'))).get(slug);
const dict = (f) => new Set([...fs.readFileSync(path.join(root, 'renderer/src/web/i18n', f), 'utf8').matchAll(/'(craft\.err\.[\w.]+)'\s*:/g)].map((m) => m[1]));
const KEYS = [dict('en.ts'), dict('pt-BR.ts')];
const cur = (id) => E.CURRENCIES.find((m) => m.id === id) ?? assert.fail(id);
const om = (...ids) => ids.map((id) => E.OMENS.find((o) => o.id === id) ?? assert.fail(id));
let seed = 11;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const RUNS = 300;

let passed = 0;
const failed = [];
function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed.push(`${name}\n  ${e.message.split('\n').slice(0, 4).join(' | ')}`);
  }
}

const fresh = (slug, ilvl = 82) => {
  const d = load(slug);
  return { slug, base: d.bases.at(-1), ilvl, rarity: 'normal', mods: [], sockets: E.defaultSockets(d), socketed: [], cap: E.rareCap(d) };
};
const use = (it, m, oms = [], target) => E.apply(it, load(it.slug), m, oms, rnd, target);
const ok = (r) => (r.ok ? r.item : assert.fail(`recusado (${r.key})`));
const no = (r, key) => {
  assert.equal(r.ok ? 'funcionou' : r.key, key);
  for (const k of KEYS) assert.ok(k.has(key), `${key} sem texto`);
};
const rare = (slug, ilvl) => ok(use(fresh(slug, ilvl), cur('alchemy')));
const full = (it) => {
  for (let r = use(it, cur('exalt')); r.ok; r = use(it, cur('exalt'))) it = r.item;
  return it;
};
const mark = (slug, name) => E.markMaterials(load(slug)).find((m) => m.name === name) ?? assert.fail(`${slug} sem ${name}`);
const side = (it, g) => it.mods.filter((m) => m.row.gen === g);

test('cada tipo de item tem as marcas dele', () => {
  const names = (s) => E.markMaterials(load(s)).map((m) => m.name).join(', ');
  assert.equal(names('Bows'), 'Crimson Iron, Sanguine Iron, Sovereign Iron, Bloodvial of Komaki, Sanguar Resin');
  assert.equal(names('Quivers'), 'Crimson Iron, Sanguine Iron, Sovereign Iron, Sanguar Resin');
  assert.equal(names('Boots_int'), 'Scarlet Hide, Incurable Hide, Undying Hide, Bloodvial of Eldra, Sanguar Thread');
  assert.equal(names('Belts'), 'Scarlet Hide, Incurable Hide, Undying Hide, Bloodvial of Sevira, Sanguar Thread');
  assert.equal(names('Amulets'), 'Vermilion Gold, Auric Gold, Eternal Gold, Bloodvial of Rithva, Bloodvial of Sevira, Sanguar Oil');
  assert.equal(names('Rings'), 'Vermilion Gold, Auric Gold, Eternal Gold, Bloodvial of Rithva, Sanguar Oil');
  assert.equal(names('Ruby'), 'Raw Bloodstone');
});

test('Perfect: o mod escolhido vira marca, a bancada dá outro fraturado do mesmo lado, nível 50 ou o melhor que a família tem', () => {
  const gold = mark('Rings', 'Eternal Gold');
  for (let i = 0; i < RUNS; i++) {
    const it = full(rare('Rings'));
    const t = it.mods[i % it.mods.length];
    const m = ok(use(it, gold, [], t.uid));
    assert.ok(!m.mods.some((x) => x.uid === t.uid) && m.mods.length === it.mods.length);
    const r = E.reforge(m, load('Rings'), rnd);
    ok(r);
    assert.equal(r.added.length, 1);
    assert.ok(r.added[0].fractured && r.added[0].row.gen === t.row.gen);
    const best = Math.max(...load('Rings').mods.filter((x) => x.fam === r.added[0].row.fam && x.gen === t.row.gen && E.variantOf(x) === E.variantOf(r.added[0].row)).map((x) => x.lvl));
    assert.ok(r.added[0].row.lvl >= Math.min(50, best), `nível ${r.added[0].row.lvl}`);
    assert.equal(new Set(r.item.mods.map((x) => x.row.fam)).size, r.item.mods.length, 'família repetida');
  }
});

test('várias marcas saem de uma vez; depois disso não marca nem fratura de novo', () => {
  const gold = mark('Rings', 'Auric Gold');
  for (let i = 0; i < RUNS / 5; i++) {
    let it = full(rare('Rings'));
    const keep = it.mods[0].uid;
    for (const m of it.mods.slice(1)) it = ok(use(it, gold, [], m.uid));
    const r = ok(E.reforge(it, load('Rings'), rnd));
    assert.equal(r.mods.filter((m) => m.fractured).length, 5);
    assert.ok(!r.mods.find((m) => m.uid === keep).fractured);
    no(use(r, gold, [], keep), 'craft.err.markFractured');
    no(use(r, cur('fracture')), 'craft.err.alreadyFractured');
  }
});

test('a família que saiu pode voltar', () => {
  const gold = mark('Boots_int', 'Undying Hide');
  let back = 0;
  for (let i = 0; i < RUNS * 5 && !back; i++) {
    const it = rare('Boots_int');
    const t = it.mods[0];
    if (ok(E.reforge(ok(use(it, gold, [], t.uid)), load('Boots_int'), rnd)).mods.some((m) => m.row.fam === t.row.fam)) back++;
  }
  assert.ok(back);
});

test('marca recusa: item mágico, já fraturado, nível alto na básica, nível baixo na Perfect, sem escolher o mod, na mesma marca', () => {
  const [low, , high] = E.markMaterials(load('Bows'));
  no(use(ok(use(fresh('Bows', 60), cur('transmute'))), low, [], 1), 'craft.err.needRare');
  const it = rare('Bows', 64);
  no(use(ok(use(it, cur('fracture'))), low, [], it.mods[0].uid), 'craft.err.markFractured');
  const top = rare('Bows', 65);
  no(use(top, low, [], top.mods[0].uid), 'craft.err.maxIlvl');
  const poor = rare('Bows', 49);
  no(use(poor, high, [], poor.mods[0].uid), 'craft.err.ilvlLow');
  no(use(it, low), 'craft.err.pickMod');
  const m = ok(use(it, low, [], it.mods[0].uid));
  no(use(m, low, [], m.mods.find((x) => x.mark).uid), 'craft.err.cannotMark');
  no(E.reforge(it, load('Bows'), rnd), 'craft.err.noMarks');
  // Raw Bloodstone has no cap.
  const jewel = rare('Ruby', 82);
  ok(use(jewel, mark('Ruby', 'Raw Bloodstone'), [], jewel.mods[0].uid));
});

test('mod profanado revelado pode ser marcado e o item aceita outro osso; o oculto não', () => {
  const bone = E.boneMaterials(load('Rings'))[2];
  const hid = ok(use(rare('Rings'), bone));
  const gold = mark('Rings', 'Auric Gold');
  no(use(hid, gold, [], hid.mods.find((m) => m.unrevealed).uid), 'craft.err.cannotMark');
  const shown = E.reveal(hid, E.revealOptions(hid, load('Rings'), rnd)[0], rnd);
  const m = ok(use(shown.item, gold, [], shown.added.uid));
  ok(use(m, bone));
});

test('a marca segura a vaga: não entra no Divine, não fratura e o Chaos pode tirar', () => {
  const gold = mark('Rings', 'Auric Gold');
  let gone = 0;
  for (let i = 0; i < RUNS; i++) {
    const it = full(rare('Rings'));
    const m = ok(use(it, gold, [], it.mods[0].uid));
    no(use(m, cur('exalt')), 'craft.err.full');
    const id = m.mods.find((x) => x.mark).uid;
    assert.ok(ok(use(m, cur('divine'))).mods.some((x) => x.uid === id));
    assert.ok(!ok(use(m, cur('fracture'))).mods.find((x) => x.uid === id)?.fractured);
    if (!ok(use(m, cur('chaos'))).mods.some((x) => x.uid === id)) gone++;
  }
  assert.ok(gone > 0);
});

test('Bloodvial: só sufixo, um por item, item nível 65, junto com Forgemark', () => {
  const d = load('Rings');
  const vial = mark('Rings', 'Bloodvial of Rithva');
  const gold = mark('Rings', 'Eternal Gold');
  const low = full(rare('Rings', 64));
  no(use(low, vial, [], side(low, 2)[0].uid), 'craft.err.ilvlLow');
  const seen = new Set();
  for (let i = 0; i < RUNS; i++) {
    const it = full(rare('Rings'));
    no(use(it, vial, [], side(it, 1)[0].uid), 'craft.err.vialSuffix');
    const one = ok(use(it, vial, [], side(it, 2)[0].uid));
    no(use(one, vial, [], side(one, 2).find((m) => !m.mark).uid), 'craft.err.oneBloodmark');
    const r = ok(E.reforge(ok(use(one, gold, [], side(one, 1)[0].uid)), d, rnd));
    const blood = r.mods.filter((m) => m.row.vials);
    assert.ok(blood.length === 1 && blood[0].fractured && blood[0].row.gen === 2);
    seen.add(blood[0].row.id);
  }
  assert.equal(seen.size, d.sources.find((s) => s.id === 'bloodmark').rows.length);
});

test('elmo: a maldição do Bloodvial of Eldra sai sempre entre 30 e 50% menor', () => {
  const d = load('Helmets_int');
  const vial = mark('Helmets_int', 'Bloodvial of Eldra');
  const vals = [];
  for (let i = 0; i < RUNS * 2; i++) {
    const it = full(rare('Helmets_int'));
    const { row, vals: v } = ok(E.reforge(ok(use(it, vial, [], side(it, 2)[0].uid)), d, rnd)).mods.find((m) => m.row.vials);
    if (/^Curse Skills have/.test(row.en)) vals.push(...v);
  }
  assert.ok(vals.length > 20 && vals.every((v) => v >= 30 && v <= 50), vals.join());
});

test('amuleto: cada Bloodvial dá só os mods dele', () => {
  const d = load('Amulets');
  const got = {};
  for (const name of ['Bloodvial of Rithva', 'Bloodvial of Sevira']) {
    got[name] = new Set();
    for (let i = 0; i < RUNS; i++) {
      const it = full(rare('Amulets'));
      const r = ok(E.reforge(ok(use(it, mark('Amulets', name), [], side(it, 2)[0].uid)), d, rnd));
      const b = r.mods.find((m) => m.row.vials);
      assert.ok(b.row.vials.includes(name));
      got[name].add(b.row.id);
    }
  }
  assert.ok(got['Bloodvial of Rithva'].size === 6 && got['Bloodvial of Sevira'].size === 5, JSON.stringify([...Object.values(got)].map((s) => s.size)));
});

test('Sanguar Oil: até nível 35, sobe um tier e fratura; no melhor tier só fratura', () => {
  const oil = mark('Rings', 'Sanguar Oil');
  const high = rare('Rings', 36);
  no(use(high, oil, [], high.mods[0].uid), 'craft.err.maxIlvl');
  const tm = E.tierMap(load('Rings'));
  for (let i = 0; i < RUNS; i++) {
    const it = rare('Rings', 35);
    const t = it.mods[0];
    const r = E.reforge(ok(use(it, oil, [], t.uid)), load('Rings'), rnd);
    assert.ok(ok(r) && r.added[0].fractured && r.added[0].row.fam === t.row.fam);
    assert.equal(E.tierOf(tm, r.added[0].row), Math.max(1, E.tierOf(tm, t.row) - 1));
  }
});

test('Vaal Orb: corrompe e trava; com Omen of Corruption sempre muda; fraturado fica', () => {
  const seen = new Set();
  const always = new Set();
  for (let i = 0; i < RUNS; i++) {
    const it = ok(use(full(rare('Boots_int')), cur('fracture')));
    const r = use(it, cur('vaal'));
    assert.ok(ok(r).corrupted);
    seen.add(r.outcome);
    assert.ok(r.item.mods.some((m) => m.fractured));
    no(use(r.item, cur('exalt')), 'craft.err.corrupted');
    if (r.outcome === 'special') assert.equal(r.item.sockets, it.sockets + 1);
    // Runes still go into the empty sockets of a corrupted item, the extra one included, and never over another rune.
    const rune = E.socketMaterials(load('Boots_int')).find((m) => !m.socket.limit);
    let filled = r.item;
    for (let n = 0; n < r.item.sockets; n++) filled = ok(use(filled, rune));
    assert.equal(filled.socketed.length, r.item.sockets);
    no(use(filled, rune), 'craft.err.socketsFull');
    if (r.outcome === 'enchant') assert.equal(r.item.enchants.length, 1);
    if (r.outcome === 'reroll') assert.ok(r.removed.length >= 1 && r.removed.length <= 3);
    always.add(use(it, cur('vaal'), om('om-corr')).outcome);
  }
  assert.deepEqual([...seen].sort(), ['enchant', 'nothing', 'reroll', 'special']);
  assert.ok(!always.has('nothing') && always.size === 3);
});

test('Vaal Orb em joia: metade das vezes nada, um quarto encantamento, um quarto muda os valores', () => {
  for (const [S, rarity] of [['Ruby', 'rare'], ['Ruby', 'magic'], ['Time-Lost_Sapphire', 'rare'], ['Diamond', 'rare']]) {
    const start = ok(use(fresh(S), cur(rarity === 'rare' ? 'alchemy' : 'transmute')));
    const [came, omen] = [{}, new Set()];
    const n = RUNS * 20;
    for (let i = 0; i < n; i++) {
      const r = use(start, cur('vaal'));
      assert.deepEqual(ok(r).mods.map((m) => m.row), start.mods.map((m) => m.row), 'nenhum modificador entra ou sai');
      assert.equal(!!r.item.enchants, r.outcome === 'enchant');
      if (r.outcome !== 'values') assert.deepEqual(r.item.mods, start.mods);
      came[r.outcome] = (came[r.outcome] ?? 0) + 1 / n;
      omen.add(use(start, cur('vaal'), om('om-corr')).outcome);
    }
    assert.deepEqual(Object.keys(came).sort(), ['enchant', 'nothing', 'values']);
    for (const [what, share] of [['nothing', 0.5], ['enchant', 0.25], ['values', 0.25]]) assert.ok(Math.abs(came[what] - share) < 0.03, `${S} ${rarity}: ${what} em ${came[what]}`);
    assert.deepEqual([...omen].sort(), ['enchant', 'values']);
  }
  // Nothing to change on a normal item: the screen says so instead of showing an empty result.
  for (const S of ['Ruby', 'Rings'])
    for (let i = 0; i < RUNS; i++) {
      const r = use(fresh(S), cur('vaal'));
      assert.ok(ok(r).rarity === 'normal' && !r.item.mods.length && r.outcome === (r.item.enchants ? 'enchant' : 'nothing'), `${S}: ${r.outcome}`);
    }
});

test('Vaal: valor decimal não vira zero', () => {
  const S = 'Time-Lost_Ruby';
  const row = [...load(S).desecrated, ...load(S).mods].find((r) => r.en.includes('(0.1—0.15)')) ?? assert.fail('sem linha decimal');
  const it = ok(E.addManual(fresh(S), row, rnd));
  let seen = 0;
  for (let i = 0; i < RUNS; i++) {
    const r = use(it, cur('vaal'));
    if (r.outcome !== 'values') continue;
    seen++;
    const v = ok(r).mods[0].vals[0];
    assert.ok(v >= 0.07 && v <= 0.19 && v === Number(v.toFixed(2)), String(v));
  }
  assert.ok(seen > 0);
});

test('item santificado não aceita runa', () => {
  const S = 'Boots_int';
  const rune = E.socketMaterials(load(S)).find((m) => m.name === 'Desert Rune');
  no(use({ ...fresh(S), sanctified: true }, rune), 'craft.err.sanctified');
});

test('valor com casas decimais: a Sanctification mexe até 22% e não arredonda para inteiro', () => {
  const near = (S, re, step) => {
    const row = [...load(S).mods, ...load(S).desecrated].find((r) => re.test(r.en));
    const seen = new Set();
    for (let i = 0; i < RUNS; i++) {
      const it = ok(E.addManual({ ...fresh(S), rarity: 'rare' }, row, rnd));
      const [was, now] = [it.mods[0].vals[0], ok(use(it, cur('divine'), om('om-sanct'))).mods[0].vals[0]];
      assert.ok(now >= was * 0.78 - step && now <= was * 1.22 + step, `${S}: ${was} → ${now}`);
      seen.add(now);
    }
    assert.ok(seen.size > 1, S);
  };
  near('Belts', /^Charms gain \(0\.1/, 0.1);
  near('Belts', /^Flasks gain \(0\.3/, 0.01);
  near('Boots_dex', /metres to Dodge Roll/, 0.1);
});

test("Architect's Orb: destrói ou dá o segundo encantamento; Orb of Sacrifice melhora um e tira um mod", () => {
  const d = load('Rings');
  no(use(rare('Rings'), cur('architect')), 'craft.err.needCorrupted');
  let dead = 0;
  let up = 0;
  for (let i = 0; i < RUNS; i++) {
    let r = use(full(rare('Rings')), cur('vaal'));
    while (r.outcome !== 'enchant') r = use(full(rare('Rings')), cur('vaal'));
    const a = ok(use(r.item, cur('architect')));
    if (a.destroyed) {
      dead++;
      no(use(a, cur('architect')), 'craft.err.destroyed');
    } else assert.equal(a.enchants.length, 2);
    const s = ok(use(r.item, E.sacrificeMaterial(d)));
    assert.equal(s.mods.length, r.item.mods.length - 1);
    assert.ok(d.sources.find((x) => x.id === 'sacrifice').rows.some((x) => x.id === s.enchants[0].row.id));
    no(use(s, E.sacrificeMaterial(d)), 'craft.err.noEnchant');
    up++;
  }
  assert.ok(dead > RUNS * 0.35 && dead < RUNS * 0.65 && up);
});

test('Orb of Sacrifice nunca tira o modificador fraturado', () => {
  const d = load('Rings');
  const it = ok(use(full(rare('Rings')), cur('fracture')));
  const kept = it.mods.find((m) => m.fractured);
  const row = d.sources.find((s) => s.id === 'corrupted').rows[0];
  const corrupted = { ...it, corrupted: true, enchants: [{ uid: -1, row, vals: [], src: 'explicit', fractured: false }] };
  const out = new Set();
  for (let i = 0; i < RUNS; i++) {
    const r = use(corrupted, E.sacrificeMaterial(d));
    assert.ok(ok(r).mods.some((m) => m.uid === kept.uid && m.fractured));
    out.add(r.removed[0].uid);
  }
  assert.equal(out.size, it.mods.length - 1, 'qualquer outro pode sair');
  no(use({ ...corrupted, mods: [kept] }, E.sacrificeMaterial(d)), 'craft.err.noRemovable');
});

test('catalisador: até 20 de qualidade, troca o tipo; Omen of Catalysing gasta tudo e puxa o tipo', () => {
  const cat = (k) => E.catalystMaterials(load('Amulets')).find((m) => m.id === 'catalyst:' + k);
  assert.deepEqual([E.catalystMaterials(load('Amulets')).length, E.catalystMaterials(load('Bows')).length, E.catalystMaterials(load('Ruby'))[0].name], [13, 0, 'Refined Flesh Catalyst']);
  const fill = (it, k) => {
    for (let r = use(it, cat(k)); r.ok; r = use(it, cat(k))) it = r.item;
    return it;
  };
  const base = { ...fresh('Amulets'), rarity: 'rare' };
  assert.equal(fill(base, 'life').quality.value, 20);
  assert.equal(ok(use(fill(base, 'life'), cat('fire'))).quality.kind, 'fire');
  no(use(base, cur('exalt'), om('om-cat-exal')), 'craft.err.noQuality');
  const isLife = (r) => r.added[0].row.tags.includes('life');
  let plain = 0;
  let pushed = 0;
  const q = fill(base, 'life');
  for (let i = 0; i < RUNS * 5; i++) {
    if (isLife(use(base, cur('exalt')))) plain++;
    const r = use(q, cur('exalt'), om('om-cat-exal'));
    assert.equal(ok(r).quality, undefined);
    if (isLife(r)) pushed++;
  }
  assert.ok(pushed > plain * 2, `${plain} → ${pushed}`);
});

test('Omen of the Blessed: só o implícito muda', () => {
  const it = rare('Rings');
  const base = load('Rings').bases.find((b) => b.implicit.some((l) => /\(\d/.test(l)));
  const r = ok(use({ ...it, base }, cur('divine'), om('om-blessed')));
  assert.deepEqual(r.mods.map((m) => m.vals), it.mods.map((m) => m.vals));
  assert.ok(r.implicitVals.length);
  no(use({ ...it, base: { ...base, implicit: [] } }, cur('divine'), om('om-blessed')), 'craft.err.noImplicit');
});

test("Hinekora's Lock: o próximo resultado já está decidido e some depois", () => {
  const it = ok(use(full(rare('Rings')), cur('lock')));
  no(use(it, cur('lock')), 'craft.err.locked');
  const text = (r) => ok(r).mods.map((m) => m.row.id + m.vals).join();
  for (const id of ['chaos', 'annul', 'divine']) assert.equal(text(use(it, cur(id))), text(use(it, cur(id))), id);
  assert.equal(ok(use(it, cur('chaos'))).lock, undefined);
});

test('Liquid Emotions: joia rara, tira um e põe o garantido; Contempt abre mais uma vaga e fica fraturado', () => {
  for (const S of ['Ruby', 'Emerald', 'Sapphire', 'Diamond', 'Time-Lost_Ruby', 'Time-Lost_Diamond']) {
    const list = E.liquidMaterials(load(S));
    assert.ok(list.length >= 3, S);
    for (const m of list) {
      no(use(ok(use(fresh(S), cur('transmute'))), m), 'craft.err.needRare');
      no(use(full(rare(S)), m, om('om-sin-crys')), 'craft.err.omen');
      for (let i = 0; i < 40; i++) {
        const r = use(full(rare(S)), m);
        if (!r.ok) {
          assert.equal(r.key, 'craft.err.sameFamily', `${S} ${m.name} ${r.key}`);
          continue;
        }
        assert.ok(r.removed.length === 1 && r.added[0].src === 'essence');
        if (!/Contempt$/.test(m.name)) continue;
        assert.ok(r.added[0].fractured);
        assert.equal(E.totalMax(r.item), 5);
        assert.equal(full(r.item).mods.length, 5);
      }
    }
  }
});

test('Essence of the Sanguar em cajado e varinha, Bloodbound Essence em arma marcial', () => {
  for (const [S, name] of [['Staves', 'Essence of the Sanguar'], ['Wands', 'Essence of the Sanguar'], ['Bows', 'Bloodbound Essence'], ['Quarterstaves', 'Bloodbound Essence']]) {
    const m = E.essenceMaterials(load(S)).find((x) => x.name === name) ?? assert.fail(`${S} sem ${name}`);
    const r = use(full(rare(S)), m);
    assert.ok(ok(r) && r.removed.length === 1 && r.added[0].src === 'essence');
  }
});

test('Essence of the Abyss: o osso entra no lugar da marca do lorde', () => {
  const S = 'Rings';
  const all = E.essenceMaterials(load(S)).filter((x) => /^Essence of the Abyss$/.test(x.name));
  assert.equal(all.length, 1, 'uma só na lista');
  const abyss = all[0];
  const fell = new Set();
  const four = ok(E.apply(fresh(S), load(S), E.CURRENCIES.find((m) => m.id === 'alchemy'), [], rnd));
  for (let i = 0; i < 60; i++) fell.add(ok(use(four, abyss)).mods.at(-1).row.gen);
  assert.equal(fell.size, 2, 'a marca cai de qualquer lado');
  for (let i = 0; i < RUNS / 5; i++) {
    const it = ok(use(full(rare(S)), abyss));
    const old = it.mods.find((m) => m.row.fam === 'EssenceAbyss');
    const r = use(it, E.boneMaterials(load(S))[1]);
    assert.ok(ok(r) && r.removed[0].uid === old.uid && r.added[0].row.gen === old.row.gen && r.added[0].minLvl === 32);
    const other = E.OMENS.find((o) => o.id === (old.row.gen === 1 ? 'om-dex-necro' : 'om-sin-necro'));
    const kept = E.apply(it, load(S), E.boneMaterials(load(S))[1], [other], rnd);
    assert.ok(kept.item.mods.find((m) => m.unrevealed).row.gen === old.row.gen && kept.unspent[0] === other.id);
  }
});

test('marca do lorde: fraturada o osso não tira; presságio de lorde precisa do nível', () => {
  const S = 'Rings';
  const d = load(S);
  const row = d.essences.find((r) => r.fam === 'EssenceAbyss' && r.gen === 1);
  const bone = E.boneMaterials(d)[1];
  const it = ok(E.apply(fresh(S), d, E.CURRENCIES.find((m) => m.id === 'alchemy'), [], rnd));
  const withMark = (ilvl, fractured) => ({ ...it, ilvl, mods: [{ uid: 1, row, vals: [], src: 'essence', fractured }, ...it.mods.filter((m) => m.row.gen === 2)] });
  for (let i = 0; i < 50; i++) assert.ok(ok(use(withMark(82, true), bone)).mods.some((m) => m.uid === 1));
  no(E.apply(withMark(50, false), d, bone, [E.OMENS.find((o) => o.id === 'om-liege')], rnd), 'craft.err.ilvlLow');
});

test("Thrud's Might tira velocidade e dano crítico do sorteio", () => {
  const d = load('Bows');
  const thrud = E.socketMaterials(d).find((m) => m.socket.fam === 'ThrudsMight');
  const pool = E.poolOf(ok(use(fresh('Bows'), thrud)), d);
  assert.ok(d.mods.some((r) => r.tags.includes('speed')) && !pool.some((r) => d.mods.includes(r) && (r.tags.includes('speed') || r.fam === 'CriticalStrikeMultiplier')));
});

test('joia perdida no tempo: a lista de chances tem todos os mods do abismo', () => {
  for (const S of ['Time-Lost_Ruby', 'Time-Lost_Emerald', 'Time-Lost_Sapphire', 'Time-Lost_Diamond']) {
    const d = load(S);
    const seen = E.desecratedGroups(fresh(S), d).flatMap((g) => g.lines);
    assert.ok(seen.length === d.desecrated.length && seen.every((l) => l.chance > 0), `${S}: lista de chances`);
  }
});

test('marca de Sanguar: o que ela guarda continua ocupado', () => {
  const S = 'Rings';
  const d = load(S);
  const life = d.mods.filter((r) => r.fam === 'IncreasedLife' && r.lvl <= 35);
  const mark35 = (row, as) => {
    const it = ok(E.addManual({ ...fresh(S, 35), rarity: 'rare' }, row, rnd, as));
    return ok(use(it, mark(S, 'Sanguar Oil'), [], it.mods[0].uid));
  };
  const kept = mark35(life[0]);
  no(E.addManual(kept, life[1]), 'craft.err.sameFamily');
  for (let i = 0; i < RUNS; i++) {
    const r = ok(E.reforge(full(kept), d, rnd));
    assert.equal(new Set(r.mods.map((m) => m.row.fam)).size, r.mods.length);
  }
  no(use(mark35(life[0], 'desecrated'), E.boneMaterials(d).find((b) => !b.minLvl)), 'craft.err.hasDesecrated');
});

test('mod marcado com Sanguar continua profanado ou de essência depois da bancada', () => {
  const S = 'Rings';
  const d = load(S);
  const bone = E.boneMaterials(d).find((b) => !b.minLvl);
  const raised = (it) => ok(E.reforge(ok(use(it, mark(S, 'Sanguar Oil'), [], it.mods[0].uid)), d, rnd));
  const start = { ...fresh(S, 35), rarity: 'rare' };
  const life = d.mods.find((r) => r.fam === 'IncreasedLife');
  const des = raised(ok(E.addManual(start, life, rnd, 'desecrated')));
  assert.deepEqual([des.mods.length, des.mods[0].src, des.mods[0].fractured, des.mods[0].row.lvl > life.lvl], [1, 'desecrated', true, true]);
  no(use(des, bone), 'craft.err.hasDesecrated');
  const ess = raised({ ...start, mods: [{ uid: -1, row: life, vals: [10], src: 'essence', fractured: false }] });
  assert.equal(ess.mods[0].src, 'essence');
  ok(use(ess, bone));
});

test('linha de corrupção não entra como prefixo nem sufixo', () => {
  const d = load('Bows');
  for (const s of d.sources) for (const r of s.rows) if (r.gen !== 1 && r.gen !== 2) assert.equal(E.addManual(fresh('Bows'), r).ok, false);
});

test('trança de Hinekora: um presságio de outra moeda não muda o resultado nem é gasto', () => {
  for (let i = 0; i < 20; i++) {
    const it = ok(use(rare('Rings'), cur('lock')));
    const [r, w] = [use(it, cur('exalt')), use(it, cur('exalt'), om('om-whit', 'om-echoes'))];
    assert.deepEqual([ok(w).mods.at(-1).row, w.unspent], [ok(r).mods.at(-1).row, ['om-whit', 'om-echoes']]);
  }
});

test('Omen of Corruption: sempre muda, mesmo sem modificador no item', () => {
  for (const S of ['Bows', 'Ruby']) {
    const it = fresh(S);
    for (let i = 0; i < RUNS; i++) {
      const r = ok(use(it, cur('vaal'), om('om-corr')));
      assert.ok(r.enchants?.length || r.sockets > it.sockets || r.quality, S);
    }
  }
});

test('joia Perdida no Tempo: o osso mostra modificador do Abismo', () => {
  for (const S of ['Time-Lost_Ruby', 'Time-Lost_Emerald', 'Time-Lost_Sapphire', 'Time-Lost_Diamond']) {
    const d = load(S);
    const it = ok(use(rare(S), E.boneMaterials(d)[0]));
    const sideHasAbyss = d.desecrated.some((r) => r.gen === E.firstUnrevealed(it).row.gen);
    for (let i = 0; i < 20; i++) assert.equal(E.revealOptions(it, d, rnd).some((r) => d.desecrated.includes(r)), sideHasAbyss, S);
  }
});

if (failed.length) {
  console.log(failed.join('\n'));
  console.log(`craft da liga: ${failed.length} de ${passed + failed.length} falharam`);
  process.exit(1);
}
console.log(`ok (craft da liga) ${passed} regras`);
