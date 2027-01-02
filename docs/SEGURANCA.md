# Segurança

O Guia do Exilado funciona como um programa aberto ao lado do jogo. Ele segue as regras da GGG para ferramentas
de terceiros: cada tecla ou clique seu faz no máximo uma ação no jogo, e nada acontece sozinho.

## O que o app nunca faz

- Ler ou alterar a memória do jogo.
- Injetar DLL ou código no jogo.
- Fazer mais de uma ação por tecla, ou qualquer ação sem você apertar uma tecla ou clicar.
- Pedir sua senha ou o seu POESESSID.
- Gravar as teclas que você aperta: ele só reconhece os atalhos.

## O que o app lê

- **O log do jogo** (`Client.txt`): para a campanha avançar sozinha, mostrar o mapa da área e o nível do
  personagem, contar o tempo de jogo, avisar quando chega um sussurro de compra e preencher o cartão no Discord.
- **A área de transferência**: para ler um item, só quando você o copia no jogo, com a omnikey, o Ctrl+D, o Ctrl+Shift+C ou o seu
  próprio Ctrl+C. Nessa leitura, o que outros programas copiam fica de fora. Com "Devolver a área de transferência" ligado (Configurações → Preço),
  o app guarda o que já estava copiado antes do Ctrl+C e põe de volta logo depois, sem olhar nem enviar nada. Para mandar uma
  mensagem no chat, ele sempre guarda e devolve o que estava copiado. O botão de colar do Upgrader lê o que você copiou.
- **Qual janela está na frente**: para os atalhos só funcionarem com o PoE2 em foco.
- **A posição e os cliques do mouse**: com uma janela do app sobre o jogo, para abrir no lugar certo, arrastar, fechar ao clicar fora
  e acompanhar a árvore de passivas (Alt+T) e a aba do baú (F7).
- **Seu filtro de itens**: o filtro que o jogo baixou, para a aba Filtro.
- **O Path of Building 2**: onde ele está instalado e os arquivos dele, para o Upgrader e o comparador.

## O que o app envia ao jogo

Sempre por uma tecla ou um clique seu, só com o PoE2 em foco:

- **Copiar o item** (Ctrl+C): omnikey, Ctrl+D e Ctrl+Shift+C.
- **Colar uma busca** (Ctrl+F e Ctrl+V): menu rápido de regex (F6), grupos de gemas e Instill.
- **Uma mensagem no chat**: macros (F3), esconderijo (F5), sussurro ao vendedor e `/itemfilter` do filtro.
- **ESC**: um toque rápido no ESC chega ao jogo normalmente; segurado, abre o Guia sem pausar o jogo.

## Internet

- O preço vem do site de trade oficial e do poe.ninja. O app respeita o limite de buscas do site e para de buscar
  quando o site pede para esperar.
- O login no site de trade é opcional e feito na página oficial. O título da janela mostra em que site você está.
  O app não vê sua senha. O que ele faz com a sua conta está em [PRIVACIDADE.md](PRIVACIDADE.md): nada que mude sua senha, seu e-mail
  ou seus itens.
- O cartão no Discord vem ligado e dá para desligar em Configurações. O app passa a área e se você está AFK ao Discord
  aberto no seu PC, que mostra isso no seu perfil; personagem, classe e nível, só com o Personagem monitorado preenchido ([PRIVACIDADE.md](PRIVACIDADE.md)).

## Atualizações

Você escolhe em Configurações → Versão: atualizar automaticamente, só procurar ou não procurar. No automático, o app
instalado baixa a versão nova e instala quando você sai dele. No automático e no botão Atualizar agora, o app só instala
arquivo assinado pelo autor.

O app baixa só da página de Releases deste repositório e confere o arquivo antes de instalar. O Windows pode mostrar o aviso do
SmartScreen porque o executável ainda não é assinado.

## Aviso

Nenhuma ferramenta de terceiros é aprovada oficialmente pela GGG, e ela pode mudar as regras a qualquer momento.
This product isn't affiliated with or endorsed by Grinding Gear Games in any way.

---

# Security (English)

Guia do Exilado works like a program open next to the game. It follows GGG's rules for third-party tools:
each key press or click of yours does at most one action in the game, and nothing happens on its own.

## What the app never does

- Read or change the game's memory.
- Inject DLLs or code into the game.
- Do more than one action per key press, or any action without you pressing a key or clicking.
- Ask for your password or your POESESSID.
- Record the keys you press: it only recognizes its hotkeys.

## What the app reads

- **The game log** (`Client.txt`): so the campaign advances by itself, the area layout and character level show up,
  your play time is counted, you are told when a purchase whisper arrives, and the Discord card is filled in.
- **The clipboard**: to read an item, only when you copy it in the game, with the omnikey, Ctrl+D, Ctrl+Shift+C or your own
  Ctrl+C. What other programs copy is left out of this reading. With "Give the clipboard back" on (Settings → Price), the app keeps
  what was already copied before the Ctrl+C and puts it back right after, without looking at it or sending it anywhere.
  To send a chat message, it always keeps and gives back what was copied. The paste button of the Upgrader reads what you copied.
- **Which window is in front**: so the hotkeys only work with PoE2 focused.
- **The mouse position and clicks**: with an app window over the game, to open in the right place, drag, close when you click
  outside, and follow the passive tree (Alt+T) and the stash tab (F7).
- **Your item filter**: the filter the game downloaded, for the Filter tab.
- **Path of Building 2**: where it is installed and its files, for the Upgrader and the comparator.

## What the app sends to the game

Always from a key press or click of yours, only with PoE2 focused:

- **Copy the item** (Ctrl+C): omnikey, Ctrl+D and Ctrl+Shift+C.
- **Paste a search** (Ctrl+F and Ctrl+V): quick regex menu (F6), gem groups and Instill.
- **One chat message**: macros (F3), hideout (F5), whisper to the seller and the filter's `/itemfilter`.
- **ESC**: a quick ESC tap reaches the game as usual; held, it opens the Guide without pausing the game.

## Internet

- Prices come from the official trade site and poe.ninja. The app respects the site's search limits and stops
  searching when the site asks it to wait.
- Signing in to the trade site is optional and done on the official page. The window title shows which site you are on.
  The app never sees your password. What it does with your account is in [PRIVACIDADE.md](PRIVACIDADE.md): nothing that changes your password,
  your e-mail or your items.
- The Discord card is on by default and can be turned off in Settings. The app hands your area and whether you are AFK to
  the Discord app open on your PC, which shows them on your profile; character, class and level only with Tracked character filled in ([PRIVACIDADE.md](PRIVACIDADE.md)).

## Updates

You choose in Settings → Version: update automatically, only check or do not check. On automatic, the installed app
downloads the new version and installs it when you quit. Both there and with the Update now button, the app only installs
a file signed by the author.

The app only downloads from this repository's Releases page and checks the file before installing. Windows may show the
SmartScreen warning because the executable is not signed yet.

## Notice

No third-party tool is officially approved by GGG, and the rules can change at any time.
This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
