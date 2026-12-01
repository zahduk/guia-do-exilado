import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { afterAll, describe, expect, it } from 'vitest'
import { resistenciasNaFase } from '../fases/fases'
import { iniciarMotorPob, type CalculoDaBuild } from './motor-pob'

// Estes testes rodam o Path of Building de verdade. Precisam de `npm run preparar-motor` antes.
const raiz = join(__dirname, '..', '..', '..', '..', '..')
const pastaPob = join(raiz, 'vendor', 'motor-pob', 'pob')
const trabalhador = join(raiz, 'electron', 'motor-pob', 'trabalhador.cjs')

function xmlDaFixture(nome: string): string {
  const codigo = readFileSync(join(raiz, 'src', 'app', 'core', 'build', 'build', '__fixtures__', nome), 'utf8').trim()
  return inflateSync(Buffer.from(codigo.replace(/-/g, '+').replace(/_/g, '/'), 'base64')).toString('utf8')
}

// O conjunto que estava selecionado no PoB quando o código foi gerado: é o que o pobb.in mostra.
const ativo = (calculo: CalculoDaBuild) => calculo.conjuntos.find((c) => c.ativo)!

describe.skipIf(!existsSync(pastaPob))('motor PoB', () => {
  const motor = iniciarMotorPob({ pastaPob, trabalhador })
  afterAll(() => motor.encerrar())

  // Valores esperados: os que o pobb.in (que também roda o PoB) mostra para cada build.
  it.each([
    ['monk-martial-artist.txt', { vida: 1766, escudoDeEnergia: 350, mana: 603 }],
    ['huntress-amazon.txt', { vida: 1992, escudoDeEnergia: 81, mana: 1173 }],
    ['witch-blood-mage.txt', { vida: 3030, escudoDeEnergia: 847, mana: 1097 }],
  ])('calcula os números de %s iguais aos do PoB', async (fixture, esperado) => {
    const calculo = await motor.calcular(xmlDaFixture(fixture))

    expect(ativo(calculo)).toMatchObject(esperado)
  }, 60_000)

  it('calcula as resistências sem penalidade; com a penalidade do endgame, batem com as do PoB', async () => {
    const monk = ativo(await motor.calcular(xmlDaFixture('monk-martial-artist.txt')))

    // pobb.in, com a penalidade de endgame (-60%) que a build usa.
    expect(resistenciasNaFase(monk.resistencias, 'mapas-iniciais')).toEqual({ fogo: 81, frio: 79, raio: 81, caos: 62 })
    // Sem penalidade (Ato 1), sobra resistência além do máximo.
    expect(monk.resistencias.fogo.total).toBeGreaterThan(monk.resistencias.fogo.maximo)
    expect(resistenciasNaFase(monk.resistencias, 'ato-1').fogo).toBe(monk.resistencias.fogo.maximo)
  }, 60_000)

  it('devolve os itens equipados, com o nome dos únicos', async () => {
    const calculo = await motor.calcular(xmlDaFixture('build-do-jogador.txt'))
    const itens = ativo(calculo).itens

    expect(itens.length).toBeGreaterThan(5)
    expect(itens.some((i) => i.raridade === 'UNIQUE')).toBe(true)
    expect(itens.every((i) => i.slot && i.nome)).toBe(true)
  }, 60_000)

  it('informa a skill principal escolhida na build', async () => {
    const calculo = await motor.calcular(xmlDaFixture('witch-blood-mage.txt'))

    expect(ativo(calculo)).toMatchObject({ skillPrincipal: 'Starborn Onslaught', danoDeLacaios: false })
    expect(ativo(calculo).dps).toBeGreaterThan(0)
  }, 60_000)

  it('troca uma aura selecionada pela skill que causa dano', async () => {
    const calculo = await motor.calcular(xmlDaFixture('huntress-amazon.txt'))

    expect(ativo(calculo).skillPrincipal).toBe('Gathering Storm')
    expect(ativo(calculo).dps).toBeGreaterThan(0)
  }, 60_000)

  it('conta o dano dos lacaios numa build de lacaios', async () => {
    const calculo = await motor.calcular(xmlDaFixture('build-do-jogador.txt'))

    expect(ativo(calculo).danoDeLacaios).toBe(true)
    expect(ativo(calculo).skillPrincipal).toMatch(/^Skeletal/)
    expect(ativo(calculo).dps).toBeGreaterThan(1000)
  }, 60_000)

  it('calcula cada conjunto da build com a sua árvore, itens e gemas', async () => {
    const calculo = await motor.calcular(xmlDaFixture('build-do-jogador.txt'))

    expect(calculo.conjuntos.map((c) => [c.titulo, c.nivel])).toEqual([
      ['Act 1 & 2 (Pre-Ascend)', 22],
      ['Act 2', 30],
      ['Act 3', 44],
      ['Act 4 to Endgame', 63],
      ['Early Endgame', 12],
      ['Mid-Endgame', 20],
      ['Late Endgame', 97],
      ['Uber Endgame', 96],
    ])
  }, 120_000)

  it('devolve um conjunto só para build sem conjuntos', async () => {
    const calculo = await motor.calcular(xmlDaFixture('monk-martial-artist.txt'))

    expect(calculo.conjuntos).toHaveLength(1)
    expect(calculo.conjuntos[0]).toMatchObject({ ativo: true, nivel: 93 })
  }, 60_000)
})

describe('motor PoB sem os arquivos do PoB', () => {
  it('falha com erro claro em vez de travar', async () => {
    const motor = iniciarMotorPob({ pastaPob: join(raiz, 'nao-existe'), trabalhador })

    await expect(motor.calcular('<PathOfBuilding2/>')).rejects.toThrow(/motor PoB/i)
    motor.encerrar()
  }, 30_000)

  it('desiste de um cálculo travado e abre um processo novo no próximo', async () => {
    const motor = iniciarMotorPob({
      pastaPob,
      trabalhador: join(__dirname, '__fixtures__', 'trabalhador-travado.cjs'),
      tempoLimiteMs: 500,
    })

    await expect(motor.calcular('<PathOfBuilding2/>')).rejects.toThrow(/motor PoB/i)
    await expect(motor.calcular('<PathOfBuilding2/>')).rejects.toThrow(/motor PoB/i)
    motor.encerrar()
  }, 30_000)
})

describe('motor PoB que não abre', () => {
  it('sem o arquivo do trabalhador, o cálculo falha com erro em vez de esperar para sempre', async () => {
    const motor = iniciarMotorPob({ pastaPob, trabalhador: join(raiz, 'nao-existe', 'trabalhador.cjs') })
    await expect(motor.calcular('<PathOfBuilding2/>')).rejects.toThrow(/motor PoB/)
    motor.encerrar()
  }, 20_000)
})
