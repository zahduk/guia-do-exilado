'use strict';
// Gem setups and passive trees from a PoB2 build XML. No Electron; the only file read is the app's gem catalog.
// Builds older than skill sets keep <Skill> right under <Skills>; they become set 1.
const { fillShares } = require('./roll-ranges.cjs');
const { gemById } = require('../follow/import-common.cjs');

// Cap of the build files the app writes and reads back, so a written one is never refused.
// The engine has a larger one of its own (pob-host-process.cjs).
const MAX_POB_BYTES = 16 * 1024 * 1024;

// An entity past the last Unicode code point stays as text (fromCodePoint would throw).
const codePoint = (cp, raw) => (cp <= 0x10ffff ? String.fromCodePoint(cp) : raw);

function decodeXml(val) {
  return String(val || '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (m, n) => codePoint(Number(n), m))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => codePoint(parseInt(n, 16), m))
    .replace(/&amp;/g, '&');
}

// Pasted text can be hostile: no pattern here may rescan the same stretch from every position (it froze the app).
function attrsOf(text) {
  const out = {};
  for (const m of String(text || '').matchAll(/(?<![\w:-])([A-Za-z_][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]] = decodeXml(m[2] ?? m[3] ?? '');
  return out;
}

// One pass with indexOf: a lazy regex rescans to the end for every unclosed tag (slow on a broken paste).
function* tagsOf(xml, tag) {
  const s = String(xml || '');
  const open = new RegExp(`<${tag}\\b([^<>]*?)(\\/?)>`, 'g');
  const close = `</${tag}>`;
  let closed = true;
  let m;
  while ((m = open.exec(s))) {
    if (m[2]) {
      yield { attrs: m[1], body: '' };
      continue;
    }
    const start = m.index + m[0].length;
    const end = closed ? s.indexOf(close, start) : -1;
    if (end < 0) {
      closed = false;
      continue;
    }
    yield { attrs: m[1], body: s.slice(start, end) };
    open.lastIndex = end + close.length;
  }
}

function block(xml, tag) {
  for (const t of tagsOf(xml, tag)) return { attrs: attrsOf(t.attrs), body: t.body };
  return null;
}

function blocks(xml, tag) {
  return [...tagsOf(xml, tag)].map((t) => ({ attrs: attrsOf(t.attrs), body: t.body }));
}

function numberOr(v, fallback) {
  const n = Number(v);
  return v !== undefined && v !== '' && v !== 'nil' && Number.isFinite(n) ? n : fallback;
}

// As in PoB2, the id decides: a code saved before a rename has the old name. "Companion: {0}" stands for the beast named in the code.
function gemName(attrs) {
  const known = gemById(attrs.gemId)?.name;
  return attrs.nameSpec && known && !known.includes('{') ? known : attrs.nameSpec || '';
}

function parseGem(attrs) {
  const gemId = attrs.gemId || '';
  const skillId = attrs.skillId || '';
  return {
    name: gemName(attrs),
    support: /SupportGem/i.test(gemId) || /^Support/.test(skillId),
    enabled: attrs.enabled === undefined ? true : attrs.enabled === 'true',
    level: numberOr(attrs.level, null),
    quality: numberOr(attrs.quality, 0),
    gemId,
  };
}

function parseGroup(skill) {
  const a = skill.attrs;
  return {
    label: a.label || '',
    enabled: a.enabled === 'true' || a.active === 'true',
    slot: a.slot || '',
    // Skills granted by an item or a passive (not socketed by the player) have a source.
    source: a.source || '',
    gems: [...skill.body.matchAll(/<Gem\b([^<>]*?)\/?>/g)].map((m) => parseGem(attrsOf(m[1]))),
  };
}

function parseSkillSets(xml) {
  const skills = block(xml, 'Skills');
  if (!skills) return [];
  const activeId = numberOr(skills.attrs.activeSkillSet, 1);
  const sets = blocks(skills.body, 'SkillSet');
  const raw = sets.length ? sets.map((s, i) => ({ id: numberOr(s.attrs.id, i + 1), title: s.attrs.title || '', body: s.body })) : [{ id: 1, title: '', body: skills.body }];
  return raw.map((s) => ({
    id: s.id,
    title: s.title,
    active: s.id === activeId,
    groups: blocks(s.body, 'Skill').map(parseGroup),
  }));
}

const nodeList = (text) =>
  String(text || '')
    .split(',')
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);

// Points that only count with one weapon set: <WeaponSet1 nodes="..."/> inside the Spec (they are in "nodes" too).
function weaponSetsOf(body) {
  const out = {};
  for (const n of [1, 2, 3]) {
    const ids = nodeList(block(body, `WeaponSet${n}`)?.attrs.nodes);
    if (ids.length) out[`set${n}`] = ids;
  }
  return out;
}

// Attribute picked on each attribute point: <AttributeOverride strNodes="..." dexNodes="..." intNodes="..."/> inside the Spec.
function attributesOf(body) {
  const a = block(body, 'AttributeOverride')?.attrs || {};
  const out = {};
  for (const k of ['str', 'dex', 'int']) {
    const ids = nodeList(a[`${k}Nodes`]);
    if (ids.length) out[k] = ids;
  }
  return out;
}

// Voices opens these sockets, in this order, without a point in the tree.
const SINISTER_SOCKETS = [62152, 26178, 23960, 39087, 3367];
const RE_SINISTER = /^Allocates (\d+) Sinister Jewel sockets?$/i;

// How many of them each jewel of the build opens, by item id.
function sinisterCounts(xml) {
  const out = new Map();
  for (const m of tagsOf(block(xml, 'Items')?.body, 'Item')) {
    if (!m.body.includes('Sinister Jewel')) continue;
    const count = parseItem(m.body)?.mods.flatMap((l) => RE_SINISTER.exec(l)?.[1] ?? [])[0];
    if (count) out.set(numberOr(attrsOf(m.attrs).id, 0), Number(count));
  }
  return out;
}

// Jewel sockets of the tree: <Socket nodeId itemId/>. Sockets the character did not take are left out.
function jewelsOf(body, nodes, sinister) {
  const taken = new Set(nodes);
  const filled = [...String(body || '').matchAll(/<Socket\b([^<>]*?)\/?>/g)]
    .map((m) => attrsOf(m[1]))
    .map((a) => ({ nodeId: numberOr(a.nodeId, 0), itemId: numberOr(a.itemId, 0) }))
    .filter((j) => j.itemId);
  const granted = filled.filter((j) => taken.has(j.nodeId)).reduce((most, j) => Math.max(most, sinister.get(j.itemId) ?? 0), 0);
  const open = new Set([...taken, ...SINISTER_SOCKETS.slice(0, granted)]);
  return filled.filter((j) => open.has(j.nodeId));
}

// PoB used other class numbers with these trees before it wrote classInternalId: there the class comes from the build's name.
const OLD_TREE = /^0_[123]$/;

function parseTreeSpecs(xml) {
  const tree = block(xml, 'Tree');
  if (!tree) return [];
  const activeId = numberOr(tree.attrs.activeSpec, 1);
  const sinister = sinisterCounts(xml);
  return blocks(tree.body, 'Spec').map((s, i) => {
    const a = s.attrs;
    const nodes = nodeList(a.nodes);
    return {
      id: i + 1,
      title: a.title || '',
      active: i + 1 === activeId,
      treeVersion: a.treeVersion || '',
      classId: numberOr(a.classInternalId, OLD_TREE.test(a.treeVersion) ? 0 : numberOr(a.classId, 0)),
      ascendClassId: numberOr(a.ascendClassId, 0),
      nodes,
      jewels: jewelsOf(s.body, nodes, sinister),
      ...weaponSetsOf(s.body),
      ...attributesOf(s.body),
    };
  });
}

// Lines PoB writes about the item, not its modifiers.
const ITEM_META = /^(?:Unique ID|Base Type Id|Item Level|Quality|LevelReq|Level|Sockets|Rune|Limited to|Radius|Requires|Implicits|Armour|Evasion|Evasion Rating|Energy Shield|Ward|Runic Ward|Spirit|Block|Charm Slots|Catalyst|CatalystQuality|Talisman Tier|Has Alt Variant|Selected Variant|Selected Alt Variant|Allow Duplicate Variants|Variant|Version|Selected Version|Base Variant|Selected Base Variant|League|Source|Prefix|Suffix|Crafted|Note|Item Class|ArmourBasePercentile|EvasionBasePercentile|EnergyShieldBasePercentile)\b[^:]*:/i;
const ITEM_FLAGS = /^(?:(?:Twice )?Corrupted|Requires Class .+|Mirrored|Fractured Item|Synthesised Item|Sanctified|Unidentified|Split|Desecrated)$/i;

function itemLines(body) {
  return decodeXml(String(body || '').replace(/<[^<>]+>/g, ''))
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

const TAGS = /^(?:\{[^}]*\}\s*)+/;

// A unique with several versions keeps the lines of all of them; the tags say which ones each line belongs to.
function chosenLines(lines) {
  const picked = (label) => lines.flatMap((l) => new RegExp(`^${label}: (\\S+)`).exec(l)?.[1] ?? []);
  const alt = lines.some((l) => /^Has Alt Variant/.test(l)) ? picked('Selected Alt Variant(?: \\w+)?') : [];
  const chosen = { version: new Set(picked('Selected Version')), base: new Set(picked('Selected Base Variant')), variant: new Set([...picked('Selected Variant'), ...alt]) };
  // Written as "group=variant", one per group.
  const groups = new Map(picked('Selected Variant Group').map((g) => g.split('=')));
  return lines.filter((l) => {
    const tags = TAGS.exec(l)?.[0] || '';
    const ids = (tag) => new RegExp(`\\{${tag}:([\\d,]+)\\}`).exec(tags)?.[1].split(',');
    const fits = (tag) => !ids(tag) || !chosen[tag].size || ids(tag).some((id) => chosen[tag].has(id));
    if (!fits('version') || !fits('base')) return false;
    const group = ids('group');
    if (!group) return fits('variant');
    const variants = new Set(ids('variant'));
    return group.some((g) => variants.has(groups.get(g)));
  });
}

// PoB and the game leave out a mod that rolled zero.
const rolledZero = (text) => /(?:^| )\+?0%? /.test(text) && !/0 to [1-9]|0% to \d+%/.test(text);

// The mods each catalyst makes grow, by PoB's tags.
const CATALYST_TAGS = new Map([
  ['Flesh', ['life']],
  ['Neural', ['mana']],
  ['Carapace', ['defences', 'armour', 'evasion', 'energy_shield']],
  ["Uul-Netol's", ['physical']],
  ["Xoph's", ['fire']],
  ["Tul's", ['cold']],
  ["Esh's", ['lightning']],
  ["Chayula's", ['chaos']],
  ['Reaver', ['attack']],
  ['Sibilant', ['caster']],
  ['Skittering', ['speed']],
  ['Adaptive', ['attribute']],
  ['Necrotic', ['minion']],
]);

// PoB saves each line without the bonus of the item's catalyst. Returns how much a line grows, from its tags.
function catalystOf(lines) {
  const field = (name) => lines.find((l) => l.startsWith(`${name}: `))?.slice(name.length + 2);
  const grows = CATALYST_TAGS.get(field('Catalyst'));
  if (!grows) return () => 1;
  const scale = 1 + numberOr(field('CatalystQuality'), 20) / 100;
  return (tags) => (!tags.includes('{unscalable}') && /\{tags:([^}]*)\}/.exec(tags)?.[1].split(',').some((t) => grows.includes(t)) ? scale : 1);
}

// "50% increased Effect of Prefixes", "17% increased Explicit Fire Modifier magnitudes".
const RE_MAGNITUDE = /^(\d+)% (increased|reduced) (?:Effect of (Prefix|Suffix)es|(.*?) ?Modifier magnitudes)$/i;

// PoB also saves a line without what a mod of its own item adds to it. Lines pasted as the game shows them have it already.
function magnitudesOf(lines) {
  if (!lines.some((l) => l === 'Crafted: true' || l.includes('{range:'))) return () => 0;
  const found = lines.flatMap((l) => {
    const [, value, word, affix, tags] = RE_MAGNITUDE.exec(modText(l, () => 1)) || [];
    if (!value) return [];
    const words = (affix || tags).toLowerCase().replace('defence', 'defences').split(' ');
    return [{ value: ((word.toLowerCase() === 'increased' ? 1 : -1) * Number(value)) / 100, words }];
  });
  return (tags, kind) => {
    const own = new Set([kind, ...tags.split(/[{}:,]/)]);
    return found.reduce((sum, m) => sum + (m.words.every((w) => own.has(w)) ? m.value : 0), 0);
  };
}

function modText(line, scaleOf) {
  const tags = TAGS.exec(line)?.[0] || '';
  const range = /\{range:([^}]*)\}/.exec(tags);
  const text = line.slice(tags.length).trim();
  const shown = fillShares(text, range ? range[1].split(',').map(Number) : [], / Modifier magnitudes$| Effect of (?:Pre|Suf)fixes$|^Grants Skill: /i.test(text) ? 1 : scaleOf(tags));
  return range && rolledZero(shown) ? '' : shown;
}

// What is in each socket, by its English name; '' when empty.
function socketsOf(lines) {
  const field = (name) => lines.filter((l) => l.startsWith(`${name}: `)).map((l) => l.slice(name.length + 2).trim());
  const count = (field('Sockets')[0] ?? '').split(/\s+/).filter((s) => s === 'S').length;
  const runes = field('Rune').map((name) => (name === 'None' ? '' : name));
  return Array.from({ length: count }, (_, i) => runes[i] ?? '');
}

function parseItem(body) {
  const lines = itemLines(body);
  const rarityLine = /^Rarity:\s*(\w+)/i.exec(lines[0] || '');
  if (!rarityLine) return null;
  // PoB calls the foil version of a unique RELIC.
  const rarity = rarityLine[1].toLowerCase().replace('relic', 'unique');
  let i = 1;
  const name = lines[i++] || '';
  const twoLines = (rarity === 'rare' || rarity === 'unique') && lines[i] && !ITEM_META.test(lines[i]) && !ITEM_FLAGS.test(lines[i]);
  const base = twoLines ? lines[i++] : name;
  const at = lines.findIndex((l) => /^Implicits:\s*\d+/i.test(l));
  const count = at < 0 ? 0 : Number(/\d+/.exec(lines[at])[0]);
  const isMod = (l) => !ITEM_META.test(l) && !ITEM_FLAGS.test(l);
  const kept = new Set(chosenLines(lines));
  const catalyst = catalystOf(lines);
  const magnitude = magnitudesOf(lines.filter((l) => kept.has(l)));
  const scaleOf = (kind) => (tags) => (tags.includes('{unscalable}') ? 1 : catalyst(tags) + magnitude(tags, kind));
  const mods = (from, to, kind = 'explicit') => lines.slice(from, to).filter((l) => kept.has(l) && isMod(l)).map((l) => modText(l, scaleOf(kind))).filter(Boolean);
  const start = at < 0 ? i : at + 1;
  const implicits = mods(start, start + count, 'implicit');
  return { name, base, rarity, mods: [...implicits, ...mods(start + count)], implicitCount: implicits.length, sockets: socketsOf(lines) };
}

// The item as PoB wrote it, with the tags and rolls the simulator needs.
const itemRaw = (body) => chosenLines(itemLines(body)).join('\n');

function parseItems(xml) {
  const items = block(xml, 'Items');
  if (!items) return { activeSetId: 0, sets: [], byId: new Map(), rawById: new Map() };
  const byId = new Map();
  const rawById = new Map();
  for (const m of tagsOf(items.body, 'Item')) {
    const id = numberOr(attrsOf(m.attrs).id, 0);
    const item = parseItem(m.body);
    if (!id || !item) continue;
    byId.set(id, item);
    rawById.set(id, itemRaw(m.body));
  }
  const activeSetId = numberOr(items.attrs.activeItemSet, 1);
  const sets = blocks(items.body, 'ItemSet').map((s, i) => {
    const id = numberOr(s.attrs.id, i + 1);
    const slots = {};
    const otherWeapons = {};
    for (const m of s.body.matchAll(/<Slot\b([^<>]*?)\/?>/g)) {
      const a = attrsOf(m[1]);
      const itemId = numberOr(a.itemId, 0);
      if (!itemId || !a.name) continue;
      if (/^Weapon [12] (Swap|Set 3)$/.test(a.name)) otherWeapons[a.name] = itemId;
      else if (!/swap|set 3/i.test(a.name)) slots[a.name] = itemId;
    }
    return { id, title: s.attrs.title || '', active: id === activeSetId, slots, otherWeapons };
  });
  return { activeSetId, sets, byId, rawById };
}

// PoB colours note text with ^0-^9 and ^xRRGGBB.
function parseNotes(xml) {
  const notes = block(xml, 'Notes');
  if (!notes) return '';
  return decodeXml(notes.body)
    .replace(/\^x[0-9a-f]{6}/gi, '')
    .replace(/\^\d/g, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseBuildMeta(xml) {
  const b = block(xml, 'Build');
  const a = b ? b.attrs : {};
  // PoB writes "None" when the character has no ascendancy yet.
  const asc = /^none$/i.test(a.ascendClassName || '') ? '' : a.ascendClassName || '';
  return { className: a.className || '', ascendClassName: asc, level: numberOr(a.level, 0), targetVersion: a.targetVersion || '' };
}

// The closing tag and the class too: a file cut in half would replace a good character. No "2" = a build of the first game.
function isPobXml(xml) {
  const text = String(xml || '');
  return /^\s*(?:<\?xml[\s\S]*?\?>\s*)?<PathOfBuilding2\b/.test(text) && /<\/PathOfBuilding2>$/.test(text.trimEnd().slice(-20)) && Boolean(parseBuildMeta(text).className);
}

function parseBuildData(xml) {
  return { meta: parseBuildMeta(xml), skillSets: parseSkillSets(xml), treeSpecs: parseTreeSpecs(xml) };
}

Object.assign(exports, { gemName, parseSkillSets, parseTreeSpecs, parseBuildMeta, parseBuildData, parseItem, parseItems, parseNotes, isPobXml, MAX_POB_BYTES, OLD_TREE });
