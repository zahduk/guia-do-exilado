# Política de segurança

## Versões cobertas

Só a última versão publicada em [Releases](https://github.com/zahduk/guia-do-exilado/releases/latest) recebe correções.
O app avisa e instala atualizações sozinho.

## Como reportar

Achou algo que pode expor a conta ou o computador de quem usa o app (por exemplo, vazamento da sessão do site de
trade, execução de código, falha no atualizador)?

1. **Não abra uma issue pública.**
2. Use **Security → Report a vulnerability** neste repositório (aviso privado ao mantenedor). Se a opção não aparecer,
   chame o mantenedor em mensagem privada no [Discord](https://discord.gg/aby2dDHtgt) e combine um canal privado.
3. Conte o que acontece, os passos para reproduzir, a versão do app e o impacto que você imagina.

**Nunca mande o seu POESESSID, cookies ou senha**, nem em prints ou logs: eles dão acesso à sua conta. O `debug.log`
das versões novas já apaga esses dados.

A ideia é responder em até 7 dias e publicar a correção antes de detalhar a falha em público. Quem reportar recebe o
crédito nas notas da versão, se quiser.

## Escopo

Dentro: o app (processo principal, janelas, atualizador), a forma como a sessão do trade é guardada e usada, e os
scripts de build e publicação deste repositório.

Fora: o site da GGG, o Path of Building, o poe.ninja e outros sites de terceiros (reporte para eles), e ataques que já
exigem controle total da sua conta do Windows.

---

# Security policy (English)

Only the latest release gets fixes. To report a vulnerability, **do not open a public issue**: use
**Security → Report a vulnerability** on this repository, or contact the maintainer privately on
[Discord](https://discord.gg/aby2dDHtgt). Never send your POESESSID, cookies or password. We aim to answer within 7
days and to ship the fix before disclosing details.
