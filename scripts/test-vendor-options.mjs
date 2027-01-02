// Usage: npm run test:vendor-options
// Vendor search: the options shown for each item class, compared with the modifiers and base lines the app's own data has for it.
// A failure after a data update means a class won or lost one of them, and the list in vendor-regex.ts has to follow.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, collector, installTsHarness } from './fixtures/test-harness.mjs';

installTsHarness();
const { VENDOR_CLASSES, VENDOR_GROUPS, optPattern, optionAllowed } = await import('../renderer/src/web/stash-search/vendor-regex.ts');
const { ok, same, done } = collector('opções do vendedor por classe');

const skills = VENDOR_GROUPS.find((g) => g.id === 'skills').options;
const shows = (option, ...picked) => optionAllowed(new Set(picked), 'skills', option.id);
// The three shield classes of 1.0 share one data file ("shields").
const fileOf = (cls) => path.join(ROOT, 'renderer', 'public', 'data', 'regex', `${cls}.json`);
const classes = VENDOR_CLASSES.flatMap((g) => g.options.map((o) => o.id)).filter((cls) => fs.existsSync(fileOf(cls)));
const mods = new Map(classes.map((cls) => [cls, JSON.parse(fs.readFileSync(fileOf(cls), 'utf8')).mods]));

for (const lang of ['en', 'pt'])
  for (const option of skills) {
    const rx = new RegExp(optPattern(option, lang), 'i');
    const rolls = classes.filter((cls) => mods.get(cls).some((m) => m[lang].some((line) => rx.test(line.replaceAll('#', '2')))));
    ok(rolls.length, `${lang}: "${option.pt}" não acha modificador em nenhuma classe`);
    same(rolls.filter((cls) => !shows(option, cls)), [], `${lang}: "${option.pt}" some da lista em classes que têm o modificador`);
    if (option.id === 'trap') same(classes.filter((cls) => shows(option, cls)), rolls, `${lang}: "${option.pt}" só aparece nas classes que têm o modificador`);
  }

const trap = skills.find((o) => o.id === 'trap');
ok(shows(trap, 'wands', 'amulets'), 'com duas classes escolhidas, basta uma delas ter o modificador');
ok(skills.every((o) => shows(o)), 'sem classe escolhida, todas as opções aparecem');

// Every other group, in the modifiers and base implicits of the craft data. An option may show where nothing rolls it (runes and uniques), never the other way round.
const craftDir = path.join(ROOT, 'renderer', 'public', 'data', 'craft');
// On sceptres these lines are for allies and minions, not for the player.
const FOR_ALLIES = ['defmods:life', 'res:allres', 'speed:aspd'];
for (const cls of VENDOR_CLASSES.flatMap((g) => g.options)) {
  const name = new RegExp(`^${cls.en.replaceAll(' ', '_')}(_(str|dex|int))*\\.json$`);
  const files = fs.readdirSync(craftDir).filter((f) => name.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(craftDir, f), 'utf8')));
  if (cls.id !== 'shields') ok(files.length, `${cls.pt}: tem dados do craft`);
  for (const lang of ['en', 'pt']) {
    const texts = files.flatMap((d) => [...d.mods.map((m) => m[lang]), ...d.bases.flatMap((b) => (lang === 'pt' ? b.ptImplicit : b.implicit) ?? [])]);
    const rolled = texts.flatMap((t) => t.split('\n')).map((l) => l.replace(/\(([\d.]+)—[\d.]+\)/g, '$1'));
    const hidden = VENDOR_GROUPS.filter((g) => !['rarity', 'defence', 'props'].includes(g.id)).flatMap((g) =>
      g.options.filter((o) => !optionAllowed(new Set([cls.id]), g.id, o.id) && rolled.some((l) => new RegExp(optPattern(o, lang), 'i').test(l))).map((o) => `${g.id}:${o.id}`),
    );
    same(hidden.filter((k) => cls.id !== 'sceptres' || !FOR_ALLIES.includes(k)), [], `${lang}: opções que somem com ${cls.pt}, embora a classe tenha a linha`);
  }
}

// The Portuguese names use the words of the game: each one is in a single line the option finds.
{
  const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const items = fs.readFileSync(path.join(ROOT, 'scripts', 'fixtures', 'itens-pt-21-12.txt'), 'utf8').split(/\r?\n/);
  const lines = [...new Set([...items, ...[...mods.values()].flat().flatMap((m) => m.pt)])];
  // Words of the app, for what the game says with a number or an element.
  const OURS = new Set(['adicional', 'elemental', 'qualquer']);
  for (const g of VENDOR_GROUPS)
    for (const option of g.options) {
      // No item of this rarity among the examples.
      if (option.id === 'normal') continue;
      const rx = new RegExp(optPattern(option, 'pt'), 'i');
      const words = plain(option.pt).split(/[^a-z]+/).filter((w) => w && !OURS.has(w));
      const said = lines.filter((l) => rx.test(l) || rx.test(l.replaceAll('#', '2'))).map((l) => plain(l).split(/[^a-z]+/));
      ok(said.some((l) => words.every((w) => l.some((x) => x.startsWith(w)))), `pt: "${option.pt}" com as palavras do jogo`);
    }
}

done();
