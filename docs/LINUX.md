# Linux

O Guia do Exilado roda no Linux com o Path of Exile 2 pela Steam (Proton). Testado em Arch (Omarchy) com Hyprland.

## Antes de jogar

- Deixe o jogo em janela ou em "Tela cheia em janela" (opções gráficas, Modo de janela). São os dois modos testados. A tela cheia exclusiva não foi testada.
- Troque a omnikey se o seu teclado não tem CapsLock ou se o sistema usa essa tecla para outra coisa. Nas Configurações, em Atalhos, escolha outra tecla, por exemplo F4.

## Rodar

Baixe o AppImage e rode:

    chmod +x "Guia do Exilado-<versão>-linux-x86_64.AppImage"
    "./Guia do Exilado-<versão>-linux-x86_64.AppImage"

Se aparecer erro de `libfuse.so.2`, instale o FUSE 2 da sua distribuição, rode com `--appimage-extract-and-run` ou baixe o `.tar.gz`, que é só extrair e rodar o `guia-do-exilado` de dentro da pasta.

## Como funciona

- O jogo pelo Proton é um programa X11, e o Guia também abre em X11 (XWayland), mesmo em sessão Wayland. É assim que ele posiciona as janelas, registra os atalhos e manda as teclas.
- A pasta do jogo e o `Client.txt` são achados nas bibliotecas da Steam (nativa, Flatpak e Snap). O filtro de itens é achado dentro do prefixo do Proton.
- Uma tecla enviada ao jogo sai quando você solta a tecla do atalho. No X11 o teclado fica reservado ao atalho enquanto a tecla está apertada.
- Em tela cheia o jogo prende o mouse. Com o mouse em cima de uma janela do Guia, ela pega o teclado e o jogo solta o mouse. Ao sair de cima dela, o teclado volta para o jogo. Enquanto o mouse está sobre uma janela do Guia, as teclas não chegam ao jogo.

## Ainda não funciona

- Comparar item e Upgrader com o Path of Building 2.
- Prévia dos sons do filtro que vêm do jogo.
- Atualização automática. O Guia avisa da versão nova e a página de Releases tem o AppImage.

---

# Linux (English)

Guia do Exilado runs on Linux with Path of Exile 2 from Steam (Proton). Tested on Arch (Omarchy) with Hyprland.

- Keep the game windowed or in "Windowed Fullscreen", the two modes tested. Exclusive fullscreen was not tested.
- Change the omnikey if your keyboard has no CapsLock, in Settings, under Hotkeys.
- Run the AppImage. If it fails with `libfuse.so.2`, install FUSE 2, add `--appimage-extract-and-run`, or use the `.tar.gz` (extract it and run `guia-do-exilado` from the folder).
- The Guide opens under X11 (XWayland), like the game, even in a Wayland session.
- A key sent to the game goes out when you let go of the hotkey.
- In fullscreen the game holds the mouse. While the mouse is over one of the Guide's windows, that window takes the keyboard and the game lets go of the mouse. Keys reach the game again once the mouse leaves it.
- Not working yet: Path of Building 2 features, the game's own filter sound preview, and automatic updates.
