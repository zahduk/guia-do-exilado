import { describe, expect, it } from 'vitest'
import type { ItemEquipado } from '../motor-pob/motor-pob'
import { compararEquipamento, padraoDoMod } from './equipamento'

const mods = (...textos: string[]) => textos.map((texto) => ({ texto, tipo: 'normal' as const }))
const raro = (slot: string, ...explicitos: string[]): ItemEquipado => ({
  slot,
  nome: 'Base',
  raridade: 'RARE',
  explicitos: mods(...explicitos),
})
const unico = (slot: string, nome: string): ItemEquipado => ({
  slot,
  nome,
  raridade: 'UNIQUE',
  explicitos: mods('+10 to Strength'),
})

describe('padrão do mod', () => {
  it('troca os números por # para comparar mods com valores diferentes', () => {
    expect(padraoDoMod('+41 to maximum Life')).toBe(padraoDoMod('+60 to maximum Life'))
    expect(padraoDoMod('Minions deal 18% increased Damage')).toBe('minions deal #% increased damage')
    expect(padraoDoMod('Adds 3 to 5.5 Fire Damage')).toBe('adds # to # fire damage')
    expect(padraoDoMod('+1 to Level of all Minion Skills')).not.toBe(padraoDoMod('+1 to Level of all Spell Skills'))
  })
})

describe('comparar o equipamento com a build', () => {
  it('marca cada mod da build que o seu item no mesmo lugar tem, com o seu valor', () => {
    const [elmo] = compararEquipamento(
      [raro('Helmet', '+41 to maximum Life', '+12% to Cold Resistance')],
      [raro('Helmet', '+60 to maximum Life', '+1 to Level of all Minion Skills')],
    )
    expect(elmo.slot).toBe('Helmet')
    expect(elmo.mods).toEqual([
      { texto: '+60 to maximum Life', tem: true, seu: '+41 to maximum Life' },
      { texto: '+1 to Level of all Minion Skills', tem: false, seu: null },
    ])
    expect(elmo.unico).toBeNull()
  })

  it('no lugar vazio, falta tudo', () => {
    const [anel] = compararEquipamento([], [raro('Ring 2', '+30% to Fire Resistance')])
    expect(anel.seu).toBeNull()
    expect(anel.mods).toEqual([{ texto: '+30% to Fire Resistance', tem: false, seu: null }])
  })

  it('um único da build só conta se você tem o mesmo único', () => {
    const [botas] = compararEquipamento([raro('Boots', '+10 to Strength')], [unico('Boots', 'Wanderlust')])
    expect(botas.unico).toEqual({ nome: 'Wanderlust', tem: false })
    expect(botas.mods).toEqual([])
    const [comAsBotas] = compararEquipamento([unico('Boots', 'Wanderlust')], [unico('Boots', 'Wanderlust')])
    expect(comAsBotas.unico).toEqual({ nome: 'Wanderlust', tem: true })
  })

  it('segue a ordem do boneco do inventário e deixa de fora troca de arma e joias', () => {
    const espacos = compararEquipamento(
      [raro('Belt'), raro('Jewel 123')],
      [raro('Boots'), raro('Weapon 1 Swap'), raro('Helmet'), raro('Weapon 1')],
    )
    expect(espacos.map((e) => e.slot)).toEqual(['Weapon 1', 'Helmet', 'Belt', 'Boots'])
  })
})
