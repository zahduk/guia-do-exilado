'use strict';
// Which rule catches an item the player took out of a list. Only said when it is certain: a guess would be worse than silence.
// Only lists of currency, runes and the like: their items are never magic, corrupted or with quality, so the rules for gear miss them.
const PLAIN_CLASSES = ['Stackable Currency', 'Incubators', 'Augment', 'Omen', 'Wombgifts'];
const SITUATIONS = new Set(['StackSize', 'AreaLevel']);
const GEAR_RARITIES = new Set(['Magic', 'Rare', 'Unique']);
const GEAR_STATES = new Set(['Corrupted', 'TwiceCorrupted', 'Mirrored', 'IsVaalUnique', 'HasVaalUniqueMod']);

const EQUAL = new Set(['', '=', '==']);
const excludes = (c) => c.op === '!=' || c.op === '!';
const same = (a, b) => a.key === b.key && a.op === b.op && a.values.join('\n') === b.values.join('\n');

function takesBase(conditions, base) {
  return conditions.every((c) => (c.op === '==' ? c.values.includes(base) : c.values.some((v) => base.includes(v))) !== excludes(c));
}

const classesOf = (conditions) => conditions.filter((c) => c.key === 'Class' && !excludes(c)).flatMap((c) => c.values);

// 'yes' and 'no' are certain; 'sometimes' is a stack or area the usual drop is not in.
function meets(c, from) {
  if (from.some((f) => same(f, c))) return 'yes';
  // Two rules for stacks (or areas) of different sizes: which one takes the item depends on the drop.
  if (SITUATIONS.has(c.key)) return from.some((f) => f.key === c.key) ? 'unknown' : 'sometimes';
  if (c.key === 'Rarity' && EQUAL.has(c.op) && c.values.every((v) => GEAR_RARITIES.has(v))) return 'no';
  if (GEAR_STATES.has(c.key) && EQUAL.has(c.op) && c.values[0] === 'True') return 'no';
  if (c.key === 'Quality' && c.op.startsWith('>') && Number(c.values[0]) > 0) return 'no';
  if (c.key !== 'Class' || excludes(c)) return 'unknown';
  const classes = classesOf(from);
  const shared = classes.filter((k) => c.values.some((v) => k.includes(v) || v.includes(k)));
  if (!shared.length) return 'no';
  return shared.length === classes.length ? 'yes' : 'unknown';
}

/** `blocks`: the filter with the item already out of `from`. */
function landsOn(blocks, from, base) {
  const classes = classesOf(from.conditions);
  if (!classes.length || !classes.every((k) => PLAIN_CLASSES.includes(k))) return null;
  for (const block of blocks) {
    if (!block.enabled || block.hasContinue) continue;
    const lists = block.conditions.filter((c) => c.key === 'BaseType');
    if (!takesBase(lists, base)) continue;
    const answers = block.conditions.filter((c) => c.key !== 'BaseType').map((c) => meets(c, from.conditions));
    if (answers.includes('no') || answers.includes('sometimes')) continue;
    return answers.includes('unknown') ? null : block;
  }
  return null;
}

Object.assign(exports, { landsOn });
