// Usage: npm run gems:names, or node dataParser/import-gem-names-pt.mjs [--html <folder with us_<Page>.html and pt_<Page>.html>]
import fs from 'node:fs';
import path from 'node:path';
import { withoutAccents } from './lib/gem-names.mjs';

const PAGES = ['Skill_Gems', 'Support_Gems', 'Spirit_Gems', 'Lineage_Supports'];
const UA = { 'User-Agent': 'guia-do-exilado-data-import (github.com/zahduk/guia-do-exilado)' };
const DATA = path.resolve(import.meta.dirname, '..', 'renderer/public/data');
const OUT = path.join(DATA, 'gem-names-pt.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const htmlArg = process.argv.indexOf('--html');
const localDir = htmlArg > 0 ? process.argv[htmlArg + 1] : '';

const decode = (s) =>
  s
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

async function page(lang, name) {
  if (localDir) {
    const file = path.join(localDir, `${lang}_${name}.html`);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  }
  const res = await fetch(`https://poe2db.tw/${lang === 'pt' ? 'br' : lang}/${name}`, { headers: UA });
  await sleep(700);
  return res.ok ? res.text() : null;
}

function gemLinks(html, lang) {
  const out = new Map();
  const re = new RegExp(`<a class="(?:gem_(?:red|green|blue|white)|gemitem)[^"]*"[^>]*href="/${lang}/([^"#?]+)">([^<]{2,80})</a>`, 'g');
  for (const m of html.matchAll(re)) {
    const name = decode(m[2]);
    // "[DNT-UNUSED] ..." are unused gems left in the game files.
    if (name && !name.startsWith('[') && !out.has(m[1])) out.set(m[1], name);
  }
  return out;
}

const gems = {};
for (const name of PAGES) {
  const [us, pt] = [await page('us', name), await page('pt', name)];
  // A missing page would drop its gems from the shipped file: keep the old file.
  if (!us || !pt) {
    console.error('falhou', name, '- nada foi gravado');
    process.exit(1);
  }
  const en = gemLinks(us, 'us');
  const ptNames = gemLinks(pt, 'br');
  let n = 0;
  for (const [slug, enName] of en) {
    const ptName = ptNames.get(slug);
    if (ptName && !gems[enName]) {
      gems[enName] = ptName;
      n++;
    }
  }
  console.log(name, n, 'gemas');
}

// Gems that left the pages (renamed or removed from the game) keep their old name: imported builds still use them.
const old = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')).gems || {} : {};
const all = { ...old, ...gems };
// The catalog and the builds come from PoB2, which writes these without the accent.
for (const [en, pt] of Object.entries(all)) all[withoutAccents(en)] ??= pt;

// Gems the lists leave out (from ascendancies, items and passives) have a page of their own.
const titleOf = (html) => decode(/<meta property="og:title" content="([^"]+)"/.exec(html ?? '')?.[1] ?? '');
const catalog = Object.keys(JSON.parse(fs.readFileSync(path.join(DATA, 'gem-catalog.json'), 'utf8')).gems);
for (const en of catalog.filter((name) => !all[name] && !all[name.replace(/ [IV]+$/, '')] && !name.includes('{'))) {
  const slug = encodeURIComponent(en.replace(/'/g, '').replace(/ /g, '_'));
  if (titleOf(await page('us', slug)) !== en) continue;
  const pt = titleOf(await page('pt', slug));
  if (pt && pt !== en) all[en] = pt;
  console.log(en, '→', pt || 'sem nome');
}

const sorted = Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)));
const out = {
  _source: 'Nomes das gemas em português extraídos de poe2db.tw (/us/ e /br/), que por sua vez vêm dos dados do jogo.',
  gems: sorted,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
console.log('total', Object.keys(sorted).length, '→', path.relative(process.cwd(), OUT));
