// Usage: npm run test:waystone-price
// Price check of a waystone: its properties become the map filters the trade site has, in both game languages.
import fs from 'node:fs';
import path from 'node:path';
import { EMPTY_DATA } from './item-fixtures.mjs';
import { ROOT, collector } from './fixtures/test-harness.mjs';

const { parseItem } = await import('../renderer/src/parser/item-parser.ts');
const { buildDicts, buildStatMap, translateItemText } = await import('../renderer/src/parser/item-lang.ts');
const { buildPlan } = await import('../renderer/src/web/price-check/filters/create-plan.ts');
const { buildSearchQuery } = await import('../renderer/src/web/price-check/trade/pathofexile-trade.ts');
const { ok, same, done } = collector('preço da pedra-guia');

const EN = `Item Class: Waystones
Rarity: Rare
Profane Course
Waystone (Tier 16)
--------
Revives Available: 2 (augmented)
Item Rarity: +15% (augmented)
Gold Found: +20% (augmented)
Pack Size: +16% (augmented)
Monster Rarity: +36% (augmented)
Monster Effectiveness: +13% (augmented)
Waystone Drop Chance: +75% (augmented)
--------
Item Level: 80`;
const PT = `Classe do Item: Pedras-guia
Raridade: Raro
CursoProfanado
Pedra-guia (Nível 16)
--------
Renascimentos Disponíveis: 2 (augmented)
Raridade de Itens: +15% (augmented)
Ouro Encontrado: +20% (augmented)
Tamanho de Grupos de Monstros: +16% (augmented)
Raridade de Monstros: +36% (augmented)
Efetividade do Monstro: +13% (augmented)
Chance de obtenção de Pedra-guia: +75% (augmented)
--------
Nível do Item: 80`;

const names = JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer', 'public', 'data', 'names-pt.json'), 'utf8'));
const dicts = buildDicts(names, buildStatMap([], []));
const planOf = (text) => buildPlan(parseItem(translateItemText(text, dicts)), EMPTY_DATA, 0);
// The search with every line of the card ticked.
const mapFilters = (text) => {
  const plan = planOf(text);
  const all = { ...plan, stats: plan.stats.map((s) => ({ ...s, enabled: true })) };
  return buildSearchQuery(all, 'online').query.filters.map_filters?.filters;
};

const wanted = {
  map_tier: { min: 16, max: 16 },
  map_iir: { min: 15 },
  map_packsize: { min: 16 },
  map_rare_monsters: { min: 36 },
  map_magic_monsters: { min: 13 },
  map_bonus: { min: 75 },
  map_revives: { min: 2 },
};
ok(!planOf(EN).stats.some((s) => /gold/i.test(s.text)), 'o card não oferece filtro de ouro: o site não tem um e recusaria a busca inteira');
same(mapFilters(EN), wanted, 'pedra em inglês: cada propriedade vai para o seu filtro do site');
same(mapFilters(PT), wanted, 'a mesma pedra em português dá a mesma busca');
ok(planOf(PT).stats.length === 6 && planOf(PT).stats.every((s) => !s.enabled), 'as propriedades aparecem desmarcadas: a busca começa pelo nível da pedra');

done();
