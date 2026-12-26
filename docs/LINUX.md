# Linux

O Guia do Exilado roda no Linux com o Path of Exile 2 pela Steam (Proton). Testado em Arch (Omarchy) com Hyprland e em Ubuntu 26.04 com GNOME.

## Antes de jogar

- Deixe o jogo em janela ou em "Tela cheia em janela" (opções gráficas, Modo de janela). São os dois modos testados. A tela cheia exclusiva não foi testada.
- Troque a omnikey se o seu teclado não tem CapsLock ou se o sistema usa essa tecla para outra coisa. Nas Configurações, em Atalhos, escolha outra tecla, por exemplo F4.

## Rodar

Baixe o AppImage e rode:

    chmod +x "Guia do Exilado-<versão>-linux-x86_64.AppImage"
    "./Guia do Exilado-<versão>-linux-x86_64.AppImage"

Também dá para abrir com dois cliques, depois de marcar o arquivo como executável nas propriedades. Não precisa instalar o FUSE 2. Se o AppImage não abrir, rode com `--appimage-extract-and-run` ou baixe o `.tar.gz`, que é só extrair e rodar o `guia-do-exilado` de dentro da pasta.

## Atalho no menu de aplicativos

Rode na pasta em que está o AppImage baixado. Para atualizar, baixe a versão nova e rode de novo.

    mkdir -p ~/.local/bin ~/.local/share/applications ~/.local/share/icons/hicolor/512x512/apps
    mv "Guia do Exilado-"*-linux-x86_64.AppImage ~/.local/bin/guia-do-exilado.AppImage
    chmod +x ~/.local/bin/guia-do-exilado.AppImage
    cd "$(mktemp -d)" && ~/.local/bin/guia-do-exilado.AppImage --appimage-extract 'usr/share/icons/*'
    mv squashfs-root/usr/share/icons/hicolor/512x512/apps/guia-do-exilado.png ~/.local/share/icons/hicolor/512x512/apps/
    printf '%s\n' '[Desktop Entry]' 'Type=Application' 'Name=Guia do Exilado' "Exec=$HOME/.local/bin/guia-do-exilado.AppImage" 'Icon=guia-do-exilado' 'Categories=Game;' 'StartupWMClass=guia-do-exilado' > ~/.local/share/applications/guia-do-exilado.desktop

## Como funciona

- O jogo pelo Proton é um programa X11, e o Guia também abre em X11 (XWayland), mesmo em sessão Wayland. É assim que ele posiciona as janelas, registra os atalhos e manda as teclas.
- A pasta do jogo e o `Client.txt` são achados nas bibliotecas da Steam (nativa, Flatpak e Snap). O filtro de itens é achado dentro do prefixo do Proton.
- Uma tecla enviada ao jogo sai quando você solta a tecla do atalho. No X11 o teclado fica reservado ao atalho enquanto a tecla está apertada.
- Em tela cheia o jogo prende o mouse. Com o mouse em cima de uma janela do Guia, ela pega o teclado e o jogo solta o mouse. Ao sair de cima dela, o teclado volta para o jogo. Enquanto o mouse está sobre uma janela do Guia, as teclas não chegam ao jogo.
- Comparar item e Upgrader usam a pasta do Path of Building 2 para Windows (a portátil ou a instalada pelo Wine) com o LuaJIT do sistema. Instale o pacote `luajit` da sua distribuição. O Guia procura a pasta do PoB2 na sua pasta pessoal. Se não achar, escolha a pasta em Configurações.

## Ainda não funciona

- Prévia dos sons do filtro que vêm do jogo.
- Atualização automática. O Guia avisa da versão nova, e o botão "Baixar a versão nova" abre a página de Releases.

## Se algo falhar

O log fica em `~/.config/guia-do-exilado/debug.log`. Procure estas linhas:

- `inicio` com `"focus":false`: o Guia abriu sem X11. Confira se o XWayland está instalado.
- `foco` com `"jogo":true`: a janela do jogo foi reconhecida.
- `atalho NÃO registrado`: outro programa ou o sistema já usa a tecla. Troque nas Configurações, em Atalhos.
- `o jogo não copiou o item a tempo`: a cópia não chegou. Confira se o mouse estava em cima de um item.

---

# Linux (English)

Guia do Exilado runs on Linux with Path of Exile 2 from Steam (Proton). Tested on Arch (Omarchy) with Hyprland and on Ubuntu 26.04 with GNOME.

- Keep the game windowed or in "Windowed Fullscreen", the two modes tested. Exclusive fullscreen was not tested.
- Change the omnikey if your keyboard has no CapsLock, in Settings, under Hotkeys.
- Mark the AppImage as executable and open it. FUSE 2 is not needed. If it does not open, add `--appimage-extract-and-run` or use the `.tar.gz` (extract it and run `guia-do-exilado` from the folder).
- To add it to the applications menu, run the commands under "Atalho no menu de aplicativos" in the folder with the AppImage.
- If something fails, look at `~/.config/guia-do-exilado/debug.log`: `"focus":false` means X11 is missing, and `atalho NÃO registrado` means another program already uses the hotkey.
- The Guide opens under X11 (XWayland), like the game, even in a Wayland session.
- A key sent to the game goes out when you let go of the hotkey.
- In fullscreen the game holds the mouse. While the mouse is over one of the Guide's windows, that window takes the keyboard and the game lets go of the mouse. Keys reach the game again once the mouse leaves it.
- Item compare and the Upgrader run the Windows Path of Building 2 folder (portable, or installed through Wine) on the system's LuaJIT. Install your distro's `luajit` package. The Guide looks for the PoB2 folder in your home folder, and you can pick it in Settings.
- Not working yet: the game's own filter sound preview and automatic updates (the Guide shows the new version and the button opens the Releases page).
