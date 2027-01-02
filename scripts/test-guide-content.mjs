// Usage: npm run test:guide-content
// The ready-made searches of the guides: each piece of one finds something in the game texts of the kind of item it is about.
// The chapters about the app: the screens and buttons they send the player to exist, with that name.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, collector, installTsHarness } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('textos dos guias');
installTsHarness();
const web = '../renderer/src/web/';
const { PT_BR } = await import(web + 'i18n/pt-BR.ts');
const { EN } = await import(web + 'i18n/en.ts');
const { REGEX_LIBRARY } = await import(web + 'stash-search/regex-library.ts');
const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const LIMIT = 250;

// ---------- Game texts ----------
const REGEX = 'renderer/public/data/regex';
const LANGS = { en: 'pattern', pt: 'patternPt' };
const itemTexts = (files, lang) => files.map((f) => json(`${REGEX}/${f}`)).flatMap((d) => [...d.bases.map((b) => b[lang]), ...d.mods.flatMap((m) => m[lang] ?? []), ...(d.extra?.[lang] ?? [])]);
const CLASSES = { en: ['Item Class: Rings', 'Item Class: Amulets'], pt: ['Classe do Item: Anéis', 'Classe do Item: Amuletos', 'Classe do Item: Bestas'] };
// What a waystone says above its mods.
const TOP = {
  en: ['Waystone Drop Chance: +#%', 'Item Rarity: +#%', 'Pack Size: +#%', 'Monster Rarity: +#%'],
  pt: ['Chance de Obtenção de Pedra-guia: +#%', 'Raridade de Itens: +#%', 'Tamanho de Grupos de Monstros: +#%', 'Raridade de Monstros: +#%'],
};
const files = fs.readdirSync(path.join(ROOT, REGEX));
const { mods } = json('renderer/public/data/map-mods.json');
const texts = Object.fromEntries(
  Object.keys(LANGS).map((lang) => [
    lang,
    {
      tablet: itemTexts(['tablet.json'], lang),
      waystone: [...mods.flatMap((m) => (lang === 'en' ? m.patterns : (m.ptPatterns ?? [])).flat()), ...TOP[lang]],
      gear: [...itemTexts(files.filter((f) => f !== 'tablet.json'), lang), ...CLASSES[lang]],
    },
  ]),
);
// Searches such as "2[5-9]" only find some of the numbers.
const NUMBERS = ['3', '12', '26', '38', '55', '112'];
const withNumber = (line) => NUMBERS.map((n) => line.replace(/#/g, n));

// ---------- Searches ----------
let searches = 0;
for (const id of fs.readdirSync(path.join(ROOT, 'content/guides')))
  for (const b of json(`content/guides/${id}/pt.json`).chapters.flatMap((c) => c.blocks)) {
    if (b.t !== 'code') continue;
    const kind = /tablet/i.test(b.label) ? 'tablet' : /waystone/i.test(b.label) ? 'waystone' : 'gear';
    for (const [lang, field] of Object.entries(LANGS)) {
      const search = b[field];
      if (!search) continue;
      searches++;
      const where = `${id}, "${b.label}" (${lang})`;
      const terms = [...search.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
      ok(terms.length && search === terms.map((t) => `"${t}"`).join(' ') && search.length <= LIMIT, `${where}: ${search} não cabe na busca do jogo`);
      const lines = texts[lang][kind].flatMap(withNumber);
      for (const piece of terms.flatMap((t) => t.replace(/^!/, '').split(/\|(?![^(]*\))/))) {
        const rx = new RegExp(piece, 'i');
        ok(lines.some((l) => rx.test(l)), `${where}: "${piece}" não acha nenhum texto do jogo`);
      }
    }
  }
ok(searches >= 20, `só ${searches} buscas conferidas`);

// ---------- Bow numbers: the ones of the app's own data ----------
{
  const bows = new Map(json('renderer/public/data/craft/Bows.json').bases.map((b) => [b.name, b]));
  const damage = (name) => /Physical Damage: (\d+-\d+)/.exec(bows.get(name).props.join('|'))[1];
  const perSecond = (name) => {
    const [min, max] = damage(name).split('-').map(Number);
    return Math.round(((min + max) / 2) * Number(/Attacks per Second: ([\d.]+)/.exec(bows.get(name).props.join('|'))[1]));
  };
  const guide = 'content/guides/equipamentos-campanha/';
  for (const file of ['pt.json', 'en.json']) {
    const { blocks } = json(guide + file).chapters.find((c) => c.id === 'degraus');
    const { rows } = blocks.find((b) => b.t === 'table');
    const right = rows.map(([, name]) => [bows.get(name).lvl, perSecond(name)]);
    same(rows.map(([level, , hit]) => [Number(level), parseInt(hit, 10)]), right, `arcos da campanha (${file}): nível e dano de cada um na tabela`);
    const chart = fs.readFileSync(path.join(ROOT, guide, 'bows-chart.svg'), 'utf8');
    same([...chart.matchAll(/font-weight="700"[^>]*>(\d+)</g)].map((m) => Number(m[1])), right.map(([, hit]) => hit), `arcos da campanha (${file}): o gráfico tem os números da tabela`);
    for (const { text } of blocks.filter((b) => b.t === 'p')) {
      const named = [...bows.keys()].filter((name) => text.includes(name));
      for (const [, min, max] of text.matchAll(/(\d+)–(\d+)/g)) ok(named.some((name) => damage(name) === `${min}-${max}`), `arcos da campanha (${file}): nenhum arco do texto tem ${min}–${max} de dano`);
    }
  }
}

// The last part of the Breach search lights the mods the chapter calls good, and no other a Breach Tablet can have.
for (const file of ['pt.json', 'en.json']) {
  const blocks = json(`content/guides/farm-breach/${file}`).chapters.flatMap((c) => c.blocks);
  const at = blocks.findIndex((b) => b.t === 'code' && /Breach Tablets/i.test(b.label));
  const good = new RegExp([...blocks[at].pattern.matchAll(/"([^"]*)"/g)].at(-1)[1], 'i');
  const table = blocks.slice(0, at).findLast((b) => b.t === 'table');
  const named = [...table.rows.map(([mod]) => mod.replace(/\*/g, '')), 'Unstable Breaches in Map spawn # additional Rare Monsters when Stabilised'];
  const lit = json(`${REGEX}/tablet.json`).mods.filter((m) => m.subs.includes('breach')).flatMap((m) => m.en).filter((l) => withNumber(l).some((t) => good.test(t)));
  same([...lit].sort(), named.sort(), `farm-breach (${file}): mods que a busca de Breach Tablets acende`);
}

// ---------- Names of the app ----------
const APP_CHAPTERS = { 'regex-no-poe2': 'no-guia', 'defesas-resistencias': 'no-guia', 'equipamentos-campanha': 'no-guia', 'craft-basico': 'oficina' };
for (const [file, dict, lang] of [['pt.json', PT_BR, 'pt'], ['en.json', EN, 'en']]) {
  const names = [...Object.values(dict).map((v) => v.replace(/ \([^)]*\)$/, '')), ...REGEX_LIBRARY.map((e) => e[lang].name)];
  const onScreen = new Set([...names, ...Object.values(dict)]);
  for (const [id, chapter] of Object.entries(APP_CHAPTERS)) {
    const { blocks } = json(`content/guides/${id}/${file}`).chapters.find((c) => c.id === chapter);
    // A name of the app is in bold and starts with a capital letter: "Itens > Craft (beta)".
    const bold = blocks.flatMap((b) => [...(b.text ?? '').matchAll(/\*\*([^*]+)\*\*/g)].flatMap((m) => m[1].split(/ [>→] /))).filter((n) => /^\p{Lu}/u.test(n));
    ok(bold.length, `${id} (${lang}): nenhum nome do app no capítulo`);
    same(bold.filter((n) => !onScreen.has(n)), [], `${id} (${lang}): nomes que não existem no app`);
  }
}
done();
