'use strict';
// PoB2 build XML → followed build. Stages are the build's skill sets, trees and item sets matched by title.
const pobData = require('../pob/pob-build-data.cjs');
const model = require('./follow-model.cjs');
const { gemLabel } = require('./import-common.cjs');
const { MAX_STAGES } = require('./follow-payloads.cjs');

// The PoB XML a build came from (not saved in the build file): with it the build is also the Upgrader's.
const pobXmls = new WeakMap();
function withPobXml(build, xml) {
  if (build && xml) pobXmls.set(build, xml);
  return build;
}
const pobXmlOf = (build) => (build && pobXmls.get(build)) || '';

function key(title) {
  return model.fold(model.cleanTitle(title)).replace(/[^a-z0-9]+/g, ' ').trim();
}

// A skill granted by an item is only worth showing for the supports the player sockets in it.
function groupsOf(skillSet) {
  return (skillSet?.groups || [])
    .filter((g) => !g.source || g.gems.some((x) => x.support && x.name))
    .map((g) => ({
      label: g.label,
      enabled: g.enabled,
      gems: g.gems.filter((x) => x.name).map((x) => ({ name: gemLabel(x), support: x.support, level: x.level, gameId: x.gemId || '' })),
    }))
    .filter((g) => g.gems.length);
}

// Without the gems the author unticked in PoB2; with the skill itself unticked, the whole group is off.
function followedGroupsOf(skillSet) {
  const isSkill = (x) => !x.support;
  const groups = (skillSet?.groups || []).map((g) => {
    const on = g.gems.filter((x) => x.enabled);
    return g.gems.some(isSkill) && !on.some(isSkill) ? { ...g, enabled: false } : { ...g, gems: on };
  });
  return groupsOf({ groups });
}

function treeOf(spec) {
  if (!spec) return null;
  return { version: spec.treeVersion, classId: spec.classId, ascendClassId: spec.ascendClassId, nodes: spec.nodes, ...model.treeSets(spec) };
}

function itemsOf(set, byId) {
  if (!set) return [];
  const out = [];
  for (const [slotName, itemId] of Object.entries(set.slots)) {
    const slot = model.slotOf(slotName);
    const item = byId.get(itemId);
    if (slot && item) out.push({ slot, ...item });
  }
  return out;
}

// Each row's start level: the source's own (Maxroll minLevel) or the one written in the titles of its list.
function rowLevels(rows) {
  const own = (row) => Number.isInteger(row?.level) && row.level > 0;
  const read = rows.map((row) => ({ title: row?.title, level: own(row) ? row.level : model.levelHints(row?.title).level, levelFrom: own(row) ? 'source' : 'title' }));
  return model.startAfterUntil(read).map((r) => r.level);
}

// PoB2 joins the sets that share an id in braces into one loadout ("Leveling {1,2}" and "Act 1 {1}").
function linksOf(row) {
  const ids = /\{([a-z\d,]+)\}/i.exec(String(row.title || '').slice(0, 300));
  return ids ? ids[1].split(',').filter(Boolean) : [];
}

// One list drives the stages (the longest); the others join by PoB2 link, then by title, then by position when the counts match,
// then by start level or act; otherwise a stage keeps the previous stage's row. A list with a single entry is shared by every stage.
// Cut before pairing: every row is compared with every row of the other lists.
function pairStages(allSkills, allSpecs, allItems) {
  const [skillSets, specs, itemSets] = [allSkills, allSpecs, allItems].map((rows) => rows.slice(0, MAX_STAGES));
  const lists = [
    { kind: 'skills', rows: skillSets },
    { kind: 'tree', rows: specs },
    { kind: 'items', rows: itemSets },
  ];
  const lead = lists.reduce((a, b) => (b.rows.length > a.rows.length ? b : a));
  const [keyOf, actOf] = [model.once((row) => key(row.title)), model.once((row) => model.levelHints(row.title).act)];
  const levels = new Map(lists.flatMap(({ rows }) => rowLevels(rows).map((level, i) => [rows[i], level])));
  const levelOf = (row) => levels.get(row);
  const sameTitle = (a, b) => Boolean(keyOf(a)) && keyOf(a) === keyOf(b);
  const byLink = model.once((rows) => new Map(rows.flatMap((r) => linksOf(r).map((id) => [id, r]))));
  const used = new Set();
  const pick = (rows, row, index, prev) => {
    if (!rows.length) return null;
    if (rows.length === 1) return rows[0];
    const linked = linksOf(row).map((id) => byLink(rows).get(id)).filter(Boolean);
    if (linked.length) return linked.find((r) => !used.has(r)) ?? linked[0];
    const byTitle = rows.find((r) => sameTitle(r, row));
    if (byTitle) return byTitle;
    if (rows.length === lead.rows.length) return rows[index];
    for (const startOf of [levelOf, actOf]) {
      const start = startOf(row);
      const below = start == null ? [] : rows.filter((r) => startOf(r) != null && startOf(r) <= start);
      const best = below.length ? below.reduce((a, b) => (startOf(b) >= startOf(a) ? b : a)) : null;
      // An act's row the build already left ("Act 1", then "Swap to Comet") does not come back; the acts of another variant do.
      if (best) return startOf === actOf && prev && actOf(prev) == null && used.has(best) ? prev : best;
    }
    if (prev) return prev;
    // First stage with no match: the first row no other stage claims by title (not the endgame one).
    return rows.find((r) => !lead.rows.some((l) => sameTitle(r, l))) ?? rows[0];
  };
  const out = [];
  lead.rows.forEach((row, index) => {
    const prev = out[index - 1];
    const stage = {
      title: row.title,
      lead: row,
      skills: lead.kind === 'skills' ? row : pick(skillSets, row, index, prev?.skills),
      spec: lead.kind === 'tree' ? row : pick(specs, row, index, prev?.spec),
      itemSet: lead.kind === 'items' ? row : pick(itemSets, row, index, prev?.itemSet),
    };
    for (const r of [stage.skills, stage.spec, stage.itemSet]) used.add(r);
    out.push(stage);
  });
  return out;
}

// Each profile of a planner has its own stages: the profiles past the last stage kept are not read.
function stagesOfProfiles(profiles, read) {
  const out = [];
  for (let i = 0; i < profiles.length && out.length < MAX_STAGES; i++) out.push(...read(profiles[i], i));
  return out.slice(0, MAX_STAGES);
}

function buildFromPobXml(xml, opts = {}) {
  if (!pobData.isPobXml(xml)) throw new Error('Not a Path of Building build');
  const data = pobData.parseBuildData(xml);
  const items = pobData.parseItems(xml);
  const pairs = pairStages(data.skillSets, data.treeSpecs, items.sets);
  const [groups, tree, gear] = [model.once(followedGroupsOf), model.once(treeOf), model.once((set) => itemsOf(set, items.byId))];
  const stages = pairs.map((p, i) =>
    model.makeStage({
      id: String(i + 1),
      title: p.title,
      active: p.lead.active,
      groups: groups(p.skills),
      tree: tree(p.spec),
      items: gear(p.itemSet),
    }),
  );
  const build = model.makeBuild({
    id: opts.id,
    name: opts.name || data.meta.ascendClassName || data.meta.className,
    className: data.meta.className,
    ascendancy: data.meta.ascendClassName,
    sourceKind: opts.sourceKind || 'pob',
    sourceUrl: opts.sourceUrl,
    importedAt: opts.importedAt,
    notes: pobData.parseNotes(xml),
    stages,
  });
  return withPobXml(build, xml);
}


// A pasted character: its active set, or the item set and tree picked in the app. jewels = the ones in the tree and in items.
function activeStageFromPobXml(xml, itemSetId = '', treeSetId = '') {
  if (!pobData.isPobXml(xml)) throw new Error('Not a Path of Building build');
  const data = pobData.parseBuildData(xml);
  const items = pobData.parseItems(xml);
  const pick = (rows, id) => rows.find((r) => String(r.id) === id) ?? rows.find((r) => r.active) ?? rows[0] ?? null;
  const set = pick(items.sets, itemSetId);
  const spec = pick(data.treeSpecs, treeSetId);
  const byId = new Map([...items.byId].map(([id, item]) => [id, { ...item, raw: items.rawById.get(id) }]));
  const stage = model.makeStage({
    id: 'character',
    title: '',
    groups: groupsOf(pick(data.skillSets, '')),
    tree: treeOf(spec),
    items: itemsOf(set, byId),
  });
  return { ...stage, jewels: jewelsOf(set, spec, byId), otherWeapons: otherWeaponsOf(set, byId) };
}

// Weapon sets 2 and 3, with PoB2's slot names: the engine tells which one the main skill uses.
function otherWeaponsOf(set, byId) {
  return Object.entries(set?.otherWeapons ?? {})
    .filter(([, itemId]) => byId.has(itemId))
    .map(([slotName, itemId]) => ({ slotName, item: byId.get(itemId) }));
}

function jewelsOf(set, spec, byId) {
  const inItems = Object.entries(set?.slots ?? {})
    .filter(([slotName]) => /Jewel Socket/i.test(slotName))
    .map(([slotName, itemId]) => ({ slotName, nodeId: null, itemId }));
  const inTree = (spec?.jewels ?? []).map((j) => ({ slotName: `Jewel ${j.nodeId}`, nodeId: j.nodeId, itemId: j.itemId }));
  return [...inItems, ...inTree]
    .filter((j) => byId.has(j.itemId))
    .map(({ slotName, nodeId, itemId }) => ({ slotName, nodeId, item: { slot: 'jewel', ...byId.get(itemId) } }));
}

Object.assign(exports, { buildFromPobXml, activeStageFromPobXml, pairStages, stagesOfProfiles, withPobXml, pobXmlOf });
