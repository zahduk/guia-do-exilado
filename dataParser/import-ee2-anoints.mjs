// Usage: node dataParser/import-ee2-anoints.mjs "<data folder with en/items.ndjson>" (names and icons of the oils; the recipes come from instills.json)
import fs from 'node:fs';
import path from 'node:path';
import { anointMap } from './lib/anoint-map.mjs';

const src = process.argv[2];
if (!src) throw new Error('Informe a pasta data do Exiled-Exchange-2 (com en/items.ndjson)');
// Fixed order: the number in "oils" is the index in this list.
const OILS = ['diluted-liquid-ire', 'diluted-liquid-guilt', 'diluted-liquid-greed', 'liquid-paranoia', 'liquid-envy', 'liquid-disgust', 'liquid-despair', 'concentrated-liquid-fear', 'concentrated-liquid-suffering', 'concentrated-liquid-isolation', 'potent-liquid-melancholy', 'potent-liquid-ferocity', 'potent-liquid-contempt'];
const read = (lang, f) => fs.readFileSync(path.join(src, lang, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

const items = read('en', 'items.ndjson');
const byTag = new Map(items.filter((i) => i.tradeTag).map((i) => [i.tradeTag, i]));
const names = {};
for (const lang of ['en', 'pt']) {
  if (!fs.existsSync(path.join(src, lang, 'items.ndjson'))) continue;
  const byRef = new Map(read(lang, 'items.ndjson').map((i) => [i.refName, i.name]));
  names[lang] = OILS.map((t) => byRef.get(byTag.get(t)?.refName) ?? byTag.get(t)?.name ?? t);
}
const oils = OILS.map((id, i) => ({
  id,
  en: names.en[i],
  pt: names.pt?.[i] ?? names.en[i],
  icon: typeof byTag.get(id)?.icon === 'string' && byTag.get(id).icon.startsWith('https://web.poecdn.com/') ? byTag.get(id).icon : '',
}));
const dir = path.join('renderer', 'public', 'data');
const map = anointMap(JSON.parse(fs.readFileSync(path.join(dir, 'instills.json'), 'utf8')).recipes, oils);
const dest = path.join(dir, 'anoints.json');
fs.writeFileSync(dest, JSON.stringify({ oils, map }));
console.log(Object.keys(map).length, 'unções,', oils.length, 'óleos ->', dest, (fs.statSync(dest).size / 1024).toFixed(0) + ' KB');
