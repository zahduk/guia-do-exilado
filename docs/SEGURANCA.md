# Segurança

O Guia do Exilado funciona como um programa/navegador aberto ao lado do jogo.

## O que o app nunca faz

- Ler ou alterar a memória do jogo.
- Injetar DLL ou código no jogo.
- Capturar a tela ou ler o que aparece nela (OCR).
- Fazer mais de uma ação por tecla, ou qualquer ação sem você apertar uma tecla ou clicar.

## O que o app lê

- O log do jogo (`Client.txt`), para a campanha avançar sozinha.
- O item que você copia com o PoE2 em foco (incluindo avaliação local em memória no sidecar PoB2 via `Shift+C` ou botão **Buscar Upgrade**, sem alterar a build `.xml` salva em disco).
- Qual janela está na frente, para os atalhos só funcionarem com o PoE2 em foco.
- Caso você opte por informar o cookie `POESESSID` para ampliar o limite de filtros na busca de upgrades do PoB2, o token é criptografado localmente com `safeStorage` do sistema operacional e usado apenas em chamadas ao site oficial do Trade.

## Atualizações

O app baixa só da página de Releases deste repositório e confere o arquivo antes de instalar. O Windows pode mostrar o aviso do
SmartScreen porque o executável ainda não é assinado.
