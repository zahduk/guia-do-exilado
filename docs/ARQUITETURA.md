# Arquitetura do Guia do Exilado

Visão geral de como o app é organizado, para quem for contribuir. As regras de privacidade e de segurança estão em
[REGRAS.md](REGRAS.md) e [SEGURANCA.md](SEGURANCA.md); o estado das entregas, em [STATUS.md](STATUS.md).

## Camadas

```
Electron (processo principal, electron/*.cjs)
  ├─ janela principal  → Angular (aba Campanha, Regex, Mapas, Macros, Configurações...)
  ├─ overlays (janelas transparentes, sempre no topo, gde://<host>/)
  │     HUD (#/hud) · popup de item e waystone (#/item) · menu de macros (#/macros) · menu rápido de regex (#/regex-quick, só o menu compacto, sempre junto ao mouse)
  ├─ ícone na bandeja, atalhos globais (só com o PoE 2 em foco), tail do Client.txt
  └─ servidor local do OBS (127.0.0.1, opcional)
```

O processo principal é o dono do que depende do sistema (arquivos, janelas, teclas, foco do jogo). A janela principal do
Angular é a dona do **estado do jogo** (guia, cronômetro, nível) e publica um *snapshot* para o HUD.

## Processo principal (`electron/`)

| Arquivo | Papel |
| --- | --- |
| `main.cjs` | Janelas, bandeja, IPC, atalhos, ESC segurado, omnikey, macros, menu rápido de regex, espelho do OBS (posição dos overlays) |
| `preload.cjs` | Ponte segura (`window.exilado`) entre o Angular e o processo principal |
| `log-watcher.cjs` | Lê o final do `Client.txt` (área, nível, morte, login) a cada 500 ms |
| `core/icons.service.ts` | Ícones do jogo guardados no app (`public/icons`, mapa `public/data/icons.json`, gerado por `npm run icons`): usados pelo Craft, Economia e guias; internet só como reserva |
| `core/craft/` | Simulador de Craft: `craft-engine.ts` (regras puras: moedas, essências, presságios, pool e chances), `craft-types.ts`, `craft-data.service.ts` (dados por classe em `public/data/craft/`, ícones e preços do poe.ninja); tela em `pages/tools/craft/`. Dados gerados por `scripts/import-poe2db-craft.mjs`; teste: `npm run test:craft` |
| `win32.cjs` | Janela em primeiro plano (somente leitura) e teclas (`keybd_event`) nas poucas ações permitidas. Reconhece o jogo em cascata (`matchGame`: classe+título, título do jogador `window.gameTitle`, só título, só classe; último recurso `matchByExe`, nome do executável com `PROCESS_QUERY_LIMITED_INFORMATION`, em cache) e devolve `via` (qual estratégia valeu) e `gameWindowExists()` (`FindWindowW` pela classe `POEWindowClass`, só para o aviso "jogo não encontrado") e `gameElevated` (jogo como administrador e o Guia não; `OpenProcessToken` + `TokenElevation`, em cache por processo) |
| `poe-paths.cjs` | Acha o `Client.txt` (Steam, GGG, Epic) |
| `store.cjs` | Config e estado em JSON no `userData` |
| `updater.cjs` | Atualização pelo GitHub Releases (confere tamanho e SHA-256) |
| `channel.cjs` | Selo da live: lê um JSON público do GitHub (ver [TWITCH_STATUS.md](TWITCH_STATUS.md)) |
| `obs-server.cjs` | Servidor local que serve os overlays e o app aberto, ao vivo, para o OBS (sem imagens) |
| `trade.cjs` | Checagem de preço: site de trade da GGG e poe.ninja (hosts fechados, limites `X-Rate-Limit-*`, cache). `statsPt()` baixa modificadores, itens e moedas do `br.pathofexile.com` (só dados, cache de 12 h) para traduzir itens de um cliente em português |

Atalhos: `registerHotkeys()` só registra com o jogo em foco; `tryRegister()` guarda em `hotkeyConflicts` as teclas que o Windows recusou (outro programa as usa), enviadas no `env:update` e mostradas em Configurações → Atalhos. O `debug.log` (`userData`) registra recusas e a estratégia de detecção usada. A área de transferência só é lida com o PoE2 em foco (`clipboardTickInner`).

Overlays raros (macros, regex rápido, prévia do preço, widgets) são criados sob demanda (`whenOverlayReady` em `main.cjs`); ver [OTIMIZACAO.md](OTIMIZACAO.md).

A checagem de preço tem duas janelas: `#/price` (filtros e lista) e `#/price-tip` (prévia do item do anúncio sob o mouse). A prévia é uma janela transparente que ignora o mouse (`setIgnoreMouseEvents`), posicionada por `placePriceTip()` ao lado da janela de preço; o renderer envia `price:tip` (item simplificado por `core/price/price-tip.ts` + topo da linha) e `price:tip-size`.

### Overlays e zoom

Cada overlay carrega por uma origem própria (`gde://overlay`, `gde://item`, `gde://regex`): o zoom do Chromium vale por
origem. A janela principal usa o zoom do ajuste "Tamanho do texto do app"; HUD, macros e regex escalam com a altura da
tela (base 1080p) e o ajuste do HUD; o popup de item/waystone é 30% menor.

O HUD deixa o clique atravessar a janela transparente. Os retângulos dos botões são enviados pelo renderer (`hud:rects`) e o
processo principal libera o mouse só quando o cursor está em cima de um deles (sem `forward`, que pesava no jogo).

### Menu rápido de regex (F6)

`regexItems()` monta a lista (favoritas, na ordem de Meus RegEx), o overlay escolhe e `pickRegex()` copia a busca e, se a
opção estiver ligada, envia Ctrl+F e Ctrl+V. Teclas 1–9, setas e Enter só ficam registradas enquanto o menu está aberto.

### Espelho do OBS

`obs-server.cjs` serve a página do OBS (uma Fonte de Navegador), os arquivos do próprio app (`/app/`, só leitura) e um fluxo de
eventos (SSE). **Nada é capturado como imagem**: cada overlay (HUD, timer, notas, item, macros, regex) é a mesma rota do Angular
carregada num `iframe` dentro do OBS, que recebe os mesmos dados da janela real.

- `send()` em `main.cjs` repassa ao OBS (`obs.publish`, evento `ov`) o que as janelas de overlay recebem (`hud:state`, `widgets:state`,
  `macros:show`, `regex:show`/`regex:key`, `item:show`). O `SHIM` do `obs-server.cjs` simula o `window.exilado` no `iframe`.
- A cada 200 ms `obsMirrorTick()` manda só posição, tamanho e visibilidade de cada janela (`OBS_OVERLAYS`); durante um arrasto
  (`obsPushOverlay()`) a posição vai a ~60 vezes por segundo.
- **App aberto por cima do jogo (ESC):** a janela principal grava o próprio DOM com rrweb (`core/obs-app-view.service.ts`), só sob
  demanda (`obs:app-view`), e a página do OBS reproduz ao vivo (`electron/vendor/rrweb.min.js`, cópia de `node_modules/rrweb/dist`).
  O cursor é a posição real do mouse (`obsCursorTick()`, evento `cur`). Abrir o app pela bandeja não vai para o OBS.
- Links: `/?key=…` (tela inteira) ou `&only=hud|alarm|note|main` (um overlay por fonte, no tamanho dele).
- Só janelas do próprio app, nunca o jogo. Protegido por chave nos dados e restrito a 127.0.0.1.

### Aba Build (motor do Path of Building)

Lê o personagem da pasta de builds do **Path of Building (PoE 2)** e compara com uma build importada (link ou código PoB).
Não lê memória nem a tela do jogo: o personagem vem do arquivo que o próprio jogador salva no PoB, e a fase do jogo vem do `Client.txt`.

| Onde | Papel |
| --- | --- |
| `src/app/core/build/` | Lógica em TypeScript, testada com vitest (`npm test`): importar build (`build/`), motor PoB (`motor-pob/`), personagem do PoB (`personagem/`), comparação, veredito e próximos passos (`acompanhamento/`), fases, gemas e arte dos itens |
| `electron-src/` | Parte do processo principal da aba (IPC `build:*`, protocolo `poeguia-arte://` das imagens do poe2db, leitura da pasta do PoB). Compilado com esbuild para `electron/build.cjs` (gerado, fora do git) |
| `electron/motor-pob/` | `trabalhador.cjs` (processo filho que carrega o `lua51.dll` do PoB pelo koffi) e `poeguia.lua` (ponte que devolve os números) |
| `vendor/motor-pob/` | PoB 0.23.1 baixado por `scripts/preparar-motor-pob.mjs` (fora do git; vai no instalador, fora do asar) |
| `src/app/pages/build/` | Tela no jeito de um guia de build: a build seguida em primeiro plano (Visão geral, Gemas, Equipamento, Passivas da etapa) e o personagem em segundo ("Mostrar o que me falta" e Seu progresso); mais Minhas builds e De onde lê |
| `src/app/core/build/arvore/` + `scripts/gerar-arvore.mjs` | Árvore de passivas: o script converte a `tree.json` mais nova do PoB em `public/data/arvore.json` (posições como o PoB calcula, ligações retas e em arco, ícones do poe2db); a tela Passivas desenha em canvas e pinta o que você já pegou, o que falta e o que está fora da build (ids vindos do motor em `passivas.nos`) |

**Etapa:** cada conjunto (loadout) da build é uma etapa. Sem escolha, vale a da fase do jogo (`etapaDaReferencia` em `acompanhamento/comparacao.ts`);
clicar numa etapa a fixa (`etapas` em `build-config.json`, por build, guardada pelo título do conjunto) e a comparação passa a usar ela.

`npm run preparar-build` baixa o motor e gera `electron/build.cjs`; `dev`, `app`, `dist` e `dist:teste` já rodam ele antes.
Sem `electron/build.cjs`, o resto do app abre normalmente e a aba avisa. Dados em `userData`: `builds-salvas.json`, `build-config.json`
e a pasta `arte/` (cache das imagens). Os testes que rodam o PoB de verdade precisam do motor baixado (senão são pulados);
`npm run gravar-calculos` regrava os números esperados quando o PoB mudar de versão.

## Angular (`src/app/`)

| Pasta | Conteúdo |
| --- | --- |
| `core/` | Serviços: `LogWatcherService`, `GuideEngine`, `TimerService`, `LevelService`, `HudSyncService`, `ConfigService`, `DataService`, `MapInfoService`, i18n |
| `pages/` | `campaign` (Progressão, Recompensas, Desempenho), `regex`, `maps`, `macros`, `settings`, `coming-soon` (Profit e Craft) |
| `hud/`, `item/`, `macros/`, `quick-regex/`, `price/` | Overlays do jogo (`price/` = checagem de preço; lógica em `core/price/`) |
| `shared/` | Ícones, texto do guia, recompensas, selo do canal, `overlay-menu.scss` (visual comum dos menus rápidos de regex e macros), `hotkey-field` (campo de atalho) e `feature-settings` (painéis de ajustes de cada aba) |
| `shell/` | Menu superior e barra de status |

### GuideEngine (`core/guide-engine.service.ts`)

Avança pelo `areaId` do log: ao entrar na área de destino do passo, vai para o próximo. Regras que evitam desalinhar:

- entrar de novo na **mesma área** (respawn at checkpoint, recarga) nunca avança;
- renascer depois de morrer não conta; a tela de seleção de personagem (login) zera isso e libera voltar de ato;
- personagem em outro ponto da campanha: pula para o ato/passo dele (depois de um login ou ao abrir o app);
- passos puláveis são resincronizados olhando poucas etapas à frente, ignorando cidades e a área do próprio passo.

Há um teste de simulação (motor real com serviços falsos) descrito em [funcionalidades/guide-engine.md](funcionalidades/guide-engine.md).

### Config (`core/config.service.ts`)

`CONFIG_VERSION` sobe quando um padrão muda; as migrações ficam em `load()`. Versão 7: interesse do Map-info em 3 estrelas.

## Dados (`public/data/`)

| Arquivo | Origem |
| --- | --- |
| `guide.json` | Guia da campanha (autoral, em português): passos, `optionals` (com `area` opcional), `rewards`. O inglês fica em `en/guide.json` (título e notas por id do passo) e `en/campaign-bonuses.json` (mesma ordem de `campaign-bonuses.json`); o `DataService` troca pelo idioma da interface |
| `campaign-bonuses.json` | Bônus permanentes da campanha (autoral, conferido com o poe2db): onde e como pegar; alimenta a aba Recompensas. Gerado por script a partir de `areas.json` |
| `areas.json`, `gems.json` | Derivados do Exile-UI (MIT; PoB e poedb) |
| `quests.json`, `names-pt.json` | poedb (recompensas oficiais e nomes em português) |
| `map-mods.json` | Padrões dos modificadores de waystone (poe2db) |

Scripts de importação em `scripts/` (`node scripts/import-*.mjs`).

## Idioma do jogo e escala de texto

- **Item copiado em português:** `core/item-lang.ts` (puro, testável) traduz o texto do item para o formato em inglês antes do `item-parser`:
  rótulos (tabela do cliente, EE2/MIT), modificadores (`buildStatMap`: texto pt → id do trade → texto en, com regex por candidato para
  números fixos e "-#") e nomes (`buildNameMap`: listas do trade em pt e en alinhadas por Needleman-Wunsch, + `names-pt.json`).
  `core/item-lang.service.ts` carrega os dicionários na primeira vez (IPC `price:stats-pt`) e é usado por `item-info` e `price-check`.
  Itens em inglês passam direto. Testes de validação foram feitos fora do repositório (esbuild + dados reais do trade).
- `ui.gameNames` (`en` | `pt`) é o **idioma do jogo**; `ui.lang` é o idioma da interface. Os dois são independentes.
- `DataService.gameName(en, kind?)` devolve o nome do jogo no idioma escolhido (dados em `public/data/names-pt.json`);
  `DataService.term(chave)` devolve raridades, estados e categorias (`core/game-terms.ts`); `MapInfoService.label(id)` devolve o
  modificador de mapa (inglês oficial ou rótulo pt-BR); `DataService.localize(texto)` troca nomes do jogo dentro de texto livre
  (guia, guias) quando o idioma do jogo é português.
- `shared/select.component.ts` (`app-select`) é a caixa de seleção do app (ordem alfabética por padrão, teclado, painel próprio).
- Escala de texto: tokens `--fs-*` em `src/styles.scss`; na janela principal o `html` tem fonte fluida (`clamp`), então tudo em `rem`
  acompanha a largura da janela. Overlays marcam `body.hud-mode` e usam px.

## Build e publicação

- `npm run dev`: Angular + Electron com recarga. `npm run dist`: EXEs em `release/`.
- Releases: ver "Como publicar" em [REGRAS.md](REGRAS.md). `scripts/publish-release.ps1` faz a varredura de privacidade e envia os EXEs.
- Testes visuais: variáveis `GDE_SNAPSHOT_DIR`, `GDE_SNAPSHOT_ROUTES`, `GDE_SNAPSHOT_ITEM`, `GDE_SNAPSHOT_MACROS`,
  `GDE_SNAPSHOT_REGEX`, `GDE_USER_DATA` (pasta de dados separada) e `GDE_FAKE_LIVE` capturam as janelas em PNG sem mexer na config real.
