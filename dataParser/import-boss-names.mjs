// Usage: node dataParser/import-boss-names.mjs
import fs from 'node:fs';
import path from 'node:path';

const UA = { 'User-Agent': 'guia-do-exilado-data-import (github.com/zahduk/guia-do-exilado)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const BOSSES = [
  'The Bloated Miller', 'Beira of the Rotten Pack', 'The Devourer', 'The Brambleghast', 'The Rust King', 'The Rotten Druid',
  'Asinia, the Praetor\'s Consort', 'Draven, the Eternal Praetor', 'Lachlann of Endless Lament', 'The Crowbell',
  'The King in the Mists', 'The Executioner', 'Candlemass, the Living Rite', 'Count Geonor', 'Rathbreaker',
  'Rudja, the Dread Engineer', 'Balbala, the Traitor', 'Jamanra, the Risen King', 'Jamanra, the Abomination',
  'Kabala, Constrictor Queen', 'Azarian, the Forsaken Son', 'Iktab, the Deathlord', 'Ekbab, Ancient Steed',
  'Zalmarath, the Colossus', 'Tor Gul, the Defiler', 'Mighty Silverfist', 'Xyclucian, the Chimera',
  'Blackjaw, the Remnant', 'Zicoatl, Warden of the Core', 'Ignagduk, the Bog Witch', 'The Queen of Filth',
  'Ketzuli, High Priest of the Sun', 'Viper Napuatzi', 'Doryani\'s Triumph', 'Mektul, the Forgemaster', 'Rootdredge',
  'Krutog, Lord of Kin', 'Captain Hartlin', 'Omniphobia, Fear Manifest', 'Diamora, Song of Death', 'The Great White One',
  'The Prisoner', 'Scourge of the Skies', 'Yama the White', 'Torvian, Hand of the Saviour',
  'Benedictus, First Herald of Utopia', 'Tavakai, the Chieftain', 'Odyg, the Watch Sergeant',
  'Ursea, Matron of the Slumborn', 'The Vermin Lord', 'The Profane Colossus', 'Thrax, Cyclops of Trarthus',
  'Phanos, Last Disciple of Auria', 'Caelus, Blighted Knight', 'Armando, the Showman', 'Siro, the Tortured Beast',
  'Paulius, Protector of the Nine', 'Nero, Pontifex of Utopia', 'Magnus, Gavel of the Saviour', 'Lumerius, the Saviour',
  'Asala, the Divine Sekhema', 'Doryani, the Prodigium', 'Tavakai, the Ngakuramakoi', 'Oriana, the Fractured', 'The Beast',
];

const file = path.resolve('renderer/public/data/names-pt.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
data.monsters = data.monsters || {};
// The comma of a title stays encoded: PoE2DB answers 404 to a plain one.
const slug = (s) => encodeURIComponent(s.replace(/ /g, '_')).replace(/%27/g, "'");
for (const b of BOSSES) {
  if (data.monsters[b]) continue;
  const short = b.split(',')[0];
  for (const cand of [b, short, 'The ' + short, short.replace(/^The /, '')]) {
    const res = await fetch('https://poe2db.tw/br/' + slug(cand), { headers: UA });
    await sleep(450);
    if (!res.ok) continue;
    const m = /<title>([^<]+?) - PoE2DB/.exec(await res.text());
    // A page without a translation repeats the address as its title.
    if (!m || m[1].includes('_')) continue;
    const pt = m[1].replace(/&#0?39;/g, "'").replace(/&amp;/g, '&').trim();
    data.monsters[cand === b ? b : short] = pt;
    break;
  }
}
fs.writeFileSync(file, JSON.stringify(data, null, 1) + '\n');
for (const b of BOSSES) {
  const k = data.monsters[b] ? b : b.split(',')[0];
  console.log(b, '→', data.monsters[k] ?? '(sem tradução)');
}
