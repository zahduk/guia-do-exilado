// Image download guard of the dataParser scripts (no network: fetch is faked).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkHost, isImage, downloadImage } from '../dataParser/lib/safe-download.mjs';
import { checkRegexData } from '../dataParser/import-poe2db-regex.mjs';
import { addAugmentRules, addSkillTags, bases, checkCraftData, implicitPt, modRow, withPobLevel } from '../dataParser/import-poe2db-craft.mjs';

const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const HTML = Buffer.from('<!doctype html><html>nope</html>');
const HOSTS = ['web.poecdn.com', 'poe2db.tw'];

const fakeFetch = (body, finalUrl, status = 200) => {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    return { ok: status === 200, status, url: finalUrl ?? url, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) };
  };
  fn.calls = calls;
  return fn;
};

let n = 0;
const test = async (name, fn) => {
  await fn();
  n++;
  console.log('ok', name);
};

await test('accepts allowed hosts and subdomains', () => {
  checkHost('https://web.poecdn.com/gen/image/a.png', HOSTS);
  checkHost('https://cdn.poe2db.tw/image/a.webp', HOSTS);
});
await test('refuses a host outside the list', () => assert.throws(() => checkHost('https://evil.example/a.png', HOSTS)));
await test('refuses http', () => assert.throws(() => checkHost('http://web.poecdn.com/a.png', HOSTS)));
await test('refuses a look-alike suffix', () => assert.throws(() => checkHost('https://notpoe2db.tw/a.webp', HOSTS)));
await test('refuses "https://web.poecdn.com" + ".evil.com/x"', () => assert.throws(() => checkHost('https://web.poecdn.com' + '.evil.com/x', HOSTS)));
await test('recognizes webp and png only', () => {
  assert.equal(isImage(WEBP), true);
  assert.equal(isImage(PNG), true);
  assert.equal(isImage(HTML), false);
  assert.equal(isImage(Buffer.alloc(0)), false);
});
await test('downloads a real image', async () => {
  const buf = await downloadImage('https://cdn.poe2db.tw/a.webp', { hosts: HOSTS, fetchImpl: fakeFetch(WEBP) });
  assert.ok(buf.equals(WEBP));
});
await test('never asks a host outside the list', async () => {
  const f = fakeFetch(WEBP);
  await assert.rejects(downloadImage('https://evil.example/a.webp', { hosts: HOSTS, fetchImpl: f }));
  assert.equal(f.calls.length, 0);
});
await test('refuses a redirect to another host', async () => {
  await assert.rejects(downloadImage('https://cdn.poe2db.tw/a.webp', { hosts: HOSTS, fetchImpl: fakeFetch(WEBP, 'https://evil.example/a.webp') }), /fora dos sites/);
});
await test('refuses bytes that are not webp/png', async () => {
  await assert.rejects(downloadImage('https://cdn.poe2db.tw/a.webp', { hosts: HOSTS, fetchImpl: fakeFetch(HTML) }), /não é imagem/);
});
await test('refuses an HTTP error', async () => {
  await assert.rejects(downloadImage('https://cdn.poe2db.tw/a.webp', { hosts: HOSTS, fetchImpl: fakeFetch(WEBP, undefined, 404) }), /HTTP 404/);
});
await test('regex importer never saves an empty read', () => {
  const ok = { bases: [{ en: 'Ring' }], mods: [{ en: ['x'] }] };
  checkRegexData('rings', ok);
  assert.throws(() => checkRegexData('rings', { ...ok, mods: [] }), /no mods/);
  assert.throws(() => checkRegexData('rings', { ...ok, bases: [] }), /no bases/);
  // Claws: every base left out on purpose (not on the trade site).
  checkRegexData('claws', { ...ok, bases: [] }, { noBases: true });
  assert.throws(() => checkRegexData('claws', { bases: [], mods: [] }, { noBases: true }), /no mods/);
});
await test('craft importer never saves an empty read', () => {
  const ok = { slug: 'Rings', bases: [{ name: 'Ring' }], mods: [{ en: 'x' }] };
  checkCraftData(ok);
  assert.throws(() => checkCraftData({ ...ok, mods: [] }), /nenhum modificador/);
  assert.throws(() => checkCraftData({ ...ok, bases: [] }), /nenhuma base/);
});
// The scripts save relative to where they are (or run): a copy in a temporary folder never touches the real files.
const inCopy = (script, files, ...args) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-import-'));
  const at = (f) => path.join(dir, f);
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(at(f)), { recursive: true });
    fs.writeFileSync(at(f), text);
  }
  fs.mkdirSync(at('dataParser'));
  fs.copyFileSync(new URL(`../dataParser/${script}`, import.meta.url), at(`dataParser/${script}`));
  const { status, stderr } = spawnSync(process.execPath, [at(`dataParser/${script}`), ...args.map(at)], { cwd: dir, encoding: 'utf8' });
  const saved = Object.fromEntries(Object.keys(files).map((f) => [f, fs.readFileSync(at(f), 'utf8')]));
  fs.rmSync(dir, { recursive: true, force: true });
  return { status, stderr, saved };
};
await test('area importer never saves an act without areas', () => {
  const list = 'source/data/english/[leveltracker] areas 2.json';
  const out = 'renderer/public/data/areas.json';
  const read = (acts) => inCopy('import-exileui-data.mjs', { [list]: JSON.stringify(acts), [out]: '{"areas":[]}' }, 'source');
  const acts = [1, 2, 3, 4, 5, 6, 8].map((act) => [{ id: `G${act}_1`, name: 'the riverbank', lvl: 1 }]);
  const ok = read(acts);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(JSON.parse(ok.saved[out]).areas.length, 7);
  const empty = read(acts.map((areas, i) => (i === 3 ? [] : areas)));
  assert.match(empty.stderr, /ato sem nenhuma área/);
  assert.equal(empty.saved[out], '{"areas":[]}');
});
await test('EE2 stats importer never saves an empty read', () => {
  const files = { 'renderer/src/web/price-check/trade/fixed-stats.ts': 'old 1', 'renderer/src/web/price-check/trade/stat-wordings.ts': 'old 2' };
  const empty = inCopy('import-ee2-fixed-stats.mjs', { ...files, 'stats.ndjson': '', 'site.json': '{"stats":[]}' }, 'stats.ndjson', 'site.json');
  assert.match(empty.stderr, /fonte incompleta \(0 textos fixos/);
  for (const [f, text] of Object.entries(files)) assert.equal(empty.saved[f], text);
});
const tab = (id, name, prop, req) =>
  `<div id="${id}" class="tab-pane fade"><div class="flex-shrink-0"><a class="whiteitem" href="X"><img src="/a/Bow01.webp"></a></div><div class="flex-grow-1 ms-2"><a class="whiteitem" href="X">${name}</a><div><div class="property">${prop}</div><div class="requirements">${req}</div></div></div></div>`;
await test('craft importer reads the bases of a page in any language', () => {
  const read = (html) => bases(html).map((b) => [b.name, b.props[0]]);
  assert.deepEqual(read(tab('BowsItem', 'Crude Bow', 'Physical Damage: 6.5-9.9', 'Requires: Level 5')), [['Crude Bow', 'Physical Damage: 6-9']]);
  assert.deepEqual(read(tab('AnéisItem', 'Arco Rudimentar', 'Dano Físico: 6-9', 'Requer: Nível 5')), [['Arco Rudimentar', 'Dano Físico: 6-9']]);
});
await test('craft importer takes the required level from PoB2 only for the same base', () => {
  const base = { name: 'Volant Quiver', lvl: 58, req: 'Requires: Level 58', ptReq: 'Requer: Nível 58', implicit: ['Swift'] };
  const pob = (list) => new Map([['Volant Quiver', list]]);
  const at = (lvl, attrs = '0,0,0', implicit = 'Swift') => ({ lvl, attrs, implicit });
  assert.deepEqual([withPobLevel(base, pob([at(60)]))].map((b) => [b.lvl, b.req, b.ptReq])[0], [60, 'Requires: Level 60', 'Requer: Nível 60']);
  assert.equal(withPobLevel(base, pob([at(60, '10,0,0')])).lvl, 58);
  assert.equal(withPobLevel(base, pob([at(60), at(40, '0,0,0', 'Other')])).lvl, 60);
  assert.equal(withPobLevel(base, pob([at(60, '0,0,0', 'A'), at(40, '0,0,0', 'B')])).lvl, 58);
  const low = withPobLevel({ ...base, req: 'Requires: Level 4, 9 Str', ptReq: 'Requer: Nível 4, 9 For' }, pob([at(0, '9,0,0')]));
  assert.deepEqual([low.lvl, low.req, low.ptReq], [0, 'Requires: 9 Str', 'Requer: 9 For']);
});
await test('craft importer adds the granted skill the Portuguese page leaves out', () => {
  assert.deepEqual(implicitPt(['Grants Skill: Parry'], []), ['Concede Habilidade: Aparar']);
  assert.deepEqual(implicitPt(['Grants Skill: Spear Throw'], ['Concede Habilidade: Arremessar Lança']), ['Concede Habilidade: Arremessar Lança']);
});
await test('craft importer keeps an Abyss modifier PoE2DB gives no weight for', () => {
  const row = { ModFamilyList: ['AbyssRadiusJewelMod'], ModGenerationTypeID: '2', Level: '1', Name: 'of the Lightless', str: '1% increased maximum Mana' };
  assert.equal(modRow(row, null, 'desecrated').w, 1);
  assert.equal(modRow({ ...row, DropChance: '250' }, null, 'desecrated').w, 250);
});
await test('craft importer drops the stray minus of a range', () => {
  const row = (str) => ({ ModFamilyList: ['CurseDuration'], ModGenerationTypeID: '2', Level: '65', DropChance: '1', Name: 'of Blood', str });
  const out = modRow(row('Curse Skills have (30—-50)% reduced Skill Effect Duration'), row('Duração reduzida em (30—-50)%'), 'source');
  assert.deepEqual([out.en, out.pt], ['Curse Skills have (30—50)% reduced Skill Effect Duration', 'Duração reduzida em (30—50)%']);
  assert.equal(modRow(row('(-20—-10)% to Cold Resistance'), null, 'source').en, '(-20—-10)% to Cold Resistance');
});
await test('craft importer writes the text of the stats PoE2DB only names', () => {
  const row = (str) => ({ ModFamilyList: ['AbyssJewelMod'], ModGenerationTypeID: '1', Level: '1', DropChance: '1', Name: 'Lightless', str });
  const out = modRow(row('Minions have (4—8)% increased maximum Life<br>minion area of effect +% [3,6]'), row('Vida máxima dos lacaios aumentada em (4—8)%<br>minion area of effect +% [3,6]'), 'desecrated');
  assert.deepEqual([out.en, out.pt], ['Minions have (4—8)% increased maximum Life\nMinions have (3—6)% increased Area of Effect', 'Vida máxima dos lacaios aumentada em (4—8)%\nLacaios têm a área de efeito aumentada em (3—6)%']);
  const targe = tab('TargesItem', 'Runeforged Soaring Targe', 'Block chance: 25%', 'Requires: Level 75').replace('<div class="requirements">', '<div class="implicitMod">Maintain Ready Stance when you Parry<br>parry cant dash [1]<br>local weapon implicit hidden % base damage is fire [35]</div>$&');
  assert.deepEqual(bases(targe)[0].implicit, ['Maintain Ready Stance when you Parry', 'local weapon implicit hidden % base damage is fire [35]']);
});
await test('craft importer reads from PoB2 which modifiers a wand cannot get', () => {
  const wand = () => ({ slug: 'Wands', kind: 'wand', bases: [{ name: 'Withered Wand' }, { name: 'Attuned Wand' }], mods: [{ gen: 2, lvl: 5, name: { en: 'of Coals' } }, { gen: 1, lvl: 1, name: { en: 'Beryl' } }] });
  const reqs = new Map([['Withered Wand', [{ tags: ['chaos_implicit_skill', 'no_fire_spell_mods', 'onehand', 'wand'] }]], ['Attuned Wand', [{ tags: ['wand'] }]]]);
  const mods = [
    { gen: 2, name: 'of Coals', lvl: 5, keys: ['focus', 'no_fire_spell_mods', 'wand', 'no_cold_spell_mods', 'default'], weights: [0, 0, 500, 0, 0], tags: ['no_cold_spell_mods', 'other'] },
    { gen: 1, name: 'Beryl', lvl: 1, keys: ['wand', 'default'], weights: [1000, 0] },
    { gen: 1, name: 'Beryl', lvl: 1, keys: ['ring', 'default'], weights: [1000, 0] },
  ];
  const data = wand();
  addSkillTags(data, reqs, mods);
  assert.deepEqual(data.bases.map((b) => b.no), [['chaos_implicit_skill', 'no_fire_spell_mods'], undefined]);
  assert.deepEqual(data.mods.map((m) => m.no), [['no_fire_spell_mods'], undefined], 'só as etiquetas antes da classe valem');
  assert.deepEqual(data.mods.map((m) => m.adds), [['no_cold_spell_mods'], undefined]);
  assert.throws(() => addSkillTags(wand(), reqs, mods.slice(1)), /of Coals \(nível 5\) aparece 0 vezes/);
});
await test('craft importer reads from PoB2 which augments are limited or socket-bound', () => {
  const rune = (en) => ({ name: { en }, fam: 'x' });
  const data = { slug: 'Rings', sockets: ['Desert Rune', 'Soul Core of Tzamoto', 'Legacy of Mjölner', 'Passion of Aldur'].map(rune) };
  addAugmentRules(data, `return {
\t["Desert Rune"] = {
\t\t["armour"] = {
\t\t\t\ttype = "Rune",
\t\t},
\t},
\t["Soul Core of Tzamoto"] = {
\t\t["armour"] = {
\t\t\t\tlimit = 1,
\t\t},
\t},
\t["Legacy of Mjolner"] = {
\t\t["one hand mace"] = {
\t\t\t\tlimit = 1,
\t\t\t\tlimitId = "AldursLegacyLimit1",
\t\t\t\tisSocketBound = true,
\t\t},
\t},
\t["Passion of Aldur"] = {
\t\t["armour"] = {
\t\t\t\tisSocketBound = true,
\t\t},
\t},
}`);
  assert.deepEqual(data.sockets.map((s) => [s.limit, s.bound]), [[undefined, undefined], ['Soul Core of Tzamoto', undefined], ['AldursLegacyLimit1', true], [undefined, true]]);
});
await test('boss importer finds the names with a title, and knows every one the guide names', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-bosses-'));
  const file = path.join(dir, 'renderer/public/data/names-pt.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ monsters: { 'The Crowbell': 'O Sinorvo', Balbala: 'Balbala' } }));
  // PoE2DB answers 404 to an address with a plain comma.
  const site = `globalThis.setTimeout = (fn) => queueMicrotask(fn);
    globalThis.fetch = async (url) => ({ ok: !url.includes(','), text: async () => '<title>' + (url.includes('Yama') ? 'Yama_the_White' : 'pt ' + decodeURIComponent(url.split('/').pop()).replace(/_/g, ' ')) + ' - PoE2DB</title>' });`;
  try {
    const run = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(site), path.resolve('dataParser/import-boss-names.mjs')], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const { monsters } = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(monsters['Rudja, the Dread Engineer'], 'pt Rudja, the Dread Engineer');
    assert.equal(monsters['Balbala, the Traitor'], 'pt Balbala, the Traitor');
    assert.equal(monsters['The Crowbell'], 'O Sinorvo', 'a name already there stays');
    assert.equal(monsters['Yama the White'], undefined, 'a page without a translation has its address as the title');
    const guide = JSON.parse(fs.readFileSync('renderer/public/data/guide.json', 'utf8'));
    const titled = guide.acts.flatMap((a) => a.steps).filter((s) => s.kind === 'boss').flatMap((s) => s.title.match(/[A-Z]\w+, (?:the )?[A-Z]\w+(?: (?:of |the )*[A-Z]\w+)*/g) ?? []);
    assert.ok(titled.length > 10);
    assert.deepEqual(titled.filter((name) => !Object.keys(monsters).some((k) => k.endsWith(name))), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
await test('import scripts check every picture before saving it', () => {
  const dir = new URL('../dataParser/', import.meta.url);
  const raw = fs.readdirSync(dir).filter((f) => /\.mjs$/.test(f) && /\.arrayBuffer\(/.test(fs.readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(raw, [], 'use downloadImage() from lib/safe-download.mjs');
});
console.log(`${n} testes ok`);
