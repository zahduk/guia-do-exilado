# Guia do Exilado

Ferramenta gratuita para quem joga **Path of Exile 2**, em português e inglês.

**[Baixar a última versão](https://github.com/zahduk/guia-do-exilado/releases/latest)** · [Como usar (Wiki)](https://github.com/zahduk/guia-do-exilado/wiki) · [Discord](https://discord.gg/aby2dDHtgt)

> Na primeira vez, o Windows pode avisar "aplicativo não reconhecido". Clique em **Mais informações → Executar assim mesmo**. Acontece por que o aplicativo ainda não tem licença.

## Pra que serve?

- **Campanha:** passo a passo dos atos e interlúdios, que avança sozinho conforme você joga, com cronômetro (opcional), tempos por ato e os bônus permanentes que dá para pegar em cada área do joguinho.
- **Price-check:** aperte Ctrl+D ou CTRL+ALT+D em cima de um item e veja os anúncios do site de trade, já com os filtros montados (alguns vem desligados por padrão).
- **Regex:** buscas prontas para colar no vendedor e no baú (itens, waystones, tablets, relics, bases) F6 abre um menu rápido.
- **Mapas:** marca as waystones perigosas ou boas para farm.
- **Craft:** simulador para testar currencys, essences e omens sem gastar nada (BETA).
- **Comparador PoB2 & Trade:** compare itens no jogo (`Shift+C`) com sua build do Path of Building 2 e busque upgrades no Trade diretamente pelo app ou pelo botão **Buscar Upgrade** na Omnikey (`CapsLock`).
- **Guias e Builds:** guias curtos e builds, num lugar só.
- **Economia e Ferramentas:** preços do poe.ninja, alarmes, notas e macros de chat.

## FAQ

**É pesado? Vai lagar o PC ou o jogo?**
Não. Não usa praticamente nada de processador, o consumo de RAM é variável.

**Corro risco de tomar ban?**
O mesmo risco de qualquer outro overlay. Segue as regras da GGG: uma ação por tecla, sem ler a tela (OCR), sem mexer na memória do jogo ou injetar DLLs, assim como Exiled Exchange 2, PoE Overlay e Exile-UI.
Os detalhes estão em [SEGURANCA.md](docs/SEGURANCA.md) e [PRIVACIDADE.md](docs/PRIVACIDADE.md).

**É vibe code?**
Em parte. O Guia do Exilado começou como um fork do ExileUI, que eu refiz por completo. Fui decidindo como cada ferramenta ia funcionar, escrevendo o código e implementando as funcionalidades. Usei IA em algumas etapas desse processo, principalmente pra montar o design inicial, criar parte dos regex (principalmente em pt-br) e ajudar em alguns trechos da lógica do price check e do simulador de craft.

Sou desenvolvedor há 9 anos e trabalho com ERP. Na empresa a gente usa IA até pra ajudar em tarefas da reforma tributária. Imagina se eu não ia usar pra me poupar um tempo escrevendo regex num app de joguinho, né? Se é tão fácil, faz ai espertão 😅

**Vai ter para o PoE 1?**
Sim, mas por enquanto o foco é todo no PoE 2.

## Para desenvolvedores

Requisitos: Node.js 22+.

    npm install
    npm run dev     # app com recarga
    npm run dist    # gera instalador e portátil em release/

## Licença

MIT ([LICENSE](LICENSE)). Licenças de terceiros: [NOTICE.md](NOTICE.md).
Path of Exile é marca da Grinding Gear Games; este projeto não é afiliado à GGG.

---

## English

Free companion app for **Path of Exile 2**: campaign tracker, price check, search strings (regex), map checks, a craft simulator, guides and builds.
Follows GGG's rules (one action per key, no screen reading, no memory access). [Download](https://github.com/zahduk/guia-do-exilado/releases/latest) · MIT license.
