import { describe, expect, it } from 'vitest'
import type { NumerosDoConjunto } from '../motor-pob/motor-pob'
import {
  compararComReferencia,
  compararPassivas,
  conjuntoParaAFase,
  etapaDaReferencia,
  gemasDaBuild,
  guiaDoAcompanhamento,
} from './comparacao'

const res = (total: number) => ({ total, maximo: 75 })
const gema = (nome: string, suporte = false) => ({ id: null, nome, suporte })
const unico = (slot: string, nome: string) => ({ slot, nome, raridade: 'UNIQUE' })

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
    gruposDeGemas: [{ principal: true, gemas: [gema('Spark'), gema('Arcane Tempo', true)] }],
    itens: [],
    passivas: { pontos: 30, pontosDeAscendencia: 2, notaveis: [] },
    ...extra,
  }
}

const conjunto = (titulo: string, fase: string, extra: Partial<NumerosDoConjunto> = {}) => ({
  ...numeros({ titulo, ...extra }),
  fase,
})

describe('conjunto da referência para a fase', () => {
  const conjuntos = [conjunto('Act 2', 'ato-2'), conjunto('Act 4', 'ato-4'), conjunto('Endgame', 'mapas-iniciais')]

  it('é o último conjunto cuja fase já chegou', () => {
    expect(conjuntoParaAFase(conjuntos, 'ato-3').titulo).toBe('Act 2')
    expect(conjuntoParaAFase(conjuntos, 'interludios').titulo).toBe('Act 4')
    expect(conjuntoParaAFase(conjuntos, 'pinnacle').titulo).toBe('Endgame')
  })

  it('antes do primeiro conjunto, é o primeiro', () => {
    expect(conjuntoParaAFase(conjuntos, 'ato-1').titulo).toBe('Act 2')
  })
})

describe('etapa da build seguida', () => {
  const conjuntos = [conjunto('Act 2', 'ato-2'), conjunto('Act 4', 'ato-4'), conjunto('Endgame', 'mapas-iniciais')]

  it('sem escolha, é a etapa da fase em que você está', () => {
    expect(etapaDaReferencia(conjuntos, 'ato-4', null)).toEqual({ indice: 1, manual: false })
  })

  it('a etapa escolhida por você vale mesmo em outra fase', () => {
    expect(etapaDaReferencia(conjuntos, 'ato-2', 'Endgame')).toEqual({ indice: 2, manual: true })
  })

  it('se a etapa escolhida sumiu da build, volta a seguir a fase', () => {
    expect(etapaDaReferencia(conjuntos, 'ato-2', 'Tier 4')).toEqual({ indice: 0, manual: false })
  })

  it('a comparação usa a etapa escolhida', () => {
    const referencia = [
      conjunto('Act 2', 'ato-2', { gruposDeGemas: [{ principal: true, gemas: [gema('Spark')] }] }),
      conjunto('Endgame', 'mapas-iniciais', { gruposDeGemas: [{ principal: true, gemas: [gema('Arc')] }] }),
    ]
    const guia = guiaDoAcompanhamento({ personagem: numeros({}), nivelNoJogo: null, faseDoJogo: 'ato-2', referencia, etapa: 1 })
    expect(guia.conjuntoDaReferencia?.titulo).toBe('Endgame')
    expect(guia.falta?.skillPrincipal).toBe('Arc')
  })
})

describe('comparação com a build de referência', () => {
  it('lista as gemas e os únicos que faltam', () => {
    const personagem = numeros({
      gruposDeGemas: [{ principal: true, gemas: [gema('Spark'), gema('Arcane Tempo', true)] }],
      itens: [unico('Ring 1', 'Evergrasping Ring'), { slot: 'Helmet', nome: 'Tiara', raridade: 'RARE' }],
    })
    const referencia = conjunto('Act 3', 'ato-3', {
      gruposDeGemas: [
        { principal: true, gemas: [gema('Spark'), gema('arcane tempo', true), gema('Lightning Infusion', true)] },
        { principal: false, gemas: [gema('Flame Wall'), gema('Spark')] },
      ],
      itens: [
        unico('Ring 1', 'Evergrasping Ring'),
        unico('Amulet', 'Choir of the Storm'),
        { slot: 'Helmet', nome: 'Tiara', raridade: 'RARE' },
      ],
    })
    expect(compararComReferencia(personagem, referencia)).toEqual({
      skillPrincipal: null,
      suportes: ['Lightning Infusion'],
      outrasSkills: ['Flame Wall'],
      unicos: ['Choir of the Storm'],
    })
  })

  it('aponta a skill principal quando o personagem ainda não tem', () => {
    const personagem = numeros({ gruposDeGemas: [{ principal: true, gemas: [gema('Spark')] }] })
    const referencia = conjunto('Endgame', 'mapas-iniciais', {
      skillPrincipal: 'Arc',
      gruposDeGemas: [{ principal: true, gemas: [gema('Arc'), gema('Spark', true)] }],
    })
    expect(compararComReferencia(personagem, referencia).skillPrincipal).toBe('Arc')
  })
})

describe('próximos passos', () => {
  const referencia = [
    conjunto('Act 3', 'ato-3', {
      gruposDeGemas: [
        { principal: true, gemas: [gema('Spark'), gema('Lightning Infusion', true), gema('Arcane Tempo', true)] },
        { principal: false, gemas: [gema('Flame Wall')] },
      ],
      itens: [unico('Amulet', 'Choir of the Storm')],
    }),
  ]

  it('seguem a ordem do que mais importa, até 6', () => {
    const personagem = numeros({
      vida: 300,
      escudoDeEnergia: 0,
      dps: 100,
      resistencias: { fogo: res(0), frio: res(10), raio: res(20), caos: res(0) },
      gruposDeGemas: [{ principal: true, gemas: [gema('Spark')] }],
    })
    const guia = guiaDoAcompanhamento({ personagem, nivelNoJogo: null, faseDoJogo: 'ato-3', referencia })
    expect(guia.proximosPassos).toEqual([
      { tipo: 'resistencia', elemento: 'fogo', tem: -20, meta: 40 },
      { tipo: 'resistencia', elemento: 'frio', tem: -10, meta: 40 },
      { tipo: 'resistencia', elemento: 'raio', tem: 0, meta: 40 },
      { tipo: 'vida', tem: 300, meta: 900 },
      { tipo: 'suporte', gema: 'Lightning Infusion' },
      { tipo: 'suporte', gema: 'Arcane Tempo' },
    ])
  })

  it('sem pontos fracos, o que falta da build de referência', () => {
    const personagem = numeros({
      gruposDeGemas: [{ principal: true, gemas: [gema('Spark'), gema('Arcane Tempo', true)] }],
    })
    const guia = guiaDoAcompanhamento({ personagem, nivelNoJogo: null, faseDoJogo: 'ato-3', referencia })
    expect(guia.veredito.pontosFracos).toEqual([])
    expect(guia.conjuntoDaReferencia?.titulo).toBe('Act 3')
    expect(guia.proximosPassos).toEqual([
      { tipo: 'suporte', gema: 'Lightning Infusion' },
      { tipo: 'unico', nome: 'Choir of the Storm' },
      { tipo: 'outra-skill', gema: 'Flame Wall' },
    ])
  })

  it('sem build de referência, só os pontos fracos da fase', () => {
    const guia = guiaDoAcompanhamento({
      personagem: numeros({ dps: 100 }),
      nivelNoJogo: null,
      faseDoJogo: 'ato-3',
      referencia: null,
    })
    expect(guia.conjuntoDaReferencia).toBeNull()
    expect(guia.proximosPassos).toEqual([])
  })

  it('lembra de atualizar o PoB quando o nível no jogo passou o do PoB', () => {
    const personagem = numeros({ nivel: 35 })
    expect(
      guiaDoAcompanhamento({ personagem, nivelNoJogo: 38, faseDoJogo: 'ato-3', referencia: null }).atualizarPob,
    ).toBe(true)
    expect(
      guiaDoAcompanhamento({ personagem, nivelNoJogo: 35, faseDoJogo: 'ato-3', referencia: null }).atualizarPob,
    ).toBe(false)
    expect(
      guiaDoAcompanhamento({ personagem, nivelNoJogo: null, faseDoJogo: 'ato-3', referencia: null }).atualizarPob,
    ).toBe(false)
  })

  it('sem a fase pelo Client.txt, usa a fase do nível do personagem', () => {
    const guia = guiaDoAcompanhamento({
      personagem: numeros({ nivel: 45 }),
      nivelNoJogo: null,
      faseDoJogo: null,
      referencia: null,
    })
    expect(guia.fase).toEqual({ id: 'ato-4', peloJogo: false })
  })
})

describe('gemas da build', () => {
  it('cada grupo da build com a skill e os suportes, marcando os que você tem', () => {
    const personagem = numeros({
      gruposDeGemas: [{ principal: true, gemas: [gema('Spark'), gema('Arcane Tempo', true)] }],
    })
    const referencia = numeros({
      gruposDeGemas: [
        { principal: true, gemas: [gema('Spark'), gema('Arcane Tempo', true), gema('Lightning Infusion', true)] },
        { principal: false, gemas: [gema('Flame Wall')] },
      ],
    })
    expect(gemasDaBuild(personagem, referencia)).toEqual([
      {
        principal: true,
        skill: { nome: 'Spark', tem: true },
        suportes: [
          { nome: 'Arcane Tempo', tem: true },
          { nome: 'Lightning Infusion', tem: false },
        ],
      },
      { principal: false, skill: { nome: 'Flame Wall', tem: false }, suportes: [] },
    ])
  })
})

describe('passivas da build', () => {
  it('pontos seus e da build, e cada notável e keystone da build marcado', () => {
    const notavel = (nome: string, keystone = false, ascendencia = false) => ({ nome, keystone, ascendencia })
    const comparacao = compararPassivas(
      {
        pontos: 40,
        pontosDeAscendencia: 2,
        notaveis: [notavel('Heavy Buffer'), notavel('Lord of Horrors', false, true)],
      },
      { pontos: 52, pontosDeAscendencia: 4, notaveis: [notavel('Heavy Buffer'), notavel('Eldritch Battery', true)] },
    )
    expect(comparacao).toEqual({
      pontos: { seus: 40, daBuild: 52 },
      ascendencia: { seus: 2, daBuild: 4 },
      notaveis: [
        { nome: 'Heavy Buffer', keystone: false, ascendencia: false, tem: true },
        { nome: 'Eldritch Battery', keystone: true, ascendencia: false, tem: false },
      ],
    })
  })
})

describe('próximos passos com o equipamento da build', () => {
  it('depois dos únicos, o primeiro mod que falta em cada item', () => {
    const mod = (texto: string) => ({ texto, tipo: 'normal' as const })
    const personagem = numeros({
      itens: [{ slot: 'Helmet', nome: 'Iron Crown', raridade: 'RARE', explicitos: [mod('+20 to maximum Life')] }],
    })
    const referencia = [
      conjunto('Act 3', 'ato-3', {
        itens: [
          {
            slot: 'Helmet',
            nome: 'Iron Crown',
            raridade: 'RARE',
            explicitos: [
              mod('+60 to maximum Life'),
              mod('+1 to Level of all Minion Skills'),
              mod('+20% to Cold Resistance'),
            ],
          },
        ],
      }),
    ]
    const guia = guiaDoAcompanhamento({ personagem, nivelNoJogo: null, faseDoJogo: 'ato-3', referencia })
    expect(guia.proximosPassos).toEqual([{ tipo: 'mod', slot: 'Helmet', texto: '+1 to Level of all Minion Skills' }])
    expect(guia.equipamento?.[0].mods.map((m) => m.tem)).toEqual([true, false, false])
  })
})
