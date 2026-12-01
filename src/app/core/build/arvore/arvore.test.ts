import { describe, expect, it } from 'vitest'
import { anguloDoArco, atributosDiferentes, estadoDaPassiva, lerArvore, listaDeIds, proximosPontos, resumirArvore, type ArvoreGravada } from './arvore'

const gravada: ArvoreGravada = {
  versao: '0_5',
  icones: ['Art/icone'],
  ascendencias: ['Lich'],
  nos: [
    [1, 0, 0, 4, -1, -1, 'WITCH', []],
    [2, 100, 0, 0, 0, -1, 'Intelligence', ['+5 to Intelligence']],
    [3, 200, 0, 1, 0, -1, 'Notável', ['10% increased Spell Damage']],
    [4, 300, 0, 0, 0, -1, 'Vida', []],
    [5, 0, 900, 1, 0, 0, 'Asc', []],
  ],
  ligacoes: [
    [1, 2],
    [2, 3, 150, 50, 70],
    [3, 99],
  ],
}

describe('árvore de passivas', () => {
  it('lê passivas e ligações, ignorando ligação para passiva que não existe', () => {
    const a = lerArvore(gravada)
    expect(a.passivas.get(3)).toMatchObject({ nome: 'Notável', tipo: 1, icone: 'Art/icone', ascendencia: null })
    expect(a.passivas.get(5)?.ascendencia).toBe('Lich')
    expect(a.ligacoes).toHaveLength(2)
    expect(a.ligacoes[1].arco).toEqual({ cx: 150, cy: 50, r: 70 })
  })

  it('sem comparar, marca só o que a build pega', () => {
    const build = new Set([2])
    expect(estadoDaPassiva(2, build, null)).toBe('build')
    expect(estadoDaPassiva(3, build, null)).toBe('nada')
  })

  it('comparando, separa o que você tem, o que falta e o que está fora da build', () => {
    const build = new Set([1, 2, 3])
    const seus = new Set([1, 2, 4])
    expect(estadoDaPassiva(2, build, seus)).toBe('tem')
    expect(estadoDaPassiva(3, build, seus)).toBe('falta')
    expect(estadoDaPassiva(4, build, seus)).toBe('fora')
  })

  it('o resumo não conta o início da classe', () => {
    const r = resumirArvore(lerArvore(gravada), new Set([1, 2, 3]), new Set([1, 2, 4]))
    expect(r.tem.map((p) => p.id)).toEqual([2])
    expect(r.falta.map((p) => p.id)).toEqual([3])
    expect(r.fora.map((p) => p.id)).toEqual([4])
  })

  it('o arco vai pelo caminho mais curto', () => {
    const quarto = anguloDoArco({ x: 10, y: 0 }, { x: 0, y: 10 }, 0, 0)
    expect(quarto.inicio).toBeCloseTo(0)
    expect(quarto.fim).toBeCloseTo(Math.PI / 2)
    expect(quarto.antiHorario).toBe(false)
    const cruzando = anguloDoArco({ x: -10, y: 1 }, { x: -10, y: -1 }, 0, 0)
    expect(Math.abs(cruzando.fim - cruzando.inicio)).toBeLessThan(0.3)
  })

  it('lista de ids aceita o objeto vazio do Lua', () => {
    expect(listaDeIds({})).toEqual([])
    expect(listaDeIds([3, 1])).toEqual([3, 1])
  })
})

describe('ordem dos próximos pontos', () => {
  // 1 (início) - 2 - 3 (notável perto) ; 1 - 4 - 5 - 6 (notável longe)
  const arvore = lerArvore({
    versao: '0_5',
    icones: [],
    ascendencias: ['Lich'],
    nos: [
      [1, 0, 0, 4, -1, -1, 'WITCH', []],
      [2, 1, 0, 0, -1, -1, 'a', []],
      [3, 2, 0, 1, -1, -1, 'Perto', []],
      [4, 0, 1, 0, -1, -1, 'b', []],
      [5, 0, 2, 0, -1, -1, 'c', []],
      [6, 0, 3, 1, -1, -1, 'Longe', []],
      [7, 9, 9, 1, -1, 0, 'Asc', []],
    ],
    ligacoes: [
      [1, 2],
      [2, 3],
      [1, 4],
      [4, 5],
      [5, 6],
    ],
  })

  it('vai primeiro até a notável mais perto, pegando o caminho em ordem', () => {
    const r = proximosPontos(arvore, new Set([1, 2, 3, 4, 5, 6, 7]), new Set([1]))
    expect(r.map((x) => x.passiva.id)).toEqual([2, 3, 4, 5, 6])
    expect(r.map((x) => x.alvo.nome)).toEqual(['Perto', 'Perto', 'Longe', 'Longe', 'Longe'])
    expect(r.map((x) => x.ordem)).toEqual([1, 2, 3, 4, 5])
  })

  it('começa de onde você já está', () => {
    const r = proximosPontos(arvore, new Set([1, 2, 3, 4, 5, 6]), new Set([1, 4, 5]))
    expect(r[0].passiva.nome).toBe('Longe')
  })

  it('não numera a ascendência (vem dos desafios) nem o que não dá para alcançar', () => {
    const r = proximosPontos(arvore, new Set([1, 3, 7]), new Set([1]))
    expect(r).toEqual([])
  })
})

describe('atributos escolhidos', () => {
  it('aponta as passivas de atributo em que você escolheu diferente da build', () => {
    const d = atributosDiferentes(
      [
        { id: 10, nome: 'Strength' },
        { id: 11, nome: 'Dexterity' },
      ],
      [
        { id: 10, nome: 'Intelligence' },
        { id: 11, nome: 'Dexterity' },
        { id: 12, nome: 'Strength' },
      ],
    )
    expect(d).toEqual([{ id: 10, daBuild: 'Strength', seu: 'Intelligence' }])
  })
})
