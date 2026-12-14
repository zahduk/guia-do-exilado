# Guia do Exilado no macOS

Guia rápido para rodar e empacotar o **Guia do Exilado** em Macs com macOS 13 ou superior.

## Requisitos

| Item | Mínimo |
|---|---|
| Sistema | macOS 13 (Ventura) ou superior |
| Arquitetura | Apple Silicon (`arm64`) ou Intel (`x64`) |
| Node.js | 22+ |
| Xcode Command Line Tools | recomendadas (`xcode-select --install`) |

O projeto gera binários nativos para a arquitetura da máquina em que você está buildando. Para distribuir `x64` a partir de um Apple Silicon (ou vice-versa), informe a arquitetura explícita ao `electron-builder`.

## Rodar em desenvolvimento

No diretório do projeto:

```bash
npm ci
npm run dev
```

Se preferir subir o app diretamente, sem o modo watch:

```bash
npm run app
```

`npm run dev` reinicia o processo principal ao salvar arquivos do `main/` e do `preload/`. Alterações no `renderer/` são aplicadas a quente.

## Gerar o pacote macOS

Pacote completo (`.dmg` e `.zip`, com assinatura quando houver identidade configurada):

```bash
npm run dist:mac
```

Para gerar apenas o diretório `dist/mac` sem assinar — útil em CI, máquinas sem certificado ou testes locais:

```bash
CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac:dir
```

Com `CSC_IDENTITY_AUTO_DISCOVERY=false` o `electron-builder` não procura identidade no chaveiro e produz um build **não assinado** e **não notarizado**. O macOS exibirá aviso de segurança ao abrir; isso é esperado.

Se o build falhar com erro de certificado, verifique se há identidade válida:

```bash
security find-identity -v -p codesigning
```

## Permissão de Acessibilidade

Ao iniciar, o app pode solicitar acesso a **Acessibilidade**. O caminho é:

**Ajustes do Sistema → Privacidade e Segurança → Acessibilidade**

E adicione o Guia do Exilado à lista de apps permitidos.

**Por que é necessária:** o app usa a API de eventos do sistema (CoreGraphics) para observar entradas globais — os atalhos de cópia de item e as macros de chat. Sem essa permissão, o macOS simplesmente não entrega esses eventos ao processo.

**O app funciona sem travar mesmo sem ela.** O que muda é o comportamento:

- Atalhos globais de cópia de item ficam indisponíveis.
- Macros de chat não são disparadas.
- Toda a interface, o tracking e o restante das funcionalidades seguem normais.

Você pode conceder a permissão depois, a qualquer momento, sem reinstalar nada. Basta marcar o app na lista e reiniciar o Guia do Exilado para que o macOS reconheça a mudança.

Para remover o acesso, selecione o app na mesma tela e clique no botão de remoção (`−`).

## Caminhos detectados automaticamente

O app procura as instalações de Path of Exile 2 nos locais padrão do macOS. A ordem de detecção é:

1. **Steam nativa** — biblioteca padrão do usuário, incluindo bibliotecas externas (`~/Library/.../steamapps`).
2. **`~/Library/Application Support/Path of Exile 2`** — instalação standalone.
3. **CrossOver bottles** — `Contents/Documents/Crossover Bottles/.../My Games/Path of Exile 2`.
4. **Whisky bottles** — `~/Library/Containers/com.isaacmarovitz.Whisky/Bottles/.../My Games/Path of Exile 2`.
5. **`~/Documents/My Games/Path of Exile 2`** — caminho padrão do jogo fora de wrappers.

Se o jogo estiver em um volume externo ou em um diretório incomum, defina a variável de ambiente apontando para a pasta raiz. O app usa a mesma lógica de detecção para os arquivos de configuração do jogo.

## PoB2 headless (opcional)

O app pode usar o **Path of Building Community** em modo headless, apenas para calcular values. Se o PoB2 não estiver presente, o app degrada graciosamente: a interface continua funcionando, com indicadores visuais de那种 status.

Para instalar o LuaJIT necessário pelo PoB2 headless via Homebrew:

```bash
brew install luajit
```

Isso produz o `libluajit-5.1.dylib` que o PoB2 espera encontrar. Confira o caminho gerado:

```bash
brew --prefix luajit
```

Se o Homebrew estiver instalado em prefixo custom, exporte a variável correspondente antes de subir o app.

### Degradação graciosa

- **PoB2 ausente** → a calculadora fica indisponível; nada quebra.
- **FMOD ausente** → os sons do app são desativados, sem impacto no restante.
- **LuaJIT ausente** → o modo headless não sobe, e o app segue normalmente.

Essas dependências são opcionais e não bloqueiam o build nem o uso da interface.
