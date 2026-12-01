import { appendFileSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { lerFinalDoLog } from './log-do-jogo'

const pastas: string[] = []
function arquivoDeLog(): string {
  const pasta = mkdtempSync(join(tmpdir(), 'log-do-jogo-'))
  pastas.push(pasta)
  return join(pasta, 'Client.txt')
}
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

const subiu = (nivel: number) => Buffer.from(`2026/11/30 10:00:00 1 2 [INFO Client 3] : Exilado (Feiticeira) chegou ao nível ${nivel}\n`)

describe('leitura do Client.txt enquanto o jogo escreve', () => {
  it('acento cortado entre duas leituras não estraga a linha', () => {
    const caminho = arquivoDeLog()
    const linha = subiu(12)
    // "í" ocupa 2 bytes: a primeira leitura pega só o primeiro.
    const corte = linha.indexOf(Buffer.from('í')) + 1
    writeFileSync(caminho, linha.subarray(0, corte))
    const leitor = lerFinalDoLog(caminho)
    expect(leitor.ler(statSync(caminho).size)).toBeNull()
    appendFileSync(caminho, linha.subarray(corte))
    expect(leitor.ler(statSync(caminho).size)?.personagem?.nivel).toBe(12)
  })

  it('arquivo recomeçado pelo jogo é lido do início', () => {
    const caminho = arquivoDeLog()
    writeFileSync(caminho, Buffer.concat([subiu(30), subiu(31)]))
    const leitor = lerFinalDoLog(caminho)
    expect(leitor.ler(statSync(caminho).size)?.personagem?.nivel).toBe(31)
    writeFileSync(caminho, subiu(2))
    expect(leitor.ler(statSync(caminho).size)?.personagem?.nivel).toBe(2)
  })
})
