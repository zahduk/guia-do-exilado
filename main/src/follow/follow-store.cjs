'use strict';
// Followed builds saved as userData/follow/<id>.json (the library of every character). Files are checked on load: an edited or old file never breaks the tab.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { FOLLOW_FORMAT, treeSets } = require('./follow-model.cjs');
const { MAX_STAGES } = require('./follow-payloads.cjs');
const { cleanName, cleanBuildName } = require('./follow-library.cjs');

// The library only loses builds the player deletes: a new one past this is refused.
const MAX_BUILDS = 150;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_LEVEL = 100;
// Caps so a huge build cannot grow past what loadBuild accepts.
const MAX = { stages: MAX_STAGES, groups: 40, gems: 12, nodes: 3000, items: 40, mods: 40, text: 300, notes: 8000 };
const RE_ID = /^[a-z0-9-]{1,64}$/;
const SOURCE_KINDS = new Set(['pob', 'pobbin', 'paste', 'ninja', 'maxroll', 'mobalytics', 'poevault']);
const LEVEL_FROM = new Set(['source', 'title']);
const RE_SLOT =
  /^(?:weapon|offhand|helmet|body|gloves|boots|amulet|ring[123]|belt|flask\d|charm\d)$/;

let dir = '';
// id → { at, build }: see loadAll.
let known = new Map();

function initFollowStore(folder) {
  dir = folder;
  known = new Map();
  fs.mkdirSync(dir, { recursive: true });
}

function newId() {
  return `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

const validId = (id) => typeof id === 'string' && RE_ID.test(id);
const fileOf = (id) => path.join(dir, id + '.json');
const str = (v, max = MAX.text) => (typeof v === 'string' ? v.slice(0, max) : '');
const level = (v) => (Number.isInteger(v) && v >= 1 && v <= MAX_LEVEL ? v : null);
const int = (v) => (Number.isInteger(v) ? v : null);
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function cleanGem(g) {
  if (!isObj(g) || !str(g.name)) return null;
  return { name: str(g.name), support: g.support === true, level: int(g.level), gameId: str(g.gameId) };
}

function cleanGroup(g) {
  if (!isObj(g)) return null;
  const gems = list(g.gems, MAX.gems).map(cleanGem).filter(Boolean);
  return gems.length ? { label: str(g.label), enabled: g.enabled !== false, gems } : null;
}

function cleanTree(t) {
  if (!isObj(t)) return null;
  const nodes = list(t.nodes, MAX.nodes).filter((n) => Number.isInteger(n) && n >= 0);
  if (!nodes.length) return null;
  const out = { version: str(t.version), nodes };
  if (Number.isInteger(t.classId)) out.classId = t.classId;
  if (Number.isInteger(t.ascendClassId)) out.ascendClassId = t.ascendClassId;
  const taken = new Set(nodes);
  for (const [k, ids] of Object.entries(treeSets(t))) {
    const kept = ids.filter((n) => taken.has(n));
    if (kept.length) out[k] = kept;
  }
  return out;
}

function cleanItem(i) {
  if (!isObj(i) || !RE_SLOT.test(str(i.slot))) return null;
  const mods = list(i.mods, MAX.mods).filter((m) => typeof m === 'string').map((m) => str(m));
  if (!str(i.name) && !mods.length) return null;
  return {
    slot: i.slot,
    name: str(i.name),
    base: str(i.base),
    rarity: str(i.rarity),
    mods,
    implicitCount: Math.max(0, int(i.implicitCount) ?? 0),
  };
}

function cleanStage(s) {
  if (!isObj(s)) return null;
  return {
    id: str(s.id),
    title: str(s.title),
    level: level(s.level),
    levelFrom: LEVEL_FROM.has(s.levelFrom) ? s.levelFrom : null,
    act: int(s.act),
    userLevel: level(s.userLevel),
    skipped: s.skipped === true,
    groups: list(s.groups, MAX.groups).map(cleanGroup).filter(Boolean),
    tree: cleanTree(s.tree),
    items: list(s.items, MAX.items).map(cleanItem).filter(Boolean),
    notes: str(s.notes, MAX.notes),
  };
}

function cleanPob(p) {
  if (!isObj(p) || !str(p.profileId, 80) || !str(p.xmlPath, 1000) || !/\.xml$/i.test(p.xmlPath)) return null;
  const out = { profileId: p.profileId, xmlPath: p.xmlPath, mtimeMs: Number.isFinite(p.mtimeMs) ? p.mtimeMs : 0 };
  // The player changed the PoB file in PoB2: the check-on-start must not replace it.
  return p.edited === true ? { ...out, edited: true } : out;
}

// null when the data is not a followed build of this format.
function cleanBuild(raw) {
  if (!isObj(raw) || raw.format !== FOLLOW_FORMAT || !validId(raw.id)) return null;
  const stages = list(raw.stages, MAX.stages).map(cleanStage).filter(Boolean);
  if (!stages.length) return null;
  const source = isObj(raw.source) ? raw.source : {};
  return {
    format: FOLLOW_FORMAT,
    id: raw.id,
    name: str(raw.name),
    // Name typed by the player: an update from the site keeps it.
    ...(raw.renamed === true ? { renamed: true } : {}),
    ...(cleanName(raw.character) ? { character: cleanName(raw.character) } : {}),
    className: str(raw.className),
    ascendancy: str(raw.ascendancy),
    source: { kind: SOURCE_KINDS.has(source.kind) ? source.kind : 'pob', url: str(source.url, 2000) },
    importedAt: Number.isFinite(raw.importedAt) ? raw.importedAt : 0,
    notes: str(raw.notes, MAX.notes),
    stages,
    pob: cleanPob(raw.pob),
  };
}

// Antivirus or another program holding the file for a moment: not a reason to forget the build.
const BUSY_CODES = new Set(['EBUSY', 'EPERM', 'EACCES', 'EMFILE']);

// null = missing or damaged; undefined = could not be read right now (only when asked with { busy: true }).
function loadBuild(id, { busy = false } = {}) {
  if (!dir || !validId(id)) return null;
  try {
    const file = fileOf(id);
    if (fs.statSync(file).size > MAX_FILE_BYTES) return null;
    return cleanBuild(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (err) {
    return busy && BUSY_CODES.has(err?.code) ? undefined : null;
  }
}

function listBuilds() {
  if (!dir) return [];
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  return names
    .map((f) => f.slice(0, -5))
    .filter(validId)
    .map((id) => {
      try {
        return { id, at: fs.statSync(fileOf(id)).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.at - a.at);
}

// Every saved build, newest file first. Files not changed since the last call are not read again.
function loadAll() {
  const next = new Map();
  for (const { id, at } of listBuilds()) {
    const was = known.get(id);
    const build = was && was.at === at ? was.build : loadBuild(id);
    if (build) next.set(id, { at, build });
  }
  known = next;
  return [...next.values()].map((x) => x.build);
}

// Room for this build: always for one already saved.
function hasRoom(id) {
  const all = listBuilds();
  return all.length < MAX_BUILDS || all.some((b) => b.id === id);
}

// false when the build could not be saved.
function saveBuild(build) {
  const clean = cleanBuild(build);
  if (!dir || !clean) return false;
  const file = fileOf(clean.id);
  const tmp = file + '.tmp';
  const text = JSON.stringify(clean);
  if (Buffer.byteLength(text) > MAX_FILE_BYTES) return false;
  try {
    fs.writeFileSync(tmp, text, 'utf8');
    fs.renameSync(tmp, file);
    // Two saves in the same instant have the same file time.
    known.delete(clean.id);
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* never written */
    }
    return false;
  }
  return true;
}

// false when the file is still there (held by another program).
function removeBuild(id) {
  if (!dir || !validId(id)) return false;
  try {
    fs.unlinkSync(fileOf(id));
    return true;
  } catch (err) {
    return err?.code === 'ENOENT';
  }
}

// New build with the player's start level on one stage; null when the stage does not exist.
function withStageLevel(build, stageId, userLevel) {
  if (!build || !build.stages.some((s) => s.id === stageId)) return null;
  return {
    ...build,
    stages: build.stages.map((s) => (s.id === stageId ? { ...s, userLevel: level(userLevel) } : s)),
  };
}

// null when the typed name is empty.
function withName(build, name) {
  const typed = cleanBuildName(name);
  return build && typed ? { ...build, name: typed, renamed: true } : null;
}

// New build with one stage skipped (a branch the player does not take) or back; null when the stage does not exist.
function withStageSkip(build, stageId, skipped) {
  if (!build || !build.stages.some((s) => s.id === stageId)) return null;
  // At least one stage always stays: a build with every stage skipped would have nothing to show.
  if (skipped === true && !build.stages.some((s) => s.id !== stageId && !s.skipped)) return null;
  return { ...build, stages: build.stages.map((s) => (s.id === stageId ? { ...s, skipped: skipped === true } : s)) };
}

Object.assign(exports, {
  MAX_BUILDS,
  initFollowStore,
  newId,
  cleanBuild,
  loadBuild,
  saveBuild,
  removeBuild,
  listBuilds,
  loadAll,
  hasRoom,
  withName,
  withStageLevel,
  withStageSkip,
});
