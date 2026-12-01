import { faseDaArea, ordemDaFase } from '../fases/fases'
import areas from './areas-do-jogo.json'

export type EventoDoLog =
  | { tipo: 'area'; id: string; nivel: number }
  | { tipo: 'nivel'; personagem: string; classe: string; nivel: number }
  // O jogo abriu ou o jogador voltou para a seleção de personagem: pode ter trocado de personagem.
  | { tipo: 'sessao' }

// O que o Client.txt diz do jogo agora. `fase` é a fase mais avançada alcançada desde que o jogador
// entrou com o personagem (o log não diz qual personagem entrou, só quem sobe de nível).
export type SituacaoNoJogo = {
  area: { id: string; nome: string; nivel: number } | null
  fase: string | null
  personagem: { nome: string; classe: string; nivel: number } | null
}

export const situacaoInicial: SituacaoNoJogo = { area: null, fase: null, personagem: null }

type DadosDaArea = { nome: string; ato: number; nivel: number; mapa: boolean; esconderijo: boolean; pinnacle: boolean }
const dadosDasAreas = areas as Record<string, DadosDaArea>

const AREA = /\] Generating level (\d+) area "([^"]+)"/
// Mensagens do sistema começam com "] : "; as de chat têm "#", "$", "@" ou o nome antes de ":".
const NIVEL = /\] : (\S+) \((.+)\) (?:is now level|chegou ao nível) (\d+)\s*$/

const SESSAO = /\*\*\*\*\* LOG FILE OPENING \*\*\*\*\*|\] Async connecting to \S*login\./

export function lerLinha(linha: string): EventoDoLog | null {
  if (SESSAO.test(linha)) return { tipo: 'sessao' }
  const area = AREA.exec(linha)
  if (area) return { tipo: 'area', id: area[2], nivel: Number(area[1]) }
  const nivel = NIVEL.exec(linha)
  if (nivel) return { tipo: 'nivel', personagem: nivel[1], classe: nivel[2], nivel: Number(nivel[3]) }
  return null
}

// Esconderijo, login, seleção de personagem e mapa do mundo não dizem nada sobre a progressão.
function faseDaAreaDoJogo(id: string, nivel: number): string | null {
  const dados = dadosDasAreas[id]
  if (!dados) return id.startsWith('Map') && !/Hideout/i.test(id) ? faseDaArea({ ato: 10, nivel, mapa: true, pinnacle: false }) : null
  if (dados.esconderijo || dados.nivel === 0 || /Hideout|WorldMap/i.test(id)) return null
  return faseDaArea({ ato: dados.ato, nivel, mapa: dados.mapa, pinnacle: dados.pinnacle })
}

function maisAvancada(a: string | null, b: string | null): string | null {
  if (a === null) return b
  if (b === null) return a
  return ordemDaFase(b) > ordemDaFase(a) ? b : a
}

export function avancar(situacao: SituacaoNoJogo, evento: EventoDoLog): SituacaoNoJogo {
  if (evento.tipo === 'sessao') return { ...situacao, fase: null }
  if (evento.tipo === 'area') {
    return {
      ...situacao,
      area: { id: evento.id, nome: dadosDasAreas[evento.id]?.nome ?? evento.id, nivel: evento.nivel },
      fase: maisAvancada(situacao.fase, faseDaAreaDoJogo(evento.id, evento.nivel)),
    }
  }
  const personagem = { nome: evento.personagem, classe: evento.classe, nivel: evento.nivel }
  // Outro personagem: a progressão recomeça a partir da área onde ele está.
  if (situacao.personagem && situacao.personagem.nome !== evento.personagem) {
    const fase = situacao.area ? faseDaAreaDoJogo(situacao.area.id, situacao.area.nivel) : null
    return { ...situacao, personagem, fase }
  }
  return { ...situacao, personagem }
}

export function lerSituacao(texto: string, inicio: SituacaoNoJogo = situacaoInicial): SituacaoNoJogo {
  let situacao = inicio
  for (const linha of texto.split(/\r?\n/)) {
    const evento = lerLinha(linha)
    if (evento) situacao = avancar(situacao, evento)
  }
  return situacao
}
