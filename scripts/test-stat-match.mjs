// Item modifiers against the stats of the trade site. Usage: npm run test:stat-match
// The last part needs the trade lists the app saved (open one price check before running) and is skipped without them.
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';

registerHooks({
  resolve: (spec, ctx, next) => (spec.startsWith('.') && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { parseItem } = await import('../renderer/src/parser/item-parser.ts');
const { addStatEntry, linkLocals, statCandidates, findStat, lookupStat, matchLine, tradeKey } = await import('../renderer/src/web/price-check/trade/stat-match.ts');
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

// A few stats as the trade site writes them.
{
  const index = new Map();
  const textById = new Map();
  const localById = new Map();
  const locals = [];
  for (const [id, text] of [
    ['explicit.stat_644456512', '#% reduced Flask Charges used'],
    ['explicit.stat_537850431', '#% less Spirit'],
    ['explicit.stat_681332047', '#% increased Attack Speed'],
    ['explicit.stat_210067635', '#% increased Attack Speed (Local)'],
    ['enchant.stat_210067635', '#% increased Attack Speed (Local)'],
    ['explicit.stat_554899692', '# Charm Slots'],
    ['explicit.stat_331648983', 'When you Reload, triggers Gemini Surge to alternately\ngain # Cold Surge or # Fire Surge'],
    ['explicit.stat_1', 'gain # Cold Orb or # Fire Orb'],
  ]) {
    const type = id.split('.')[0];
    const key = tradeKey(text);
    textById.set(id, text);
    if (!index.has(key)) index.set(key, new Map());
    addStatEntry(index.get(key), type, { id, text }, localById);
    if (text.endsWith(' (Local)')) locals.push({ type, text: text.slice(0, -8), id });
  }
  linkLocals(index, locals, localById);
  const find = (text, type = 'explicit') => {
    const m = matchLine(index, (id) => textById.get(id), text, [type]);
    return m && [m.hit.id, m.values];
  };
  same(find('17% reduced Flask Charges used'), ['explicit.stat_644456512', [17]], 'o site escreve "reduced": o número fica positivo');
  same(find('10% increased Flask Charges used'), ['explicit.stat_644456512', [-10]], 'e "increased" vira negativo');
  same([find('5% less Spirit')?.[1], find('5% more Spirit')?.[1]], [[5], [-5]], 'o mesmo para "less" e "more"');
  same(find('7% increased Attack Speed', 'enchant'), ['enchant.stat_210067635', [7]], 'velocidade de ataque da corrupção: o site só tem a versão (Local)');
  same(index.get(tradeKey('#% increased Attack Speed')).get('enchant').text, '#% increased Attack Speed', 'e o texto continua como o site escreve');
  same([find('7% increased Attack Speed')?.[0], localById.get('explicit.stat_681332047')], ['explicit.stat_681332047', 'explicit.stat_210067635'], 'com as duas versões, a global responde e lembra a local');
  same(find('+1 Charm Slot'), ['explicit.stat_554899692', [1]], 'forma no singular de um texto no plural');
  same(find('gain 2 Cold Orbs or 3 Fire Orbs'), ['explicit.stat_1', [2, 3]], 'duas palavras no plural');
  const surge = 'When you Reload, triggers Gemini Surge to alternately\ngain ';
  same([find(`${surge}2 Cold Surges or 3 Fire Surges`), find(`${surge}1 Cold Surge or 1 Fire Surge`)], [['explicit.stat_331648983', [2, 3]], ['explicit.stat_331648983', [1, 1]]], 'Double Vision: as duas linhas, no plural e no singular');
}

// --- A few stats of the site (real ids and texts) through the app's own lookups: the whole way from the item line to the search ---
const { makePriceData } = await import('./item-fixtures.mjs');
const { buildPlan } = await import('../renderer/src/web/price-check/filters/create-plan.ts');
const { buildSearchQuery } = await import('../renderer/src/web/price-check/trade/pathofexile-trade.ts');
const { buildDicts, buildStatMap, translateItemText } = await import('../renderer/src/parser/item-lang.ts');

const siteWith = (stats) => {
  const groups = new Map();
  for (const [id, text] of stats) {
    const type = id.split('.')[0];
    groups.set(type, [...(groups.get(type) ?? []), { id, text }]);
  }
  return makePriceData({ stats: [...groups].map(([id, entries]) => ({ id, entries })), items: [], static: [] });
};
// What the price check asks the site for when the player ticks that line: [id, value]. A rune's line has no header, only a mark at the end.
const asks = (site, line, itemClass = 'Belts', type = 'explicit') => {
  const head = [`Item Class: ${itemClass}`, 'Rarity: Rare', 'Test Knot', 'Test Base', '--------', 'Item Level: 80', '--------'];
  const mod = type === 'rune' ? [`${line} (rune)`] : [`{ ${type === 'implicit' ? 'Implicit' : 'Suffix'} Modifier }`, line];
  const plan = buildPlan(parseItem([...head, ...mod].join('\n')), site, 0);
  plan.stats = plan.stats.map((s) => ({ ...s, enabled: s.text === line }));
  const [filter] = buildSearchQuery(plan, 'online', undefined, true).query.stats[0].filters;
  return filter ? [filter.id, filter.value] : `sem filtro para "${line}"`;
};

// The site gives the same text to two things: the item says which one it has.
{
  const site = await siteWith([
    ['explicit.stat_2257118425', 'Vaal Pact'],
    ['explicit.stat_3831171903|20', 'Vaal Pact'],
    ['explicit.stat_3831171903|9', 'Whispers of Doom'],
    ['explicit.stat_99', 'Whispers of Doom'],
    ['explicit.stat_1633735772', '#% less maximum Life'],
    ['explicit.stat_1523029617', 'Grants Skill: Purity of Fire'],
    ['skill.purity_of_fire', 'Grants Skill: Level # Purity of Fire'],
  ]);
  const planOf = (head, ...mods) => buildPlan(parseItem([...head, '--------', 'Item Level: 80', '--------', ...mods].join('\n')), site, 10);
  const jewel = (line) => planOf(['Item Class: Jewels', 'Rarity: Unique', 'Flesh Crucible', 'Diamond'], '{ Unique Modifier }', '15(10-20)% less maximum Life', '{ Unique Modifier }', line);
  const shown = (plan) => plan.stats.map((s) => [s.tradeId, s.enabled, s.min, s.max]);
  // In either order of the site's list, with or without the range the game writes after the name.
  for (const [line, id] of [['Vaal Pact', 20], ["Vaal Pact(Ancestral Bond-Zealot's Oath)", 20], ['Whispers of Doom', 9]]) {
    const plan = jewel(line);
    same([plan.unmatched, shown(plan)[1]], [[], [`explicit.stat_3831171903|${id}`, true, null, null]], `Flesh Crucible: "${line}" é a keystone da joia, e já entra marcada`);
    same(shown(plan)[0].slice(2), [null, 16], 'e a desvantagem é buscada até aquele valor, não a partir dele');
  }
  for (const [line, id] of [['Vaal Pact', 'stat_2257118425'], ['Whispers of Doom', 'stat_99']]) {
    const other = planOf(['Item Class: Jewels', 'Rarity: Unique', 'Megalomaniac', 'Diamond'], '{ Unique Modifier }', line);
    same(other.stats[0]?.tradeId, `explicit.${id}`, `"${line}" em outro único é a keystone comum`);
  }

  const belt = (line) => planOf(['Item Class: Belts', 'Rarity: Rare', 'Doom Cord', 'Linen Belt'], '{ Suffix Modifier "of Blood" (Tier: 1) }', line);
  const ids = (line) => [belt(line).stats.filter((s) => s.kind === 'stat' && !s.tradeId.startsWith('pseudo.')).map((s) => s.tradeId), belt(line).unmatched];
  same(ids('Grants Skill: Purity of Fire'), [['explicit.stat_1523029617'], []], 'habilidade sem nível, de um sufixo "of Blood"');
  same(ids('Grants Skill: Level 12 Purity of Fire'), [['skill.purity_of_fire'], []], 'habilidade com nível continua a do item');
}

// "Dazes on Hit" has two ids: a unique or an implicit has the weapon's own, the "of Blood" suffix of a quarterstaff has the one of gloves and jewels (PoB2 ModBloodmarked).
{
  const [own, global] = ['explicit.stat_2933846633', 'explicit.stat_3146310524'];
  const site = await siteWith([[own, 'Dazes on Hit'], ['implicit.stat_2933846633', 'Dazes on Hit'], [global, 'Dazes on Hit']]);
  const ids = (itemClass, line, kind = 'Suffix') => {
    const plan = buildPlan(parseItem([`Item Class: ${itemClass}`, 'Rarity: Rare', 'Doom Pole', 'Test Base', '--------', 'Item Level: 80', '--------', `{ ${kind} Modifier }`, line].join('\n')), site, 0);
    plan.stats = plan.stats.map((s) => ({ ...s, enabled: s.text === line }));
    return buildSearchQuery(plan, 'online', undefined, true).query.stats.flatMap((g) => g.filters.map((f) => [f.id, f.value.min]));
  };
  same(ids('Quarterstaves', '15% chance to Daze on Hit'), [[own, 15], [global, 15]], 'bastão raro: o Daze do sufixo entra na busca');
  same(ids('Quarterstaves', '15% chance to Daze on Hit', 'Implicit'), [['implicit.stat_2933846633', 15]], 'o implícito continua com o id da arma');
  same(ids('Gloves', '15% chance to Daze on Hit'), [[global, 15]], 'e a luva com o dela');
}

// Texts whose id depends on the mod, not on the kind of item: a unique, an alloy or a rune can have the other one, so the search takes both.
{
  const site = await siteWith([
    ...['explicit.stat_2897413282', 'explicit.stat_1379411836', 'implicit.stat_1379411836', 'crafted.stat_2897413282', 'rune.stat_2897413282', 'rune.stat_1379411836'].map((id) => [id, '# to all Attributes']),
    ...['3217704906', '2886964002', '586295982'].map((n) => [`explicit.stat_${n}`, '#% more Spell Damage']),
  ]);
  const ids = (itemClass, ...lines) => {
    const plan = buildPlan(parseItem([`Item Class: ${itemClass}`, 'Rarity: Unique', 'Test Unique', 'Test Base', '--------', 'Item Level: 80', '--------', ...lines].join('\n')), site, 0);
    plan.stats = plan.stats.map((s) => ({ ...s, enabled: !s.tradeId.startsWith('pseudo.') }));
    const [full, simple] = [false, true].map((x) => buildSearchQuery(plan, 'online', undefined, x).query.stats.flatMap((g) => g.filters.map((f) => f.id)).sort());
    same(simple, full, `${itemClass} "${lines.at(-1)}": a busca simples pede os mesmos`);
    return full;
  };
  const both = (type) => [`${type}.stat_1379411836`, `${type}.stat_2897413282`];
  same(ids('One Hand Maces', '{ Unique Modifier }', '+12(10-15) to all Attributes'), both('explicit'), 'Quecholli: atributos numa arma única');
  same(ids('Helmets', '+50 to all Attributes (rune)'), both('rune'), 'elmo com a runa Legacy of Greymake');
  same(ids('Helmets', '+5 to all Attributes (rune)'), both('rune'), "elmo com a runa Legacy of Erian's Cobble");
  same(ids('Amulets', '{ Unique Modifier }', '+12(10-15) to all Attributes'), ['explicit.stat_1379411836'], 'o amuleto só tem um');
  same(ids('Staves', '{ Unique Modifier }', '55(52-59)% more Spell Damage'), ['explicit.stat_2886964002', 'explicit.stat_586295982'], 'Dusk Vigil: o dano mágico de um cajado único');
  same(ids('Wands', '{ Unique Modifier }', '40(35-45)% more Spell Damage'), ['explicit.stat_586295982'], 'a varinha só tem o dela');
}

// Stats the site writes as "reduced" or "less": the number says how much is taken away, so the search asks for that much or more, and "increased" turns negative.
{
  const taken = [
    ['explicit.stat_2712223935', '#% reduced Armour Break taken'],
    ['explicit.stat_1570770415', '#% reduced Charm Charges used'],
    ['explicit.stat_1478653032', '#% reduced Effect of Chill on you'],
    ['explicit.stat_3407849389', '#% reduced effect of Curses on you'],
    ['explicit.stat_3801067695', '#% reduced effect of Shock on you'],
    ['explicit.stat_644456512', '#% reduced Flask Charges used'],
    ['explicit.stat_1269971728', '#% reduced Magnitude of Ignite on you'],
    ['explicit.stat_3839676903', "#% reduced Slowing Potency of Debuffs on You if you've used a Charm Recently"],
    ['explicit.stat_2549889921', 'Players gain #% reduced Flask Charges'],
    ['explicit.stat_1176947534', 'Undead Minions have #% reduced Reservation'],
    ['explicit.stat_67637087', '#% less Damage taken if you have not been Hit Recently'],
    ['explicit.stat_130984807', '#% less Damage taken of each Elemental Damage Type per matching Adaptation'],
    ['explicit.stat_3796523155', '#% less effect of Curses on Monsters'],
    ['explicit.stat_2423248184', '#% less minimum Physical Attack Damage'],
    ['explicit.stat_785351631', '#% less Poison Duration'],
    ['explicit.stat_4181072906', 'Players have #% less Recovery Rate of Life and Energy Shield'],
    ['rune.stat_1020945697', '#% less maximum Life'],
    ['rune.stat_762761075', '#% less Mana Regeneration Rate'],
  ];
  const site = await siteWith(taken);
  for (const [id, text] of taken) {
    const line = text.replace('#', '20');
    const turned = line.replace('reduced', 'increased').replace('less', 'more');
    const ask = (t) => asks(site, t, 'Belts', id.split('.')[0]);
    same(ask(line), [id, { min: 20 }], `"${line}" busca itens com 20 ou mais, não com 20 ou menos`);
    same(ask(turned), [id, { min: -20 }], `"${turned}" é o contrário de "${text}" no site`);
  }

  // The ones that hurt the player still ask for a maximum: written as "increased", or the "less" a Flesh Crucible costs.
  const costs = [
    ['explicit.stat_1803659985', '#% less Armour, Evasion and Energy Shield'],
    ['explicit.stat_1274947822', '#% less Damage'],
    ['explicit.stat_1633735772', '#% less maximum Life'],
    ['explicit.stat_3045154261', '#% less maximum Mana'],
    ['explicit.stat_2146799605', '#% less Movement Speed'],
    ['explicit.stat_537850431', '#% less Spirit'],
  ];
  const jewels = await siteWith(costs);
  for (const [id, text] of costs) same(asks(jewels, text.replace('#', '20'), 'Jewels'), [id, { max: 20 }], `"${text}": busca 20 ou menos`);
  const added = await siteWith([
    ['explicit.stat_3639275092', '#% increased Attribute Requirements'],
    ['explicit.stat_2920970371', '#% increased Duration of Curses on you'],
  ]);
  same(asks(added, '20% increased Attribute Requirements'), ['explicit.stat_3639275092', { max: 20 }], 'requisitos maiores: busca 20 ou menos');
  same(asks(added, '20% reduced Duration of Curses on you'), ['explicit.stat_2920970371', { max: -20 }], 'maldições mais curtas: busca -20 ou menos');
  // What protects the player, on armour and jewels: a better roll is a lower number.
  const defences = [
    ['explicit.stat_3301100256', '#% increased Poison Duration on you', 'Body Armours'],
    ['explicit.stat_4270096386', 'Hits have #% increased Critical Hit Chance against you', 'Shields'],
    ['explicit.stat_3923947492', 'Hits against you have #% increased Critical Hit Chance while you are Chilled', 'Rings'],
    ['explicit.stat_752930724', 'Equipment and Skill Gems have #% increased Attribute Requirements', 'Amulets'],
    ['explicit.stat_548070846', '#% increased duration of Ailments on you', 'Boots'],
    ['explicit.stat_2580617872', 'Notable Passive Skills in Radius also grant #% increased Slowing Potency of Debuffs on You', 'Jewels'],
    ['explicit.stat_2135541924', 'Notable Passive Skills in Radius also grant Hits have #% increased Critical Hit Chance against you', 'Jewels'],
  ];
  const armour = await siteWith(defences);
  for (const [id, text, itemClass] of defences) {
    const line = text.replace('#', '20').replace('increased', 'reduced');
    same(asks(armour, line, itemClass), [id, { max: -20 }], `"${line}" busca 20% ou mais de redução`);
  }
}

// "reduced" on a stat the site only has as "increased": the roll range turns around with the value, so the item itself is always inside the search.
{
  const site = await siteWith([
    ['explicit.stat_681332047', '#% increased Attack Speed'],
    ['explicit.stat_3917489142', '#% increased Rarity of Items found'],
  ]);
  const rowOf = (itemClass, base, line, range) => {
    const text = [`Item Class: ${itemClass}`, 'Rarity: Unique', 'Test Unique', base, '--------', 'Item Level: 80', '--------', '{ Unique Modifier }', line].join('\n');
    const { value, lo, hi, min, max, enabled } = buildPlan(parseItem(text), site, range).stats.find((s) => s.text === line.replace(/\(.*?\)/, ''));
    return [value, lo, hi, min, max, enabled];
  };
  same(rowOf('Quivers', 'Visceral Quiver', '15(10-15)% reduced Attack Speed', 10), [-15, -15, -10, -15, null, true], 'Beyond Reach: 15% a menos é o pior valor, e a busca parte dele');
  same(rowOf('Quivers', 'Visceral Quiver', '12(10-15)% reduced Attack Speed', 10), [-12, -15, -10, -13, null, true], 'Beyond Reach: 12% a menos, com a margem dentro da faixa');
  same(rowOf('Quivers', 'Visceral Quiver', '10(10-15)% reduced Attack Speed', 0), [-10, -15, -10, -10, null, true], 'Beyond Reach: 10% a menos é o melhor valor');
  same(rowOf('Rings', 'Gold Ring', '5(40--40)% reduced Rarity of Items found', 0), [-5, -40, 40, -5, null, true], "Ventor's Gamble: a faixa dos dois lados do zero");
  same(rowOf('Quivers', 'Visceral Quiver', '12(10-15)% increased Attack Speed', 0), [12, 10, 15, 12, null, true], 'e "increased" continua como está');
}

// With 1 the game drops the plural, and here the site has another sentence altogether: both forms are the same stat.
{
  const forms = [
    ['explicit.stat_3929993388', 'Allocates # Sinister Jewel sockets', 'Allocates 1 Sinister Jewel socket', 'Jewels'],
    ['explicit.stat_3550168289', 'Map is inhabited by # additional Rogue Exile', 'Area is inhabited by 1 additional Rogue Exile', 'Tablets'],
    ['explicit.stat_3550168289', 'Map is inhabited by # additional Rogue Exile', 'Your Maps are inhabited by 1 additional Rogue Exile', 'Tablets'],
    ['explicit.stat_2224050171', 'Breaches in Map contain # additional Clasped Hand', 'Breaches in Area contain 1 additional Clasped Hand', 'Tablets'],
    ['explicit.stat_2224050171', 'Breaches in Map contain # additional Clasped Hand', 'Breaches in your Maps contain 1 additional Clasped Hand', 'Tablets'],
    ['implicit.stat_4160330571', 'Area contains # additional Chest Marker', 'Expedition encounters in your Maps contain 1 additional Chest Marker', 'Tablets'],
    ['explicit.stat_3753446846', 'Expeditions in Map have # Remnant', 'Expeditions in your Maps have 1 Remnant', 'Tablets'],
    ['explicit.stat_2550456553', 'Rare Monsters have # additional Modifier', 'Rare Monsters in your Maps have 1 additional Modifier', 'Tablets'],
    ['explicit.stat_3371085671', 'Unique Monsters have # additional Rare Modifier', 'Unique Monsters in your Maps have 1 additional Rare Modifier', 'Tablets'],
  ];
  const jewels = ['1 Ruby and 1 Emerald', '1 Ruby and 1 Sapphire', '1 Ruby, 1 Emerald, and 1 Sapphire'];
  const site = await siteWith([...forms, ['explicit.stat_853326030', 'You can only Socket # Ruby Jewel in this item']]);
  for (const [id, , one, itemClass] of forms) {
    const two = one.replace('1', '2') + 's';
    const ask = (t) => asks(site, t, itemClass, id.split('.')[0]);
    same([ask(one), ask(two)], [[id, { min: 1 }], [id, { min: 2 }]], `"${one}" e "${two}" entram na busca`);
  }
  for (const list of jewels) {
    const line = `You can only Socket ${list} Jewel in this item`;
    same(asks(site, line, 'Body Armours'), ['explicit.stat_853326030', { min: 1 }], `"${line}" entra na busca`);
  }
}

// The same through the Portuguese client, with the wordings that ship with the app.
{
  const site = await siteWith([['explicit.stat_53386210', '#% increased Spirit Reservation Efficiency of Skills']]);
  const dicts = buildDicts({}, buildStatMap([], []));
  const head = ['Classe do Item: Amuletos', 'Raridade: Raro', 'Teste', 'Amuleto', '--------', '{ Modificador de Sufixo "X" (Nível: 1) }'];
  const english = (line) => translateItemText([...head, line].join('\n'), dicts).split('\n').pop();
  for (const line of ['Eficiência de reserva de espírito das habilidades reduzida em 8%', '-8% de eficiência na reserva de espírito das habilidades'])
    same(asks(site, english(line), 'Amulets'), ['explicit.stat_53386210', { min: -8 }], `"${line}" é lido e conta como menos eficiência`);
}

// --- With the site lists: every line of the real items is found ---
const dataFile = path.join(process.env.APPDATA ?? '', 'guia-do-exilado', 'price-data', 'trade-data-en.json');
if (!fs.existsSync(dataFile)) {
  console.log('Sem as listas do trade salvas pelo app: parte com o site pulada (abra uma checagem de preço e rode de novo).');
} else {
  const index = new Map();
  const textById = new Map();
  for (const g of JSON.parse(fs.readFileSync(dataFile, 'utf8')).stats) {
    for (const e of g.entries) {
      textById.set(e.id, e.text);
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
    // The game's own wordings (EE2 matchers, e.g. the two-line Ritual Dagger implicit), like the app.
    for (const c of statCandidates(text)) {
      const hit = lookupStat(index, (id) => textById.get(id), c.key, types);
      if (hit) return { id: hit.id, values: c.values };
    }
    return null;
  };
  const dir = path.join(root, 'scripts', 'fixtures', 'items');
  for (const file of fs.readdirSync(dir)) {
    const item = parseItem(fs.readFileSync(path.join(dir, file), 'utf8'));
    for (const mod of item.mods) {
      const texts = mod.lines.map(lineText);
      for (let i = 0; i < texts.length; i++) {
        const text = texts[i];
        checked++;
        // Like the app: a mod split over several lines matches joined (up to 4 lines).
        const joined = [4, 3, 2].find((n) => i + n <= texts.length && match(texts.slice(i, i + n).join('\n'), typesFor(mod)));
        if (joined) {
          i += joined - 1;
          continue;
        }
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

  // Like EE2: one text on several ids of the site, picked by the item (or all searched together).
  const data = await makePriceData(JSON.parse(fs.readFileSync(dataFile, 'utf8')));
  const pick = (text, itemClass, rarity = 'Rare', name = '') => {
    const m = data.matchStat(text, ['explicit'], { itemClass, rarity, name });
    return m && { id: m.hit.id, twins: m.hit.twins ?? [], values: m.values };
  };
  const spell = pick('16% more Spell Damage', 'Foci');
  same([spell?.id, spell?.twins, spell?.values], ['explicit.stat_3217704906', [], [16]], 'Focus: "more Spell Damage" busca só o id do Focus');
  same(pick('16% more Spell Damage', 'Staves')?.id, 'explicit.stat_2886964002', 'cajado: "more Spell Damage" do cajado');
  same(pick('16% more Spell Damage', 'Wands')?.id, 'explicit.stat_586295982', 'varinha: "more Spell Damage" da varinha');
  same(pick('10% less Spell Damage', 'Staves')?.values, [-10], '"less Spell Damage" vira valor negativo');
  const slow = data.matchStat('10% reduced Movement Speed', ['explicit'], { itemClass: 'Boots', rarity: 'Rare', name: '' });
  same([slow?.key, slow?.values], ['#% increased movement speed', [-10]], '"reduced Movement Speed": texto do site e valor negativo (pseudo de velocidade)');
  const es = data.matchStat('+50 to maximum Energy Shield', ['explicit'], { itemClass: 'Helmets', rarity: 'Rare', name: '' });
  const focus = buildPlan(parseItem(fs.readFileSync(path.join(root, 'scripts', 'fixtures', 'items', 'oracular-focus-more-spell-damage.txt'), 'utf8')), data, 10);
  focus.stats = focus.stats.map((s) => ({ ...s, enabled: /more Spell Damage/.test(s.text) }));
  const ids = buildSearchQuery(focus, 'online', undefined, true).query.stats.flatMap((g) => g.filters.map((f) => f.id));
  same(ids, [spell.id], 'busca simplificada leva o "more Spell Damage" do Focus');
  same([es?.hit.id, data.localOf(es?.hit.id)], ['explicit.stat_3489782002', 'explicit.stat_4052037485'], 'armadura: ES global com a versão (Local) junto, como antes');
  same(pick('Has 2 Charm Slots', 'Belts')?.id, 'explicit.stat_2582079000', 'cinto: Charm Slots do cinto');
  same(pick('+12 to all Attributes', 'Sceptres')?.id, 'explicit.stat_2897413282', 'arma: all Attributes da arma');
  same(pick('+12 to all Attributes', 'Amulets')?.id, 'explicit.stat_1379411836', 'amuleto: all Attributes global');
  same(pick('Dazes on Hit', 'One Hand Maces')?.id, 'explicit.stat_2933846633', 'arma: Dazes on Hit da arma');
  same(pick('Map contains an additional Abyss', 'Tablets'), { id: 'explicit.stat_1070816711', twins: [], values: [] }, 'tábua: "an additional Abyss" sem número no site');
  same(pick('Map contains an additional Abyss', 'Tablets', 'Unique'), { id: 'explicit.stat_3490187949', twins: [], values: [1] }, 'único: "an additional Abyss" = 1 Abyss');
  same(pick('Enemies in your Presence are Blinded', 'Helmets', 'Unique', 'Sandstorm Visage')?.id, 'explicit.stat_1464727508', 'único: escolhe pelo nome');
  same(pick('-1.5 seconds to Minion Revival timer when you cast Bunkerbuster', 'Belts', 'Unique', 'Siegebreaker')?.id, 'explicit.stat_153446468', 'Siegebreaker: menos fora do número no site');
  same(pick('Every 4 seconds, Recover 4 Life for every 0.2 Life Recovery per second from Regeneration', 'Amulets', 'Unique', 'Igniferis')?.id, 'explicit.stat_2262081212', 'Igniferis: número antigo no site');
  same(pick('Whispers of Doom', 'Body Armours', 'Unique')?.id, 'explicit.stat_3849554033', 'keystone fora de joia');
}

if (errors) {
  console.log(`${errors} erro(s) em ${checked} conferências`);
  process.exit(1);
}
console.log(`mods no site: ${checked} conferências OK`);
