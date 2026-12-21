// Usage: npm run test:mod-tiers (tier and roll of modifier lines from the Craft data; item card rows; Well of Souls choices)
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';

// The app imports TypeScript files without extension (also from the parent folder).
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const web = '../renderer/src/web/';
const mt = await import(web + 'item-check/mod-tiers.ts');
const view = await import(web + 'item-check/item-tiers-view.ts');
const logic = await import(web + 'rewards-scan/rewards-logic.ts');
const { parseItem } = await import('../renderer/src/parser/item-parser.ts');

const root = path.resolve(import.meta.dirname, '..');
let errors = 0;
let checked = 0;
const ok = (cond, msg) => {
  checked++;
  if (!cond && ++errors <= 30) console.log('ERRO: ' + msg);
};
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
const craft = (slug) => {
  const d = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/craft', slug + '.json'), 'utf8'));
  return [...d.mods, ...(d.desecrated ?? [])];
};

// Keys: the game line and the Craft line meet.
same(mt.lineKey('+92 to maximum Life'), mt.lineKey('+(80—99) to maximum Life'), 'chave igual para valor e faixa');
same(mt.lineKey('Adds 1 to 5 Lightning damage to Attacks'), mt.lineKey('Adds (1—2) to (4—6) Lightning damage to Attacks'), 'chave com dois números');
same(mt.lineValues('Adds 1 to 5 Lightning damage'), [1, 5], 'valores da linha');

// Roll inside a tier.
same(mt.rollOf(92, 80, 99), 12 / 19, 'rolagem no meio');
same(mt.rollOf(99, 80, 99), 1, 'rolagem no topo');
same(mt.rollOf(80, 80, 99), 0, 'rolagem no fundo');

// Synthetic ladder: T1 = highest level; values outside every tier give nothing.
const rows = [
  { id: 'a', fam: 'Life', gen: 1, lvl: 1, w: 1, tags: [], en: '+(10—19) to maximum Life', pt: '' },
  { id: 'b', fam: 'Life', gen: 1, lvl: 20, w: 1, tags: [], en: '+(20—29) to maximum Life', pt: '' },
  { id: 'c', fam: 'Life', gen: 1, lvl: 40, w: 1, tags: [], en: '+(30—39) to maximum Life', pt: '' },
];
const ix = mt.buildIndex([rows, rows]);
const life = ix.get(mt.lineKey('+1 to maximum Life'));
same(life?.length, 1, 'escadas iguais de duas classes viram uma');
same(life?.[0].classes, 2, 'escada conta as duas classes');
same(mt.lookupLine(ix, '+35 to maximum Life')?.tier, 1, 'valor alto = T1');
same(mt.lookupLine(ix, '+12 to maximum Life')?.tier, 3, 'valor baixo = último tier');
same(mt.lookupLine(ix, '+12 to maximum Life')?.tiers, 3, 'conta os tiers');
same(mt.lookupLine(ix, '+99 to maximum Life'), null, 'fora das faixas');
same(mt.tierClass(1, 8), 'best', 'T1 é o melhor');
same(mt.tierClass(6, 8), 'low', 'tier baixo');
same(mt.tierClass(3, 8), 'mid', 'tier do meio');
same(mt.affixRoom(2, 3, 3), { prefixes: 2, suffixes: 3, openPrefixes: 1, openSuffixes: 0 }, 'espaço de afixos');
ok(mt.choiceScore({ tier: 1, tiers: 8, roll: 0 }) > mt.choiceScore({ tier: 2, tiers: 8, roll: 1 }), 'tier pesa mais que a rolagem');

// Text read with one wrong letter still finds the line; a short or unrelated line does not.
same(mt.closestKey(ix, mt.lineKey('+12 to maxirnum Life')), mt.lineKey('+1 to maximum Life'), 'erro de leitura de uma letra');
same(mt.closestKey(ix, mt.lineKey('Choose a Modifier')), null, 'título não é modificador');
same(mt.editDistance('kitten', 'sitting'), 3, 'distância de edição');

// Real ring copied with Ctrl+Alt+C: the Craft data must agree with the tier the game wrote.
const ringRaw = fs.readFileSync(path.join(root, 'scripts/fixtures/items/breach-ring.txt'), 'utf8');
const ring = parseItem(ringRaw);
const rings = mt.buildIndex([craft('Rings')]);
for (const m of ring.mods.filter((x) => x.tier)) {
  const line = m.lines[0].map((p) => p.text ?? p.shown ?? '').join('');
  const found = mt.lookupLine(rings, line);
  same(found?.tier, m.tier, `anel: tier pelos dados do Craft (${line})`);
}
const rv = view.tierView(ring, ringRaw, rings);
same(rv.rows.length, 5, 'card: cinco modificadores (sem o implícito)');
same(rv.rows.map((r) => r.tier), [9, 5, 1, 4, 2], 'card: tiers do jogo');
same(rv.rows[2].cls, 'best', 'card: T1 em destaque');
ok(rv.rows.every((r) => r.tiers && r.tiers >= r.tier), 'card: quantos tiers existem');
same(rv.rows[1].text, '+92 to maximum Mana', 'card: texto sem a faixa');
same(rv.room, { prefixes: 2, suffixes: 3, openPrefixes: 1, openSuffixes: 0, max: 3 }, 'card: prefixos e sufixos');
same(view.tierView({ ...ring, rarity: 'Unique' }, ringRaw, rings).rows.length, 0, 'card: único fica sem tiers');
same(view.rawModBlocks(ringRaw).length, ring.mods.length, 'blocos do texto na mesma ordem do parser');

// Fixed-value tiers (21/12/2026 tests: "T2 of ?"): "Grants 4 Life per Enemy Hit" is T2 of 4 in Daggers, also without the game's tier.
const daggerRaw = fs.readFileSync(path.join(root, 'scripts/fixtures/items/obsidian-dagger-ambush-bleed.txt'), 'utf8');
const daggers = mt.buildIndex([craft('Daggers')]);
const regrowth = view.tierView(parseItem(daggerRaw), daggerRaw, daggers).rows.find((r) => /Life per Enemy Hit/.test(r.text));
same([regrowth?.tier, regrowth?.tiers], [2, 4], 'card: valor fixo com o total de tiers');
same(mt.lookupLine(daggers, 'Grants 4 Life per Enemy Hit')?.tier, 2, 'cópia sem tier: valor fixo acha o tier');
same(mt.lookupLine(daggers, 'Grants 9 Life per Enemy Hit'), null, 'valor fixo fora dos tiers');
// The card text drops "— Unscalable Value" like the parser (Gale Wound jewel, debug log #100).
same(view.rawModBlocks('Item Class: Jewels\n--------\n{ Prefix Modifier "Gale" }\nUpgrades Radius to Large — Unscalable Value\n10(8-12)% increased Damage'), [['Upgrades Radius to Large', '10% increased Damage']], 'card: sem "Unscalable Value"');
same(view.rawModBlocks('Classe do Item: Joias\n--------\n{ Modificador Prefixo }\nAumenta o Raio para Grande — Valor não escalável'), [['Aumenta o Raio para Grande']], 'card: sem "Valor não escalável"');

// Portuguese client (21/12/2026, scripts/fixtures/itens-pt-21-12.txt): rows in Portuguese, also when a rune section comes before the mods.
{
  const fx = await import('./item-fixtures.mjs');
  const translate = await fx.ptTranslator(fx.loadTradeData());
  if (translate) {
    const real = fs.readFileSync(path.join(root, 'scripts/fixtures/itens-pt-21-12.txt'), 'utf8').replace(/\r/g, '').split(/^=====$/m).map((b) => b.trim());
    const bows = mt.buildIndex([craft('Bows')]);
    const veiled = view.tierView(parseItem(translate(real[0])), real[0], bows);
    same(veiled.rows.map((r) => r.text), ['Adiciona de 53 a 83 de dano de fogo', 'Dano elemental com ataques aumentado em 80%', '+25 à Destreza', 'Ganha 68 de vida por inimigo morto'], 'card PT: arco com sufixo profanado');
    same(veiled.rows.map((r) => r.tier), [3, 2, 3, 2], 'card PT: tiers de "Nível"');
    const rune = view.tierView(parseItem(translate(real[1])), real[1], bows);
    same(rune.rows.map((r) => r.text.split('\n')[0]), ['Adiciona de 64 a 113 de dano de fogo', 'Adiciona de 24 a 40 de dano físico', 'Dano físico aumentado em 154%', 'Ganha 67 de vida por inimigo morto', 'Velocidade de ataque aumentada em 14%', '+2 ao nível de todas as habilidades de ataque'], 'card PT: arco com runa');
    same(rune.rows.map((r) => r.tier), [2, 3, 3, 2, 1, 1], 'card PT: tiers do arco com runa');
  } else console.log('(sem as listas do trade: card em português pulado)');
}

// Well of Souls: the three choices from screen lines, best first.
const all = mt.buildIndex(['Rings', 'Amulets', 'Body_Armours_str', 'Belts'].map(craft));
const lines = [
  { t: 'Choose a Modifier', x: 220, y: 230, w: 230, h: 24 },
  { t: '+92 to maximum Life', x: 140, y: 300, w: 250, h: 22 },
  { t: '+18% to Chaos Resistance', x: 140, y: 360, w: 300, h: 22 },
  { t: '+11 to Dexterity', x: 140, y: 420, w: 200, h: 22 },
];
const ch = logic.wellChoices(lines, all);
same(ch.length, 3, 'well: três opções (o título fica de fora)');
same(ch.map((c) => c.rank), [1, 2, 3], 'well: ordem');
ok(ch.every((c) => c.info.tier >= 1 && c.info.roll >= 0 && c.info.roll <= 1), 'well: tier e rolagem válidos');
const many = [...Array(7)].map((_, i) => ({ t: `+${5 + i} to Dexterity`, x: 140, y: 300 + i * 40, w: 200, h: 22 })).concat({ t: '+92 to maximum Life', x: 140, y: 600, w: 250, h: 22 });
const bestScore = Math.max(...many.map((l) => logic.wellChoices([l], all)[0]?.score ?? -1));
const chMany = logic.wellChoices(many, all);
same(chMany.length, 6, 'well: no máximo seis opções');
same(chMany[0].score, bestScore, 'well: a melhor opção não some quando a tela tem linhas demais');
same(logic.rollSpot(0.9), 'top', 'rolagem no topo');
const pt = mt.buildIndex([craft('Rings')], 'pt');
ok(mt.lookupLine(pt, '+31 à Força')?.tier >= 1, 'well: tela do jogo em português');
same(mt.lookupLine(pt, '+31 to Strength'), null, 'índice em português não lê inglês');
same(logic.rollSpot(0.1), 'low', 'rolagem embaixo');

// Text for a modifier with a single tier.
same(mt.tierCountKey('tiers.of', 1), 'tiers.of.one', 'um tier só: texto próprio');
same(mt.tierCountKey('tiers.of', 8), 'tiers.of', 'vários tiers: plural');
same(mt.tierCountKey('tiers.of', null), 'tiers.of', 'sem total de tiers');
const i18nDict = (f) => fs.readFileSync(path.join(root, 'renderer/src/web/i18n', f), 'utf8');
for (const f of ['pt-BR.ts', 'en.ts']) {
  const d = i18nDict(f);
  ok(/'tiers\.of\.one':/.test(d) && /'rscan\.why\.tier\.one':/.test(d) && /'rscan\.more\.one':/.test(d), `${f}: textos de um tier e de um item`);
  ok(!/'[^']+\.one': '[^']*\b(tiers|itens|items)\b/.test(d), `${f}: singular sem plural`);
}

// Well summary card: right above the Well options, as wide as them, inside the game.
const wl = (t, x, y, w) => ({ t, x, y, w, h: 22 });
const wellLines = [wl('The Well of Souls', 610, 330, 220), wl('+92 to maximum Life', 590, 560, 250), wl('+18% to Chaos Resistance', 570, 620, 300), wl('+11 to Dexterity', 620, 680, 200)];
const wch = logic.wellChoices(wellLines, all);
same(wch.length, 3, 'well: o título da janela não é opção');
const box = logic.wellCardBox(wellLines, wch, 1920, 1080);
ok(box.top === null && Math.abs(box.bottom - ((1080 - (330 - 22)) / 1080) * 100) < 1e-9, 'card: em cima do título do Well');
const optCenter = ((570 + 870) / 2 / 1920) * 100;
ok(Math.abs(box.left + box.width / 2 - optCenter) < 1e-9, 'card: centrado nas opções');
ok(box.width >= ((300 + 44) / 1920) * 100 - 1e-9 && box.width < 30, 'card: largura das opções');
const low = wellLines.slice(1).map((l) => ({ ...l, y: l.y - 520 }));
const lowBox = logic.wellCardBox(low, logic.wellChoices(low, all), 1920, 1080);
ok(lowBox.bottom === null && Math.abs(lowBox.top - ((160 + 22 + 22) / 1080) * 100) < 1e-9, 'card: sem espaço em cima vai para baixo das opções');
const edge = wellLines.map((l) => ({ ...l, x: l.x - 560 }));
const edgeBox = logic.wellCardBox(edge, logic.wellChoices(edge, all), 1920, 1080);
ok(edgeBox.left >= 1 - 1e-9, 'card: preso dentro do jogo à esquerda');
const right = wellLines.map((l) => ({ ...l, x: l.x + 1200 }));
const rightBox = logic.wellCardBox(right, logic.wellChoices(right, all), 1920, 1080);
ok(rightBox.left + rightBox.width <= 99 + 1e-9, 'card: preso dentro do jogo à direita');
const tall = [wl('+92 to maximum Life', 590, 30, 250), wl('+11 to Dexterity', 620, 1000, 200)];
const tallBox = logic.wellCardBox(tall, logic.wellChoices(tall, all), 1920, 1080);
same(tallBox.top, 1, 'card: sem espaço nenhum fica no topo');
same(logic.wellCardBox(wellLines, [], 1920, 1080), null, 'card: sem opções, sem card');

// Progress pill and the reason when nothing was read.
same(logic.progressSteps('read').map((s) => s.state), ['done', 'on', 'todo'], 'pílula: lendo o texto');
same(logic.progressSteps('items').map((s) => s.key), ['rscan.step.capture', 'rscan.step.read', 'rscan.step.items'], 'pílula: achando os itens');
same(logic.progressSteps('tiers')[2], { key: 'rscan.step.tiers', state: 'on' }, 'pílula: conferindo os tiers');
same(logic.failKey('text', ''), 'rscan.nothing', 'falha: nem Ritual nem Well');
same(logic.failKey('error', 'capture'), 'rscan.err.capture', 'falha: captura');
same(logic.failKey('error', 'no-engine'), 'rscan.err.noOcr', 'falha: sem leitor de texto');
same(logic.failKey('error', 'timeout'), 'rscan.err.ocr', 'falha: leitura do texto');
same(logic.failKey('error', 'failed'), 'rscan.err.failed', 'falha: erro do app');

// Ritual: prices, highlight and order.
const prices = new Map([
  ['divine orb', { name: 'Divine Orb', div: 1, image: '' }],
  ['chaos orb', { name: 'Chaos Orb', div: 0.01, image: '' }],
]);
const items = [
  { name: 'chaos orb', cat: 'currency', score: 0.9, x: 0, y: 0, size: 40 },
  { name: 'divine orb', cat: 'currency', score: 0.9, x: 40, y: 0, size: 40 },
  { name: 'omen of light', cat: 'ritual', score: 0.9, x: 80, y: 0, size: 40 },
];
const rr = logic.ritualRows(items, prices, 400, 50);
same(rr.map((r) => r.name), ['Divine Orb', 'Chaos Orb', 'Omen of Light'], 'ritual: mais caro primeiro, sem preço no fim');
same(rr.map((r) => r.hot), [true, false, false], 'ritual: destaque acima do limite');
same(rr[1].ex, 4, 'ritual: valor em exalted');
same(logic.pagesFor(items), ['Currency', 'Ritual'], 'ritual: páginas do poe.ninja');
same(logic.frac(50, 200), 0.25, 'posição em fração');

console.log(errors ? `${errors} erro(s) em ${checked} conferências` : `ok: ${checked} conferências`);
process.exit(errors ? 1 : 0);
