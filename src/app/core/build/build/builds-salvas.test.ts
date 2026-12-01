import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import type { CalculoDaBuild, MotorPob, NumerosDoConjunto } from '../motor-pob/motor-pob'
import { abrirBuildsSalvas, type Armazenamento } from './builds-salvas'
import type { Internet } from './importar-build'

function codigoPob(nivel: number): string {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
  <Build level="${nivel}" className="Ranger" ascendClassName="Deadeye" mainSocketGroup="1"></Build>
  <Skills activeSkillSet="1">
    <SkillSet id="1" title="Default">
      <Skill enabled="true" mainActiveSkill="1">
        <Gem nameSpec="Lightning Arrow" gemId="Metadata/Items/Gems/SkillGemLightningArrow" level="18"/>
      </Skill>
    </SkillSet>
  </Skills>
</PathOfBuilding2>`
  return deflateSync(Buffer.from(xml, 'utf8')).toString('base64').replace(/\+/g, '-').replace(/\//g, '_')
}

function conjunto(titulo: string | null, ativo = false): NumerosDoConjunto {
  return {
    titulo,
    nivel: 72,
    ativo,
    skillPrincipal: 'Lightning Arrow',
    dps: 1000,
    danoDeLacaios: false,
    vida: 1500,
    escudoDeEnergia: 0,
    mana: 300,
    espirito: 30,
    armadura: 0,
    evasao: 2000,
    resistencias: { fogo: { total: 75, maximo: 75 }, frio: { total: 75, maximo: 75 }, raio: { total: 75, maximo: 75 }, caos: { total: 0, maximo: 75 } },
    fontesDeDano: { porTipo: { fisico: 0, fogo: 0, frio: 0, raio: 100, caos: 0 }, conversoes: [], aoLongoDoTempo: [] },
    gruposDeGemas: [],
    itens: [],
    passivas: { pontos: 0, pontosDeAscendencia: 0, notaveis: [] },
  }
}

// O autor da build "atualiza" a build trocando o nível; cada nível tem os seus conjuntos.
const conjuntosPorNivel: Record<number, CalculoDaBuild> = {
  72: { conjuntos: [conjunto('Act 1-3'), conjunto('Endgame', true)] },
  80: { conjuntos: [conjunto('Endgame', true), conjunto('Pinnacle')] },
}

const motor: MotorPob = {
  calcular: async (xml) => conjuntosPorNivel[Number(/level="(\d+)"/.exec(xml)![1])],
  encerrar: () => {},
}

function internetCom(paginas: Record<string, string>): Internet {
  return {
    async buscarTexto(url) {
      return url in paginas ? { status: 200, texto: paginas[url] } : { status: 404, texto: 'Not Found' }
    },
  }
}

const semInternet: Internet = {
  buscarTexto: async () => {
    throw new Error('sem conexão')
  },
}

function armazenamentoNaMemoria(): Armazenamento & { texto: string | null } {
  return {
    texto: null,
    ler() {
      return this.texto
    },
    gravar(texto) {
      this.texto = texto
    },
  }
}

const link = 'https://pobb.in/abc123'
const enderecoDoLink = 'https://pobb.in/pob/abc123'

function fases(build: { conjuntos: { titulo: string | null; fase: string }[] }) {
  return build.conjuntos.map((c) => [c.titulo, c.fase])
}

describe('builds salvas', () => {
  it('build importada continua na lista quando o app abre de novo', async () => {
    const armazenamento = armazenamentoNaMemoria()
    const primeiraVez = abrirBuildsSalvas({ armazenamento, motor, internet: semInternet, agora: () => new Date('2026-11-29T10:00:00Z') })
    const importada = await primeiraVez.importar(codigoPob(72))
    expect(importada.ok).toBe(true)

    const depois = abrirBuildsSalvas({ armazenamento, motor, internet: semInternet })
    expect(depois.listar()).toEqual([
      {
        id: importada.ok && importada.build.id,
        nome: 'Deadeye · Lightning Arrow',
        link: null,
        importadaEm: '2026-11-29T10:00:00.000Z',
      },
    ])
  })

  it('importação com erro não entra na lista', async () => {
    const builds = abrirBuildsSalvas({ armazenamento: armazenamentoNaMemoria(), motor, internet: semInternet })
    const resultado = await builds.importar('isso não é uma build')
    expect(resultado).toEqual({ ok: false, erro: { tipo: 'codigo-invalido' } })
    expect(builds.listar()).toEqual([])
  })

  it('guarda o link de origem de uma build importada por link', async () => {
    const builds = abrirBuildsSalvas({
      armazenamento: armazenamentoNaMemoria(),
      motor,
      internet: internetCom({ [enderecoDoLink]: codigoPob(72) }),
    })
    await builds.importar(link)
    expect(builds.listar()[0].link).toBe(link)
  })

  it('reabre a build sem internet, com o resumo recalculado', async () => {
    const armazenamento = armazenamentoNaMemoria()
    const comInternet = abrirBuildsSalvas({ armazenamento, motor, internet: internetCom({ [enderecoDoLink]: codigoPob(72) }) })
    await comInternet.importar(link)

    const offline = abrirBuildsSalvas({ armazenamento, motor, internet: semInternet })
    const aberta = await offline.abrir(offline.listar()[0].id)
    expect(aberta.ok && aberta.build.resumo.ascendencia).toBe('Deadeye')
    expect(aberta.ok && fases(aberta.build)).toEqual([
      ['Act 1-3', 'ato-1'],
      ['Endgame', 'mapas-iniciais'],
    ])
  })

  it('renomeia e remove builds', async () => {
    const armazenamento = armazenamentoNaMemoria()
    const builds = abrirBuildsSalvas({ armazenamento, motor, internet: semInternet })
    const a = await builds.importar(codigoPob(72))
    const b = await builds.importar(codigoPob(80))
    if (!a.ok || !b.ok) throw new Error('importação falhou')

    builds.renomear(a.build.id, 'Minha arqueira')
    builds.remover(b.build.id)

    const depois = abrirBuildsSalvas({ armazenamento, motor, internet: semInternet })
    expect(depois.listar().map((x) => x.nome)).toEqual(['Minha arqueira'])
  })

  it('a correção de fase fica salva com a build', async () => {
    const armazenamento = armazenamentoNaMemoria()
    const builds = abrirBuildsSalvas({ armazenamento, motor, internet: semInternet })
    const importada = await builds.importar(codigoPob(72))
    if (!importada.ok) throw new Error('importação falhou')

    builds.mudarFase(importada.build.id, 'Endgame', 'mapas-avancados')

    const depois = abrirBuildsSalvas({ armazenamento, motor, internet: semInternet })
    const aberta = await depois.abrir(importada.build.id)
    expect(aberta.ok && fases(aberta.build)).toEqual([
      ['Act 1-3', 'ato-1'],
      ['Endgame', 'mapas-avancados'],
    ])
  })

  it('reimportar pelo link pega a versão nova e mantém as correções dos conjuntos que ainda existem', async () => {
    const armazenamento = armazenamentoNaMemoria()
    const paginas = { [enderecoDoLink]: codigoPob(72) }
    const builds = abrirBuildsSalvas({ armazenamento, motor, internet: internetCom(paginas) })
    const importada = await builds.importar(link)
    if (!importada.ok) throw new Error('importação falhou')
    builds.renomear(importada.build.id, 'Minha arqueira')
    builds.mudarFase(importada.build.id, 'Act 1-3', 'ato-2')
    builds.mudarFase(importada.build.id, 'Endgame', 'mapas-avancados')

    paginas[enderecoDoLink] = codigoPob(80)
    const reimportada = await builds.reimportar(importada.build.id)

    expect(reimportada.ok && fases(reimportada.build)).toEqual([
      ['Endgame', 'mapas-avancados'],
      ['Pinnacle', 'pinnacle'],
    ])
    expect(builds.listar()).toHaveLength(1)
    expect(builds.listar()[0].nome).toBe('Minha arqueira')
    const reaberta = await abrirBuildsSalvas({ armazenamento, motor, internet: semInternet }).abrir(importada.build.id)
    expect(reaberta.ok && reaberta.build.conjuntos.map((c) => c.titulo)).toEqual(['Endgame', 'Pinnacle'])
  })

  it('reimportar sem internet avisa e mantém a versão salva', async () => {
    const armazenamento = armazenamentoNaMemoria()
    const comInternet = abrirBuildsSalvas({ armazenamento, motor, internet: internetCom({ [enderecoDoLink]: codigoPob(72) }) })
    const importada = await comInternet.importar(link)
    if (!importada.ok) throw new Error('importação falhou')

    const offline = abrirBuildsSalvas({ armazenamento, motor, internet: semInternet })
    expect(await offline.reimportar(importada.build.id)).toEqual({ ok: false, erro: { tipo: 'link-fora-do-ar', site: 'pobb.in' } })
    const aberta = await offline.abrir(importada.build.id)
    expect(aberta.ok && aberta.build.conjuntos.map((c) => c.titulo)).toEqual(['Act 1-3', 'Endgame'])
  })

  it('build colada como código não pode ser reimportada', async () => {
    const builds = abrirBuildsSalvas({ armazenamento: armazenamentoNaMemoria(), motor, internet: semInternet })
    const importada = await builds.importar(codigoPob(72))
    if (!importada.ok) throw new Error('importação falhou')
    expect(await builds.reimportar(importada.build.id)).toEqual({ ok: false, erro: { tipo: 'build-sem-link' } })
  })

  it('lista as builds da mais nova para a mais antiga', async () => {
    let hora = 0
    const builds = abrirBuildsSalvas({
      armazenamento: armazenamentoNaMemoria(),
      motor,
      internet: semInternet,
      agora: () => new Date(Date.UTC(2026, 10, 29, hora++)),
    })
    const a = await builds.importar(codigoPob(72))
    const b = await builds.importar(codigoPob(80))
    builds.renomear(a.ok ? a.build.id : '', 'primeira')
    builds.renomear(b.ok ? b.build.id : '', 'segunda')
    expect(builds.listar().map((x) => x.nome)).toEqual(['segunda', 'primeira'])
  })

  it('arquivo salvo ilegível começa com a lista vazia', () => {
    const armazenamento = armazenamentoNaMemoria()
    armazenamento.texto = '{ isso não é json'
    expect(abrirBuildsSalvas({ armazenamento, motor, internet: semInternet }).listar()).toEqual([])
  })
})
