// Usage: npm run icons:castles
import fs from 'node:fs';
import path from 'node:path';
import { downloadImage } from './lib/safe-download.mjs';

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'renderer', 'public', 'art', 'castles');
const UA = 'Mozilla/5.0 (compatible; guia-do-exilado-import; +https://github.com/zahduk/guia-do-exilado)';
const HOSTS = ['web.poecdn.com'];
const MAX_BYTES = 5 * 1024 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CONQ = 'https://web.poecdn.com/protected/image/poe2/announcements/conquerors/';
const FILES = [
  ['factions.webp', CONQ + 'Panel16_thumb.webp?key=weQYqv12Lu9LPSDAOZzObA'],
];

fs.mkdirSync(outDir, { recursive: true });
const force = process.argv.includes('--force');
let failed = 0;
for (const [name, url] of FILES) {
  const dest = path.join(outDir, name);
  if (!force && fs.existsSync(dest) && fs.statSync(dest).size > 100) {
    console.log('já existe', name);
    continue;
  }
  try {
    const buf = await downloadImage(url, { hosts: HOSTS, headers: { 'User-Agent': UA } });
    if (buf.length < 100 || buf.length > MAX_BYTES) throw new Error(`tamanho estranho (${buf.length} bytes)`);
    fs.writeFileSync(dest, buf);
    console.log('ok  ', name, `${Math.round(buf.length / 1024)} KB`);
    await sleep(800);
  } catch (e) {
    failed++;
    console.log('FALHOU', name, e.message);
  }
}
process.exit(failed ? 1 : 0);
