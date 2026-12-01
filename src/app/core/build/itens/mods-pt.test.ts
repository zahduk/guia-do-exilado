import { describe, expect, it } from 'vitest'
import { modEmPortugues, montarModsEmPortugues } from './mods-pt'

const ingles = [
  {
    entries: [
      { id: 'explicit.vida', text: '+# to maximum Life' },
      { id: 'explicit.frio', text: '+#% to Cold Resistance' },
      { id: 'explicit.feitico', text: '#% increased Spell Damage' },
      { id: 'explicit.fisico', text: 'Adds # to # Physical Damage' },
      { id: 'explicit.so-ingles', text: '#% increased Rarity of Items found' },
      { id: 'explicit.mana', text: '+# to maximum Mana' },
    ],
  },
]
const portugues = [
  {
    entries: [
      { id: 'explicit.vida', text: '+# de Vida máxima' },
      { id: 'explicit.frio', text: '+#% de Resistência a Frio' },
      { id: 'explicit.feitico', text: '#% de aumento de Dano de Feitiço' },
      { id: 'explicit.fisico', text: 'Adiciona # a # de Dano Físico' },
      { id: 'explicit.mana', text: '# de mana máximo' },
    ],
  },
]
const mapa = montarModsEmPortugues(ingles, portugues)

describe('mods dos itens em português', () => {
  it('troca o texto e mantém os números do item', () => {
    expect(modEmPortugues('+41 to maximum Life', mapa)).toBe('+41 de Vida máxima')
    expect(modEmPortugues('128% increased Spell Damage', mapa)).toBe('128% de aumento de Dano de Feitiço')
    expect(modEmPortugues('Adds 5 to 12 Physical Damage', mapa)).toBe('Adiciona 5 a 12 de Dano Físico')
  })

  it('número negativo troca o sinal do texto', () => {
    expect(modEmPortugues('-2% to Cold Resistance', mapa)).toBe('-2% de Resistência a Frio')
  })

  it('mantém o + do item quando o texto em português vem sem sinal', () => {
    expect(modEmPortugues('+77 to maximum Mana', mapa)).toBe('+77 de mana máximo')
  })

  it('sem tradução conhecida, null (fica o inglês)', () => {
    expect(modEmPortugues('15% increased Rarity of Items found', mapa)).toBeNull()
    expect(modEmPortugues('Grants Skill: Level 18 Purity of Ice', mapa)).toBeNull()
  })
})
