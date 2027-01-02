'use strict';

function looksLikeItem(text) {
  return (/^Item Class: /m.test(text) && /^Rarity: /m.test(text)) || (/^Classe do Item: /m.test(text) && /^Raridade: /m.test(text));
}

function isPtItem(text) {
  return /^Classe do Item: /m.test(text);
}

const isWaystone = (text) => /^(?:Item Class: Waystones|Classe do Item: Pedras-guia)\r?$/m.test(text);

// The game writes this before the name of an item the character cannot use; PoB2 reads it as the name.
const CANNOT_USE = /^(?:You cannot use this item|Você não pode usar este item)\..*\r?\n-{8}\r?\n/m;

const withoutWarning = (text) => String(text || '').replace(CANNOT_USE, '');

// "-26(-40-+40)%": PoB2 skips the mod when the range has a "+", and misreads the roll when it opens the mod's second line.
const ROLL_RANGE = /(\d)\([+-]?\d+(?:\.\d+)?(?:[-–][+-]?\d+(?:\.\d+)?)?\)/g;

const withoutRanges = (text) => String(text || '').replace(ROLL_RANGE, '$1');

Object.assign(exports, { looksLikeItem, isPtItem, isWaystone, withoutWarning, withoutRanges });
