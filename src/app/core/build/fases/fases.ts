import dados from './fases-do-jogo.json'

export type FaseDoJogo = { id: string; nome: string }

export const fasesDoJogo: FaseDoJogo[] = dados.fases.map(({ id, nome }) => ({ id, nome }))

// Deduz a fase do jogo pelo nome do conjunto da build. Ordem das pistas: número de ato,
// palavras de uma fase específica ("early maps", "uber"), nível e, por fim, palavras de endgame.
// Sem pista nenhuma, o conjunto fica no endgame.
export function deduzirFase(titulo: string | null): string {
  const nome = (titulo ?? '').toLowerCase()

  const ato = nome.match(/\b(?:act|ato)\s*(\d+)/)
  if (ato) {
    const atos = dados.fases.filter((f) => f.ato !== undefined)
    const numero = Number(ato[1])
    return (atos.find((f) => f.ato === numero) ?? atos[atos.length - 1]).id
  }

  const porPalavra = dados.fases.find((f) => f.palavras.some((p) => nome.includes(p)))
  if (porPalavra) return porPalavra.id

  const nivel = nome.match(/\b(?:lvl|lv|level|nível|nivel)\.?\s*(\d+)/)
  if (nivel) {
    const numero = Number(nivel[1])
    const fases = dados.fases.filter((f) => f.nivelInicial <= numero)
    return fases[fases.length - 1].id
  }

  return dados.faseDoEndgame
}

export function ordemDaFase(id: string): number {
  return dados.fases.findIndex((f) => f.id === id)
}

type Fase = (typeof dados.fases)[number] & { atoDaArea?: number; nivelDeArea?: number; areaPinnacle?: boolean }
const fasesComRegras = dados.fases as Fase[]

// Fase de uma área do jogo, com os dados de área do PoB. Áreas do endgame vão pela faixa de nível.
export function faseDaArea(area: { ato: number; nivel: number; mapa: boolean; pinnacle: boolean }): string | null {
  if (area.pinnacle) return fasesComRegras.find((f) => f.areaPinnacle)?.id ?? null
  const doAto = fasesComRegras.find((f) => (f.atoDaArea ?? f.ato) === area.ato)
  if (doAto && !area.mapa) return doAto.id
  const porNivel = fasesComRegras.filter((f) => f.nivelDeArea !== undefined && f.nivelDeArea <= area.nivel)
  return porNivel.length ? porNivel[porNivel.length - 1].id : null
}

export type Elemento = 'fogo' | 'frio' | 'raio' | 'caos'
// Total sem limite e máximo de uma resistência, como o motor calcula (sem penalidade de ato).
export type Resistencia = { total: number; maximo: number }
export type Resistencias = Record<Elemento, Resistencia>

// Resistência como o jogo mostra na fase: total mais a penalidade da fase, limitado ao máximo.
// A penalidade só vale para as elementais.
export function resistenciasNaFase(resistencias: Resistencias, fase: string): Record<Elemento, number> {
  const penalidade = dados.fases.find((f) => f.id === fase)?.penalidadeDeResistencia ?? 0
  const naFase = (r: Resistencia, comPenalidade: boolean) => Math.min(r.maximo, r.total + (comPenalidade ? penalidade : 0))
  return {
    fogo: naFase(resistencias.fogo, true),
    frio: naFase(resistencias.frio, true),
    raio: naFase(resistencias.raio, true),
    caos: naFase(resistencias.caos, false),
  }
}
