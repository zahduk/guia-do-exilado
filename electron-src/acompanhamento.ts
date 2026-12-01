import { faseDoNivel } from '../src/app/core/build/acompanhamento/avaliacao'
import { etapaDaReferencia, guiaDoAcompanhamento, type GuiaDoAcompanhamento } from '../src/app/core/build/acompanhamento/comparacao'
import type { EstadoDaReferencia, EstadoDoAcompanhamento, EstadoDoPersonagem } from '../src/app/core/build/acompanhamento/estado'
import type { BuildAberta, BuildsSalvas, ResultadoBuildSalva } from '../src/app/core/build/build/builds-salvas'
import type { abrirConfiguracoes } from './configuracoes'
import { situacaoInicial } from '../src/app/core/build/jogo/log-do-jogo'
import type { MotorPob } from '../src/app/core/build/motor-pob/motor-pob'
import {
  escolherArquivoDoPersonagem,
  lerPersonagem,
  listarBuildsDoPob,
  type ArquivoDoPob,
  type PersonagemAtual,
} from '../src/app/core/build/personagem/personagem-do-pob'
import { acompanharLog, encontrarClientTxt } from './log-do-jogo'

type Dependencias = {
  configuracoes: ReturnType<typeof abrirConfiguracoes>
  // O Client.txt que o Guia do Exilado já está lendo.
  clientTxtDoApp: () => string | null
  motor: MotorPob
  builds: BuildsSalvas
  pastaPadraoDoPob: string
  aoMudar: (estado: EstadoDoAcompanhamento) => void
}

// A pasta do PoB é pequena; consultar de tempos em tempos pega também a pasta criada depois e arquivos trocados.
const INTERVALO_DA_PASTA = 2000

export function iniciarAcompanhamento({ configuracoes, clientTxtDoApp, motor, builds, pastaPadraoDoPob, aoMudar }: Dependencias) {
  let clientTxt: string | null = null
  let situacao = situacaoInicial
  let pararLog = () => {}
  let arquivosDoPob: ArquivoDoPob[] = []
  let personagem: EstadoDoPersonagem = { tipo: 'sem-builds' }
  // Arquivo e data da versão calculada (ou em cálculo), para recalcular só quando o PoB salvar de novo.
  let versaoCalculada: string | null = null
  let referencia: EstadoDaReferencia = { tipo: 'nenhuma' }

  const pastaDoPob = () => configuracoes.ler().pastaDoPob ?? pastaPadraoDoPob
  // Fase para escolher a etapa sozinho: a do jogo; sem o jogo, a do nível do personagem; sem nada, o começo.
  const faseAtual = () =>
    situacao.fase ?? faseDoNivel(personagem.tipo === 'pronto' ? personagem.personagem.conjunto.nivel : situacao.personagem?.nivel ?? 1)
  const etapa = () => {
    if (referencia.tipo !== 'pronta') return null
    const { conjuntos, id } = referencia.build
    const escolhida = configuracoes.ler().etapas?.[id] ?? null
    return { ...etapaDaReferencia(conjuntos, faseAtual(), escolhida), automatica: etapaDaReferencia(conjuntos, faseAtual(), null).indice }
  }
  const guia = (): GuiaDoAcompanhamento | null =>
    personagem.tipo !== 'pronto'
      ? null
      : guiaDoAcompanhamento({
          personagem: personagem.personagem.conjunto,
          nivelNoJogo: situacao.personagem?.nivel ?? null,
          faseDoJogo: situacao.fase,
          referencia: referencia.tipo === 'pronta' ? referencia.build.conjuntos : null,
          etapa: etapa()?.indice ?? null,
        })
  const estado = (): EstadoDoAcompanhamento => ({
    clientTxt,
    situacao,
    pastaDoPob: pastaDoPob(),
    arquivosDoPob,
    personagem,
    referencia,
    etapa: etapa(),
    guia: guia(),
  })
  const avisar = () => aoMudar(estado())

  function lerLog() {
    pararLog()
    situacao = situacaoInicial
    clientTxt = configuracoes.ler().clientTxt ?? clientTxtDoApp() ?? encontrarClientTxt()
    if (clientTxt) {
      pararLog = acompanharLog(clientTxt, (nova) => {
        situacao = nova
        avisar()
      })
    }
    avisar()
  }

  async function calcularPersonagem(arquivo: ArquivoDoPob, versao: string) {
    personagem = { tipo: 'calculando', arquivo }
    avisar()
    const lido = await lerPersonagem(arquivo, { motor }).catch(
      (erro): PersonagemAtual => ({ ok: false, erro: { tipo: 'falha-do-motor', detalhe: String(erro) } }),
    )
    // Enquanto calculava, o jogador pode ter escolhido outro arquivo ou salvado de novo.
    if (versaoCalculada !== versao) return
    personagem = lido.ok ? { tipo: 'pronto', personagem: lido } : { tipo: 'erro', arquivo, erro: lido.erro }
    avisar()
  }

  function olharPastaDoPob() {
    try {
      olharPastaDoPobAgora()
    } catch (erro) {
      // Roda de tempos em tempos: um erro aqui não pode derrubar o app.
      console.warn('[build] pasta do PoB:', erro)
    }
  }

  function olharPastaDoPobAgora() {
    const novos = listarBuildsDoPob(pastaDoPob())
    const mudouALista = JSON.stringify(novos) !== JSON.stringify(arquivosDoPob)
    arquivosDoPob = novos
    const arquivo = escolherArquivoDoPersonagem(arquivosDoPob, configuracoes.ler().arquivoDoPersonagem)
    const versao = arquivo ? `${arquivo.caminho}|${arquivo.modificadoEm}` : null
    if (versao !== versaoCalculada) {
      versaoCalculada = versao
      if (arquivo && versao) {
        calcularPersonagem(arquivo, versao)
        return
      }
      personagem = { tipo: 'sem-builds' }
      avisar()
      return
    }
    if (mudouALista) avisar()
  }

  async function abrirReferencia(id: string | null) {
    if (!id) {
      referencia = { tipo: 'nenhuma' }
      avisar()
      return
    }
    referencia = { tipo: 'calculando', id }
    avisar()
    const aberta = await builds.abrir(id).catch(
      (erro): ResultadoBuildSalva => ({ ok: false, erro: { tipo: 'falha-do-motor', detalhe: String(erro) } }),
    )
    if (configuracoes.ler().buildDeReferencia !== id) return
    referencia = aberta.ok ? { tipo: 'pronta', build: aberta.build } : { tipo: 'erro', id, erro: aberta.erro }
    avisar()
  }

  lerLog()
  olharPastaDoPob()
  const relogioDaPasta = setInterval(olharPastaDoPob, INTERVALO_DA_PASTA)
  abrirReferencia(configuracoes.ler().buildDeReferencia)

  const ehAReferencia = (id: string) => configuracoes.ler().buildDeReferencia === id

  return {
    estado,
    escolherClientTxt(caminho: string) {
      configuracoes.mudar({ clientTxt: caminho })
      lerLog()
    },
    escolherPastaDoPob(pasta: string) {
      configuracoes.mudar({ pastaDoPob: pasta, arquivoDoPersonagem: null })
      olharPastaDoPob()
    },
    escolherArquivoDoPersonagem(caminho: string) {
      configuracoes.mudar({ arquivoDoPersonagem: caminho })
      olharPastaDoPob()
    },
    seguirBuild(id: string | null) {
      configuracoes.mudar({ buildDeReferencia: id })
      abrirReferencia(id)
    },
    // A tela abriu, reimportou ou corrigiu a fase de uma build: se for a referência, usa a versão nova.
    buildAtualizada(build: BuildAberta) {
      if (!ehAReferencia(build.id)) return
      referencia = { tipo: 'pronta', build }
      avisar()
    },
    faseDaBuildMudou(id: string, titulo: string | null, fase: string) {
      if (!ehAReferencia(id) || referencia.tipo !== 'pronta') return
      const build = referencia.build
      referencia = { tipo: 'pronta', build: { ...build, conjuntos: build.conjuntos.map((c) => (c.titulo === titulo ? { ...c, fase } : c)) } }
      avisar()
    },
    // Fixa a etapa da build seguida (título do conjunto); null volta a seguir a fase do jogo.
    escolherEtapa(titulo: string | null) {
      if (referencia.tipo !== 'pronta') return
      const etapas = { ...(configuracoes.ler().etapas ?? {}) }
      if (titulo === null) delete etapas[referencia.build.id]
      else etapas[referencia.build.id] = titulo
      configuracoes.mudar({ etapas })
      avisar()
    },
    buildRemovida(id: string) {
      // A etapa escolhida para a build removida não serve mais.
      const etapas = configuracoes.ler().etapas ?? {}
      if (id in etapas) {
        const { [id]: _removida, ...resto } = etapas
        configuracoes.mudar({ etapas: resto })
      }
      if (ehAReferencia(id)) this.seguirBuild(null)
    },
    // O Guia do Exilado achou (ou trocou) o Client.txt.
    clientTxtMudou() {
      if (!configuracoes.ler().clientTxt) lerLog()
    },
    encerrar() {
      pararLog()
      clearInterval(relogioDaPasta)
    },
  }
}
