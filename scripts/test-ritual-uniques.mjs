// Usage: npm run test:ritual-uniques (uniques of the Ritual window, on two real captures made small)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const dir = path.join(root, 'scripts/fixtures/rewards');
const { decodePng } = require(path.join(root, 'main/src/rewards-scan/icon-png.cjs'));
const bundle = async (rel) => {
  const r = await build({ entryPoints: [path.join(root, 'renderer/src/web/rewards-scan', rel)], bundle: true, format: 'esm', write: false, logLevel: 'error' });
  return import('data:text/javascript;base64,' + Buffer.from(r.outputFiles[0].text).toString('base64'));
};
const [art, logic, wellItem] = await Promise.all(['ritual-art.ts', 'rewards-logic.ts', 'well-item.ts'].map(bundle));

let errors = 0;
let checked = 0;
const same = (a, b, msg) => {
  checked++;
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  errors++;
  console.log(`ERRO: ${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};
const png = (name) => decodePng(fs.readFileSync(path.join(dir, name)));

const sheet = png('unique-art.png');
const arts = JSON.parse(fs.readFileSync(path.join(dir, 'unique-art.json'), 'utf8')).flatMap(([name, x, y, w, h]) => {
  const px = new Uint8ClampedArray(w * h * art.CELL ** 2 * 4);
  for (let r = 0; r < h * art.CELL; r++)
    for (let c = 0; c < w * art.CELL; c++) {
      const from = ((y + r) * sheet.w + x + c) * 4;
      px.set([sheet.bgra[from + 2], sheet.bgra[from + 1], sheet.bgra[from], sheet.bgra[from + 3]], (r * w * art.CELL + c) * 4);
    }
  return art.uniqueArt(name, name, px, w, h);
});
const picture = (name) => {
  const p = png(name);
  return { w: p.w, h: p.h, cols: 12, rows: 10, bgra: new Uint8Array(p.bgra) };
};
const read = (pic, known, list = arts) => art.findUniques(pic, list, known).map((h) => [h.art?.name ?? '?', h.c, h.r, h.w, h.h]);
const omens1 = [0, 1, 2, 9].map((r) => ({ c: 0, r }));
const omens2 = [{ c: 0, r: 9 }];
const UNIQUES_1 = [['venopuncture', 0, 3, 1, 1], ['cracklecreep', 0, 4, 1, 1], ["arakaali's gift", 0, 5, 1, 1], ['midnight braid', 0, 6, 2, 1], ["erian's cobble", 0, 7, 2, 2]];
const UNIQUES_2 = [['northpaw', 0, 1, 2, 2], ["obern's bastion", 0, 3, 2, 2], ["empire's grasp", 0, 5, 2, 2], ['breath of the mountains', 0, 7, 1, 1], ['cracklecreep', 0, 8, 1, 1], ['the blood thorn', 2, 0, 2, 4]];
const one = picture('ritual-uniques-1.png');
const two = picture('ritual-uniques-2.png');
same(read(one, omens1), UNIQUES_1, 'foto real 1: os cinco únicos');
same(read(two, omens2), UNIQUES_2, 'foto real 2: os seis únicos, com o cajado no meio de duas colunas');

const without = arts.filter((a) => a.name !== 'northpaw');
same(read(two, omens2, without)[5], ['?', 0, 1, 2, 2], 'único sem desenho no app: um "?" só, nunca outro nome');
const twin = arts.filter((a) => a.name === 'venopuncture').map((a) => ({ ...a, name: 'twin', url: 'twin' }));
same(read(one, omens1, [...arts, ...twin])[0], ['?', 0, 3, 1, 1], 'dois únicos iguais: não chuta');
const bigTwin = arts.filter((a) => a.name === 'northpaw').map((a) => ({ ...a, name: 'twin', url: 'twin' }));
same(read(two, omens2, [...arts, ...bigTwin])[0], ['?', 0, 1, 2, 2], 'dois iguais grandes: um "?" no lugar todo, sem procurar outro dentro');
// A small unique found inside a bigger one the app has no art for: the rest of the place is not explained.
{
  const cellPx = two.w / two.cols;
  const copyCell = (from, c0, r0, c, r) => { const b = new Uint8Array(from.bgra); for (let y = 0; y < cellPx; y++) for (let x = 0; x < cellPx; x++) { const s = ((r0 * cellPx + y) * two.w + c0 * cellPx + x) * 4; b.set(two.bgra.subarray(s, s + 4), ((r * cellPx + y) * two.w + c * cellPx + x) * 4); } return { ...from, bgra: b }; };
  const blank = { ...two, bgra: new Uint8Array(two.bgra.length).fill(20) };
  const ring = copyCell(blank, 0, 8, 5, 3);
  same(read(ring, []), [['cracklecreep', 5, 3, 1, 1]], 'anel sozinho: nome');
  const gloves = arts.filter((a) => a.name !== 'northpaw');
  const around = (p) => [[4, 3], [4, 4], [5, 4]].reduce((q, [c, r]) => copyCell(q, 0, 1, c, r), p);
  // The ring mixed with something else until it only just matches, as a piece of another unique does.
  const mixed = (k) => { const b = new Uint8Array(ring.bgra); const other = copyCell(blank, 1, 1, 5, 3).bgra; return { ...ring, bgra: b.map((v, i) => v * (1 - k) + other[i] * k) }; };
  const weak = Array.from({ length: 20 }, (_, i) => mixed(i / 20)).find((p) => { const h = art.findUniques(p, gloves, [])[0]; return h?.art && h.score < 0.8; });
  same(weak && read(weak, [], gloves), [['cracklecreep', 5, 3, 1, 1]], 'nota baixa, mas sozinho: nome');
  same(weak && read(around(weak), [], gloves), [['?', 4, 3, 2, 2]], 'nota baixa dentro de um lugar 2x2 sem explicação: um "?" só');
  same(read(around(ring), [], gloves)[0], ['cracklecreep', 5, 3, 1, 1], 'anel nítido ao lado de um desconhecido: continua com o nome');
  const apart = [[7, 3]].reduce((p, [c, r]) => copyCell(p, 0, 1, c, r), ring);
  same(read(apart, [], gloves), [['cracklecreep', 5, 3, 1, 1], ['?', 7, 3, 1, 1]], 'desconhecido longe do anel não tira o nome dele');
}
// The smallest drawing of all, on the slot's blue.
{
  const [, x0, y0] = JSON.parse(fs.readFileSync(path.join(dir, 'unique-art.json'), 'utf8')).find(([name]) => name === "serpent's egg");
  const egg = { ...two, bgra: new Uint8Array(two.bgra.length).fill(10) };
  for (let y = 0; y < 28; y++)
    for (let x = 0; x < 28; x++) {
      const from = ((y0 + (y >> 1)) * sheet.w + x0 + (x >> 1)) * 4;
      const a = sheet.bgra[from + 3] / 255;
      egg.bgra.set([34, 3, 3].map((v, c) => sheet.bgra[from + c] * a + v * (1 - a)), ((3 * 28 + y) * egg.w + 5 * 28 + x) * 4);
    }
  same(read(egg, []), [["serpent's egg", 5, 3, 1, 1]], "Serpent's Egg: o menor desenho também ganha nome");
}
const full = { ...one, bgra: new Uint8Array(one.bgra) };
for (let y = 28 * 5; y < 28 * 6; y++) for (let x = 28 * 6; x < 28 * 7; x++) full.bgra.set([20, 60, 200, 255], (y * full.w + x) * 4);
same(art.takenCells(full).has(6 * 10 + 5), true, 'peça colorida que cobre o azul conta como ocupada');
same(read({ ...one, bgra: new Uint8Array(one.bgra.length).fill(20) }, []), [], 'janela vazia: nada');

const items = art.toItems(art.findUniques(two, arts, omens2), { x: 617, y: 534, cell: 105 });
const thorn = items.find((i) => i.name === 'the blood thorn');
same([thorn.x, thorn.y, thorn.w, thorn.h, thorn.size, thorn.cat], [827, 534, 210, 420, 105, 'unique'], 'lugar e tamanho em pontos da tela');
same(logic.pagesFor(items).includes('UniqueArmours') && !logic.pagesFor([{ cat: 'ritual' }]).includes('UniqueArmours'), true, 'preço de únicos só é pedido quando há um');

const prices = new Map();
for (const [base, div] of [['Runemastered Stacked Sabatons', 0.28], ['Stacked Sabatons', 0.003], ['Stacked Sabatons', 0.09], ['Runeforged Stacked Sabatons', 0.001]]) logic.addPrice(prices, { name: "Obern's Bastion", base, div, image: '' });
same([...prices.values()].map((p) => p.div), [0.003], 'preço da base comum, o mais barato');

// --- the app's own pictures: none stays open after it is used, and a missing one does not stop the rest ---
{
  const names = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`unique ${i}`, i === 7 ? 'missing.webp' : `${i}.webp`]));
  let open = 0;
  let most = 0;
  globalThis.fetch = async (url) => (url === 'data/unique-icons.json' ? { ok: true, json: async () => ({ names }) } : { blob: async () => url });
  globalThis.createImageBitmap = async (from, size) => {
    if (from === 'missing.webp') throw new Error('no picture');
    most = Math.max(most, ++open);
    return { width: size?.resizeWidth ?? 212, height: size?.resizeHeight ?? 420, close: () => open-- };
  };
  globalThis.OffscreenCanvas = class {
    getContext = () => ({ drawImage: () => undefined, getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(200) }) });
  };
  const loaded = await art.uniqueArts();
  same([loaded.length, loaded[0].w, loaded[0].h], [59, 2, 4], 'desenhos dos únicos: todos menos o que falta, no tamanho certo');
  same([open, most < 60], [0, true], 'desenhos dos únicos: nenhuma imagem fica aberta na memória');
}

// --- the item copied from the Well ---
const tiara = fs.readFileSync(path.join(root, 'scripts/fixtures/items/tiara-unrevealed-prefix.txt'), 'utf8');
const w = wellItem.wellItem(tiara);
same(w, { slug: 'Helmets_int', base: 'Kamasan Tiara', lang: 'en', gen: 1 }, 'tiara: classe, base e lado do mod escondido');
same([wellItem.wellItem(''), wellItem.wellItem(undefined)], [null, null], 'sem item');
const names = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/names-pt.json'), 'utf8'));
const elmo = 'Classe do Item: Elmos\r\nRaridade: Raro\r\nOblívio Guardião\r\nTiara Kamasana\r\n--------\r\nEscudo de Energia: 203 (augmented)\r\n--------\r\nRequer: Nível 75, 107 Int\r\n--------\r\nNível do Item: 81\r\n--------\r\nSufixo Profanado\r\n';
same(wellItem.wellItem(elmo, names), { slug: 'Helmets_int', base: 'Kamasan Tiara', lang: 'pt', gen: 2 }, 'item copiado em português, sem internet');
const arco = 'Classe do Item: Arcos\nRaridade: Raro\nBrisa Mágoa\nArco Obliterador\n--------\nDano Físico: 49-91\n--------\nNível do Item: 80\n--------\nPrefixo Profanado\n';
same(wellItem.wellItem(arco, names), { slug: 'Bows', base: 'Obliterator Bow', lang: 'pt', gen: 1 }, 'arco em português');
const escudo = (cls, base, props) => wellItem.wellItem(`Classe do Item: ${cls}\nRaridade: Raro\nOblívio Guardião\n${base}\n--------\n${props}\n--------\nNível do Item: 81\n--------\nSufixo Profanado\n`, names);
same(
  [['Escudos Torreões', 'Escudo Torreão Lascado', 'Armadura: 40'], ['Escudos-brasão', 'Escudo-brasão Heráldico', 'Armadura: 20\nEscudo de Energia: 8'], ['Escudo-brasão', 'Escudo-brasão Heráldico', 'Armadura: 20\nEscudo de Energia: 8'], ['Tarjas', 'Tarja de Madeira Nobre', 'Armadura: 20\nEvasão: 18']].map((e) => escudo(...e)?.slug),
  ['Tower_Shields', 'Crest_Shields', 'Crest_Shields', 'Targes'],
  'os três tipos de escudo em português',
);
const classes = ['Helmets_int', 'Boots_int'].map((slug) => ({ slug, art: [], rows: [{ gen: 1, en: 'a' }, { gen: 2, en: 'b' }] }));
same(wellItem.classesFor(w, classes).map((c) => [c.slug, c.rows.map((r) => r.en)]), [['Helmets_int', ['a']]], 'só a classe do item, só prefixos');
same(wellItem.classesFor({ ...w, gen: 0 }, classes)[0].rows.length, 2, 'lado desconhecido: os dois');
same(wellItem.classesFor(null, classes).length, 2, 'sem item: todas as classes');
const heart = wellItem.wellItem(fs.readFileSync(path.join(root, 'scripts/fixtures/items/heart-of-the-well-unrevealed.txt'), 'utf8'));
same([heart.unique, wellItem.classesFor(heart, [...classes, { ...classes[0], slug: 'Diamond' }])], [true, []], 'Heart of the Well: os mods são só dele, nenhuma classe serve');

console.log(errors ? `${errors} erro(s)` : `únicos do Ritual e item do Well: ${checked} conferências OK`);
process.exit(errors ? 1 : 0);
