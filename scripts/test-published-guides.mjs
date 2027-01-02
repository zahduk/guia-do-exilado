// Usage: npm run test:published-guides
// Bringing the published guides back into content/ (npm run content:published): what is already the same stays as it is, and a
// changed one comes whole, without losing the author's notes. No internet: the guides of content/ are "published" here.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { bringBack } from '../dataParser/import-published-guides.mjs';
import { contentDrafts } from './fixtures/content-from-files.mjs';
import { ROOT } from './fixtures/test-harness.mjs';

const { contentOf } = createRequire(import.meta.url)('../main/src/content/content-rules.cjs');
const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-publicados-'));
fs.cpSync(path.join(ROOT, 'content'), dir, { recursive: true });
const at = (...p) => path.join(dir, 'guides', ...p);
const read = (id, file) => JSON.parse(fs.readFileSync(at(id, file), 'utf8'));
// Every file of the guides, to see that nothing else was touched.
const snapshot = () => Object.fromEntries(fs.readdirSync(at(), { recursive: true }).filter((f) => fs.statSync(at(f)).isFile()).map((f) => [f.replaceAll('\\', '/'), sha256(fs.readFileSync(at(f)))]));
const touched = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)].filter((f) => a[f] !== b[f]).map((f) => f.split('/')[0]))];

const pictures = new Map();
const drafts = contentDrafts((file) => {
  const data = fs.readFileSync(file);
  pictures.set(sha256(data), data);
  return { hash: sha256(data), data: '' };
}).filter((d) => d.body.kind === 'guide');
const bodies = new Map();
const publish = (body) => {
  const clean = contentOf(body);
  const hash = sha256(JSON.stringify(clean));
  bodies.set(hash, clean);
  return { id: clean.own.id, order: clean.own.order, creator: clean.own.by.id, readMin: clean.own.readMin, hash };
};
const bodyOf = async (hash) => bodies.get(hash) ?? null;
const imageOf = async (hash) => pictures.get(hash) ?? null;
const run = (guides, over = {}) => bringBack({ index: { guides }, bodyOf, imageOf, dir, ...over });
const published = drafts.map((d) => publish(d.body));
const withGuide = (entry) => published.map((g) => (g.id === entry.id ? entry : g));

try {
  const before = snapshot();
  assert.deepEqual(await run(published), { changed: [], skipped: [], onlyHere: [] });
  assert.deepEqual(touched(before, snapshot()), [], 'the same text: no file is written');

  // The editor sends empty what was left empty.
  const noCaption = (g) => g.chapters.flatMap((c) => c.blocks).find((b) => b.t === 'image' && !('caption' in b));
  const empty = structuredClone(drafts.find((d) => noCaption(d.body)).body);
  for (const g of [empty, empty.other]) noCaption(g).caption = '';
  assert.deepEqual((await run(withGuide(publish(empty)))).changed, []);

  assert.deepEqual((await run(withGuide({ ...published[1], readMin: 59 }))).changed, [published[1].id], 'another reading time');
  assert.deepEqual((await run(published)).changed, [published[1].id]);

  // One text changed online, in a guide with pictures inside the chapters.
  const id = 'divines-comeco-da-liga';
  const draft = structuredClone(drafts.find((d) => d.body.own.id === id).body);
  draft.chapters[0].blocks.unshift({ t: 'p', text: 'Novo na 1.0.' });
  draft.other.chapters[0].blocks.unshift({ t: 'p', text: 'New in 1.0.' });
  const old = read(id, 'pt.json');
  const start = snapshot();
  assert.deepEqual((await run(withGuide(publish(draft)))).changed, [id]);
  assert.deepEqual(touched(start, snapshot()), [id], 'only this guide changes');
  const now = read(id, 'pt.json');
  assert.deepEqual([now.notes, now.order, now.readMin, now.creator], [old.notes, old.order, old.readMin, old.creator]);
  assert.deepEqual(now.chapters.map((c) => c.id), old.chapters.map((c) => c.id), 'a chapter with the same title keeps its id');
  assert.equal(now.chapters[0].blocks[0].text, 'Novo na 1.0.');
  assert.equal(read(id, 'en.json').chapters[0].blocks[0].text, 'New in 1.0.');
  assert.ok(!('notes' in read(id, 'en.json')) && !('order' in read(id, 'en.json')), 'these are only in the Portuguese file');
  const names = [...JSON.stringify([now, read(id, 'en.json')]).matchAll(/"((?:cover|image-\d+)\.webp)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(names)].sort(), fs.readdirSync(at(id)).filter((f) => f.endsWith('.webp')), 'every picture named is there, and no old one is left');
  assert.deepEqual((await run(withGuide(publish(draft)))).changed, [], 'the second time there is nothing to do');

  // A guide the app does not have yet.
  fs.rmSync(at('farm-abyss'), { recursive: true });
  assert.deepEqual((await run(withGuide(publish(draft)))).changed, ['farm-abyss']);
  assert.equal(read('farm-abyss', 'pt.json').title, drafts.find((d) => d.body.own.id === 'farm-abyss').body.title);

  // What cannot come whole does not come, and the copy here stays.
  const kept = snapshot();
  const other = structuredClone(draft);
  other.title = 'Outro título';
  const changed = publish(other);
  assert.deepEqual((await run(withGuide(changed), { imageOf: async () => null })).skipped, [id], 'a picture is missing');
  assert.deepEqual((await run(withGuide({ ...changed, creator: 'alguem' }))).skipped, [id], 'the creator is not in content/creators');
  const { other: _en, ...onlyPt } = other;
  assert.deepEqual((await run(withGuide(publish(onlyPt)))).skipped, [id], 'the other language is missing');
  // Without a fixed place in the list: sent by another creator, only online.
  const { order: _order, ...sent } = changed;
  assert.deepEqual(await run(withGuide(sent)), { changed: [], skipped: [], onlyHere: [id] });
  assert.deepEqual(touched(kept, snapshot()), []);
  console.log('guias publicados de volta para content/: OK');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
