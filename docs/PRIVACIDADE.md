# Privacidade / Privacy

O Guia do Exilado não tem telemetria nem anúncios e não coleta sua senha nem seu e-mail, e não grava as teclas que você aperta. Ele usa a internet para funcionar, e algumas funções enviam dados seus, como o nome da sua conta do jogo. Esta página diz o que cada uma envia.

O login no site de trade é opcional: o app não vê sua senha, a sessão fica só no seu computador e só é usada com o site oficial. Com ela, o app busca itens, faz a busca ao vivo, lê suas abas públicas e a lista de filtros do autor e, quando você clica, pede a viagem ao esconderijo do vendedor. A única informação tirada do log do jogo que pode sair do seu PC é a do cartão no Discord, que vem ligado e pode ser desligado quando você quiser.

## Com quem o app conversa

- **Site oficial do Path of Exile:** trade, preços, imagens dos itens e o placar público da guerra dos castelos (aba Castelos). O placar é consultado uma vez ao abrir o app (para mostrar ou esconder o botão),
  com a aba aberta e, se os avisos estiverem ligados e houver uma conta, a cada 5 minutos; nada é enviado além do nome da liga.
- **Suas abas públicas do baú:** se você escreveu o nome da sua conta, o app consulta o site oficial de trade ao abrir o jogo, a cada 30 minutos com ele aberto e ao fechar, para calcular o ganho da sessão. Ele envia o nome da conta e, se você entrou no site de trade, a sua sessão;
  só aparece o que você deixou público. O resultado fica só no seu computador. O Stash Tracker lê as mesmas abas quando você clica em Atualizar ou termina de configurar os baús. Para desligar a leitura sozinha: Mapas e sessões → três pontinhos → Ler o baú sozinho.
- **Site público de preços da comunidade (poe.ninja):** preços da aba Economia e do price check.
- **Sites de builds:** quando você importa, segue ou atualiza uma build ou o seu personagem, ou usa o Preencher ao criar uma. A build que você segue é conferida de novo ao abrir o app (menos a do poe.ninja). O site recebe o link que você colou.
- **Craft of Exile:** só quando você clica para abrir um item lá. O texto do item vai junto.
- **GitHub:** procurar e baixar atualizações (dá para desligar em Configurações → Versão); ler o histórico da guerra dos castelos, só com o Relatório da guerra aberto; ler o histórico de preços da aba Economia; e, ao abrir Guias ou Builds, baixar o que os criadores publicaram. Nada é enviado além do nome da liga.
- **Status da live:** a cada 5 minutos o app lê no GitHub um arquivo que diz se o canal está ao vivo. O pedido não leva nenhum dado seu.
- **Serviços do Discord (só se você usar a aba Serviços):** veja a seção abaixo.
- **Discord aberto no seu PC (cartão ligado de fábrica, dá para desligar):** veja a seção abaixo.

## Cartão no Discord (ligado, dá para desligar)

Vem ligado. Para desligar, vá em Configurações → Integrações → Mostrar no Discord. Com o jogo e o Discord abertos, o app entrega as informações ao programa do Discord aberto no seu computador, e o Discord as mostra no seu perfil.

- **O que sai do seu PC:** o nome do personagem, a classe (e a ascendência), o nível, a área atual (com o ato ou o nível da área, e o nome do esconderijo), se você está AFK no jogo e há quanto tempo a atividade está aparecendo. Na seleção de personagem, aparece só que você está nela. Nome, classe e nível só saem com o Personagem monitorado preenchido; sem ele, sai só a área. A atividade não tem botões nem links.
- **Quem vê:** quem pode ver a sua atividade no Discord, conforme as configurações de privacidade do seu Discord. O Discord trata esses dados pela política de privacidade dele.
- **O que não sai:** o arquivo de log, o chat, os sussurros, os nomes de quem está no grupo e os dados da sua conta do Path of Exile.
- **Como parar:** desligue a opção (ou feche o jogo ou o app) e a atividade some do seu perfil.

## Aba Serviços (opcional)

Só acontece se você usar a aba Serviços. Ela fala com um servidor do projeto (na Cloudflare) e com o Discord.

- **Entrar com o Discord:** a página de login é do próprio Discord, aberta numa janela do app. Pedimos só o nome e a identificação da sua conta (permissão "identify"). O app não vê sua senha do Discord, e o servidor descarta o token do Discord logo depois de entrar.
- **O que vai para o servidor:** seu nome e identificação do Discord; os personagens e a conta do jogo (`Nome#1234`) que você declarar; seus anúncios, pedidos e avaliações. Quem só olha a lista não envia nada além da liga.
- **Por quê:** mostrar a lista, ligar os anúncios à sua conta, anotar os pedidos e evitar avaliações falsas.
- **O que fica guardado:** esses dados e uma versão embaralhada (hash) da chave de acesso do app, que vale 30 dias. A chave em si fica só no seu computador, num cookie criptografado do app.
- **O que nunca sai do seu PC:** dados da sua conta do Path of Exile (senha, POESESSID, cookies do site de trade), o log do jogo e arquivos do jogo.
- **Como apagar:** no servidor do Discord, use `/desligar` (apaga personagens, anúncios, pedidos, as avaliações que você fez e o login). As avaliações que outras pessoas deram para você ficam guardadas, para que sair e voltar não apague o histórico. Para sair no app, use Sair em Meu perfil, na aba Serviços (isso apaga a chave do seu computador e tira seus anúncios do ar).

## Enviar guias e builds (opcional)

Só para criadores que enviam conteúdo pelo app. Usa o mesmo login e o mesmo servidor da aba Serviços.

- **O que vai para o servidor:** o texto, as imagens e os links que você enviar, e o recado para quem aprova. O rascunho fica só no seu computador até você enviar.
- **O que fica público:** depois de aprovado, o conteúdo, o nome de criador e os links do seu canal.
- **Como apagar:** o que ainda não foi publicado, você apaga em Meus envios. O que já foi publicado fica no app: só o autor do app tira. `/desligar` no Discord apaga os envios não publicados e desliga a sua conta do Discord do que está no ar; o conteúdo, o nome de criador e os links do canal continuam.

---

Guia do Exilado has no telemetry or ads and does not collect your password or your e-mail, and does not record the keys you press. It uses the internet to work, and some features send data of yours, such as your game account name. This page says what each one sends.

Signing in to the trade site is optional: the app never sees your password, and the session stays on your computer and is only used with the official site. With it, the app searches for items, runs the live search, reads your public tabs and the author's filter list and, when you click, asks to travel to the seller's hideout. The only information taken from the game log that can leave your PC is what the Discord card shows, which is on by default and can be turned off at any time.

## Who the app talks to

- **Official Path of Exile site:** trade, prices, item images and the public castle war scoreboard (Castles tab).
- **Your public stash tabs:** if you typed your account name, the app checks the official trade site when the game opens, every 30 minutes while it is open and when it closes, to work out the gain of the session. It sends the account name and, if you signed in to the trade site, your session;
  only what you made public shows up. The result stays only on your computer. The Stash Tracker reads the same tabs when you click Update or finish setting up the stashes. To turn off the automatic reading: Maps and sessions → three dots → Read the stash on its own.
- **Public community price site (poe.ninja):** prices for the Economy tab and the price check.
- **Build sites:** when you import, follow or update a build or your character, or use Fill in when creating one. The build you follow is checked again when the app opens (except from poe.ninja). The site gets the link you pasted.
- **Craft of Exile:** only when you click to open an item there. The item text goes along.
- **GitHub:** checking for and downloading updates (can be turned off in Settings → Version); reading the castle war history, only while the War report is open; reading the price history of the Economy tab; and, when you open Guides or Builds, downloading what creators published. Nothing is sent beyond the league name.
- **Live status:** every 5 minutes the app reads a file on GitHub that says whether the channel is live. The request carries none of your data.
- **Services sign-in with Discord (only if you use the Services tab):** see the section below.
- **The Discord app open on your PC (card on by default, can be turned off):** see the section below.

## Discord card (on, can be turned off)

It is on by default. To turn it off, go to Settings → Integrations → Show on Discord. With the game and Discord open, the app hands the information to the Discord app open on your computer, and Discord shows it on your profile.

- **What leaves your PC:** the character name, class (and ascendancy), level, current area (with the act or the area level, and the hideout name), whether you are AFK in the game and how long the activity has been showing. On character selection, only that you are there. Name, class and level are only sent with Tracked character filled in; without it, only the area is. The activity has no buttons or links.
- **Who sees it:** whoever can see your activity on Discord, according to your Discord privacy settings. Discord handles this data under its own privacy policy.
- **What does not leave:** the log file, chat, whispers, the names of party members and your Path of Exile account data.
- **How to stop:** turn the option off (or close the game or the app) and the activity disappears from your profile.

## Services tab (optional)

This only happens if you use the Services tab. It talks to a server run by the project (on Cloudflare) and to Discord.

- **Signing in with Discord:** the login page is Discord's own, opened in an app window. We only ask for your account name and ID (the "identify" permission). The app never sees your Discord password, and the server discards the Discord token right after sign-in.
- **What goes to the server:** your Discord name and ID; the game characters and game account (`Name#1234`) you declare; your listings, requests and ratings. Someone who only looks at the list sends nothing beyond the league.
- **Why:** to show the list, to link listings to your account, to record requests and to prevent fake ratings.
- **What is stored:** that data, and a scrambled version (hash) of the app's access key, valid for 30 days. The key itself stays only on your computer, in an encrypted app cookie.
- **What never leaves your PC:** your Path of Exile account data (password, POESESSID, trade site cookies), the game log and game files.
- **How to delete:** on the Discord server, use `/desligar` (deletes your characters, listings, requests, the ratings you gave and your login). Ratings other people gave you are kept, so leaving and coming back does not erase your history. To sign out in the app, use Sign out under My profile, in the Services tab (this deletes the key from your computer and takes your listings down).

## Sending guides and builds (optional)

Only for creators who send content through the app. It uses the same sign-in and the same server as the Services tab.

- **What goes to the server:** the text, images and links you send, and your note to whoever approves it. The draft stays only on your computer until you send it.
- **What becomes public:** once approved, the content, your creator name and the links to your channel.
- **How to delete:** what was not published yet, you delete in My submissions. What was published stays in the app: only the author of the app takes it down. `/desligar` on Discord deletes the unpublished submissions and unlinks your Discord account from what is up; the content, your creator name and your channel links stay.
