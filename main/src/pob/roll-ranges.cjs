'use strict';
// Mod texts written with a range, "(65-74)% increased Spell Damage", with the rolled number in its place.
const RE_RANGE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g;

// valueOf(low, high, index) gives the rolled number; null keeps the range.
function fillRanges(line, valueOf) {
  let index = 0;
  return line
    .replace(RE_RANGE, (whole, low, high) => {
      const value = valueOf(low, high, index++);
      return value === null ? whole : String(value);
    })
    .replace(/\+-(?=\d)/g, '-');
}

const OPPOSITE = { increased: 'reduced', reduced: 'increased', more: 'less', less: 'more' };
const decimalsOf = (n) => (n.split('.')[1] || '').length;

// Stats that roll in smaller steps than their range is written with, "(3-5)%": the steps in 1 and the decimals PoB shows.
const FINE_STATS = [
  [/ charges per Second|^Regenerate \S+ of maximum Life per second$/i, 60, 2],
  [/^(?=.*\bRegenerat(?:e|ion) (?!\w+ equal )).* per second/i, 60, 1],
  [/% to [\w ]*Critical Hit Chance|% of [\w ]*Damage(?: Leeched)? as (?:Life|Mana)\b| seconds? to /, 100, 2],
];

// What a catalyst makes grow: the first value, or both of "Adds 5 to 10"; "per 10 Strength" and "for 4 seconds" stay.
const RE_VALUE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)|\d+(?:\.\d+)?/g;
const RE_GROWS = new RegExp(`(?:${RE_VALUE.source})(?: to (?:${RE_VALUE.source}))?`);
// Mods that keep their number in PoB with a catalyst or with a mod that grows the others: most are ones it doesn't read.
const RE_STAYS =
  /^(?:Convert|When) |^Offerings have \S+ increased Maximum Life$|^Fragment Skills deal |^(?:Sand Disks|Shades) have |^Hazards have .* to Rearm$| Maximum Impales on targets$| Effect of (?:Small|Notable) Passive Skills in Radius$| in Radius also grant \S+ increased (?:Area of Effect|Armour|Projectile Speed|Evasion Rating|maximum Energy Shield)$| gain Volatility on Kill$|Break Armour equal | of maximum Mana as Extra | spread to enemies within /;

function valueAt(fine, low, high, share, scale = 1) {
  const decimals = Math.max(decimalsOf(low), decimalsOf(high));
  const [, steps, shown] = fine ?? [null, 10 ** decimals, decimals];
  const exact = Number(low) + share * (Number(high) - Number(low));
  const rolled = Math.floor(exact * steps + 0.5);
  // The bonus drops the fraction, as in PoB.
  const value = Math.trunc(rolled * scale) / steps;
  return Math.round(value * 10 ** shown) / 10 ** shown;
}

// PoB keeps where in the range the roll is, from 0 to 1: one share for the whole line or one for each range.
// bonus: what the item's catalyst multiplies the mod by, 1.2 with 20%.
function fillShares(line, shares, bonus = 1) {
  const known = shares.length > 0 && shares.every((s) => Number.isFinite(s));
  const scale = bonus === 1 || RE_STAYS.test(line) ? 1 : bonus;
  if (!known && scale === 1) return line;
  const fine = FINE_STATS.find(([re]) => re.test(line));
  let i = 0;
  const roll = (low, high, by) => (known ? valueAt(fine, low, high, shares.length === 1 ? shares[0] : shares[i++] ?? 0.5, by) : null);
  const grow = (part) => part.replace(RE_VALUE, (whole, low, high) => (low ? roll(low, high, scale) : valueAt(fine, whole, whole, 0, scale)) ?? whole);
  return fillRanges(scale === 1 ? line : line.replace(RE_GROWS, grow), (low, high) => roll(low, high)).replace(
    /-(\d+(?:\.\d+)?%) (increased|reduced|more|less)\b/g,
    (_, value, word) => `${value} ${OPPOSITE[word]}`,
  );
}

module.exports = { fillRanges, fillShares };
