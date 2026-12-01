# Guia do Exilado

Ferramenta de auxílio para quem joga **Path of Exile 2**, em português do Brasil.

Projeto open source (MIT), inspirado no [Exile-UI](https://github.com/Lailloken/Exile-UI) e feito em Angular + Electron.

- **Download:** [Releases](https://github.com/zahduk/guia-do-exilado/releases/latest)
- **Como usar:** [Wiki](https://github.com/zahduk/guia-do-exilado/wiki)
- **Segurança e privacidade:** [SEGURANCA.md](docs/SEGURANCA.md) · [PRIVACIDADE.md](docs/PRIVACIDADE.md)
- **Créditos:** [NOTICE.md](NOTICE.md)

> No primeiro download o Windows pode avisar "aplicativo não reconhecido" (SmartScreen). Clique em **Mais informações → Executar assim mesmo**. O código-fonte completo está aqui.

## Seguir build

Cole o link da build (pobb.in, poe.ninja, Maxroll, Mobalytics) ou o código do Path of Building e acompanhe a build em português, etapa por etapa (Ato 1, Ato 3, Endgame...):

- **Visão geral:** os itens da build no boneco, igual ao jogo, com os mods em português; as skills com os suportes; as notas do autor e um perfil curto da etapa.
- **Comparação com o seu personagem:** marca o item, a gema e a passiva que faltam, as defesas abaixo do mínimo da fase e os próximos passos. O personagem vem da build que você salva no Path of Building (importar o personagem e Ctrl+S), sem ler a memória do jogo nem capturar a tela.
- **Passivas:** a árvore da build com a ordem dos próximos pontos.
- **Como usar:** o passo a passo dentro da própria aba.

| Visão geral | Skills e perfil da etapa |
| --- | --- |
| ![Visão geral](docs/prints/seguir-build/1-visao-geral.jpg) | ![Skills e perfil](docs/prints/seguir-build/2-skills-perfil.jpg) |
| **Passivas** | **Minhas builds** |
| ![Passivas](docs/prints/seguir-build/3-passivas.jpg) | ![Minhas builds](docs/prints/seguir-build/4-minhas-builds.jpg) |
| **Como usar** | |
| ![Como usar](docs/prints/seguir-build/5-como-usar.jpg) | |

## FAQ:

É pesado? Vai lagar o PC ou o jogo?
> R: Não, consome aproximadamente 30-50mb de RAM e nada de processador, parece pesado mas é leve.

Corro risco de tomar ban?
> Não, segue todas as normas, regras e padrões da GGG, uma ação por clique, sem OCR (leitura de tela) assim como Exiled Exchange 2, PoE Overlay, ExileUI e etc...

É vibe code?
> Sim e não, sou desenvolvedor pleno há 9 anos (trabalho com ERP) e ninguém programa sem I.A hoje em dia, a não ser que seja maluco. Tem coisas feitas a mão e coisas feita com o Claude, normal.

Vai ter pro PoE1?
> Sim mas por agora é foco total no PoE2.

## Funcionalidades a caminho:

- **Craft simulador**
- **Profit calculator**
- **POB/Build planner**
- **Instill Helper**
- **Tablet RegEx**
- **Builds recomendadas**
- **Estratégias de farm**
- **ETC**

## Desenvolvimento

Requisitos: Node.js 22+.

```bash
npm install
npm run dev     # Angular + Electron com recarga
npm run dist    # gera instalador e portátil em release/
```

Para contribuir, veja [ARQUITETURA.md](docs/ARQUITETURA.md) e [REGRAS.md](docs/REGRAS.md).

## Licença

MIT. Veja [LICENSE](LICENSE). Path of Exile é marca da Grinding Gear Games; este projeto não é afiliado à GGG.
