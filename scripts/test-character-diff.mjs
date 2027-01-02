// Usage: npm run test:character-diff
import fs from 'node:fs';
import path from 'node:path';
import { createRequire, registerHooks } from 'node:module';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const diff = await import('../renderer/src/web/my-character/character-diff.ts');
const require = createRequire(import.meta.url);
const pobFollow = require('../main/src/follow/pob-follow.cjs');
const pobData = require('../main/src/pob/pob-build-data.cjs');

const fixtures = path.join(import.meta.dirname, 'fixtures', 'follow');
let errors = 0;
let checked = 0;
const ok = (cond, msg) => {
  checked++;
  if (!cond && ++errors <= 30) console.log('ERRO: ' + msg);
};
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

const xml = fs.readFileSync(path.join(fixtures, 'pob-zahduk.xml'), 'utf8');
const followed = pobFollow.buildFromPobXml(xml, { id: 'sorc', importedAt: 1 });
const stage = followed.stages[0];
const mine = pobData.parseBuildData(xml);

// --- same PoB on both sides: nothing missing ---
const self = diff.characterDiff(mine, stage, 'pob');
same([self.missingSkills, self.missingSupports, self.missingNotables, self.extraNotables, self.missingSmall, self.extraSmall], [[], [], [], [], 0, 0], 'mesmo PoB = nada faltando');
ok(self.hasTree && !self.partial, 'PoB completo tem árvore e não é parcial');

// --- a gem bound to a monster: the build or the character may not say which one ---
{
  const gem = (name, support = false) => ({ name, support, enabled: true });
  const compare = (wants, has) => {
    const sides = [wants, has].map((gems) => gems.map((g) => (typeof g === 'string' ? gem(g) : g)));
    const r = diff.characterDiff({ ...mine, skillSets: [{ active: true, groups: [{ enabled: true, gems: sides[1] }] }] }, { ...stage, groups: [{ enabled: true, gems: sides[0] }] }, 'pob');
    return [r.missingSkills, r.missingSupports.flatMap((s) => s.supports)];
  };
  for (const [wants, has] of [['Spectre', 'Spectre: {0}'], ['Spectre', 'Spectre: Rust Skeleton'], ['Companion: Wolf', 'Companion: {0}'], ['Spectre: Vaal Guard', 'Spectre: Vaal Guard']]) {
    same(compare([wants], [has]), [[], []], `${wants} na build e ${has} no personagem é a mesma gema`);
  }
  same(compare(['Spectre', gem('Feeding Frenzy', true)], ['Spectre: {0}']), [[], ['Feeding Frenzy']], 'e o suporte que falta nela aparece');
  same(compare(['Spectre: Vaal Guard'], ['Spectre: Rust Skeleton']), [['Spectre: Vaal Guard'], []], 'outro monstro é outra gema');
}

// --- character behind the build ---
const clone = structuredClone(mine);
const set = clone.skillSets.find((s) => s.active) ?? clone.skillSets[0];
const firstSkill = stage.groups[0].gems.find((g) => !g.support).name;
const firstSupport = stage.groups[0].gems.find((g) => g.support).name;
// Drop the support from the first group and every group of another skill.
const otherGroup = stage.groups.find((g) => g.enabled !== false && g.gems.some((x) => !x.support && x.name !== firstSkill) && !g.gems.some((x) => x.name === firstSkill));
const otherSkill = otherGroup.gems.find((x) => !x.support).name;
for (const g of set.groups) g.gems = g.gems.filter((x) => !(x.name === firstSupport && g.gems.some((y) => y.name === firstSkill)));
set.groups = set.groups.filter((g) => !g.gems.some((x) => !x.support && x.name === otherSkill));
// Upper case on the character side still matches.
for (const g of set.groups) for (const x of g.gems) x.name = x.name.toUpperCase();
const spec = clone.treeSpecs.find((s) => s.active) ?? clone.treeSpecs[0];
const [n1, n2, n3] = stage.tree.nodes;
spec.nodes = spec.nodes.filter((n) => n !== n1 && n !== n2 && n !== n3).concat([999001, 999002]);
const names = { [n1]: { name: 'Notable B', notable: true }, [n2]: { name: 'Keystone A', keystone: true }, [n3]: { name: 'Small' }, 999001: { name: 'Elsewhere', notable: true }, 999002: { name: 'Small' } };
const behind = diff.characterDiff(clone, stage, 'pob', (id) => names[id] ?? null);
ok(behind.missingSkills.includes(otherSkill), `skill que falta: ${otherSkill}`);
ok(!behind.missingSkills.includes(firstSkill), 'skill presente não falta (maiúsculas não importam)');
same(behind.missingSupports.find((r) => r.skill === firstSkill)?.supports.includes(firstSupport), true, 'suporte que falta na skill');
same(behind.missingNotables, ['Keystone A', 'Notable B'], 'notáveis e keystones que faltam, em ordem');
same([behind.missingSmall, behind.extraNotables, behind.extraSmall], [1, ['Elsewhere'], 1], 'pontos pequenos e pontos fora da build');

// --- a PoB writes the class and ascendancy starts among the points, a site's planner does not ---
const [startA, startB, ...points] = stage.tree.nodes;
const starts = { [startA]: { name: 'SORCERESS', classesStart: ['Sorceress'] }, [startB]: { name: 'Stormweaver', ascendancyStart: true } };
const siteStage = { ...stage, tree: { ...stage.tree, nodes: points } };
const sameTree = diff.characterDiff(mine, siteStage, 'mobalytics', (id) => starts[id] ?? null);
same([sameTree.extraNotables, sameTree.extraSmall, sameTree.missingSmall], [[], 0, 0], 'mesma árvore da etapa do site: nada fora da build');

// --- PoB2 keeps the quest rewards among the points, but they are not on the passive tree ---
const quest = { ...mine, treeSpecs: mine.treeSpecs.map((s) => ({ ...s, nodes: [...s.nodes, 7753, 7855] })) };
const questTree = diff.characterDiff(quest, stage, 'pob', () => null);
same([questTree.extraSmall, questTree.missingSmall], [0, 0], 'recompensas de missão não são pontos fora da build');
same(diff.characterDiff(quest, stage, 'pob').extraSmall, 2, 'sem o PoB2 para ler a árvore, conta como veio');

// --- turned-off groups of the build are alternatives ---
const offStage = structuredClone(stage);
offStage.groups = [{ label: '', enabled: false, gems: [{ name: 'Not Taken', support: false, level: 1, gameId: '' }] }, ...offStage.groups];
ok(!diff.characterDiff(mine, offStage, 'pob').missingSkills.includes('Not Taken'), 'grupo desligado na build não conta');

// --- the same support in another tier ---
{
  const gem = (name, support = false) => ({ name, support, level: 1, gameId: '', enabled: true });
  const group = (...names) => ({ label: '', enabled: true, gems: [gem('Wolf Pack'), ...names.map((n) => gem(n, true))] });
  const has = (...names) => ({ ...mine, skillSets: [{ id: '1', title: '', active: true, groups: [group(...names)] }] });
  const wants = (...names) => ({ ...stage, groups: [group(...names)] });
  const lacks = (have, want) => diff.characterDiff(has(...have), wants(...want), 'pob').missingSupports.map((r) => [r.supports, r.lower]);
  same(lacks(['Feeding Frenzy II'], ['Feeding Frenzy I']), [], 'nível maior do mesmo suporte não falta');
  same(lacks(['Feeding Frenzy I', 'Pierce'], ['Feeding Frenzy II', 'Pierce I']), [[[], [{ name: 'Feeding Frenzy II', have: 'Feeding Frenzy I' }]]], 'nível menor aparece como o que você tem');
  same(lacks(['Brutality III'], ['Feeding Frenzy I']), [[['Feeding Frenzy I'], []]], 'outro suporte continua faltando');
}

// --- no tree on the build side ---
const noTree = diff.characterDiff(mine, { ...stage, tree: null }, 'ninja');
same([noTree.hasTree, noTree.missingSmall, noTree.extraSmall], [false, 0, 0], 'sem árvore na build: árvore fora da comparação');

// --- partial sources ---
for (const k of ['maxroll', 'mobalytics', 'poevault']) ok(diff.characterDiff(mine, stage, k).partial, `fonte parcial: ${k}`);
for (const k of ['pob', 'pobbin', 'paste', 'ninja', null]) ok(!diff.characterDiff(mine, stage, k).partial, `fonte completa: ${k}`);
same(diff.characterDiff(mine, null, null).missingSkills, [], 'sem build seguida: nada a comparar');

// --- old code: 3 levels or more behind ---
same([diff.isStaleLevel(48, 47), diff.isStaleLevel(47, 47), diff.isStaleLevel(null, 47), diff.isStaleLevel(50, null), diff.isStaleLevel(40, 47)], [true, false, false, false, false], 'aviso de nível');

if (errors) {
  console.log(`\n${errors} erro(s) em ${checked} verificações.`);
  process.exit(1);
}
console.log(`Meu personagem OK (${checked} verificações)`);
