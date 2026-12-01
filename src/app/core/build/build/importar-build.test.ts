import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import type { CalculoDaBuild, MotorPob, NumerosDoConjunto } from '../motor-pob/motor-pob'
import { herdarItens, importarBuild, type Internet } from './importar-build'
import calculosGravados from './__fixtures__/calculos-gravados.json'

// Gera um código PoB do mesmo jeito que o Path of Building: XML comprimido com zlib, em base64url.
function codigoPob(xml: string): string {
  return deflateSync(Buffer.from(xml, 'utf8')).toString('base64').replace(/\+/g, '-').replace(/\//g, '_')
}

const buildPoe2 = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
  <Build level="72" targetVersion="0_1" className="Ranger" ascendClassName="Deadeye" mainSocketGroup="2">
  </Build>
  <Skills activeSkillSet="1">
    <SkillSet id="1" title="Default">
      <Skill enabled="true" label="" mainActiveSkill="1">
        <Gem nameSpec="Blink" skillId="BlinkPlayer" gemId="Metadata/Items/Gems/SkillGemBlink" level="10"/>
      </Skill>
      <Skill enabled="true" label="" mainActiveSkill="1">
        <Gem nameSpec="Lightning Arrow" skillId="LightningArrowPlayer" gemId="Metadata/Items/Gems/SkillGemLightningArrow" level="18"/>
        <Gem nameSpec="Pierce" skillId="SupportPiercePlayer" gemId="Metadata/Items/Gems/SupportGemPierce" level="1"/>
      </Skill>
    </SkillSet>
  </Skills>
</PathOfBuilding2>`

function conjunto(titulo: string | null, extra: Partial<NumerosDoConjunto> = {}): NumerosDoConjunto {
  return {
    titulo,
    nivel: 72,
    ativo: false,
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
    ...extra,
  }
}

const calculoQualquer: CalculoDaBuild = { conjuntos: [conjunto('Default', { ativo: true })] }

// Motor falso: responde sempre o mesmo cálculo, sem rodar o PoB.
function motorQueResponde(calculo: CalculoDaBuild): MotorPob {
  return { calcular: async () => calculo, encerrar: () => {} }
}

const motorQueFalha: MotorPob = {
  calcular: async () => {
    throw new Error('Falha no motor PoB: processo terminou')
  },
  encerrar: () => {},
}

// Internet falsa: responde só os endereços conhecidos; qualquer outro é como estar sem conexão.
function internetCom(paginas: Record<string, string>): Internet & { pedidos: string[] } {
  const pedidos: string[] = []
  return {
    pedidos,
    async buscarTexto(url) {
      pedidos.push(url)
      if (!(url in paginas)) return { status: 404, texto: 'Not Found' }
      return { status: 200, texto: paginas[url] }
    },
  }
}

const semInternet: Internet = {
  buscarTexto: async () => {
    throw new Error('net::ERR_INTERNET_DISCONNECTED')
  },
}

function fixture(nome: keyof typeof calculosGravados): string {
  return readFileSync(join(__dirname, '__fixtures__', nome), 'utf8')
}

describe('importar build', () => {
  it('lê classe, ascendência, nível e skill principal de um código PoB de PoE 2', async () => {
    const resultado = await importarBuild(codigoPob(buildPoe2), { motor: motorQueResponde(calculoQualquer), internet: semInternet })

    expect(resultado).toEqual({
      ok: true,
      codigo: codigoPob(buildPoe2),
      resumo: { classe: 'Ranger', ascendencia: 'Deadeye', nivel: 72, skillPrincipal: 'Lightning Arrow', notas: [] },
      conjuntos: [
        {
          ...conjunto('Default', { ativo: true }),
          fase: 'mapas-iniciais',
          dano: ['Dano de golpes: raio (100%)'],
          defesa: { reserva: 'vida', mitigacao: 'evasao' },
          gemas: { principal: null, suportes: [], outras: [], grupos: [] },
          itensDe: null,
        },
      ],
    })
  })

  it('liga cada conjunto de uma build real à fase do jogo, com os números de cada um', async () => {
    const calculo = calculosGravados['build-do-jogador.txt'] as CalculoDaBuild

    const resultado = await importarBuild(fixture('build-do-jogador.txt'), { motor: motorQueResponde(calculo), internet: semInternet })

    expect(resultado).toMatchObject({ ok: true, resumo: { classe: 'Sorceress', ascendencia: 'Disciple of Varashta' } })
    if (!resultado.ok) return
    expect(resultado.conjuntos.map((c) => [c.titulo, c.fase])).toEqual([
      ['Act 1 & 2 (Pre-Ascend)', 'ato-1'],
      ['Act 2', 'ato-2'],
      ['Act 3', 'ato-3'],
      ['Act 4 to Endgame', 'ato-4'],
      ['Early Endgame', 'mapas-iniciais'],
      ['Mid-Endgame', 'mapas-intermediarios'],
      ['Late Endgame', 'mapas-avancados'],
      ['Uber Endgame', 'pinnacle'],
    ])
    expect(resultado.conjuntos[2]).toMatchObject({ nivel: 44, skillPrincipal: 'Skeletal Arsonist' })
    expect(resultado.conjuntos.find((c) => c.ativo)).toMatchObject({
      titulo: 'Late Endgame',
      defesa: { reserva: 'escudo-de-energia', mitigacao: 'nenhuma' },
      dano: ['Quem causa o dano são os lacaios', 'Dano de golpes: raio (68%) e caos (32%)', 'O dano de raio ganha 24% a mais como dano de caos'],
    })
  })

  it('liga ao endgame uma build com um só conjunto', async () => {
    const resultado = await importarBuild(codigoPob(buildPoe2), { motor: motorQueResponde(calculoQualquer), internet: semInternet })

    expect(resultado).toMatchObject({ ok: true, conjuntos: [{ titulo: 'Default', fase: 'mapas-iniciais' }] })
  })

  it.each([
    ['Act 1-3', 'ato-1'],
    ['Ato 3', 'ato-3'],
    ['lvl 1-40', 'ato-1'],
    ['Level 45', 'ato-4'],
    ['Interlude', 'interludios'],
    ['Early Maps', 'mapas-iniciais'],
    ['Endgame', 'mapas-iniciais'],
    ['Red maps / T16', 'mapas-avancados'],
    ['Pinnacle bosses', 'pinnacle'],
    ['Set 2', 'mapas-iniciais'],
    [null, 'mapas-iniciais'],
  ])('deduz a fase do conjunto "%s" como %s', async (titulo, fase) => {
    const calculo: CalculoDaBuild = { conjuntos: [conjunto('Leveling'), conjunto(titulo)] }

    const resultado = await importarBuild(codigoPob(buildPoe2), { motor: motorQueResponde(calculo), internet: semInternet })

    expect(resultado).toMatchObject({ ok: true, conjuntos: [{ fase: 'ato-1' }, { titulo, fase }] })
  })

  it('avisa quando o motor PoB falha, em vez de travar', async () => {
    const resultado = await importarBuild(codigoPob(buildPoe2), { motor: motorQueFalha, internet: semInternet })

    expect(resultado).toEqual({ ok: false, erro: { tipo: 'falha-do-motor', detalhe: 'Falha no motor PoB: processo terminou' } })
  })

  it.each([
    ['texto qualquer', 'minha build é muito forte'],
    ['texto vazio', '   '],
    ['base64 que não é zlib', 'aGVsbG8gd29ybGQ'],
    ['XML que não é de build', codigoPob('<Receita><Bolo/></Receita>')],
    ['XML quebrado', codigoPob('<PathOfBuilding2 <<')],
  ])('recusa %s como código inválido', async (_caso, entrada) => {
    expect(await importarBuild(entrada, { motor: motorQueResponde(calculoQualquer), internet: semInternet })).toEqual({ ok: false, erro: { tipo: 'codigo-invalido' } })
  })

  it('recusa build de PoE 1 com erro próprio', async () => {
    const buildPoe1 = `<PathOfBuilding><Build level="90" targetVersion="3_0" className="Witch" ascendClassName="Necromancer" mainSocketGroup="1"/></PathOfBuilding>`

    expect(await importarBuild(codigoPob(buildPoe1), { motor: motorQueResponde(calculoQualquer), internet: semInternet })).toEqual({ ok: false, erro: { tipo: 'build-nao-e-poe2' } })
  })

  describe('por link', () => {
    const codigo = codigoPob(buildPoe2)
    const motor = motorQueResponde(calculoQualquer)

    it.each([
      ['pobb.in', 'https://pobb.in/abc123XYZ', 'https://pobb.in/pob/abc123XYZ'],
      ['pobb.in sem https', 'pobb.in/abc123XYZ', 'https://pobb.in/pob/abc123XYZ'],
      ['poe.ninja', 'https://poe.ninja/poe2/pob/1a2b3', 'https://poe.ninja/poe2/pob/raw/1a2b3'],
      ['Maxroll', 'https://maxroll.gg/poe2/pob/k9x8z7', 'https://maxroll.gg/poe2/api/pob/k9x8z7'],
      ['poe2db', 'https://poe2db.tw/pob/Qw3rTy', 'https://poe2db.tw/pob/Qw3rTy/raw'],
      ['pastebin', 'https://pastebin.com/AbCd1234', 'https://pastebin.com/raw/AbCd1234'],
      ['pastebin já no formato raw', 'https://pastebin.com/raw/AbCd1234', 'https://pastebin.com/raw/AbCd1234'],
    ])('importa a build de um link do %s', async (_site, link, enderecoDoCodigo) => {
      const internet = internetCom({ [enderecoDoCodigo]: codigo })

      const resultado = await importarBuild(link, { motor, internet })

      expect(resultado).toMatchObject({ ok: true, resumo: { classe: 'Ranger', nivel: 72 } })
    })

    it('importa a build de um guia do Mobalytics, que traz o código dentro da página', async () => {
      const link = 'https://mobalytics.gg/poe-2/builds/naviras-fracturing-varashta-league-starter?ws-ngf5-x=activeVariantId%2C9281'
      const pagina = `<html><body><input id="poe2PobCode" type="text" readOnly="" value="${codigo}"/></body></html>`
      const internet = internetCom({ [link]: pagina })

      const resultado = await importarBuild(link, { motor, internet })

      expect(resultado).toMatchObject({ ok: true, resumo: { classe: 'Ranger', nivel: 72 } })
    })

    it('importa a build de uma página do rentry', async () => {
      const pagina = `<html><body><article><div class="entry-text"><p>Minha build:</p><pre>${codigo}</pre></div></article></body></html>`
      const internet = internetCom({ 'https://rentry.co/minhabuild': pagina })

      const resultado = await importarBuild('https://rentry.co/minhabuild', { motor, internet })

      expect(resultado).toMatchObject({ ok: true, resumo: { classe: 'Ranger', nivel: 72 } })
    })

    it('recusa link de site que não conhece', async () => {
      const internet = internetCom({})

      const resultado = await importarBuild('https://www.youtube.com/watch?v=abc', { motor, internet })

      expect(resultado).toEqual({ ok: false, erro: { tipo: 'link-nao-suportado', site: 'www.youtube.com' } })
      expect(internet.pedidos).toEqual([])
    })

    it('avisa quando está sem internet ou o site não responde', async () => {
      const resultado = await importarBuild('https://pobb.in/abc123XYZ', { motor, internet: semInternet })

      expect(resultado).toEqual({ ok: false, erro: { tipo: 'link-fora-do-ar', site: 'pobb.in' } })
    })

    it('avisa quando o link não existe mais', async () => {
      const resultado = await importarBuild('https://pobb.in/apagado', { motor, internet: internetCom({}) })

      expect(resultado).toEqual({ ok: false, erro: { tipo: 'link-fora-do-ar', site: 'pobb.in' } })
    })

    it('avisa quando a página abre, mas não tem build', async () => {
      const internet = internetCom({ 'https://rentry.co/receita': '<html><body>Receita de bolo</body></html>' })

      const resultado = await importarBuild('https://rentry.co/receita', { motor, internet })

      expect(resultado).toEqual({ ok: false, erro: { tipo: 'link-sem-build', site: 'rentry.co' } })
    })
  })

  describe('resumo de dano e defesa de cada conjunto', () => {
    async function importarConjunto(extra: Partial<NumerosDoConjunto>) {
      const calculo: CalculoDaBuild = { conjuntos: [conjunto('Default', { ativo: true, ...extra })] }
      const resultado = await importarBuild(codigoPob(buildPoe2), { motor: motorQueResponde(calculo), internet: semInternet })
      if (!resultado.ok) throw new Error('importação falhou')
      return resultado.conjuntos[0]
    }

    it('explica tipos de dano, conversões e dano ao longo do tempo', async () => {
      const { dano } = await importarConjunto({
        fontesDeDano: {
          porTipo: { fisico: 20, fogo: 0, frio: 80, raio: 0, caos: 0 },
          conversoes: [{ de: 'fisico', para: 'frio', porcentagem: 60, tipo: 'conversao' }],
          aoLongoDoTempo: [{ tipo: 'queimadura', dps: 1500 }],
        },
      })

      expect(dano).toEqual([
        'Dano de golpes: frio (80%) e físico (20%)',
        '60% do dano físico vira dano de frio',
        'Dano ao longo do tempo: queimadura',
      ])
    })

    it('não fala de dano ao longo do tempo pequeno demais perto do total', async () => {
      const { dano } = await importarConjunto({
        dps: 10000,
        fontesDeDano: {
          porTipo: { fisico: 0, fogo: 100, frio: 0, raio: 0, caos: 0 },
          conversoes: [],
          aoLongoDoTempo: [{ tipo: 'queimadura', dps: 3 }],
        },
      })

      expect(dano).toEqual(['Dano de golpes: fogo (100%)'])
    })

    it('avisa quando quem causa o dano são os lacaios', async () => {
      const { dano } = await importarConjunto({ danoDeLacaios: true })

      expect(dano[0]).toBe('Quem causa o dano são os lacaios')
    })

    it('fala dos ganhos de dano extra de outro tipo', async () => {
      const { dano } = await importarConjunto({
        fontesDeDano: {
          porTipo: { fisico: 50, fogo: 50, frio: 0, raio: 0, caos: 0 },
          conversoes: [{ de: 'fisico', para: 'fogo', porcentagem: 25, tipo: 'ganho' }],
          aoLongoDoTempo: [],
        },
      })

      expect(dano).toContain('O dano físico ganha 25% a mais como dano de fogo')
    })

    it('avisa quando a skill principal não causa dano', async () => {
      const { dano } = await importarConjunto({
        dps: 0,
        fontesDeDano: { porTipo: { fisico: 0, fogo: 0, frio: 0, raio: 0, caos: 0 }, conversoes: [], aoLongoDoTempo: [] },
      })

      expect(dano).toEqual(['A skill principal não causa dano'])
    })

    it.each([
      ['vida', { vida: 3000, escudoDeEnergia: 100, armadura: 300, evasao: 300 }, { reserva: 'vida', mitigacao: 'nenhuma' }],
      ['escudo de energia', { vida: 1, escudoDeEnergia: 8000, armadura: 0, evasao: 300 }, { reserva: 'escudo-de-energia', mitigacao: 'nenhuma' }],
      ['evasão', { vida: 2000, escudoDeEnergia: 0, armadura: 500, evasao: 15000 }, { reserva: 'vida', mitigacao: 'evasao' }],
      ['armadura', { vida: 2500, escudoDeEnergia: 0, armadura: 20000, evasao: 1000 }, { reserva: 'vida', mitigacao: 'armadura' }],
      ['mista', { vida: 2000, escudoDeEnergia: 1800, armadura: 6000, evasao: 5000 }, { reserva: 'mista', mitigacao: 'mista' }],
    ])('identifica uma build de defesa por %s', async (_caso, numeros, defesa) => {
      expect((await importarConjunto(numeros)).defesa).toEqual(defesa)
    })
  })

  describe('gemas explicadas em português', () => {
    const ID = (nome: string) => `Metadata/Items/Gems/${nome}`
    // Base falsa: os testes não dependem do texto gerado na base de verdade.
    const explicacoes = {
      [ID('SkillGemIceNova')]: { explicacao: 'Solta uma onda de gelo em volta.', comoUsar: 'Fique perto dos inimigos.' },
      [ID('SkillGemMagnifiedAreaSupport')]: { explicacao: 'Aumenta a área.' },
      [ID('SkillGemBlinkReservation')]: { explicacao: 'Teleporta uma curta distância.', comoUsar: 'Use para fugir.' },
    }

    async function gemasDoConjunto(gruposDeGemas: NumerosDoConjunto['gruposDeGemas'], skillPrincipal = 'Ice Nova') {
      const calculo: CalculoDaBuild = { conjuntos: [conjunto('Default', { ativo: true, skillPrincipal, gruposDeGemas })] }
      const resultado = await importarBuild(codigoPob(buildPoe2), { motor: motorQueResponde(calculo), internet: semInternet, explicacoes })
      if (!resultado.ok) throw new Error('importação falhou')
      return resultado.conjuntos[0].gemas
    }

    it('explica a skill principal e os suportes dela, com nome em português e em inglês', async () => {
      const gemas = await gemasDoConjunto([
        {
          principal: true,
          gemas: [
            { id: ID('SkillGemIceNova'), nome: 'Ice Nova', suporte: false },
            { id: ID('SkillGemMagnifiedAreaSupport'), nome: 'Magnified Area I', suporte: true },
          ],
        },
      ])

      expect(gemas.principal).toEqual({
        nomeIngles: 'Ice Nova',
        nomePt: 'Nova Glacial',
        explicacao: 'Solta uma onda de gelo em volta.',
        comoUsar: 'Fique perto dos inimigos.',
        papel: 'dano',
        descricaoOficial: false,
      })
      expect(gemas.suportes).toMatchObject([{ nomeIngles: 'Magnified Area I', explicacao: 'Aumenta a área.' }])
    })

    it('mostra a descrição oficial do jogo quando a gema não tem explicação na base', async () => {
      const gemas = await gemasDoConjunto([
        { principal: true, gemas: [{ id: ID('SkillGemArc'), nome: 'Arc', suporte: false }] },
      ], 'Arc')

      expect(gemas.principal).toMatchObject({ nomeIngles: 'Arc', descricaoOficial: true, comoUsar: null })
      expect(gemas.principal?.explicacao).toMatch(/Lightning/)
    })

    it('agrupa as outras skills por papel', async () => {
      const gemas = await gemasDoConjunto([
        { principal: true, gemas: [{ id: ID('SkillGemIceNova'), nome: 'Ice Nova', suporte: false }] },
        { principal: false, gemas: [{ id: ID('SkillGemBlinkReservation'), nome: 'Blink', suporte: false }] },
        { principal: false, gemas: [{ id: ID('SkillGemPurityOfIce'), nome: 'Purity of Ice', suporte: false }] },
        { principal: false, gemas: [{ id: ID('SkillGemRaiseZombie'), nome: 'Raise Zombie', suporte: false }] },
        { principal: false, gemas: [{ id: ID('SkillGemSnipersMark'), nome: "Sniper's Mark", suporte: false }] },
      ])

      expect(gemas.outras.map((g) => [g.papel, g.gemas.map((x) => x.nomeIngles)])).toEqual([
        ['movimento', ['Blink']],
        ['aura-buff', ['Purity of Ice']],
        ['lacaio', ['Raise Zombie']],
        ['maldicao-marca', ["Sniper's Mark"]],
      ])
    })

    it('cada grupo de gemas ligadas, o da skill principal primeiro, com os suportes explicados', async () => {
      const gemas = await gemasDoConjunto([
        {
          principal: false,
          gemas: [
            { id: ID('SkillGemBlinkReservation'), nome: 'Blink', suporte: false },
            { id: ID('SkillGemMagnifiedAreaSupport'), nome: 'Magnified Area I', suporte: true },
          ],
        },
        { principal: true, gemas: [{ id: ID('SkillGemIceNova'), nome: 'Ice Nova', suporte: false }] },
        { principal: false, gemas: [{ id: ID('SkillGemMagnifiedAreaSupport'), nome: 'Magnified Area I', suporte: true }] },
      ])

      expect(gemas.grupos.map((g) => [g.principal, g.skill.nomeIngles, g.skill.papel, g.suportes.map((x) => x.explicacao)])).toEqual([
        [true, 'Ice Nova', 'dano', []],
        [false, 'Blink', 'movimento', ['Aumenta a área.']],
      ])
    })

    it('a mesma skill em dois grupos aparece uma vez, com os suportes dos dois', async () => {
      const gemas = await gemasDoConjunto([
        { principal: true, gemas: [{ id: ID('SkillGemIceNova'), nome: 'Ice Nova', suporte: false }] },
        { principal: false, gemas: [{ id: ID('SkillGemBlinkReservation'), nome: 'Blink', suporte: false }] },
        {
          principal: false,
          gemas: [
            { id: ID('SkillGemBlinkReservation'), nome: 'Blink', suporte: false },
            { id: ID('SkillGemMagnifiedAreaSupport'), nome: 'Magnified Area I', suporte: true },
          ],
        },
      ])

      expect(gemas.grupos.map((g) => [g.skill.nomeIngles, g.suportes.map((x) => x.nomeIngles)])).toEqual([
        ['Ice Nova', []],
        ['Blink', ['Magnified Area I']],
      ])
    })

    it('mostra só o nome de uma gema que nem está nos dados do PoB', async () => {
      const gemas = await gemasDoConjunto([
        { principal: true, gemas: [{ id: null, nome: 'Skill de item', suporte: false }] },
      ], 'Skill de item')

      expect(gemas.principal).toMatchObject({ nomeIngles: 'Skill de item', nomePt: null, explicacao: null })
    })
  })
})

describe('itens de etapas vazias', () => {
  const c = (titulo: string, itens: string[]) => ({ titulo, itens: itens.map((nome) => ({ nome })), itensDe: null }) as never
  it('etapa sem itens usa os da etapa anterior que tem itens', () => {
    const r = herdarItens([c('Act 4', ['Arco']), c('Early', []), c('Mid', []), c('Late', ['Cajado'])])
    expect(r.map((x) => [x.titulo, x.itens.map((i) => i.nome), x.itensDe])).toEqual([
      ['Act 4', ['Arco'], null],
      ['Early', ['Arco'], 'Act 4'],
      ['Mid', ['Arco'], 'Act 4'],
      ['Late', ['Cajado'], null],
    ])
  })
  it('sem etapa anterior com itens, fica vazia', () => {
    expect(herdarItens([c('Act 1', [])])[0].itens).toEqual([])
  })
})
