// Needs the trade lists the app saved (open one price check before running). Usage: npm run test:stat-match
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { readTradeData } from './fixtures/trade-data.mjs';

registerHooks({
  resolve: (spec, ctx, next) => (spec.startsWith('./') && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { parseItem } = await import('../renderer/src/parser/item-parser.ts');
const { statCandidates, findStat, tradeKey } = await import('../renderer/src/web/price-check/trade/stat-match.ts');
const { typesFor, lineText } = await import('../renderer/src/web/price-check/filters/util.ts');

const root = path.resolve(import.meta.dirname, '..');
let errors = 0;
let checked = 0;
const same = (got, want, msg) => {
  checked++;
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    errors++;
    console.log(`ERRO: ${msg}: ${JSON.stringify(got)} != ${JSON.stringify(want)}`);
  }
};

// --- Without the site lists: line reading and the candidate keys ---
const ring = parseItem(fs.readFileSync(path.join(root, 'scripts', 'fixtures', 'items', 'breach-ring.txt'), 'utf8'));
const quality = ring.mods.find((m) => m.kind === 'implicit').lines[0];
same([lineText(quality), quality.find((p) => p.value !== undefined)?.max], ['Maximum Quality is 50%', 40], '"50(40)%" vira valor 50 com base 40');
const keys = (t) => statCandidates(t).map((c) => c.key);
same(keys('10% increased Weapon Damage per 10 Strength').includes('#% increased weapon damage per 10 strength'), true, 'número fixo "per 10"');
same(statCandidates('50% reduced Projectile Range').find((c) => c.key === '#% increased projectile range')?.values, [-50], 'reduced vira increased negativo');
same(statCandidates('Bow Attacks fire an additional Arrow').find((c) => c.key === 'bow attacks fire # additional arrows')?.values, [1], '"an additional Arrow" = 1');
same(keys('+34 to Strength')[0], '# to strength', 'forma normal primeiro');

// --- With the site lists: every line of the real items is found ---
const siteData = readTradeData('en');
if (!siteData) {
  console.log('Sem as listas do trade em scripts/fixtures/trade: parte com o site pulada (rode npm run fixtures:trade).');
} else {
  const index = new Map();
  for (const g of siteData.stats) {
    for (const e of g.entries) {
      const k = tradeKey(e.text);
      if (!index.has(k)) index.set(k, new Map());
      if (!index.get(k).has(g.id)) index.get(k).set(g.id, { id: e.id, text: e.text });
    }
  }
  const match = (text, types) => {
    for (const c of statCandidates(text)) {
      const hit = findStat(index, c.key, types);
      if (hit) return { id: hit.id, values: c.values };
    }
    return null;
  };
  const dir = path.join(root, 'scripts', 'fixtures', 'items');
  for (const file of fs.readdirSync(dir)) {
    const item = parseItem(fs.readFileSync(path.join(dir, file), 'utf8'));
    for (const mod of item.mods) {
      // Tablet implicits ("Adds a Mirror of Delirium to a Map" + uses) come with the base: the price check turns
      // the uses into a pseudo stat and never looks the lines up one by one (test-price-filters covers it).
      if (/^Tablets?$/.test(item.itemClass) && mod.kind === 'implicit') continue;
      for (const parts of mod.lines) {
        const text = lineText(parts);
        checked++;
        if (!match(text, typesFor(mod))) {
          errors++;
          console.log(`ERRO: ${file}: linha não reconhecida "${text}"`);
        }
      }
    }
  }
  same(match('10% increased Weapon Damage per 10 Strength', ['explicit']), { id: 'explicit.stat_1791136590', values: [10] }, 'Pillar: id e valor');
  same(match('50% reduced Projectile Range', ['implicit']), { id: 'implicit.stat_3398402065', values: [-50] }, 'arco: id e valor negativo');
  same(match('When you kill a Rare monster, you gain its Modifiers for 60 seconds', ['explicit'])?.id, 'explicit.stat_2913235441', 'Headhunter');
}

if (errors) {
  console.log(`${errors} erro(s) em ${checked} conferências`);
  process.exit(1);
}
console.log(`mods no site: ${checked} conferências OK`);
