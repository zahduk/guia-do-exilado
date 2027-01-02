// Usage: npm run atlas:trees (add --art to also fetch the frames and the Genesis icons, or --backs=<folder> to only redo the backgrounds)
// Official PoE 2 1.0 Atlas trees (Main + 6 mechanics) and The Genesis Tree from PoE2DB, in EN and pt-BR.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { downloadImage } from './lib/safe-download.mjs';
import { pathToFileURL } from 'node:url';

const VERSION = '1.0';
const UA = 'GuiaDoExilado-import (dados abertos)';

const ANGLES_16 = [0, 30, 45, 60, 90, 120, 135, 150, 180, 210, 225, 240, 270, 300, 315, 330];
const ANGLES_40 = [
  0, 10, 20, 30, 40, 45, 50, 60, 70, 80, 90, 100, 110, 120, 130, 135, 140, 150, 160, 170, 180, 190, 200, 210, 220, 225, 230, 240, 250, 260,
  270, 280, 290, 300, 310, 315, 320, 330, 340, 350,
];
const DEG = Math.PI / 180;

const ATLAS_DEFS = [
  { id: 'atlas', group: 'atlas', start: 25703, maxPoints: 75 },
  { id: 'breach', group: 'atlas', start: 5477, maxPoints: 32 },
  { id: 'delirium', group: 'atlas', start: 30679, maxPoints: 31 },
  { id: 'expedition', group: 'atlas', start: 25844, maxPoints: 24 },
  { id: 'ritual', group: 'atlas', start: 18887, maxPoints: 36 },
  { id: 'abyss', group: 'atlas', start: 63227, maxPoints: 35 },
  { id: 'incursion', group: 'atlas', start: 14255, maxPoints: 36 },
];

// One tree with a branch for each Womb, and each Womb with its own points. The Breachstone one has nothing to allocate.
const GENESIS_DEF = {
  id: 'genesis',
  group: 'genesis',
  start: 36599,
  maxPoints: 60,
  branches: [
    { id: 'currency', start: 36599, maxPoints: 15 },
    { id: 'amulets', start: 57086, maxPoints: 15 },
    { id: 'rings', start: 18050, maxPoints: 15 },
    { id: 'belts', start: 45302, maxPoints: 15 },
    { id: 'breachstones', start: 56403, maxPoints: 0 },
  ],
};
// The Wombs have no icon in the source: each one takes the icon of its branch.
const WOMB_PIC = { 11051: 'genesis-currency-notable', 32459: 'genesis-equipment-notable', 37651: 'genesis-miscellaneous-notable', 57610: 'genesis-unique-notable' };
const BREACHSTONE_WOMB = 51285;

export function cleanText(raw) {
  return String(raw ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\[([^\]|]+)\|([^\]]+)\]/g, '$2')
    .replace(/\[([^\]]+)\]/g, '$1')
    // One link of the source lost its beginning.
    .replace(/[[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Lines without a translation come as the game's internal stat id; these two say something the other lines do not.
const RAW_STAT = /^(map|brequel) [a-z]/;
const RAW_TEXT = {
  'map item drop rarity +% 15': { en: '15% increased Rarity of Items found', pt: 'Raridade de itens encontrados aumentada em 15%' },
  'brequel reward no minion catalysts 1': { en: 'Cannot Birth Necrotic Catalysts', pt: 'Não pode gerar Catalisadores Necróticos' },
};
const BROKEN_LINE = {
  en: /(,|\s(a|an|the|of|to|by|with|for|in|when|nearby))$/i,
  pt: /(,|\s(a|o|um|uma|de|do|da|ter|em|ao|para|com|por|que))$/i,
};

// The source breaks long sentences in two lines: joins them back.
export function tidyStats(lines, lang) {
  const out = [];
  for (const raw of lines) {
    const line = RAW_TEXT[raw]?.[lang] ?? raw;
    if (RAW_STAT.test(line)) continue;
    if (out.length && (BROKEN_LINE[lang].test(out.at(-1)) || /^\p{Ll}/u.test(line))) out[out.length - 1] += ' ' + line;
    else out.push(line);
  }
  return out;
}

// "an additional" is written "1 adicional" in Portuguese.
const numbersOf = (line) => (line.match(/\d+(?:[.,]\d+)?/g) ?? []).filter((n) => n !== '1').sort().join('|');

// The Portuguese list sometimes comes in another order: the numbers tell which line is which.
export function matchLines(en, pt) {
  if (en.length !== pt.length) return pt;
  const left = pt.map((_, i) => i).filter((i) => numbersOf(pt[i]) !== numbersOf(en[i]));
  const out = [...pt];
  const free = [...left];
  for (const i of left) {
    const at = free.findIndex((k) => numbersOf(pt[k]) === numbersOf(en[i]));
    if (at < 0) return pt;
    out[i] = pt[free.splice(at, 1)[0]];
  }
  return out;
}

// A break glued to a capital letter starts another sentence; any other one only wraps the line.
const SENTENCE_BREAK = /<br\s*\/?>(?=\p{Lu})/gu;

function cleanStats(list, lang) {
  if (!Array.isArray(list)) return [];
  return tidyStats(list.flatMap((line) => String(line).replace(SENTENCE_BREAK, '\n').split(/\r?\n/)).map(cleanText).filter(Boolean), lang);
}

// Place of each icon in the sheet, by the name the node uses.
const ICON_SCALE = '0.5';
function iconRect(raw, icon) {
  for (const group of ['normalActive', 'notableActive', 'keystoneActive']) {
    const c = raw.sprites?.[group]?.[ICON_SCALE]?.coords?.[icon];
    if (c) return [c.x, c.y, c.w, c.h];
  }
  return null;
}

// The Genesis icons come one by one: art/atlas/<name>.webp.
const GENESIS_ART = Object.fromEntries(['Currency', 'Equipment', 'Miscellaneous', 'Unique'].flatMap((k) => ['Node', 'Notable'].map((size) => [`Keepers${k}${size}`, `genesis-${k}-${size}`.toLowerCase()])));
const genesisPic = (icon) => GENESIS_ART[path.posix.basename(String(icon ?? ''), '.png')];

function orbitAngle(skillsPerOrbit, index) {
  if (skillsPerOrbit === 16) return (ANGLES_16[index] ?? 0) * DEG;
  if (skillsPerOrbit === 40) return (ANGLES_40[index] ?? 0) * DEG;
  return skillsPerOrbit > 0 ? ((2 * Math.PI) / skillsPerOrbit) * index : 0;
}

function nodePos(raw, n) {
  const g = raw.groups[String(n.group)];
  if (!g) return { x: 0, y: 0 };
  const r = raw.constants.orbitRadii[n.orbit] ?? 0;
  const a = orbitAngle(raw.constants.skillsPerOrbit[n.orbit] ?? 0, n.orbitIndex ?? 0);
  return { x: Math.round((g.x + Math.sin(a) * r) * 10) / 10, y: Math.round((g.y - Math.cos(a) * r) * 10) / 10 };
}

// Radius of a curved line, or 0 for a straight one. Two nodes on the same orbit follow it.
function lineBend(raw, a, b, orbit) {
  const [na, nb] = [raw.nodes[a], raw.nodes[b]];
  const [pa, pb] = [nodePos(raw, na), nodePos(raw, nb)];
  let r = raw.constants.orbitRadii[Math.abs(orbit)] ?? 0;
  let side = Math.sign(orbit);
  if (!orbit && na.group === nb.group && na.orbit === nb.orbit) {
    const g = raw.groups[String(na.group)];
    r = raw.constants.orbitRadii[na.orbit] ?? 0;
    side = Math.sign((pb.x - pa.x) * (pa.y - g.y) - (pb.y - pa.y) * (pa.x - g.x));
  }
  return Math.hypot(pb.x - pa.x, pb.y - pa.y) < r * 2 ? r * side : 0;
}

function extractSubtree(def, us, pt) {
  const adj = new Map();
  const linkOrbit = new Map();
  const addEdge = (a, b, orbit) => {
    if (a === b || a === 'root' || b === 'root' || !us.nodes[a] || !us.nodes[b]) return;
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a).add(b);
    adj.get(b).add(a);
    // The sign is the side it bends to, going from a to b.
    const forward = Number(a) < Number(b);
    const key = forward ? `${a}:${b}` : `${b}:${a}`;
    if (!linkOrbit.has(key) || orbit !== 0) linkOrbit.set(key, forward ? orbit : -orbit);
  };

  for (const [k, n] of Object.entries(us.nodes)) {
    if (k === 'root') continue;
    for (const c of n.connections ?? []) addEdge(k, String(c.id), c.orbit ?? 0);
    for (const cid of n.out ?? []) addEdge(k, String(cid), 0);
  }

  const starts = (def.branches ?? [def]).map((b) => String(b.start));
  for (const k of starts) if (!us.nodes[k]) throw new Error(`Nó inicial ${k} ausente para ${def.id}`);
  const seen = new Set(starts);
  const q = [...starts];
  while (q.length) {
    const u = q.shift();
    for (const v of adj.get(u) ?? []) {
      if (!seen.has(v)) {
        seen.add(v);
        q.push(v);
      }
    }
  }

  const nodes = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const k of [...seen].sort((a, b) => Number(a) - Number(b))) {
    const nu = us.nodes[k];
    const np = pt.nodes[k] ?? nu;
    const pos = nodePos(us, nu);
    if (pos.x < minX) minX = pos.x;
    if (pos.y < minY) minY = pos.y;
    if (pos.x > maxX) maxX = pos.x;
    if (pos.y > maxY) maxY = pos.y;

    const kind = starts.includes(k) || Number(k) === BREACHSTONE_WOMB ? 'start' : nu.isKeystone ? 'keystone' : nu.isNotable ? 'notable' : 'small';
    const name = cleanText(nu.name);
    const rawPt = cleanText(np.name);
    // "DNT" (do not translate) is the source's mark for a name nobody wrote yet.
    const namePt = rawPt && !rawPt.startsWith('DNT') ? rawPt : name;
    const stats = cleanStats(nu.stats, 'en');
    const ptLines = matchLines(stats, cleanStats(np.stats, 'pt'));
    // What the source did not translate stays in English.
    const statsPt = [...ptLines, ...stats.slice(ptLines.length)];
    // The Genesis tree has its own sheet, and the app draws it with `pic`.
    const icon = kind === 'start' || def.group === 'genesis' ? null : iconRect(us, nu.icon);
    const pic = genesisPic(nu.icon) ?? WOMB_PIC[k];

    const choices = Array.isArray(nu.variantEffects) && nu.variantEffects.length
      ? nu.variantEffects.map((ve, idx) => {
          const vp = np.variantEffects?.[idx] ?? ve;
          const effect = cleanStats(ve.stats, 'en');
          return { id: Number(ve.effect), stats: effect, statsPt: matchLines(effect, cleanStats(vp.stats, 'pt')) };
        })
      : undefined;

    nodes.push({
      id: Number(k),
      kind,
      x: pos.x,
      y: pos.y,
      ...(icon ? { icon } : {}),
      ...(pic ? { pic } : {}),
      name,
      ...(namePt !== name ? { namePt } : {}),
      stats,
      ...(statsPt.length && statsPt.join('|') !== stats.join('|') ? { statsPt } : {}),
      ...(choices ? { choices } : {}),
    });
  }

  // Normalize coordinates around (0, 0) so each tree starts cleanly centered.
  const cx = Math.round(((minX + maxX) / 2) * 10) / 10;
  const cy = Math.round(((minY + maxY) / 2) * 10) / 10;
  for (const n of nodes) {
    n.x = Math.round((n.x - cx) * 10) / 10;
    n.y = Math.round((n.y - cy) * 10) / 10;
  }

  const edges = [];
  const emitted = new Set();
  for (const u of seen) {
    for (const v of adj.get(u) ?? []) {
      if (!seen.has(v)) continue;
      const a = Number(u);
      const b = Number(v);
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const key = `${lo}:${hi}`;
      if (emitted.has(key)) continue;
      emitted.add(key);
      const bend = lineBend(us, lo, hi, linkOrbit.get(key));
      edges.push(bend ? [lo, hi, bend] : [lo, hi]);
    }
  }
  edges.sort((x, y) => x[0] - y[0] || x[1] - y[1]);

  return {
    id: def.id,
    group: def.group,
    start: def.start,
    maxPoints: def.maxPoints,
    ...(def.branches ? { branches: def.branches } : {}),
    bounds: {
      minX: Math.round((minX - cx) * 10) / 10,
      minY: Math.round((minY - cy) * 10) / 10,
      maxX: Math.round((maxX - cx) * 10) / 10,
      maxY: Math.round((maxY - cy) * 10) / 10,
    },
    nodes,
    edges,
  };
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

export function buildAtlasTrees(atlasUs, atlasPt, genesisUs, genesisPt) {
  const trees = [
    ...ATLAS_DEFS.map((d) => extractSubtree(d, atlasUs, atlasPt)),
    extractSubtree(GENESIS_DEF, genesisUs, genesisPt),
  ];
  return { version: VERSION, trees };
}

const ART = { 'atlas-skills-4.webp': 'skills.webp', 'atlas-frame-4.webp': 'frames.webp' };

// The game's pictures behind the trees: file, size in the game, width kept, and gain.
// They are very dark, where webp loses the most: they are saved brighter and atlas-art.ts brings them back.
const mechanic = (name) => [`${name}SubTreeBG`, '600:600', 600, 3];
const BACKS = {
  stone: ['AtlasBGTile', '1200:1200', 600, 4],
  atlas: ['AtlasMainTreeBG2', '3800:3800', 2048, 2],
  breach: mechanic('Breach'),
  delirium: mechanic('Delirium'),
  expedition: mechanic('Expedition'),
  ritual: mechanic('Ritual'),
  abyss: mechanic('Abyss'),
  incursion: mechanic('Incursion'),
  genesis: ['BreachTreePassiveBackground', '4978:4363', 1792, 2],
};

// `from`: folder with the PNGs taken from the installed game (the copies on the web are too compressed). Needs ffmpeg.
function importBacks(from, root) {
  for (const [id, [name, crop, width, gain]] of Object.entries(BACKS)) {
    const light = ['r', 'g', 'b'].map((c) => `${c}=val*${gain}`).join(':');
    // The game keeps the color already multiplied by the transparency.
    const filter = `crop=${crop}:0:0,scale=${width}:-2:flags=lanczos,format=gbrap16le,unpremultiply=inplace=1,lutrgb=${light},format=rgba`;
    const to = path.join(root, `renderer/public/art/atlas/back-${id}.webp`);
    const run = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(from, `${name}.png`), '-vf', filter, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '88', to], { encoding: 'utf8' });
    if (run.status !== 0) throw new Error(`ffmpeg: ${run.error?.message ?? run.stderr}`);
  }
}

// The places in the data only fit the sheet of the same day: it is always saved with them.
async function fetchArt(root, all) {
  const dir = path.join(root, 'renderer/public/art/atlas');
  fs.mkdirSync(dir, { recursive: true });
  const files = [
    ...Object.entries(ART).map(([from, to]) => [`https://poe2db.tw/data/atlas-skill-tree/${VERSION}/assets/${from}`, to]),
    ...Object.entries(GENESIS_ART).map(([from, to]) => [`https://cdn.poe2db.tw/image/Art/2DArt/SkillIcons/passives/${from}.webp`, `${to}.webp`]),
  ];
  const get = (url) => downloadImage(url, { hosts: ['poe2db.tw'], headers: { 'User-Agent': UA } });
  for (const [url, to] of files) if (all || to === 'skills.webp') fs.writeFileSync(path.join(dir, to), await get(url));
}

async function main() {
  const backs = process.argv.find((a) => a.startsWith('--backs='))?.slice(8);
  if (backs) return importBacks(backs, path.resolve(import.meta.dirname, '..'));
  const [atlasUs, atlasPt, genesisUs, genesisPt] = await Promise.all([
    fetchJson(`https://poe2db.tw/data/atlas-skill-tree/${VERSION}/data_us.json`),
    fetchJson(`https://poe2db.tw/data/atlas-skill-tree/${VERSION}/data_br.json`),
    fetchJson(`https://poe2db.tw/data/the-genesis-tree/${VERSION}/data_us.json`),
    fetchJson(`https://poe2db.tw/data/the-genesis-tree/${VERSION}/data_br.json`),
  ]);
  const out = buildAtlasTrees(atlasUs, atlasPt, genesisUs, genesisPt);
  const root = path.resolve(import.meta.dirname, '..');
  await fetchArt(root, process.argv.includes('--art'));
  const dest = path.join(root, 'renderer/public/data/atlas-trees.json');
  fs.writeFileSync(dest, JSON.stringify(out) + '\n');
  for (const t of out.trees) {
    const choices = t.nodes.filter((n) => n.choices?.length).length;
    console.log(`${t.id.padEnd(18)} nodes=${String(t.nodes.length).padStart(3)} edges=${String(t.edges.length).padStart(3)} max=${t.maxPoints} choices=${choices}`);
  }
  console.log(`Salvo em ${path.relative(root, dest)} (${Math.round(fs.statSync(dest).size / 1024)} KB)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
