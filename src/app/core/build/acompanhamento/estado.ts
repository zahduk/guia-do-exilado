import type { BuildAberta, ErroBuildSalva } from '../build/builds-salvas'
import type { SituacaoNoJogo } from '../jogo/log-do-jogo'
import type { ArquivoDoPob, PersonagemAtual } from '../personagem/personagem-do-pob'
import type { GuiaDoAcompanhamento } from './comparacao'

// O que o processo principal manda para a aba Build (electron-src/acompanhamento.ts).
export type EstadoDoPersonagem =
  | { tipo: 'sem-builds' }
  | { tipo: 'calculando'; arquivo: ArquivoDoPob }
  | { tipo: 'pronto'; personagem: Extract<PersonagemAtual, { ok: true }> }
  | { tipo: 'erro'; arquivo: ArquivoDoPob; erro: ErroBuildSalva }

export type EstadoDaReferencia =
  | { tipo: 'nenhuma' }
  | { tipo: 'calculando'; id: string }
  | { tipo: 'pronta'; build: BuildAberta }
  | { tipo: 'erro'; id: string; erro: ErroBuildSalva }

export type EstadoDoAcompanhamento = {
  clientTxt: string | null
  situacao: SituacaoNoJogo
  pastaDoPob: string
  arquivosDoPob: ArquivoDoPob[]
  personagem: EstadoDoPersonagem
  referencia: EstadoDaReferencia
  // Etapa da build seguida que vale agora (`manual` quando foi você que escolheu) e a que vale pela fase
  // do jogo (`automatica`). null sem build pronta.
  etapa: { indice: number; manual: boolean; automatica: number } | null
  // Veredito, comparação e próximos passos; só existe com o personagem calculado.
  guia: GuiaDoAcompanhamento | null
}
