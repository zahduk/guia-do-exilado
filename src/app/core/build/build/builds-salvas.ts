import { randomUUID } from 'node:crypto'
import type { MotorPob } from '../motor-pob/motor-pob'
import { importarBuild, type ConjuntoDaBuild, type ErroImportacao, type Internet, type ResumoDaBuild } from './importar-build'
import { lerLink } from './resolver-link'

// Onde a lista fica gravada (no app, um arquivo JSON na pasta de dados). `ler` devolve null se ainda não existe.
export type Armazenamento = { ler(): string | null; gravar(texto: string): void }

// O que aparece na lista de builds salvas.
export type ItemDaLista = { id: string; nome: string; link: string | null; importadaEm: string }

export type BuildAberta = ItemDaLista & { resumo: ResumoDaBuild; conjuntos: ConjuntoDaBuild[] }

export type ErroBuildSalva = ErroImportacao | { tipo: 'build-nao-encontrada' } | { tipo: 'build-sem-link' }

export type ResultadoBuildSalva = { ok: true; build: BuildAberta } | { ok: false; erro: ErroBuildSalva }

// O que fica no arquivo. As correções de fase são guardadas pelo título do conjunto,
// para sobreviverem a uma reimportação em que o autor mudou a ordem dos conjuntos.
type BuildGravada = ItemDaLista & { codigo: string; fasesCorrigidas: Record<string, string> }

type Arquivo = { versao: 1; builds: BuildGravada[] }

export type DependenciasDasBuildsSalvas = {
  armazenamento: Armazenamento
  motor: MotorPob
  internet: Internet
  agora?: () => Date
}

// Conjunto sem título só acontece em build com um conjunto só.
const chaveDoConjunto = (c: { titulo: string | null }) => c.titulo ?? ''

function lerArquivo(armazenamento: Armazenamento): BuildGravada[] {
  const texto = armazenamento.ler()
  if (texto === null) return []
  try {
    const arquivo = JSON.parse(texto) as Arquivo
    return Array.isArray(arquivo.builds) ? arquivo.builds : []
  } catch {
    return []
  }
}

export function abrirBuildsSalvas({ armazenamento, motor, internet, agora = () => new Date() }: DependenciasDasBuildsSalvas) {
  let builds = lerArquivo(armazenamento)

  function gravar() {
    const arquivo: Arquivo = { versao: 1, builds }
    armazenamento.gravar(JSON.stringify(arquivo, null, 1))
  }

  function aberta(gravada: BuildGravada, resumo: ResumoDaBuild, conjuntos: ConjuntoDaBuild[]): BuildAberta {
    const { id, nome, link, importadaEm } = gravada
    return {
      id,
      nome,
      link,
      importadaEm,
      resumo,
      conjuntos: conjuntos.map((c) => ({ ...c, fase: gravada.fasesCorrigidas[chaveDoConjunto(c)] ?? c.fase })),
    }
  }

  // Sem internet: a entrada é o próprio código salvo.
  async function calcular(gravada: BuildGravada): Promise<ResultadoBuildSalva> {
    const resultado = await importarBuild(gravada.codigo, { motor, internet })
    return resultado.ok ? { ok: true, build: aberta(gravada, resultado.resumo, resultado.conjuntos) } : resultado
  }

  const encontrar = (id: string) => builds.find((b) => b.id === id)

  return {
    listar(): ItemDaLista[] {
      return [...builds]
        .sort((a, b) => b.importadaEm.localeCompare(a.importadaEm))
        .map(({ id, nome, link, importadaEm }) => ({ id, nome, link, importadaEm }))
    },

    async importar(entrada: string): Promise<ResultadoBuildSalva> {
      const resultado = await importarBuild(entrada, { motor, internet })
      if (!resultado.ok) return resultado
      const gravada: BuildGravada = {
        id: randomUUID(),
        nome: [resultado.resumo.ascendencia ?? resultado.resumo.classe, resultado.resumo.skillPrincipal].filter(Boolean).join(' · '),
        link: lerLink(entrada).tipo === 'suportado' ? entrada.trim() : null,
        importadaEm: agora().toISOString(),
        codigo: resultado.codigo,
        fasesCorrigidas: {},
      }
      builds.push(gravada)
      gravar()
      return { ok: true, build: aberta(gravada, resultado.resumo, resultado.conjuntos) }
    },

    async abrir(id: string): Promise<ResultadoBuildSalva> {
      const gravada = encontrar(id)
      return gravada ? calcular(gravada) : { ok: false, erro: { tipo: 'build-nao-encontrada' } }
    },

    // Busca a versão atual no link. Mantém nome e correções de fase dos conjuntos que ainda existem.
    async reimportar(id: string): Promise<ResultadoBuildSalva> {
      const gravada = encontrar(id)
      if (!gravada) return { ok: false, erro: { tipo: 'build-nao-encontrada' } }
      if (!gravada.link) return { ok: false, erro: { tipo: 'build-sem-link' } }
      const resultado = await importarBuild(gravada.link, { motor, internet })
      if (!resultado.ok) return resultado
      const titulos = new Set(resultado.conjuntos.map(chaveDoConjunto))
      gravada.codigo = resultado.codigo
      gravada.importadaEm = agora().toISOString()
      gravada.fasesCorrigidas = Object.fromEntries(Object.entries(gravada.fasesCorrigidas).filter(([titulo]) => titulos.has(titulo)))
      gravar()
      return { ok: true, build: aberta(gravada, resultado.resumo, resultado.conjuntos) }
    },

    renomear(id: string, nome: string) {
      const gravada = encontrar(id)
      if (!gravada || nome.trim() === '') return
      gravada.nome = nome.trim()
      gravar()
    },

    remover(id: string) {
      builds = builds.filter((b) => b.id !== id)
      gravar()
    },

    mudarFase(id: string, tituloDoConjunto: string | null, fase: string) {
      const gravada = encontrar(id)
      if (!gravada) return
      gravada.fasesCorrigidas[chaveDoConjunto({ titulo: tituloDoConjunto })] = fase
      gravar()
    },
  }
}

export type BuildsSalvas = ReturnType<typeof abrirBuildsSalvas>
