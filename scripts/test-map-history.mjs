// Usage: npm run test:map-history
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (spec.startsWith('.') && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const h = await import('../renderer/src/web/map-check/history-view.ts');

let checked = 0;
let errors = 0;
function test(name, fn) {
  checked++;
  try {
    fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
}

const MAPS = [
  { id: 'abyss', name: 'Abyss', boss: 'tor gul' },
  { id: 'augury', name: 'Augury', boss: 'uxmal' },
  { id: 'bazaar', name: 'Bazaar', boss: null },
];
const find = (id) => MAPS.find((m) => m.id === id);
const run = (mapId, level, at, secs, deaths = 0) => ({ mapId, seed: null, level, at, secs, deaths });
const RUNS = [run('abyss', 79, 1, 300), run('augury', 80, 2, 200, 1), run('abyss', 80, 3, 100, 2), run('augury', 79, 4, 0), run('gone', 79, 5, 50)];

test('tempo em minutos e segundos', () => {
  assert.equal(h.clock(65), '1:05');
  assert.equal(h.clock(0), '0:00');
  assert.equal(h.clock(59.6), '1:00', 'arredonda sem mostrar 0:60');
  assert.equal(h.clock(4210), '70:10');
});

test('imagem do Waystone pelo nível da área, sempre com um arquivo que existe', () => {
  assert.equal(h.waystoneIcon(65), 'icons/misc/Waystone_Tier_1.png');
  assert.equal(h.waystoneIcon(79), 'icons/misc/Waystone_Tier_15.png');
  assert.equal(h.waystoneIcon(84), 'icons/misc/Waystone_Tier_16.png', 'acima do último');
  assert.equal(h.waystoneIcon(0), 'icons/misc/Waystone_Tier_1.png', 'nível desconhecido');
  for (let lv = 60; lv <= 85; lv++) assert.ok(fs.existsSync(path.join('renderer/public', h.waystoneIcon(lv))), `nível ${lv}`);
});

test('só contam mapas terminados e conhecidos', () => {
  assert.deepEqual(h.finishedRuns(RUNS, find).map((r) => r.at), [1, 2, 3]);
});

test('tempo do mapa sem o tempo parado; mapa salvo por versão antiga usa o tempo que tem', () => {
  const rows = h.mapRows(h.finishedRuns([{ ...run('abyss', 79, 1, 900), played: 300 }, run('abyss', 79, 2, 100), { ...run('bazaar', 79, 3, 50), played: 0 }], find), find);
  assert.deepEqual(rows.map((r) => [r.map.id, r.count, r.avg]), [['abyss', 2, 200]]);
});

test('mapas do mais feito para o menos feito; empate: o mais recente antes', () => {
  const rows = h.mapRows(h.finishedRuns(RUNS, find), find);
  assert.deepEqual(rows.map((r) => [r.map.id, r.count, r.avg, r.last]), [
    ['abyss', 2, 200, 3],
    ['augury', 1, 200, 2],
  ]);
  const tie = h.mapRows([run('abyss', 79, 1, 10), run('bazaar', 79, 2, 10)], find);
  assert.deepEqual(tie.map((r) => r.map.id), ['bazaar', 'abyss']);
});

test('a mesma moeda de várias sessões vira uma linha só, da que vale mais para a que vale menos', () => {
  const it = (name, qty, price, icon = '') => ({ name, icon, qty, price });
  const g = (total, secs, items) => ({ total, secs, maps: 1, items });
  const all = h.sumGains([g(5, 3600, [it('Divine Orb', 5, 1), it('Vaal Orb', 4, 0.01)]), g(-1, 1800, [it('Divine Orb', -2, 1, 'x.png'), it('Vaal Orb', -4, 0.02), it('Omen', 1, 9)])]);
  assert.deepEqual([all.total, all.secs, all.maps], [4, 5400, 2]);
  assert.deepEqual(h.gainRows(all.items), [{ name: 'Omen', icon: '', qty: 1, div: 9 }, { name: 'Divine Orb', icon: 'x.png', qty: 3, div: 3 }], 'o que entrou e saiu igual não aparece');
  assert.deepEqual(h.gainRows([it('Omen', 2, 9), it('Omen', -2, 8)]), [{ name: 'Omen', icon: '', qty: 0, div: 2 }], 'mas aparece se o preço mudou o total');
  assert.equal(h.sumGains([]), null, 'nenhuma sessão lida não é ganho zero');
});

test('hoje, ontem e outros dias, também na virada do mês', () => {
  const now = new Date(2027, 0, 1, 0, 30).getTime();
  assert.equal(h.dayOf(new Date(2027, 0, 1, 0, 5).getTime(), now), 'today');
  assert.equal(h.dayOf(new Date(2026, 11, 31, 23, 59).getTime(), now), 'yesterday');
  assert.equal(h.dayOf(new Date(2026, 11, 30, 23, 59).getTime(), now), null);
});

test('número com sinal: valor pequeno não vira zero', () => {
  const pt = { locale: () => 'pt-BR' };
  assert.equal(h.signedNum(pt, 12.34), '+12,3');
  assert.equal(h.signedNum(pt, -0.05), '−0,05');
  assert.equal(h.signedNum(pt, 0.001), '0');
  assert.equal(h.signedNum(pt, 0), '0');
  assert.equal(h.signedNum(pt, 842), '+842');
});

test('dia e hora no idioma do app', () => {
  const at = new Date(2026, 11, 9, 14, 5).getTime();
  const i18n = (locale) => ({ locale: () => locale, t: (k) => k });
  assert.equal(h.dayLabel(i18n('pt-BR'), at), '09/12');
  assert.equal(h.dayLabel(i18n('en-US'), at), '12/09');
  assert.equal(h.hourLabel(i18n('pt-BR'), at), '14:05');
  assert.match(h.hourLabel(i18n('en-US'), at), /02:05\sPM/);
  assert.equal(h.dayLabel(i18n('pt-BR'), Date.now()), 'hist.today');
});

const { runWithoutMapId } = await import('../renderer/src/web/map-check/session-core.ts');
const { mergeMaps, readWorldMaps } = await import('../dataParser/import-atlas-maps.mjs');
const { maps: ATLAS, skipped: SKIPPED, notRuns: NOT_RUNS } = JSON.parse(fs.readFileSync('renderer/public/data/atlas-maps.json', 'utf8'));

test('áreas com o mesmo nome são um mapa só, com o id que já estava salvo', () => {
  const lua = (id, name, isMap = true) => `\nworldAreas["${id}"] = {\n\tname = "${name}",\n\tbaseName = "${name}",\n\tisMap = ${isMap},\n}`;
  const world = readWorldMaps([lua('MapMarooned', 'Sandspit'), lua('MapSandspit', 'Sandspit'), lua('MapSandspit_NoBoss', 'Sandspit'), lua('MapDocks', 'Docks'), lua('MapHideoutX', 'X'), lua('Map_HildaCampsite', 'Y'), lua('G1_1', 'Z', false)].join(''), NOT_RUNS);
  assert.deepEqual(mergeMaps(world, [{ id: 'sandspit', name: 'Sandspit', boss: 'b' }, { id: 'old', name: 'Old', boss: null }], { docks: 'd' }), [
    { id: 'docks', name: 'Docks', boss: 'd' },
    { id: 'old', name: 'Old', boss: null },
    { id: 'sandspit', name: 'Sandspit', boss: 'b', aliases: ['marooned'] },
  ]);
});

test('chefe do mapa vem do PoB2: sem o título, sem repetir, e o antigo só fica quando o PoB2 não tem nenhum', () => {
  const lua = (id, name, bosses) => `\nworldAreas["${id}"] = {\n\tbaseName = "${name}",\n\tisMap = true,\n\tbossVarieties = {\n${bosses.map((b) => `\t\t"${b}",\n`).join('')}\t},\n}`;
  const world = readWorldMaps(
    [
      lua('MapWoodland', 'Woodland', ['Murtagh, the Engorged', 'Colm, the Rancorous']),
      lua('MapUberBoss_JadeCitadel', 'The Jade Isles', ['Manoki, the Chosen', 'Manoki, the Fevered']),
      lua('MapUberBoss_IronCitadel', 'The Iron Citadel', ['Count Geonor', 'Geonor, the Putrid Wolf']),
      lua('MapVaalFoundry', 'Molten Vault', ['Gulzal, the Living Furnace ']),
      lua('MapInferno', 'Inferno', []),
      lua('MapUniqueInitialTower', 'Precursor Tower', ['Karash, The Dune Dweller']),
      lua('MapPrecursorTower', 'Precursor Tower', ['Precursor Displacer']),
      lua('MapNew', 'New', ['Yama The White']),
    ].join(''),
    NOT_RUNS,
  );
  const old = ['woodland', 'uberboss_jadecitadel', 'uberboss_ironcitadel', 'vaalfoundry', 'inferno', 'precursortower'].map((id) => ({ id, name: id, boss: 'velho' }));
  assert.deepEqual(Object.fromEntries(mergeMaps(world, old, { woodland: 'velho' }).map((m) => [m.id, m.boss])), {
    inferno: 'velho',
    uberboss_ironcitadel: 'geonor',
    vaalfoundry: 'gulzal',
    new: 'yama the white',
    precursortower: 'precursor displacer',
    uberboss_jadecitadel: 'manoki',
    woodland: 'murtagh + colm',
  });
});

test('lista com o chefe que o jogador enfrenta hoje', () => {
  const boss = Object.fromEntries(ATLAS.map((m) => [m.name, m.boss]));
  for (const [map, name] of [['Augury', 'gressor-kul'], ['Willow', 'connal'], ['Caldera', 'the ravenous fang'], ['Fortress', 'pirasha'], ['The Jade Isles', 'manoki']]) assert.equal(boss[map], name, map);
});

test('lista de mapas sem id nem nome repetido, com os da 1.0', () => {
  const ids = ATLAS.flatMap((m) => [m.id, ...(m.aliases ?? [])]);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(ATLAS.map((m) => m.name)).size, ATLAS.length);
  for (const id of ['ashlands', 'docks', 'spring_', 'uberboss_ironcitadel']) assert.ok(ids.includes(id), id);
});

// Against the installed PoB2: a new league brings maps the app would silently leave out.
const areasFile = path.join(process.env.APPDATA ?? '', 'Path of Building Community (PoE2)', 'Data', 'WorldAreas.lua');
if (fs.existsSync(areasFile)) {
  test('os do PoB2 sem "Map" no id também estão na lista', () => {
    const ids = new Set(ATLAS.flatMap((m) => [m.id, ...(m.aliases ?? [])]));
    const areas = fs.readFileSync(areasFile, 'utf8').split(/\nworldAreas\[/).slice(1);
    const tagged = areas.filter((b) => /tags = \{[^}]*"(map|pinnacle_boss)"/.test(b)).map((b) => /^"([^"]+)/.exec(b)[1]).filter((id) => !/^Map/.test(id));
    assert.ok(tagged.length > 20, `${tagged.length}`);
    assert.deepEqual(tagged.filter((id) => !ids.has(runWithoutMapId(id))), []);
  });
  test('todo mapa do PoB2 está na lista (rodar dataParser/import-atlas-maps.mjs)', () => {
    const ids = new Set([...SKIPPED, ...ATLAS.flatMap((m) => [m.id, ...(m.aliases ?? [])])]);
    assert.deepEqual(readWorldMaps(fs.readFileSync(areasFile, 'utf8'), NOT_RUNS).filter((a) => !ids.has(a.id)).map((a) => a.id), []);
  });

  test('o chefe de cada mapa é o do PoB2', () => {
    const now = new Map(mergeMaps(readWorldMaps(fs.readFileSync(areasFile, 'utf8'), NOT_RUNS), ATLAS, {}).map((m) => [m.id, m.boss]));
    assert.deepEqual(ATLAS.filter((m) => m.boss !== now.get(m.id)).map((m) => m.name), []);
  });
}

console.log(errors ? `${errors} erro(s) em ${checked} verificações` : `OK: ${checked} verificações de Mapas e sessões`);
process.exit(errors ? 1 : 0);
