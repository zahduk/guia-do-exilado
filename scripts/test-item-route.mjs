// Usage: npm run test:items
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { routeItem } = require('../main/src/app/item-route.cjs');

const root = path.resolve(import.meta.dirname, '..');
let errors = 0;
let checked = 0;
const ok = (cond, msg) => {
  checked++;
  if (!cond && ++errors <= 30) console.log('ERRO: ' + msg);
};
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

const fixture = fs.readFileSync(path.join(root, 'scripts/fixtures/itens-gemas-emocoes-reliquias.txt'), 'utf8');
const blocks = fixture.split(/^=====\s*$/m).map((b) => b.trim()).filter(Boolean);

const expected = [
  { kind: 'gem', lang: 'en', name: 'Ball Lightning', support: false, level: 21, quality: 20, corrupted: true },
  { kind: 'gem', lang: 'en', name: 'Shock Conduction', support: true },
  { kind: 'uncutGem', lang: 'en', type: 'spirit', level: 18 },
  { kind: 'uncutGem', lang: 'en', type: 'skill', level: 17 },
  { kind: null, lang: 'en' },
  { kind: null, lang: 'en' },
  { kind: null, lang: 'en' },
  { kind: null, lang: 'en' },
  { kind: null, lang: 'en' },
  { kind: null, lang: 'en' },
  { kind: null, lang: 'en' },
  { kind: 'uncutGem', lang: 'en', type: 'support', level: 5 },
  { kind: null, lang: 'pt' },
  { kind: 'uncutGem', lang: 'pt', type: 'support', level: 5 },
  { kind: 'uncutGem', lang: 'pt', type: 'skill', level: 1 },
  { kind: 'uncutGem', lang: 'pt', type: 'spirit', level: 12 },
  { kind: null, lang: 'pt' },
  { kind: null, lang: 'pt' },
];

same(blocks.length, expected.length, 'número de blocos do fixture');
blocks.forEach((text, i) => {
  const got = routeItem(text);
  const want = expected[i] || {};
  const label = `bloco ${i + 1} (${text.split('\n')[2] || ''})`;
  for (const [k, v] of Object.entries(want)) same(got[k], v, `${label}.${k}`);
  same(routeItem(text.replace(/\n/g, '\r\n')), got, `${label} com CRLF`);
});

same(routeItem('').kind, null, 'texto vazio');
same(routeItem('qualquer texto\ncopiado').kind, null, 'texto que não é item');
same(routeItem('Item Class: Stackable Currency\nRarity: Currency\nExalted Orb\n--------\nStack Size: 3/20').kind, null, 'moeda comum');
same(routeItem('Item Class: Rings\nRarity: Rare\nLiquid Band\nRuby Ring').kind, null, 'anel com "Liquid" no nome');

if (errors) {
  console.log(`\n${errors} de ${checked} conferências falharam.`);
  process.exit(1);
}
console.log(`itens especiais: ${blocks.length} textos do jogo, ${checked} conferências OK`);
