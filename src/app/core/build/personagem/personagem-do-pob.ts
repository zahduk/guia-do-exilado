import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { lerXmlDoPob, type ConjuntoDaBuild, type ErroImportacao, type ResumoDaBuild } from '../build/importar-build'
import type { MotorPob } from '../motor-pob/motor-pob'

// Uma build salva na pasta do Path of Building. `nome` é o caminho dentro da pasta, sem ".xml".
export type ArquivoDoPob = { caminho: string; nome: string; modificadoEm: string }

export type PersonagemAtual =
  | { ok: true; arquivo: ArquivoDoPob; resumo: ResumoDaBuild; conjunto: ConjuntoDaBuild }
  | { ok: false; erro: ErroImportacao }

function arquivosXml(pasta: string): string[] {
  let entradas
  try {
    entradas = readdirSync(pasta, { withFileTypes: true })
  } catch {
    return []
  }
  return entradas.flatMap((e) => {
    const caminho = join(pasta, e.name)
    if (e.isDirectory()) return arquivosXml(caminho)
    return e.isFile() && e.name.toLowerCase().endsWith('.xml') ? [caminho] : []
  })
}

export function listarBuildsDoPob(pasta: string): ArquivoDoPob[] {
  return arquivosXml(pasta)
    .flatMap((caminho) => {
      let modificadoEm: string
      try {
        modificadoEm = statSync(caminho).mtime.toISOString()
      } catch {
        // O PoB apagou ou trocou o arquivo enquanto a pasta era lida: entra na próxima consulta.
        return []
      }
      return [{ caminho, nome: relative(pasta, caminho).replace(/\\/g, '/').replace(/\.xml$/i, ''), modificadoEm }]
    })
    .sort((a, b) => b.modificadoEm.localeCompare(a.modificadoEm))
}

// O arquivo escolhido pelo jogador; sem escolha, ou se ele não existe mais, a build salva mais recente.
export function escolherArquivoDoPersonagem(arquivos: ArquivoDoPob[], escolhido: string | null): ArquivoDoPob | null {
  return arquivos.find((a) => a.caminho === escolhido) ?? arquivos[0] ?? null
}

// O personagem é o conjunto que está ativo no PoB (o que o jogador importou da conta).
export async function lerPersonagem(arquivo: ArquivoDoPob, { motor }: { motor: MotorPob }): Promise<PersonagemAtual> {
  const build = await lerXmlDoPob(readFileSync(arquivo.caminho, 'utf8'), { motor })
  if (!build.ok) return build
  const conjunto = build.conjuntos.find((c) => c.ativo) ?? build.conjuntos[0]
  return { ok: true, arquivo, resumo: build.resumo, conjunto }
}
