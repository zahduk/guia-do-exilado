import { describe, expect, it } from 'vitest'
import { arteDaGema, arteDaRuna, arteDoItem } from './arte'

describe('imagem dos itens do jogo', () => {
  it('único usa a imagem própria; raro e mágico, a da base', () => {
    expect(arteDoItem({ nome: 'Evergrasping Ring', raridade: 'UNIQUE', base: 'Pearl Ring' })).toBe(
      'poeguia-arte://imagem/Art/2DItems/Rings/Uniques/EvergraspingRing.webp',
    )
    expect(arteDoItem({ nome: 'Shrine Sceptre', raridade: 'RARE', base: 'Shrine Sceptre' })).toMatch(/Scepters\/Basetypes\/Sceptre06a\.webp$/)
  })

  it('gemas pelo nome, inclusive suportes com nível no nome', () => {
    expect(arteDaGema('Spark')).toMatch(/SparkSkillGem\.webp$/)
    expect(arteDaGema('Swift Affliction I')).toMatch(/SwiftAfflictionSupportGem\.webp$/)
    expect(arteDaGema('Gema que não existe')).toBeNull()
  })

  it('runas encaixadas', () => {
    expect(arteDaRuna('Desert Rune')).toMatch(/Runes\/FireRune\.webp$/)
    expect(arteDaRuna('None')).toBeNull()
  })
})
