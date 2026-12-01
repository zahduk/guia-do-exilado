import { describe, expect, it } from 'vitest'
import type { NumerosDoConjunto } from '../motor-pob/motor-pob'
import { avaliarPersonagem, faseDoNivel } from './avaliacao'

// Resistência sem penalidade (como o motor devolve) com máximo de 75%.
const res = (total: number) => ({ total, maximo: 75 })

function numeros(extra: Partial<NumerosDoConjunto> = {}): NumerosDoConjunto {
  return {
    titulo: null,
    nivel: 35,
    ativo: true,
    skillPrincipal: 'Spark',
    dps: 5000,
    danoDeLacaios: false,
    vida: 800,
    escudoDeEnergia: 200,
    mana: 300,
    espirito: 30,
    armadura: 0,
    evasao: 500,
    resistencias: { fogo: res(70), frio: res(70), raio: res(70), caos: res(0) },
    fontesDeDano: { porTipo: { fisico: 0, fogo: 0, frio: 0, raio: 100, caos: 0 }, conversoes: [], aoLongoDoTempo: [] },
    gruposDeGemas: [],
    itens: [],
    passivas: { pontos: 0, pontosDeAscendencia: 0, notaveis: [] },
    ...extra,
  }
}

describe('meta da fase e veredito', () => {
  it('personagem acima da meta está bem para a fase', () => {
    // Ato 3: penalidade de -20%, então 70% sem penalidade viram 50% (a meta pede 40%).
    const veredito = avaliarPersonagem(numeros(), 'ato-3')
    expect(veredito.resistencias).toEqual({ fogo: 50, frio: 50, raio: 50, caos: 0 })
    expect(veredito.pontosFracos).toEqual([])
  })

  it('aponta cada resistência e a vida abaixo da meta; dano baixo não é ponto fraco', () => {
    const veredito = avaliarPersonagem(
      numeros({
        vida: 500,
        escudoDeEnergia: 100,
        dps: 200,
        resistencias: { fogo: res(30), frio: res(65), raio: res(55), caos: res(0) },
      }),
      'ato-3',
    )
    expect(veredito.pontosFracos).toEqual([
      { tipo: 'resistencia', elemento: 'fogo', tem: 10, meta: 40 },
      { tipo: 'resistencia', elemento: 'raio', tem: 35, meta: 40 },
      { tipo: 'vida', tem: 600, meta: 900 },
    ])
  })

  it('a mesma resistência que basta no Ato 1 fica fraca no endgame, por causa da penalidade', () => {
    const personagem = numeros({
      vida: 6000,
      dps: 1_000_000,
      resistencias: { fogo: res(80), frio: res(80), raio: res(80), caos: res(50) },
    })
    expect(avaliarPersonagem(personagem, 'ato-1').pontosFracos).toEqual([])
    expect(avaliarPersonagem(personagem, 'mapas-avancados').pontosFracos).toEqual([
      { tipo: 'resistencia', elemento: 'fogo', tem: 20, meta: 75 },
      { tipo: 'resistencia', elemento: 'frio', tem: 20, meta: 75 },
      { tipo: 'resistencia', elemento: 'raio', tem: 20, meta: 75 },
    ])
  })

  it('cobra resistência a caos só nas fases mais avançadas', () => {
    const personagem = numeros({
      vida: 6000,
      dps: 1_000_000,
      resistencias: { fogo: res(140), frio: res(140), raio: res(140), caos: res(-10) },
    })
    expect(avaliarPersonagem(personagem, 'mapas-iniciais').pontosFracos).toEqual([])
    expect(avaliarPersonagem(personagem, 'mapas-avancados').pontosFracos).toEqual([
      { tipo: 'resistencia', elemento: 'caos', tem: -10, meta: 20 },
    ])
  })

  it.each([
    [1, 'ato-1'],
    [20, 'ato-2'],
    [45, 'ato-4'],
    [70, 'mapas-iniciais'],
    [95, 'pinnacle'],
  ])('sem o Client.txt, o nível %i indica a fase %s', (nivel, fase) => {
    expect(faseDoNivel(nivel)).toBe(fase)
  })
})
