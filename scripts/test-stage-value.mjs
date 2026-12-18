// Value of a build stage (builds/follow/value/stage-value.ts) and the poe.ninja unique prices (main/src/trade/trade.cjs).
// Usage: npm run test:stage-value
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EMPTY_DATA, loadTradeData, makePriceData, root, runner } from './item-fixtures.mjs';

const V = await import('../renderer/src/web/builds/follow/value/stage-value.ts');
const { test, note, done } = runner('valor da etapa');

const rates = { mirror: 745, exalted: 200, chaos: 30 };
const money = (div, core = 'chaos', r = rates) => V.splitMoney(div, r, core).map((p) => `${p.n} ${p.id}`).join(' + ');

test('moedas: mirror, divine, depois a moeda escolhida', () => {
  assert.equal(money(1000), '1 mirror + 255 divine');
  assert.equal(money(1490), '2 mirror');
  assert.equal(money(250), '250 divine');
  assert.equal(money(3.5), '3 divine + 15 chaos');
  assert.equal(money(3.5, 'exalted'), '3 divine + 100 exalted');
  assert.equal(money(0.5), '15 chaos');
  assert.equal(money(0.5, 'exalted'), '100 exalted');
});

test('menos de 1 chaos aparece em exalted', () => {
  assert.equal(money(0.02), '4 exalted');
  assert.equal(money(0.001), '0.2 exalted');
  assert.equal(money(0.00001), '0.1 exalted');
});

test('o que arredonda para uma moeda inteira vira a moeda', () => {
  assert.equal(money(1.999), '2 divine');
  assert.equal(money(0.999), '1 divine');
  assert.equal(money(744.9), '745 divine');
  assert.equal(money(1489.9), '2 mirror');
  assert.equal(money(2), '2 divine');
});

test('sem cotação: usa a outra moeda ou divine; zero não quebra', () => {
  assert.equal(money(0.5, 'chaos', { mirror: null, exalted: 200, chaos: null }), '100 exalted');
  assert.equal(money(1000, 'chaos', { mirror: null, exalted: 200, chaos: 30 }), '1000 divine');
  assert.equal(money(0.5, 'chaos', { mirror: null, exalted: null, chaos: null }), '0.5 divine');
  assert.equal(money(0), '0 chaos');
});

test('o total em moedas volta ao mesmo valor (erro menor que 1 da moeda mais baixa)', () => {
  const worth = { mirror: rates.mirror, divine: 1, chaos: 1 / rates.chaos, exalted: 1 / rates.exalted };
  for (const core of ['chaos', 'exalted'])
    for (let div = 0.01; div < 3000; div *= 1.037) {
      const parts = V.splitMoney(div, rates, core);
      const back = parts.reduce((a, p) => a + p.n * worth[p.id], 0);
      assert.ok(Math.abs(back - div) <= (div >= 100 ? 0.51 : worth[core] * 0.51 + 1e-9), `${div} -> ${JSON.stringify(parts)}`);
      assert.ok(parts.every((p) => p.n >= 0) && parts.length <= 2);
    }
});

test('único: a base da build, senão a mais anunciada (nunca a versão cara)', () => {
  const lines = [
    { name: "Atziri's Disdain", base: 'Runemastered Gold Circlet', value: 0.3, listings: 1 },
    { name: "Atziri's Disdain", base: 'Gold Circlet', value: 0.005, listings: 9166 },
  ];
  assert.equal(V.uniquePrice(lines, "atziri's disdain", '').value, 0.005);
  assert.equal(V.uniquePrice(lines, "Atziri's Disdain", 'Runemastered Gold Circlet').value, 0.3);
  assert.equal(V.uniquePrice(lines, 'Headhunter', ''), null);
  assert.deepEqual(V.uniqueTypes('ring2'), ['UniqueAccessories']);
  assert.deepEqual(V.uniqueTypes('offhand'), ['UniqueWeapons', 'UniqueArmours']);
});

test('categoria: pelo encaixe, e armas pelo desenho da base ou pelo nome', () => {
  const art = JSON.parse(fs.readFileSync(path.join(root, 'renderer', 'public', 'data', 'equipment-icons.json'), 'utf8')).names;
  const kind = (slot, base) => V.itemKind({ slot, base, name: '' }, art[base.toLowerCase()] ?? '')?.category;
  assert.equal(kind('ring2', 'Ruby Ring'), 'accessory.ring');
  assert.equal(kind('weapon', 'Withered Wand'), 'weapon.wand');
  assert.equal(kind('offhand', 'Tasalian Focus'), 'armour.focus');
  assert.equal(kind('weapon', 'Aegis Quarterstaff'), 'weapon.warstaff');
  assert.equal(kind('weapon', 'Alloy Crossbow'), 'weapon.crossbow');
  assert.equal(kind('weapon', 'Base Nova Crossbow'), 'weapon.crossbow');
  assert.equal(kind('weapon', 'Coisa sem nome'), undefined);
  assert.equal(kind('flask1', 'Ultimate Mana Flask'), 'flask.mana');
  // Every weapon and off-hand art the app has is a known kind.
  const unknown = Object.keys(art).filter((b) => /HMace|HSword|HAxe|Spear|Wand|Staff|staff|Bow|Crossbow|Flail|Sceptre|Focus|Quiver|Buckler|Shield|Talisman|Trap|Claw|Dagger|Cannon/.test(art[b]) && !kind('weapon', b));
  assert.deepEqual(unknown, []);
});

test('tentativas: cada uma pede menos, e nunca larga os mods que fazem o preço', () => {
  assert.deepEqual(V.searchSteps(6, 1).map((s) => [s.count, s.range]), [[6, 10], [5, 20], [4, 30]]);
  assert.deepEqual(V.searchSteps(3, 3).map((s) => s.count), [3, 3, 3]);
  assert.deepEqual(V.searchSteps(1, 0).map((s) => s.count), [1, 1, 1]);
  assert.deepEqual(V.searchSteps(0, 0), []);
  assert.deepEqual([V.minimumFor(5, 10), V.minimumFor(5, 20), V.minimumFor(1, 30), V.minimumFor(120, 10), V.minimumFor(1.5, 10)], [5, 4, 1, 108, 1.3]);
});

const stat = (id, text, value, extra = {}) => ({ key: id, kind: 'stat', tradeId: id, tag: 'explicit', text, value, enabled: true, min: value, max: null, ...extra });

test('busca: mods do preço obrigatórios, os outros "pelo menos N"', () => {
  const stats = [stat('explicit.a', '+5 to Level of all Chaos Spell Skills', 5), stat('explicit.b', '100% increased Spell Damage', 100), stat('explicit.c', '+91 to maximum Energy Shield', 91, { localId: 'explicit.d', preferLocal: true }), stat('explicit.e', '20% increased Cast Speed', 20)];
  const q = V.rareQuery(stats, 'weapon.wand', { count: 3, range: 20 }, 'securable').query;
  assert.deepEqual(q.stats.map((g) => [g.type, g.value.min, g.filters.map((f) => f.id + ':' + f.value.min)]), [
    ['count', 1, ['explicit.a:4']],
    ['count', 2, ['explicit.b:80', 'explicit.c:72', 'explicit.d:72', 'explicit.e:16']],
  ]);
  assert.equal(q.filters.type_filters.filters.category.option, 'weapon.wand');
  assert.equal(q.status.option, 'securable');
  const simple = V.rareQuery(stats, 'weapon.wand', { count: 3, range: 20 }, 'any', true).query;
  assert.deepEqual(simple.stats[1].filters.map((f) => f.id), ['explicit.b', 'explicit.d', 'explicit.e']);
  // Only key mods left: no empty group.
  assert.equal(V.rareQuery(stats.slice(0, 1), 'weapon.wand', { count: 1, range: 10 }, 'any').query.stats.length, 1);
});

test('mods escolhidos: só eles, todos obrigatórios em toda tentativa; sem escolha fica o automático', () => {
  const stats = [stat('explicit.a', '+5 to Level of all Chaos Spell Skills', 5), stat('explicit.b', '100% increased Spell Damage', 100), stat('explicit.c', '+91 to maximum Mana', 91), stat('explicit.e', '20% increased Cast Speed', 20)];
  const ids = stats.map(V.modId);
  assert.deepEqual(V.chosenStats(stats, null), { stats, steps: V.searchSteps(4, 1) });
  // A mod that counts for the price can be left out too.
  const own = V.chosenStats(stats, [ids[1], ids[3]]);
  assert.deepEqual(own.stats.map((s) => s.key), ['explicit.b', 'explicit.e']);
  assert.deepEqual(own.steps.map((s) => [s.count, s.range]), [[2, 10], [2, 20], [2, 30]]);
  for (const step of own.steps) {
    const q = V.rareQuery(own.stats, 'weapon.wand', step, 'any').query;
    assert.deepEqual(q.stats.map((g) => [g.value.min, g.filters.map((f) => f.id)]), [[2, ['explicit.b', 'explicit.e']]]);
  }
  const withKey = V.chosenStats(stats, [ids[0], ids[1]]);
  assert.deepEqual(V.rareQuery(withKey.stats, 'weapon.wand', withKey.steps[2], 'any').query.stats.map((g) => g.value.min), [1, 1]);
  // A choice that no longer fits the item.
  assert.deepEqual(V.chosenStats(stats, ['explicit:outro']).stats, stats);
});

test('marcar e desmarcar: todos marcados volta ao automático e o último não sai', () => {
  const all = ['a', 'b', 'c'];
  assert.deepEqual(V.toggleMod(all, null, 'b'), ['a', 'c']);
  assert.deepEqual(V.toggleMod(all, ['a', 'c'], 'c'), ['a']);
  assert.deepEqual(V.toggleMod(all, ['a'], 'a'), ['a']);
  assert.deepEqual(V.toggleMod(all, ['c'], 'a'), ['a', 'c']);
  assert.equal(V.toggleMod(all, ['a', 'c'], 'b'), null);
  assert.equal(V.toggleMod(['a'], null, 'a'), null);
});

test('preço do raro: meio dos 5 vendedores mais baratos, um por vendedor', () => {
  const p = (...list) => V.typicalPrice(list.map(([account, div]) => ({ account, div })))?.div ?? null;
  assert.equal(p(['isca', 0.01], ['a', 1], ['b', 1.2], ['c', 1.5], ['d', 2], ['e', 90]), 1.2);
  assert.equal(p(['a', 1], ['a', 1], ['a', 1], ['b', 5], ['c', 6]), 5);
  assert.equal(p(['a', 3]), 3);
  assert.equal(p(['a', null], ['b', 0]), null);
  assert.equal(p(), null);
  assert.equal(V.typicalPrice([{ account: 'a', div: 1 }, { account: 'a', div: 2 }, { account: 'b', div: 3 }]).sellers, 2);
});

test('gemas de linhagem e da expedition: cada cópia ligada conta; acento não atrapalha; sem preço aparece para pesquisar', () => {
  const s = (name) => ({ name, support: true });
  const groups = [
    { label: '', enabled: true, gems: [{ name: "Alchemist's Boon", support: false }, s("Uhtred's Exodus"), s('Swift Affliction II')] },
    { label: '', enabled: true, gems: [s("Uhtred's Exodus"), s("Morrigan's Insight"), s("Brutus' Brain"), s('Her Declaration')] },
    { label: '', enabled: false, gems: [s("Uhtred's Exodus")] },
  ];
  const priced = new Map([["Uhtred's Exodus", 14.8], ["Mórrigan's Insight", 7.2], ['Her Declaration', 44]].map(([n, v]) => [V.gemKey(n), v]));
  assert.deepEqual(V.lineageGems({ groups }, priced).map((g) => [g.name, g.div]), [["Uhtred's Exodus", 14.8], ["Uhtred's Exodus", 14.8], ["Morrigan's Insight", 7.2], ["Brutus' Brain", null], ['Her Declaration', 44]]);
});

test('a regra do nome só pega gemas de linhagem no catálogo do app', () => {
  const gems = JSON.parse(fs.readFileSync(path.join(root, 'renderer', 'public', 'data', 'gem-catalog.json'), 'utf8')).gems;
  const all = Object.entries(gems).map(([name, g]) => ({ name, support: g.support }));
  const hit = V.lineageGems({ groups: [{ label: '', enabled: true, gems: all }] }, new Map()).map((g) => g.name);
  for (const n of ["Uhtred's Augury", "Olroth's Hubris", "Vorana's Siege", "Medved's Felling", "Atziri's Communion"]) assert.ok(hit.includes(n), n);
  assert.ok(hit.length >= 70 && hit.length <= 90, String(hit.length));
});

test('total: soma só o que tem preço e conta o que faltou; comum não falta', () => {
  const row = (status, div = 0) => ({ slot: 'ring1', name: '', icon: '', status, div, source: '' });
  assert.deepEqual(V.sumRows([row('ok', 1.5), row('ok', 2), row('common'), row('none'), row('noMods'), row('failed', 9), row('ask'), row('pending')]), { div: 3.5, ask: 2, missing: 3 });
});

test('sem as listas do site nenhum mod é inventado', () => {
  const w = V.wantedStats({ slot: 'ring1', name: '', base: 'Ruby Ring', rarity: 'rare', mods: ['+40 to maximum Life'], implicitCount: 0 }, 'Rings', EMPTY_DATA);
  assert.deepEqual(w, { stats: [], unknown: 1 });
});

const trade = loadTradeData();
if (!trade) note('pulado (sem as listas do site salvas pelo app): reconhecimento dos mods');
else {
  const data = await makePriceData(trade.en);
  test('mods reais: resistências e vida somadas, implícito da base fora', () => {
    const w = V.wantedStats(
      { slot: 'ring1', name: '', base: 'Ruby Ring', rarity: 'rare', implicitCount: 1, mods: ['+25% to Fire Resistance', '+30% to Cold Resistance', '+20% to Lightning Resistance', '+80 to maximum Life', '13% increased Cast Speed', 'Uma linha que o site não conhece'] },
      'Rings',
      data,
    );
    assert.deepEqual(w.stats.map((s) => [s.tradeId.replace(/^.*pseudo_/, ''), s.value]), [['total_elemental_resistance', 75], ['total_life', 80], ['explicit.stat_2891184298', 13]]);
    assert.equal(w.unknown, 1);
  });
}

done();
