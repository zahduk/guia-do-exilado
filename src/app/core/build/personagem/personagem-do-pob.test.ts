import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CalculoDaBuild, MotorPob, NumerosDoConjunto } from '../motor-pob/motor-pob'
import { escolherArquivoDoPersonagem, lerPersonagem, listarBuildsDoPob } from './personagem-do-pob'

function pastaComBuilds(arquivos: Record<string, { xml?: string; modificadoEm: string }>): string {
  const pasta = mkdtempSync(join(tmpdir(), 'poeguia-pob-'))
  for (const [nome, { xml = '<PathOfBuilding2/>', modificadoEm }] of Object.entries(arquivos)) {
    const caminho = join(pasta, nome)
    mkdirSync(join(caminho, '..'), { recursive: true })
    writeFileSync(caminho, xml)
    const data = new Date(modificadoEm)
    utimesSync(caminho, data, data)
  }
  return pasta
}

function conjunto(titulo: string | null, ativo: boolean, nivel: number): NumerosDoConjunto {
  return {
    titulo,
    nivel,
    ativo,
    skillPrincipal: 'Spark',
    dps: 500,
    danoDeLacaios: false,
    vida: 600,
    escudoDeEnergia: 100,
    mana: 200,
    espirito: 30,
    armadura: 0,
    evasao: 300,
    resistencias: { fogo: { total: 20, maximo: 75 }, frio: { total: 30, maximo: 75 }, raio: { total: 40, maximo: 75 }, caos: { total: 0, maximo: 75 } },
    fontesDeDano: { porTipo: { fisico: 0, fogo: 0, frio: 0, raio: 100, caos: 0 }, conversoes: [], aoLongoDoTempo: [] },
    gruposDeGemas: [],
    itens: [],
    passivas: { pontos: 0, pontosDeAscendencia: 0, notaveis: [] },
  }
}

const motorQueResponde = (calculo: CalculoDaBuild): MotorPob => ({ calcular: async () => calculo, encerrar: () => {} })

const xmlDoPersonagem = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
  <Build level="45" className="Sorceress" ascendClassName="Disciple of Varashta" mainSocketGroup="1"></Build>
</PathOfBuilding2>`

describe('personagem pela pasta do PoB', () => {
  it('lista as builds da pasta e das subpastas, da salva mais recente para a mais antiga', () => {
    const pasta = pastaComBuilds({
      'Teste de ranger.xml': { modificadoEm: '2026-11-20T10:00:00Z' },
      'Liga/Meu personagem.xml': { modificadoEm: '2026-11-29T10:00:00Z' },
      'anotacoes.txt': { modificadoEm: '2026-11-29T11:00:00Z' },
    })
    expect(listarBuildsDoPob(pasta).map(({ nome, modificadoEm }) => ({ nome, modificadoEm }))).toEqual([
      { nome: 'Liga/Meu personagem', modificadoEm: '2026-11-29T10:00:00.000Z' },
      { nome: 'Teste de ranger', modificadoEm: '2026-11-20T10:00:00.000Z' },
    ])
  })

  it('pasta que não existe não tem builds', () => {
    expect(listarBuildsDoPob(join(tmpdir(), 'poeguia-pasta-que-nao-existe'))).toEqual([])
  })

  it('o personagem é o arquivo escolhido; sem escolha (ou se ele sumiu), o salvo mais recente', () => {
    const pasta = pastaComBuilds({
      'Antiga.xml': { modificadoEm: '2026-11-20T10:00:00Z' },
      'Nova.xml': { modificadoEm: '2026-11-29T10:00:00Z' },
    })
    const arquivos = listarBuildsDoPob(pasta)
    expect(escolherArquivoDoPersonagem(arquivos, null)?.nome).toBe('Nova')
    expect(escolherArquivoDoPersonagem(arquivos, join(pasta, 'Antiga.xml'))?.nome).toBe('Antiga')
    expect(escolherArquivoDoPersonagem(arquivos, join(pasta, 'Apagada.xml'))?.nome).toBe('Nova')
    expect(escolherArquivoDoPersonagem([], null)).toBeNull()
  })

  it('calcula o personagem com o conjunto que está ativo no PoB', async () => {
    const pasta = pastaComBuilds({ 'Neriixxs.xml': { xml: xmlDoPersonagem, modificadoEm: '2026-11-29T10:00:00Z' } })
    const [arquivo] = listarBuildsDoPob(pasta)
    const motor = motorQueResponde({ conjuntos: [conjunto('Ato 1', false, 10), conjunto('Ato 3', true, 45)] })

    const personagem = await lerPersonagem(arquivo, { motor })
    expect(personagem.ok && personagem.resumo).toEqual({
      classe: 'Sorceress',
      ascendencia: 'Disciple of Varashta',
      nivel: 45,
      skillPrincipal: null,
      notas: [],
    })
    expect(personagem.ok && personagem.conjunto.titulo).toBe('Ato 3')
    expect(personagem.ok && personagem.conjunto.vida).toBe(600)
  })

  it('arquivo que não é build do PoE 2 dá erro', async () => {
    const pasta = pastaComBuilds({
      'poe1.xml': { xml: '<PathOfBuilding><Build level="90" className="Witch"/></PathOfBuilding>', modificadoEm: '2026-11-29T10:00:00Z' },
      'quebrado.xml': { xml: 'isso não é xml <<<', modificadoEm: '2026-11-28T10:00:00Z' },
    })
    const [poe1, quebrado] = listarBuildsDoPob(pasta)
    const motor = motorQueResponde({ conjuntos: [] })
    expect(await lerPersonagem(poe1, { motor })).toEqual({ ok: false, erro: { tipo: 'build-nao-e-poe2' } })
    expect(await lerPersonagem(quebrado, { motor })).toEqual({ ok: false, erro: { tipo: 'codigo-invalido' } })
  })
})
