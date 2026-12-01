import { inflateSync } from 'node:zlib'
import { XMLParser } from 'fast-xml-parser'
import { deduzirFase } from '../fases/fases'
import type { CalculoDaBuild, MotorPob, NumerosDoConjunto } from '../motor-pob/motor-pob'
import { lerNotas, type LinhaDaNota } from './notas'
import { codigosNaPagina, lerLink } from './resolver-link'
import { baseDeExplicacoes, type BaseDeExplicacoes } from '../gemas/gemas'
import { descreverDano, explicarGemas, tipoDeDefesa, type GemasDoConjunto, type TipoDeDefesa } from './resumo-do-conjunto'

export type ResumoDaBuild = {
  classe: string
  ascendencia: string | null
  nivel: number
  skillPrincipal: string | null
  // As notas que o autor escreveu no PoB (aba Notes), em linhas de trechos coloridos.
  notas: LinhaDaNota[]
}

export type ErroImportacao =
  | { tipo: 'codigo-invalido' }
  | { tipo: 'build-nao-e-poe2' }
  | { tipo: 'link-nao-suportado'; site: string }
  | { tipo: 'link-fora-do-ar'; site: string }
  | { tipo: 'link-sem-build'; site: string }
  | { tipo: 'falha-do-motor'; detalhe: string }

// Um conjunto da build com os seus números, a fase do jogo em que ele começa a valer
// e o resumo em português de dano e defesa.
export type ConjuntoDaBuild = NumerosDoConjunto & {
  fase: string
  dano: string[]
  defesa: TipoDeDefesa
  gemas: GemasDoConjunto
  // Título do conjunto de onde vieram os itens, quando o autor deixou os itens deste vazios no PoB.
  itensDe: string | null
}

export type ResultadoImportacao =
  // `codigo` é o código PoB lido (o do link, quando a entrada foi um link).
  | { ok: true; codigo: string; resumo: ResumoDaBuild; conjuntos: ConjuntoDaBuild[] }
  | { ok: false; erro: ErroImportacao }

// A internet entra como dependência para os testes poderem trocá-la por uma versão falsa.
// `buscarTexto` lança erro quando não há conexão ou o site não responde.
export type Internet = { buscarTexto(url: string): Promise<{ status: number; texto: string }> }

// `explicacoes` troca a base de explicações (só os testes usam).
export type Dependencias = { motor: MotorPob; internet: Internet; explicacoes?: BaseDeExplicacoes }

type Gem = { nameSpec?: string; gemId?: string }
type Skill = { mainActiveSkill?: string; Gem?: Gem | Gem[] }

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  isArray: (nome) => ['SkillSet', 'Skill', 'Gem'].includes(nome),
})

// Código PoB: XML comprimido com zlib, em base64 com alfabeto de URL.
function decodificarCodigoPob(codigo: string): string | null {
  const base64 = codigo.trim().replace(/-/g, '+').replace(/_/g, '/')
  try {
    return inflateSync(Buffer.from(base64, 'base64')).toString('utf8')
  } catch {
    return null
  }
}

function lerSkillPrincipal(raiz: any): string | null {
  const skills = raiz.Skills
  const skillSets: any[] = skills?.SkillSet ?? []
  const skillSetAtivo = skillSets.find((s) => s.id === skills.activeSkillSet) ?? skillSets[0]
  const grupos: Skill[] = skillSetAtivo?.Skill ?? []
  const grupo = grupos[Number(raiz.Build.mainSocketGroup ?? 1) - 1]
  const gemasAtivas = ((grupo?.Gem ?? []) as Gem[]).filter((g) => !g.gemId?.includes('SupportGem'))
  return gemasAtivas[Number(grupo?.mainActiveSkill ?? 1) - 1]?.nameSpec ?? null
}

// Decodifica o código e devolve o XML e o documento lido, ou null se não for um código PoB.
function lerCodigoPob(codigo: string): { xml: string; documento: any } | null {
  const xml = decodificarCodigoPob(codigo)
  if (xml === null) return null
  let documento: any
  try {
    documento = parser.parse(xml)
  } catch {
    return null
  }
  return documento?.PathOfBuilding2 || documento?.PathOfBuilding ? { xml, documento } : null
}

type Codigo = { ok: true; codigo: string } | { ok: false; erro: ErroImportacao }

async function buscarCodigoDoLink(site: string, endereco: string, internet: Internet): Promise<Codigo> {
  let resposta: { status: number; texto: string }
  try {
    resposta = await internet.buscarTexto(endereco)
  } catch {
    return { ok: false, erro: { tipo: 'link-fora-do-ar', site } }
  }
  if (resposta.status >= 400) return { ok: false, erro: { tipo: 'link-fora-do-ar', site } }

  const candidatos = [resposta.texto.trim(), ...codigosNaPagina(resposta.texto)]
  const codigo = candidatos.find((c) => lerCodigoPob(c) !== null)
  return codigo ? { ok: true, codigo } : { ok: false, erro: { tipo: 'link-sem-build', site } }
}

export async function importarBuild(
  entrada: string,
  { motor, internet, explicacoes = baseDeExplicacoes }: Dependencias,
): Promise<ResultadoImportacao> {
  let codigo = entrada
  const link = lerLink(entrada)
  if (link.tipo === 'nao-suportado') return { ok: false, erro: { tipo: 'link-nao-suportado', site: link.site } }
  if (link.tipo === 'suportado') {
    const busca = await buscarCodigoDoLink(link.site, link.endereco, internet)
    if (!busca.ok) return busca
    codigo = busca.codigo
  }

  const lido = lerCodigoPob(codigo)
  if (!lido) return { ok: false, erro: { tipo: 'codigo-invalido' } }
  const resultado = await resumirBuild(lido, motor, explicacoes)
  return resultado.ok ? { ...resultado, codigo: codigo.trim() } : resultado
}

export type BuildResumida = { ok: true; resumo: ResumoDaBuild; conjuntos: ConjuntoDaBuild[] } | { ok: false; erro: ErroImportacao }

// Uma build salva pelo Path of Building no disco: o arquivo já é o XML, sem a compressão do código.
export async function lerXmlDoPob(
  xml: string,
  { motor, explicacoes = baseDeExplicacoes }: Pick<Dependencias, 'motor' | 'explicacoes'>,
): Promise<BuildResumida> {
  let documento: any
  try {
    documento = parser.parse(xml)
  } catch {
    return { ok: false, erro: { tipo: 'codigo-invalido' } }
  }
  return resumirBuild({ xml, documento }, motor, explicacoes)
}

async function resumirBuild(
  lido: { xml: string; documento: any },
  motor: MotorPob,
  explicacoes: BaseDeExplicacoes,
): Promise<BuildResumida> {
  // O PoB do PoE 1 grava a raiz como PathOfBuilding; o do PoE 2, como PathOfBuilding2.
  if (lido.documento?.PathOfBuilding?.Build) return { ok: false, erro: { tipo: 'build-nao-e-poe2' } }
  const raiz = lido.documento?.PathOfBuilding2
  const build = raiz?.Build
  if (!build) return { ok: false, erro: { tipo: 'codigo-invalido' } }

  let calculo: CalculoDaBuild
  try {
    calculo = await motor.calcular(lido.xml)
  } catch (erro) {
    return { ok: false, erro: { tipo: 'falha-do-motor', detalhe: erro instanceof Error ? erro.message : String(erro) } }
  }

  return {
    ok: true,
    conjuntos: herdarItens(
      calculo.conjuntos.map((c) => ({
        ...c,
        fase: deduzirFase(c.titulo),
        dano: descreverDano(c),
        defesa: tipoDeDefesa(c),
        gemas: explicarGemas(c, explicacoes),
        itensDe: null,
      })),
    ),
    resumo: {
      classe: build.className,
      ascendencia: build.ascendClassName && build.ascendClassName !== 'None' ? build.ascendClassName : null,
      nivel: Number(build.level),
      skillPrincipal: lerSkillPrincipal(raiz),
      notas: lerNotas(raiz.Notes),
    },
  }
}

// Conjunto sem itens (o autor não montou os itens daquela etapa no PoB): usa os da etapa anterior que tem itens.
export function herdarItens(conjuntos: ConjuntoDaBuild[]): ConjuntoDaBuild[] {
  let anterior: ConjuntoDaBuild | null = null
  return conjuntos.map((c) => {
    if (c.itens.length > 0) {
      anterior = c
      return c
    }
    return anterior ? { ...c, itens: anterior.itens, itensDe: anterior.titulo } : c
  })
}
