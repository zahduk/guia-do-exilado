# Avisos de terceiros e créditos

## Exile-UI

O Guia do Exilado reimplementa, em Angular + Electron, ideias e funções do
[Exile-UI](https://github.com/Lailloken/Exile-UI) (Act-Tracker e search-strings).
Nenhum código AutoHotkey foi copiado. Os arquivos `public/data/areas.json` e
`public/data/gems.json` foram **derivados** dos dados do Exile-UI pelo script
`scripts/import-exileui-data.mjs`, e os padrões de modificadores de mapa em
`public/data/map-mods.json` foram derivados de `map-info 2.txt` pelo script
`scripts/import-map-mods.mjs`. Por isso, o aviso de copyright e a licença
dele são reproduzidos abaixo:

```
MIT License

Copyright (c) 2022 Lailloken

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Exiled Exchange 2 e Awakened PoE Trade

A checagem de preço segue o modelo do
[Exiled Exchange 2](https://github.com/kvan7/Exiled-Exchange-2) (kvan7), fork do
[Awakened PoE Trade](https://github.com/SnosMe/awakened-poe-trade) (SnosMe). A implementação é própria
(Angular/Electron); o comportamento de busca, os limites de taxa e os filtros foram estudados no código deles, ambos sob licença MIT:

```
MIT License

Copyright (c) 2020 Alexander Drozdov

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED.
```

## Fontes de dados

- **[Path of Building (PoE2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2)**:
  dados de gemas usados pelo Exile-UI.
- **[poedb / poe2db](https://poe2db.tw/)**: dados de áreas e níveis usados pelo Exile-UI.
- Faixas de nível recomendadas por área: Exile-UI.

## Nomes em português

`public/data/names-pt.json` (classes, bases, itens únicos e áreas) foi gerado por
`scripts/import-poe2db-names.mjs` a partir das páginas em português do
[poe2db](https://poe2db.tw/pt/), que reproduzem os nomes do cliente oficial em pt-BR.
`public/data/passivas-pt.json` (nome e texto das passivas notáveis e keystones) foi gerado por
`scripts/import-poe2db-passivas.mjs` a partir das listas `/pt/Notable` e `/pt/Keystone` do mesmo site.

## Ícones do jogo

Os ícones de minimapa e de itens em `public/icons/game/` (waypoint, portal, checkpoint, NPC de missão,
entrada de área, arena, gemas, anel, runa, frascos...) são arte do **Path of Exile 2 © Grinding Gear Games**,
usados como referência visual nesta ferramenta de fã gratuita, como no Exile-UI (de onde foram copiados).
Os demais ícones (ouro, livro, pontos de passiva etc.) foram desenhados para este projeto.

## Arte das ascendências (aba Builds)

As ilustrações em `public/builds/` (Deadeye, Gemling Legionnaire, Tactician, Martial Artist, Disciple of Varashta, Lich, Abyssal Lich e Oracle)
são arte oficial do **Path of Exile 2 © Grinding Gear Games** (as "BaseClassIllustrations" das ascendências, baixadas do CDN do PoE2DB em
30/11/2026), usadas nesta ferramenta de fã gratuita e sem fins comerciais.

## Missões e recompensas

`public/data/quests.json` (missões e recompensas oficiais) foi gerado por
`scripts/import-poe2db-quests.mjs` a partir da página Quest do
[poe2db](https://poe2db.tw/us/Quest). 

## Guia da campanha

`public/data/guide.json` foi **escrito do zero** para este projeto. O guia padrão
do Exile-UI não foi usado: o README dele informa que o guia deriva do
[exile-leveling](https://github.com/HeartofPhos/exile-leveling), e há indicação de
que a versão de PoE2 deriva do guia de u/xebtria. Contribuições ao guia precisam ser
autorais, ou ter permissão explícita do autor original.

## Fontes tipográficas

- [Cinzel](https://fonts.google.com/specimen/Cinzel) e
  [EB Garamond](https://fonts.google.com/specimen/EB+Garamond), sob a SIL Open Font
  License 1.1 (distribuídas via Fontsource).

## Marca

Path of Exile é marca registrada da Grinding Gear Games. Este projeto não é
afiliado, endossado nem patrocinado pela Grinding Gear Games. Os nomes de áreas
aparecem em inglês, como no cliente do jogo, apenas para fins de referência.


`public/data/augments.json` (runas, núcleos d'alma e ídolos por tipo de equipamento) deriva dos dados do Exiled Exchange 2 (MIT, © 2020 Alexander Drozdov, kvan7), via `scripts/import-ee2-augments.mjs`.
