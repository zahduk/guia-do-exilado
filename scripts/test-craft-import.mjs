// Usage: node scripts/test-craft-import.mjs
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';

// The app imports without the .ts extension.
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { parseItem } = await import('../renderer/src/parser/item-parser.ts');
const { canSimulate, importCandidates, importItem } = await import('../renderer/src/web/craft/craft-import.ts');
const { CURRENCIES, FLUXES, apply, essenceMaterials, modText, tierMap, tierOf, withRingMods } = await import('../renderer/src/web/craft/craft-engine.ts');

const root = path.resolve(import.meta.dirname, '..');
const dataDir = path.join(root, 'renderer/public/data/craft');
const index = JSON.parse(fs.readFileSync(path.join(dataDir, 'index.json'), 'utf8'));

function load(file) {
  const p = parseItem(fs.readFileSync(path.join(root, 'scripts/fixtures/items', file), 'utf8'));
  for (const slug of importCandidates(p, index.classes)) {
    const data = JSON.parse(fs.readFileSync(path.join(dataDir, slug + '.json'), 'utf8'));
    const r = importItem(p, data);
    if (r) return { p, r };
  }
  return null;
}

const dagger = load('obsidian-dagger-ambush-bleed.txt');
assert.ok(dagger, 'dagger imports');
assert.equal(dagger.r.item.base.name, 'Obsidian Dagger');
assert.equal(dagger.r.item.ilvl, 47);
assert.equal(dagger.r.item.rarity, 'rare');
assert.equal(dagger.r.item.mods.length + dagger.r.missed, 4);
assert.ok(dagger.r.item.mods.length >= 3, 'most dagger mods match: ' + dagger.r.missed + ' missed');
const phys = dagger.r.item.mods.find((m) => m.row.en.includes('increased Physical Damage'));
assert.deepEqual(phys?.vals, [130]);

const bow = load('obliterator-bow.txt');
assert.ok(bow, 'bow imports');
assert.ok(bow.r.item.mods.some((m) => m.fractured), 'fractured mod kept');
assert.ok(bow.r.item.mods.some((m) => m.src === 'desecrated'), 'desecrated mod kept');
console.log('ok (item copiado no simulador)', dagger.r.missed, bow.r.missed);

// The implicit keeps the roll of the copied item, runes come along and what the simulator has no place for is counted.
{
  assert.deepEqual(load('trarthan-cannon.txt').r.item.implicitVals, [33]);
  assert.deepEqual(load('ritual-dagger-corrupted-blood.txt').r.item.implicitVals, [23]);
  assert.equal(load('obsidian-dagger-ambush-bleed.txt').r.item.implicitVals, undefined, 'an implicit without a roll has nothing to keep');
  const anointed = load('amulet-anointed-normal.txt').r;
  const rune = load('behemoth-suit-rune-res.txt').r;
  assert.deepEqual([anointed.missed, anointed.left, rune.missed, rune.left, dagger.r.left], [0, 2, 0, 0, 0]);
  console.log('ok (implícito com o valor do item, runa importada e unção contada)');
}

// The tier shown is the one the game prints, on a modifier from an essence too.
{
  const { p, r } = load('behemoth-suit-rune-res.txt');
  const read = (slug) => JSON.parse(fs.readFileSync(path.join(dataDir, slug + '.json'), 'utf8'));
  const tm = tierMap(read(r.item.slug));
  const crafted = r.item.mods.find((m) => m.src === 'essence');
  assert.equal(modText(crafted, 'en'), '+32% to Lightning Resistance');
  assert.equal(tierOf(tm, crafted.row), p.mods.find((m) => m.origin === 'crafted').tier, 'tier do modificador de essência');
  // The rows of the 1.0 shields have no id. A line only the essence gives (Abyss) is a single tier.
  for (const slug of [r.item.slug, 'Tower_Shields']) {
    const data = read(slug);
    const shown = (name) => tierOf(tierMap(data), essenceMaterials(data).find((m) => m.name === name).row);
    assert.deepEqual(['Lesser Essence of Grounding', 'Essence of Grounding', 'Greater Essence of Grounding', 'Essence of the Abyss'].map(shown), [7, 5, 3, 1], slug);
  }
  console.log('ok (tier de essência igual ao do jogo)');
}

// A pasted item can't break the game's limits: one desecrated, a rare's count per side.
{
  const p = parseItem(fs.readFileSync(path.join(root, 'scripts/fixtures/items', 'obliterator-bow.txt'), 'utf8'));
  const data = JSON.parse(fs.readFileSync(path.join(dataDir, 'Bows.json'), 'utf8'));
  const allFrac = importItem({ ...p, mods: p.mods.map((m) => ({ ...m, origin: 'fractured' })) }, data);
  assert.ok(allFrac.item.mods.every((m) => m.fractured), 'reforged items have several fractured modifiers');
  const allDes = importItem({ ...p, mods: p.mods.map((m) => ({ ...m, origin: 'desecrated' })) }, data);
  assert.equal(allDes.item.mods.filter((m) => m.src === 'desecrated').length, 1);
  const pre = p.mods.filter((m) => m.kind === 'prefix');
  const many = importItem({ ...p, mods: [...p.mods, ...pre, ...pre] }, data);
  assert.ok([1, 2].every((g) => many.item.mods.filter((m) => m.row.gen === g).length <= many.item.cap));
  const magic = importItem({ ...p, rarity: 'Magic', mods: pre.slice(0, 2) }, data);
  assert.equal(magic.item.rarity, pre.length >= 2 ? 'rare' : 'magic', 'two prefixes do not fit a magic item');
  const ring = JSON.parse(fs.readFileSync(path.join(dataDir, 'Rings.json'), 'utf8'));
  const wide = ring.bases.find((b) => b.implicit.some((l) => /\+\d Prefix Modifiers? allowed/.test(l)));
  assert.ok(wide, 'anel com mais prefixos');
  const fams = new Map(ring.mods.filter((r) => r.gen === 1 && r.w > 0).map((r) => [r.fam, r]));
  const rows = [...fams.values()].slice(0, 6);
  const line = (r) => ({ kind: 'prefix', lines: r.en.split('\n').map((text) => [{ text: text.replace(/\(([+-]?\d+(?:\.\d+)?)[—–-][^)]*\)/g, '$1') }]) });
  const wideItem = importItem({ itemClass: 'Rings', rarity: 'Rare', name: 'x', base: wide.name, itemLevel: 82, mods: rows.map(line), properties: [], attrs: [] }, ring);
  assert.ok(wideItem.item.mods.length > 3, `${wide.name}: ${wideItem.item.mods.length} prefixos`);
  console.log('ok (limites do jogo na importação)');
}
{
  const can = (itemClass, base, rarity = 'Rare') => canSimulate({ itemClass, base, rarity }, index.classes);
  assert.deepEqual(['Tablet', 'Waystones', 'Relics', 'Life Flasks', 'Charms'].map((c) => can(c, 'x')), [false, false, false, false, false]);
  assert.deepEqual([can('Rings', 'Ruby Ring'), can('Jewels', 'Ruby'), can('Rings', 'Ruby Ring', 'Unique')], [true, true, false]);
  console.log('ok (quem abre no simulador)');
}
{
  // "Desecrated Prefix" is a modifier the player has not revealed yet: it takes a place on the item.
  const tiara = fs.readFileSync(path.join(root, 'scripts/fixtures/items/tiara-unrevealed-prefix.txt'), 'utf8');
  const suffix = tiara.replace(/\{ Crafted Suffix[^\n]*\n[^\n]*\n/, '').replace('{ Prefix Modifier "Veiled" }', '{ Suffix Modifier "Veiled" }').replace('Desecrated Prefix', 'Desecrated Suffix');
  for (const [text, gen, total] of [[tiara, 1, 6], [suffix, 2, 5]]) {
    const p = parseItem(text);
    const data = JSON.parse(fs.readFileSync(path.join(dataDir, 'Helmets_int.json'), 'utf8'));
    const r = importItem(p, data);
    assert.deepEqual(r.item.mods.filter((m) => m.unrevealed).map((m) => [m.row.gen, m.src]), [[gen, 'desecrated']]);
    assert.deepEqual([r.item.mods.length, r.missed], [total, 0]);
  }
  console.log('ok (modificador profanado ainda escondido)');
}
{
  // PoE2DB writes the three attributes in one line; the item has only its own.
  const data = JSON.parse(fs.readFileSync(path.join(dataDir, 'Amulets.json'), 'utf8'));
  for (const attr of ['Strength', 'Dexterity', 'Intelligence']) {
    const r = importItem(parseItem(`Item Class: Amulets\nRarity: Rare\nTest Thing\nJade Amulet\n--------\nItem Level: 82\n--------\n{ Suffix Modifier "of the Essence" — Attribute }\n9(7-10)% increased ${attr}`), data);
    assert.deepEqual([r.item.mods.map((m) => m.row.en), r.missed], [[`(7—10)% increased ${attr}`], 0]);
  }
  console.log('ok (essência perfeita de infinitude copiada do jogo)');
}

// An item of the pasted character comes in Path of Building's own text, not the game's.
{
  const { isPobItem, openPobItem } = await import('../renderer/src/web/craft/pob-item.ts');
  const { parseItems } = createRequire(import.meta.url)('../main/src/pob/pob-build-data.cjs');
  const all = index.classes.map((c) => JSON.parse(fs.readFileSync(path.join(dataDir, c.slug + '.json'), 'utf8')));
  const { rawById, byId } = parseItems(fs.readFileSync(path.join(root, 'scripts/fixtures/follow/pob-zahduk.xml'), 'utf8'));
  const opened = [...rawById].filter(([, raw]) => /^Rarity: RARE/.test(raw)).map(([id, raw]) => ({ item: byId.get(id), o: openPobItem(raw, all) }));
  assert.equal(opened.length, 7);
  for (const { item, o } of opened) {
    assert.equal(o?.r.item.base.name, item.base);
    assert.equal(o.r.missed, 0, item.name);
  }
  // [family, level of the row, tier, source, text]: corruption, quality and older leagues leave values above the range, and they stay.
  const seen = (name) => {
    const { d, r } = opened.find((x) => x.item.name === name).o;
    return r.item.mods.map((m) => [m.row.fam, m.row.lvl, tierOf(tierMap(d), m.row), m.src, modText(m, 'en')]);
  };
  assert.deepEqual(seen('Grim Corona'), [
    ['DefencesPercent', 65, 1, 'explicit', '134% increased Energy Shield'],
    ['IncreasedLife', 16, 8, 'explicit', '+34 to maximum Life'],
    ['ItemFoundRarityIncrease', 40, 1, 'explicit', '15% increased Rarity of Items found'],
    ['ColdResistance', 50, 4, 'explicit', '+29% to Cold Resistance'],
    ['LifeRegeneration', 58, 1, 'explicit', '22.9 Life Regeneration per second'],
    ['BaseLocalDefences', 60, 1, 'explicit', '+72 to maximum Energy Shield'],
  ]);
  assert.deepEqual(seen('Demon Clasp'), [
    ['IncreaseSocketedGemLevel', 75, 1, 'explicit', '+4 to Level of all Spell Skills'],
    ['SpellDamage', 75, 1, 'explicit', '42% increased Spell Damage'],
    ['IncreasedMana', 82, 1, 'explicit', '+188 to maximum Mana'],
    ['ItemFoundRarityIncrease', 40, 1, 'explicit', '18% increased Rarity of Items found'],
    ['IncreasedCastSpeed', 66, 1, 'explicit', '35% increased Cast Speed'],
    ['BaseSpirit', 54, 1, 'explicit', '+50 to Spirit'],
  ]);
  assert.deepEqual(seen('Rapture Spiral').map((x) => [x[2], x[3], x[4]]), [
    [1, 'explicit', '44% increased effect of Arcane Surge on you'],
    [1, 'explicit', '24% increased Cast Speed'],
    [3, 'explicit', '+26 to Intelligence'],
    [2, 'explicit', '+23% to Chaos Resistance'],
    [1, 'essence', '8% increased maximum Mana'],
    [3, 'explicit', '+133 to maximum Mana'],
  ]);
  assert.deepEqual(seen('Wrath Star').map((x) => [x[1], x[4]])[1], [70, '+184 to maximum Mana']);
  // No tags in this code: the two "maximum Energy Shield" lines are told apart, and every roll stays as it is.
  const robe = opened.find((x) => x.item.name === 'Victory Sanctuary').o.r.item;
  const texts = robe.mods.map((m) => modText(m, 'en')).sort();
  assert.deepEqual(texts, ['+29 to maximum Energy Shield\n42% increased Energy Shield', '+31% to Cold Resistance', '+37% to Fire Resistance', '+89 to maximum Energy Shield', '108% increased Energy Shield', '30% reduced Attribute Requirements'].sort());
  assert.equal(robe.sockets, 3);
  // Runes and quality come along with the item.
  const got = (name) => opened.find((x) => x.item.name === name).o.r.item;
  assert.deepEqual([got('Grim Corona').socketed.map((s) => s.name.en), got('Grim Corona').quality], [['Perfect Iron Rune'], { value: 20 }]);
  assert.deepEqual([robe.socketed.length, robe.quality], [3, { value: 24 }]);
  assert.deepEqual([got('Demon Clasp').socketed, got('Demon Clasp').quality], [[], undefined]);
  for (const { item, o } of opened) {
    const runes = (rawById.get([...byId].find(([, v]) => v === item)[0]).match(/^Rune: (?!None)/gm) ?? []).length;
    assert.equal(o.r.item.socketed.length, runes, item.name);
  }

  const tagged = openPobItem(
    ['Rarity: RARE', 'Test Thing', 'Warmonger Bow', 'Crafted: true', 'Item Level: 81', 'Sockets: S S', 'Implicits: 1', '{enchant}{rune}40% increased Physical Damage', '{prefix}{range:1}(135-154)% increased Physical Damage', '{prefix}{fractured}{range:1,0}Adds (16-24) to (28-42) Physical Damage', '{suffix}{desecrated}{range:0}+(3-4) to Level of all Projectile Skills', 'Corrupted'].join('\n'),
    all,
  ).r;
  assert.equal(tagged.missed, 0);
  assert.deepEqual([tagged.item.ilvl, tagged.item.sockets, tagged.item.corrupted], [81, 2, true]);
  assert.deepEqual(tagged.item.mods.map((m) => modText(m, 'en')), ['154% increased Physical Damage', 'Adds 24 to 28 Physical Damage', '+3 to Level of all Projectile Skills']);
  assert.deepEqual(tagged.item.mods.map((m) => m.fractured), [false, true, false]);

  assert.equal(openPobItem('Rarity: MAGIC\nBlazing Ruby Ring of the Whelpling\nItem Level: 40\nImplicits: 0', all)?.r.item.base.name, 'Ruby Ring');
  assert.equal(openPobItem('Rarity: MAGIC\nOpaque Ultimate Life Flask of the Medic\nImplicits: 0', all), null, 'flasks have no class');
  assert.ok(isPobItem([...rawById.values()][0]) && !isPobItem('Item Class: Bows\nRarity: Rare'));
  console.log('ok (item do Path of Building no simulador)');
}

// What the menu of My character and the picker of the Craft tab let through, and a jewel of the tree.
{
  const { craftBlock } = await import('../renderer/src/web/my-character/craft-block.ts');
  const { openPobItem } = await import('../renderer/src/web/craft/pob-item.ts');
  const { activeStageFromPobXml } = createRequire(import.meta.url)('../main/src/follow/pob-follow.cjs');
  const why = (slot, rarity, raw = 'x') => craftBlock({ slot, rarity, raw });
  assert.deepEqual([why('weapon', 'rare'), why('body', 'normal'), why('jewel', 'magic')], ['', '', '']);
  assert.deepEqual([why('ring1', 'UNIQUE'), why('jewel', 'unique')], ['character.item.unique', 'character.item.unique']);
  assert.deepEqual([why('flask1', 'magic'), why('charm2', 'unique')], ['character.item.flask', 'character.item.flask']);
  assert.equal(why('helmet', 'rare', ''), 'character.item.jewel', 'no text, nothing to open');

  const all = index.classes.map((c) => JSON.parse(fs.readFileSync(path.join(dataDir, c.slug + '.json'), 'utf8')));
  const stage = activeStageFromPobXml(fs.readFileSync(path.join(root, 'scripts/fixtures/follow/pob-zahduk.xml'), 'utf8'));
  for (const item of [...stage.items, ...stage.jewels.map((j) => j.item)]) assert.equal(!!openPobItem(item.raw, all), !craftBlock(item), item.name);

  const jewel = openPobItem('Rarity: RARE\nTest Eye\nSapphire\nItem Level: 82\nImplicits: 0\n12% increased Spell Damage\n10% increased Mana Regeneration Rate', all);
  assert.deepEqual([jewel?.d.slug, jewel?.r.item.base.name, jewel?.r.item.rarity], ['Sapphire', 'Sapphire', 'rare']);
  assert.deepEqual([jewel.r.item.mods.length, jewel.r.missed], [2, 0], 'the jewel keeps its modifiers');
  console.log('ok (itens do personagem que entram no Craft)');
}

// Sockets over the picture of a copied item (its runes only show their effects) and of a trade listing.
{
  const { socketNames } = await import('../renderer/src/web/price-check/item-editor/empty-sockets.ts');
  const { toTip } = await import('../renderer/src/web/price-check/trade/price-tip.ts');
  const augments = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/augments.json'), 'utf8'));
  const copied = (name) => socketNames(parseItem(fs.readFileSync(path.join(root, 'scripts/fixtures/items', name), 'utf8')), augments);
  assert.deepEqual(copied('behemoth-suit-rune-res.txt'), ['Greater Glacial Rune', 'Greater Glacial Rune']);
  assert.deepEqual(copied('breach-ring.txt'), []);
  // One rune with its effect doubled is still one rune.
  const doubled = parseItem(fs.readFileSync(path.join(root, 'scripts/fixtures/items/behemoth-suit-rune-res.txt'), 'utf8').replace('Gain 1 Tailwind when you enter Stealth', '100% increased effect of Socketed Augment Items'));
  assert.deepEqual(socketNames(doubled, augments), ['Greater Glacial Rune', '']);
  const listing = { typeLine: 'Vile Robe', baseType: 'Vile Robe', sockets: [{}, {}, {}], socketedItems: [{ typeLine: 'Greater Desert Rune', socket: 2 }, { baseType: 'Iron Rune', socket: 0 }] };
  assert.deepEqual([toTip(listing).sockets, toTip(listing).base, toTip({ typeLine: 'Ruby Ring' }).sockets], [['Iron Rune', '', 'Greater Desert Rune'], 'Vile Robe', undefined]);
  console.log('ok (soquetes na imagem do item)');
}

// The Copy button writes what the game would: quality, final numbers, sockets, runes and implicits.
{
  const { craftItemText } = await import('../renderer/src/web/craft/craft-text.ts');
  const parts = (file, cls) => craftItemText(load(file).r.item, cls).split('\n--------\n');
  const suit = parts('behemoth-suit-rune-res.txt', 'Body Armours');
  assert.deepEqual(suit.slice(0, 7), ['Item Class: Body Armours\nRarity: Rare\nReckoner Jacket\nReckoner Jacket', 'Quality: +20% (augmented)\nEvasion Rating: 924 (augmented)\nEnergy Shield: 293 (augmented)', 'Requires: Level 61, 58 Dex, 58 Int', 'Sockets: S S ', 'Item Level: 80', '+36% to Cold Resistance (rune)', 'Gain 1 Tailwind when you enter Stealth (implicit)']);
  assert.match(suit[7], /^\+40 to Evasion Rating\n/);

  // The app reads its own copy back with the same runes and quality.
  for (const [file, cls] of [['behemoth-suit-rune-res.txt', 'Body Armours'], ['obliterator-bow.txt', 'Bows'], ['snare-trap-cannot-use.txt', 'Traps']]) {
    const { r } = load(file);
    const p = parseItem(craftItemText(r.item, cls));
    const back = importCandidates(p, index.classes).map((slug) => importItem(p, JSON.parse(fs.readFileSync(path.join(dataDir, slug + '.json'), 'utf8')))).find(Boolean);
    assert.deepEqual([back.item.base.name, back.item.quality, back.item.sockets, back.item.socketed.map((s) => s.name.en)], [r.item.base.name, r.item.quality, r.item.sockets, r.item.socketed.map((s) => s.name.en)], file);
  }
  const plain = { ...load('obliterator-bow.txt').r.item, rarity: 'normal', mods: [], socketed: [], quality: undefined };
  assert.doesNotMatch(craftItemText(plain, 'Bows'), /Quality|\(rune\)|--------\n--------/);
  assert.equal(craftItemText(plain, 'Bows').split('\n')[3], '--------', 'a normal item has one name line');
  assert.match(craftItemText({ ...plain, quality: { kind: 'defences', value: 20 } }, 'Bows'), /Quality \(Defence Modifiers\): \+20% \(augmented\)/);
  // Without the "{ Prefix Modifier }" lines nothing tells which modifier is which: they count as left out, never as a full import.
  const bare = parseItem(craftItemText(load('obliterator-bow.txt').r.item, 'Bows'));
  assert.equal(importItem(bare, JSON.parse(fs.readFileSync(path.join(dataDir, 'Bows.json'), 'utf8'))).missed, load('obliterator-bow.txt').r.item.mods.length);
  // The skill of a base with its level is a section of its own, without a header, and is not a modifier.
  const trap = fs.readFileSync(path.join(root, 'scripts/fixtures/items/snare-trap-cannot-use.txt'), 'utf8');
  const levelled = trap.replace(/Grants Skill: (?!Level)/, 'Grants Skill: Level 11 ');
  assert.notEqual(levelled, trap);
  assert.equal(importItem(parseItem(levelled), JSON.parse(fs.readFileSync(path.join(dataDir, 'Traps.json'), 'utf8'))).missed, load('snare-trap-cannot-use.txt').r.missed);
  console.log('ok (botão Copiar leva qualidade, encaixes e runas)');
}

// A modifier with decimals keeps them under a catalyst even when it rolled a whole number: 3 is 3.6 with 20%, not 3.
{
  const { shownMod } = await import('../renderer/src/web/craft/craft-quality.ts');
  const rings = JSON.parse(fs.readFileSync(path.join(dataDir, 'Rings.json'), 'utf8'));
  const row = rings.mods.find((r) => /^\(\d+\.\d.*Life Regeneration per second/.test(r.en));
  const life = rings.mods.find((r) => /^\+\(\d+.*to maximum Life$/.test(r.en));
  const at = (r, v) => shownMod({ quality: { kind: 'life', value: 20 } }, { row: r, vals: [v] }, 'en').match(/[\d.]+/)[0];
  assert.deepEqual([at(row, 2.9), at(row, 3), at(row, 9), at(life, 79)], ['3.4', '3.6', '10.8', '94']);
  const ring = parseItem(fs.readFileSync(path.join(root, 'scripts/fixtures/items/breach-ring.txt'), 'utf8').replace(/\{ Prefix Modifier[^}]*\}\r?\n[^\n]*/, '{ Suffix Modifier "x" (Tier: 1) — Life  — 20% Increased }\n3(2.1-3) Life Regeneration per second'));
  assert.ok(ring.mods.some((m) => m.lines.flat().some((p) => p.shown === '3.6')), 'price check shows the same');
  console.log('ok (catalisador guarda a casa decimal da faixa)');
}

// Equal runes with decimals add up like on the item, whatever the sum looks like in binary (0.35 x 3).
{
  const { boosted, runeLines, solveRunes } = await import('../renderer/src/web/craft/craft-runes.ts');
  const all = new Map(index.classes.flatMap((c) => (JSON.parse(fs.readFileSync(path.join(dataDir, c.slug + '.json'), 'utf8')).sockets ?? []).filter((s) => !s.limit && /\d\.\d/.test(s.en)).map((s) => [s.en, s])));
  assert.ok(all.size > 3);
  for (const s of all.values()) for (const factor of [1, 1.6, 2]) for (const n of [1, 2, 3, 4]) {
    const lines = runeLines(Array(n).fill(s), factor, 'en').flatMap((r) => r.text.split('\n'));
    assert.ok(solveRunes(lines, [s], 4, factor), `${n} x ${s.name.en} (${factor})`);
  }
  assert.equal(boosted('0.35%', 2), '0.7%');
  console.log('ok (soma de runas com decimal)');
}

// Every rune, soul core and idol has a picture for the socket, and the card adds up equal ones.
{
  const { EMPTY_SOCKET, socketArt } = await import('../renderer/src/web/ui/socket-art.ts');
  const { runeLines } = await import('../renderer/src/web/craft/craft-runes.ts');
  const pub = path.join(root, 'renderer/public');
  const icons = Object.assign({}, ...['icons.json', 'icons-extra.json'].map((f) => { const j = JSON.parse(fs.readFileSync(path.join(pub, 'data', f), 'utf8')); return j.names ?? j; }));
  const sockets = new Map(index.classes.flatMap((c) => JSON.parse(fs.readFileSync(path.join(dataDir, c.slug + '.json'), 'utf8')).sockets ?? []).map((s) => [s.name.en, s]));
  assert.ok(fs.existsSync(path.join(pub, EMPTY_SOCKET)));
  const without = [];
  for (const name of sockets.keys()) {
    const art = socketArt(name);
    if (art) assert.ok(fs.existsSync(path.join(pub, art)), art);
    else if (!icons[name.toLowerCase()] && !icons[name.replace(/^(Lesser|Greater|Perfect) /, '').toLowerCase()]) without.push(name);
  }
  assert.deepEqual(without, [], 'sem desenho no encaixe');
  assert.deepEqual([socketArt('Perfect Iron Rune'), socketArt('Something Else'), socketArt('constructor')], ['icons/sockets/endgame-rune.webp', '', '']);

  const rune = (en, pt = '', name = 'X') => ({ name: { en: name, pt: '' }, fam: '', en, pt });
  const lines = (list, factor = 1, lang = 'en') => runeLines(list, factor, lang).map((l) => [l.count, l.text]);
  const iron = rune('20% increased Physical Damage', 'Dano Físico aumentado em 20%');
  const fire = rune('Adds 4 to 6 Fire Damage');
  assert.deepEqual(lines([iron, iron, fire], 1, 'pt'), [[2, 'Dano Físico aumentado em 40%'], [1, 'Adds 4 to 6 Fire Damage']], 'runas iguais somam numa linha');
  assert.deepEqual(lines([fire, fire]), [[2, 'Adds 8 to 12 Fire Damage']]);
  const regen = rune('Regenerate 0.35% of maximum Life per second');
  assert.deepEqual(lines([regen, regen]), [[2, 'Regenerate 0.7% of maximum Life per second']], 'a soma não sobra casa decimal');
  assert.deepEqual(lines([regen], 1.5), [[1, 'Regenerate 0.52% of maximum Life per second']]);
  for (const text of ['Convert 100% of Requirements to Strength', '+1 to Deflection Rating per 10 maximum Runic Ward']) assert.deepEqual(lines([rune(text), rune(text)]).map(([n]) => n), [1, 1], text);
  assert.deepEqual(lines([]), []);
  console.log('ok (desenho dos encaixes e soma das runas)', sockets.size);
}

// Card numbers, augments of a copied item and catalyst quality, checked against what the game and Path of Building print.
{
  const { craftProps } = await import('../renderer/src/web/craft/craft-stats.ts');
  const { openPobItem } = await import('../renderer/src/web/craft/pob-item.ts');
  const { parseItems } = createRequire(import.meta.url)('../main/src/pob/pob-build-data.cjs');
  const all = index.classes.map((c) => JSON.parse(fs.readFileSync(path.join(dataDir, c.slug + '.json'), 'utf8')));
  const names = (item) => item.socketed.map((s) => s.name.en);

  const { rawById } = parseItems(fs.readFileSync(path.join(root, 'scripts/fixtures/follow/pob-zahduk.xml'), 'utf8'));
  let checked = 0;
  for (const raw of rawById.values()) {
    const o = openPobItem(raw, all);
    if (!o) continue;
    const props = craftProps(o.r.item, 'en');
    for (const [, label, value] of raw.matchAll(/^(Evasion|Energy Shield|Spirit): (\d+)/gm)) {
      assert.ok(props.includes(`${label === 'Evasion' ? 'Evasion Rating' : label}: ${value}`), `${raw.split('\n')[1]}: ${label} ${value} em ${props.join('; ')}`);
      checked++;
    }
  }
  assert.ok(checked >= 6, 'valores impressos conferidos');

  const behemoth = load('behemoth-suit-rune-res.txt').r.item;
  assert.deepEqual([names(behemoth), behemoth.quality], [['Greater Glacial Rune', 'Greater Glacial Rune'], { value: 20 }]);
  assert.deepEqual(craftProps(behemoth, 'pt').filter((p) => /Evas|Escudo/.test(p)), ['Evasão: 924', 'Escudo de Energia: 293']);
  assert.deepEqual(names(load('snare-trap-cannot-use.txt').r.item), ['Iron Rune', 'Greater Iron Rune']);
  assert.deepEqual(craftProps(load('trarthan-cannon.txt').r.item, 'en').slice(0, 3), ['Physical Damage: 79-170', 'Critical Hit Chance: 5%', 'Attacks per Second: 1.4']);
  assert.equal(load('obliterator-bow.txt').r.item.socketed.length, 2);

  const amulet = openPobItem('Rarity: RARE\nTest Charm\nGold Amulet\nCatalyst: Flesh\nCatalystQuality: 20\nItem Level: 82\nImplicits: 0\n+30 to maximum Life', all);
  assert.deepEqual(amulet.r.item.quality, { kind: 'life', value: 20 });
  // A rune that allows one more suffix lets the fourth one in.
  const suffixes = ['+30% to Lightning Resistance', '+15% to Chaos Resistance', '+30% to Fire Resistance', '+30% to Cold Resistance'].map((l) => `{suffix}${l}`);
  const helm = (runes) => openPobItem(['Rarity: RARE', 'Test Crown', 'Ancestral Tiara', 'Item Level: 82', 'Sockets: S', ...runes, 'Implicits: 0', ...suffixes].join('\n'), all).r;
  assert.deepEqual([helm([]).item.mods.length, helm([]).missed], [3, 1]);
  const extra = helm(["Rune: Serle's Triumph"]);
  assert.deepEqual([extra.item.mods.length, extra.missed, names(extra.item)], [4, 0, ["Serle's Triumph"]]);
  const copy = fs.readFileSync(path.join(root, 'scripts/fixtures/items/breach-ring.txt'), 'utf8').replace(/\r/g, '').replace('--------', '--------\nQuality (Defence Modifiers): +20% (augmented)\n--------');
  const p = parseItem(copy);
  const ring = importCandidates(p, index.classes).map((slug) => importItem(p, JSON.parse(fs.readFileSync(path.join(dataDir, slug + '.json'), 'utf8')))).find(Boolean);
  assert.deepEqual(ring.item.quality, { kind: 'defences', value: 20 });

  // Quality: the modifiers of its kind grow on the card and in the copied text; the rolls stay the ones before it.
  const { maxQuality, qualityCap, qualityUse, shownMod } = await import('../renderer/src/web/craft/craft-quality.ts');
  const { craftItemText } = await import('../renderer/src/web/craft/craft-text.ts');
  const life = amulet.r.item;
  assert.deepEqual([life.mods[0].vals, shownMod(life, life.mods[0], 'en'), shownMod(life, life.mods[0], 'pt')], [[30], '+36 to maximum Life', '+36 de vida máxima']);
  assert.match(craftItemText(life, 'Amulets'), /Quality \(Life Modifiers\): \+20% \(augmented\)[^]*\+36 to maximum Life/);
  assert.equal(shownMod({ ...life, quality: { kind: 'mana', value: 20 } }, life.mods[0], 'en'), '+30 to maximum Life');
  // The base implicit grows too, on the card and in the copied text.
  const { shownImplicits } = await import('../renderer/src/web/craft/craft-quality.ts');
  const sapphire = (kind) => ({ base: { implicit: ['+(20—30)% to Cold Resistance', 'Grants Skill: Level 11 Herald of Ice'] }, quality: { kind, value: 20 } });
  assert.deepEqual(shownImplicits(sapphire('cold'), ['+25% de Resistência a Frio', 'x 11']), ['+30% de Resistência a Frio', 'x 11']);
  assert.deepEqual(shownImplicits(sapphire('fire'), ['+25% de Resistência a Frio']), ['+25% de Resistência a Frio']);
  // The game copies the rolls before the bonus and says how much each one grows.
  const copied = importItem(parseItem(copy.replace('of the Titan" (Tier: 1) — Attribute', 'of the Titan" (Tier: 1) — Attribute — 20% Increased').replace('Defence Modifiers', 'Attribute Modifiers')), JSON.parse(fs.readFileSync(path.join(dataDir, 'Rings.json'), 'utf8')));
  const strength = copied.item.mods.find((m) => /Strength/.test(m.row.en));
  assert.deepEqual([strength.vals, shownMod(copied.item, strength, 'en')], [[31], '+37 to Strength']);
  assert.deepEqual([maxQuality(copied.item), maxQuality(life)], [40, 20]);
  const byClass = (slug) => qualityUse(all.find((d) => d.slug === slug));
  assert.deepEqual(['Bows', 'Wands', 'Foci', 'Bucklers', 'Boots_dex', 'Rings', 'Amulets', 'Ruby', 'Belts', 'Quivers'].map(byClass), ['plain', 'plain', 'plain', 'plain', 'plain', 'catalyst', 'catalyst', 'catalyst', '', '']);
  assert.deepEqual([qualityCap({ ...behemoth, corrupted: undefined }, 'plain'), qualityCap({ ...behemoth, corrupted: true }, 'plain'), qualityCap({ ...behemoth, quality: { value: 30 } }, 'plain')], [20, 23, 30]);
  assert.deepEqual(craftProps({ ...behemoth, quality: undefined }, 'en').filter((p) => /Eva|Shield/.test(p)), ['Evasion Rating: 770', 'Energy Shield: 244']);
  console.log('ok (números do cartão, runas do item copiado, catalisador e qualidade)');
}

// Values above the range, corruption enchantments and modifiers from alloys, runes and Liquid Emotions.
{
  const { openPobItem } = await import('../renderer/src/web/craft/pob-item.ts');
  const all = index.classes.map((c) => JSON.parse(fs.readFileSync(path.join(dataDir, c.slug + '.json'), 'utf8')));
  const pob = (base, lines, implicits = []) => openPobItem(['Rarity: RARE', 'Test Thing', base, 'Item Level: 83', `Implicits: ${implicits.length}`, ...implicits, ...lines].join('\n'), all);
  const texts = (o) => o.r.item.mods.map((m) => [modText(m, 'en'), m.src]);

  const helmet = pob('Ancestral Tiara', ['134% increased Energy Shield', '+48% to Cold Resistance']);
  const divine = apply(helmet.r.item, helmet.d, CURRENCIES.find((m) => m.id === 'divine'), [], () => 0.999);
  assert.deepEqual(divine.item.mods.map((m) => modText(m, 'en')), ['100% increased Energy Shield', '+45% to Cold Resistance'], 'the Divine Orb rolls inside the range again');
  const flux = apply(helmet.r.item, helmet.d, FLUXES.find((m) => m.id === 'flux:fire'), [], () => 0.5);
  assert.equal(modText(flux.added[0], 'en'), '+45% to Fire Resistance', 'a new modifier never starts above its range');

  const corrupted = pob('Vaal Gloves', ['+24% to Fire Resistance', 'Corrupted'], ['{enchant}{rune}64% increased Armour, Evasion and Energy Shield', '{enchant}Damage Penetrates 12% Fire Resistance', '{enchant}20% increased Energy Shield']);
  assert.deepEqual(corrupted.r.item.enchants?.map((m) => modText(m, 'en')), ['Damage Penetrates 12% Fire Resistance', '20% increased Energy Shield']);
  assert.deepEqual([corrupted.r.missed, corrupted.r.item.mods.length, corrupted.r.item.corrupted], [0, 1, true]);
  assert.deepEqual([corrupted.r.left, pob('Gold Amulet', [], ['{enchant}Allocates Paragon']).r.left, pob('Gold Amulet', []).r.left], [1, 1, 0], 'the rune and the anointment are counted apart');
  assert.deepEqual(pob('Gold Amulet', [], ['{range:0.5}(12-20)% increased Rarity of Items found']).r.item.implicitVals, [16]);
  assert.deepEqual([pob('Gold Amulet', [], ['{enchant}Allocates Paragon']).r.item.enchants, pob('Gold Amulet', []).r.missed], [undefined, 0]);

  const boots = pob('Blacksteel Sabatons', ['28% increased Runic Ward', '+15 to Spirit', '21% increased Cooldown Recovery Rate']);
  assert.deepEqual([boots.r.missed, texts(boots)], [0, [['28% increased Runic Ward', 'essence'], ['+15 to Spirit', 'essence'], ['21% increased Cooldown Recovery Rate', 'explicit']]]);
  const gloves = pob('Vaal Gloves', ['44% increased Ignite Magnitude']);
  assert.deepEqual([gloves.r.missed, texts(gloves)], [0, [['44% increased Ignite Magnitude', 'explicit']]]);

  const copied = (cls, base, mods) => {
    const p = parseItem(`Item Class: ${cls}\nRarity: Rare\nTest Thing\n${base}\n--------\nItem Level: 83\n--------\n${mods}`);
    return importCandidates(p, index.classes).map((slug) => importItem(p, all.find((d) => d.slug === slug))).filter(Boolean)[0];
  };
  const game = copied('Boots', 'Blacksteel Sabatons', '{ Crafted Prefix Modifier "Verisium" }\n28(24-30)% increased Runic Ward\n{ Suffix Modifier "of the Magma" (Tier: 2) }\n+38(36-40)% to Fire Resistance\n{ Crafted Suffix Modifier "of the Stars" }\n+15(10-15) to Spirit');
  assert.deepEqual([game.missed, texts({ r: game })], [0, [['28% increased Runic Ward', 'essence'], ['+38% to Fire Resistance', 'explicit'], ['+15 to Spirit', 'essence']]]);
  const jewel = copied('Jewels', 'Ruby', '{ Crafted Suffix Modifier "of Melancholy" (Tier: 1) }\nDebilitate Enemies on Hit while you have an Emerald and a Sapphire socketed in your tree');
  assert.deepEqual([jewel.missed, jewel.item.mods.length], [0, 1]);
  console.log('ok (valor acima da faixa, encantamento, ligas e runas)');
}

// Card numbers worked out by hand: (base + flat) x increased x quality; block, reload and elemental damage take no quality.
{
  const { craftProps } = await import('../renderer/src/web/craft/craft-stats.ts');
  const card = (props, ptProps, mods, lang) => craftProps({ base: { implicit: [], props, ptProps }, mods: mods.map((en) => ({ row: { en, pt: en, tags: [] }, vals: [] })), socketed: [], quality: { value: 20 } }, lang);
  const shield = [
    ['Armour: 100', 'Block chance: 25%'],
    ['Armadura: 100', 'Chance de Bloqueio: 25%'],
    ['+20 to Armour', '50% increased Armour', '10% increased Armour and Evasion', '+5% to Block chance', '20% increased Block chance'],
  ];
  // Armour: (100 + 20) x 1.6 x 1.2 = 230.4. Block: (25 + 5) x 1.2 = 36.
  assert.deepEqual(card(...shield, 'en'), ['Armour: 230', 'Block chance: 36%']);
  assert.deepEqual(card(...shield, 'pt'), ['Armadura: 230', 'Chance de Bloqueio: 36%']);
  const crossbow = [
    ['Physical Damage: 10-20', 'Fire Damage: 10-20', 'Attacks per Second: 1.6', 'Reload Time: 0.8'],
    ['Dano Físico: 10-20', 'Dano de Fogo: 10-20', 'Ataques por Segundo: 1.6', 'Tempo de Recarga: 0.8'],
    ['50% increased Physical Damage', 'Adds 5 to 9 Fire Damage', 'Adds 3 to 7 Cold Damage', '25% increased Attack Speed'],
  ];
  // Physical: 10 x 1.5 x 1.2 = 18, 20 x 1.5 x 1.2 = 36. Reload: 0.8 / 1.25 = 0.64.
  assert.deepEqual(card(...crossbow, 'en'), ['Physical Damage: 18-36', 'Cold Damage: 3-7', 'Fire Damage: 15-29', 'Attacks per Second: 2', 'Reload Time: 0.64']);
  assert.deepEqual(card(...crossbow, 'pt'), ['Dano Físico: 18-36', 'Dano de Frio: 3-7', 'Dano de Fogo: 15-29', 'Ataques por Segundo: 2', 'Tempo de Recarga: 0.64']);
  console.log('ok (armadura, bloqueio, recarga e dano elemental no cartão)');
}

// A rune the app does not know counts as left out, in an item copied from the game and in one from Path of Building.
{
  const { openPobItem } = await import('../renderer/src/web/craft/pob-item.ts');
  const bows = JSON.parse(fs.readFileSync(path.join(dataDir, 'Bows.json'), 'utf8'));
  const copied = importItem(parseItem('Item Class: Bows\nRarity: Normal\nObliterator Bow\n--------\nSockets: S S\n--------\nItem Level: 82\n--------\nMakes you dance (rune)'), bows);
  assert.deepEqual([copied.left, copied.item.socketed.length], [1, 0]);
  const pob = openPobItem('Rarity: NORMAL\nObliterator Bow\nItem Level: 82\nSockets: S S\nRune: Dancing Rune\nRune: None\nImplicits: 1\n{rune}Makes you dance', [bows]);
  assert.deepEqual([pob.r.left, pob.r.item.socketed.length], [1, 0]);
  console.log('ok (runa desconhecida conta como item de fora)');
}

// ---------- Every kind of modifier, enchantment and rune a copied item can bring ----------
const { withoutHiddenStats } = await import('../renderer/src/web/craft/craft-runes.ts');
// As the app loads it.
const read = (slug) => withoutHiddenStats(JSON.parse(fs.readFileSync(path.join(dataDir, slug + '.json'), 'utf8')));

// What a rare item with these lines becomes in the simulator.
const paste = (slug, lines, { base = read(slug).bases[0].name, extra = '', end = '' } = {}) =>
  importItem(parseItem(`Item Class: ${read(slug).title.en}\nRarity: Rare\nTest Thing\n${base}\n${extra}--------\nItem Level: 82\n--------\n${lines}${end}`), read(slug));
{
  // Corruption enchantments: the basic one and the one the Orbs of Sacrifice raise differ only by the number.
  const enchants = (slug, line) => paste(slug, `{ Corruption Enhancement }\n${line}`, { end: '\n--------\nCorrupted' }).item.enchants?.map((m) => modText(m, 'en'));
  for (const [slug, ...lines] of [
    ['Bows', '7(6-8)% increased Attack Speed', 'Bow Attacks fire 1 additional Arrows', 'Bow Attacks fire 2 additional Arrows'],
    ['Staves', '+1 to Level of all Cold Spell Skills', '+2 to Level of all Cold Spell Skills'],
    ['Amulets', 'Leech 3% of Physical Attack Damage as Life', 'Leech 9% of Physical Attack Damage as Life'],
  ])
    assert.deepEqual(lines.map((l) => enchants(slug, l)), lines.map((l) => [l.replace(/\(.*?\)/, '')]), slug);
  console.log('ok (encantamento de corrupção com o valor dele)');
}
{
  // The game prints the tier and the range without the catalyst's bonus: that is what the simulator keeps, with the quality beside it.
  const life = '{ Prefix Modifier "Virile" (Tier: 3) — Life — 20% Increased }\n+116(100-119) to maximum Life';
  const quality = (kind) => paste('Amulets', life, { extra: `--------\nQuality (${kind} Modifiers): +20% (augmented)\n` }).item;
  const amulet = quality('Life');
  assert.deepEqual([amulet.mods.map((m) => modText(m, 'en')), amulet.mods.map((m) => tierOf(tierMap(read('Amulets')), m.row)), amulet.quality], [['+116 to maximum Life'], [3], { kind: 'life', value: 20 }]);
  assert.deepEqual([quality('Defence').quality.kind, quality('Attribute').quality.kind], ['defences', 'attribute']);
  assert.equal('quality' in paste('Amulets', life).item, false);
  console.log('ok (anel ou amuleto com qualidade de catalisador)');
}
{
  // What is socketed comes along: these boots have a fourth suffix and a modifier only their runes allow.
  const boots = (runes, sockets = 'S S') =>
    paste(
      'Boots_str_dex',
      [
        ...(runes.length ? [runes.map((r) => r + ' (rune)').join('\n') + '\n--------'] : []),
        '{ Suffix Modifier "of Archaeology" }\n16(15-18)% increased Rarity of Items found',
        '{ Suffix Modifier "of the Magma" }\n+38(36-40)% to Fire Resistance',
        '{ Suffix Modifier "of the Fox" }\n+20(17-20) to Dexterity',
        '{ Desecrated Suffix Modifier "of Chronomancy" }\n29(24-30)% increased Cooldown Recovery Rate',
      ].join('\n'),
      { extra: `--------\nSockets: ${sockets} \n` },
    );
  const seen = ({ item, missed }) => [item.sockets, item.socketed.map((s) => s.name.en), item.mods.length, missed];
  assert.deepEqual(seen(boots(['+1 Suffix Modifier allowed', 'Can roll Chronomancy modifiers'])), [2, ["Serle's Triumph", "Uhtred's Sidereus"], 4, 0]);
  assert.deepEqual(seen(boots([])), [2, [], 3, 1]);
  // Equal runes come in one line.
  assert.deepEqual(seen(boots(['+36% to Cold Resistance'], 'S S S')), [3, ['Greater Glacial Rune', 'Greater Glacial Rune'], 3, 1]);
  console.log('ok (runas do item copiado)');
}
{
  // Modifiers no essence and no ordinary roll gives: from an alloy, a Liquid Emotion and the Altered Collarbone.
  const side = (r) => (r.gen === 1 ? 'Prefix' : 'Suffix');
  const lines = (r) => r.en.replace(/\(([+-]?[\d.]+)—([+-]?[\d.]+)\)/g, '$2($1-$2)');
  const sources = { Crafted: (d) => [...(d.alloys ?? []), ...(d.liquids ?? [])], Desecrated: (d) => d.sources.find((s) => s.id === 'otherworldly')?.rows ?? [] };
  for (const [slug, origin, src] of [['Gloves_str', 'Crafted', 'essence'], ['Ruby', 'Crafted', 'essence'], ['Rings', 'Desecrated', 'desecrated']]) {
    const rows = sources[origin](read(slug));
    const got = rows.map((r) => paste(slug, `{ ${origin} ${side(r)} Modifier "x" }\n${lines(r)}`)).map(({ item, missed }) => [item.mods.map((m) => [modText(m, 'en'), m.src]), missed]);
    assert.ok(rows.length > 6);
    assert.deepEqual(got, rows.map((r) => [[[lines(r).replace(/\([^)]*\)/g, ''), src]], 0]), slug);
  }
  // "+1 Suffix Modifier allowed" makes room for the third suffix, wherever it is on the list.
  const ruby = read('Ruby');
  const suffixes = [...new Map(ruby.mods.filter((r) => r.gen === 2 && r.w > 0).map((r) => [r.fam, r])).values()].slice(0, 3).map((r) => `{ Suffix Modifier "x" }\n${lines(r)}`);
  const room = '{ Crafted Prefix Modifier "x" }\n+1 Suffix Modifier allowed';
  assert.deepEqual([[room, ...suffixes], [...suffixes, room], suffixes].map((l) => paste('Ruby', l.join('\n'))).map((r) => [r.item.mods.length, r.missed]), [[4, 0], [4, 0], [2, 1]]);
  console.log('ok (ligas, emoções líquidas e Altered Collarbone na importação)');
}

// Alloys, liquid emotions, influence groups, runes and quality come from the copy too.
{
  const RANGES = /\(([+-]?\d+(?:\.\d+)?)[—–-]([+-]?\d+(?:\.\d+)?)\)/g;
  const copy = (data, base, mods, { quality = '', sockets = '', runes = [] } = {}) =>
    parseItem([`Item Class: ${data.group === 'jewel' ? 'Jewels' : data.title.en}`, 'Rarity: Rare', 'Test Thing', base, ...(quality ? ['--------', quality] : []), ...(sockets ? ['--------', 'Sockets: ' + sockets] : []), '--------', 'Item Level: 85', ...(runes.length ? ['--------', ...runes.map((r) => r + ' (rune)')] : []), '--------', ...mods].join('\n'));
  const line = (row, tag) => [`{ ${tag} ${row.gen === 1 ? 'Prefix' : 'Suffix'} Modifier "X" }`, row.en.replace(RANGES, (_, a, b) => `${a}(${a}-${b})`)];

  let rows = 0;
  for (const c of index.classes) {
    const data = read(c.slug);
    const groups = data.sources.filter((s) => s.id !== 'corrupted' && s.id !== 'sacrifice' && s.id !== 'bloodmark');
    for (const [tag, list] of [['Crafted', data.alloys ?? []], ['Crafted', data.liquids ?? []], ...groups.map((s) => ['Desecrated', s.rows.filter((r) => r.w > 0)])]) {
      // One of each family is enough: the tiers go through the same path.
      for (const row of new Map(list.map((r) => [r.fam + r.gen, r])).values()) {
        const r = importItem(copy(data, data.bases[0].name, line(row, tag)), data);
        assert.equal(r?.missed, 0, `${c.slug}: ${row.en}`);
        rows++;
      }
    }
  }
  assert.ok(rows > 300, 'linhas conferidas: ' + rows);

  const suit = load('behemoth-suit-rune-res.txt').r.item;
  assert.deepEqual([suit.quality, suit.socketed.map((s) => s.name.en)], [{ value: 20 }, ['Greater Glacial Rune', 'Greater Glacial Rune']], '"+36%" são duas runas de 18%');

  const boots = read('Boots_str_dex');
  const runes = (...names) => names.map((n) => boots.sockets.find((s) => s.name.en === n).en.split(', ')[0]);
  const four = [...new Map(boots.mods.filter((r) => r.gen === 2 && r.w > 0).map((r) => [r.fam, r])).values()].slice(0, 4).flatMap((r) => line(r, ''));
  const serle = importItem(copy(boots, boots.bases[0].name, four, { sockets: 'S S', runes: runes("Serle's Triumph", "Uhtred's Sidereus") }), boots);
  assert.deepEqual([serle.missed, serle.item.mods.length, serle.item.socketed.map((s) => s.name.en)], [0, 4, ["Serle's Triumph", "Uhtred's Sidereus"]], 'a runa que dá o quarto sufixo');
  assert.equal(importItem(copy(boots, boots.bases[0].name, four, { sockets: 'S S' }), boots).missed, 1, 'sem a runa o quarto não cabe');
  const inBoots = (sockets, ...lines) => importItem(copy(boots, boots.bases[0].name, [], { sockets, runes: lines }), boots).item.socketed.map((s) => s.name.en);
  // Lesser and Greater give the same +18, and Greater and Perfect the same +27 in one socket fewer.
  assert.deepEqual([inBoots('S S', '+18 to Strength'), inBoots('S S S', '+27 to Strength')], [Array(2).fill('Robust Rune'), Array(3).fill('Robust Rune')], 'runas iguais primeiro');
  assert.equal(inBoots('S S', '+27 to Strength').length, 2, 'e duas diferentes quando só elas cabem');

  // A catalyst shows the value after its bonus; the simulator keeps the value of the modifier and the quality apart.
  const amulets = read('Amulets');
  const life = amulets.mods.find((r) => r.gen === 1 && /^\+\(\d+.\d+\) to maximum Life$/.test(r.en) && r.lvl > 40);
  const [, lo, hi] = /\((\d+).(\d+)\)/.exec(life.en);
  const necklace = importItem(copy(amulets, amulets.bases[0].name, ['{ Prefix Modifier "X" — Life — 20% Increased }', `+${hi}(${lo}-${hi}) to maximum Life`], { quality: 'Quality (Life Modifiers): +20% (augmented)' }), amulets);
  assert.deepEqual([necklace.item.quality, necklace.item.mods.map((m) => [m.row.lvl, m.vals])], [{ kind: 'life', value: 20 }, [[life.lvl, [Number(hi)]]]], 'catalisador');
  console.log('ok (ligas, líquidos, influências, runas e qualidade)', rows);
}

// A fixed number raised above its tier is written with the tier's own one next to it: "+4(3)". The printed tier stays.
{
  let raised = 0;
  for (const slug of ['Claws', 'Boots_str', 'Amulets']) {
    const data = read(slug);
    const tm = tierMap(data);
    const families = new Map();
    for (const r of data.mods.filter((m) => m.w > 0 && /\d/.test(m.en) && !m.en.includes('('))) families.set(r.fam + r.gen, [...(families.get(r.fam + r.gen) ?? []), r]);
    for (const [best, next] of [...families.values()].map((l) => l.sort((a, b) => b.lvl - a.lvl))) {
      const [up, own] = [best, next].map((r) => /\d+/.exec(r?.en ?? '')?.[0]);
      if (!own || up === own) continue;
      const text = `Item Class: ${data.title.en}\nRarity: Rare\nTest Thing\n${data.bases[0].name}\n--------\nItem Level: 82\n--------\n{ ${next.gen === 1 ? 'Prefix' : 'Suffix'} Modifier "X" (Tier: ${tierOf(tm, next)}) }\n${next.en.replace(own, `${up}(${own})`)}\n--------\nCorrupted`;
      const [mod] = importItem(parseItem(text), data).item.mods;
      assert.deepEqual([mod.row.lvl, modText(mod, 'en')], [next.lvl, next.en.replace(own, up)], text);
      raised++;
    }
  }
  assert.ok(raised >= 3, 'modificadores conferidos: ' + raised);

  // One rune with three effects changes the three numbers of the card, and the base that rolls ring modifiers keeps them.
  const { craftProps } = await import('../renderer/src/web/craft/craft-stats.ts');
  const { openPobItem } = await import('../renderer/src/web/craft/pob-item.ts');
  const mail = withRingMods(read('Body_Armours_str_dex_int'), read('Rings'));
  const rune = mail.sockets.find((s) => s.name.en === 'Rune of Foundations');
  const base = mail.bases.find((b) => b.name === 'Grasping Mail');
  const card = (socketed) => craftProps({ slug: mail.slug, base, ilvl: 82, rarity: 'rare', mods: [], sockets: 1, socketed }, 'en').map((l) => Number(/[\d.]+/.exec(l)?.[0]));
  assert.deepEqual(card([rune]).slice(0, 3).map((n, i) => n - card([])[i]), [30, 30, 10], 'Rune of Foundations');
  const pob = openPobItem('Rarity: RARE\nTest Thing\nGrasping Mail\nItem Level: 82\nImplicits: 0\n+170 to maximum Mana\n+15% to all Elemental Resistances\n65% increased Mana Regeneration Rate', [mail]);
  assert.deepEqual([pob.r.missed, pob.r.item.mods.map((m) => m.row.gen)], [0, [1, 2, 2]], 'Grasping Mail do PoB2');
  console.log('ok (tier impresso, runa de três efeitos e Grasping Mail)', raised);
}
