import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync, unwatchFile, watchFile } from 'node:fs'
import { join } from 'node:path'
import { lerSituacao, situacaoInicial, type SituacaoNoJogo } from '../src/app/core/build/jogo/log-do-jogo'

// O Client.txt pode ter gigabytes; ao abrir, só o final interessa.
const FINAL_LIDO = 5_000_000

function pastasDaSteam(): string[] {
  const steam = 'C:\\Program Files (x86)\\Steam'
  const bibliotecas = [steam]
  try {
    const vdf = readFileSync(join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8')
    for (const [, caminho] of vdf.matchAll(/"path"\s+"([^"]+)"/g)) bibliotecas.push(caminho.replace(/\\\\/g, '\\'))
  } catch {
    // Sem Steam instalada.
  }
  return bibliotecas.map((b) => join(b, 'steamapps', 'common', 'Path of Exile 2'))
}

function pastasDaGgg(): string[] {
  const pastas: string[] = []
  for (const programas of ['C:\\Program Files (x86)', 'C:\\Program Files']) {
    const ggg = join(programas, 'Grinding Gear Games')
    try {
      for (const nome of readdirSync(ggg)) if (nome.startsWith('Path of Exile 2')) pastas.push(join(ggg, nome))
    } catch {
      // Sem instalação da GGG nesse disco.
    }
  }
  return pastas
}

// O Client.txt mais recente entre as instalações comuns do PoE 2.
export function encontrarClientTxt(): string | null {
  const candidatos = [...pastasDaGgg(), ...pastasDaSteam()]
    .map((pasta) => join(pasta, 'logs', 'Client.txt'))
    .filter((arquivo) => existsSync(arquivo))
  candidatos.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  return candidatos[0] ?? null
}

function lerTrecho(caminho: string, inicio: number, fim: number): Buffer {
  const trecho = Buffer.alloc(fim - inicio)
  const arquivo = openSync(caminho, 'r')
  try {
    readSync(arquivo, trecho, 0, trecho.length, inicio)
  } finally {
    closeSync(arquivo)
  }
  return trecho
}

// Lê o log em pedaços, conforme o jogo escreve. `ler` devolve a situação nova, ou null se nada mudou.
// O pedaço de linha que o jogo ainda não terminou de escrever fica guardado em bytes: um acento pode vir cortado ao meio.
export function lerFinalDoLog(caminho: string) {
  let situacao = situacaoInicial
  let lidoAte = 0
  let resto: Buffer = Buffer.alloc(0)

  return {
    ler(tamanho: number): SituacaoNoJogo | null {
      if (tamanho < lidoAte) {
        // O jogo começou o arquivo de novo.
        lidoAte = 0
        resto = Buffer.alloc(0)
        situacao = situacaoInicial
      }
      if (tamanho === lidoAte) return null
      const inicio = lidoAte === 0 ? Math.max(0, tamanho - FINAL_LIDO) : lidoAte
      let bytes = Buffer.concat([resto, lerTrecho(caminho, inicio, tamanho)])
      // Ao pular o começo do arquivo, a primeira linha lida vem cortada.
      if (lidoAte === 0 && inicio > 0) bytes = bytes.subarray(bytes.indexOf(0x0a) + 1)
      lidoAte = tamanho
      const fimDaUltimaLinha = bytes.lastIndexOf(0x0a) + 1
      resto = Buffer.from(bytes.subarray(fimDaUltimaLinha))
      const nova = lerSituacao(bytes.subarray(0, fimDaUltimaLinha).toString('utf8'), situacao)
      if (JSON.stringify(nova) === JSON.stringify(situacao)) return null
      situacao = nova
      return situacao
    },
  }
}

// Lê o final do log e continua lendo o que o jogo escreve. Devolve a função que para de acompanhar.
export function acompanharLog(caminho: string, aoMudar: (situacao: SituacaoNoJogo) => void): () => void {
  const leitor = lerFinalDoLog(caminho)
  const lerAte = (tamanho: number) => {
    const nova = leitor.ler(tamanho)
    if (nova) aoMudar(nova)
  }

  try {
    lerAte(statSync(caminho).size)
  } catch {
    // Arquivo ainda não existe: o jogo cria quando abrir.
  }
  // O jogo mantém o arquivo aberto e o Windows nem sempre avisa mudanças; consultar o tamanho é o mais confiável.
  const aoMudarArquivo = (atual: { size: number }) => {
    try {
      lerAte(atual.size)
    } catch {
      // Arquivo sumiu no meio da leitura; tenta de novo na próxima consulta.
    }
  }
  watchFile(caminho, { interval: 1000 }, aoMudarArquivo)
  return () => unwatchFile(caminho, aoMudarArquivo)
}
