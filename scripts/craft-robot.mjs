// Crafts real items with the simulator's engine and shows how much each one costs.
// Usage: node scripts/craft-robot.mjs            (every item of the list)
//        node scripts/craft-robot.mjs Emerald    (only the bases whose name contains it)
import fs from 'node:fs';
import path from 'node:path';
import { craftReport } from './craft-robot/report.mjs';

const read = (f) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', f), 'utf8'));
const prices = read('craft-robot-prices.json');
const items = read('craft-robot-items.json').filter((i) => i.base.toLowerCase().includes((process.argv[2] ?? '').toLowerCase()));
const div = (x) => (x / prices['divine orb']).toFixed(1) + ' div';

for (const item of items) {
  const r = craftReport(item, prices);
  console.log(`\n${item.base} (iLvl ${item.ilvl})\n  ${item.mods.map((m) => m.en.replace(/\n/g, ' / ')).join('\n  ')}`);
  if (!r.ok) console.log('  sem rota');
  else if (!r.made) console.log(`  previsto ${div(r.plan)}; nenhum pronto no tempo dado`);
  else console.log(`  previsto ${div(r.plan)}, real ${div(r.mean)} em ${r.made} itens, azar ${div(r.badDay)}, chance por base ${((100 * r.made) / r.bases).toFixed(2)}%\n  ${[...r.notes, ...r.route].join(' → ')}`);
}
