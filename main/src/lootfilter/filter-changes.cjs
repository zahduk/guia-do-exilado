'use strict';
// The player's list of changes: how a new one joins it.
const { findTier, serializeFilter } = require('./filter-parser.cjs');
const { applyIntents } = require('./filter-intents.cjs');

// Same tier and setting replaces the older change, so toggling does not pile up.
function intentKey(i) {
  const at = `${i.target.type}|${i.target.tier}`;
  switch (i.type) {
    case 'move-base':
      return `move|${i.target.type}|${i.base}`;
    case 'add-base':
    case 'remove-base':
      return `${i.type}|${at}|${i.base}`;
    case 'set-threshold':
      return `threshold|${at}|${i.condition}`;
    case 'set-action':
      return `action|${at}|${i.action}`;
    case 'set-sound':
      return `sound|${at}`;
    default:
      return `${i.type}|${at}`;
  }
}

const BASE_TYPES = new Set(['move-base', 'add-base', 'remove-base']);
const sameItem = (a) => (b) => BASE_TYPES.has(b.type) && b.base === a.base && b.target.type === a.target.type;

// Which tiers of the list are on and hold the item: two lists of changes with the same answer do the same to it.
const placesOf = (filter, { target, base }) =>
  filter.chunks
    .filter((c) => c.kind === 'block' && c.tag && c.tag.type === target.type)
    .map((c) => `${c.tag.tier}:${c.enabled}:${c.conditions.some((x) => x.key === 'BaseType' && x.values.includes(base))}`)
    .join();

function baseIntent(like, from, to) {
  const target = (tier) => ({ type: like.target.type, tier });
  if (from === to) return null;
  if (!from) return { type: 'add-base', target: target(to), base: like.base };
  if (!to) return { type: 'remove-base', target: target(from), base: like.base };
  return { type: 'move-base', target: target(to), from, base: like.base };
}

// The item goes on from where an older change left it: A to B, then B to C, is one move from A to C.
function continueFrom(base, list, intent) {
  const same = sameItem(intent);
  const from = intent.type === 'move-base' ? intent.from : intent.type === 'remove-base' ? intent.target.tier : null;
  const to = intent.type === 'remove-base' ? null : intent.target.tier;
  const leftFrom = (i) => (i.type === 'move-base' ? i.from : i.type === 'remove-base' ? i.target.tier : null);
  const arrived = (i) => same(i) && i.type !== 'remove-base' && i.target.tier === from;
  const at = from ? base.blocks.find((b) => b.tag && b.tag.type === intent.target.type && b.tag.tier === from) : null;
  const ownCopy = !!at && at.conditions.some((c) => c.key === 'BaseType' && c.values.includes(intent.base)) && !list.some((i) => same(i) && leftFrom(i) === from);
  const moved = list.map((i) => (arrived(i) ? baseIntent(intent, leftFrom(i), to) : i)).filter(Boolean);
  const next = ownCopy || !list.some(arrived) ? [...moved, intent] : moved;
  // Taken out and added again to the same tier: neither is needed.
  const undone = next.filter((i) => same(i) && i.type === 'add-base').map((i) => i.target.tier);
  const cancelled = (i) => same(i) && i.type !== 'move-base' && undone.includes(i.target.tier) && next.some((x) => same(x) && x.type === 'remove-base' && x.target.tier === i.target.tier);
  return next.filter((i) => !cancelled(i));
}

function mergeBaseIntent(base, current, intent) {
  const same = sameItem(intent);
  const before = applyIntents(base, current);
  const stale = new Set(before.unresolved.map((u) => u.index));
  const live = current.filter((i, n) => !(same(i) && stale.has(n)));
  const after = applyIntents(before.filter, [intent], base);
  if (after.unresolved.length) return [...live.filter((i) => intentKey(i) !== intentKey(intent)), intent];
  const wanted = placesOf(after.filter, intent);
  const gives = (list) => {
    const r = applyIntents(base, list);
    return !r.unresolved.some((u) => same(u.intent)) && placesOf(r.filter, intent) === wanted;
  };
  // The shortest list that leaves the item where the player put it.
  return [live.filter((i) => !same(i)), live, continueFrom(base, live, intent)].find(gives) || [...live, intent];
}

// A tier that lost its last item can only be on with one: the newest change that took an item from it is undone.
function withLastItem(base, list, { target }) {
  const empty = (changes) => {
    const { filter } = applyIntents(base, changes);
    const block = filter.chunks[findTier(filter, target.type, target.tier)];
    return !!block && block.conditions.some((c) => c.key === 'BaseType' && !c.values.length);
  };
  const without = (n) => list.filter((_, i) => i !== n);
  if (!empty(list)) return list;
  const at = list.findLastIndex((i, n) => BASE_TYPES.has(i.type) && i.target.type === target.type && !empty(without(n)));
  // Added to another tier since then: it leaves that one too.
  return list.filter((i, n) => n !== at && !(at >= 0 && n > at && i.type === 'add-base' && sameItem(list[at])(i)));
}

// With Continue a rule further down still shows the item, so a saved hide of that tier does nothing.
function isUselessHide(base, i) {
  if (i.type !== 'set-visibility' || i.visibility !== 'Hide') return false;
  const block = base.chunks[findTier(base, i.target.type, i.target.tier)];
  return !!block && block.hasContinue && block.visibility !== 'Hide';
}

// A change that leaves the online filter as it is just undoes the older one.
function mergeIntents(base, current, incoming, original = serializeFilter(base)) {
  return incoming.reduce((list, intent) => {
    if (BASE_TYPES.has(intent.type)) return mergeBaseIntent(base, list, intent);
    const key = intentKey(intent);
    const from = intent.type === 'set-enabled' && intent.enabled ? withLastItem(base, list, intent) : list;
    // The newest click on a tier wins over a hide that an older version saved for it.
    const oldHide = (i) => intent.type === 'set-enabled' && i.target.type === intent.target.type && i.target.tier === intent.target.tier && isUselessHide(base, i);
    const kept = from.filter((i) => intentKey(i) !== key && !oldHide(i));
    const { filter, unresolved } = applyIntents(base, [intent]);
    const noChange = unresolved.length === 0 && serializeFilter(filter) === original;
    return noChange ? kept : [...kept, intent];
  }, current);
}

// The changes of another filter that mean something in this one (another strictness of the same author keeps the tiers).
function bringIntents(base, saved) {
  const intents = hidesAsOff(base, saved);
  const lost = new Set(applyIntents(base, intents).unresolved.map((u) => u.index));
  const text = (chunk) => chunk.lines.map((l) => l.text).join('\n');
  const changes = (intent) => {
    const at = findTier(base, intent.target.type, intent.target.tier);
    return text(applyIntents(base, [intent]).filter.chunks[at]) !== text(base.chunks[at]);
  };
  return intents.filter((i, n) => !lost.has(n) && (BASE_TYPES.has(i.type) || changes(i)));
}

// A saved hide that does nothing is read as the tier switched off.
function hidesAsOff(base, list) {
  const useless = (i) => isUselessHide(base, i);
  const off = list.filter(useless).map((i) => ({ type: 'set-enabled', target: i.target, enabled: false }));
  return off.length ? mergeIntents(base, list.filter((i) => !useless(i)), off) : list;
}

const LOOK_TYPES = new Set(['set-action', 'set-sound']);

const withoutLook = (list, target) =>
  list.filter((i) => !(LOOK_TYPES.has(i.type) && i.target.type === target.type && i.target.tier === target.tier));

Object.assign(exports, { hidesAsOff, mergeIntents, bringIntents, withoutLook });
