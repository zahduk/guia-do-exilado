// Usage: npm run content:published, then npm run content
// Brings the guides published by the author (the public list the app reads) back into content/guides, so that the copy inside
// the app, which players without internet see, is not older than the published one. Needs the internet. Run before a release.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { ContentFeed } = require('../main/src/content/content-feed.cjs');
const { PUBLIC_KEY } = require('../main/src/content/content-key.cjs');
const { contentOf } = require('../main/src/content/content-rules.cjs');

const ROOT = path.resolve(import.meta.dirname, '..');
const NO_IMAGE = '0'.repeat(64);
const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
// The editor also sends the fields left empty; the files made by hand do not have them.
const filled = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== ''));
const textOf = ({ title, desc, about = [], chapters }) => ({ title, desc, about: about.map(filled), chapters: chapters.map((c) => ({ ...filled(c), blocks: c.blocks.map(filled) })) });

// The text of one language with every image passed through imageOf.
function withImages(text, imageOf) {
  const block = (b) => (b.t === 'image' ? { ...b, src: imageOf(b.src) } : b.t === 'video' && b.thumb ? { ...b, thumb: imageOf(b.thumb) } : b);
  return { ...text, about: text.about.map(block), chapters: text.chapters.map((c) => ({ ...c, blocks: c.blocks.map(block) })) };
}

// Images are left out: the published ones were converted, so they are never the same file. A new picture alone does not come.
function sameText(a, b) {
  const plain = ({ category, level, own, pt, en }) => JSON.stringify(contentOf({ kind: 'guide', lang: 'pt-BR', category, level, ...withImages(pt, () => NO_IMAGE), other: withImages(en, () => NO_IMAGE), own }));
  return plain(a) === plain(b);
}

// first: the fields that only the Portuguese file has.
function fileOf(old, first, head, text, cover) {
  const chapters = text.chapters.map((c, i) => ({ ...c, id: old?.chapters[i]?.title === c.title ? old.chapters[i].id : c.id }));
  const { id, category, level, readMin, creator } = head;
  return { ...first, id, title: text.title, category, level, readMin, desc: text.desc, ...(cover && { cover }), creator, ...(text.about.length && { about: text.about }), chapters };
}

// index and bodyOf(hash) as ContentFeed gives them; imageOf(hash) → WebP bytes; dir: the content folder.
// → { changed, skipped, onlyHere }: ids of the guides.
export async function bringBack({ index, bodyOf, imageOf, dir }) {
  const at = (...p) => path.join(dir, ...p);
  const result = { changed: [], skipped: [], onlyHere: [] };
  // Only what the author put in a fixed place is part of the app; guides of other creators are only online.
  const own = index.guides.filter((g) => g.order != null);
  for (const g of own) {
    const body = await bodyOf(g.hash);
    if (!body?.other || !fs.existsSync(at('creators', `${g.creator}.json`))) {
      result.skipped.push(g.id);
      continue;
    }
    const [pt, en] = body.lang === 'en' ? [body.other, body] : [body, body.other];
    const next = { category: body.category, level: body.level, own: body.own, pt: textOf(pt), en: textOf(en) };
    const old = { pt: readJson(at('guides', g.id, 'pt.json')), en: readJson(at('guides', g.id, 'en.json')) };
    const samePlace = ['order', 'readMin', 'creator'].every((k) => old.pt?.[k] === g[k]);
    if (samePlace && old.en && sameText({ category: old.pt.category, level: old.pt.level, own: body.own, pt: textOf(old.pt), en: textOf(old.en) }, next)) continue;

    const images = new Map(body.cover ? [[body.cover, 'cover.webp']] : []);
    const nameOf = (hash) => {
      if (!images.has(hash)) images.set(hash, `image-${images.size}.webp`);
      return images.get(hash);
    };
    const head = { ...g, category: body.category, level: body.level };
    const files = {
      'pt.json': fileOf(old.pt, { format: 1, order: g.order, ...(old.pt?.notes && { notes: old.pt.notes }) }, head, withImages(next.pt, nameOf), body.cover && 'cover.webp'),
      'en.json': fileOf(old.en, {}, head, withImages(next.en, nameOf), body.cover && 'cover.webp'),
    };
    // Everything is here before the old files go.
    const bytes = await Promise.all([...images].map(async ([hash, name]) => [name, await imageOf(hash)]));
    if (bytes.some(([, b]) => !b)) {
      result.skipped.push(g.id);
      continue;
    }
    fs.rmSync(at('guides', g.id), { recursive: true, force: true });
    fs.mkdirSync(at('guides', g.id), { recursive: true });
    for (const [name, b] of bytes) fs.writeFileSync(at('guides', g.id, name), b);
    for (const [name, v] of Object.entries(files)) fs.writeFileSync(at('guides', g.id, name), JSON.stringify(v, null, 2) + '\n');
    result.changed.push(g.id);
  }
  const published = new Set(own.map((g) => g.id));
  result.onlyHere = fs.readdirSync(at('guides')).filter((id) => !published.has(id));
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const saved = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-guias-'));
  try {
    // The app's own reader: it checks the author's signature and each file.
    const feed = new ContentFeed({ dir: saved, publicKey: PUBLIC_KEY, fetch, log: (msg, info) => console.log(msg, info) });
    const { index, offline } = await feed.list(true);
    if (offline) throw new Error('a lista publicada não veio');
    const imageOf = async (hash) => {
      const url = await feed.image(hash);
      return url && Buffer.from(url.split(',')[1], 'base64');
    };
    const { changed, skipped, onlyHere } = await bringBack({ index, bodyOf: (hash) => feed.guide(hash), imageOf, dir: path.join(ROOT, 'content') });
    console.log(`Trazidos para content/guides: ${changed.join(', ') || 'nenhum, já estavam iguais'}`);
    if (skipped.length) console.log(`Não vieram (falta o outro idioma, o criador em content/creators ou uma imagem): ${skipped.join(', ')}`);
    if (onlyHere.length) console.log(`Só existem dentro do app: ${onlyHere.join(', ')}`);
  } finally {
    fs.rmSync(saved, { recursive: true, force: true });
  }
}
