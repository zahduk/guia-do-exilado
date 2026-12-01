import { join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ net: {}, protocol: {} }))
const { lerPedidoDaArte } = await import('./arte')

const cache = resolve('cache-da-arte')

describe('pedidos de imagem e fonte do jogo', () => {
  it('guarda cada arquivo na pasta do seu tipo', () => {
    expect(lerPedidoDaArte(cache, 'poeguia-arte://imagem/Art/2DItems/Rings/Ring.webp')).toEqual({
      tipo: 'imagem',
      caminho: 'Art/2DItems/Rings/Ring.webp',
      arquivo: join(cache, 'imagem', 'Art', '2DItems', 'Rings', 'Ring.webp'),
    })
  })

  it('"%2e%2e" no endereço não sai da pasta do cache', () => {
    expect(lerPedidoDaArte(cache, 'poeguia-arte://imagem/%2e%2e/%2e%2e/segredo.txt')?.arquivo).toBe(join(cache, 'imagem', 'segredo.txt'))
  })

  it.each([
    ['tipo desconhecido', 'poeguia-arte://outro/a.png'],
    ['subir de pasta com barra invertida', 'poeguia-arte://imagem/..%5C..%5Csegredo.txt'],
    ['% quebrado', 'poeguia-arte://imagem/%E0%A4%A.png'],
    ['caminho vazio', 'poeguia-arte://imagem/'],
  ])('recusa %s', (_caso, url) => {
    expect(lerPedidoDaArte(cache, url)).toBeNull()
  })
})
