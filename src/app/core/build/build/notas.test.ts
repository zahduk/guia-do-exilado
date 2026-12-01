import { describe, expect, it } from 'vitest'
import { lerNotas } from './notas'

describe('notas do autor', () => {
  it('sem nota, nada', () => {
    expect(lerNotas(undefined)).toEqual([])
    expect(lerNotas('   \n\n')).toEqual([])
  })

  it('separa as linhas e tira as vazias das pontas', () => {
    expect(lerNotas('\n\nAct 1\n\nUse Skeletal Arsonist\n')).toEqual([
      [{ texto: 'Act 1', cor: null }],
      [],
      [{ texto: 'Use Skeletal Arsonist', cor: null }],
    ])
  })

  it('lê os códigos de cor do PoB e a cor continua na linha seguinte', () => {
    expect(lerNotas('^1Cuidado: ^7leia\n^xE9C27Ados\nitens')).toEqual([
      [
        { texto: 'Cuidado: ', cor: '#ec6a5a' },
        { texto: 'leia', cor: null },
      ],
      [{ texto: 'dos', cor: '#e9c27a' }],
      [{ texto: 'itens', cor: '#e9c27a' }],
    ])
  })

  it('clareia cor escura demais para o fundo do app', () => {
    const [[trecho]] = lerNotas('^x200010texto')
    expect(trecho.cor).not.toBe('#200010')
    expect(trecho.texto).toBe('texto')
  })
})
