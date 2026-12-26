// Recipes for the price check (anoints.json), by the line of the item, from the ones of PoB2 (instills.json); EE2's are older.
export function anointMap(recipes, oils) {
  const emotions = oils.map((o) => o.en.split(' ').at(-1));
  const map = {};
  for (const r of recipes) {
    const list = r.recipe.map((e) => emotions.indexOf(e));
    if (list.includes(-1)) throw new Error(`Emoção que o anoints.json não tem: ${r.recipe.join()}`);
    const line = `allocates ${r.name.trim().toLowerCase()}`;
    // Two passives with one name: the item does not say which, so the emotions stay out.
    map[line] = line in map ? [] : list;
  }
  return map;
}
