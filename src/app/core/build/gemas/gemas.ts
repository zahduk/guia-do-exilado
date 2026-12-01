import gemasDoPob from './gemas-do-pob.json'
import explicacoes from './explicacoes.json'

// Uma entrada da base de explicações (ADR 0001). Gemas de suporte só têm `explicacao` (o papel do suporte).
export type Explicacao = { explicacao: string; comoUsar?: string }
export type BaseDeExplicacoes = Record<string, Explicacao>

export const baseDeExplicacoes: BaseDeExplicacoes = explicacoes

export type PapelDaSkill = 'dano' | 'movimento' | 'aura-buff' | 'lacaio' | 'maldicao-marca' | 'grito' | 'gatilho'

export type GemaExplicada = {
  nomeIngles: string
  // Nome oficial do cliente PT-BR; null quando o jogo não tem tradução conhecida.
  nomePt: string | null
  explicacao: string | null
  comoUsar: string | null
  papel: PapelDaSkill | 'suporte'
  // true quando não há explicação na base e mostramos a descrição oficial do jogo (em inglês).
  descricaoOficial: boolean
}

type GemaDoPob = (typeof gemasDoPob)[number]

const gemasPorId = new Map<string, GemaDoPob>(gemasDoPob.map((g) => [g.id, g]))

// Papel de uma skill pelas tags do PoB, na ordem de prioridade.
function papelDaSkill(gema: GemaDoPob | undefined): PapelDaSkill {
  const tags = new Set(gema?.tags ?? [])
  if (tags.has('travel')) return 'movimento'
  if (tags.has('meta')) return 'gatilho'
  if (tags.has('minion') || tags.has('companion')) return 'lacaio'
  if (tags.has('curse') || tags.has('mark')) return 'maldicao-marca'
  if (tags.has('warcry')) return 'grito'
  if (tags.has('aura') || tags.has('herald') || tags.has('banner') || (tags.has('buff') && tags.has('persistent'))) return 'aura-buff'
  return 'dano'
}

export function explicarGema(
  { id, nome, suporte }: { id: string | null; nome: string | null; suporte: boolean },
  base: BaseDeExplicacoes,
): GemaExplicada {
  const gema = id ? gemasPorId.get(id) : undefined
  const entrada = id ? base[id] : undefined
  return {
    nomeIngles: nome ?? gema?.nome ?? 'Gema desconhecida',
    nomePt: gema?.nomePt ?? null,
    explicacao: entrada?.explicacao ?? gema?.descricao ?? null,
    comoUsar: entrada?.comoUsar ?? null,
    papel: suporte ? 'suporte' : papelDaSkill(gema),
    descricaoOficial: !entrada && Boolean(gema?.descricao),
  }
}
