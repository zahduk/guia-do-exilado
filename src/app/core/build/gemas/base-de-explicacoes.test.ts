import { describe, expect, it } from 'vitest'
import { baseDeExplicacoes } from './gemas'
import gemasDoPob from './gemas-do-pob.json'

describe('base de explicações', () => {
  it('cobre todas as gemas de skill e de suporte do PoB embutido', () => {
    const semExplicacao = gemasDoPob.filter((g) => !baseDeExplicacoes[g.id]).map((g) => g.nome)

    expect(semExplicacao).toEqual([])
  })

  it('tem "como usar" em toda gema de skill', () => {
    const semComoUsar = gemasDoPob.filter((g) => !g.suporte && baseDeExplicacoes[g.id] && !baseDeExplicacoes[g.id].comoUsar)

    expect(semComoUsar.map((g) => g.nome)).toEqual([])
  })
})
