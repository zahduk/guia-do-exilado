// Aba Build no processo principal: motor do Path of Building (PoE 2) sem interface, builds importadas,
// o personagem lido da pasta de builds do PoB e as imagens dos itens. Compilado para electron/build.cjs
// (scripts/build-electron-src.mjs), carregado pelo main.cjs.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { App, Dialog, IpcMain, Net } from 'electron'
import { abrirBuildsSalvas, type Armazenamento, type ResultadoBuildSalva } from '../src/app/core/build/build/builds-salvas'
import type { Internet } from '../src/app/core/build/build/importar-build'
import { iniciarMotorPob } from '../src/app/core/build/motor-pob/motor-pob'
import { ESQUEMA_DA_ARTE } from '../src/app/core/build/itens/arte'
import { iniciarAcompanhamento } from './acompanhamento'
import { abrirConfiguracoes } from './configuracoes'
import { servirArte } from './arte'

// Entra na lista do protocol.registerSchemesAsPrivileged do main.cjs (só pode haver uma chamada).
export const ESQUEMA_PRIVILEGIADO = {
  scheme: ESQUEMA_DA_ARTE,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}

// Dentro do instalador, o motor e o trabalhador ficam fora do app.asar (asarUnpack): as DLLs e o processo filho
// precisam de arquivos de verdade no disco.
const foraDoAsar = (caminho: string) => caminho.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1')

type Dependencias = {
  app: App
  ipcMain: IpcMain
  dialog: Dialog
  net: Net
  // Pasta raiz do app (onde ficam electron/ e vendor/).
  raiz: string
  clientTxtDoApp: () => string | null
  enviar: (canal: string, dados: unknown) => void
  // Texto no idioma do app: tr('português', 'English') (electron/lang.cjs).
  tr: (pt: string, en: string) => string
}

export function iniciarBuild({ app, ipcMain, dialog, net, raiz, clientTxtDoApp, enviar, tr }: Dependencias) {
  const pastaMotor = foraDoAsar(join(raiz, 'vendor', 'motor-pob'))
  const motor = iniciarMotorPob({
    pastaPob: join(pastaMotor, 'pob'),
    trabalhador: foraDoAsar(join(raiz, 'electron', 'motor-pob', 'trabalhador.cjs')),
  })
  app.on('will-quit', () => motor.encerrar())

  // A rede do Chromium: alguns sites de build (Mobalytics, poe.ninja) recusam pedidos que não parecem de navegador.
  const internet: Internet = {
    async buscarTexto(url) {
      const resposta = await net.fetch(url, { signal: AbortSignal.timeout(15_000) })
      return { status: resposta.status, texto: await resposta.text() }
    },
  }

  // JSON na pasta de dados do app; grava num temporário e troca, para não deixar o arquivo pela metade.
  function arquivoNaPastaDeDados(nome: string): Armazenamento {
    const caminho = join(app.getPath('userData'), nome)
    return {
      ler: () => (existsSync(caminho) ? readFileSync(caminho, 'utf8') : null),
      gravar(texto) {
        writeFileSync(`${caminho}.tmp`, texto, 'utf8')
        renameSync(`${caminho}.tmp`, caminho)
      },
    }
  }

  function versaoDoPob(): string | null {
    try {
      return JSON.parse(readFileSync(join(pastaMotor, 'versao.json'), 'utf8')).pob
    } catch {
      return null
    }
  }

  servirArte(join(app.getPath('userData'), 'arte'))
  const builds = abrirBuildsSalvas({ armazenamento: arquivoNaPastaDeDados('builds-salvas.json'), motor, internet })
  const configuracoes = abrirConfiguracoes(arquivoNaPastaDeDados('build-config.json'))
  const acompanhamento = iniciarAcompanhamento({
    configuracoes,
    clientTxtDoApp,
    motor,
    builds,
    pastaPadraoDoPob: join(app.getPath('documents'), 'Path of Building (PoE2)', 'Builds'),
    aoMudar: (estado) => enviar('build:acompanhamento', estado),
  })
  app.on('will-quit', () => acompanhamento.encerrar())

  // Quando a tela recebe a versão nova de uma build, o acompanhamento também recebe.
  const repassar = (resultado: ResultadoBuildSalva) => {
    if (resultado.ok) acompanhamento.buildAtualizada(resultado.build)
    return resultado
  }
  ipcMain.handle('build:listar', () => builds.listar())
  ipcMain.handle('build:importar', (_e, entrada: string) => builds.importar(entrada))
  ipcMain.handle('build:abrir', async (_e, id: string) => repassar(await builds.abrir(id)))
  ipcMain.handle('build:reimportar', async (_e, id: string) => repassar(await builds.reimportar(id)))
  ipcMain.handle('build:renomear', (_e, id: string, nome: string) => builds.renomear(id, nome))
  ipcMain.handle('build:remover', (_e, id: string) => {
    builds.remover(id)
    acompanhamento.buildRemovida(id)
  })
  ipcMain.handle('build:mudar-fase', (_e, id: string, titulo: string | null, fase: string) => {
    builds.mudarFase(id, titulo, fase)
    acompanhamento.faseDaBuildMudou(id, titulo, fase)
  })
  ipcMain.handle('build:versao-do-pob', () => versaoDoPob())
  ipcMain.handle('build:estado', () => acompanhamento.estado())
  ipcMain.handle('build:seguir', (_e, id: string | null) => acompanhamento.seguirBuild(id))
  ipcMain.handle('build:escolher-etapa', (_e, titulo: string | null) => acompanhamento.escolherEtapa(titulo))
  ipcMain.handle('build:escolher-personagem', (_e, caminho: string) => acompanhamento.escolherArquivoDoPersonagem(caminho))
  ipcMain.handle('build:escolher-pasta-do-pob', async () => {
    const escolha = await dialog.showOpenDialog({
      title: tr('Escolha a pasta de builds do Path of Building (PoE 2)', 'Choose the Path of Building (PoE 2) builds folder'),
      defaultPath: acompanhamento.estado().pastaDoPob,
      properties: ['openDirectory'],
    })
    if (!escolha.canceled && escolha.filePaths[0]) acompanhamento.escolherPastaDoPob(escolha.filePaths[0])
  })

  return { clientTxtMudou: () => acompanhamento.clientTxtMudou() }
}
