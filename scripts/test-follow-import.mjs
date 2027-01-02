// Usage: npm run test:follow-import (offline: every site is answered by the trimmed captures in scripts/fixtures/follow)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const input = require('../main/src/follow/import-input.cjs');
const net = require('../main/src/follow/import-net.cjs');
const pasteMod = require('../main/src/follow/import-paste.cjs');
const mobalytics = require('../main/src/follow/import-mobalytics.cjs');
const maxroll = require('../main/src/follow/import-maxroll.cjs');
const ninja = require('../main/src/follow/import-ninja.cjs');
const common = require('../main/src/follow/import-common.cjs');
const store = require('../main/src/follow/follow-store.cjs');
const errors = require('../main/src/follow/follow-errors.cjs');
const { importBuild } = require('../main/src/follow/follow-import.cjs');

const root = path.resolve(import.meta.dirname, '..');
const fixtures = path.join(root, 'scripts', 'fixtures', 'follow');
const fixture = (name) => JSON.parse(fs.readFileSync(path.join(fixtures, name), 'utf8'));
const pobCode = fs.readFileSync(path.join(fixtures, 'pob-zahduk.txt'), 'utf8').trim();
let errorsFound = 0;
let checked = 0;
const ok = (cond, msg) => {
  checked++;
  if (!cond && ++errorsFound <= 30) console.log('ERRO: ' + msg);
};
const same = (a, b, msg) =>
  ok(
    JSON.stringify(a) === JSON.stringify(b),
    `${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`,
  );
const codeOf = async (fn) => {
  try {
    await fn();
    return 'ok';
  } catch (err) {
    return err?.code || String(err);
  }
};

// --- what the player pasted ---
const kind = (text) => {
  const c = input.classifyInput(text);
  return c.error ? `erro:${c.error}` : c.kind;
};
same(kind(''), 'erro:empty', 'texto vazio');
same(kind('   \n '), 'erro:empty', 'só espaços');
same(kind(pobCode), 'pob-code', 'código do PoB');
same(
  kind(pobCode.slice(0, 200) + '\n' + pobCode.slice(200)),
  'pob-code',
  'código do PoB com quebra de linha',
);
same(kind('<?xml version="1.0"?><PathOfBuilding2></PathOfBuilding2>'), 'pob-xml', 'XML do PoB');
same(kind('abc123'), 'erro:invalid', 'texto curto sem link');
same(kind('olá, tudo bem?'), 'erro:unsupported', 'frase qualquer');
ok(kind('https://poe.ninja/poe2/profile/%2E%2E/x/character/y').startsWith('erro:'), 'link com ".." no caminho é recusado');

{
  // Character link copied from the poe.ninja builds list.
  const c = input.classifyInput('https://poe.ninja/poe2/builds/runesofaldur/character/Conta-0416/Persona#i=0');
  same([c.kind, c.account, c.league, c.character, c.url], ['ninja', 'Conta-0416', 'runesofaldur', 'Persona', 'https://poe.ninja/poe2/builds/runesofaldur/character/Conta-0416/Persona'], 'poe.ninja: link de personagem da lista de builds');
}
const links = {
  'https://pobb.in/DttTF88yOjkA': ['paste', 'pobbin', 'https://pobb.in/DttTF88yOjkA/raw'],
  'pobb.in/pob/DttTF88yOjkA': ['paste', 'pobbin', 'https://pobb.in/DttTF88yOjkA/raw'],
  'https://www.pobb.in/DttTF88yOjkA/raw': ['paste', 'pobbin', 'https://pobb.in/DttTF88yOjkA/raw'],
  'http://pobb.in/abc': ['paste', 'pobbin', 'https://pobb.in/abc/raw'],
  'https://pob.codes/b/aB3_x-9': ['paste', 'paste', 'https://api.pob.codes/aB3_x-9/raw'],
  'https://pob.codes/b/aB3_x-9?ref=pob': ['paste', 'paste', 'https://api.pob.codes/aB3_x-9/raw'],
  'https://api.pob.codes/aB3_x-9/raw': ['paste', 'paste', 'https://api.pob.codes/aB3_x-9/raw'],
  'https://poe.ninja/poe2/pob/1a2b': ['paste', 'ninja', 'https://poe.ninja/poe2/pob/raw/1a2b'],
  'https://poe.ninja/poe2/pob/raw/1a2b': ['paste', 'ninja', 'https://poe.ninja/poe2/pob/raw/1a2b'],
  'https://maxroll.gg/poe2/api/pob/xyz9': [
    'paste',
    'maxroll',
    'https://maxroll.gg/poe2/api/pob/xyz9',
  ],
  'https://maxroll.gg/poe2/pob/xyz9': ['paste', 'maxroll', 'https://maxroll.gg/poe2/api/pob/xyz9'],
  'https://poe2db.tw/us/pob/AbC12': ['paste', 'paste', 'https://poe2db.tw/pob/AbC12/raw'],
  'https://poe2db.tw/pob/AbC12/raw': ['paste', 'paste', 'https://poe2db.tw/pob/AbC12/raw'],
  'https://pastebin.com/Qw3rTy': ['paste', 'paste', 'https://pastebin.com/raw/Qw3rTy'],
  'https://pastebin.com/raw/Qw3rTy': ['paste', 'paste', 'https://pastebin.com/raw/Qw3rTy'],
  'https://rentry.co/minhabuild': ['paste', 'paste', 'https://rentry.co/minhabuild/raw'],
};
for (const [link, [k, source, raw]] of Object.entries(links)) {
  const c = input.classifyInput(link);
  same([c.kind, c.sourceKind, c.rawUrl], [k, source, raw], `link "${link}"`);
}
const char = input.classifyInput(
  'https://poe.ninja/poe2/profile/Conta-1234/runesofaldur/character/Meu%20Boneco',
);
same(
  [char.kind, char.account, char.league, char.character],
  ['ninja', 'Conta-1234', 'runesofaldur', 'Meu Boneco'],
  'personagem do poe.ninja',
);
same(
  char.url,
  'https://poe.ninja/poe2/profile/Conta-1234/runesofaldur/character/Meu%20Boneco',
  'link do personagem refeito',
);
same(kind('https://maxroll.gg/poe2/planner/z7coxn0y#2'), 'maxroll-planner', 'planner do Maxroll');
same(
  input.classifyInput('https://planners.maxroll.gg/profiles/poe2/z7coxn0y').id,
  'z7coxn0y',
  'planner pela API',
);
same(
  kind('https://maxroll.gg/poe2/build-guides/grim-pillars-spell-totem-oracle-build-guide'),
  'maxroll-guide',
  'guia do Maxroll',
);
same(
  kind('https://mobalytics.gg/poe-2/builds/twister-huntress-levelling'),
  'mobalytics-build',
  'build pública do Mobalytics',
);
same(
  kind('https://mobalytics.gg/pt/poe-2/builds/twister-huntress-levelling'),
  'mobalytics-build',
  'Mobalytics com idioma no link',
);
const prof = input.classifyInput(
  'https://mobalytics.gg/poe-2/profile/alguem/builds/707D6652-763E-4ACB-9AE6-DC97E934A596',
);
same(
  [prof.kind, prof.uuid],
  ['mobalytics-profile', '707d6652-763e-4acb-9ae6-dc97e934a596'],
  'build de perfil do Mobalytics',
);
const profSlug = input.classifyInput(
  'https://mobalytics.gg/poe-2/profile/tesdey/builds/1-0-cyclone-knight-blood-and-sand-duelist-starter',
);
same(
  [profSlug.kind, profSlug.uuid, profSlug.url],
  [
    'mobalytics-profile',
    '',
    'https://mobalytics.gg/poe-2/profile/tesdey/builds/1-0-cyclone-knight-blood-and-sand-duelist-starter',
  ],
  'build de perfil do Mobalytics pelo nome',
);
const longSlug = 'a'.repeat(92);
same(
  [kind(`https://mobalytics.gg/poe-2/builds/${longSlug}`), kind(`https://mobalytics.gg/poe-2/profile/x/builds/${longSlug}`)],
  ['mobalytics-build', 'mobalytics-profile'],
  'Mobalytics: nome longo (92 letras)',
);
const refused = [
  'https://evil.com/pob/abc',
  'https://pobb.in.evil.com/abc',
  'https://evilpobb.in/abc',
  'https://mobalytics.gg.evil.com/poe-2/builds/x',
  'ftp://pobb.in/abc',
  'javascript:alert(1)',
  'file:///C:/build.txt',
  'https://user:pw@pobb.in/abc',
  'https://pobb.in:8443/abc',
  'https://pobb.in/',
  'https://pobb.in/a/b/c',
  'https://pob.codes/aB3_x-9',
  'https://pob.codes/b/a/b',
  'https://mobalytics.gg/poe-2/profile/alguem/builds/nome/extra',
  'https://maxroll.gg/d4/planner/abc',
  'https://poe.ninja/poe2/builds/vaal',
  'https://pobb.in/%2e%2e%2fetc',
];
for (const link of refused) same(kind(link), 'erro:unsupported', `link recusado "${link}"`);
ok(
  input.hostAllowed('www.poe.ninja') &&
    !input.hostAllowed('poe.ninja.evil.com') &&
    !input.hostAllowed('xpoe.ninja'),
  'lista fechada de sites',
);

// --- plain HTTPS requests (fake answers) ---
const reply = (status, body = '', headers = {}) =>
  new Response(status >= 300 && status < 400 ? null : body, { status, headers });
const fakeFetch = (routes) => async (url) => {
  const r = routes[url];
  if (r instanceof Error) throw r;
  if (!r) return reply(404);
  return typeof r === 'function' ? r() : r;
};
const hosts = ['pobb.in'];
same(
  await net.fetchText('https://pobb.in/a/raw', {
    hosts,
    fetchImpl: fakeFetch({ 'https://pobb.in/a/raw': reply(200, 'abc') }),
  }),
  'abc',
  'resposta comum',
);
same(
  await net.fetchText('https://pobb.in/a/raw', {
    hosts,
    fetchImpl: fakeFetch({
      'https://pobb.in/a/raw': reply(302, '', { location: '/b/raw' }),
      'https://pobb.in/b/raw': reply(200, 'b'),
    }),
  }),
  'b',
  'redirecionamento no mesmo site',
);
const status = (s, extra = {}) =>
  codeOf(() =>
    net.fetchText('https://pobb.in/a/raw', {
      hosts,
      fetchImpl: fakeFetch({ 'https://pobb.in/a/raw': reply(s, 'x', extra) }),
    }),
  );
same(
  await codeOf(() =>
    net.fetchText('https://pobb.in/a/raw', {
      hosts,
      fetchImpl: fakeFetch({
        'https://pobb.in/a/raw': reply(302, '', { location: 'https://evil.com/x' }),
      }),
    }),
  ),
  'unsupported',
  'redirecionamento para fora da lista',
);
same(
  await codeOf(() =>
    net.fetchText('https://pobb.in/a/raw', {
      hosts,
      fetchImpl: fakeFetch({
        'https://pobb.in/a/raw': reply(302, '', { location: 'http://pobb.in/b' }),
      }),
    }),
  ),
  'unsupported',
  'redirecionamento sem https',
);
same(
  await codeOf(() => net.fetchText('http://pobb.in/a', { hosts, fetchImpl: fakeFetch({}) })),
  'unsupported',
  'só https',
);
same(
  await codeOf(() => net.fetchText('https://poe.ninja/a', { hosts, fetchImpl: fakeFetch({}) })),
  'unsupported',
  'site fora da lista do pedido',
);
same(await status(404), 'not-found', 'HTTP 404');
same(await status(403), 'blocked', 'HTTP 403');
same(await status(429), 'blocked', 'HTTP 429');
same(await status(500), 'network', 'HTTP 500');
same(
  await codeOf(() =>
    net.fetchText('https://pobb.in/a/raw', {
      hosts,
      fetchImpl: fakeFetch({ 'https://pobb.in/a/raw': new TypeError('fetch failed') }),
    }),
  ),
  'network',
  'sem internet',
);
same(
  await status(200, { 'content-length': String(6 * 1024 * 1024) }),
  'invalid',
  'resposta anunciada grande demais',
);
same(
  await codeOf(() =>
    net.fetchText('https://pobb.in/a/raw', {
      hosts,
      maxBytes: 10,
      fetchImpl: fakeFetch({ 'https://pobb.in/a/raw': () => reply(200, 'x'.repeat(50)) }),
    }),
  ),
  'invalid',
  'resposta grande demais sem aviso',
);
let loops = 0;
same(
  await codeOf(() =>
    net.fetchText('https://pobb.in/a', {
      hosts,
      fetchImpl: async () => (loops++, reply(302, '', { location: '/a' })),
    }),
  ),
  'network',
  'redirecionamento sem fim',
);
ok(loops <= 4, 'para de seguir redirecionamentos');

// --- PoB code and paste sites ---
const sorc = pasteMod.buildFromPobText(pobCode, { id: 'x', sourceKind: 'pob' });
same(
  [sorc.className, sorc.ascendancy, sorc.stages.length, sorc.source.kind],
  ['Sorceress', 'Stormweaver', 1, 'pob'],
  'build pelo código do PoB',
);
same(await codeOf(() => pasteMod.buildFromPobText('A'.repeat(100))), 'invalid', 'código quebrado');
same(
  await codeOf(() => pasteMod.buildFromPobText('<html>oi</html>')),
  'invalid',
  'XML que não é do PoB',
);

// --- rich-text notes ---
const lexical = {
  root: {
    type: 'root',
    children: [
      { type: 'heading', children: [{ type: 'text', text: 'Título' }] },
      {
        type: 'paragraph',
        children: [
          { type: 'text', text: 'Use ' },
          { type: 'static-data-widget', label: 'Ice Shot' },
          { type: 'linebreak' },
          { type: 'text', text: 'fim' },
        ],
      },
      { type: 'list', children: [{ type: 'listitem', children: [{ type: 'text', text: 'um' }] }] },
    ],
  },
};
same(common.richText(lexical), 'Título\nUse Ice Shot\nfim\n• um', 'notas em texto simples');
same(common.richText('<p>Oi <b>você</b></p><p>a &amp; b</p>'), 'Oi você\na & b', 'notas em HTML');
same(common.richText(null), '', 'sem notas');
same(common.humanizeSlug('rage-iii'), 'Rage III', 'nome pelo slug');
same(
  common.humanizeGameId('Metadata/Items/Gems/SupportGemMagnifiedEffectTwo'),
  'Magnified Effect Two',
  'nome pelo id do jogo',
);

// --- Mobalytics ---
const mobBuild = (file, opts = {}) => {
  const j = fixture(file);
  return mobalytics.buildFromMobalyticsDoc(mobalytics.findDocument(j, opts.wantedId), {
    id: 'm',
    importedAt: 1,
    sourceUrl: j.source,
  });
};
same(pasteMod.buildFromPobText(fs.readFileSync(new URL('./fixtures/follow/pob-zahduk.xml', import.meta.url), 'utf8').replace(/ascendClassName="[^"]*"/, 'ascendClassName="None"'), { id: 'n', importedAt: 1 }).ascendancy, '', 'PoB sem ascendência: não vira "None"');
const huntress = mobBuild('mobalytics-public-act-titles.json');
{
  // Weapon set points come in set1Tree/set2Tree, apart from mainTree (chaos-dot-lich-starter, 10/12/2026).
  const j = fixture('mobalytics-public-act-titles.json');
  const doc = mobalytics.findDocument(j);
  const tree = doc.data.buildVariants.values[0].passiveTree;
  tree.set1Tree = { selectedSlugs: ['node-39987', 'node-111'] };
  tree.set2Tree = { selectedSlugs: ['node-58362'] };
  const t = mobalytics.buildFromMobalyticsDoc(doc, { id: 'm', importedAt: 1, sourceUrl: j.source }).stages[0].tree;
  same([t.set1, t.set2, t.nodes.includes(39987) && t.nodes.includes(58362)], [[39987, 111], [58362], true], 'Mobalytics: pontos dos conjuntos de arma 1 e 2');
}
same(
  huntress.stages.map((s) => s.title),
  ['Level 1-14 (Act 1)', 'Level 15-28 (Act 2)', 'Level 29-58+ (Act 3+)'],
  'Mobalytics: títulos das etapas',
);
same(
  huntress.stages.map((s) => [s.level, s.act]),
  [
    [1, 1],
    [15, 2],
    [29, 3],
  ],
  'Mobalytics: nível e ato pelo título',
);
same(
  huntress.stages.map((s) => s.tree?.nodes.length),
  [14, 28, 60],
  'Mobalytics: pontos da árvore',
);
same(
  [huntress.className, huntress.source.kind],
  ['Huntress', 'mobalytics'],
  'Mobalytics: classe e fonte',
);
const rage = huntress.stages
  .flatMap((s) => s.groups.flatMap((g) => g.gems))
  .find((g) => g.name === 'Rage I');
same(
  [rage?.support, rage?.gameId],
  [true, 'Metadata/Items/Gems/SupportGemRage'],
  'Mobalytics: suporte pelo slug (rage-i)',
);
ok(
  huntress.stages[0].notes.startsWith('Nota de exemplo') &&
    huntress.stages[0].notes.includes('• Primeiro ponto'),
  'Mobalytics: notas da etapa',
);

const many = mobBuild('mobalytics-public-many-stages.json');
same(
  [many.stages.length, many.className, many.ascendancy],
  [17, 'Mercenary', 'Gemling Legionnaire'],
  'Mobalytics: 17 etapas (código do PoB do documento fica de lado)',
);
same(
  [many.stages[0].title, many.stages[0].act, many.stages[5].level, many.stages[16].title],
  ['Act 1', 1, 70, 'Acts Twink Spark Leveling Setup'],
  'Mobalytics: títulos com {n} e "lvl 70"',
);

const grenade = mobBuild('mobalytics-profile-grenade.json', {
  wantedId: '00000000-0000-4000-8000-00000000000c',
});
same(
  grenade.stages.map((s) => s.level),
  [1, 15, 31, 52, 59, 59, null, null, null, null],
  'Mobalytics perfil: níveis em português',
);
ok(
  grenade.stages.some((s) =>
    s.groups.some((g) => g.gems.some((x) => x.name === 'Herald of Ash' && x.gameId)),
  ),
  'Mobalytics: slug com "-2" (herald-of-ash-2)',
);

const ice = mobBuild('mobalytics-profile-iceshot.json');
const g0 = ice.stages[0].groups[0].gems;
same(
  g0.map((g) => [g.name, g.support]),
  [
    ['Lightning Arrow', false],
    ['Elemental Armament I', true],
    ['Rapid Attacks I', true],
  ],
  'Mobalytics: primeiro grupo de gemas',
);
same(g0[0].gameId, 'Metadata/Items/Gems/SkillGemLightningArrow', 'Mobalytics: id do jogo da gema');
const amulet = ice.stages[0].items.find((i) => i.slot === 'amulet');
same(
  [amulet?.name, amulet?.rarity, amulet?.mods],
  ['Lapis Amulet', 'magic', ['+5 to Intelligence']],
  'Mobalytics: item por espaço',
);
same(
  ice.stages[0].items.find((i) => i.slot === 'weapon')?.name,
  'Warden Bow',
  'Mobalytics: arma do primeiro conjunto',
);
same(
  [ice.stages.length, ice.ascendancy, ice.stages[0].tree.nodes.length],
  [6, 'Deadeye', 17],
  'Mobalytics perfil: etapas, ascensão e árvore',
);

same(
  mobalytics.findDocument(fixture('mobalytics-profile-iceshot.json'), 'outro-id'),
  null,
  'Mobalytics: documento de outra build não serve',
);
const cyclone = mobalytics.buildFromMobalyticsDoc(
  mobalytics.findDocument(fixture('mobalytics-profile-slug-cyclone.json'), '', true),
  { id: 'c', importedAt: 1 },
);
same(
  [cyclone.name, cyclone.className, cyclone.ascendancy, cyclone.stages.map((s) => s.title)],
  [
    '[1.0] 🌪️Cyclone Knight🌪️ — Blood & Sand Duelist Starter',
    'Duelist',
    'Knight',
    ['Early Campaign (Lv1–22)', 'Cyclone Knight (Lv22+)'],
  ],
  'Mobalytics perfil pelo nome: documento da página, não o de outra build',
);
same(
  [cyclone.stages[1].groups[0].gems.map((g) => g.name), cyclone.stages[1].items.length, cyclone.stages[0].tree],
  [['Cyclone', 'Rage I', 'Burgeon I', 'Close Combat I'], 3, null],
  'Mobalytics perfil pelo nome: gemas, itens e árvore vazia',
);
const noVariants = {
  id: 'z',
  data: { name: 'Só PoB', pobCode, buildVariants: { values: {} } },
  content: [],
};
const viaPob = mobalytics.buildFromMobalyticsDoc(noVariants, { id: 'z' });
same(
  [viaPob.name, viaPob.source.kind, viaPob.stages.length],
  ['Só PoB', 'mobalytics', 1],
  'Mobalytics sem etapas usa o código do PoB',
);
same(
  await codeOf(() => mobalytics.buildFromMobalyticsDoc({ data: {} })),
  'invalid',
  'Mobalytics: documento sem build',
);

// --- Maxroll ---
const planner = fixture('maxroll-planner.json');
const grim = maxroll.buildFromMaxrollPlanner(planner, {
  id: 'r',
  sourceUrl: 'https://maxroll.gg/poe2/planner/exemplo1',
});
same(grim.stages.length, 9, 'Maxroll: perfis divididos nas subetapas');
same(
  grim.stages.map((s) => s.level),
  [1, 16, 30, 52, 60, 68, 92, 95, 97],
  'Maxroll: nível de cada etapa',
);
same(
  [grim.stages[0].title, grim.stages[3].title, grim.stages[0].act],
  ['Plants Leveling: Act1', 'Totem Respec: Act4 Totem Respec', 1],
  'Maxroll: títulos',
);
same(
  grim.stages.map((s) => s.tree?.nodes.length),
  [18, 39, 77, 71, 105, 131, 144, 144, 151],
  'Maxroll: pontos da árvore (inclui os do 2º conjunto de armas)',
);
same(
  grim.stages[0].groups[0].gems.map((g) => [g.name, g.support, g.level]),
  [
    ['Contagion', false, 20],
    ['Unleash', true, 1],
  ],
  'Maxroll: gemas pelo id do jogo',
);
{
  // The catalog keeps a renamed gem under its old name too: the planner's id and an old Mobalytics slug give the name of today.
  const ids = ['Gem/SkillGemShockburstRounds', 'Gems/SupportGemAccelerationTwo', 'Gem/SupportGemRupture', 'Gems/SupportGemOvercharge', 'Gems/SupportGemAmbrosia'].map((id) => `Metadata/Items/${id}`);
  const data = JSON.stringify({ profiles: [{ name: 'A', skills: { steps: [{ skills: [{ gems: ids.map((id) => ({ id })) }] }] } }] });
  same(
    maxroll.buildFromMaxrollPlanner({ data }).stages[0].groups[0].gems.map((g) => g.name),
    ['Galvanic Rounds', 'Phasing', 'Compound Fracture', 'Overamplification', 'Ambrosia I'],
    'Maxroll: gema que mudou de nome aparece com o nome atual',
  );
  const slugs = { 'projectile-acceleration-ii': 'Phasing', phasing: 'Phasing', rupture: 'Compound Fracture', 'rage-i': 'Rage I' };
  same(Object.keys(slugs).map((s) => common.gemBySlug(s)?.name), Object.values(slugs), 'Mobalytics: gema que mudou de nome aparece com o nome atual');
  const catalog = Object.entries(JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/gem-catalog.json'), 'utf8')).gems);
  const byId = Object.groupBy(catalog.flatMap(([, g]) => [g.id, ...(g.also ?? [])].map((id) => ({ id, old: g.old }))), (g) => g.id);
  same(Object.keys(byId).filter((id) => id && byId[id].filter((g) => !g.old).length !== 1), [], 'catálogo de gemas: um só nome atual para cada id do jogo');
}
{
  // "Spectre: {0}" and "Companion: {0}" in the catalog: the planner says which monster the gem is bound to, when the author picked one.
  const gem = (id, minion) => ({ id: `Metadata/Items/Gems/${id}`, ...(minion ? { minion } : {}) });
  const bound = [gem('SkillGemSummonSpectre', 'Vaal Guard'), gem('SkillGemSummonSpectre'), gem('SkillGemSummonBeast', 'Quill Crab'), gem('SkillGemSummonBeast')];
  const names = (b) => b.stages[0].groups[0].gems.map((g) => g.name);
  same(
    names(maxroll.buildFromMaxrollPlanner({ data: JSON.stringify({ profiles: [{ name: 'A', skills: { steps: [{ skills: [{ gems: bound }] }] } }] }) })),
    ['Spectre: Vaal Guard', 'Spectre', 'Companion: Quill Crab', 'Companion'],
    'Maxroll: espectro e companheiro com o monstro que o autor escolheu',
  );
  const { buildFromPlan } = require('../main/src/follow/import-poevault.cjs');
  same(names(buildFromPlan({ vs: [{ n: 'A', s: [{ name: 'A', slots: [bound.map((g) => g.id)] }] }] }, new Map())), ['Spectre', 'Spectre', 'Companion', 'Companion'], 'PoE Vault: espectro sem o texto {0}');
  const active = (gemSlug) => ({ activeSkill: { gemSlug } });
  const mobaDoc = { data: { buildVariants: { values: [{ id: 'a', skillGems: { gems: [active('spectre-0'), active('companion-0')] } }] } } };
  same(mobalytics.buildFromMobalyticsDoc(mobaDoc).stages[0].groups.map((g) => g.gems[0].name), ['Spectre', 'Companion'], 'Mobalytics: espectro sem o texto {0}');
  const pobXml = '<PathOfBuilding2><Build className="Witch"/><Skills><SkillSet id="1"><Skill enabled="true"><Gem nameSpec="Spectre: {0}" gemId="Metadata/Items/Gems/SkillGemSummonSpectre"/><Gem nameSpec="Spectre: Rust Skeleton" gemId="Metadata/Items/Gems/SkillGemSummonSpectre"/></Skill></SkillSet></Skills></PathOfBuilding2>';
  same(names(require('../main/src/follow/pob-follow.cjs').buildFromPobXml(pobXml)), ['Spectre', 'Spectre: Rust Skeleton'], 'PoB: espectro sem monstro escolhido fica sem o texto {0}');
}
same(
  [grim.className, grim.name, grim.source.kind],
  ['Druid', 'Build de exemplo (Maxroll)', 'maxroll'],
  'Maxroll: classe e nome',
);
const endgame = grim.stages[6].items;
same(
  endgame.filter((i) => i.name).map((i) => [i.slot, i.name, i.rarity]),
  [
    ['charm3', 'Nascent Hope', 'unique'],
    ['offhand', 'Gale Song', 'rare'],
    ['charm1', 'The Fall of the Axe', 'unique'],
  ],
  'Maxroll: itens com nome; 2º conjunto de armas fora',
);
// The planner names a rare only when its author does: the base comes from the game id.
same(
  endgame.filter((i) => ['ring1', 'body', 'charm2'].includes(i.slot)).map((i) => [i.slot, i.name, i.base]),
  [
    ['charm2', '', 'Stone Charm'],
    ['body', '', 'Corvus Mantle'],
    ['ring1', '', 'Pearl Ring'],
  ],
  'Maxroll: item sem nome diz a base',
);
same(endgame.filter((i) => !i.name && !i.base), [], 'Maxroll: nenhuma linha fica sem nome e sem base');
ok(
  store.cleanBuild({ ...grim, id: 'a-1' }).stages[6].items.length === endgame.length,
  'build guardada: item que só tem a base continua lá',
);
ok(
  grim.stages[0].notes.startsWith('Nota de exemplo maxroll') && !grim.stages[1].notes,
  'Maxroll: notas do perfil na primeira subetapa',
);
same(
  maxroll.plannerIdFromGuide('<div class="x" data-poe2-profile="z7coxn0y"></div>'),
  'z7coxn0y',
  'Maxroll: planner no HTML do guia',
);
same(maxroll.plannerIdFromGuide('<div></div>'), null, 'Maxroll: guia sem planner');
// Guide with several variants (Minion Army: Shaman, Lich, Infernalist): item links in the text point at
// the other variants' planners and come first; the guide's own planner is the one in its planner embeds.
same(
  maxroll.plannerIdFromGuide(
    '<p><span class="poe2-item" data-poe2-id="194" data-poe2-profile="czazd00i">Enfolding Dawn</span>' +
      '<span class="poe2-item" data-poe2-id="97" data-poe2-profile="56dw80q4">Evergrasping Ring</span></p>' +
      '<div class="poe2-embed" data-poe2-profile="pufby0g9" data-poe2-id="planner" data-poe2-type="questMods"></div>',
  ),
  'pufby0g9',
  'Maxroll: guia com várias variantes usa o planner do embed, não o do link de item',
);

// Levels the author gave (or not) to each part of a planner, with what each stage starts at and the stage a character is on.
const profileOf = (name, minLevel, skills = [['s', null]], trees = [['t', null]], gear = []) => {
  const meta = (lv) => (lv == null ? {} : { buildMetadata: { minLevel: lv } });
  const gems = { skills: [{ gems: [{ id: 'Metadata/Items/Gems/SkillGemSpark', level: 9 }] }] };
  const row = (extra) => ([title, lv, more]) => ({ name: title, ...meta(lv), ...extra, ...more });
  return { name, ...meta(minLevel), skills: { steps: skills.map(row(gems)) }, passives: { variants: trees.map(row({ history: [1, 2] })) }, equipment: { variants: gear.map(row({ items: {} })) } };
};
// Newer planners: tree history as { add, remove } steps, unnamed rares and uniques by game id.
const newer = maxroll.buildFromMaxrollPlanner({
  name: 'Novo formato',
  data: JSON.stringify({
    items: {
      1: {
        rarity: 'rare',
        mods: { explicit: { SpellDamageOnWeapon5: { 'spell_damage_+%': 70 } } },
      },
      2: {
        rarity: 'unique',
        unique: 'FourUniqueHelmetInt6',
        mods: { explicit: { UniqueIncreasedMana12: { base_maximum_mana: 100 } } },
      },
      3: { rarity: 'rare', mods: { explicit: { NoSuchMod: { x: 1 } } } },
    },
    profiles: [
      {
        name: 'Endgame',
        ascendancy: 'Witch3',
        skills: { steps: [] },
        passives: { variants: [{ name: 'Endgame', attributes: { 10: 1, 30: 0, 40: 2, 50: 4, 20: 0 }, history: [{ add: [10, 20, 30] }, { remove: [20] }, { add: [40, { id: 50, set: 1 }, { id: 60, set: 2 }] }] }] },
        equipment: { variants: [{ name: 'Endgame', items: { Weapon: 1, Helm: 2, Gloves: 3 } }] },
      },
    ],
  }),
});
same([newer.stages[0].tree?.str, newer.stages[0].tree?.dex, newer.stages[0].tree?.int], [[30], [10], [40]], 'Maxroll: atributo escolhido em cada ponto da árvore');
same(newer.stages[0].tree?.nodes, [10, 30, 40, 50, 60], 'Maxroll: árvore em passos add/remove');
same([newer.stages[0].tree?.set1, newer.stages[0].tree?.set2], [[50], [60]], 'Maxroll: pontos dos conjuntos de arma 1 e 2');
const pobSets = pobFollowSets();
same(pobSets, [21, 21], 'PoB: pontos dos conjuntos de arma 1 e 2 chegam na build seguida e no Alt+T');
{
  // Master at Arms has a third weapon set.
  const { buildFromPlan } = require('../main/src/follow/import-poevault.cjs');
  const spec = '<Spec nodes="4,5,6"><WeaponSet3 nodes="5,6"/></Spec>';
  const builds = [
    maxroll.buildFromMaxrollPlanner({ data: JSON.stringify({ profiles: [profileOf('A', 1, [['s', 1]], [['t', 1, { history: [4, { id: 5, set: 3 }, { id: 6, set: 3 }] }]])] }) }, { id: 'a-1' }),
    require('../main/src/follow/pob-follow.cjs').buildFromPobXml(`<PathOfBuilding2><Build className="Duelist"/><Tree activeSpec="1">${spec}</Tree></PathOfBuilding2>`, { id: 'a-1' }),
    buildFromPlan({ vs: [{ n: 'A', t: { ts: [{ n: 'A', an: [[4, 0], [5, 3], [6, 3]] }] } }] }, new Map(), { id: 'a-1' }),
  ].map(store.cleanBuild);
  same(builds.map((b) => [b.stages[0].tree.nodes, b.stages[0].tree.set3]), builds.map(() => [[4, 5, 6], [5, 6]]), 'pontos do 3º conjunto de arma: Maxroll, PoB e PoE Vault');
  same(require('../main/src/follow/follow-pob.cjs').toBuildData(builds[0], 0, String).treeSpecs[0].set3, [5, 6], 'pontos do 3º conjunto de arma chegam no Alt+T');
}
{
  const xml = fs.readFileSync(path.join(fixtures, 'pob-zahduk.xml'), 'utf8');
  const mine = require('../main/src/follow/pob-follow.cjs').activeStageFromPobXml(xml);
  same(
    [mine.groups.length, mine.items.length, mine.tree?.nodes.length, mine.items[0]?.name, mine.items[0]?.mods.length],
    [12, 12, 156, "Adonia's Ego", 10],
    'Meu personagem: conjuntos ativos do PoB viram uma etapa (gemas, itens com afixos, árvore)',
  );
  let refused = false;
  try {
    require('../main/src/follow/pob-follow.cjs').activeStageFromPobXml('<x/>');
  } catch {
    refused = true;
  }
  ok(refused, 'Meu personagem: texto que não é PoB é recusado');
}
same(
  newer.stages[0].items.map((i) => [i.slot, i.name, i.base, i.mods]),
  [
    ['weapon', '', '', ['70% increased Spell Damage']],
    ['helmet', "Atziri's Disdain", 'Gold Circlet', ['+100 to maximum Mana']],
  ],
  'Maxroll: raro sem nome com afixos, único pelo id; item sem afixo conhecido fica fora',
);
same(newer.className, 'Witch', 'Maxroll: classe do formato novo');
// Ice Shot Amazon (12/2026): one gear set for the whole campaign; the level comes from each skill step.
{
  const lv = (minLevel) => ({ buildMetadata: { minLevel } });
  const gems = { skills: [{ gems: [{ id: 'Metadata/Items/Gems/SkillGemIceShot', level: 1 }] }] };
  const tree = (name, minLevel) => ({ name, ...lv(minLevel), history: [1, 2, 3] });
  const ice = maxroll.buildFromMaxrollPlanner({
    name: 'Ice Shot',
    data: JSON.stringify({
      items: {},
      profiles: [
        {
          name: 'Campaign',
          ascendancy: 'Huntress1',
          skills: {
            steps: [
              ['Level 1-5', 1],
              ['Level 6-14', 6],
              ['Level 15-31', 15],
              ['Ice Shot Swap Level 31', 31],
              ['Ice Shot Late Campaign', 55],
            ].map(([name, m]) => ({ name, ...lv(m), ...gems })),
          },
          passives: { variants: [tree('Early Campaign', 1), tree('Campaign', 48), tree('Endgame', 65)] },
          equipment: { variants: [{ name: 'Campaign', ...lv(1), items: {} }] },
        },
        {
          name: 'Mapping',
          ascendancy: 'Huntress1',
          skills: { steps: [{ name: 'Mapping', ...lv(67), ...gems }] },
          passives: { variants: [tree('Endgame', 65)] },
          equipment: { variants: [{ name: 'Endgame', ...lv(65), items: {} }] },
        },
        {
          name: 'Endgame',
          ascendancy: 'Huntress1',
          skills: { steps: [{ name: 'Endgame', ...lv(85), ...gems }] },
          passives: { variants: [tree('Endgame', 65)] },
          equipment: { variants: [{ name: 'Endgame', ...lv(65), items: {} }] },
        },
      ],
    }),
  });
  same(ice.stages.map((s) => s.level), [1, 6, 15, 31, 55, 67, 85], 'Maxroll: nível do passo de gemas antes do conjunto de equipamento');
  ok(ice.stages.every((s) => s.tree), 'Maxroll: toda etapa ganha uma árvore mesmo com contagens diferentes');
  same([ice.className, ice.ascendancy], ['Huntress', 'Amazon'], 'Maxroll: ascendência pelo número da classe');
}
const stagesFrom = (...profiles) => maxroll.buildFromMaxrollPlanner({ name: 'x', data: JSON.stringify({ profiles }) }).stages;
const levelsFrom = (...profiles) => stagesFrom(...profiles).map((s) => s.level);
{
  const st = await import('../renderer/src/web/builds/follow/follow-stage.ts');
  const acts = st.actStarts(JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/areas.json'), 'utf8')).areas);
  const at = (stages, ...where) => {
    const shown = st.progressionOrder(stages);
    return where.map(([level, act]) => shown[st.currentStageIndex(shown, { level, act }, acts, stages)].title);
  };
  const all1 = stagesFrom(profileOf('Campaign', 1, [['s', 1]]), profileOf('Maps', 1, [['s', 1]]), profileOf('End Game', 1, [['s', 1]]));
  same(at(all1, [5, 1], [40, 4], [66, 9]), ['Campaign', 'Campaign', 'Maps'], 'Maxroll: com todos os perfis no nível 1, a campanha vem antes dos mapas');
  for (const lv of [65, 1]) {
    const endFirst = stagesFrom(profileOf('Endgame', lv), profileOf('Leveling', 1));
    same(at(endFirst, [5, 1], [70, 9]), ['Leveling', 'Endgame'], `Maxroll: criador que lista o endgame primeiro, no nível ${lv}, continua certo`);
  }
}
same(
  levelsFrom(profileOf('A', 1, [['s1', 1], ['s2', 15]], [['t1', 1], ['t2', 14], ['t3', 40]])),
  [1, 14, 40],
  'Maxroll: perfil dividido pelas árvores usa o nível que o autor deu a cada árvore',
);
same(
  levelsFrom(profileOf('Leveling', 1, [['s1', 1]]), profileOf('A', 1, [['s1', 1], ['s2', 30]], [['t1', 20]], [['g1', 25], ['g2', 33], ['g3', 42]])),
  [1, 25, 33, 42],
  'Maxroll: perfil dividido pelo equipamento usa o nível de cada conjunto, também na primeira etapa',
);
same(levelsFrom(profileOf('A', 30, [['s1', 14], ['s2', 40]])), [30, 40], 'Maxroll: o nível do perfil continua valendo na primeira etapa');
{
  const undone = [{ add: [5, 6] }, { remove: [5, 6] }];
  const stages = stagesFrom(profileOf('Eviscerate Swap', 41, [['s', null]], [['Step 1', null, { history: [] }], ['Step 1b', null, { history: undone }], ['Step 2', null, { history: [1, 2, 3] }]]));
  same(stages.map((s) => [s.title, s.level, s.tree?.nodes.length]), [['Eviscerate Swap', 41, 3]], 'Maxroll: passo de árvore sem pontos não vira etapa');
  const paired = stagesFrom(profileOf('A', 1, [['s1', 1], ['s2', 20], ['s3', 40]], [['t1', null, { history: [] }], ['t2', null, { history: [1, 2] }], ['t3', null, { history: [1, 2, 3] }]]));
  same(paired.map((s) => s.tree?.nodes.length ?? 0), [0, 2, 3], 'Maxroll: passo sem pontos conta quando cada passo de gemas tem a sua árvore');
  const noTree = stagesFrom(profileOf('A', 1, [['s1', 1], ['s2', 20]], [['t1', null, { history: [] }], ['t2', null, { history: [] }]]));
  same(noTree.map((s) => [s.level, s.tree]), [[1, null], [20, null]], 'Maxroll: guia sem árvore mantém as etapas das gemas');
}
{
  const gem = (id, level) => ({ id: `Metadata/Items/${id}`, level });
  const gems = [gem('Gems/SkillGemSpark', 20), gem('Gems/SkillGemSpark', 9), gem('Gems/SkillGemSpark', 19), gem('Gem/SkillGemPlayerDefaultBow', 19)];
  const profile = (name, minLevel) => ({ name, buildMetadata: { minLevel }, skills: { steps: [{ name: 's', skills: [{ gems }] }] } });
  same(
    stagesFrom(profile('Campaign', 14), profile('Mapping', 0), profile('Endgame', 90), profile('Level 95+', 0)).map((s) => s.groups[0].gems.map((g) => g.level)),
    Array(4).fill([20, 9, 19, 19]),
    'Maxroll: o nível das gemas aparece como está no planner, em qualquer etapa',
  );
}
const oddItems = (items, map) =>
  maxroll.buildFromMaxrollPlanner({
    name: 'x',
    data: JSON.stringify({
      items,
      profiles: [{ name: 'E', skills: { steps: [] }, passives: { variants: [{ name: 'E', history: [1] }] }, equipment: { variants: [{ name: 'E', items: map }] } }],
    }),
  }).stages[0].items;
same(oddItems({}, { Helm: 'constructor' }), [], 'Maxroll: id de item estranho não vira item');
same(
  oddItems({ 1: { rarity: 'rare', mods: { explicit: { UniqueFireResist22: { x: -20 }, ReducedBleedDuration1: { y: -38 } } } } }, { Helm: 1 })[0].mods,
  ['-20% to Fire Resistance', '38% reduced Duration of Bleeding on You'],
  'Maxroll: valor negativo mantém o sinal; "reduced" fica positivo',
);
// Desecrated, Genesis Tree, bloodmarked and assassin coin mods come in files of their own in PoB2; Maxroll ends some unique ids with "_".
same(
  oddItems(
    {
      1: { rarity: 'rare', mods: { explicit: { AbyssModArmourJewelleryAmanamuSuffixFireChaosResistance: { x: 15 }, ConquerorsMarakethRingWindSkillLevel1: { x: 1 }, AssassinCoinPrefixAllDefences1: { x: 12 } } } },
      2: { rarity: 'unique', unique: 'FourUniqueOneHandSword6_' },
    },
    { Helm: 1, Weapon: 2 },
  ).map((i) => [i.name, i.mods]),
  [
    ['', ['+15% to Fire and Chaos Resistances', '+1 to Level of all Wind Skill Gems', '12% increased Global Armour, Evasion and Energy Shield']],
    ['Elysium', []],
  ],
  'Maxroll: mods do abismo, de sangue e da moeda do assassino, e único com _ no fim do id',
);
same(Object.values(require('../renderer/public/data/item-catalog.json').mods).flat().filter((l) => l.includes('{')), [], 'catálogo de itens: nenhum mod com {0} no texto');
same(
  await codeOf(() => maxroll.buildFromMaxrollPlanner({ data: '{oops' })),
  'invalid',
  'Maxroll: resposta quebrada',
);

const ninjaBuild = (opts) => {
  const { charModel } = fixture('ninja-character.json');
  return ninja.buildFromNinja({ code: charModel.pathOfBuildingExport, char: charModel }, opts);
};

// --- long notes ---
{
  const { joinNotes } = require('../main/src/follow/import-common.cjs');
  const { notesCut } = await import('../renderer/src/web/builds/follow/follow-stage.ts');
  const kept = (text) => store.cleanBuild({ ...ninjaBuild({ id: 'n' }), notes: text }).notes;
  same([kept(joinNotes(['a'.repeat(9000)])), kept('b'.repeat(9000)), kept(joinNotes(['curta…']))].map(notesCut), [true, true, false], 'notas cortadas no limite são avisadas; curtas não');
}

// --- poe.ninja ---
const pathfinder = ninjaBuild({ id: 'n' });
const st = pathfinder.stages[0];
{
  const { pobXmlOf } = require('../main/src/follow/pob-follow.cjs');
  same([/<PathOfBuilding2?\b/.test(pobXmlOf(pathfinder)), pobXmlOf(pathfinder) === pobXmlOf(ninjaBuild({ id: 'n2' }))], [true, true], 'poe.ninja: o PoB do personagem vem junto e é igual quando nada mudou');
}
same(
  [
    pathfinder.className,
    pathfinder.ascendancy,
    pathfinder.stages.length,
    st.groups.length,
    st.tree?.nodes.length,
    st.items.length,
  ],
  ['Ranger', 'Pathfinder', 1, 9, 163, 13],
  'poe.ninja: build do personagem',
);
{
  const label = new RegExp(ninja.COPY_LABEL, 'i');
  same(['Copy PoB code', 'Copiar código do PoB', 'Copy link', 'Favorite'].map((t) => label.test(t)), [true, true, false, false], 'poe.ninja: o botão de copiar o código, em inglês ou português');
  const api = 'https://poe.ninja/api/protected/characters/poe2/profile/characters/Conta-1/standard/Meu%20Boneco';
  same([`${api}/model/840`, `${api}/pob-export/840`, 'https://poe.ninja/api/events?view=character'].map(ninja.isModelUrl), [true, false, false], 'poe.ninja: das respostas da página, só os dados do personagem');
}
same(await codeOf(() => ninja.buildFromNinja({ code: '<html>', char: null })), 'invalid', 'poe.ninja: o que veio do botão não é uma build');
ok(input.classifyInput('https://poe.ninja/pt-br/poe2/profile/Conta-1/standard/character/Boneco').url === 'https://poe.ninja/poe2/profile/Conta-1/standard/character/Boneco', 'poe.ninja em português: o mesmo personagem');

// --- Update button: a poe.ninja character and the guides of the build sites change over time ---
const withSource = (kind, url) => ({ source: { kind, url } });
ok(input.canRefresh(withSource('ninja', 'https://poe.ninja/poe2/profile/Conta-1/standard/character/Boneco')), 'personagem do poe.ninja pode atualizar');
{
  const { isLiveLink } = await import('../renderer/src/web/builds/follow/follow-link.ts');
  const links = {
    'https://poe.ninja/poe2/profile/Conta-1/standard/character/Boneco': true,
    'https://poe.ninja/poe2/builds/standard/character/Conta-1/Boneco': true,
    'https://poe.ninja/poe2/builds/standard': false,
    'https://maxroll.gg/poe2/build-guides/ice-shot-deadeye-build-guide': true,
    'https://maxroll.gg/poe2/planner/ab12cd34': true,
    'https://mobalytics.gg/poe-2/builds/chaos-dot-lich-starter': true,
    'https://mobalytics.gg/poe-2/profile/autor/builds/1-0-cyclone-knight': true,
    'https://www.poe-vault.com/poe2/ranger/deadeye/ice-shot': true,
    'https://www.poe-vault.com/poe2/tools/build-planner?uid=abcDEF123': true,
    // The whole build was in the address, or a PoB code kept on a site: nothing to look for again.
    'https://www.poe-vault.com/poe2/tools/build-planner': false,
    'https://maxroll.gg/poe2/pob/abc123': false,
    'https://poe.ninja/poe2/pob/abc': false,
    'https://pobb.in/abc': false,
    'https://evil.com/poe2/build-guides/x': false,
    '': false,
  };
  for (const [url, live] of Object.entries(links)) same([input.canRefresh(withSource('paste', url)), isLiveLink(url), url && live ? input.classifyInput(url).url : url], [live, live, url], `botão Atualizar: ${url || 'sem link'}`);
}
ok(!input.canRefresh(withSource('ninja', 'https://poe.ninja/poe2/pob/abc')), 'código do PoB no poe.ninja não muda: sem atualizar');
ok(!input.canRefresh(withSource('pobbin', 'https://pobb.in/abc')), 'pobb.in não atualiza');
ok(!input.canRefresh(withSource('ninja', 'https://evil.com/poe2/profile/C/l/character/x')), 'site de fora não atualiza');
ok(!input.canRefresh(withSource('ninja', '')) && !input.canRefresh(null), 'build sem link não atualiza');
{
  let code = '';
  try {
    errors.fail('wait');
  } catch (err) {
    code = errors.toReply(err).code;
  }
  same(code, 'wait', 'clique antes da espera volta "wait"');
}

// --- whole import with fake sites ---
let seq = 0;
const deps = (over = {}) => ({
  newId: () => `t${++seq}`,
  now: () => 1000,
  fetchText: async () => {
    throw new Error('sem rede no teste');
  },
  fetchJson: async () => {
    throw new Error('sem rede no teste');
  },
  pageFetch: async () => ({ status: 500, body: '' }),
  pageCapture: async () => null,
  ...over,
});
const viaCode = await importBuild(pobCode, deps());
same(
  [viaCode.id, viaCode.importedAt, viaCode.source.kind],
  ['t1', 1000, 'pob'],
  'importar código do PoB',
);
const asked = [];
const viaPobbin = await importBuild(
  'pobb.in/abc',
  deps({ fetchText: async (url, o) => (asked.push([url, o.hosts]), pobCode) }),
);
same(
  [viaPobbin.source, asked],
  [{ kind: 'pobbin', url: 'https://pobb.in/abc' }, [['https://pobb.in/abc/raw', ['pobb.in']]]],
  'importar do pobb.in',
);
const blocked = async () => errors.fail('blocked');
const viaNinjaPaste = await importBuild(
  'https://poe.ninja/poe2/pob/abc',
  deps({
    fetchText: blocked,
    pageFetch: async (site, page, p) =>
      site === 'ninja' && p === '/poe2/pob/raw/abc'
        ? { status: 200, body: pobCode }
        : { status: 404 },
  }),
);
same(viaNinjaPaste.source.kind, 'ninja', 'poe.ninja recusa o pedido comum: busca pela janela');
same(
  await codeOf(() => importBuild('https://pastebin.com/abc', deps({ fetchText: blocked }))),
  'blocked',
  'pastebin bloqueado não tenta a janela',
);
const ninjaChar = fixture('ninja-character.json').charModel;
const viaNinja = await importBuild(
  'https://poe.ninja/poe2/profile/Conta-1/runesofaldur/character/Boneco',
  deps({ pageCopy: async () => ({ text: ninjaChar.pathOfBuildingExport, seen: null }) }),
);
same(
  [viaNinja.name, viaNinja.source.kind],
  ['Boneco', 'ninja'],
  'importar personagem do poe.ninja',
);
same(
  await codeOf(() =>
    importBuild(
      'https://poe.ninja/poe2/profile/C/l/character/x',
      deps({ pageCopy: async () => errors.fail('not-found') }),
    ),
  ),
  'not-found',
  'personagem que não existe',
);
const viaPlanner = await importBuild(
  'https://maxroll.gg/poe2/planner/exemplo1',
  deps({
    fetchJson: async (url, o) =>
      url === 'https://planners.maxroll.gg/profiles/poe2/exemplo1' &&
      o.hosts[0] === 'planners.maxroll.gg'
        ? planner
        : null,
  }),
);
same(viaPlanner.stages.length, 9, 'importar planner do Maxroll');
const viaGuide = await importBuild(
  'https://maxroll.gg/poe2/build-guides/um-guia',
  deps({
    fetchText: async () => '<i data-poe2-profile="exemplo1"></i>',
    fetchJson: async (url) => (url.endsWith('/exemplo1') ? planner : null),
  }),
);
same(
  [viaGuide.stages.length, viaGuide.source.url],
  [9, 'https://maxroll.gg/poe2/build-guides/um-guia'],
  'importar guia do Maxroll',
);
same(
  await codeOf(() =>
    importBuild(
      'https://maxroll.gg/poe2/build-guides/um-guia',
      deps({ fetchText: async () => '<p>nada</p>' }),
    ),
  ),
  'not-found',
  'guia do Maxroll sem planner',
);
// PoE Vault guides are articles: the build is the pobb.in link in the text, the guide stays as the source.
same(kind('https://www.poe-vault.com/poe2/ranger/pathfinder/poison-build-guide'), 'poevault-guide', 'guia do PoE Vault');
same(
  input.classifyInput('poe-vault.com/poe2/witch/lich/beginner-witch-leveling-guide').url,
  'https://www.poe-vault.com/poe2/witch/lich/beginner-witch-leveling-guide',
  'guia do PoE Vault sem www',
);
for (const bad of ['https://www.poe-vault.com/poe2/', 'https://www.poe-vault.com/poe2/news/algo', 'https://www.poe-vault.com/poe2/guides/act-1-boss-guide', 'https://www.poe-vault.com/poe1/ranger/x/y'])
  same(input.classifyInput(bad).error, 'unsupported', 'PoE Vault fora de guia de classe: ' + bad);
same(require('../main/src/follow/import-poevault.cjs').pobLinkFromGuide('<a href="https://pobb.in/pob/AbC1">x</a>'), 'https://pobb.in/AbC1', 'PoE Vault: link pobb.in/pob/<id>');
const vaultAsked = [];
const viaVault = await importBuild(
  'https://www.poe-vault.com/poe2/ranger/pathfinder/poison-build-guide',
  deps({
    fetchText: async (url, o) => {
      vaultAsked.push([url, o.hosts]);
      return url.includes('poe-vault')
        ? '<p>If you prefer to use Path of Building, <a href=\"https://pobb.in/BMQXD04oxptQ\">here</a></p>'
        : pobCode;
    },
  }),
);
same(
  [viaVault.source, vaultAsked],
  [
    { kind: 'poevault', url: 'https://www.poe-vault.com/poe2/ranger/pathfinder/poison-build-guide' },
    [
      ['https://www.poe-vault.com/poe2/ranger/pathfinder/poison-build-guide', ['poe-vault.com']],
      ['https://pobb.in/BMQXD04oxptQ/raw', ['pobb.in']],
    ],
  ],
  'importar guia do PoE Vault pelo link do pobb.in',
);
same(
  await codeOf(() =>
    importBuild(
      'https://www.poe-vault.com/poe2/warrior/titan/stampede-build-guide',
      deps({ fetchText: async () => '<p>sem PoB</p>' }),
    ),
  ),
  'no-pob',
  'guia do PoE Vault sem link do PoB',
);
// PoE Vault planner (newer guides): the build is brotli JSON in the planner address; an = [[node, weapon set]].
{
  const zlib = require('node:zlib');
  const vault = require('../main/src/follow/import-poevault.cjs');
  const plan = {
    v: 1,
    cls: 'warrior',
    asc: 'titan',
    ver: '0.5.5.4',
    vs: [
      {
        n: 'Endgame',
        s: [{ name: 'Endgame', slots: [[493, 231], [97]] }],
        t: { i: 0, ts: [{ n: 'Endgame', an: [[10, 0], [11, 1], [12, 2], [13, 0]] }] },
        g: { s: { helmet: { n: 'Onslaught Brow', b: 'Imperial Greathelm', r: 'rare', m: { explicit: [{ k: '+# to maximum Life', ro: [47] }] } } }, ws: { set1: { weapon1: { n: 'Arma', b: 'Massive Greathammer', r: 'rare' } } } },
      },
    ],
  };
  const hash = zlib.brotliCompressSync(Buffer.from(JSON.stringify(plan))).toString('base64');
  const gems = { '0.5.5.4': [[493, 'Metadata/Items/Gem/SkillGemStampede'], [231, 'Metadata/Items/Gems/SupportGemFistOfWarThree'], [97, 'Metadata/Items/Gems/SkillGemInfernalCry']] };
  const pageAsked = [];
  const vdeps = (html) =>
    deps({
      fetchText: async () => html,
      pageCapture: async (site, url, o) => {
        pageAsked.push([site, url]);
        return o.pick({ hash, gems });
      },
    });
  const b = await importBuild('https://www.poe-vault.com/poe2/warrior/titan/stampede-build-guide', vdeps('<script>{\\"embedUrl\\":\\"sW0ZEVAnKS3r\\"}</script>'));
  const st = b.stages[0];
  same(
    [b.className, b.ascendancy, b.source.kind, st.title, st.tree.nodes, st.tree.set1, st.tree.set2, st.groups.map((g) => g.gems.map((x) => [x.gameId, x.support]))],
    ['Warrior', 'Titan', 'poevault', 'Endgame', [10, 11, 12, 13], [11], [12], [[['Metadata/Items/Gem/SkillGemStampede', false], ['Metadata/Items/Gems/SupportGemFistOfWarThree', true]], [['Metadata/Items/Gems/SkillGemInfernalCry', false]]]],
    'PoE Vault: planner do guia com conjuntos de arma e gemas',
  );
  same(
    [st.items.map((i) => [i.slot, i.name, i.mods]), pageAsked],
    [[['helmet', 'Onslaught Brow', ['+47 to maximum Life']], ['weapon', 'Arma', []]], [['poevault', 'https://www.poe-vault.com/poe2/tools/build-planner?uid=sW0ZEVAnKS3r']]],
    'PoE Vault: itens do planner e página aberta',
  );
  const link = input.classifyInput('https://www.poe-vault.com/poe2/tools/build-planner?uid=sW0ZEVAnKS3r');
  same([link.kind, link.uid], ['poevault-planner', 'sW0ZEVAnKS3r'], 'PoE Vault: link direto do planner');
  same(input.classifyInput('https://www.poe-vault.com/poe2/tools/build-planner?hash=' + encodeURIComponent(hash)).hash, hash, 'PoE Vault: link do planner com a build no endereço');
  same(await codeOf(() => vault.decodePlan('isso não é um plano')), 'invalid', 'PoE Vault: plano inválido');
  same(
    await codeOf(() => importBuild('https://www.poe-vault.com/poe2/warrior/titan/stampede-build-guide', vdeps('<p>nada</p>'))),
    'no-pob',
    'PoE Vault: guia sem PoB e sem planner',
  );
  // Planner since 1.0: the gem itself (id or { id, level }) in the slot, no gem lists needed.
  const plan2 = { ...plan, ver: '1.0.0.2', vs: [{ ...plan.vs[0], s: [{ name: 'Act 1', slots: [[{ id: 'Metadata/Items/Gems/SkillGemIceNova', level: 20 }, 'Metadata/Items/Gems/SupportGemControlledDestruction']] }] }] };
  const hash2 = zlib.brotliCompressSync(Buffer.from(JSON.stringify(plan2))).toString('base64');
  const b2 = await vault.importPoeVaultPlanner(
    { uid: 'sW0ZEVAnKS3r', hash: '', url: 'https://www.poe-vault.com/poe2/tools/build-planner?uid=sW0ZEVAnKS3r' },
    {},
    { pageCapture: async (_site, _url, o) => o.pick({ hash: hash2, gems: {} }) },
  );
  same(
    b2.stages[0].groups[0].gems.map((g) => [g.gameId, g.support, g.level]),
    [['Metadata/Items/Gems/SkillGemIceNova', false, 20], ['Metadata/Items/Gems/SupportGemControlledDestruction', true, null]],
    'PoE Vault: planner da 1.0 com a gema no lugar do número',
  );
  same(
    await codeOf(() => vault.importPoeVaultPlanner({ uid: 'sW0ZEVAnKS3r', hash: '', url: '' }, {}, { pageCapture: async (_s, _u, o) => o.pick({ hash, gems: {} }) })),
    'network',
    'PoE Vault: plano antigo sem as listas de gemas não importa sem gemas',
  );
}
// Public pages carry the build under userGeneratedDocumentBySlug (PAGE_STATE_JS maps each query to state.data).
const pageShape = (f) =>
  f.field === 'userGeneratedDocumentBySlug' ? [[{ game: { documents: { userGeneratedDocumentBySlug: f.document } } }]] : f;
const capture = (file) => async (site, url, o) =>
  site === 'mobalytics' ? o.pick(pageShape(fixture(file))) : null;
const viaMob = await importBuild(
  'https://mobalytics.gg/poe-2/builds/exemplo-a',
  deps({ pageCapture: capture('mobalytics-public-act-titles.json') }),
);
same(
  [viaMob.stages.length, viaMob.source.url],
  [3, 'https://mobalytics.gg/poe-2/builds/exemplo-a'],
  'importar build pública do Mobalytics',
);
same(
  await codeOf(() =>
    importBuild(
      'https://mobalytics.gg/poe-2/builds/exemplo-a',
      deps({ pageCapture: async (site, url, o) => o.pick([{ related: fixture('mobalytics-public-act-titles.json').document }]) }),
    ),
  ),
  'not-found',
  'build pública: outra build da página (relacionadas) não conta',
);
const viaProfile = await importBuild(
  'https://mobalytics.gg/poe-2/profile/alguem/builds/00000000-0000-4000-8000-00000000000d',
  deps({ pageCapture: capture('mobalytics-profile-iceshot.json') }),
);
same(viaProfile.stages.length, 6, 'importar build de perfil do Mobalytics');
same(
  await codeOf(() =>
    importBuild(
      'https://mobalytics.gg/poe-2/profile/alguem/builds/00000000-0000-4000-8000-0000000000ff',
      deps({ pageCapture: capture('mobalytics-profile-iceshot.json') }),
    ),
  ),
  'not-found',
  'build de perfil com outro id',
);
same(
  await codeOf(() => importBuild('https://example.com/x', deps())),
  'unsupported',
  'site fora da lista',
);
same(await codeOf(() => importBuild('', deps())), 'empty', 'nada colado');

// --- replies over IPC ---
const r1 = errors.toReply(new errors.FollowError('network', 'sem rede'));
same(r1, { ok: false, code: 'network', error: 'sem rede' }, 'resposta de erro conhecido');
const r2 = errors.toReply(new Error('boom'));
same(
  [r2.ok, r2.code, typeof r2.error],
  [false, 'invalid', 'string'],
  'erro inesperado vira "invalid"',
);
let busy;
try {
  errors.fail('busy');
} catch (err) {
  busy = err;
}
same(busy?.code, 'cancelled', 'importação em andamento usa o código "cancelled"');

{
  // Check-on-start never opens a site window: the page helpers get silent.
  const page = require('../main/src/follow/page-window.cjs');
  const seen = [];
  const keep = { pageFetch: page.pageFetch, pageCapture: page.pageCapture };
  page.pageFetch = async (...a) => (seen.push(['fetch', a[3]]), null);
  page.pageCapture = async (...a) => (seen.push(['capture', a[2].silent]), null);
  const sd = require('../main/src/follow/follow-import.cjs').silentDeps();
  await sd.pageFetch('ninja', 'u', '/p');
  await sd.pageCapture('mobalytics', 'u', { pick: () => null });
  Object.assign(page, keep);
  same(seen, [['fetch', { silent: true }], ['capture', true]], 'conferência ao abrir: janelas dos sites em modo silencioso');
}
{
  // A site that never answers: the wait ends with an error instead of blocking every later import.
  const { until } = require('../main/src/follow/page-window.cjs');
  const now = Date.now;
  let skew = 0;
  Date.now = () => now() + skew;
  const forever = new Promise(() => {});
  const state = { closedByUser: false, failed: false, shown: false, loaded: false, loadedAt: 0, win: { isDestroyed: () => false, webContents: { executeJavaScript: () => forever } } };
  const realSetTimeout = globalThis.setTimeout;
  // Every wait passes at once, and the clock with it.
  globalThis.setTimeout = (fn, ms, ...args) => realSetTimeout(() => ((skew += ms), fn(...args)), 0);
  const err = await until(state, () => forever).then(() => null, (e) => e);
  globalThis.setTimeout = realSetTimeout;
  Date.now = now;
  same(err?.code, 'network', 'site que nunca responde: erro de rede, a importação não fica presa');
}
{
  // The page of the site crashes: its window is closed for it, and the import says so instead of ending in silence.
  const { EventEmitter } = await import('node:events');
  class Page extends EventEmitter {
    constructor() {
      super();
      this.webContents = Object.assign(new EventEmitter(), { setAudioMuted() {}, setWindowOpenHandler() {}, executeJavaScript: async () => null, debugger: { isAttached: () => false } });
    }
    gone = false;
    isDestroyed = () => this.gone;
    destroy() {
      this.gone = true;
      this.emit('closed');
    }
    async loadURL() {
      this.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
      this.destroy();
    }
  }
  const session = { fromPartition: () => ({ webRequest: { onBeforeRequest() {} }, setPermissionRequestHandler() {} }) };
  const at = require.resolve('electron');
  const kept = require.cache[at];
  require.cache[at] = { id: at, filename: at, loaded: true, exports: { BrowserWindow: Page, session } };
  const { pageFetch } = require('../main/src/follow/page-window.cjs');
  const err = await pageFetch('ninja', 'https://poe.ninja/poe2/builds', '/x').then(() => null, (e) => e);
  if (kept) require.cache[at] = kept;
  else delete require.cache[at];
  same(err?.code, 'network', 'página do site travou: a importação termina com um aviso');
}
{
  // The page's own copy button: the code comes back, and the player's clipboard stays as it was.
  const { EventEmitter } = await import('node:events');
  const vm = await import('node:vm');
  const clipboard = [];
  // api = status of the page's request for the character; late = the buttons show up only after some looks at the page.
  const open = async (buttons, { page = 200, api = 200, late = 0, asks = true } = {}) => {
    let looks = 0;
    const navigator = { clipboard: { writeText: async (v) => clipboard.push(v) } };
    const pressed = [];
    const document = {
      title: 'Profile',
      readyState: 'complete',
      querySelector: () => null,
      querySelectorAll: () => (looks++ < late ? [] : buttons).map((b) => ({ disabled: false, ...b, click: () => (pressed.push(b.textContent), b.copy?.(navigator, document)) })),
    };
    document.execCommand = () => clipboard.push('execCommand');
    const world = vm.createContext({ navigator, document, getSelection: () => 'SELECIONADO', location: { origin: 'https://poe.ninja' } });
    world.window = world;
    class Page extends EventEmitter {
      webContents = Object.assign(new EventEmitter(), {
        setAudioMuted() {},
        setWindowOpenHandler() {},
        executeJavaScript: async (js) => vm.runInContext(js, world),
        debugger: Object.assign(new EventEmitter(), { attach() {}, detach() {}, isAttached: () => true, sendCommand: async () => ({}) }),
      });
      isDestroyed = () => false;
      destroy() {}
      async loadURL(url) {
        if (url === 'about:blank') return;
        const got = (type, at, status) => this.webContents.debugger.emit('message', {}, 'Network.responseReceived', { type, response: { url: at, status } });
        got('Document', url, page);
        if (asks) this.webContents.debugger.emit('message', {}, 'Network.requestWillBeSent', { requestId: '1', request: { url: 'https://poe.ninja/api/protected/characters/x/model/8' } });
        if (api) got('Fetch', 'https://poe.ninja/api/protected/characters/x/model/8', api);
      }
    }
    const session = { fromPartition: () => ({ webRequest: { onBeforeRequest() {} }, setPermissionRequestHandler() {} }) };
    const at = require.resolve('electron');
    const kept = require.cache[at];
    require.cache[at] = { id: at, filename: at, loaded: true, exports: { BrowserWindow: Page, session } };
    const realSetTimeout = globalThis.setTimeout;
    const now = Date.now;
    let skew = 0;
    Date.now = () => now() + skew;
    globalThis.setTimeout = (fn, ms, ...args) => realSetTimeout(() => ((skew += ms), fn(...args)), 0);
    const { pageCopy } = require('../main/src/follow/page-window.cjs');
    const res = await pageCopy('ninja', 'https://poe.ninja/poe2/profile/C/l/character/x', { label: ninja.COPY_LABEL, capture: ninja.isModelUrl, api: ninja.isCharacterApi, pick: () => null }).then((r) => r.text, (e) => e.code);
    globalThis.setTimeout = realSetTimeout;
    Date.now = now;
    if (kept) require.cache[at] = kept;
    else delete require.cache[at];
    return [res, pressed];
  };
  const rich = (navigator) => navigator.clipboard.write([{ types: ['text/plain'], getType: async () => new Blob(['CODIGO']) }]);
  same(await open([{ textContent: 'Copy link' }, { textContent: 'Copy PoB code', copy: rich }]), ['CODIGO', ['Copy PoB code']], 'poe.ninja: aperta uma vez só o botão certo');
  same(await open([{ textContent: 'Copiar código do PoB', copy: (n) => n.clipboard.writeText('OUTRO') }]), ['OUTRO', ['Copiar código do PoB']], 'poe.ninja: página em português');
  same(await open([{ textContent: 'Copy link' }]), ['not-found', []], 'poe.ninja: página sem o botão: personagem que não existe ou é privado');
  same(await open([{ textContent: 'Copy PoB code' }]), ['network', ['Copy PoB code']], 'poe.ninja: o site não deu o código: não fica esperando para sempre');
  same(await open([{ textContent: 'Copy PoB code', copy: (_n, doc) => doc.execCommand('copy') }]), ['SELECIONADO', ['Copy PoB code']], 'poe.ninja: cópia do jeito antigo também é pega');
  same(await open([{ textContent: 'Copy PoB code', copy: rich }], { late: 6 }), ['CODIGO', ['Copy PoB code']], 'poe.ninja: botão que demora a aparecer');
  same((await open([], { api: 0, asks: false }))[0], 'not-found', 'poe.ninja: página que não pede personagem nenhum: ele não existe');
  same([(await open([], { api: 0 }))[0], (await open([], { api: 429 }))[0], (await open([], { api: 500 }))[0], (await open([], { page: 503, api: 0 }))[0], (await open([], { api: 404 }))[0]], ['network', 'blocked', 'network', 'blocked', 'not-found'], 'poe.ninja: site lento ou com erro não vira personagem que não existe');
  same(clipboard, [], 'poe.ninja: a área de transferência do jogador não muda');
}
// --- runes of the items ---
{
  const { buildFromPlan } = require('../main/src/follow/import-poevault.cjs');
  const { buildFromPobXml } = require('../main/src/follow/pob-follow.cjs');
  const { lacksRunes } = require('../main/src/follow/follow-pob.cjs');
  const runes = (build) => build.stages[0].items.map((i) => i.sockets);
  const bow = (item) => maxroll.buildFromMaxrollPlanner({ data: JSON.stringify({ items: { 1: { rarity: 'rare', name: 'Arco', ...item } }, profiles: [{ name: 'E', equipment: { variants: [{ name: 'E', items: { Weapon: 1 } }] } }] }) });
  same(runes(bow({ sockets: ['Metadata/Items/SoulCores/RuneLightningGreater', null, 'Metadata/Items/SoulCores/RuneNewOne'] })), [['Greater Storm Rune', '', 'Rune New One']], 'Maxroll: runas pelo código do jogo, encaixe vazio e runa nova');
  same(runes(bow({ sockets: [] })), [undefined], 'Maxroll: item sem encaixe');
  const helm = { n: 'Coroa', b: 'Twilight Tiara', r: 'rare', rs: ['idol-of-ralakesh', 'tzamotos-soul-core-of-ferocity'], m: {} };
  same(runes(buildFromPlan({ cls: 'witch', vs: [{ n: 'v', g: { s: { helmet: helm } } }] }, new Map())), [['Idol of Ralakesh', "Tzamoto's Soul Core of Ferocity"]], 'PoE Vault: runas do item');
  const commonItem = { name: 'Gemini Bow', isUnique: false, explicitDescriptions: [] };
  const moba = (equipment) => mobalytics.buildFromMobalyticsDoc({ data: { name: 'b', buildVariants: { values: [{ id: '1', equipment }] } } }, { id: 'm' });
  same(runes(moba({ mainHand: { set1: { commonItem, runes: [{ slug: 'storm-rune' }, { slug: 'rune-of-acrobatics' }] } }, boots: { commonItem, runes: null } })), [['Storm Rune', 'Rune of Acrobatics'], undefined], 'Mobalytics: runas da arma e item sem runas');
  const item = (lines) => `<PathOfBuilding2><Build level="90" className="Witch"/><Items activeItemSet="1"><Item id="1">\n${lines.join('\n')}\n</Item><ItemSet id="1"><Slot name="Weapon 1" itemId="1"/></ItemSet></Items></PathOfBuilding2>`;
  const pob = buildFromPobXml(item(['Rarity: RARE', 'Teste', 'Gemini Bow', 'Sockets: S S S', 'Rune: Perfect Iron Rune', 'Rune: None', 'Implicits: 0', '10% increased Attack Speed']), { id: 'p' });
  same(runes(pob), [['Perfect Iron Rune', '', '']], 'PoB: runas e encaixes vazios');
  same(store.cleanBuild(pob)?.stages[0].items[0].sockets, ['Perfect Iron Rune', '', ''], 'runas ficam salvas');
  const before = { ...pob, stages: pob.stages.map((s) => ({ ...s, items: s.items.map(({ sockets: _, ...i }) => i) })) };
  same([lacksRunes(before), lacksRunes(pob), lacksRunes({ ...before, source: { kind: 'maxroll', url: 'x' } })], [true, false, false], 'build colada antes das runas: lida de novo uma vez');
  const edited = (kind) => lacksRunes({ ...before, source: { kind, url: 'x' }, pob: { edited: true } });
  same([edited('ninja'), edited('mobalytics')], [true, false], 'build de link editada no PoB2 não é mais pedida ao site: as runas vêm do arquivo dela');
  const plain = buildFromPobXml(item(['Rarity: RARE', 'Teste', 'Gemini Bow', 'Implicits: 0', '10% increased Attack Speed']), { id: 'p' });
  same(lacksRunes(store.cleanBuild(plain)), false, 'build sem encaixe nenhum não é lida de novo toda vez');
}
// --- saved builds ---
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-follow-'));
try {
  store.initFollowStore(tmp);
  const saved = { ...huntress, id: store.newId() };
  ok(/^[a-z0-9-]+$/.test(saved.id), 'id da build salva');
  ok(store.saveBuild(saved), 'salva a build');
  same(store.loadBuild(saved.id), saved, 'lê a build igual');
  const leveled = store.withStageLevel(saved, saved.stages[1].id, 18);
  same(
    [leveled.stages[1].userLevel, saved.stages[1].userLevel],
    [18, null],
    'nível digitado numa etapa (sem mudar a original)',
  );
  same(store.withStageLevel(saved, 'nao-existe', 10), null, 'etapa que não existe');
  same(
    store.withStageLevel(saved, saved.stages[0].id, 500).stages[0].userLevel,
    null,
    'nível fora de 1-100 vira vazio',
  );
  same(store.loadBuild('../config'), null, 'id com caminho é recusado');
  // Check-on-start: builds from a link, unless the player changed the PoB file in PoB2 (store keeps that mark).
  const pobFile = { profileId: saved.id, xmlPath: path.join(tmp, 'follow-x.xml'), mtimeMs: 5 };
  const editedInPob = { ...saved, id: store.newId(), pob: { ...pobFile, edited: true } };
  ok(store.saveBuild(editedInPob), 'salva build editada no PoB2');
  same(store.loadBuild(editedInPob.id).pob.edited, true, 'marca de editada no PoB2 fica salva');
  const { checksOnStart, keepPlayerChanges, sameAsSaved } = require('../main/src/follow/follow-ipc.cjs');
  const again = keepPlayerChanges({ ...saved, id: store.newId(), name: 'Nome do site' }, { ...saved, name: 'Meu arco' });
  same([again.id, again.name], [saved.id, 'Meu arco'], 'importada de novo: fica o nome dado pelo jogador');
  {
    const planner = (url) => ({ ...saved, id: store.newId(), source: { kind: saved.source.kind, url } });
    const [bare, withUid] = [planner('https://www.poe-vault.com/poe2/tools/build-planner'), planner('https://www.poe-vault.com/poe2/tools/build-planner?uid=abcdef123')];
    ok(store.saveBuild(bare) && store.saveBuild(withUid), 'salva builds do planner');
    const next = { ...bare, id: store.newId() };
    same(sameAsSaved(next).id, next.id, 'planner sem código no link: outra build não apaga a salva');
    same(sameAsSaved({ ...withUid, id: store.newId() }).id, withUid.id, 'planner com código: atualiza a mesma build');
    for (const b of [bare, withUid]) store.removeBuild(b.id);
    // Only the last few builds are kept, but the saved builds list keeps them all.
    const shared = require('../main/src/app/shared.cjs');
    const { pobXmlOf, withPobXml } = require('../main/src/follow/pob-follow.cjs');
    const url = 'https://pobb.in/abcDEF123';
    const profile = (id, xmlPath, over = {}) => ({ id, name: 'Nome do jogador', sourceKind: 'code', sourceRef: url, xmlPath, ...over });
    const linked = (id, over) => profile(id, path.join(tmp, `follow-${id}.xml`), over);
    const importAgain = (profiles) => {
      const kept = shared.config;
      shared.config = { pob: { profiles } };
      const res = sameAsSaved(withPobXml({ ...saved, id: 'nova', name: 'Do site', source: { kind: 'pobbin', url } }, '<PathOfBuilding2/>'));
      shared.config = kept;
      return [res.id, res.name, pobXmlOf(res)];
    };
    same(importAgain([linked('antiga1'), linked('antiga2'), linked('outra', { sourceRef: 'https://pobb.in/outra' })]), ['antiga2', 'Nome do jogador', '<PathOfBuilding2/>'], 'build salva que já saiu das últimas: usa a mesma (a mais nova das repetidas)');
    fs.writeFileSync(path.join(tmp, 'follow-mudada.xml'), '<PathOfBuilding2>meu</PathOfBuilding2>');
    same(importAgain([linked('mudada')])[0], 'nova', 'build salva mudada no PoB2: a importada entra como outra');
    same(importAgain([profile('character', path.join(tmp, 'follow-character.xml')), profile('minha', path.join(tmp, 'minha.xml'))]), ['nova', 'Do site', '<PathOfBuilding2/>'], 'personagem e PoB do jogador com o mesmo link: não são trocados');
  }
  same(
    [
      checksOnStart({ ...saved, pob: pobFile }),
      checksOnStart(editedInPob),
      checksOnStart({ ...saved, source: { kind: 'pob', url: '' } }),
      checksOnStart({ ...saved, source: { kind: 'ninja', url: 'https://poe.ninja/poe2/profile/A-1/liga/character/B' } }),
    ],
    [true, false, false, false],
    'conferência ao abrir: com link sim; editada no PoB2, sem link e poe.ninja (só por clique): não',
  );
  {
    const sent = [];
    const overlaysPath = require.resolve('../main/src/windowing/overlays.cjs');
    require.cache[overlaysPath] = { id: overlaysPath, filename: overlaysPath, loaded: true, exports: { send: (_win, channel) => sent.push(channel), broadcastConfig: () => undefined } };
    const shared = require('../main/src/app/shared.cjs');
    const { activeBuild, followProfile, stop } = require('../main/src/follow/follow-ipc.cjs');
    const xmlPath = path.join(tmp, 'minha.xml');
    fs.copyFileSync(path.join(root, 'scripts/fixtures/follow/pob-zahduk.xml'), xmlPath);
    const before = [shared.config, shared.configStore];
    shared.config = { follow: {}, pob: { profiles: [{ id: 'mine', name: 'Minha', xmlPath }] } };
    shared.configStore = { write: () => undefined };
    const first = followProfile('mine');
    same(first.pob.edited, undefined, 'build salva seguida: ainda não editada');
    same(followProfile('mine').pob.edited, undefined, 'seguida de novo sem mudança no arquivo: igual');
    const runes = (b) => b.stages.flatMap((s) => s.items.flatMap((i) => i.sockets ?? [])).filter(Boolean).length;
    const old = store.loadBuild(first.id);
    store.saveBuild({ ...old, stages: old.stages.map((s) => ({ ...s, items: s.items.map(({ sockets: _, ...i }) => i) })) });
    same([runes(store.loadBuild(first.id)), runes(followProfile('mine'))], [0, runes(first)], 'build salva antes das runas, escolhida de novo: as runas aparecem na hora');
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(xmlPath, later, later);
    same(followProfile('mine').pob.edited, true, 'editada no PoB2 enquanto não era a seguida: marcada, a conferência ao abrir não desfaz');
    sent.length = 0;
    activeBuild();
    same(sent, [], 'Alt+T sem mudança no arquivo: nada a avisar');
    const again = new Date(Date.now() + 9000);
    fs.utimesSync(xmlPath, again, again);
    activeBuild();
    same(sent, ['follow:changed'], 'Alt+T logo depois de salvar no PoB2: a janela principal também recebe as etapas novas');

    // The stages skipped and the start levels typed stay with their stage when another one comes before them.
    const { buildFromPobXml } = require('../main/src/follow/pob-follow.cjs');
    const specs = (titles) => titles.map((t, i) => `<Spec title="${t}" nodes="${i + 1}"/>`).join('');
    const pobWith = (titles) => `<PathOfBuilding2><Build className="Ranger"/><Tree>${specs(titles)}</Tree></PathOfBuilding2>`;
    const marked = (build) => store.withStageLevel(store.withStageSkip(build, '2', true), '3', 65);
    const marks = (build) => build.stages.map((s) => [s.title, s.userLevel, s.skipped]);
    const oldStages = ['Campanha', 'Ramo de gelo', 'Mapas'];
    const newStages = ['Comece aqui', ...oldStages];
    const kept = [['Comece aqui', null, false], ['Campanha', null, false], ['Ramo de gelo', null, true], ['Mapas', 65, false]];
    const saveInPob = (titles, seconds) => {
      fs.writeFileSync(xmlPath, pobWith(titles));
      fs.utimesSync(xmlPath, new Date(Date.now() + seconds * 1000), new Date(Date.now() + seconds * 1000));
    };
    saveInPob(oldStages, 20);
    store.saveBuild(marked(activeBuild()));
    saveInPob(newStages, 40);
    same(marks(activeBuild()), kept, 'etapa nova no começo pelo PoB2: a pulada e o nível digitado seguem as etapas deles');
    stop();
    store.removeBuild(first.id);
    const fromLink = (titles) => buildFromPobXml(pobWith(titles), { id: store.newId(), sourceKind: 'pobbin', sourceUrl: 'https://pobb.in/etapasNovas1' });
    const linked = marked(fromLink(oldStages));
    store.saveBuild(linked);
    same(marks(sameAsSaved(fromLink(newStages))), kept, 'etapa nova no começo no mesmo link: a pulada e o nível digitado seguem as etapas deles');
    store.removeBuild(linked.id);
    // A Mobalytics page with only a PoB code: its stages come from the code, with ids by position.
    const mobUrl = 'https://mobalytics.gg/poe-2/builds/so-pob';
    const onlyPob = (titles) => buildFromPobXml(pobWith(titles).replaceAll('<Spec ', '<Spec treeVersion="0_5" '), { id: store.newId(), sourceKind: 'mobalytics', sourceUrl: mobUrl });
    const fromSite = marked(onlyPob(oldStages));
    store.saveBuild(fromSite);
    same(marks(sameAsSaved(onlyPob(newStages))), kept, 'Mobalytics só com o PoB, etapa nova no começo no site: as marcas seguem as etapas deles');
    // Followed before the game renamed a gem.
    const gem = (name) => ({ ...fromSite, stages: fromSite.stages.map((s) => ({ ...s, groups: [{ label: '', enabled: true, gems: [{ name, support: true, level: 1, gameId: 'Metadata/Items/Gems/SupportGemBlindTwo' }] }] })) });
    store.saveBuild(gem('Blind II'));
    same(store.loadBuild(fromSite.id).stages[0].groups[0].gems[0].name, 'Blinding Potency', 'build salva antes de a gema mudar de nome: mostra o nome atual');
    store.removeBuild(fromSite.id);
    [shared.config, shared.configStore] = before;
  }
  same(store.loadBuild('nao-existe'), null, 'arquivo que não existe');
  fs.writeFileSync(path.join(tmp, 'quebrada.json'), '{ isso não é json');
  same(store.loadBuild('quebrada'), null, 'arquivo estragado');
  fs.writeFileSync(
    path.join(tmp, 'antiga.json'),
    JSON.stringify({ ...saved, id: 'antiga', format: 99 }),
  );
  same(store.loadBuild('antiga'), null, 'formato desconhecido');
  const edited = {
    ...saved,
    id: 'editada',
    source: { kind: 'hacker', url: 1 },
    stages: [
      {
        ...saved.stages[0],
        level: 'x',
        items: [{ slot: '../x', name: 'a' }],
        tree: { nodes: ['1', 2] },
      },
    ],
  };
  fs.writeFileSync(path.join(tmp, 'editada.json'), JSON.stringify(edited));
  const fixed = store.loadBuild('editada');
  same(
    [fixed.source, fixed.stages[0].level, fixed.stages[0].items, fixed.stages[0].tree.nodes],
    [{ kind: 'pob', url: '' }, null, [], [2]],
    'arquivo editado à mão é limpo',
  );
  ok(!store.saveBuild({ ...saved, id: '../fora' }), 'não salva com id inválido');
  const huge = store.cleanBuild({ ...saved, notes: 'x'.repeat(50000), stages: Array.from({ length: 250 }, () => saved.stages[0]) });
  same([huge.notes.length, huge.stages.length], [8000, 200], 'build enorme é cortada no limite');
  const skippedBack = store.cleanBuild(store.withStageSkip(saved, saved.stages[0].id, true));
  same([skippedBack.stages[0].skipped, store.cleanBuild(saved).stages[0].skipped], [true, false], 'etapa pulada fica guardada');
  {
    const marked = store.withStageSkip({ ...saved, id: 'cortada' }, saved.stages[0].id, true);
    const file = path.join(tmp, 'cortada.json');
    store.saveBuild(marked);
    const whole = fs.readFileSync(file, 'utf8');
    const reads = [whole.slice(0, whole.length / 2), '', 'null', '\uFEFF' + whole].map((text) => {
      fs.writeFileSync(file, text);
      return store.loadBuild('cortada')?.stages[0].skipped;
    });
    same(reads, [true, true, true, true], 'arquivo da build danificado: volta da cópia, com as etapas puladas');
    fs.writeFileSync(file, '');
    const read = fs.readFileSync;
    fs.readFileSync = (f, ...rest) => {
      if (String(f).endsWith('.bak')) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      return read(f, ...rest);
    };
    try {
      same([store.loadBuild('cortada', { busy: true }), store.loadBuild('cortada')], [undefined, null], 'cópia ocupada por um instante: a build não é esquecida');
    } finally {
      fs.readFileSync = read;
    }
    fs.unlinkSync(file);
    same(store.loadBuild('cortada'), null, 'build apagada não volta da cópia');
    store.removeBuild('cortada');
    same(fs.readdirSync(tmp).filter((f) => f.startsWith('cortada')), [], 'apagar a build apaga a cópia');
  }
  for (const f of ['quebrada', 'antiga', 'editada']) store.removeBuild(f);
  for (let i = 0; i <= store.BUILDS_KEPT; i++) store.saveBuild({ ...saved, id: `b${i}` });
  const left = fs.readdirSync(tmp).filter((f) => f.endsWith('.json'));
  same(left.length, store.BUILDS_KEPT, 'guarda só as últimas builds');
  ok(left.includes(`b${store.BUILDS_KEPT}.json`), 'a última build salva fica');
  ok(!fs.readdirSync(tmp).some((f) => f.endsWith('.tmp')), 'sem arquivo temporário sobrando');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

function pobFollowSets() {
  const xml = fs.readFileSync(new URL('./fixtures/follow/pob-zahduk.xml', import.meta.url), 'utf8');
  const b = require('../main/src/follow/pob-follow.cjs').buildFromPobXml(xml, { id: 'w' });
  const kept = store.cleanBuild(b);
  const tree = kept.stages.find((s) => s.tree)?.tree;
  const alt = require('../main/src/follow/follow-pob.cjs').toBuildData(kept, 0, (n) => `Etapa ${n}`).treeSpecs[0];
  return tree?.set1?.length === alt?.set1?.length && tree?.set2?.length === alt?.set2?.length ? [tree?.set1?.length, tree?.set2?.length] : ['diferente', alt?.set1?.length];
}

{
  // A build code from a stranger is read in the main process: thousands of rows must not hold the hotkeys (it took 40 s).
  const { buildFromPobXml } = require('../main/src/follow/pob-follow.cjs');
  const { parseBuildData } = require('../main/src/pob/pob-build-data.cjs');
  const vault = require('../main/src/follow/import-poevault.cjs');
  const list = (n, row) => Array.from({ length: n }, (_, i) => row(i + 1)).join('');
  const n = 6000;
  const many = `<PathOfBuilding2><Build level="90" className="Witch"/><Skills activeSkillSet="1">${list(n, (i) => `<SkillSet id="${i}" title="s${i}"></SkillSet>`)}</Skills><Tree activeSpec="1">${list(n, (i) => `<Spec title="t${i}" nodes="1"></Spec>`)}</Tree><Items>${list(n, (i) => `<ItemSet id="${i}" title="i${i}"></ItemSet>`)}</Items></PathOfBuilding2>`;
  // Processor time: the other tests running beside this one do not count.
  const timed = (fn) => {
    const start = process.cpuUsage();
    const out = fn();
    const { user, system } = process.cpuUsage(start);
    return { out, ms: (user + system) / 1000 };
  };
  const big = timed(() => buildFromPobXml(many, { id: 'x' }));
  same(big.out.stages.length, 200, 'código com milhares de conjuntos: fica com as primeiras etapas');
  ok(big.ms < 5000, `código com milhares de conjuntos: ${Math.round(big.ms)} ms`);
  const jewels = 100_000;
  const sockets = `<PathOfBuilding2><Build level="90" className="Witch"/><Tree activeSpec="1"><Spec title="t" nodes="${Array.from({ length: jewels }, (_, i) => i + 1).join()}"><Sockets>${list(jewels, (i) => `<Socket nodeId="${jewels + 1 - i}" itemId="1"/>`)}<Socket nodeId="${jewels + 5}" itemId="1"/></Sockets></Spec></Tree></PathOfBuilding2>`;
  const tree = timed(() => parseBuildData(sockets).treeSpecs[0]);
  same(tree.out.jewels.length, jewels, 'joias: só as dos encaixes pegos na árvore');
  ok(tree.ms < 1500, `código com milhares de encaixes: ${Math.round(tree.ms)} ms`);

  // The other sites join their lists the same way.
  const rows = (len, row) => Array.from({ length: len }, (_, i) => row(i));
  const read = (name, limit, fn) => {
    const { out, ms } = timed(fn);
    same([out.stages.length, ms < limit], [200, true], `${name}: 200 etapas em ${Math.round(ms)} ms`);
    return out;
  };
  const plan = (profile, items) => ({ name: 'a', data: JSON.stringify({ items, profiles: [{ name: 'p', ...profile }] }) });
  read('Maxroll com milhares de etapas', 1500, () =>
    maxroll.buildFromMaxrollPlanner(plan({ skills: { steps: rows(4000, (i) => ({ name: `s${i}`, skills: [{ gems: [{ id: 'x' }] }] })) }, passives: { variants: rows(3999, (i) => ({ name: `t${i}` })) } })),
  );
  const mods = Object.fromEntries(Object.keys(require('../renderer/public/data/item-catalog.json').mods).slice(0, 3000).map((id) => [id, { a: 1 }]));
  const worn = read('Maxroll com o mesmo item em todas as etapas', 1500, () =>
    maxroll.buildFromMaxrollPlanner(plan({ equipment: { variants: rows(200, (i) => ({ name: `e${i}`, items: { Helm: 7, Belt: 7, Gloves: 7 } })) } }, { 7: { name: 'Elmo', mods: { explicit: mods } } })),
  );
  same([worn.stages[0].items.length, worn.stages[199].items.length], [3, 3], 'Maxroll: o item repetido continua em cada etapa');
  read('PoE Vault com milhares de etapas', 1500, () => vault.buildFromPlan({ cls: 'ranger', vs: [{ n: 'v', s: rows(4000, (i) => ({ name: `s${i}`, slots: [['x']] })), t: { ts: rows(3999, (i) => ({ n: `t${i}` })) } }] }, new Map()));
  // Few stages in each profile, but thousands of profiles (a short PoE Vault link can hold them).
  read('Maxroll com milhares de perfis', 1500, () =>
    maxroll.buildFromMaxrollPlanner({ name: 'a', data: JSON.stringify({ profiles: rows(4000, () => ({ name: 'p', skills: { steps: rows(200, () => ({})) }, passives: { variants: [{ history: [1] }] } })) }) }),
  );
  read('PoE Vault com milhares de variantes', 1500, () => vault.buildFromPlan({ cls: 'ranger', vs: rows(4000, () => ({ n: 'v', s: rows(200, () => ({})), t: { ts: [{ an: [[1, 0]] }] } })) }, new Map()));
  const note = { value: { children: rows(20_000, () => ({ text: 'w' })) } };
  const childrenIds = Array(3000).fill('w');
  const variants = rows(4000, (i) => ({ id: `v${i}`, title: `t${i}`, childrenIds }));
  read('Mobalytics com a mesma nota em todas as etapas', 1500, () =>
    mobalytics.buildFromMobalyticsDoc({ data: { name: 'n', buildVariants: { values: variants } }, content: [{ id: 'c', data: { childrenVariants: variants } }, { id: 'w', data: { description: note } }] }),
  );
  // One huge variant listed in every stage.
  const same200 = rows(200, (i) => ({ id: 'v', title: `t${i}` }));
  const huge = {
    id: 'v',
    skillGems: { gems: rows(8000, () => ({ activeSkill: { gemSlug: 'spark' }, subSkills: rows(5, () => ({ gemSlug: 'rage-i', gemType: 'SUPPORT' })) })) },
    passiveTree: { mainTree: { selectedSlugs: rows(100_000, (i) => `node-${i + 1}`) } },
  };
  read('Mobalytics com a mesma variante em todas as etapas', 1500, () =>
    mobalytics.buildFromMobalyticsDoc({ data: { name: 'n', buildVariants: { values: [huge] } }, content: [{ id: 'c', data: { childrenVariants: same200 } }] }),
  );
}

console.log(
  errorsFound
    ? `${errorsFound} erro(s) em ${checked} conferências`
    : `importar build: ${checked} conferências OK`,
);
process.exit(errorsFound ? 1 : 0);
