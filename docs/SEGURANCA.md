# Segurança

O Guia do Exilado funciona como um programa aberto ao lado do jogo. Ele segue as regras da GGG para ferramentas
de terceiros: cada tecla ou clique seu faz no máximo uma ação no jogo, e nada acontece sozinho.

## O que o app nunca faz

- Ler ou alterar a memória do jogo.
- Injetar DLL ou código no jogo.
- Capturar a tela ou ler o que aparece nela (OCR).
- Fazer mais de uma ação por tecla, ou qualquer ação sem você apertar uma tecla ou clicar.
- Pedir sua senha ou o seu POESESSID.

## O que o app lê

- **O log do jogo** (`Client.txt`): para a campanha avançar sozinha, mostrar o mapa da área e o nível do personagem.
- **A área de transferência**: só quando você copia um item no jogo, com a omnikey, o Ctrl+D, o Ctrl+Shift+C ou o seu
  próprio Ctrl+C. O que outros programas copiam não é lido.
- **Qual janela está na frente**: para os atalhos só funcionarem com o PoE2 em foco.
- **A posição e os cliques do mouse**: só com a árvore de passivas aberta (Alt+T), para o desenho acompanhar quando você
  arrasta a árvore do jogo, e com o F7 segurado, para os preços seguirem a aba do baú que você clicou. Nada da tela é lido.
- **Seu filtro de itens**: o filtro que o jogo baixou, para a aba Filtro.

## O que o app envia ao jogo

Sempre por uma tecla ou um clique seu, só com o PoE2 em foco:

- **Copiar o item** (Ctrl+Alt+C): omnikey, Ctrl+D e Ctrl+Shift+C.
- **Colar uma busca** (Ctrl+F e Ctrl+V): menu rápido de regex (F6), grupos de gemas e Instill.
- **Uma mensagem no chat**: macros (F3), esconderijo (F5), sussurro ao vendedor e `/itemfilter` do filtro.
- **ESC**: um toque rápido no ESC chega ao jogo normalmente; segurado, abre o Guia sem pausar o jogo.

## Internet

- O preço vem do site de trade oficial e do poe.ninja. O app respeita o limite de buscas do site e para de buscar
  quando o site pede para esperar.
- O login no site de trade é opcional e feito na página oficial. O app não vê sua senha e não faz nada na sua
  conta: só busca itens.

## A sessão do site de trade

- O login acontece numa janela isolada com a página oficial. O app guarda só o cookie de sessão do site (POESESSID),
  separado do resto, e ele só é enviado para `www.pathofexile.com`. As telas do app nunca recebem esse cookie.
- No disco, os cookies ficam criptografados com a proteção do Windows (DPAPI), ligada à sua conta do Windows.
- **Manter conectado** (Configurações → Preço) vem desligado: a sessão some quando o app fecha. Ligado, ela fica salva
  por até 7 dias sem uso e no máximo 14 dias desde o login.
- **Sair** encerra a sessão também no site, e o app confere se o cookie antigo parou de funcionar. Se ele não
  conseguir confirmar, avisa na tela.
- O `debug.log` apaga cookies e tokens antes de gravar, então pode ser enviado para suporte.

**Se você acha que sua sessão vazou** (vírus, PC compartilhado, debug enviado de uma versão antiga): entre em
pathofexile.com, saia da conta e entre de novo; isso invalida as sessões antigas. Trocar a senha também é recomendado.
Nunca passe seu POESESSID para ninguém, nem para suporte.

## Atualizações

O app baixa só da página de Releases deste repositório e confere o SHA-256 antes de instalar. Quando o projeto
configura a chave de assinatura, o arquivo também precisa estar assinado pelo mantenedor (Ed25519), e quando os
executáveis forem assinados, o Windows confere a assinatura digital antes de rodar. Enquanto o executável não é
assinado, o Windows pode mostrar o aviso do SmartScreen.

## Proteções internas

- Todas as janelas do app rodam isoladas (sandbox), sem acesso direto ao Windows.
- A versão instalada só abre as páginas do próprio app, e só elas falam com o processo principal.
- O Path of Building só roda de uma pasta encontrada pelo app, escolhida por você no Windows, ou confirmada por você
  numa janela de aviso.
- O executável confere a integridade dos próprios arquivos (`app.asar`) ao abrir.

## Reportar uma falha de segurança

Veja [SECURITY.md](../SECURITY.md). Por favor, não abra issue pública para falhas que exponham contas de jogadores.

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
- Capture the screen or read what is on it (OCR).
- Do more than one action per key press, or any action without you pressing a key or clicking.
- Ask for your password or your POESESSID.

## What the app reads

- **The game log** (`Client.txt`): so the campaign advances by itself and the area layout and character level show up.
- **The clipboard**: only when you copy an item in the game, with the omnikey, Ctrl+D, Ctrl+Shift+C or your own
  Ctrl+C. What other programs copy is not read.
- **Which window is in front**: so the hotkeys only work with PoE2 focused.
- **The mouse position and clicks**: only with the passive tree open (Alt+T), so the drawing follows when you drag the
  game's tree, and while F7 is held, so the prices follow the stash tab you clicked. Nothing on the screen is read.
- **Your item filter**: the filter the game downloaded, for the Filter tab.

## What the app sends to the game

Always from a key press or click of yours, only with PoE2 focused:

- **Copy the item** (Ctrl+Alt+C): omnikey, Ctrl+D and Ctrl+Shift+C.
- **Paste a search** (Ctrl+F and Ctrl+V): quick regex menu (F6), gem groups and Instill.
- **One chat message**: macros (F3), hideout (F5), whisper to the seller and the filter's `/itemfilter`.
- **ESC**: a quick ESC tap reaches the game as usual; held, it opens the Guide without pausing the game.

## Internet

- Prices come from the official trade site and poe.ninja. The app respects the site's search limits and stops
  searching when the site asks it to wait.
- Signing in to the trade site is optional and done on the official page. The app never sees your password and does
  nothing on your account: it only searches for items.

## The trade site session

- Sign-in happens in an isolated window with the official page. The app only keeps the site's session cookie
  (POESESSID), apart from everything else, and only sends it to `www.pathofexile.com`. The app's screens never get it.
- On disk, cookies are encrypted with Windows' protection (DPAPI), tied to your Windows account.
- **Keep me signed in** (Settings → Price) is off by default: the session is gone when the app closes. On, it stays
  saved for up to 7 days unused and at most 14 days since sign-in.
- **Sign out** also ends the session on the site, and the app checks that the old cookie stopped working. If it cannot
  confirm, it says so on screen.
- `debug.log` removes cookies and tokens before writing, so it can be sent for support.

**If you think your session leaked** (malware, shared PC, a debug log from an older version): sign in at
pathofexile.com, sign out and sign in again; that invalidates old sessions. Changing your password is also recommended.
Never give your POESESSID to anyone, not even support.

## Updates

The app only downloads from this repository's Releases page and checks the SHA-256 before installing. Once the project
sets its signing key, the file must also be signed by the maintainer (Ed25519), and once the executables are signed,
Windows checks the digital signature before running it. While the executable is not signed, Windows may show the
SmartScreen warning.

## Internal protections

- Every app window runs isolated (sandbox), with no direct access to Windows.
- The installed app only opens its own pages, and only they talk to the main process.
- Path of Building only runs from a folder the app found, you picked in Windows, or you confirmed in a warning window.
- The executable checks the integrity of its own files (`app.asar`) when it starts.

## Reporting a security issue

See [SECURITY.md](../SECURITY.md). Please do not open a public issue for flaws that expose players' accounts.

## Notice

No third-party tool is officially approved by GGG, and the rules can change at any time.
This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
