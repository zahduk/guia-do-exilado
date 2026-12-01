import { describe, expect, it } from 'vitest'
import { lerSituacao, situacaoInicial, avancar, lerLinha } from './log-do-jogo'

// Linhas no formato real do Client.txt do PoE 2.
const area = (id: string, nivel: number) =>
  `2026/11/29 19:39:50 342391546 2caa22f9 [DEBUG Client 14396] Generating level ${nivel} area "${id}" with seed 1`
const nivelPt = (nome: string, classe: string, nivel: number) =>
  `2026/11/29 19:40:10 342411546 cff945b9 [INFO Client 14396] : ${nome} (${classe}) chegou ao nível ${nivel}`
const nivelEn = (nome: string, classe: string, nivel: number) =>
  `2026/11/29 19:40:10 342411546 cff945b9 [INFO Client 14396] : ${nome} (${classe}) is now level ${nivel}`
const cena = '2026/11/29 19:39:51 342392093 7fbd1225 [INFO Client 14396] [SCENE] Set Source [Kingsmarch]'
const chat = '2026/11/29 19:41:00 342450000 bb0c3b4e [INFO Client 14396] #Fulano: alguém chegou ao nível 90 hoje'

const login = '2026/11/29 00:48:06 274487578 4f3e4d2c [INFO Client 37516] Async connecting to sao.login.pathofexile2.com:21271'
const aberturaDoLog = '2026/11/29 16:52:04 ***** LOG FILE OPENING *****'
const linhas = (...l: string[]) => l.join('\r\n')

describe('log do jogo', () => {
  it('lê a área atual e o personagem com o nível', () => {
    expect(lerSituacao(linhas(area('G4_town', 53), cena, nivelPt('Neriixxs', 'Discípula de Varashta', 45)))).toEqual({
      area: { id: 'G4_town', nome: 'Kingsmarch', nivel: 53 },
      fase: 'ato-4',
      personagem: { nome: 'Neriixxs', classe: 'Discípula de Varashta', nivel: 45 },
    })
  })

  it('entende a subida de nível com o jogo em inglês', () => {
    expect(lerSituacao(nivelEn('Neriixxs', 'Disciple of Varashta', 46)).personagem).toEqual({
      nome: 'Neriixxs',
      classe: 'Disciple of Varashta',
      nivel: 46,
    })
  })

  it('ignora mensagens de chat e outras linhas', () => {
    expect(lerLinha(chat)).toBeNull()
    expect(lerLinha(cena)).toBeNull()
    expect(lerSituacao(linhas(chat, cena))).toEqual(situacaoInicial)
  })

  it.each([
    ['G1_2', 2, 'ato-1'],
    ['G2_4_1', 21, 'ato-2'],
    ['G3_16', 44, 'ato-3'],
    ['G4_2_1', 46, 'ato-4'],
    ['P2_2', 55, 'interludios'],
    ['MapSavanna', 65, 'mapas-iniciais'],
    ['MapSavanna', 69, 'mapas-iniciais'],
    ['MapSavanna', 72, 'mapas-intermediarios'],
    ['MapSavanna', 79, 'mapas-avancados'],
    ['Abyss_Pinnacle', 79, 'pinnacle'],
    ['MapAreaQueAindaNaoExisteNoPob', 76, 'mapas-avancados'],
  ])('a área %s (nível %i) é da fase %s', (id, nivel, fase) => {
    expect(lerSituacao(area(id, nivel)).fase).toBe(fase)
  })

  it('esconderijo, login e mapa do mundo não mudam a fase', () => {
    const situacao = lerSituacao(linhas(area('G3_3', 34), area('HideoutCanal', 65), area('G_login', 1), area('G3_WorldMap', 1)))
    expect(situacao.fase).toBe('ato-3')
    expect(situacao.area?.id).toBe('G3_WorldMap')
  })

  it('a fase não volta para trás no mesmo personagem', () => {
    const situacao = lerSituacao(linhas(nivelPt('Neriixxs', 'Bruxa', 70), area('MapSavanna', 72), area('G1_town', 15)))
    expect(situacao.fase).toBe('mapas-intermediarios')
    expect(situacao.area?.nome).toBe('Clearfell Encampment')
  })

  it('a fase recomeça quando outro personagem sobe de nível', () => {
    const situacao = lerSituacao(
      linhas(nivelPt('Principal', 'Bruxa', 80), area('MapSavanna', 75), area('G1_1', 1), nivelPt('NovoChar', 'Guerreiro', 2)),
    )
    expect(situacao.fase).toBe('ato-1')
    expect(situacao.personagem?.nome).toBe('NovoChar')
  })

  it('a fase recomeça quando o jogador volta para a seleção de personagem ou abre o jogo', () => {
    // Outro personagem já no endgame entrou num mapa sem subir de nível; depois o jogador voltou ao da campanha.
    expect(lerSituacao(linhas(area('G3_town', 44), login, area('MapSavanna', 65), login, area('G4_town', 53))).fase).toBe('ato-4')
    expect(lerSituacao(linhas(area('MapSavanna', 65), aberturaDoLog, area('G2_1', 16))).fase).toBe('ato-2')
  })

  it('continua de onde parou com as linhas novas', () => {
    const antes = lerSituacao(area('G2_1', 16))
    const depois = avancar(antes, lerLinha(area('G2_2', 19))!)
    expect(depois.area?.nome).toBe("Traitor's Passage")
    expect(depois.fase).toBe('ato-2')
  })
})
