// Usage: npm run test:vendor-options
// Vendor search: the "+# to level of skills" options shown for each item class, compared with the modifiers the app's own data has for it.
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

done();
