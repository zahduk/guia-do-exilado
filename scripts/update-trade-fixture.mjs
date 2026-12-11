// Refreshes the trade-site lists the tests use (same format the app saves in price-data), gzipped in
// scripts/fixtures/trade/. Run after a game patch changes the stats: npm run fixtures:trade
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT = path.resolve(import.meta.dirname, 'fixtures', 'trade');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 GuiaDoExilado/tests';
const SITES = [
  ['en', 'https://www.pathofexile.com'],
  ['pt', 'https://br.pathofexile.com'],
];

async function get(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return (await res.json()).result;
}

fs.mkdirSync(OUT, { recursive: true });
for (const [lang, base] of SITES) {
  const [stats, items, stat] = await Promise.all(['stats', 'items', 'static'].map((p) => get(`${base}/api/trade2/data/${p}`)));
  const data = { stats, items, static: stat };
  const file = path.join(OUT, `trade-data-${lang}.json.gz`);
  fs.writeFileSync(file, zlib.gzipSync(JSON.stringify(data), { level: 9 }));
  console.log(`${lang}: ${stats.length} grupos de stats, ${items.length} categorias de itens -> ${path.relative(process.cwd(), file)} (${Math.round(fs.statSync(file).size / 1024)} KB)`);
}
