import { ordemDaFase, type Elemento } from '../fases/fases'
import type { NumerosDoConjunto, Passivas } from '../motor-pob/motor-pob'
import { avaliarPersonagem, faseDoNivel, type Veredito } from './avaliacao'
import { compararEquipamento, type EspacoDoEquipamento } from './equipamento'

type ConjuntoComFase = NumerosDoConjunto & { fase: string }

// O que o personagem ainda não tem do conjunto da build de referência.
export type OQueFalta = {
  // A skill principal da referência, quando o personagem não tem a gema dela.
  skillPrincipal: string | null
  // Suportes do grupo da skill principal da referência.
  suportes: string[]
  // Skills ativas dos outros grupos da referência.
  outrasSkills: string[]
  unicos: string[]
}

export type ProximoPasso =
  | { tipo: 'resistencia'; elemento: Elemento; tem: number; meta: number }
  | { tipo: 'vida'; tem: number; meta: number }
  | { tipo: 'skill-principal'; gema: string }
  | { tipo: 'suporte'; gema: string }
  | { tipo: 'unico'; nome: string }
  | { tipo: 'mod'; slot: string; texto: string }
  | { tipo: 'outra-skill'; gema: string }

export type GuiaDoAcompanhamento = {
  // `peloJogo`: a fase veio do Client.txt; senão, do nível do personagem no PoB.
  fase: { id: string; peloJogo: boolean }
  veredito: Veredito
  conjuntoDaReferencia: ConjuntoComFase | null
  falta: OQueFalta | null
  // Comparação com o conjunto da referência; null sem build seguida.
  equipamento: EspacoDoEquipamento[] | null
  gemas: GrupoDaBuild[] | null
  passivas: ComparacaoDePassivas | null
  proximosPassos: ProximoPasso[]
  // O personagem subiu de nível no jogo depois da última vez que foi salvo no PoB.
  atualizarPob: boolean
}

// Um grupo de gemas ligadas da build, marcando as gemas que você tem (em qualquer grupo).
export type GrupoDaBuild = {
  principal: boolean
  skill: { nome: string; tem: boolean }
  suportes: { nome: string; tem: boolean }[]
}

export type ComparacaoDePassivas = {
  pontos: { seus: number; daBuild: number }
  ascendencia: { seus: number; daBuild: number }
  notaveis: { nome: string; keystone: boolean; ascendencia: boolean; tem: boolean }[]
}

const MAXIMO_DE_PASSOS = 6
const UNICOS = ['UNIQUE', 'RELIC']

// O último conjunto cuja fase já chegou; antes do primeiro, o primeiro.
export function conjuntoParaAFase<T extends { fase: string }>(conjuntos: T[], fase: string): T {
  const atual = ordemDaFase(fase)
  const chegaram = conjuntos.filter((c) => ordemDaFase(c.fase) <= atual)
  return chegaram[chegaram.length - 1] ?? conjuntos[0]
}

// A etapa da build seguida: a que você escolheu (pelo título) ou, sem escolha, a da fase em que você está.
// Se o autor tirou a etapa escolhida da build, volta a seguir a fase.
export function etapaDaReferencia(
  conjuntos: { titulo: string | null; fase: string }[],
  fase: string,
  tituloEscolhido: string | null,
): { indice: number; manual: boolean } {
  if (tituloEscolhido !== null) {
    const indice = conjuntos.findIndex((c) => (c.titulo ?? '') === tituloEscolhido)
    if (indice !== -1) return { indice, manual: true }
  }
  return { indice: Math.max(conjuntos.indexOf(conjuntoParaAFase(conjuntos, fase)), 0), manual: false }
}

const chave = (nome: string | null) => (nome ?? '').trim().toLowerCase()
const unicosSemRepetir = (nomes: string[]) => [...new Map(nomes.map((n) => [chave(n), n])).values()]

export function compararComReferencia(personagem: NumerosDoConjunto, referencia: NumerosDoConjunto): OQueFalta {
  const gemasDoPersonagem = gemasDe(personagem)
  const faltaGema = (nome: string | null): nome is string => !!nome && !gemasDoPersonagem.has(chave(nome))
  const grupoPrincipal = referencia.gruposDeGemas.find((g) => g.principal)
  const outrosGrupos = referencia.gruposDeGemas.filter((g) => g !== grupoPrincipal)
  const skillPrincipal = grupoPrincipal?.gemas.find((g) => !g.suporte)?.nome ?? referencia.skillPrincipal

  const itensDoPersonagem = new Set(personagem.itens.map((i) => chave(i.nome)))
  return {
    skillPrincipal: faltaGema(skillPrincipal) ? skillPrincipal : null,
    suportes: unicosSemRepetir(
      (grupoPrincipal?.gemas ?? [])
        .filter((g) => g.suporte)
        .map((g) => g.nome)
        .filter(faltaGema),
    ),
    outrasSkills: unicosSemRepetir(
      outrosGrupos.flatMap((g) => g.gemas.filter((x) => !x.suporte).map((x) => x.nome)).filter(faltaGema),
    ),
    unicos: unicosSemRepetir(
      referencia.itens
        .filter((i) => UNICOS.includes(i.raridade ?? '') && !itensDoPersonagem.has(chave(i.nome)))
        .map((i) => i.nome),
    ),
  }
}

const gemasDe = (conjunto: NumerosDoConjunto) =>
  new Set(conjunto.gruposDeGemas.flatMap((g) => g.gemas.map((x) => chave(x.nome))))

export function gemasDaBuild(personagem: NumerosDoConjunto, referencia: NumerosDoConjunto): GrupoDaBuild[] {
  const doPersonagem = gemasDe(personagem)
  const marcar = (nome: string) => ({ nome, tem: doPersonagem.has(chave(nome)) })
  return referencia.gruposDeGemas.flatMap((grupo) => {
    const skill = grupo.gemas.find((g) => !g.suporte && g.nome)?.nome
    if (!skill) return []
    const suportes = unicosSemRepetir(grupo.gemas.filter((g) => g.suporte && g.nome).map((g) => g.nome!))
    return [{ principal: grupo.principal, skill: marcar(skill), suportes: suportes.map(marcar) }]
  })
}

export function compararPassivas(seu: Passivas, daBuild: Passivas): ComparacaoDePassivas {
  const seus = new Set(seu.notaveis.map((n) => chave(n.nome)))
  return {
    pontos: { seus: seu.pontos, daBuild: daBuild.pontos },
    ascendencia: { seus: seu.pontosDeAscendencia, daBuild: daBuild.pontosDeAscendencia },
    notaveis: daBuild.notaveis.map((n) => ({ ...n, tem: seus.has(chave(n.nome)) })),
  }
}

// Ordem do que mais importa: resistências, vida, skill principal, suportes, únicos, mods dos itens, outras skills.
// O dano não aparece: ele vem do que falta da build (gemas, mods e passivas).
function proximosPassos(
  veredito: Veredito,
  falta: OQueFalta | null,
  equipamento: EspacoDoEquipamento[] | null,
): ProximoPasso[] {
  const fracos = veredito.pontosFracos
  const passos: ProximoPasso[] = [
    ...fracos.filter((p) => p.tipo === 'resistencia'),
    ...fracos.filter((p) => p.tipo === 'vida'),
    ...(falta?.skillPrincipal ? [{ tipo: 'skill-principal' as const, gema: falta.skillPrincipal }] : []),
    ...(falta?.suportes ?? []).map((gema) => ({ tipo: 'suporte' as const, gema })),
    ...(falta?.unicos ?? []).map((nome) => ({ tipo: 'unico' as const, nome })),
    ...(equipamento ?? []).flatMap((e) => {
      const mod = e.mods.find((m) => !m.tem)
      return mod ? [{ tipo: 'mod' as const, slot: e.slot, texto: mod.texto }] : []
    }),
    ...(falta?.outrasSkills ?? []).map((gema) => ({ tipo: 'outra-skill' as const, gema })),
  ]
  return passos.slice(0, MAXIMO_DE_PASSOS)
}

export function guiaDoAcompanhamento({
  personagem,
  nivelNoJogo,
  faseDoJogo,
  referencia,
  etapa = null,
}: {
  personagem: NumerosDoConjunto
  nivelNoJogo: number | null
  faseDoJogo: string | null
  referencia: ConjuntoComFase[] | null
  // Índice da etapa da referência escolhida por você; null = a da fase.
  etapa?: number | null
}): GuiaDoAcompanhamento {
  const fase = faseDoJogo ? { id: faseDoJogo, peloJogo: true } : { id: faseDoNivel(personagem.nivel), peloJogo: false }
  const conjuntoDaReferencia = !referencia?.length
    ? null
    : etapa !== null && referencia[etapa]
      ? referencia[etapa]
      : conjuntoParaAFase(referencia, fase.id)
  const veredito = avaliarPersonagem(personagem, fase.id)
  const falta = conjuntoDaReferencia ? compararComReferencia(personagem, conjuntoDaReferencia) : null
  const equipamento = conjuntoDaReferencia ? compararEquipamento(personagem.itens, conjuntoDaReferencia.itens) : null
  return {
    fase,
    veredito,
    conjuntoDaReferencia,
    falta,
    equipamento,
    gemas: conjuntoDaReferencia ? gemasDaBuild(personagem, conjuntoDaReferencia) : null,
    passivas: conjuntoDaReferencia ? compararPassivas(personagem.passivas, conjuntoDaReferencia.passivas) : null,
    proximosPassos: proximosPassos(veredito, falta, equipamento),
    atualizarPob: nivelNoJogo !== null && nivelNoJogo > personagem.nivel,
  }
}
