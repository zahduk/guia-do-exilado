// Usage: npm run icons:uniques (poe2db unique list cached in dataParser/.cache-poe2db/; pictures already saved are skipped)
import fs from 'node:fs';
import path from 'node:path';
import { checkHost, downloadImage } from './lib/safe-download.mjs';

const root = path.resolve(import.meta.dirname, '..');
const cacheDir = path.join(import.meta.dirname, '.cache-poe2db');
const imgDir = path.join(root, 'renderer', 'public', 'icons', 'uniques');
const out = path.join(root, 'renderer', 'public', 'data', 'unique-icons.json');
const UA = 'Mozilla/5.0 (compatible; guia-do-exilado-import; +https://github.com/zahduk/guia-do-exilado)';
const PAUSE_MS = 150;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function page(slug) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const file = path.join(cacheDir, `us_${slug}.html`);
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  const res = await fetch(`https://poe2db.tw/us/${slug}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`us/${slug}: HTTP ${res.status}`);
  const html = await res.text();
  fs.writeFileSync(file, html);
  return html;
}

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const text = (s) =>
  String(s ?? '')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENT[m])
    .replace(/\s+/g, ' ')
    .trim();

// One card per unique: the picture link, then the name.
function uniques(html) {
  return html
    .split('<div class="flex-shrink-0">')
    .slice(1)
    .map((card) => ({
      name: text(/<span class="uniqueName">([^<]+)<\/span>/.exec(card)?.[1] ?? ''),
      img: /<a class="UniqueItems UniqueItem"[^>]*><img[^>]*src="([^"]+)"/.exec(card)?.[1] ?? '',
    }))
    .filter((u) => u.name && u.img);
}

const IMAGE_HOSTS = ['poe2db.tw'];
const IMAGE_FILE = /^[A-Za-z0-9_-]+\.(webp|png)$/;
// Folder names go into the file name: two uniques can share a picture name in different folders.
function fileOf(url) {
  const rel = new URL(url).pathname.replace(/^\/image\/Art\/2DItems\//i, '');
  return rel.replace(/\/Uniques?\//gi, '/').replace(/\//g, '_').replace(/[^A-Za-z0-9._-]/g, '_');
}
async function localImage(url) {
  checkHost(url, IMAGE_HOSTS); // also for a file saved before
  const file = fileOf(url);
  if (!IMAGE_FILE.test(file)) throw new Error('arquivo que não é imagem: ' + file);
  const dest = path.join(imgDir, file);
  let added = 0;
  if (!fs.existsSync(dest) || fs.statSync(dest).size < 100) {
    fs.mkdirSync(imgDir, { recursive: true });
    await sleep(PAUSE_MS);
    const buf = await downloadImage(url, { hosts: IMAGE_HOSTS, headers: { 'User-Agent': UA } });
    fs.writeFileSync(dest, buf);
    added = buf.length;
  }
  return { img: 'icons/uniques/' + file, added };
}

const old = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')).names ?? {} : {};
const names = { ...old };
let bytes = 0;
let files = 0;
const list = uniques(await page('Unique_item'));
if (!list.length) {
  console.log('ERRO: nenhum único encontrado');
  process.exit(1);
}
for (const u of new Map(list.map((x) => [x.name.toLowerCase(), x])).values()) {
  try {
    const { img, added } = await localImage(u.img);
    names[u.name.toLowerCase()] = img;
    bytes += added;
    if (added) files++;
  } catch (e) {
    console.log(`  sem imagem ${u.name}: ${e.message}`);
  }
}

const sorted = Object.fromEntries(
  Object.entries(names)
    .filter(([, img]) => fs.existsSync(path.join(root, 'renderer', 'public', img)))
    .sort(([a], [b]) => a.localeCompare(b)),
);
fs.writeFileSync(out, JSON.stringify({ generated: new Date().toISOString().slice(0, 10), names: sorted }) + '\n');
console.log(`unique-icons.json: ${Object.keys(sorted).length} únicos, ${files} imagens novas (${(bytes / 1024).toFixed(0)} KB)`);
