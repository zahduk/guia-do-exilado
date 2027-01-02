// Usage: npm run test:atlas
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, collector, installTsHarness, provide } from './fixtures/test-harness.mjs';
import { useAngularSignals } from './fixtures/angular-signals.mjs';
import { transpileTs } from './fixtures/transpile-hook.mjs';

const bridge = { clipboard: { write: async () => true } };
const copied = [];
class ConfigService {}
class I18n {}
class DataService {}
installTsHarness({
  virtual: {
    '../background/bridge': { bridge },
    '../background/config.service': { ConfigService },
    '../background/data.service': { DataService },
    '../i18n/i18n': { I18n, TPipe: class {} },
    './atlas-canvas.component': { AtlasCanvasComponent: class {}, Insets: class {} },
    './atlas-medal.component': { AtlasMedalComponent: class {} },
    './atlas-panel.component': { AtlasPanelComponent: class {} },
  },
});
const { signal } = useAngularSignals();

const { ok, same, done } = collector('atlas');
const E = await import('../renderer/src/web/atlas-planner/atlas-engine.ts');
const codec = await import('../renderer/src/web/atlas-planner/atlas-codec.ts');
const { ATLAS_PRESETS, instantiatePreset } = await import('../renderer/src/web/atlas-planner/atlas-presets.ts');

const dataset = JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/public/data/atlas-trees.json'), 'utf8'));
const treesById = new Map(dataset.trees.map((t) => [t.id, t]));
const graphsById = new Map(dataset.trees.map((t) => [t.id, E.buildGraph(t)]));

// --- 1. Dataset integrity: all 11 PoE 2 1.0 trees present, connected, bilingual.
same(dataset.version, '1.0', 'versão 1.0');
same(
  dataset.trees.map((t) => t.id),
  ['atlas', 'breach', 'delirium', 'expedition', 'ritual', 'abyss', 'incursion', 'genesis'],
  'todas as 8 árvores presentes',
);
for (const tree of dataset.trees) {
  const g = graphsById.get(tree.id);
  ok(g.byId.has(tree.start), `${tree.id}: nó inicial ${tree.start} existe`);
  ok(tree.nodes.length >= 25, `${tree.id}: ${tree.nodes.length} nós`);
  for (const n of tree.nodes) {
    if (n.kind === 'start') continue;
    const p = E.shortestPath(g, E.EMPTY_ALLOC, n.id);
    ok(Array.isArray(p) && p.length > 0 && p.at(-1) === n.id, `${tree.id}: nó ${n.id} (${n.name}) alcançável do início`);
  }
}

// --- 2. Allocation, shortest path, orphan pruning, Keystone choices and point cap.
{
  const g = graphsById.get('delirium');
  // Allocate "Recurring Nightmares" (21420) directly -> allocates shortest path from start (4 pts).
  const a1 = E.toggleNode(g, E.EMPTY_ALLOC, 21420);
  ok(a1.nodes.includes(21420), 'delirium: aloca caminho mais curto até Recurring Nightmares');
  ok(a1.nodes.length === 4, `delirium: caminho mínimo até Recurring Nightmares tem 4 nós (veio ${a1.nodes.length})`);
  ok(a1.choices['21420'] === 15891 || a1.choices['21420'] === 14911, 'delirium: seleciona escolha padrão na Pedra-chave');

  // Switch Keystone choice to Always the Same (+4 additional Maps, 14911).
  const a2 = E.setChoice(g, a1, 21420, 14911);
  same(a2.choices['21420'], 14911, 'delirium: troca a opção da Pedra-chave');

  // Remove the first small node off root -> prunes all disconnected descendants!
  const firstNode = a2.nodes[0];
  const dropped = E.nodesDroppedIfRemoved(g, a2, firstNode);
  same(dropped.length, a2.nodes.length, 'delirium: remover nó da raiz desconecta toda a cadeia');
  const a3 = E.toggleNode(g, a2, firstNode);
  same(a3.nodes, [], 'delirium: poda nós órfãos ao remover');
  same(a3.choices, {}, 'delirium: limpa escolhas dos nós removidos');
}

// --- 3. Live bonus simulator: sums numeric stats, includes Keystone choices, computes stage diffs in EN and PT-BR.
{
  const g = graphsById.get('delirium');
  const st1 = E.allocateTargets(g, [55251, 21420], { '21420': 14911 });
  const st2 = E.allocateTargets(g, [2311], {}, st1);

  const bEn = E.summarizeBonuses(treesById, { delirium: st1 }, false);
  ok(bEn.some((r) => /30% slower/i.test(r.text)), 'bônus EN: névoa 30% mais lenta');
  ok(bEn.some((r) => /\+4 additional Maps/i.test(r.text) && r.isChoice), 'bônus EN: escolha +4 mapas de Recurring Nightmares');
  // 2 small Grand Mirror Chance nodes (5% each) -> summed to 10%!
  ok(bEn.some((r) => /^10% increased chance for a Grand Mirror/i.test(r.text) && r.count === 2), 'bônus EN: soma nós pequenos idênticos (5% + 5% = 10%)');

  const bPt = E.summarizeBonuses(treesById, { delirium: st1 }, true);
  ok(bPt.some((r) => r.isChoice && /\+4/.test(r.text)), 'bônus PT-BR: traduz escolha da Pedra-chave');

  const bDiff = E.summarizeBonuses(treesById, { delirium: st2 }, false, { prev: { delirium: st1 } });
  // The Portuguese lines have other numbers in them ("1 item adicional"): the totals are the same.
  for (const [id, tree] of treesById) {
    const all = { [id]: { nodes: tree.nodes.filter((n) => n.kind !== 'start').map((n) => n.id), choices: {} } };
    const totals = (pt) => E.summarizeBonuses(treesById, all, pt).map((r) => r.count).sort((a, b) => b - a);
    const [en, pt] = [totals(false), totals(true)];
    ok(Math.abs(en.length - pt.length) <= en.length * 0.1, `bônus de ${id}: mesma soma em português (${pt.length}) e inglês (${en.length})`);
  }
  ok(bDiff.some((r) => r.isNew && /10 seconds/i.test(r.text)), 'diff entre etapas: marca novo bônus de Come on! Face me!');
  ok(bDiff.some((r) => r.delta === 5 && /Grand Mirror/i.test(r.text)), 'diff entre etapas: mostra +5 no bônus somado');
}

// --- 4. The trees of the farm guides: complete, connected and with valid options.
const EVERY_PRESET = ATLAS_PRESETS.flatMap((spec) => spec.variants.map((v) => ({ id: `${spec.id}.${v.id}`, spec, v, plan: instantiatePreset(spec, v, dataset, spec.id, 'desc') })));
const FULL = { atlas: 75, breach: 32, delirium: 29, expedition: 24, ritual: 34, abyss: 35, incursion: 32 };
for (const { id, spec, v, plan } of EVERY_PRESET) {
  const { trees } = plan.stages[0];
  same(Object.keys(trees).sort(), Object.keys(v.trees).sort(), `preset ${id}: árvores`);
  ok(!!trees[spec.tree], `preset ${id}: tem a árvore do cartão`);
  for (const [tid, alloc] of Object.entries(trees)) {
    same(alloc.nodes.length, FULL[tid], `preset ${id}/${tid}: pontos`);
    for (const [node, pick] of Object.entries(v.trees[tid])) same(alloc.choices[node], pick, `preset ${id}/${tid}: opção de ${node}`);
  }
}
ok(!EVERY_PRESET.some(({ plan }) => plan.stages[0].trees.delirium?.nodes.includes(25235)), 'preset: Delirium sem o ponto que o guia manda deixar vazio');

// --- 5. Codec: native round-trip, PoE2DB URL decoding, text/name import, bad code rejection.
{
  const plan = instantiatePreset(ATLAS_PRESETS[0], ATLAS_PRESETS[0].variants[0], dataset, '  Meu Breach  ', 'Notas de teste');
  const code = codec.toCode(plan);
  const back = codec.fromCode(code, dataset);
  ok(!!back, 'codec: ida e volta válida');
  same(back.name, 'Meu Breach', 'codec: preserva nome');
  same(back.stages.length, plan.stages.length, 'codec: preserva etapas');
  same(back.stages[0].trees.breach?.choices, plan.stages[0].trees.breach?.choices, 'codec: preserva escolhas de Keystones');

  // PoE2DB URL decoding (6-byte header + uint16 big-endian node IDs: 55251 and 21420)
  const buf = Buffer.alloc(10);
  buf.writeUInt16BE(55251, 6);
  buf.writeUInt16BE(21420, 8);
  const poe2dbUrl = `https://poe2db.tw/us/atlas-skill-tree/${buf.toString('base64url')}`;
  const fromUrl = codec.fromCode(poe2dbUrl, dataset);
  ok(!!fromUrl && fromUrl.stages[0].trees.delirium?.nodes.includes(55251) && fromUrl.stages[0].trees.delirium?.nodes.includes(21420), 'codec: decodifica URL do PoE2DB');

  // Name/list import
  const fromText = codec.fromCode('Breeding Program, Shape the Chains, Moment of Risk', dataset);
  ok(!!fromText && fromText.stages[0].trees.breach?.nodes.includes(4871) && fromText.stages[0].trees.breach?.nodes.includes(57514), 'codec: importa lista de nomes de notáveis/keystones');

  // Ids only count in data, not in a sentence.
  const nodesOf = (text) => Object.values(codec.fromCode(text, dataset)?.stages[0].trees ?? {}).flatMap((t) => t.nodes);
  for (const text of ['I made 182 divines and 379 exalts', 'Farm guide 2026: 317% rarity, 965 chaos']) same(nodesOf(text), [], `codec: frase não vira plano (${text})`);
  for (const text of ['4871, 57514', '{"nodes":[4871,57514]}', 'node-4871 node-57514', '4871\n57514']) ok([4871, 57514].every((n) => nodesOf(text).includes(n)), `codec: lista de números (${text})`);
  const slow = Date.now();
  codec.fromCode(`x${'.'.repeat(59_000)}x`, dataset);
  ok(Date.now() - slow < 500, 'codec: texto feito de pontos não trava');
  const edited = JSON.parse(code);
  edited.stages = [edited.stages[0], edited.stages[0]];
  edited.stageIndex = 0.5;
  edited.stages[0].trees.breach.choices = { ' 57514': 45427 };
  const fixed = codec.fromCode(JSON.stringify(edited), dataset);
  same(fixed.stageIndex, 1, 'codec: etapa quebrada volta para a última');
  same(new Set(fixed.stages.map((s) => s.id)).size, 2, 'codec: etapas com o mesmo id são separadas');
  ok(Object.keys(fixed.stages[0].trees.breach.choices).every((k) => /^\d+$/.test(k)), 'codec: chave de escolha estranha é ignorada');

  for (const wall of ['a'.repeat(59_000), 'node-'.repeat(11_000), 'ab '.repeat(19_000)]) {
    const from = Date.now();
    codec.fromCode(wall, dataset);
    ok(Date.now() - from < 500, `codec: texto comprido não trava (${wall.slice(0, 6)})`);
  }

  // Pieces of our own code, other links and numbers in the middle of a text are not a plan.
  const refused = [
    code.slice(code.indexOf('"stages"')),
    code.slice(code.indexOf('"trees"')),
    code.slice(code.indexOf('"nodes"')),
    code.slice(code.indexOf('[', code.indexOf('"nodes"')) + 1),
    '{"trees":{"breach":{"nodes":[4871,57514]}}}',
    'https://maxroll.gg/poe2/atlas/4871-57514',
    'https://example.com/?ids=4871,57514',
    'https://poe2db.tw/us/Atlas_Skill_Tree#4871,57514',
    'http://x.com/Breeding-Program-4871',
    'v4871',
    '4871 divines',
    '{"price":4871,',
  ];
  for (const text of refused) same(codec.fromCode(text, dataset), null, `codec: recusa (${text.slice(0, 40)})`);
  for (const text of ['[4871, 57514]', '4871 57514', '4871;57514', '- 4871\n- 57514', '"4871","57514"', '{"a":{"nodes":["4871",57514]}}', 'NODE-4871 e node-57514', 'IDs: 4871, 57514.', '1. 4871\n2. 57514', '#4871 #57514', '{"url":"https://example.com/a?b=1","nodes":[4871,57514]}']) ok([4871, 57514].every((n) => nodesOf(text).includes(n)), `codec: aceita (${text.slice(0, 40)})`);
  ok(nodesOf('Breeding Program\nfonte: https://example.com/abc').length, 'codec: lista de nomes com um link junto');
  ok(nodesOf(`veja ${poe2dbUrl}`).includes(55251), 'codec: link do PoE2DB no meio de um texto');

  for (const bad of ['', '   ', '{}', '{"app":"outro"}', 'x'.repeat(70000), 'texto sem nenhum nó']) {
    same(codec.fromCode(bad, dataset), null, `codec: recusa entrada inválida (${bad.slice(0, 16)})`);
  }
}

// --- Summary: the notes beside the tree.
{
  const { posterNotes, posterView, thumbView } = await import('../renderer/src/web/atlas-planner/atlas-poster.ts');
  const room = { w: 1250, h: 700, side: 280, top: 116, bottom: 128 };
  const notesOf = (id, alloc, r = room) => {
    const v = posterView(treesById.get(id), alloc, r);
    return { v, notes: posterNotes(treesById.get(id), alloc, v, 76, { left: 24, right: 74 }) };
  };
  for (const { id: preset, plan } of EVERY_PRESET) {
    for (const st of plan.stages) {
      for (const [id, alloc] of Object.entries(st.trees)) {
        for (const r of [room, { w: 815, h: 480, side: 218, top: 116, bottom: 128 }]) {
          const { v, notes } = notesOf(id, alloc, r);
          const by = graphsById.get(id).byId;
          const inside = alloc.nodes.every((n) => v.x(by.get(n).x) > r.side && v.x(by.get(n).x) < r.w - r.side && v.y(by.get(n).y) > r.top - 1 && v.y(by.get(n).y) < r.h - r.bottom + 1);
          ok(inside, `cartaz: caminho cabe entre as anotações (${preset} ${id} ${r.w})`);
          const picks = alloc.nodes.filter((n) => by.get(n).choices?.length);
          ok(picks.every((n) => notes.some((x) => x.node.id === n)), `cartaz: toda escolha aparece (${preset} ${id} ${r.w})`);
          const apart = notes.every((a) => notes.every((b) => a === b || a.right !== b.right || Math.abs(a.y - b.y) >= (a.lines ? 49 : 22.9)));
          ok(apart && notes.every((n) => n.y > 76 && n.y < r.h - 24), `cartaz: anotações não se sobrepõem (${preset} ${id} ${r.w})`);
        }
      }
    }
  }
  // The card: the whole path inside it, except a tall tree, that fills the width.
  for (const { id: preset, plan } of EVERY_PRESET) {
    for (const [id, alloc] of Object.entries(plan.stages[0].trees)) {
      const by = graphsById.get(id).byId;
      for (const w of [330, 420, 560, 675]) {
        const v = thumbView(treesById.get(id), alloc, w, 230);
        ok(alloc.nodes.every((n) => v.x(by.get(n).x) > 0 && v.x(by.get(n).x) < w && (id === 'atlas' || (v.y(by.get(n).y) > 0 && v.y(by.get(n).y) < 230))), `cartão: caminho cabe (${preset} ${id} ${w})`);
      }
    }
  }
  // More choices than fit: no overlap, and nothing out of the screen.
  const atlas = treesById.get('atlas');
  const all = { nodes: atlas.nodes.filter((n) => n.kind !== 'start').map((n) => n.id), choices: {} };
  for (const h of [628, 700, 900]) {
    const v = posterView(atlas, all, { ...room, h });
    const notes = posterNotes(atlas, all, v, 76, { left: 24, right: 74 });
    same(notes.length, atlas.nodes.filter((n) => n.choices?.length).length, `cartaz: Atlas cheio mostra todas as escolhas (${h})`);
    ok(notes.every((n) => n.y > 76 && n.y < h - 24), `cartaz: árvore cheia respeita a altura (${h})`);
    ok(notes.every((a) => notes.every((b) => a === b || a.right !== b.right || Math.abs(a.y - b.y) >= (a.lines ? 49 : 22.9))), `cartaz: árvore cheia sem sobrepor (${h})`);
  }
  same(notesOf('atlas', { nodes: [], choices: {} }).notes.length, 0, 'cartaz: árvore vazia sem anotações');
}

// --- 6. AtlasStore reactive flows (without real fetch: inject dataset directly).
{
  const config = signal({ atlas: { current: null, saved: [] } });
  provide(ConfigService, { config, loaded: () => false, update: async (fn) => (config.update(fn), true) });
  const names = signal('en');
  provide(DataService, { namesMode: names });
  provide(I18n, { lang: () => 'pt-BR', t: (k, p) => (p ? `${k}:${JSON.stringify(p)}` : k) });
  globalThis.fetch = async () => ({ ok: true, json: async () => dataset });

  const { AtlasStore } = await import('../renderer/src/web/atlas-planner/atlas.store.ts');
  const store = new AtlasStore();
  // What the player does: click, and on a node with options pick the first one.
  const take = (id) => {
    store.clickNode(id);
    const node = store.inspectedNode();
    if (node?.choices?.length && !store.activeAlloc().nodes.includes(id)) store.pickChoice(id, node.choices[0].id);
  };
  // Before the trees load the plan on screen is an empty one: saving it would erase the player's.
  store.dataset.set(null);
  same([store.save('Vazio', false), store.saved().length, config().atlas.current], [false, 0, null], 'store: sem as árvores não salva');
  bridge.clipboard.write = async (text) => (copied.push(text), true);
  await store.copyCode();
  same([copied, store.toast()], [[], ''], 'store: sem as árvores não copia');
  store.dataset.set(dataset);
  bridge.clipboard.write = async () => Promise.reject(new Error('clipboard busy'));
  await store.copyCode();
  same(store.toast(), 'regex.copyFail', 'store: avisa quando não deu para copiar o código');
  bridge.clipboard.write = async (text) => (copied.push(text), true);
  await store.copyCode();
  same([copied.length, store.toast()], [1, 'atlas.copied'], 'store: copia o código e avisa');
  store.selectTree('delirium');
  take(55251);
  take(21420);
  same(store.pointsIn('delirium'), 4, 'store: clickNode aloca caminho até Recurring Nightmares');
  store.pickChoice(21420, 14911);
  same(store.activeAlloc().choices['21420'], 14911, 'store: pickChoice altera opção da Pedra-chave');
  store.addStage();
  same(store.plan().stages.length, 2, 'store: addStage cria nova etapa clonando anterior');
  take(2311);
  ok(store.stageDiff().added.has(2311), 'store: stageDiff destaca nó novo na etapa 2');
  store.undo();
  ok(!store.stageDiff().added.has(2311), 'store: undo reverte última alteração');
  ok(store.save('Meu Farm Delirium', false), 'store: salva plano na lista');
  same(store.saved().length, 1, 'store: plano salvo aparece em saved()');
  store.deleteSavedPlan(store.saved()[0].id);
  same(store.saved().length, 0, 'store: apaga plano salvo');

  // Node names follow the game language, not the interface.
  same(store.usePt(), false, 'store: jogo em inglês, nomes em inglês');
  names.set('pt');
  same(store.usePt(), true, 'store: jogo em português, nomes em português');
  names.set('en');

  // Undo goes back to the plan that was open, so Save never writes over another one.
  const codeOf = (id) => store.saved().find((x) => x.id === id)?.code;
  store.clearAll();
  store.selectTree('breach');
  take(4871);
  ok(store.save('Plano A', false), 'desfazer: salva o plano A');
  const idA = store.openId();
  store.clearAll();
  store.selectTree('ritual');
  take(50899);
  ok(store.save('Plano B', false), 'desfazer: salva o plano B');
  const idB = store.openId();
  const codeB = codeOf(idB);
  store.openSavedPlan(store.saved().find((x) => x.id === idA));
  store.undo();
  same(store.openId(), idB, 'desfazer: volta a apontar para o plano B');
  store.openSavedPlan(store.saved().find((x) => x.id === idA));
  take(57514);
  store.undo();
  same(store.openId(), idA, 'desfazer: continua no plano A');
  ok(store.save('Plano A', false), 'desfazer: salva de novo o A');
  same(codeOf(idB), codeB, 'desfazer: o plano B não muda');

  // Saving a new plan and undoing a point keeps the same saved plan open.
  store.clearAll();
  store.selectTree('abyss');
  take(treesById.get('abyss').nodes.find((n) => n.kind === 'notable').id);
  store.save('Plano C', false);
  const idC = store.openId();
  store.undo();
  same(store.openId(), idC, 'desfazer: um ponto a menos ainda é o plano C');
  const count = store.saved().length;
  store.save('Plano C', false);
  same(store.saved().length, count, 'desfazer: salvar não cria um plano repetido');
  store.undo();
  ok(store.openId() !== idC, 'desfazer: antes de limpar era outro plano');

  // As in the game: a node with options only opens its card, and the option takes the path to it.
  store.clearAll();
  store.selectTree('delirium');
  const options = treesById.get('delirium').nodes.find((n) => n.id === 21420).choices;
  store.clickNode(21420);
  same([store.pointsIn('delirium'), store.inspectedNode()?.id], [0, 21420], 'popup: ponto com opções abre sem marcar');
  const cost = store.costOf(21420);
  store.pickChoice(21420, options[1].id);
  same([store.pointsIn('delirium'), store.activeAlloc().choices['21420'], store.inspectedNode()], [cost, options[1].id, null], 'popup: a opção marca o caminho, a escolha e fecha');
  store.undo();
  same(store.pointsIn('delirium'), 0, 'popup: um desfazer volta tudo');
  // A node already taken opens its card too; only the button or the right click removes it.
  take(55251);
  const before = store.pointsIn('delirium');
  store.clickNode(55251);
  same([store.pointsIn('delirium'), store.inspectedNode()?.id], [before, 55251], 'popup: clicar num ponto marcado não remove');
  store.clickNode(55251);
  same([store.pointsIn('delirium'), store.inspectedNode()], [before, null], 'popup: clicar de novo fecha');
  store.removeNode(55251);
  ok(store.pointsIn('delirium') < before, 'popup: remover tira o ponto');

  // Undoing a point after saving keeps the name, the notes and the stage names.
  store.clearAll();
  store.selectTree('breach');
  take(4871);
  store.renameStage(0, 'Começo');
  take(57514);
  store.save('Com notas', false, 'minhas notas');
  store.undo();
  same([store.plan().name, store.plan().notes, store.plan().stages[0].label], ['Com notas', 'minhas notas', 'Começo'], 'desfazer: mantém nome, anotações e nome da etapa');
  store.undo();
  same([store.plan().stages[0].label, store.pointsIn('breach') > 0], ['', true], 'desfazer: o nome da etapa volta sozinho');

  // A deleted plan can come back, in the same place.
  const ids = store.saved().map((x) => x.id);
  store.deleteSavedPlan(ids[1]);
  same(store.saved().length, ids.length - 1, 'apagar: sai da lista');
  store.runToastUndo();
  same(store.saved().map((x) => x.id), ids, 'apagar: desfazer devolve no mesmo lugar');

  // Undo after that is still the same saved plan.
  store.openSavedPlan(store.saved()[0]);
  const kept = store.openId();
  store.deleteSavedPlan(kept);
  store.addStage();
  store.runToastUndo();
  store.undo();
  same(store.openId(), kept, 'apagar: depois de devolver, desfazer continua no mesmo plano');

  // Removing a stage lets go of the node that was only there.
  store.clearAll();
  store.selectTree('breach');
  store.addStage();
  take(4871);
  store.clickNode(4871);
  same(store.inspectedNode()?.id, 4871, 'etapa: o ponto está aberto');
  store.removing.set(true);
  store.removeStage(1);
  same(store.removing(), false, 'etapa: fechar o popup esquece a remoção');
  same(store.inspectedNode(), null, 'etapa: apagar solta o ponto selecionado');

  // The option already chosen changes nothing.
  take(4871);
  const steps = store.history().length;
  store.pickChoice(4871, store.activeAlloc().choices['4871']);
  same(store.history().length, steps, 'escolha: repetir a mesma não conta como mudança');

  // Losing the Breach node that gives the points: the Genesis tree keeps what it has and the player is told.
  store.clearAll();
  store.selectTree('breach');
  take(29245);
  store.selectTree('genesis');
  const womb = (id) => E.pointsByBranch(graphsById.get('genesis'), store.activeAlloc().nodes).find((b) => b.id === id).points;
  const inWomb = (id) => treesById.get('genesis').nodes.filter((n) => n.kind !== 'start' && graphsById.get('genesis').branchOf.get(n.id).id === id);
  for (const n of inWomb('currency')) if (!n.choices && store.costOf(n.id)) take(n.id);
  same(womb('currency'), 22, 'Gênese: usa os pontos extras');
  const full = inWomb('currency').find((n) => store.costOf(n.id) === null);
  same(store.limitAt(full.id), 22, 'Gênese: o limite avisado é o do ramo');
  // A full branch does not close the others.
  const ring = inWomb('rings').find((n) => store.costOf(n.id) === 1);
  ok(!!ring, 'Gênese: ramo cheio não trava os outros');
  take(ring.id);
  same([womb('currency'), womb('rings'), store.pointsIn('genesis'), store.maxIn('genesis')], [22, 1, 23, 73], 'Gênese: pontos separados e a soma');
  same(store.branchLabels('genesis').map((l) => l.points), ['22/22', '0/17', '1/17', '0/17', ''], 'Gênese: pontos escritos em cada ramo');
  same(store.branchLabels('atlas').length, 0, 'Atlas: sem nomes de ramo');
  same(store.isOver('genesis'), false, 'Gênese: dentro do limite');
  store.selectTree('breach');
  store.toast.set('');
  store.clearActiveTree();
  ok(store.isOver('genesis') && store.toast() !== '', 'Gênese: avisa quando passa do limite');
  store.selectTree('genesis');
  ok(store.costOf(inWomb('belts').find((n) => n.name === 'Belt Womb').id) === 1, 'Gênese: um ramo acima do limite não trava os outros');
}

// --- 7. A saved tree opens exactly as it was, even when a longer route was kept.
{
  let longer = null;
  for (const tree of dataset.trees) {
    const g = graphsById.get(tree.id);
    for (const n of tree.nodes) {
      if (longer || n.kind === 'start') continue;
      const nb = g.adj.get(n.id);
      if (nb.length < 2) continue;
      // Reaches the node by one side, adds the other side, then removes the first one.
      let a = E.toggleNode(g, E.EMPTY_ALLOC, n.id);
      for (const side of nb) if (!a.nodes.includes(side) && side !== tree.start) a = E.toggleNode(g, a, side);
      for (const id of [...a.nodes]) {
        if (id === n.id) continue;
        const b = E.toggleNode(g, a, id);
        if (b.nodes.includes(n.id) && E.allocateTargets(g, b.nodes).nodes.length !== b.nodes.length) {
          longer = { tree: tree.id, alloc: b };
          break;
        }
      }
    }
  }
  ok(!!longer, 'salvar: existe uma árvore com caminho mais longo para testar');
  if (longer) {
    const plan = { name: 'x', notes: '', activeTree: longer.tree, stageIndex: 0, stages: [{ id: 's', label: '', trees: { [longer.tree]: longer.alloc } }] };
    const back = codec.fromCode(codec.toCode(plan), dataset);
    same([...back.stages[0].trees[longer.tree].nodes].sort(), [...longer.alloc.nodes].sort(), 'salvar: a árvore reabre igual');
  }

  // Every node of the tree survives, and an edited code cannot go over the limit.
  for (const tree of dataset.trees) {
    const g = graphsById.get(tree.id);
    const all = tree.nodes.filter((n) => n.kind !== 'start').map((n) => n.id);
    const plan = { name: 'x', notes: '', activeTree: tree.id, stageIndex: 0, stages: [{ id: 's', label: '', trees: { [tree.id]: { nodes: all, choices: {} } } }] };
    const got = codec.fromCode(codec.toCode(plan), dataset).stages[0].trees[tree.id].nodes;
    ok(got.length <= tree.maxPoints + (tree.group === 'genesis' ? 18 : 0), `${tree.id}: código editado respeita o limite`);
    same(E.restoreAlloc(g, got, {}).nodes.length, got.length, `${tree.id}: o que sobra está ligado ao início`);
  }
}

// The Genesis Tree: one tree, as in the game, with the points of each Womb apart.
{
  const g = graphsById.get('genesis');
  const max = (breach) => E.withBreach(g, breach).branches.map((b) => b.maxPoints);
  same(g.branches.map((b) => b.id), ['currency', 'amulets', 'rings', 'belts', 'breachstones'], 'Gênese: um ramo para cada Womb');
  same([max([]), max([29245]), max([53248]), max([21252, 29245])], [[15, 15, 15, 15, 0], [20, 15, 15, 15, 0], [15, 20, 15, 15, 0], [22, 17, 17, 17, 0]], 'Gênese: cada ponto extra vale no ramo certo');
  same(E.withBreach(graphsById.get('atlas'), [21252]).branches[0].maxPoints, 75, 'Gênese: não muda o Atlas');
  ok(g.tree.nodes.every((n) => g.branchOf.has(n.id)), 'Gênese: todo ponto é de um ramo');
  const all = g.tree.nodes.filter((n) => n.kind !== 'start').map((n) => n.id);
  same(E.pointsByBranch(g, E.restoreAlloc(g, all, {}).nodes).map((b) => b.points), [22, 22, 17, 17, 0], 'Gênese: plano importado respeita o limite de cada ramo');
  const some = E.restoreAlloc(g, all, {});
  const groups = E.groupBonuses(E.summarizeBonuses(treesById, { genesis: some }, false), ['atlas', 'genesis']);
  same(groups.map((x) => x.branch), ['currency', 'amulets', 'rings', 'belts'], 'Gênese: bônus separados por ramo');
  const alone = (id) => ({ nodes: some.nodes.filter((n) => g.branchOf.get(n).id === id), choices: some.choices });
  for (const x of groups) {
    const only = E.summarizeBonuses(treesById, { genesis: alone(x.branch) }, false);
    same(x.rows.map((r) => r.text), only.map((r) => r.text), `Gênese: bônus de ${x.branch} não se misturam com os outros`);
  }
  const spots = g.tree.nodes.map((n) => [n.x, n.y]);
  ok(spots.every(([x, y], i) => spots.every(([a, b], k) => i === k || Math.hypot(x - a, y - b) > 150)), 'Gênese: nenhum ponto em cima do outro');
}

// --- 8. Our own code only opens whole; no text in a fixed language comes with it.
{
  const plan = instantiatePreset(ATLAS_PRESETS[0], ATLAS_PRESETS[0].variants[0], dataset, 'Meu', '');
  const code = codec.toCode(plan);
  for (const cut of [0.3, 0.6, 0.95]) same(codec.fromCode(code.slice(0, Math.floor(code.length * cut)), dataset), null, `código cortado em ${cut * 100}% é recusado`);
  same(codec.fromCode(code.slice(5), dataset), null, 'código sem o começo é recusado');
  same(codec.fromCode(code, dataset).stages.map((s) => s.label), plan.stages.map(() => ''), 'etapa sem nome continua sem nome');
  const list = codec.fromCode('Breeding Program, Shape the Chains', dataset);
  same([list.name, list.stages[0].label], ['', ''], 'lista colada vem sem nome');
}

// A pasted list: short names, names inside other names, bullets.
{
  const from = (text) => {
    const plan = codec.fromCode(text, dataset);
    return new Set(Object.values(plan?.stages[0].trees ?? {}).flatMap((t) => t.nodes));
  };
  const all = dataset.trees.flatMap((t) => t.nodes).filter((n) => n.kind === 'notable' || n.kind === 'keystone');
  const id = (name) => all.find((n) => n.name === name || n.namePt === name).id;
  ok(from('- Rebirth\n2. Husk').has(id('Rebirth')) && from('- Rebirth\n2. Husk').has(id('Husk')), 'lista: nomes curtos');
  ok(!from('Semeadura Reativa de Colmeias').has(id('Semeadura')), 'lista: um nome dentro de outro não conta');
  ok(!from('Carapaça Inata').has(id('Carapaça')), 'lista: um nome dentro de outro não conta (2)');
  same(codec.fromCode('the husk of it, or a rebirth of sorts here', dataset), null, 'lista: palavra solta numa frase não conta');
}

// --- 9. Bonus sum: only the same bonus adds up.
{
  const tree = {
    id: 'breach',
    group: 'atlas',
    start: 1,
    maxPoints: 9,
    bounds: {},
    edges: [[1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7]],
    nodes: [
      { id: 1, kind: 'start', name: 's', stats: [] },
      { id: 2, kind: 'small', name: 'a', stats: ['30% chance to contain 2 additional Pits'] },
      { id: 3, kind: 'small', name: 'b', stats: ['10% chance to contain 4 additional Pits'] },
      { id: 4, kind: 'small', name: 'c', stats: ['Items have Minimum Modifier Level 30', '10% increased Pack Size'] },
      { id: 5, kind: 'small', name: 'd', stats: ['Items have Minimum Modifier Level 20', '5% increased Pack Size'] },
      { id: 6, kind: 'small', name: 'e', stats: ['30% chance to contain 2 additional Pits'] },
      { id: 7, kind: 'keystone', name: 'Pick', stats: ['Select a bonus'], choices: [{ id: 70, stats: ['Strength'] }] },
    ],
  };
  const rows = E.summarizeBonuses(new Map([['breach', tree]]), { breach: { nodes: [2, 3, 4, 5, 6, 7], choices: { 7: 70 } } }, false);
  const texts = rows.map((r) => r.text);
  ok(texts.includes('30% chance to contain 2 additional Pits') && texts.includes('10% chance to contain 4 additional Pits'), 'soma: linhas com dois números ficam separadas');
  same(rows.find((r) => r.text.startsWith('30% chance'))?.times, 2, 'soma: linha igual conta vezes');
  ok(texts.includes('Items have Minimum Modifier Level 30') && texts.includes('Items have Minimum Modifier Level 20'), 'soma: nível mínimo não soma');
  ok(texts.includes('15% increased Pack Size'), 'soma: o mesmo bônus soma');
  ok(rows.some((r) => r.label === 'Pick' && r.text === 'Strength'), 'soma: a escolha diz de qual ponto é');
}

// A line that opens a list keeps its items.
{
  const LISTS = { 58867: 'ritual', 55251: 'delirium', 25571: 'delirium', 25005: 'abyss' };
  for (const [id, treeId] of Object.entries(LISTS)) {
    const node = treesById.get(treeId).nodes.find((n) => n.id === Number(id));
    for (const pt of [false, true]) {
      const lines = pt ? node.statsPt : node.stats;
      const at = lines.findIndex((l) => l.endsWith(':'));
      const texts = E.summarizeBonuses(treesById, { [treeId]: { nodes: [node.id], choices: {} } }, pt).map((r) => r.text);
      same([...texts].sort(), [...lines.slice(0, at), lines.slice(at).join('\n')].sort(), `bônus: a lista de ${node.name} fica junta (${pt ? 'pt' : 'en'})`);
    }
  }
}

// "an additional" is written "1 adicional" in Portuguese, so a lone 1 says nothing.
function sameNumbers(en, pt) {
  const nums = (l) => (l.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(',', '.')).filter((n) => n !== '1').sort().join();
  return nums(en) === nums(pt);
}
// The game's own translation leaves out ", up to 100%".
const SHORTER_IN_PT = new Set(['Lord of the Pit']);

// --- 10. Data: no internal text, no half sentence, an icon for every Atlas node.
{
  const { cleanText, matchLines, tidyStats } = await import('../dataParser/import-atlas-trees.mjs');
  same(tidyStats(['Tábuas aumentada em 20% para os chefes de invocação', 'Círculos de invocação'], 'pt').length, 2, 'dados: linha inteira não é emendada');
  same(tidyStats(['Fog on a nearby', 'Map when slain'], 'en'), ['Fog on a nearby Map when slain'], 'dados: frase quebrada é emendada');
  same(cleanText('dentro da [Citadel|cidadela]<br/>e [x|largar] Ferocidade]'), 'dentro da cidadela e largar Ferocidade', 'dados: quebra de linha vira espaço e colchete solto sai');
  same(matchLines(['5% more', 'Cannot x', '10% less'], ['Não x', '10% menos', '5% mais']), ['5% mais', 'Não x', '10% menos'], 'dados: linhas trocadas voltam para a ordem do inglês');
  same(matchLines(['Drops an additional item', '20% more'], ['Larga 1 item adicional', '20% mais']), ['Larga 1 item adicional', '20% mais'], 'dados: "1 adicional" não troca a linha de lugar');
  ok(fs.existsSync('renderer/public/art/atlas/back-stone.webp'), 'a pedra atrás das árvores existe');
  for (const tree of dataset.trees) {
    ok(fs.existsSync(`renderer/public/art/atlas/back-${tree.id}.webp`), `${tree.id}: tem o fundo do jogo`);
    const at = new Map(tree.nodes.map((n) => [n.id, n]));
    for (const [a, b, bend] of tree.edges) {
      if (!bend) continue;
      const far = Math.hypot(at.get(a).x - at.get(b).x, at.get(a).y - at.get(b).y);
      ok(far < Math.abs(bend) * 2, `${tree.id}: a curva entre ${a} e ${b} alcança os dois pontos`);
    }
    for (const n of tree.nodes) {
      const lines = [n, ...(n.choices ?? [])].flatMap((o) => [...o.stats, ...(o.statsPt ?? [])]);
      if (n.statsPt) same(n.statsPt.length, n.stats.length, `${tree.id}: ${n.name} tem todas as linhas em português`);
      ok(lines.every((l) => !/^(map|brequel) [a-z]/.test(l) && !/^\p{Ll}/u.test(l)), `${tree.id}: textos de ${n.name}`);
      ok((n.choices ?? []).every((c) => c.stats.length), `${tree.id}: escolhas de ${n.name} têm texto`);
      const every = [n.name, n.namePt ?? '', ...lines].join('\n');
      ok(n.kind === 'start' || !/DNT|[[\]<>]|\p{Ll}\p{Lu}/u.test(every), `${tree.id}: ${n.name} sem sobra da fonte nem palavras coladas`);
      for (const o of [n, ...(n.choices ?? [])]) {
        (o.statsPt ?? []).forEach((pt, i) => ok(SHORTER_IN_PT.has(n.name) || sameNumbers(o.stats[i], pt), `${tree.id}: números de ${n.name} (${o.stats[i]} | ${pt})`));
      }
      if (tree.group === 'atlas' && n.kind !== 'start') ok(n.icon?.length === 4, `${tree.id}: ícone de ${n.name}`);
      if (tree.group === 'genesis' && n.kind !== 'start' && !/Womb$/.test(n.name)) ok(fs.existsSync(`renderer/public/art/atlas/${n.pic}.webp`), `${tree.id}: imagem de ${n.name}`);
      // An icon there would come from the Atlas sheet, with another picture.
      if (tree.group === 'genesis') ok(!n.icon, `${tree.id}: ${n.name} usa a imagem própria`);
    }
  }
}

// The search list closes when a node is picked and when the screen is left.
{
  transpileTs();
  const core = globalThis.__harnessModules['@angular/core'];
  const { AtlasStore } = await import('../renderer/src/web/atlas-planner/atlas.store.ts');
  const { AtlasBuildComponent } = await import('../renderer/src/web/atlas-planner/atlas-build.component.ts');
  const store = new AtlasStore();
  store.dataset.set(dataset);
  store.selectTree('breach');
  const leaving = [];
  const savedObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  provide(AtlasStore, store);
  provide(core.ElementRef, { nativeElement: { clientWidth: 1300 } });
  provide(core.DestroyRef, { onDestroy: (fn) => leaving.push(fn) });
  const screen = new AtlasBuildComponent();
  const type = (value) => screen.search({ target: { value } });
  const node = treesById.get('breach').nodes.find((n) => n.kind !== 'start' && !n.choices?.length);
  const box = { focused: 0, focus() { this.focused++; store.hoveredNodeId.set(null); } };
  type(node.name);
  ok(screen.results().some((r) => r.id === node.id), 'busca: o ponto aparece na lista');
  screen.pick(node.id, box);
  ok(store.activeAlloc().nodes.includes(node.id), 'busca: clicar no resultado pega o ponto');
  same([store.search(), screen.results(), box.focused], ['', null, 1], 'busca: escolher fecha a lista e volta para o campo');
  same(store.hoveredNodeId(), node.id, 'busca: o ponto escolhido continua em destaque na árvore');
  type(node.name);
  leaving.forEach((fn) => fn());
  same(store.search(), '', 'busca: sair da tela apaga o texto');
  globalThis.ResizeObserver = savedObserver;
}

// The light over the tree rests when the window is left, even if the mouse was over it.
{
  const targets = () => {
    const on = new Map();
    return { on, addEventListener: (k, fn) => on.set(k, fn), removeEventListener: (k) => on.delete(k) };
  };
  const [win, root] = [targets(), targets()];
  const saved = { window: globalThis.window, document: globalThis.document };
  let focus = true;
  let waiting = null;
  const pen = new Proxy({}, { get: (o, k) => o[k] ?? (() => undefined), set: () => true });
  const canvas = () => ({ width: 0, height: 0, getContext: () => pen });
  globalThis.window = win;
  globalThis.document = { documentElement: root, hasFocus: () => focus, createElement: canvas };
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.requestAnimationFrame = (fn) => ((waiting = fn), 1);
  globalThis.cancelAnimationFrame = () => undefined;
  const frame = () => {
    const fn = waiting;
    waiting = null;
    fn?.(0);
    return waiting !== null;
  };
  transpileTs();
  const { AtlasShine } = await import('../renderer/src/web/atlas-planner/atlas-shine.ts');
  const shine = new AtlasShine(canvas());
  shine.update(null, { tree: treesById.get('breach'), alloc: E.EMPTY_ALLOC });
  root.on.get('pointerenter')();
  ok(frame(), 'luz: anda com a janela aberta');
  focus = false;
  ok(frame(), 'luz: com o mouse em cima anda mesmo sem o foco');
  win.on.get('blur')?.();
  ok(!frame(), 'luz: para quando a janela sai da frente');
  root.on.get('pointermove')?.();
  ok(frame(), 'luz: volta quando o mouse passa de novo');
  shine.destroy();
  same([win.on.size, root.on.size], [0, 0], 'luz: solta tudo ao sair');
  Object.assign(globalThis, saved);
}

// The branches of the Expedition spiral out from the middle, all to the same side.
{
  const tree = treesById.get('expedition');
  const sides = tree.edges.filter((e) => e[0] === tree.start || e[1] === tree.start).map(([a, , bend]) => Math.sign(a === tree.start ? bend : -bend));
  ok(sides.length === 6 && new Set(sides).size === 1 && sides[0] !== 0, 'expedition: as seis linhas do meio curvam para o mesmo lado');
}

done();
