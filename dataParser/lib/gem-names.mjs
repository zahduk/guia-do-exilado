// "Oisín's Oath" → "Oisin's Oath": the game's spelling → the one PoB2 uses, and the gem catalog with it.
export const withoutAccents = (name) => name.normalize('NFD').replace(/\p{M}/gu, '');
