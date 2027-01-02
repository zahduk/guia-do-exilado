'use strict';
// Shared by the Mobalytics and Maxroll readers: gem names from the app's gem catalog and rich-text notes as plain text.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
// Built app first; the source copy serves tests and the dev run before the first build.
const CATALOG_FILES = [
  path.join(ROOT, 'dist', 'guia-do-exilado', 'browser', 'data', 'gem-catalog.json'),
  path.join(ROOT, 'renderer', 'public', 'data', 'gem-catalog.json'),
];
const ITEM_CATALOG_FILES = CATALOG_FILES.map((f) => path.join(path.dirname(f), 'item-catalog.json'));
const BASE_ID_FILES = CATALOG_FILES.map((f) => path.join(path.dirname(f), 'item-base-ids.json'));
const RUNE_FILES = CATALOG_FILES.map((f) => path.join(path.dirname(f), 'rune-ids.json'));
const MAX_NOTES_CHARS = 8000;
const MAX_NODE_DEPTH = 40;

let catalog = null;
let itemCatalog = null;
let baseIds = null;
let runes = null;

// Unique names and mod text by game id (Maxroll), generated from Path of Building by npm run items:catalog.
function loadItemCatalog() {
  if (itemCatalog) return itemCatalog;
  itemCatalog = { uniques: {}, mods: {} };
  for (const file of ITEM_CATALOG_FILES) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      itemCatalog = { uniques: data.uniques || {}, mods: data.mods || {} };
      break;
    } catch {
      continue;
    }
  }
  return itemCatalog;
}

const runeSlug = (name) =>
  String(name)
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s-]+/g, '-');

// Names of runes, soul cores and idols: by the game id (Maxroll) and by the address-like name (Mobalytics, PoE Vault).
function loadRunes() {
  if (runes) return runes;
  runes = { byId: new Map(), bySlug: new Map() };
  for (const file of RUNE_FILES) {
    try {
      const all = Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')));
      runes = { byId: new Map(all), bySlug: new Map(all.map(([, name]) => [runeSlug(name), name])) };
      break;
    } catch {
      continue;
    }
  }
  return runes;
}

const runeById = (id) => (id ? loadRunes().byId.get(String(id).split('/').at(-1)) || humanizeGameId(id) : '');
const runeBySlug = (slug) => (slug ? loadRunes().bySlug.get(String(slug)) || humanizeSlug(slug).replace(/\b(?:Of|The)\b/g, (w) => w.toLowerCase()) : '');

// Left out of the item when the build gives none.
const withSockets = (item, names) => (names.length ? { ...item, sockets: names } : item);

// Maxroll ends a few ids with "_" ("FourUniqueOneHandSword6_").
function uniqueById(id) {
  const u = loadItemCatalog().uniques;
  const key = [String(id || ''), String(id || '').replace(/_+$/, '')].find((k) => Object.hasOwn(u, k));
  return key ? u[key] : null;
}

// Base name by game id ("Metadata/Items/Rings/FourRing4"), from the same npm run items:catalog.
function baseById(id) {
  if (!baseIds) {
    baseIds = { prefix: '', bases: {} };
    for (const file of BASE_ID_FILES) {
      try {
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        baseIds = { prefix: String(data.prefix || ''), bases: data.bases || {} };
        break;
      } catch {
        continue;
      }
    }
  }
  const key = String(id || '').startsWith(baseIds.prefix) ? String(id).slice(baseIds.prefix.length) : '';
  return key && Object.hasOwn(baseIds.bases, key) ? baseIds.bases[key] : '';
}

function modLinesById(id) {
  const m = loadItemCatalog().mods;
  return Object.hasOwn(m, String(id || '')) ? m[id] : null;
}

function loadCatalog() {
  if (catalog) return catalog;
  const bySlug = new Map();
  const byId = new Map();
  const byTail = new Map();
  for (const file of CATALOG_FILES) {
    let gems;
    try {
      gems = JSON.parse(fs.readFileSync(file, 'utf8')).gems;
    } catch {
      continue;
    }
    for (const [name, g] of Object.entries(gems || {})) {
      const entry = { name, id: String(g.id || ''), support: g.support === true };
      if (g.slug) bySlug.set(String(g.slug), entry);
      // "old" = a renamed gem under its previous name; its id is the current gem's. "also" = other ids with this name.
      for (const id of [entry.id, ...(g.also ?? [])]) {
        if (!id || (g.old && byId.has(id))) continue;
        byId.set(id, entry);
        byTail.set(id.split('/').pop(), entry);
      }
    }
    for (const [slug, entry] of bySlug) bySlug.set(slug, byId.get(entry.id) ?? entry);
    break;
  }
  catalog = { bySlug, byId, byTail };
  return catalog;
}

const ROMAN = /^(?:i|ii|iii|iv|v|vi|vii|viii|ix|x)$/;

// "rage-i" → "Rage I" when the catalog does not know the slug.
function humanizeSlug(slug) {
  return String(slug || '')
    .split('-')
    .filter(Boolean)
    .map((w) => (ROMAN.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

// Mobalytics slugs; a repeated name gets "-2" ("herald-of-ash-2").
function gemBySlug(slug) {
  const s = String(slug || '');
  const { bySlug } = loadCatalog();
  return bySlug.get(s) || bySlug.get(s.replace(/-\d+$/, '')) || null;
}

// Game ids; the catalog mixes "Metadata/Items/Gem/" and "Metadata/Items/Gems/".
function gemById(id) {
  const s = String(id || '');
  const { byId, byTail } = loadCatalog();
  return byId.get(s) || byTail.get(s.split('/').pop()) || null;
}

// "Spectre: {0}" with the monster the gem is bound to, or only "Spectre" when the source does not say it.
function gemLabel(gem, minion) {
  return String(gem?.name || '').replace(/: \{0\}$/, () => (typeof minion === 'string' && minion ? `: ${minion}` : ''));
}

// "Metadata/Items/Gems/SupportGemMagnifiedEffectTwo" → "Magnified Effect Two" when the catalog does not know the id.
function humanizeGameId(id) {
  return String(id || '')
    .split('/')
    .pop()
    .replace(/^(?:Skill|Support)Gem/, '')
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .trim();
}

const BLOCKS = new Set(['paragraph', 'heading', 'listitem', 'quote']);

// Lexical editor JSON (Mobalytics and Maxroll notes) → plain text, one paragraph per line.
function richText(value) {
  if (typeof value === 'string') return stripHtml(value);
  const out = [];
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > MAX_NODE_DEPTH) return;
    if (node.type === 'linebreak') out.push('\n');
    else if (typeof node.text === 'string') out.push(node.text);
    else if (typeof node.label === 'string') out.push(node.label);
    if (node.type === 'listitem') out.push('• ');
    for (const child of Array.isArray(node.children) ? node.children : []) walk(child, depth + 1);
    if (BLOCKS.has(node.type)) out.push('\n');
  };
  walk(value?.root ?? value, 0);
  return tidy(out.join(''));
}

function stripHtml(html) {
  return tidy(
    String(html || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|h\d)>/gi, '\n')
      .replace(/<[^<>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&amp;/g, '&'),
  );
}

function tidy(text) {
  return text
    .replace(/(?<![ \t])[ \t]+\n/g, '\n')
    .replace(/\n• \n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function joinNotes(parts) {
  let text = '';
  for (const part of parts.filter(Boolean)) {
    text += (text && '\n\n') + part;
    // The rest is cut anyway: a build can repeat one long note hundreds of times.
    if (text.length > MAX_NOTES_CHARS) break;
  }
  return text.length > MAX_NOTES_CHARS ? text.slice(0, MAX_NOTES_CHARS - 1).trimEnd() + '…' : text;
}

Object.assign(exports, {
  gemBySlug,
  gemById,
  gemLabel,
  uniqueById,
  modLinesById,
  baseById,
  runeById,
  runeBySlug,
  withSockets,
  humanizeSlug,
  humanizeGameId,
  richText,
  joinNotes,
});
